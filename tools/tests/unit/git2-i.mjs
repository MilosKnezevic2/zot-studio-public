// b2 suite, part I: what the second tester added after the hand-over.
//  - Discard / Stash never delete a file that was written after the backup was taken (real race, proven by content)
//  - mask() stays linear on huge one-word output (a hook printing minified code froze the main process before)
//  - odd index states survive Discard + Unstash byte for byte (rm --cached, intent-to-add, staged-then-edited)
import fs from 'node:fs';
import path from 'node:path';
import { git, G, test, ok, eq, bad, good, raw, rawOk, mkRepo, team, assertLocalOrigin, write, read, exists, snapshot, diffSnap, sleep, note, timed } from './git2-lib.mjs';

const stashFiles = async (d, ref) => (await raw(d, ['stash', 'show', '--include-untracked', '--name-only', ref || 'stash@{0}'])).split('\n').filter(Boolean);

test('I discard while an agent keeps writing new files: every file is in the backup or still in the folder, with its content', async () => {
  const d = await mkRepo('i-race');
  for (let round = 0; round < 4; round++) {
    let stop = false;
    let n = 0;
    const dirName = 'agent' + round;
    const deadline = Date.now() + 15000; // never left running after a failure
    const writer = (async () => { while (!stop && Date.now() < deadline) { write(d, dirName + '/x' + (n++) + '.txt', 'payload ' + round + ' ' + n + '\n'); await sleep(2); } })();
    await sleep(80);
    let res;
    try { res = await git.discard({ cwd: d }); } finally { stop = true; await writer; }
    const r = good(res, 'discard during writes, round ' + round);
    const inBackup = new Set(r.backup ? await stashFiles(d) : []);
    const missing = [];
    for (let k = 0; k < n; k++) {
      const rel = dirName + '/x' + k + '.txt';
      if (!exists(d, rel) && !inBackup.has(rel)) missing.push(rel);
    }
    eq(missing, [], 'round ' + round + ': no file vanished (' + n + ' written, ' + inBackup.size + ' in the backup)');
    for (const rel of inBackup) {
      if (!rel.startsWith(dirName + '/')) continue;
      ok(!exists(d, rel) || r.kept.includes(rel), rel + ' is in the backup and was removed, or reported as kept');
    }
    // restore: the backup comes back without overwriting what was written later
    const later = fs.existsSync(path.join(d, dirName)) ? fs.readdirSync(path.join(d, dirName)) : [];
    const un = await git.unstash({ cwd: d });
    if (later.length && !un.ok) {
      // a later copy of the same name would be overwritten: Git refuses and keeps the stash, which is the safe outcome
      bad(un, null, 'unstash onto later files');
      await raw(d, ['clean', '-fdq', '--', dirName]);
      good(await git.unstash({ cwd: d }), 'unstash after the later files are gone');
    } else good(un, 'unstash round ' + round);
    for (let k = 0; k < n; k++) {
      const rel = dirName + '/x' + k + '.txt';
      if (exists(d, rel)) eq(read(d, rel), 'payload ' + round + ' ' + (k + 1) + '\n', rel + ' has its own content');
    }
    await raw(d, ['add', '-A']);
    await raw(d, ['commit', '-q', '-m', 'round ' + round]);
  }
});

test('I discard while a tracked file is being rewritten: the newest content is never lost', async () => {
  const d = await mkRepo('i-race-tracked');
  write(d, 'live.txt', 'committed\n');
  await raw(d, ['add', '-A']);
  await raw(d, ['commit', '-q', '-m', 'base']);
  let busy = 0;
  for (let round = 0; round < 6; round++) {
    let stop = false;
    let v = 0;
    const deadline = Date.now() + 15000; // never left running after a failure
    const writer = (async () => { while (!stop && Date.now() < deadline) { write(d, 'live.txt', 'version ' + round + '.' + (++v) + '\n'); await sleep(1); } })();
    await sleep(30);
    let r;
    try { r = await git.discard({ cwd: d }); } finally { stop = true; await writer; }
    const last = 'version ' + round + '.' + v + '\n';
    const now = read(d, 'live.txt');
    if (!r.ok) {
      // the only acceptable refusal: the file kept changing while Git read it, even after the retries. Nothing may
      // have been touched then: no new stash entry, and the folder holds the last write.
      bad(r, 'fileBusy', 'discard round ' + round);
      eq(await raw(d, ['stash', 'list']), '', 'round ' + round + ': a refused discard made no backup');
      eq(now, last, 'round ' + round + ': a refused discard left the newest text');
      busy++;
      continue;
    }
    const saved = r.backup ? await raw(d, ['show', 'stash@{0}:live.txt']).then((x) => x + '\n').catch(() => null) : null;
    // the last version written must exist either in the folder or in the backup
    ok(now === last || saved === last, 'round ' + round + ': the last write survives (folder ' + JSON.stringify(now) + ', backup ' + JSON.stringify(saved) + ', last ' + JSON.stringify(last) + ')');
    ok(now === 'committed\n' || now === last || r.kept.includes('live.txt'), 'the folder holds the commit, the newest text, or the file is reported as kept');
    await raw(d, ['checkout', '-q', '--', 'live.txt']);
    await raw(d, ['stash', 'clear']);
  }
  ok(busy < 6, 'at least one round got through (' + busy + ' of 6 refused as busy)');
  return busy + ' of 6 rounds refused cleanly because the file kept changing';
});

