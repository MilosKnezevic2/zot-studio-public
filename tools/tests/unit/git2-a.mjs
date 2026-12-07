// b2 suite, part A: every Git action end to end against a local bare remote.
import fs from 'node:fs';
import path from 'node:path';
import { git, test, ok, eq, bad, good, raw, rawOk, rawCommit, mkRepo, mkBare, team, matePush, assertLocalOrigin, write, read, exists, snapshot, diffSnap, lines, note, dir } from './git2-lib.mjs';

test('A commit messages: empty, spaces, 5000 chars, multi-line, unicode, leading dash, leading hash', async () => {
  const d = await mkRepo('a-msg');
  let n = 0;
  const change = () => write(d, 'f' + (++n) + '.txt', 'v' + n + '\n');
  change();
  for (const m of ['', '   ', '\n\n', '\t \r\n', null, undefined, 5, {}, ['x']]) {
    const r = bad(await git.commit({ cwd: d, message: m }), null, 'empty message ' + JSON.stringify(m));
    ok(/message/i.test(r.error), 'says a message is needed: ' + r.error);
  }
  eq(await raw(d, ['rev-list', '--count', 'HEAD']), '1', 'nothing was committed by the refused calls');
  eq((await git.info({ cwd: d })).files.length, 1, 'the change is still there');

  const cases = [
    ['5000 chars', 'x'.repeat(5000)],
    ['multi-line', 'Subject line\n\nBody line one\nBody line two\n\n- a list\n- of things'],
    ['unicode', 'Dodaj \u010d\u0107\u017e\u0161\u0111 \u65e5\u672c\u8a9e \ud83d\ude80 caf\u00e9'],
    ['leading dash', '-m not an option'],
    ['double dash', '--amend --no-verify'],
    ['leading hash', '#123 fix the header'],
    ['hash line in body', 'Subject\n\n# this line must stay\nlast'],
    ['quotes and shell characters', 'fix "quotes" & `ticks` $(calc) ; | > < %PATH% ^ !'],
    ['surrounding blank space', '  \n  padded subject  \n\n'],
    ['CRLF message', 'Windows subject\r\n\r\nWindows body'],
  ];
  for (const [label, m] of cases) {
    change();
    const before = await raw(d, ['rev-list', '--count', 'HEAD']);
    const r = good(await git.commit({ cwd: d, message: m }), 'commit ' + label);
    ok(/^[0-9a-f]{40}$/.test(r.sha), 'sha returned for ' + label);
    eq(Number(await raw(d, ['rev-list', '--count', 'HEAD'])), Number(before) + 1, 'exactly one commit for ' + label);
    const stored = await raw(d, ['log', '-1', '--format=%B']);
    const want = m.trim().replace(/\r\n/g, '\n');
    eq(stored.replace(/\r\n/g, '\n').trim(), want, 'message stored exactly for ' + label);
    eq((await git.info({ cwd: d })).files.length, 0, 'clean after ' + label);
  }
  const subjects = (await raw(d, ['log', '--format=%s'])).split('\n');
  ok(subjects.includes('-m not an option') && subjects.includes('--amend --no-verify'), 'messages that look like options are stored as messages');
  ok(subjects.includes('first'), 'the first commit was not amended');
  eq(subjects.length, cases.length + 1, 'one commit per message, none amended');
  // too long
  change();
  bad(await git.commit({ cwd: d, message: 'y'.repeat(20001) }), null, 'message over the limit');
  eq((await git.info({ cwd: d })).files.length, 1, 'refused long message keeps the change');
  // nothing to commit
  good(await git.commit({ cwd: d, message: 'last' }));
  bad(await git.commit({ cwd: d, message: 'again' }), 'nothingToCommit', 'nothing to commit');
  // the log shows the long subject without breaking
  const lg = good(await git.log({ cwd: d, limit: 50 }));
  ok(lg.commits.some((c) => c.msg.length === 5000), 'log returns the long subject');
  ok(lg.commits.every((c) => !/\n/.test(c.msg)), 'log subjects are one line each');
});

