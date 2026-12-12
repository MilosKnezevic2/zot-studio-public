// b2 suite, part C: repository states.
import fs from 'node:fs';
import path from 'node:path';
import { git, test, ok, eq, bad, good, raw, rawOk, rawCommit, mkRepo, team, write, read, exists, snapshot, diffSnap, lines, timed, note, SLOWER, dir, fileOf, samePath, BASE } from './git2-lib.mjs';

const WRITES = (cwd) => [
  ['commit', () => git.commit({ cwd, message: 'm' })], ['stash', () => git.stash({ cwd })], ['unstash', () => git.unstash({ cwd })], ['discard', () => git.discard({ cwd })],
  ['undoCommit', () => git.undoCommit({ cwd })], ['newBranch', () => git.newBranch({ cwd, name: 'nb' })], ['checkout', () => git.checkout({ cwd, name: 'main' })],
  ['deleteBranch', () => git.deleteBranch({ cwd, name: 'x' })], ['fetch', () => git.fetch({ cwd })], ['pull', () => git.pull({ cwd })], ['push', () => git.push({ cwd })], ['sync', () => git.sync({ cwd })],
  ['abortMerge', () => git.abortMerge({ cwd })],
];

test('C no repository: every read and write answers plainly, nothing is created', async () => {
  const d = dir('c-plain');
  write(d, 'a.txt', 'a\n');
  const i = good(await git.info({ cwd: d }));
  eq([i.isRepo, i.root, i.files.length], [false, null, 0], 'plain folder');
  for (const [name, call] of WRITES(d)) { const r = bad(await call(), 'notRepo', name + ' in a plain folder'); ok(/not a git project/i.test(r.error), r.error); }
  bad(await git.diff({ cwd: d, path: 'a.txt' }), 'notRepo');
  bad(await git.branches({ cwd: d }), 'notRepo');
  bad(await git.log({ cwd: d }), 'notRepo');
  ok(!exists(d, '.git'), 'nothing was initialised by accident');
});

test('C repository without commits', async () => {
  const d = await mkRepo('c-unborn', { commit: false });
  write(d, 'first.txt', 'one\ntwo\n');
  write(d, 'sub/second.txt', 'x\n');
  const i = good(await git.info({ cwd: d }));
  eq([i.isRepo, i.unborn, i.lastCommit, i.branch, i.detached], [true, true, null, 'main', false], 'unborn');
  eq(i.files.map((f) => [f.path, f.status, f.add]), [['first.txt', '?', 2], ['sub/second.txt', '?', 1]], 'files listed with counts');
  eq(good(await git.diff({ cwd: d, path: 'first.txt' })).rows.filter((r) => r.t === '+').length, 2, 'diff of a new file');
  eq(good(await git.log({ cwd: d })).commits, [], 'empty history');
  eq(good(await git.branches({ cwd: d })).branches, [], 'no branches yet');
  for (const name of ['stash', 'discard', 'undoCommit', 'push']) bad(await git[name]({ cwd: d }), 'noCommits', name + ' without commits');
  bad(await git.pull({ cwd: d }), 'noRemote', 'pull without a remote');
  eq([read(d, 'first.txt'), read(d, 'sub/second.txt')], ['one\ntwo\n', 'x\n'], 'no file was touched');
  // staged files show too
  await raw(d, ['add', 'first.txt']);
  eq(fileOf(good(await git.info({ cwd: d })), 'first.txt').status, 'A', 'staged file in an unborn repo');
  eq(good(await git.diff({ cwd: d, path: 'first.txt' })).rows.filter((r) => r.t === '+').length, 2, 'diff of a staged file without commits');
  good(await git.commit({ cwd: d, message: 'the first commit' }));
  const j = good(await git.info({ cwd: d }));
  eq([j.unborn, j.files.length, j.lastCommit.msg], [false, 0, 'the first commit'], 'first commit made');
});

test('C detached HEAD', async () => {
  const t = await team('c-detached', { third: false });
  write(t.me, 'b.txt', 'b\n');
  good(await git.commit({ cwd: t.me, message: 'second' }));
  const first = await raw(t.me, ['rev-parse', 'HEAD~1']);
  await raw(t.me, ['checkout', '-q', first]);
  const i = good(await git.info({ cwd: t.me }));
  eq([i.detached, i.branch, i.upstream], [true, first.slice(0, 7), null], 'detached');
  eq(good(await git.branches({ cwd: t.me })).current, null, 'no current branch');
  for (const name of ['push', 'pull', 'sync']) bad(await git[name]({ cwd: t.me }), 'detached', name + ' while detached');
  // committing is possible, and a new branch saves the work
  write(t.me, 'loose.txt', 'loose\n');
  const c = good(await git.commit({ cwd: t.me, message: 'made while detached' }));
  good(await git.newBranch({ cwd: t.me, name: 'rescued' }));
  eq(await raw(t.me, ['rev-parse', 'rescued']), c.sha, 'the branch holds the detached commit');
  eq(good(await git.info({ cwd: t.me })).detached, false, 'on a branch again');
  // leaving a detached commit behind does not lose uncommitted work
  await raw(t.me, ['checkout', '-q', first]);
  write(t.me, 'wip.txt', 'wip\n');
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  eq(read(t.me, 'wip.txt'), 'wip\n', 'uncommitted file came along');
});

