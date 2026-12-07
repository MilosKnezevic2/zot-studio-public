// b2 suite, part H: concurrency in the backend. Many clicks at once, two app instances, files written during a commit.
import fs from 'node:fs';
import path from 'node:path';
import { git, test, ok, eq, bad, good, raw, rawOk, team, mkRepo, write, read, exists, node, note, here, sleep, snapshot } from './git2-lib.mjs';

const fsckClean = async (d) => { const out = await raw(d, ['fsck', '--no-dangling', '--no-progress']).catch((e) => 'FSCK FAILED ' + e.message); ok(!/error|missing|corrupt|FSCK FAILED/i.test(out), 'repository is intact: ' + out.slice(0, 300)); };

test('H 20 clicks on Commit at once: exactly one commit, 19 plain refusals, nothing corrupted', async () => {
  const d = await mkRepo('h-20');
  for (let k = 0; k < 30; k++) write(d, 'f' + k + '.txt', 'v' + k + '\n');
  const before = Number(await raw(d, ['rev-list', '--count', 'HEAD']));
  const results = await Promise.all(Array.from({ length: 20 }, () => git.commit({ cwd: d, message: 'the one commit' })));
  const oks = results.filter((r) => r.ok);
  eq(oks.length, 1, 'exactly one of 20 commits happened: ' + JSON.stringify(results.map((r) => r.ok || r.error)).slice(0, 400));
  for (const r of results.filter((x) => !x.ok)) { bad(r, 'nothingToCommit', 'a repeated click'); ok(!r.locked, 'no lock error reaches the person'); }
  eq(Number(await raw(d, ['rev-list', '--count', 'HEAD'])), before + 1, 'one new commit in the history');
  eq((await raw(d, ['show', '--name-only', '--format=', 'HEAD'])).split('\n').filter(Boolean).length, 30, 'it holds all 30 files');
  ok(!exists(d, '.git/index.lock'), 'no lock left behind');
  eq(good(await git.info({ cwd: d })).files.length, 0, 'clean');
  await fsckClean(d);
});

test('H Sync pressed during a commit, and every other action fired at once: ordered, no lock errors, no loss', async () => {
  const t = await team('h-sync', { third: false });
  for (let k = 0; k < 200; k++) write(t.me, 'bulk/f' + k + '.txt', 'content ' + k + '\n'.repeat(50));
  const c = git.commit({ cwd: t.me, message: 'big commit' });
  const s = git.sync({ cwd: t.me });
  const p = git.push({ cwd: t.me });
  const i = git.info({ cwd: t.me });
  const [rc, rs, rp, ri] = await Promise.all([c, s, p, i]);
  good(rc, 'commit');
  good(rs, 'sync right behind the commit');
  eq(rs.pushed, true, 'sync ran after the commit and pushed it');
  good(rp, 'push after that has nothing left');
  eq(rp.pushed, false, 'nothing left to push');
  good(ri, 'info during all of it');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/main']), rc.sha, 'the remote has the commit');
  // a storm of mixed writes: every answer is a clean result, never a lock message
  write(t.me, 'a.txt', 'a\n');
  const calls = [];
  for (let k = 0; k < 6; k++) {
    calls.push(git.stash({ cwd: t.me }), git.unstash({ cwd: t.me }), git.commit({ cwd: t.me, message: 'storm ' + k }), git.fetch({ cwd: t.me }), git.info({ cwd: t.me }), git.branches({ cwd: t.me }),
      git.newBranch({ cwd: t.me, name: 'storm-' + k }), git.checkout({ cwd: t.me, name: 'main' }), git.push({ cwd: t.me }), git.pull({ cwd: t.me }), git.diff({ cwd: t.me, path: 'a.txt' }));
    if (k === 2) write(t.me, 'b.txt', 'b\n');
  }
  const all = await Promise.all(calls);
  for (const r of all) ok(r && typeof r.ok === 'boolean' && !r.locked && !/index\.lock|another git/i.test(JSON.stringify(r)), 'storm answer: ' + JSON.stringify(r).slice(0, 300));
  ok(!exists(t.me, '.git/index.lock'), 'no lock left behind');
  // nothing was lost: a.txt and b.txt are in the tree, in a commit or in a stash
  const inTree = (f) => exists(t.me, f);
  const stashes = Number((await raw(t.me, ['stash', 'list'])).split('\n').filter(Boolean).length);
  const everywhere = async (f) => inTree(f) || (await rawOk(t.me, ['cat-file', '-e', 'HEAD:' + f])) || (await raw(t.me, ['log', '--all', '--format=%H', '--', f])).length > 0 || stashes > 0;
  ok(await everywhere('a.txt') && await everywhere('b.txt'), 'both files still exist somewhere');
  await fsckClean(t.me);
});