test('A commit and push with automatic upstream, push, pull, fetch, sync against a local remote', async () => {
  const t = await team('a-net');
  await assertLocalOrigin(t.me);
  // a brand new branch has no upstream: commit & push must create it
  good(await git.newBranch({ cwd: t.me, name: 'feature/login' }));
  write(t.me, 'login.txt', 'login\n');
  const c = good(await git.commit({ cwd: t.me, message: 'add login', push: true }), 'commit and push');
  eq([c.committed, c.pushed], [true, true], 'flags');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/feature/login']), c.sha, 'the remote has the commit');
  let i = good(await git.info({ cwd: t.me }));
  eq([i.branch, i.upstream, i.ahead, i.behind], ['feature/login', 'origin/feature/login', 0, 0], 'upstream was set automatically');
  // push with nothing new
  const p0 = good(await git.push({ cwd: t.me }));
  eq(p0.pushed, false, 'nothing to push');
  // plain commit then push
  write(t.me, 'login.txt', 'login\nmore\n');
  good(await git.commit({ cwd: t.me, message: 'more login' }));
  i = good(await git.info({ cwd: t.me }));
  eq([i.ahead, i.behind], [1, 0], 'one commit ahead');
  const p1 = good(await git.push({ cwd: t.me }));
  eq(p1.pushed, true, 'pushed');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/feature/login']), await raw(t.me, ['rev-parse', 'HEAD']), 'remote updated');
  // teammate pushes to the same branch: fetch shows behind, pull brings it in
  await raw(t.ana, ['fetch', '-q', 'origin']);
  await raw(t.ana, ['checkout', '-q', 'feature/login']);
  await matePush(t.ana, { 'ana.txt': 'from ana\n' }, 'ana adds a file');
  i = good(await git.info({ cwd: t.me }));
  eq(i.behind, 0, 'not known before a fetch');
  good(await git.fetch({ cwd: t.me }));
  i = good(await git.info({ cwd: t.me }));
  eq([i.ahead, i.behind], [0, 1], 'behind after fetch');
  ok(!exists(t.me, 'ana.txt'), 'fetch does not touch the files');
  const pl = good(await git.pull({ cwd: t.me }));
  eq(pl.updated, true, 'pull updated');
  eq(read(t.me, 'ana.txt'), 'from ana\n', 'teammate file arrived');
  const pl2 = good(await git.pull({ cwd: t.me }));
  eq(pl2.updated, false, 'second pull has nothing');
  // sync = pull then push
  await matePush(t.ana, { 'ana2.txt': 'two\n' }, 'ana again');
  const s0 = good(await git.sync({ cwd: t.me }), 'sync that only pulls');
  eq([s0.pulled, s0.pushed], [true, false], 'sync pulled');
  write(t.me, 'mine.txt', 'mine\n');
  good(await git.commit({ cwd: t.me, message: 'mine' }));
  const s1 = good(await git.sync({ cwd: t.me }), 'sync that only pushes');
  eq([s1.pulled, s1.pushed], [false, true], 'sync pushed');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/feature/login']), await raw(t.me, ['rev-parse', 'HEAD']), 'in sync');
  // sync on a branch that is not online yet: pushes it
  good(await git.newBranch({ cwd: t.me, name: 'fresh' }));
  write(t.me, 'fresh.txt', 'x\n');
  good(await git.commit({ cwd: t.me, message: 'fresh' }));
  const s2 = good(await git.sync({ cwd: t.me }), 'sync on a new branch');
  eq(s2.pushed, true, 'new branch pushed by sync');
  ok(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/fresh']), 'branch exists online');
  // uncommitted changes survive pull and sync
  write(t.me, 'wip.txt', 'work in progress\n');
  write(t.me, 'fresh.txt', 'x\nlocal edit\n');
  await raw(t.ana, ['fetch', '-q', 'origin']);
  await raw(t.ana, ['checkout', '-q', 'fresh']);
  await matePush(t.ana, { 'other.txt': 'other\n' }, 'ana on fresh');
  good(await git.sync({ cwd: t.me }), 'sync with unrelated local edits');
  eq([read(t.me, 'wip.txt'), read(t.me, 'fresh.txt'), read(t.me, 'other.txt')], ['work in progress\n', 'x\nlocal edit\n', 'other\n'], 'local edits kept, teammate file arrived');
});

test('A stash and restore stash: tracked, untracked, staged, binary, nested; several stashes; clash on restore', async () => {
  const d = await mkRepo('a-stash');
  write(d, 'keep.txt', lines(5));
  write(d, 'dir/inner.txt', 'inner\n');
  await rawCommit(d, 'base');
  const bin = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 7) % 256));
  write(d, 'keep.txt', lines(5) + 'changed\n');
  write(d, 'new file.txt', 'new\n');
  write(d, 'dir/deep/er/x.txt', 'deep\n');
  write(d, 'img.bin', bin);
  write(d, 'empty.txt', '');
  fs.rmSync(path.join(d, 'dir/inner.txt'));
  write(d, 'staged.txt', 'staged\n');
  await raw(d, ['add', 'staged.txt']);
  const before = snapshot(d);
  const s = good(await git.stash({ cwd: d }));
  ok(/^studio-stash /.test(s.label), 'default label: ' + s.label);
  let i = good(await git.info({ cwd: d }));
  eq([i.files.length, i.stashCount], [0, 1], 'clean tree, one stash');
  ok(exists(d, 'dir/inner.txt') && !exists(d, 'new file.txt') && !exists(d, 'img.bin'), 'tree is back at the last commit');
  bad(await git.stash({ cwd: d }), 'nothingToStash', 'nothing to stash');
  good(await git.unstash({ cwd: d }));
  eq(diffSnap(before, snapshot(d)), [], 'everything is back byte for byte');
  eq(good(await git.info({ cwd: d })).stashCount, 0, 'stash used up');
  bad(await git.unstash({ cwd: d }), 'nothingToUnstash', 'nothing to restore');
  // two stashes: the newest comes back first, an index picks another
  good(await git.stash({ cwd: d, message: 'first pile' }));
  write(d, 'second.txt', 'second\n');
  good(await git.stash({ cwd: d, message: 'second pile\nwith a newline' }));
  eq(good(await git.info({ cwd: d })).stashCount, 2, 'two stashes');
  ok(!/\n/.test(await raw(d, ['stash', 'list', '-n', '1', '--format=%gs'])), 'stash label is one line');
  for (const index of [-1, 2, 1.5, 'x', '0; rm', {}]) bad(await git.unstash({ cwd: d, index }), null, 'bad stash index ' + JSON.stringify(index));
  good(await git.unstash({ cwd: d, index: 1 }));
  eq(diffSnap(before, snapshot(d)), [], 'the older stash restored exactly');
  // restoring on top of a file that now exists: refused, the stash is kept, nothing is overwritten
  write(d, 'second.txt', 'my own second\n');
  const r = bad(await git.unstash({ cwd: d }), null, 'unstash onto an existing untracked file');
  eq(read(d, 'second.txt'), 'my own second\n', 'my file was not overwritten');
  eq(good(await git.info({ cwd: d })).stashCount, 1, 'the stash is still there');
  ok(/kept|still/i.test(r.error), 'says the saved changes are kept: ' + r.error);
});