test('C unfinished rebase: reported, commit refused, cancel restores everything', async () => {
  const d = await mkRepo('c-rebase');
  write(d, 'f.txt', lines(6));
  await rawCommit(d, 'base');
  await raw(d, ['checkout', '-q', '-b', 'topic']);
  write(d, 'f.txt', lines(6).replace('line3', 'line3 TOPIC'));
  await rawCommit(d, 'topic change');
  const topic = await raw(d, ['rev-parse', 'HEAD']);
  await raw(d, ['checkout', '-q', 'main']);
  write(d, 'f.txt', lines(6).replace('line3', 'line3 MAIN'));
  await rawCommit(d, 'main change');
  await raw(d, ['checkout', '-q', 'topic']);
  ok(!(await rawOk(d, ['rebase', 'main'])), 'the rebase stops on a conflict');
  const i = good(await git.info({ cwd: d }));
  eq([i.operation, i.conflicts], ['rebase', 1], 'info reports the rebase');
  ok(i.detached, 'HEAD is detached during a rebase');
  eq(fileOf(i, 'f.txt').status, 'U', 'conflict listed');
  good(await git.diff({ cwd: d, path: 'f.txt' }));
  good(await git.branches({ cwd: d }));
  good(await git.log({ cwd: d }));
  for (const [name, call] of WRITES(d).filter(([n]) => n !== 'abortMerge' && n !== 'fetch')) {
    const [r] = await timed(8000, name + ' during a rebase', call);
    bad(r, null, name + ' during a rebase');
    ok(!/could not write index|resolve your current index|soft reset|needs merge/i.test(r.error), name + ': ' + r.error);
  }
  const c = bad(await git.commit({ cwd: d, message: 'x' }), 'operation', 'commit during a rebase');
  ok(/rebase/i.test(c.error) && /cancel/i.test(c.error), c.error);
  const ab = good(await git.abortMerge({ cwd: d }));
  eq(ab.operation, 'rebase', 'cancelled the rebase');
  const j = good(await git.info({ cwd: d }));
  eq([j.operation, j.branch, j.files.length, j.detached], [null, 'topic', 0, false], 'back on the branch, clean');
  eq([await raw(d, ['rev-parse', 'HEAD']), read(d, 'f.txt')], [topic, lines(6).replace('line3', 'line3 TOPIC')], 'the branch is exactly as before');
});

test('C unfinished cherry-pick and revert: reported and cancellable', async () => {
  const d = await mkRepo('c-pick');
  write(d, 'f.txt', lines(6));
  await rawCommit(d, 'base');
  await raw(d, ['checkout', '-q', '-b', 'other']);
  write(d, 'f.txt', lines(6).replace('line2', 'line2 OTHER'));
  await rawCommit(d, 'other');
  const other = await raw(d, ['rev-parse', 'HEAD']);
  await raw(d, ['checkout', '-q', 'main']);
  write(d, 'f.txt', lines(6).replace('line2', 'line2 MAIN'));
  await rawCommit(d, 'main');
  const head = await raw(d, ['rev-parse', 'HEAD']);
  ok(!(await rawOk(d, ['cherry-pick', other])), 'cherry-pick conflicts');
  eq(good(await git.info({ cwd: d })).operation, 'cherry-pick', 'reported');
  bad(await git.discard({ cwd: d }), 'operation', 'discard refuses during a cherry-pick');
  eq(good(await git.abortMerge({ cwd: d })).operation, 'cherry-pick', 'cancelled');
  eq([await raw(d, ['rev-parse', 'HEAD']), good(await git.info({ cwd: d })).files.length], [head, 0], 'clean');
  // a cherry-pick can be finished with a normal commit
  ok(!(await rawOk(d, ['cherry-pick', other])), 'conflicts again');
  write(d, 'f.txt', lines(6).replace('line2', 'line2 BOTH'));
  good(await git.commit({ cwd: d, message: 'picked by hand' }));
  eq(good(await git.info({ cwd: d })).operation, null, 'finished');
  // revert
  write(d, 'f.txt', lines(6).replace('line2', 'line2 LATER'));
  await rawCommit(d, 'later');
  ok(!(await rawOk(d, ['revert', '--no-edit', 'HEAD~1'])), 'revert conflicts');
  eq(good(await git.info({ cwd: d })).operation, 'revert', 'revert reported');
  eq(good(await git.abortMerge({ cwd: d })).operation, 'revert', 'revert cancelled');
});