test('H two app instances commit in the same repository at the same moment', async () => {
  const d = await mkRepo('h-two');
  const child = path.resolve(here, '..', 'b2-commit-child.mjs');
  const rounds = 6;
  const startAt = Date.now() + 1500;
  const [a, b] = await Promise.all([node([child, d, 'alpha', String(startAt), String(rounds)]), node([child, d, 'beta', String(startAt), String(rounds)])]);
  eq([a.code, b.code], [0, 0], 'both instances finished: ' + (a.stderr + b.stderr).slice(0, 300));
  const ra = JSON.parse(a.stdout.trim().split('\n').pop());
  const rb = JSON.parse(b.stdout.trim().split('\n').pop());
  const all = ra.concat(rb);
  const locked = all.filter((r) => r.locked);
  const failed = all.filter((r) => !r.ok && !r.nothing);
  // every file either instance wrote must be committed or still in the folder: nothing vanishes
  const tracked = (await raw(d, ['ls-files'])).split('\n');
  const pending = good(await git.info({ cwd: d })).files.map((f) => f.path);
  for (const who of ['alpha', 'beta']) for (let k = 0; k < rounds; k++) {
    const f = who + '-' + k + '.txt';
    ok(tracked.includes(f) || pending.includes(f), f + ' is committed or still waiting in the folder');
    eq(read(d, f), 'from ' + who + ' round ' + k + '\n', f + ' has its content');
  }
  await fsckClean(d);
  ok(!exists(d, '.git/index.lock'), 'no lock left behind');
  eq(failed.filter((r) => !r.locked).length, 0, 'the only possible refusal is the plain "another Git program" one: ' + JSON.stringify(failed));
  for (const r of locked) ok(/another git program/i.test(r.error), r.error + ' | git said: ' + r.detail);
  note('two instances, ' + rounds + ' commits each at the same moment: ' + all.filter((r) => r.ok).length + ' committed, ' + all.filter((r) => r.nothing).length + ' found their file already committed by the other instance, ' + locked.length + ' refused with the plain lock message after the retries; slowest ' + Math.max(...all.map((r) => r.ms)) + ' ms. No file lost, repository intact.');
}, { serial: true });

test('H an agent writes files while I commit: the commit is consistent and later files wait for the next one', async () => {
  const d = await mkRepo('h-writer');
  let stop = false;
  let n = 0;
  // the writers stop in a finally and after at most 20 s: a failing check must never leave one running (an earlier
  // version kept writing forever after a failure: 500 000 files and a suite process that never ended)
  const deadline = Date.now() + 20000;
  const writer = (async () => { while (!stop && Date.now() < deadline) { write(d, 'agent/out' + (n++) + '.txt', 'agent file ' + n + '\n'); write(d, 'agent/same.txt', 'version ' + n + '\n'); await sleep(3); } })();
  await sleep(150);
  const results = [];
  try {
    for (let k = 0; k < 5; k++) { results.push(await git.commit({ cwd: d, message: 'while writing ' + k })); await sleep(40); }
  } finally {
    stop = true;
    await writer;
  }
  for (const r of results) ok(r.ok || r.nothingToCommit, 'commit during writes: ' + JSON.stringify(r).slice(0, 300));
  ok(results.filter((r) => r.ok).length >= 3, 'commits went through');
  const last = await git.commit({ cwd: d, message: 'the rest' });
  ok(last.ok || last.nothingToCommit, 'final commit');
  eq(good(await git.info({ cwd: d })).files.length, 0, 'everything the agent wrote ended up committed');
  const tracked = (await raw(d, ['ls-files', 'agent'])).split('\n').filter(Boolean).length;
  eq(tracked, n + 1, 'all ' + n + ' agent files plus the rewritten one are in the history');
  eq(await raw(d, ['show', 'HEAD:agent/same.txt']), 'version ' + n, 'the last version of the rewritten file is committed');
  await fsckClean(d);
  // discard while the agent writes: whatever existed at that moment is in the backup, later files simply stay
  stop = false;
  const deadline2 = Date.now() + 20000;
  const w2 = (async () => { let m = 0; while (!stop && Date.now() < deadline2) { write(d, 'agent2/x' + (m++) + '.txt', 'x\n'); await sleep(3); } return m; })();
  await sleep(120);
  let discRes;
  try { discRes = await git.discard({ cwd: d }); } finally { stop = true; }
  const made = await w2;
  const disc = good(discRes);
  const inBackup = disc.backup ? (await raw(d, ['stash', 'show', '--include-untracked', '--name-only', 'stash@{0}'])).split('\n').filter(Boolean).length : 0;
  const still = fs.existsSync(path.join(d, 'agent2')) ? fs.readdirSync(path.join(d, 'agent2')).length : 0;
  ok(inBackup + still >= made, 'every file written around the discard is in the backup (' + inBackup + ') or still in the folder (' + still + '), written ' + made);
});