test('A new branch: from current, from default (latest online copy), invalid names, existing names', async () => {
  const t = await team('a-newbranch');
  // every invalid name is refused and nothing is created
  const invalid = ['', ' ', 'a b', '-x', '--orphan', '-', 'a..b', 'a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', '@', 'HEAD', 'a@{b', '/a', 'a/', 'a//b', 'a.', 'a.lock', 'a.lock/b', '.a', 'a/.b', 'a\tb', 'a\nb', 'a\u0000b', 'a\u007fb', 'x'.repeat(201),
    'a;b c', 'a && calc', '$(calc)x y', '`calc` x', 'a|b c', null, undefined, 7, {}, ['a'], true];
  const refsBefore = await raw(t.me, ['for-each-ref', '--format=%(refname)']);
  for (const name of invalid) {
    const r = bad(await git.newBranch({ cwd: t.me, name }), 'invalidName', 'newBranch ' + JSON.stringify(name));
    ok(r.error.length < 200, 'short message for ' + JSON.stringify(name));
    bad(await git.checkout({ cwd: t.me, name }), 'invalidName', 'checkout ' + JSON.stringify(name));
    bad(await git.deleteBranch({ cwd: t.me, name }), 'invalidName', 'deleteBranch ' + JSON.stringify(name));
    bad(await git.newBranch({ cwd: t.me, name: 'fine', from: name === '' || name == null ? '-bad' : name }), null, 'newBranch from ' + JSON.stringify(name));
  }
  eq(await raw(t.me, ['for-each-ref', '--format=%(refname)']), refsBefore, 'no ref was created or removed');
  eq(await raw(t.me, ['rev-parse', '--abbrev-ref', 'HEAD']), 'main', 'still on main');
  // names with shell characters that Git itself allows are plain names, never commands
  for (const name of ['a;b', 'a&b', 'a&&calc', 'x$(calc)', 'x`calc`', 'a|b', 'a%PATH%b', "it's", 'a"b', 'a(b)', 'caf\u00e9/\u65e5\u672c']) {
    const r = await git.newBranch({ cwd: t.me, name, from: 'main' });
    if (r.ok) {
      eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), name, 'on the oddly named branch ' + name);
      good(await git.checkout({ cwd: t.me, name: 'main' }));
      good(await git.deleteBranch({ cwd: t.me, name }), 'delete ' + name);
    } else bad(r, 'invalidName', 'odd name refused cleanly ' + name);
  }
  // from the current branch: carries local commits and uncommitted work
  write(t.me, 'local.txt', 'local commit\n');
  good(await git.commit({ cwd: t.me, message: 'local only' }));
  write(t.me, 'wip.txt', 'not committed\n');
  const mainSha = await raw(t.me, ['rev-parse', 'main']);
  good(await git.newBranch({ cwd: t.me, name: 'from-current' }));
  eq(await raw(t.me, ['rev-parse', 'HEAD']), mainSha, 'starts at the current commit');
  eq(read(t.me, 'wip.txt'), 'not committed\n', 'uncommitted work came along');
  // an existing name (local) is refused, also in another letter case on Windows
  bad(await git.newBranch({ cwd: t.me, name: 'main' }), 'exists', 'existing name');
  bad(await git.newBranch({ cwd: t.me, name: 'from-current' }), 'exists', 'existing current name');
  const up = await git.newBranch({ cwd: t.me, name: 'MAIN' });
  if (up.ok) { note('newBranch MAIN next to main succeeded (file system is case sensitive here)'); good(await git.checkout({ cwd: t.me, name: 'from-current' })); } else bad(up, null, 'case clash refused cleanly');
  eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), up.ok ? 'from-current' : 'from-current', 'still on from-current');
  // a name that clashes with a folder of branches
  good(await git.newBranch({ cwd: t.me, name: 'feat/one' }));
  bad(await git.newBranch({ cwd: t.me, name: 'feat' }), null, 'feat clashes with feat/one');
  bad(await git.newBranch({ cwd: t.me, name: 'feat/one/two' }), null, 'feat/one/two clashes with feat/one');
  eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), 'feat/one', 'failed creation does not move HEAD');
  eq(read(t.me, 'wip.txt'), 'not committed\n', 'uncommitted work untouched by refused calls');
  // from the default branch: when local main is only behind, the online copy is used
  good(await git.stash({ cwd: t.me }));
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  await raw(t.me, ['reset', '-q', '--hard', 'origin/main']);
  await matePush(t.ana, { 'ana.txt': 'ana\n' }, 'ana on main');
  good(await git.fetch({ cwd: t.me }));
  good(await git.checkout({ cwd: t.me, name: 'feat/one' }));
  good(await git.newBranch({ cwd: t.me, name: 'from-default', from: 'main' }));
  eq(await raw(t.me, ['rev-parse', 'HEAD']), await raw(t.origin, ['rev-parse', 'refs/heads/main']), 'starts from the latest online main');
  eq(good(await git.info({ cwd: t.me })).upstream, null, 'the new branch does not track main');
  // from a default branch that has its own local commits: the local one is used (nothing is dropped)
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  good(await git.pull({ cwd: t.me }));
  write(t.me, 'unpushed.txt', 'u\n');
  good(await git.commit({ cwd: t.me, message: 'unpushed on main' }));
  good(await git.newBranch({ cwd: t.me, name: 'from-local-main', from: 'main' }));
  ok(exists(t.me, 'unpushed.txt'), 'local commits of main are in the new branch');
  // starting points that do not exist
  bad(await git.newBranch({ cwd: t.me, name: 'nowhere', from: 'no-such-branch' }), 'notFound', 'missing start');
  ok(!(await rawOk(t.me, ['rev-parse', '--verify', 'refs/heads/nowhere'])), 'nothing created from a missing start');
}, { timeout: 110000 }); // about 200 git calls in a row: 33 to 41 s while the other parts run beside it