test('C index.lock present (another Git program): writes fail fast and plainly, reads work, nothing changes', async () => {
  const t = await team('c-lock', { third: false });
  write(t.me, 'a.txt', 'changed\n');
  const lock = path.join(t.me, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  const before = snapshot(t.me);
  const head = await raw(t.me, ['rev-parse', 'HEAD']);
  try {
    const i = good((await timed(5000, 'info with a lock', () => git.info({ cwd: t.me })))[0]);
    eq(i.files.length, 1, 'status is still readable');
    good(await git.diff({ cwd: t.me, path: 'a.txt' }));
    good(await git.branches({ cwd: t.me }));
    good(await git.log({ cwd: t.me }));
    for (const [name, call] of [['commit', () => git.commit({ cwd: t.me, message: 'm' })], ['stash', () => git.stash({ cwd: t.me })], ['discard', () => git.discard({ cwd: t.me })],
      ['checkout', () => git.checkout({ cwd: t.me, name: 'other' })], ['commit and push', () => git.commit({ cwd: t.me, message: 'm', push: true })]]) {
      const [r, ms] = await timed(8000, name + ' with a lock', call);
      if (name === 'checkout') { bad(r, null, name); continue; }
      bad(r, 'locked', name + ' with index.lock');
      ok(/another git program/i.test(r.error), name + ': ' + r.error);
      ok(ms < 8000, name + ' was fast');
    }
    eq([await raw(t.me, ['rev-parse', 'HEAD']), diffSnap(before, snapshot(t.me))], [head, []], 'nothing changed');
    ok(fs.existsSync(lock), "the other program's lock was not removed");
  } finally {
    fs.rmSync(lock, { force: true });
  }
  good(await git.commit({ cwd: t.me, message: 'after the lock is gone' }), 'works again');
});

test('C submodule present', async () => {
  const lib = await mkRepo('c-sub-lib');
  write(lib, 'lib.txt', 'lib v1\n');
  await rawCommit(lib, 'lib');
  const d = await mkRepo('c-sub-main');
  await raw(d, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'vendor/lib']);
  let i = good(await git.info({ cwd: d }));
  eq(i.files.map((f) => f.path).sort(), ['.gitmodules', 'vendor/lib'], 'the submodule is one entry, not its files');
  good(await git.diff({ cwd: d, path: 'vendor/lib' }), 'diff of a submodule entry does not fail');
  good(await git.diff({ cwd: d, path: '.gitmodules' }));
  good(await git.commit({ cwd: d, message: 'add the library' }));
  eq(good(await git.info({ cwd: d })).files.length, 0, 'clean after the commit');
  // a change inside the submodule shows as one modified entry
  write(d, 'vendor/lib/lib.txt', 'lib v1\nlocal change\n');
  i = good(await git.info({ cwd: d }));
  eq(i.files.map((f) => [f.path, f.status]), [['vendor/lib', 'M']], 'dirty submodule shown as modified');
  const df = good(await git.diff({ cwd: d, path: 'vendor/lib' }));
  ok(Array.isArray(df.rows), 'diff answers');
  // inside the submodule the app works on the submodule itself
  const inner = good(await git.info({ cwd: path.join(d, 'vendor', 'lib') }));
  ok(samePath(inner.root, path.join(d, 'vendor', 'lib')), 'root is the submodule');
  eq(inner.files.map((f) => f.path), ['lib.txt'], 'its own change');
  // committing the outer project cannot save changes that live inside the submodule: said plainly, nothing lost
  const c = await git.commit({ cwd: d, message: 'outer' });
  if (!c.ok) bad(c, 'nothingToCommit', 'outer commit with only submodule-internal changes');
  eq(read(d, 'vendor/lib/lib.txt'), 'lib v1\nlocal change\n', 'the change inside the submodule is untouched');
  // stash and discard leave the submodule's own files alone
  write(d, 'outer.txt', 'o\n');
  good(await git.discard({ cwd: d }));
  eq(read(d, 'vendor/lib/lib.txt'), 'lib v1\nlocal change\n', 'discard does not reach into the submodule');
  note('Submodule: changes inside a submodule show as one modified entry. Commit / Discard in the outer project do not include them (Git behaviour); they have to be committed with the submodule folder opened as its own project.');
});