test('I stash and discard: odd index states come back byte for byte', async () => {
  const d = await mkRepo('i-index');
  write(d, 'removed-from-git.txt', 'keep me\n');
  write(d, 'staged-then-edited.txt', 'v1\n');
  write(d, 'mode.sh', 'echo\n');
  await raw(d, ['add', '-A']);
  await raw(d, ['commit', '-q', '-m', 'base']);
  await raw(d, ['rm', '-q', '--cached', 'removed-from-git.txt']); // still on disk, no longer tracked
  write(d, 'staged-then-edited.txt', 'v2 staged\n');
  await raw(d, ['add', 'staged-then-edited.txt']);
  write(d, 'staged-then-edited.txt', 'v3 in the folder\n');
  await raw(d, ['update-index', '--chmod=+x', 'mode.sh']);
  write(d, 'plain-new.txt', 'new\n');
  const before = snapshot(d);
  const index = await raw(d, ['diff', '--cached', '--name-status']);
  for (const op of ['discard', 'stash']) {
    const r = good(await git[op]({ cwd: d }), op);
    eq(r.kept || [], [], op + ': nothing was left behind');
    eq(good(await git.info({ cwd: d })).files, [], op + ': the folder is clean');
    eq(read(d, 'removed-from-git.txt'), 'keep me\n', op + ': the file removed from Git only is back at its committed content');
    good(await git.unstash({ cwd: d }), 'unstash after ' + op);
    eq(diffSnap(before, snapshot(d)), [], op + ': every file is back byte for byte');
    note(op + ' with odd index states, index before: ' + index.replace(/\n/g, ', ') + ' / after unstash: ' + (await raw(d, ['diff', '--cached', '--name-status'])).replace(/\n/g, ', '));
    await raw(d, ['rm', '-q', '--cached', '--ignore-unmatch', 'removed-from-git.txt']);
    await raw(d, ['add', 'staged-then-edited.txt']);
    write(d, 'staged-then-edited.txt', 'v3 in the folder\n');
  }
  // intent to add (git add -N): Git itself cannot stash this (plain git stash push fails the same way). Studio must
  // refuse plainly and change nothing.
  write(d, 'intent.txt', 'intent to add\n');
  await raw(d, ['add', '-N', 'intent.txt']);
  const withIta = snapshot(d);
  const stashesBefore = await raw(d, ['stash', 'list']);
  for (const op of ['discard', 'stash']) {
    const r = bad(await git[op]({ cwd: d }), 'intentToAdd', op + ' with an intent-to-add file');
    ok(/intent\.txt/.test(r.error) && /nothing was changed/i.test(r.error), 'names the file and says nothing changed: ' + r.error);
    eq(diffSnap(withIta, snapshot(d)), [], op + ': no file changed');
    eq(await raw(d, ['stash', 'list']), stashesBefore, op + ': no stash entry was added');
  }
});