test('A checkout: local, remote-only, blocked by local changes, stash and switch loses nothing', async () => {
  const t = await team('a-checkout', { files: { 'shared.txt': lines(6), 'other.txt': 'other\n' } });
  // teammate creates a branch that exists only online
  await raw(t.ana, ['checkout', '-q', '-b', 'ana/feature']);
  await matePush(t.ana, { 'shared.txt': lines(6).replace('line3', 'line3 by ana'), 'ana-only.txt': 'ana\n' }, 'ana feature');
  good(await git.fetch({ cwd: t.me }));
  const b = good(await git.branches({ cwd: t.me }));
  const remoteOnly = b.branches.find((x) => x.name === 'ana/feature');
  eq([remoteOnly.local, remoteOnly.remote], [false, true], 'listed as remote-only');
  // local checkout
  good(await git.newBranch({ cwd: t.me, name: 'mine' }));
  eq(good(await git.checkout({ cwd: t.me, name: 'main' })).branch, 'main', 'back to main');
  ok(/already/i.test(good(await git.checkout({ cwd: t.me, name: 'main' })).message), 'already there');
  // conflicting local changes: refused with the file named, nothing touched
  write(t.me, 'shared.txt', lines(6).replace('line3', 'line3 MY EDIT'));
  write(t.me, 'untracked.txt', 'untracked\n');
  write(t.me, 'ana-only.txt', 'my own file with the same name\n');
  const before = snapshot(t.me);
  const r = bad(await git.checkout({ cwd: t.me, name: 'ana/feature' }), 'wouldOverwrite', 'blocked checkout');
  ok(r.files.includes('shared.txt') || r.files.includes('ana-only.txt'), 'names the file: ' + JSON.stringify(r.files));
  ok(/commit or stash/i.test(r.error), 'says what to do: ' + r.error);
  eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), 'main', 'still on main');
  eq(diffSnap(before, snapshot(t.me)), [], 'no file was touched');
  ok(!(await rawOk(t.me, ['rev-parse', '--verify', 'refs/heads/ana/feature'])), 'no half-made local branch');
  // what the UI offers: stash, then switch
  good(await git.stash({ cwd: t.me }));
  const co = good(await git.checkout({ cwd: t.me, name: 'ana/feature' }), 'checkout after stash');
  eq(co.branch, 'ana/feature', 'on the teammate branch');
  eq(good(await git.info({ cwd: t.me })).upstream, 'origin/ana/feature', 'tracking was set for the remote-only branch');
  eq(read(t.me, 'ana-only.txt'), 'ana\n', 'teammate file is here');
  eq(good(await git.info({ cwd: t.me })).stashCount, 1, 'my work waits in the stash');
  // going back and restoring gives everything back, byte for byte
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  good(await git.unstash({ cwd: t.me }));
  eq(diffSnap(before, snapshot(t.me)), [], 'all local work is back exactly');
  // remote-only branch by its full remote name
  await raw(t.ben, ['checkout', '-q', '-b', 'ben/topic']);
  await matePush(t.ben, { 'ben.txt': 'ben\n' }, 'ben topic');
  good(await git.stash({ cwd: t.me }));
  good(await git.fetch({ cwd: t.me }));
  eq(good(await git.checkout({ cwd: t.me, name: 'origin/ben/topic' })).branch, 'ben/topic', 'origin/ prefix resolves to the short name');
  bad(await git.checkout({ cwd: t.me, name: 'does/not/exist' }), 'notFound', 'missing branch');
  eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), 'ben/topic', 'failed checkout does not move');
});