test('C nested repository inside the project', async () => {
  const d = await mkRepo('c-nested');
  const inner = path.join(d, 'tools', 'inner');
  fs.mkdirSync(inner, { recursive: true });
  await raw(inner, ['init', '-q', '-b', 'main']);
  await raw(inner, ['config', 'user.name', 'Inner']);
  await raw(inner, ['config', 'user.email', 'inner@example.com']);
  write(inner, 'inner.txt', 'inner\n');
  await raw(inner, ['add', '-A']);
  await raw(inner, ['commit', '-q', '-m', 'inner first']);
  write(inner, 'inner-wip.txt', 'wip\n');
  write(d, 'outer.txt', 'outer\n');
  const o = good(await git.info({ cwd: d }));
  ok(o.files.some((f) => f.path === 'outer.txt'), 'outer file listed');
  const nested = o.files.filter((f) => f.path.startsWith('tools/inner'));
  eq(nested.map((f) => f.path), ['tools/inner/'], 'the nested repository is one entry (a folder), its files are not listed');
  good(await git.diff({ cwd: d, path: 'tools/inner/' }), 'diff of the nested folder does not fail');
  good(await git.diff({ cwd: d, path: 'tools/inner' }));
  // cwd inside the nested repo: that repo is the project
  const n = good(await git.info({ cwd: inner }));
  ok(samePath(n.root, inner), 'root is the nested repository');
  eq(n.files.map((f) => f.path), ['inner-wip.txt'], 'only its own changes');
  // committing the outer project
  const innerHead = await raw(inner, ['rev-parse', 'HEAD']);
  const c = good(await git.commit({ cwd: d, message: 'outer commit' }));
  const tree = await raw(d, ['ls-tree', '-r', 'HEAD']);
  ok(/outer\.txt/.test(tree), 'outer file committed');
  eq([await raw(inner, ['rev-parse', 'HEAD']), read(inner, 'inner-wip.txt')], [innerHead, 'wip\n'], 'the nested repository itself is untouched');
  const asLink = /^160000 commit [0-9a-f]+\ttools\/inner$/m.test(tree);
  ok(asLink || !/tools\/inner/.test(tree), 'nested repo is either a link entry or left out: ' + tree);
  if (asLink) note('FINDING nested repository: Commit in the outer project records a nested repository as a bare link (mode 160000, no .gitmodules). The files inside it are NOT saved in the outer commit and a teammate who clones gets an empty folder. Studio says "Committed 2 files" (' + c.message + ') without any warning.');
  // discard in the outer project must not delete the nested repository
  write(d, 'outer.txt', 'outer changed\n');
  good(await git.discard({ cwd: d }));
  ok(exists(inner, 'inner.txt') && exists(inner, '.git') && exists(inner, 'inner-wip.txt'), 'the nested repository survives a discard in the outer project');
});

test('C project that is a subfolder of a repository', async () => {
  const d = await mkRepo('c-subfolder');
  write(d, 'app/src/a.txt', 'a\n');
  write(d, 'docs/d.txt', 'd\n');
  await rawCommit(d, 'base');
  const sub = path.join(d, 'app');
  write(d, 'app/src/a.txt', 'a\nchanged\n');
  write(d, 'docs/d.txt', 'd\nchanged outside the project folder\n');
  write(d, 'app/new.txt', 'n\n');
  const i = good(await git.info({ cwd: sub }));
  ok(samePath(i.root, d), 'root is the whole repository');
  eq(i.files.map((f) => f.path).sort(), ['app/new.txt', 'app/src/a.txt', 'docs/d.txt'], 'paths are relative to the repository root and include files outside the subfolder');
  eq(good(await git.diff({ cwd: sub, path: 'app/src/a.txt' })).rows.filter((r) => r.t === '+').length, 1, 'diff by root-relative path');
  eq(good(await git.diff({ cwd: sub, path: 'docs/d.txt' })).rows.filter((r) => r.t === '+').length, 1, 'diff of a file outside the subfolder');
  const r = good(await git.init({ cwd: sub }));
  eq(r.already, true, 'init does not create a second repository inside');
  ok(!exists(sub, '.git'), 'no nested .git');
  good(await git.commit({ cwd: sub, message: 'from the subfolder' }));
  eq((await raw(d, ['show', '--name-only', '--format=', 'HEAD'])).split('\n').sort(), ['app/new.txt', 'app/src/a.txt', 'docs/d.txt'], 'the commit covers the whole repository');
  note('Subfolder project: the Changes list, Commit, Stash and Discard always cover the WHOLE repository, including files outside the project folder. That is consistent but worth saying in the UI.');
});