test('I restore stash onto an existing new file: nothing is half restored, and it works once the file is moved', async () => {
  const d = await mkRepo('i-halfpop');
  write(d, 't.txt', 'committed\n');
  await raw(d, ['add', '-A']);
  await raw(d, ['commit', '-q', '-m', 'base']);
  write(d, 't.txt', 'my tracked change\n');
  write(d, 'a-new.txt', 'new a\n');
  write(d, 'z-new.txt', 'new z\n');
  const saved = snapshot(d);
  good(await git.stash({ cwd: d }));
  write(d, 'z-new.txt', 'SOMEONE ELSE\n');
  const blocked = snapshot(d);
  const r = bad(await git.unstash({ cwd: d }), 'stashClash', 'restore onto an existing file');
  ok(/z-new\.txt/.test(r.error) && /nothing was restored/i.test(r.error), 'names the file and says nothing was restored: ' + r.error);
  eq(diffSnap(blocked, snapshot(d)), [], 'not one file changed (git stash pop alone would already have put back t.txt and a-new.txt)');
  eq(read(d, 'z-new.txt'), 'SOMEONE ELSE\n', 'the other file is untouched');
  eq(good(await git.info({ cwd: d })).stashCount, 1, 'stash kept');
  // the person moves the file away: the restore now works completely (with plain git it kept failing on a-new.txt)
  fs.renameSync(path.join(d, 'z-new.txt'), path.join(d, 'z-new (mine).txt'));
  good(await git.unstash({ cwd: d }), 'restore after moving the file');
  const now = snapshot(d);
  delete now['z-new (mine).txt'];
  eq(diffSnap(saved, now), [], 'everything is back byte for byte');
  eq(read(d, 'z-new (mine).txt'), 'SOMEONE ELSE\n', 'and the moved file is still there');
});

test('I protected branches from the Studio setting are refused by the backend too (direct calls, local and online)', async () => {
  const t = await team('i-protect', { third: false });
  await assertLocalOrigin(t.me);
  const names = ['staging', 'client/acme', 'client/beta', 'hotfix', 'Staging-2', 'feature/free', 'release/2026'];
  for (const n of names) await raw(t.me, ['branch', n, 'main']);
  await raw(t.me, ['push', '-q', 'origin', ...names]);
  await raw(t.me, ['fetch', '-q', 'origin']);
  const refs = async () => (await raw(t.me, ['for-each-ref', '--format=%(refname)'])).split('\n').sort().join(',');
  const online = async () => (await raw(t.origin, ['for-each-ref', '--format=%(refname)'])).split('\n').sort().join(',');
  const before = [await refs(), await online()];
  const list = ['staging', 'client/*'];
  const keep = { live: process.env.ZOT_STUDIO_ALLOW_LIVE, local: process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT };
  delete process.env.ZOT_STUDIO_ALLOW_LIVE;
  process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT = '1';
  try {
    // 1. through register, the way the bridge calls it: the list comes from ctx.settings.get
    const asked = [];
    const settings = { get: (k, fb) => { asked.push([k, fb]); return k === 'git.protectedBranches' ? list : fb; } };
    const h = new Map();
    git.register((ch, fn) => h.set(ch, fn), { testing: true, settings, emit() {}, audit() {} });
    const call = (p) => h.get('git:deleteBranch')({ cwd: t.me, ...p });
    for (const name of ['staging', 'client/acme', 'client/beta', 'master', 'release/2026']) {
      for (const extra of [{}, { force: true }, { remote: true }, { remote: true, force: true }]) {
        const r = bad(await call({ name, ...extra }), 'protected', 'delete protected ' + name + ' ' + JSON.stringify(extra));
        ok(/protected/.test(r.error), r.error);
      }
    }
    if (process.platform === 'win32') bad(await call({ name: 'STAGING', force: true, remote: true }), null, 'another letter case of a protected name');
    ok(asked.some(([k, fb]) => k === 'git.protectedBranches' && JSON.stringify(fb) === '["main","master"]'), 'register reads git.protectedBranches with the default main, master: ' + JSON.stringify(asked.slice(0, 2)));
    // a payload cannot switch the protection off
    for (const sneak of [{ protectedBranches: [] }, { protectedBranches: null }, { opts: { protectedBranches: [] } }]) {
      bad(await call({ name: 'staging', force: true, remote: true, ...sneak }), 'protected', 'payload ' + JSON.stringify(sneak));
    }
    eq([await refs(), await online()], before, 'no protected branch was deleted, here or online');
    // names that are NOT protected still delete normally, also online
    good(await call({ name: 'hotfix', remote: true }), 'unprotected branch with its online copy');
    ok(!(await rawOk(t.me, ['rev-parse', '--verify', '--quiet', 'refs/heads/hotfix'])) && !(await rawOk(t.origin, ['rev-parse', '--verify', '--quiet', 'refs/heads/hotfix'])), 'hotfix gone here and online');
    good(await call({ name: 'Staging-2' }), 'Staging-2 is not covered by the exact name staging');
    // the setting changes while Studio runs: the next call uses the new list at once
    list.push('feature/*');
    bad(await call({ name: 'feature/free' }), 'protected', 'newly protected feature/*');
    // a broken setting falls back to main/master, never to "nothing protected"
    const h2 = new Map();
    git.register((ch, fn) => h2.set(ch, fn), { testing: true, settings: { get: () => { throw new Error('settings broken'); } }, emit() {}, audit() {} });
    bad(await h2.get('git:deleteBranch')({ cwd: t.me, name: 'master', force: true, remote: true }), 'protected', 'broken settings, master');
    // 2. the plain exported function: the list is an option
    bad(await git.deleteBranch({ cwd: t.me, name: 'client/beta', force: true, remote: true }, { protectedBranches: ['client/*'] }), 'protected', 'plain function with an option');
    bad(await git.deleteBranch({ cwd: t.me, name: 'master', force: true }), 'protected', 'plain function without options keeps main/master protected');
    good(await git.deleteBranch({ cwd: t.me, name: 'client/beta', remote: true, force: true }, { protectedBranches: ['staging'] }), 'not in this list: deleted');
    ok(git.isProtectedFor('client/x', 'main', ['client/*']) && !git.isProtectedFor('clientx', 'main', ['client/*']) && git.isProtectedFor('trunk', 'trunk', []) && git.isProtectedFor('release/9', 'main', []), 'isProtectedFor rules');
  } finally {
    if (keep.live === undefined) delete process.env.ZOT_STUDIO_ALLOW_LIVE; else process.env.ZOT_STUDIO_ALLOW_LIVE = keep.live;
    if (keep.local === undefined) delete process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT; else process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT = keep.local;
  }
}, { serial: true, timeout: 120000 });