test('A delete branch: current, protected, unmerged without and with force, merged, with the remote copy', async () => {
  const t = await team('a-delete');
  bad(await git.deleteBranch({ cwd: t.me, name: 'main' }), 'current', 'current branch');
  good(await git.newBranch({ cwd: t.me, name: 'work' }));
  for (const name of ['main', 'master', 'default', 'release/1.0']) {
    if (name !== 'main') await raw(t.me, ['branch', name]);
    bad(await git.deleteBranch({ cwd: t.me, name }), 'protected', 'protected ' + name);
    bad(await git.deleteBranch({ cwd: t.me, name, force: true, remote: true }), 'protected', 'protected even with force ' + name);
    ok(await rawOk(t.me, ['rev-parse', '--verify', 'refs/heads/' + name]), name + ' still exists');
  }
  bad(await git.deleteBranch({ cwd: t.me, name: 'work' }), 'current', 'the branch I am on');
  bad(await git.deleteBranch({ cwd: t.me, name: 'nope' }), 'notFound', 'missing branch');
  // unmerged local work
  write(t.me, 'w.txt', 'w\n');
  good(await git.commit({ cwd: t.me, message: 'work commit' }));
  const workSha = await raw(t.me, ['rev-parse', 'work']);
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  const un = bad(await git.deleteBranch({ cwd: t.me, name: 'work' }), 'unmerged', 'unmerged without force');
  ok(/not merged/i.test(un.error) && /lose/i.test(un.error), un.error);
  eq(await raw(t.me, ['rev-parse', 'work']), workSha, 'unmerged branch untouched');
  const forced = good(await git.deleteBranch({ cwd: t.me, name: 'work', force: true }), 'unmerged with force');
  eq([forced.localDeleted, forced.remoteDeleted], [true, false], 'only local');
  ok(!(await rawOk(t.me, ['rev-parse', '--verify', 'refs/heads/work'])), 'gone');
  // merged into the default branch, but I am standing somewhere else: this is safe and must not need force
  good(await git.newBranch({ cwd: t.me, name: 'done', from: 'main' }));
  write(t.me, 'done.txt', 'done\n');
  good(await git.commit({ cwd: t.me, message: 'done work' }));
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  await raw(t.me, ['merge', '-q', '--no-ff', '-m', 'merge done', 'done']);
  good(await git.newBranch({ cwd: t.me, name: 'elsewhere', from: 'main' }));
  await raw(t.me, ['reset', '-q', '--hard', 'HEAD~1']);
  const br = good(await git.branches({ cwd: t.me }));
  eq(br.branches.find((x) => x.name === 'done').merged, true, 'the list says it is merged');
  good(await git.deleteBranch({ cwd: t.me, name: 'done' }), 'a branch merged into main deletes without force from anywhere');
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  // with the remote copy
  good(await git.newBranch({ cwd: t.me, name: 'shared-topic' }));
  write(t.me, 's.txt', 's\n');
  good(await git.commit({ cwd: t.me, message: 'shared topic', push: true }));
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  ok(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/shared-topic']), 'online before');
  const keepRemote = bad(await git.deleteBranch({ cwd: t.me, name: 'shared-topic', remote: true }), 'unmerged', 'remote copy has unmerged work');
  ok(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/shared-topic']) && await rawOk(t.me, ['rev-parse', '--verify', 'refs/heads/shared-topic']), 'both copies kept: ' + keepRemote.error);
  const both = good(await git.deleteBranch({ cwd: t.me, name: 'shared-topic', remote: true, force: true }), 'delete here and online');
  eq([both.localDeleted, both.remoteDeleted], [true, true], 'both');
  ok(!(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/shared-topic'])), 'gone online');
  ok(/online/i.test(both.message), both.message);
  // only the local copy: the online one stays
  good(await git.newBranch({ cwd: t.me, name: 'local-delete' }));
  write(t.me, 'l.txt', 'l\n');
  good(await git.commit({ cwd: t.me, message: 'l', push: true }));
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  good(await git.deleteBranch({ cwd: t.me, name: 'local-delete', force: true }));
  ok(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/local-delete']), 'online copy kept when not asked');
  // a branch that exists only online
  good(await git.deleteBranch({ cwd: t.me, name: 'local-delete', remote: true, force: true }), 'delete an online-only branch');
  ok(!(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/local-delete'])), 'online-only branch gone');
  // the default branch of the remote is protected even under another name
  await raw(t.me, ['branch', 'trunk']);
  await raw(t.me, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);
  good(await git.deleteBranch({ cwd: t.me, name: 'trunk' }), 'an ordinary branch named trunk can go');
});

test('A undo last commit: refused when pushed, changes come back intact when not', async () => {
  const t = await team('a-undo', { files: { 'a.txt': lines(4) } });
  // pushed: refused
  write(t.me, 'a.txt', lines(4) + 'pushed\n');
  good(await git.commit({ cwd: t.me, message: 'pushed commit', push: true }));
  const head = await raw(t.me, ['rev-parse', 'HEAD']);
  const r = bad(await git.undoCommit({ cwd: t.me }), 'pushed', 'undo a pushed commit');
  ok(/online/i.test(r.error), r.error);
  eq(await raw(t.me, ['rev-parse', 'HEAD']), head, 'nothing moved');
  // unpushed: everything the commit contained is back as changes, plus what was uncommitted on top
  const bin = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 13) % 256));
  write(t.me, 'a.txt', lines(4) + 'pushed\nlocal\n');
  write(t.me, 'new dir/n\u00e9w.txt', 'new\r\nwith crlf\r\n');
  write(t.me, 'pic.bin', bin);
  fs.rmSync(path.join(t.me, 'README.md'));
  const committedState = snapshot(t.me);
  good(await git.commit({ cwd: t.me, message: 'local commit to undo' }));
  write(t.me, 'later.txt', 'made after the commit\n');
  write(t.me, 'a.txt', lines(4) + 'pushed\nlocal\nand later\n');
  const full = snapshot(t.me);
  const u = good(await git.undoCommit({ cwd: t.me }), 'undo unpushed');
  ok(/^[0-9a-f]{40}$/.test(u.undone), 'reports the undone commit');
  eq(await raw(t.me, ['rev-parse', 'HEAD']), head, 'HEAD is the pushed commit again');
  eq(diffSnap(full, snapshot(t.me)), [], 'every file is exactly as it was');
  const i = good(await git.info({ cwd: t.me }));
  eq(i.files.map((f) => f.path).sort(), ['README.md', 'a.txt', 'later.txt', 'new dir/n\u00e9w.txt', 'pic.bin'].sort(), 'all changes are listed again');
  eq(i.ahead, 0, 'nothing ahead any more');
  // committing again gives the same content
  good(await git.commit({ cwd: t.me, message: 'again' }));
  eq(Object.keys(committedState).length > 0, true, 'sanity');
  eq(diffSnap(full, snapshot(t.me)), [], 'still the same after committing again');
  // now undo again is allowed (unpushed), and a second undo is refused (pushed)
  good(await git.undoCommit({ cwd: t.me }));
  bad(await git.undoCommit({ cwd: t.me }), 'pushed', 'second undo hits the pushed commit');
  // first commit and merge commit
  const solo = await mkRepo('a-undo-solo');
  bad(await git.undoCommit({ cwd: solo }), 'firstCommit', 'first commit');
  const unborn = await mkRepo('a-undo-unborn', { commit: false });
  bad(await git.undoCommit({ cwd: unborn }), 'noCommits', 'no commit');
  // a commit that is on another remote branch only counts as pushed too
  good(await git.commit({ cwd: t.me, message: 'again 2' }));
  await raw(t.me, ['push', '-q', 'origin', 'HEAD:refs/heads/backup-copy']);
  bad(await git.undoCommit({ cwd: t.me }), 'pushed', 'commit that is online under another branch name');
});

test('A discard all: backup stash holds every file including untracked, restore is byte for byte', async () => {
  const d = await mkRepo('a-discard');
  write(d, '.gitignore', 'ignored/\n*.log\n');
  write(d, 'tracked.txt', lines(10));
  write(d, 'to delete.txt', 'bye\n');
  write(d, 'dir/a/b/c.txt', 'c\n');
  write(d, 'bin.dat', Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
  await rawCommit(d, 'base');
  const cleanState = snapshot(d);
  // every kind of change
  write(d, 'tracked.txt', lines(10).replace('line5', 'line5 edited'));
  fs.rmSync(path.join(d, 'to delete.txt'));
  write(d, 'untracked one.txt', 'one\n');
  write(d, 'new/deep/tree/\u0161\u0111\u010d.txt', 'unicode \u65e5\u672c\n');
  write(d, 'empty.txt', '');
  write(d, 'crlf.txt', 'a\r\nb\r\n');
  write(d, 'no-newline.txt', 'no newline at the end');
  write(d, 'big.bin', Buffer.alloc(3 * 1024 * 1024, 7));
  write(d, 'bin.dat', Buffer.from(Array.from({ length: 1000 }, (_, i) => (i * 3) % 256)));
  write(d, 'staged-new.txt', 'staged\n');
  await raw(d, ['add', 'staged-new.txt']);
  fs.renameSync(path.join(d, 'dir/a/b/c.txt'), path.join(d, 'dir/a/b/renamed.txt'));
  write(d, 'ignored/secret.txt', 'ignored stays\n');
  write(d, 'debug.log', 'ignored log\n');
  const dirty = snapshot(d);
  const listed = good(await git.info({ cwd: d })).files.length;
  const r = good(await git.discard({ cwd: d }), 'discard');
  ok(/^studio-backup \d{4}-\d\d-\d\dT/.test(r.backup), 'backup label: ' + r.backup);
  eq(r.discarded, listed, 'reports the number of files');
  const i = good(await git.info({ cwd: d }));
  eq([i.files.length, i.stashCount], [0, 1], 'clean tree and one backup');
  const afterDiscard = snapshot(d, (p) => p.startsWith('ignored/') || p.endsWith('.log'));
  eq(diffSnap(cleanState, afterDiscard), [], 'the folder equals the last commit');
  eq([read(d, 'ignored/secret.txt'), read(d, 'debug.log')], ['ignored stays\n', 'ignored log\n'], 'ignored files are never touched');
  // the backup holds every changed and every untracked file
  const inStash = (await raw(d, ['stash', 'show', '--include-untracked', '--name-only', 'stash@{0}'])).split('\n').filter(Boolean).sort();
  for (const f of ['tracked.txt', 'to delete.txt', 'untracked one.txt', 'new/deep/tree/\u0161\u0111\u010d.txt', 'empty.txt', 'crlf.txt', 'no-newline.txt', 'big.bin', 'bin.dat', 'staged-new.txt', 'dir/a/b/renamed.txt']) {
    ok(inStash.includes(f), 'backup contains ' + f + ' (has: ' + inStash.join(', ') + ')');
  }
  ok(/studio-backup/.test(await raw(d, ['stash', 'list', '--format=%gs'])), 'named studio-backup');
  // restoring brings everything back byte for byte
  good(await git.unstash({ cwd: d }));
  eq(diffSnap(dirty, snapshot(d)), [], 'restored byte for byte');
  eq(good(await git.info({ cwd: d })).stashCount, 0, 'backup used up');
  // discard twice keeps two separate backups
  good(await git.discard({ cwd: d }));
  write(d, 'second-round.txt', 'x\n');
  await new Promise((res) => setTimeout(res, 15));
  good(await git.discard({ cwd: d }));
  eq(good(await git.info({ cwd: d })).stashCount, 2, 'two backups');
  eq(good(await git.discard({ cwd: d })).discarded, 0, 'nothing to discard is fine');
  good(await git.unstash({ cwd: d, index: 1 }));
  eq(diffSnap(dirty, snapshot(d)), [], 'the older backup restores the first state exactly');
  // unborn repository: refuses instead of deleting
  const unborn = await mkRepo('a-discard-unborn', { commit: false });
  write(unborn, 'only.txt', 'only copy\n');
  bad(await git.discard({ cwd: unborn }), 'noCommits', 'discard without commits');
  eq(read(unborn, 'only.txt'), 'only copy\n', 'file kept');
});

test('A discard and stash with Windows line-ending conversion turned on (core.autocrlf=true)', async () => {
  const d = await mkRepo('a-autocrlf');
  await raw(d, ['config', 'core.autocrlf', 'true']);
  write(d, 'crlf.txt', 'a\r\nb\r\n');
  await rawCommit(d, 'base');
  write(d, 'crlf.txt', 'a\r\nb\r\nc\r\n');
  write(d, 'new-crlf.txt', 'x\r\ny\r\n');
  write(d, 'new-lf.txt', 'x\ny\n');
  write(d, 'bin.dat', Buffer.from([0, 13, 10, 0, 10, 255]));
  const dirty = snapshot(d);
  good(await git.discard({ cwd: d }));
  eq(read(d, 'crlf.txt'), 'a\r\nb\r\n', 'back at the commit');
  good(await git.unstash({ cwd: d }));
  const diff = diffSnap(dirty, snapshot(d));
  ok(!diff.includes('changed crlf.txt') && !diff.includes('changed new-crlf.txt') && !diff.includes('changed bin.dat'), 'CRLF and binary files come back exactly: ' + diff.join(', '));
  ok(diff.every((x) => x === 'changed new-lf.txt'), 'nothing else differs: ' + diff.join(', '));
  if (diff.length) {
    eq(read(d, 'new-lf.txt'), 'x\r\ny\r\n', 'only the line endings were converted');
    note('With core.autocrlf=true (the Git for Windows default) a NEW text file that used LF comes back from the backup stash with CRLF line endings. Content is identical, bytes are not. This is Git\'s own conversion (the same happens on commit + checkout), not something Studio adds.');
  }
});