test('C ignored files never show; files with spaces, unicode and long paths', async () => {
  const d = await mkRepo('c-names');
  write(d, '.gitignore', 'node_modules/\n*.log\n/secret.env\nbuild/\n');
  await rawCommit(d, 'ignore');
  write(d, 'node_modules/pkg/index.js', 'x\n');
  write(d, 'debug.log', 'log\n');
  write(d, 'secret.env', 'TOKEN=abc\n');
  write(d, 'build/out.js', 'x\n');
  const names = ['with space.txt', '  leading.txt', 'tab\there.txt', 'unicode \u010d\u0107\u017e\u0161\u0111.txt', '\u65e5\u672c\u8a9e/\u30d5\u30a1\u30a4\u30eb.txt', 'emoji \ud83d\ude80.txt', "quote's.txt", 'amp & semi; (paren) [bracket] {brace}.txt',
    'percent %PATH% $HOME !bang.txt', '-dash-first.txt', '--help', 'star-like #hash @at ~tilde ^caret.txt', 'e\u0301 combining.txt', 'UPPER.TXT', 'dots...txt', 'a/b c/d e/f.txt'];
  const made = [];
  for (const n of names) { try { write(d, n, 'content of ' + n + '\n'); made.push(n); } catch (_) { /* the file system refused this name */ } }
  ok(made.length >= names.length - 2, 'most odd names could be created: ' + made.length + '/' + names.length);
  const i = good(await git.info({ cwd: d }));
  const listed = i.files.map((f) => f.path);
  for (const n of made) ok(listed.includes(n), 'listed exactly: ' + JSON.stringify(n) + ' in ' + JSON.stringify(listed));
  ok(!listed.some((p) => /node_modules|debug\.log|secret\.env|^build\//.test(p)), 'ignored files do not show: ' + listed.join(' | '));
  for (const n of made) {
    const df = good(await git.diff({ cwd: d, path: n }), 'diff ' + JSON.stringify(n));
    eq(df.rows.filter((r) => r.t === '+').map((r) => r.l), ['content of ' + n], 'diff content of ' + JSON.stringify(n));
  }
  bad(await git.diff({ cwd: d, path: 'secret.env' }).then((r) => (r.ok && r.rows.length === 0 ? { ok: false, error: 'an ignored file has no diff to show' } : r)), null, 'ignored file is not shown as a change');
  good(await git.commit({ cwd: d, message: 'odd names' }));
  eq(good(await git.info({ cwd: d })).files.length, 0, 'all committed');
  ok(!/secret\.env|debug\.log|node_modules/.test(await raw(d, ['ls-files'])), 'ignored files were not committed');
  // modify, delete and diff the odd names once tracked
  for (const n of made) write(d, n, 'content of ' + n + '\nsecond line\n');
  const j = good(await git.info({ cwd: d }));
  eq(j.files.length, made.length, 'all modified');
  ok(j.files.every((f) => f.status === 'M' && f.add === 1 && f.del === 0), 'counts for odd names: ' + JSON.stringify(j.files.filter((f) => f.add !== 1)));
  for (const n of ['--help', '-dash-first.txt', 'with space.txt'].filter((x) => made.includes(x))) eq(good(await git.diff({ cwd: d, path: n })).rows.filter((r) => r.t === '+').length, 1, 'tracked diff of ' + n);
  good(await git.discard({ cwd: d }));
  good(await git.unstash({ cwd: d }));
  eq(good(await git.info({ cwd: d })).files.length, made.length, 'odd names survive discard and restore');
});

test('C very long paths', async () => {
  const d = await mkRepo('c-long');
  // 1. a long path that still fits Windows' classic 260 limit
  const room = 250 - d.length;
  const seg = 'folder-with-a-long-name-0123456789';
  let rel = '';
  while ((rel + seg + '/file.txt').length < room - 10) rel += seg + '/';
  rel += 'file.txt';
  write(d, rel, 'deep\n');
  let i = good(await git.info({ cwd: d }));
  eq(i.files.map((f) => f.path), [rel], 'long path listed (' + (d.length + 1 + rel.length) + ' chars in total)');
  eq(good(await git.diff({ cwd: d, path: rel })).rows.length, 2, 'diff of a long path');
  good(await git.commit({ cwd: d, message: 'long path' }));
  // 2. beyond 260 characters
  let over = '';
  while ((d + '/' + over).length < 300) over += seg + '/';
  over += 'beyond.txt';
  let created = true;
  try { write(d, over, 'beyond\n'); } catch (e) { created = false; note('very long path (>260 chars) could not even be created on this machine: ' + e.code); }
  if (created) {
    const total = d.length + 1 + over.length;
    const [info] = await timed(10000, 'info with a path over 260 chars', () => git.info({ cwd: d }));
    eq(good(info).files.map((f) => f.path), [over], 'a file with a ' + total + ' character path is listed (it used to be skipped silently)');
    eq(good(await git.diff({ cwd: d, path: over })).rows.length, 2, 'its diff shows');
    good(await git.commit({ cwd: d, message: 'over 260' }), 'commit with an over-long path');
    ok((await raw(d, ['-c', 'core.longpaths=true', 'ls-files'])).split('\n').includes(over), 'the file is really in the commit');
    write(d, over, 'beyond\nedited\n');
    good(await git.discard({ cwd: d }));
    eq(read(d, over), 'beyond\n', 'discard restores it');
    good(await git.unstash({ cwd: d }));
    eq(read(d, over), 'beyond\nedited\n', 'and the backup brings the edit back');
  }
});

test('C line endings only, mode only, deleted then recreated, renamed folders, symlinks', async () => {
  const d = await mkRepo('c-kinds');
  await raw(d, ['config', 'core.autocrlf', 'false']);
  write(d, 'lf.txt', 'a\nb\nc\n');
  write(d, 'same.txt', 'same\n');
  write(d, 'script.sh', '#!/bin/sh\necho hi\n');
  for (let k = 0; k < 5; k++) write(d, 'old-folder/sub/f' + k + '.txt', lines(20, 'f' + k + '-'));
  await rawCommit(d, 'base');
  // CRLF vs LF only (autocrlf off: every line differs)
  write(d, 'lf.txt', 'a\r\nb\r\nc\r\n');
  let i = good(await git.info({ cwd: d }));
  eq([fileOf(i, 'lf.txt').status, fileOf(i, 'lf.txt').add, fileOf(i, 'lf.txt').del], ['M', 3, 3], 'line-ending change counted as 3 lines');
  const df = good(await git.diff({ cwd: d, path: 'lf.txt' }));
  eq([df.rows.filter((r) => r.t === '-').length, df.rows.filter((r) => r.t === '+').length], [3, 3], 'diff shows every line');
  ok(df.rows.every((r) => !/\r/.test(r.l)), 'no stray carriage returns in the rows');
  note('CRLF-only change with core.autocrlf=false: shown as every line removed and added again, with identical text on both sides. Nothing in the diff says that only the line endings changed.');
  // with autocrlf=true the same edit is not a change at all
  await raw(d, ['config', 'core.autocrlf', 'true']);
  i = good(await git.info({ cwd: d }));
  const lf = fileOf(i, 'lf.txt');
  if (lf) {
    eq([lf.add, lf.del], [0, 0], 'no line counts for a line-ending-only change');
    eq(good(await git.diff({ cwd: d, path: 'lf.txt' })).rows.length, 0, 'empty diff');
    write(d, 'other.txt', 'o\n');
    good(await git.commit({ cwd: d, message: 'with a phantom file' }));
    note('CRLF-only change with core.autocrlf=true: the file is listed as Modified with +0 -0 and an empty diff until something else is committed.');
  } else write(d, 'other.txt', 'o\n'), good(await git.commit({ cwd: d, message: 'no phantom' }));
  await raw(d, ['config', 'core.autocrlf', 'false']);
  await raw(d, ['checkout', '-q', '--', '.']).catch(() => {});
  await raw(d, ['add', '-A']);
  if (!(await rawOk(d, ['diff', '--cached', '--quiet']))) await raw(d, ['commit', '-q', '-m', 'settle line endings']);
  // mode only
  await raw(d, ['update-index', '--chmod=+x', 'script.sh']);
  i = good(await git.info({ cwd: d }));
  const sh = fileOf(i, 'script.sh');
  eq([sh.status, sh.add, sh.del], ['M', 0, 0], 'mode-only change listed with no line counts');
  const md = good(await git.diff({ cwd: d, path: 'script.sh' }));
  eq([md.rows.length, md.binary], [0, false], 'mode-only change has an empty text diff');
  good(await git.commit({ cwd: d, message: 'make it executable' }));
  eq((await raw(d, ['ls-files', '-s', 'script.sh'])).slice(0, 6), '100755', 'the mode was committed');
  // deleted then recreated
  fs.rmSync(path.join(d, 'same.txt'));
  eq(fileOf(good(await git.info({ cwd: d })), 'same.txt').status, 'D', 'deleted');
  write(d, 'same.txt', 'same\n');
  eq(fileOf(good(await git.info({ cwd: d })), 'same.txt'), undefined, 'recreated with the same content: not a change');
  fs.rmSync(path.join(d, 'same.txt'));
  write(d, 'same.txt', 'different\n');
  eq(fileOf(good(await git.info({ cwd: d })), 'same.txt').status, 'M', 'recreated with other content: modified');
  await raw(d, ['checkout', '-q', '--', 'same.txt']);
  // a deleted file staged for removal and recreated untracked
  await raw(d, ['rm', '-q', '--cached', 'same.txt']);
  i = good(await git.info({ cwd: d }));
  ok(i.files.some((f) => f.path === 'same.txt'), 'removed from the index but on disk: listed');
  good(await git.diff({ cwd: d, path: 'same.txt' }));
  await raw(d, ['add', 'same.txt']);
  // renamed folder
  fs.renameSync(path.join(d, 'old-folder'), path.join(d, 'new-folder'));
  i = good(await git.info({ cwd: d }));
  const kinds = i.files.map((f) => f.status + ' ' + f.path).sort();
  eq(i.files.filter((f) => f.path.startsWith('old-folder/')).length, 5, 'old paths listed as deleted: ' + kinds.join(', '));
  eq(i.files.filter((f) => f.path.startsWith('new-folder/')).length, 5, 'new paths listed');
  eq(good(await git.diff({ cwd: d, path: 'new-folder/sub/f0.txt' })).rows.filter((r) => r.t === '+').length, 20, 'new path diff');
  eq(good(await git.diff({ cwd: d, path: 'old-folder/sub/f0.txt' })).rows.filter((r) => r.t === '-').length, 20, 'old path diff');
  note('Renamed folder (not staged): the Changes list shows every file twice, as Deleted under the old folder and as New under the new one. Git only reports renames once files are staged, and Studio never stages before a commit.');
  // once staged it is a rename
  await raw(d, ['add', '-A']);
  i = good(await git.info({ cwd: d }));
  eq(i.files.filter((f) => f.status === 'R').length, 5, 'staged: five renames');
  const rn = i.files.find((f) => f.path === 'new-folder/sub/f0.txt');
  eq(rn.oldPath, 'old-folder/sub/f0.txt', 'old path reported');
  // the Changes panel sends the old path along, as git:info reported it
  eq(good(await git.diff({ cwd: d, path: rn.path, oldPath: rn.oldPath })).rows.length, 0, 'a pure rename has an empty diff');
  for (const oldPath of ['../../outside.txt', 'C:\\Windows\\win.ini', '.git/config', '', 5, null]) good(await git.diff({ cwd: d, path: rn.path, oldPath }), 'a bad oldPath is ignored: ' + String(oldPath));
  write(d, 'new-folder/sub/f1.txt', lines(20, 'f1-') + 'extra\n');
  const rd = good(await git.diff({ cwd: d, path: 'new-folder/sub/f1.txt', oldPath: 'old-folder/sub/f1.txt' }));
  eq([rd.rows.filter((r) => r.t === '+').length, rd.rows.filter((r) => r.t === '-').length], [1, 0], 'rename with an edit shows only the edit');
  good(await git.commit({ cwd: d, message: 'rename the folder' }));
  // case-only rename of a file
  fs.renameSync(path.join(d, 'same.txt'), path.join(d, 'Same.txt'));
  const ci = good(await git.info({ cwd: d }));
  note('case-only rename (same.txt -> Same.txt): listed as ' + (ci.files.length ? ci.files.map((f) => f.status + ' ' + f.path).join(', ') : 'no change at all (Git ignores case on Windows)'));
  // symlinks
  let linked = false;
  try { fs.symlinkSync(path.join(d, 'script.sh'), path.join(d, 'link-to-script'), 'file'); linked = true; } catch (e) { note('symlinks: not permitted on this machine (' + e.code + '), not tested'); }
  if (linked) {
    const outside = path.join(BASE, 'outside-secret.txt');
    fs.writeFileSync(outside, 'OUTSIDE-SECRET-CONTENT\n');
    fs.symlinkSync(outside, path.join(d, 'link-outside'), 'file');
    const s = good(await git.info({ cwd: d }));
    ok(s.files.some((f) => f.path === 'link-to-script') && s.files.some((f) => f.path === 'link-outside'), 'symlinks are listed');
    const lo = await git.diff({ cwd: d, path: 'link-outside' });
    ok(JSON.stringify(lo).indexOf('OUTSIDE-SECRET-CONTENT') === -1, 'a link that points outside the project never shows the outside file: ' + JSON.stringify(lo).slice(0, 300));
    const li = await git.diff({ cwd: d, path: 'link-to-script' });
    ok(li.ok || typeof li.error === 'string', 'diff of an inside link answers');
    note('symlinks: permitted here. A link to a file outside the project is ' + (lo.ok ? 'shown as the link target path only' : 'refused: ' + lo.error));
  }
});

test('C 5000 changed files: status stays fast and capped', async () => {
  const d = await mkRepo('c-many');
  for (let k = 0; k < 2500; k++) write(d, 'tracked/d' + String(k % 50).padStart(2, '0') + '/t' + String(k).padStart(4, '0') + '.txt', 'v1 ' + k + '\n');
  await rawCommit(d, 'base');
  for (let k = 0; k < 2500; k++) fs.writeFileSync(path.join(d, 'tracked', 'd' + String(k % 50).padStart(2, '0'), 't' + String(k).padStart(4, '0') + '.txt'), 'v2 ' + k + '\nmore\n');
  for (let k = 0; k < 2600; k++) write(d, 'fresh/d' + String(k % 40).padStart(2, '0') + '/n' + String(k).padStart(4, '0') + '.txt', 'new ' + k + '\n');
  const [i, ms] = await timed(15000, 'info with 5100 changed files', () => git.info({ cwd: d }));
  good(i);
  eq([i.files.length, i.filesTruncated, i.filesTotal], [5000, true, 5100], 'capped at 5000 and says so');
  ok(i.files.filter((f) => f.status === 'M').every((f) => f.add === 2 && f.del === 1), 'tracked counts are right');
  const [, ms2] = await timed(15000, 'second info', () => git.info({ cwd: d }));
  const [df, ms3] = await timed(5000, 'diff of one of 5100', () => git.diff({ cwd: d, path: 'tracked/d07/t0007.txt' }));
  eq(good(df).rows.filter((r) => r.t === '+').length, 2, 'diff works among thousands');
  const size = JSON.stringify(i).length;
  // Studio stops a commit after 120 s (T_HOOKS in git.cjs). A shared CI runner needs longer than that for 5100 files
  // (measured 2026-12-11: killed after 120 s), so the commit is measured on real computers only.
  if (SLOWER > 1) { note('5100 changed files: git:info ' + ms + ' ms (again ' + ms2 + ' ms), one diff ' + ms3 + ' ms; commit of 5100 files not measured on CI'); return; }
  const [c, ms4] = await timed(45000, 'commit of 5100 files', () => git.commit({ cwd: d, message: 'many files' }));
  good(c);
  ok(/5100/.test(c.message), 'the commit message counts all files, not the capped list: ' + c.message);
  eq(good(await git.info({ cwd: d })).files.length, 0, 'clean');
  note('5100 changed files: git:info ' + ms + ' ms (again ' + ms2 + ' ms), answer ' + Math.round(size / 1024) + ' KB, one diff ' + ms3 + ' ms, commit ' + ms4 + ' ms');
}, { serial: true, timeout: 110000 });

test('C a 20 MB text file and a 50 MB binary changed', async () => {
  const d = await mkRepo('c-big');
  const line = 'This is a line of perfectly ordinary text that repeats, number ';
  const chunk = [];
  for (let k = 0; k < 4000; k++) chunk.push(line + k);
  const block = chunk.join('\n') + '\n';
  const fd = fs.openSync(path.join(d, 'big.txt'), 'w');
  let written = 0;
  while (written < 20 * 1024 * 1024) { fs.writeSync(fd, block); written += Buffer.byteLength(block); }
  fs.closeSync(fd);
  const bin = Buffer.alloc(50 * 1024 * 1024);
  for (let k = 0; k < bin.length; k += 4096) bin.writeUInt32LE((k * 2654435761) >>> 0, k);
  fs.writeFileSync(path.join(d, 'big.bin'), bin);
  // untracked
  const [i, ms] = await timed(10000, 'info with huge untracked files', () => git.info({ cwd: d }));
  good(i);
  eq(i.files.map((f) => [f.path, f.status, f.add]).sort(), [['big.bin', '?', 0], ['big.txt', '?', 0]], 'listed without counting lines');
  const [dt, ms1] = await timed(8000, 'diff of the huge untracked text file', () => git.diff({ cwd: d, path: 'big.txt' }));
  eq([good(dt).truncated, dt.rows.length <= 3001, dt.binary], [true, true, false], 'text diff is cut and says so');
  const [db, ms2] = await timed(8000, 'diff of the huge untracked binary', () => git.diff({ cwd: d, path: 'big.bin' }));
  eq([good(db).binary, db.rows.length], [true, 0], 'binary recognised');
  const [c, ms3] = await timed(48000, 'commit of 70 MB', () => git.commit({ cwd: d, message: 'big files' }));
  good(c);
  // tracked and modified
  fs.appendFileSync(path.join(d, 'big.txt'), 'one more line at the end\n');
  const head = fs.readFileSync(path.join(d, 'big.txt'), 'utf8').slice(0, 200);
  fs.writeFileSync(path.join(d, 'big.txt'), 'changed first line\n' + fs.readFileSync(path.join(d, 'big.txt'), 'utf8'));
  bin.writeUInt32LE(123456, 8192);
  fs.writeFileSync(path.join(d, 'big.bin'), bin);
  const [j, ms4] = await timed(15000, 'info with huge modified files', () => git.info({ cwd: d }));
  good(j);
  eq([fileOf(j, 'big.txt').add, fileOf(j, 'big.txt').del, fileOf(j, 'big.bin').add], [2, 0, 0], 'counts for the modified huge files');
  const [d2, ms5] = await timed(15000, 'diff of the huge modified text file', () => git.diff({ cwd: d, path: 'big.txt' }));
  eq(good(d2).rows.filter((r) => r.t === '+').map((r) => r.l), ['changed first line', 'one more line at the end'], 'both edits are shown');
  const [d3, ms6] = await timed(15000, 'diff of the huge modified binary', () => git.diff({ cwd: d, path: 'big.bin' }));
  eq([good(d3).binary, d3.rows.length], [true, 0], 'modified binary');
  ok(head.length === 200, 'sanity');
  const [s, ms7] = await timed(48000, 'discard of 70 MB', () => git.discard({ cwd: d }));
  good(s);
  note('20 MB text + 50 MB binary: info untracked ' + ms + ' ms, diff text ' + ms1 + ' ms, diff binary ' + ms2 + ' ms, commit ' + ms3 + ' ms, info modified ' + ms4 + ' ms, diff modified text ' + ms5 + ' ms, diff modified binary ' + ms6 + ' ms, discard ' + ms7 + ' ms');
}, { serial: true, timeout: 170000 });