test('I discard in a repository without a configured name and email still keeps a backup', async () => {
  const d = await mkRepo('i-noident');
  await raw(d, ['config', '--unset', 'user.name']);
  await raw(d, ['config', '--unset', 'user.email']);
  write(d, 'README.md', 'changed\n');
  write(d, 'new.txt', 'new\n');
  const before = snapshot(d);
  const r = good(await git.discard({ cwd: d }));
  ok(/^studio-backup /.test(r.backup), 'backup made');
  good(await git.unstash({ cwd: d }));
  eq(diffSnap(before, snapshot(d)), [], 'back byte for byte');
});

test('I mask() stays fast on huge one-word output and still hides every secret', async () => {
  const cases = { letters: 'a'.repeat(1000000), underscored: 'ab_'.repeat(300000), dotted: 'a.'.repeat(400000), scheme: 'http://'.repeat(100000), digits: '9'.repeat(1000000) };
  for (const [name, s] of Object.entries(cases)) {
    const [, ms] = await timed(1500, 'mask of 1 MB ' + name, async () => G.git && (await Promise.resolve(git.mask(s))));
    ok(ms < 1500, name + ' ' + ms + ' ms');
  }
  const [r, ms] = await timed(3000, 'explain of 5 MB of hook output', () => G.explain({ code: 1, stdout: 'x'.repeat(5000000), stderr: '' }, null));
  ok(r.ok === false && r.detail.length <= 2000, 'answer is short');
  for (const [txt, secret] of [['https://user:hunter22pw@host/x.git', 'hunter22pw'], ['x?access_token=secrettoken1&y', 'secrettoken1'], ['private_token: glsecret999', 'glsecret999'],
    ['client_secret=abcdefgh', 'abcdefgh'], ['DBPASSWORD=supersecret', 'supersecret'], ['Authorization: Bearer abc.def.ghi', 'abc.def.ghi'], ['ghp_ABCDEFGHIJ1234567890', 'ghp_ABCDEFGHIJ1234567890'],
    ['remote: https://x-access-token:ghs_tok123456789@github.com/a/b', 'ghs_tok123456789'], ['git+https://u:pw12345@host/', 'pw12345']]) {
    ok(git.mask(txt).indexOf(secret) === -1, 'masked: ' + txt + ' -> ' + git.mask(txt));
  }
  eq(git.mask('see https://github.com/acme/site and C:\\token\\file'), 'see https://github.com/acme/site and C:\\token\\file', 'ordinary text is unchanged');
  return 'explain of 5 MB ' + ms + ' ms';
});
