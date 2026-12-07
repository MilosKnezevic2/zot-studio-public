// b2 suite, part B: team situations. A teammate (a second and third clone) pushes in between.
import fs from 'node:fs';
import path from 'node:path';
import { git, test, ok, eq, bad, good, raw, rawOk, rawCommit, team, matePush, assertLocalOrigin, write, read, exists, snapshot, diffSnap, lines, timed, note } from './git2-lib.mjs';

test('B teammate pushes while I have local commits: push refused plainly, pull, then push works', async () => {
  const t = await team('b-behind');
  await matePush(t.ana, { 'ana.txt': 'ana\n' }, 'ana pushes first');
  write(t.me, 'mine.txt', 'mine\n');
  good(await git.commit({ cwd: t.me, message: 'my commit' }));
  write(t.me, 'wip.txt', 'still editing\n');
  const mySha = await raw(t.me, ['rev-parse', 'HEAD']);
  const rej = bad(await git.push({ cwd: t.me }), 'needsPull', 'rejected push');
  ok(/pull first/i.test(rej.error), rej.error);
  eq(await raw(t.me, ['rev-parse', 'HEAD']), mySha, 'my commit is untouched');
  ok(!(await rawOk(t.origin, ['cat-file', '-e', mySha])), 'nothing reached the remote');
  // commit and push in one click: the commit is kept, the message says so
  write(t.me, 'second.txt', '2\n');
  const cp = bad(await git.commit({ cwd: t.me, message: 'second', push: true }), 'needsPull', 'commit and push rejected');
  eq(cp.committed, true, 'the commit itself happened');
  ok(/were committed/i.test(cp.error) && /pull first/i.test(cp.error), cp.error);
  // a plain pull cannot fast-forward: says so and changes nothing
  const before = snapshot(t.me);
  const head = await raw(t.me, ['rev-parse', 'HEAD']);
  const pl = bad(await git.pull({ cwd: t.me }), 'diverged', 'pull that cannot fast-forward');
  ok(/nothing was changed/i.test(pl.error), pl.error);
  eq([await raw(t.me, ['rev-parse', 'HEAD']), diffSnap(before, snapshot(t.me))], [head, []], 'nothing changed');
  // sync without the merge permission stops at the same point
  bad(await git.sync({ cwd: t.me }), 'diverged', 'sync that cannot fast-forward');
  eq(await raw(t.me, ['rev-parse', 'HEAD']), head, 'sync changed nothing');
  // pull with merge combines both, then push works
  const pm = good(await git.pull({ cwd: t.me, allowMerge: true }), 'pull with merge');
  eq(pm.merged, true, 'merged');
  eq([read(t.me, 'ana.txt'), read(t.me, 'mine.txt'), read(t.me, 'wip.txt')], ['ana\n', 'mine\n', 'still editing\n'], 'both sides and my uncommitted file are there');
  const ps = good(await git.push({ cwd: t.me }), 'push after pull');
  eq(ps.pushed, true, 'pushed');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/main']), await raw(t.me, ['rev-parse', 'HEAD']), 'remote has my merge');
  ok(await rawOk(t.origin, ['merge-base', '--is-ancestor', mySha, 'refs/heads/main']), 'my commit is online');
  // the third teammate gets everything
  await raw(t.ben, ['pull', '-q']);
  ok(exists(t.ben, 'ana.txt') && exists(t.ben, 'mine.txt') && exists(t.ben, 'second.txt'), 'ben sees all the work');
  // one click: sync with merge when both sides moved again
  await matePush(t.ben, { 'ben.txt': 'ben\n' }, 'ben pushes');
  write(t.me, 'third.txt', '3\n');
  good(await git.commit({ cwd: t.me, message: 'third' }));
  const sy = good(await git.sync({ cwd: t.me, allowMerge: true }), 'sync with merge');
  eq([sy.pulled, sy.pushed], [true, true], 'pulled and pushed');
  eq(read(t.me, 'wip.txt'), 'still editing\n', 'uncommitted work survives everything');
});

test('B teammate and I edit the same lines: conflict is clear, files listed, both sides kept, a way out', async () => {
  const t = await team('b-conflict', { files: { 'shared.txt': lines(8), 'second.txt': lines(8, 'row'), 'calm.txt': 'calm\n' } });
  await matePush(t.ana, { 'shared.txt': lines(8).replace('line4', 'line4 ANA'), 'second.txt': lines(8, 'row').replace('row2', 'row2 ANA'), 'ana-new.txt': 'new from ana\n' }, 'ana edits');
  write(t.me, 'shared.txt', lines(8).replace('line4', 'line4 ME'));
  write(t.me, 'second.txt', lines(8, 'row').replace('row2', 'row2 ME'));
  write(t.me, 'calm.txt', 'calm\nmy calm line\n');
  good(await git.commit({ cwd: t.me, message: 'my edits' }));
  const mySha = await raw(t.me, ['rev-parse', 'HEAD']);
  bad(await git.push({ cwd: t.me }), 'needsPull', 'push refused');
  const c = bad(await git.pull({ cwd: t.me, allowMerge: true }), 'conflict', 'pull with conflict');
  eq(c.conflicts.slice().sort(), ['second.txt', 'shared.txt'], 'the conflicting files are listed');
  ok(/shared\.txt/.test(c.error) && /second\.txt/.test(c.error), 'the message names the files: ' + c.error);
  ok(/same lines/i.test(c.error), 'plain words: ' + c.error);
  // the state is visible to the UI
  let i = good(await git.info({ cwd: t.me }));
  eq(i.operation, 'merge', 'info says a merge is unfinished');
  eq(i.conflicts, 2, 'info counts the conflicts');
  eq(i.files.filter((f) => f.status === 'U').map((f) => f.path).sort(), ['second.txt', 'shared.txt'], 'U status on both files');
  // neither side is lost
  const text = read(t.me, 'shared.txt');
  ok(text.includes('line4 ME') && text.includes('line4 ANA') && /^<{7} /m.test(text) && /^>{7} /m.test(text), 'both versions are in the file');
  eq(await raw(t.me, ['rev-parse', 'HEAD']), mySha, 'my commit is still the head');
  ok(await rawOk(t.me, ['cat-file', '-e', await raw(t.origin, ['rev-parse', 'refs/heads/main'])]), "the teammate's commit is here too");
  // nothing is stuck: every action answers at once with a plain message, reads keep working
  for (const [name, call] of [['pull', () => git.pull({ cwd: t.me, allowMerge: true })], ['sync', () => git.sync({ cwd: t.me, allowMerge: true })], ['push', () => git.push({ cwd: t.me })],
    ['checkout', () => git.checkout({ cwd: t.me, name: 'other' })], ['stash', () => git.stash({ cwd: t.me })], ['discard', () => git.discard({ cwd: t.me })], ['undoCommit', () => git.undoCommit({ cwd: t.me })],
    ['commit', () => git.commit({ cwd: t.me, message: 'too early' })]]) {
    const [r] = await timed(8000, name + ' during a conflict', call);
    bad(r, null, name + ' during a conflict');
    ok(!/could not write index|resolve your current index|soft reset/i.test(r.error), name + ' gives a plain message: ' + r.error);
  }
  good(await git.diff({ cwd: t.me, path: 'shared.txt' }));
  good(await git.branches({ cwd: t.me }));
  good(await git.log({ cwd: t.me }));
  eq(await raw(t.me, ['rev-parse', 'HEAD']), mySha, 'refused actions changed nothing');
  // way out 1: cancel the merge. Everything is as before the pull.
  const ab = good(await git.abortMerge({ cwd: t.me }), 'cancel the merge');
  eq(ab.operation, 'merge', 'reports what was cancelled');
  i = good(await git.info({ cwd: t.me }));
  eq([i.operation, i.conflicts, i.files.length], [null, 0, 0], 'clean again');
  eq([await raw(t.me, ['rev-parse', 'HEAD']), read(t.me, 'shared.txt')], [mySha, lines(8).replace('line4', 'line4 ME')], 'my version is back, my commit intact');
  bad(await git.abortMerge({ cwd: t.me }), 'nothingToAbort', 'nothing left to cancel');
  // way out 2: pull again, resolve by hand, commit, push
  bad(await git.pull({ cwd: t.me, allowMerge: true }), 'conflict', 'second attempt conflicts again');
  write(t.me, 'shared.txt', lines(8).replace('line4', 'line4 ME + ANA'));
  const half = bad(await git.commit({ cwd: t.me, message: 'half resolved' }), 'conflict', 'commit with one file still unresolved');
  eq(half.conflicts, ['second.txt'], 'names the file that still has markers');
  write(t.me, 'second.txt', lines(8, 'row').replace('row2', 'row2 ME + ANA'));
  const done = good(await git.commit({ cwd: t.me, message: 'merge with ana' }), 'commit the resolution');
  eq((await raw(t.me, ['rev-list', '--parents', '-n', '1', 'HEAD'])).split(' ').length, 3, 'the result is a merge of both sides');
  eq(read(t.me, 'ana-new.txt'), 'new from ana\n', "the teammate's other file came along");
  eq(read(t.me, 'calm.txt'), 'calm\nmy calm line\n', 'my other file is intact');
  good(await git.push({ cwd: t.me }), 'push the merge');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/main']), done.sha, 'online');
  i = good(await git.info({ cwd: t.me }));
  eq([i.operation, i.ahead, i.behind, i.files.length], [null, 0, 0, 0], 'everything settled');
  await raw(t.ana, ['pull', '-q']);
  eq(read(t.ana, 'shared.txt'), lines(8).replace('line4', 'line4 ME + ANA'), 'the teammate gets the resolution');
});

test('B conflict with uncommitted work in the way: pull refuses before touching anything', async () => {
  const t = await team('b-dirty', { files: { 'shared.txt': lines(6) } });
  await matePush(t.ana, { 'shared.txt': lines(6).replace('line2', 'line2 ANA') }, 'ana');
  write(t.me, 'shared.txt', lines(6).replace('line5', 'line5 uncommitted'));
  write(t.me, 'new.txt', 'new\n');
  const before = snapshot(t.me);
  const r = bad(await git.pull({ cwd: t.me }), 'wouldOverwrite', 'pull over uncommitted edits');
  ok(/shared\.txt/.test(r.error) && /commit or stash/i.test(r.error), r.error);
  eq(diffSnap(before, snapshot(t.me)), [], 'nothing was touched');
  eq(good(await git.info({ cwd: t.me })).operation, null, 'no half-finished merge');
  // the way forward: stash, pull, restore
  good(await git.stash({ cwd: t.me }));
  good(await git.pull({ cwd: t.me }));
  good(await git.unstash({ cwd: t.me }));
  eq(read(t.me, 'shared.txt'), lines(6).replace('line2', 'line2 ANA').replace('line5', 'line5 uncommitted'), 'both edits are in the file');
  eq(read(t.me, 'new.txt'), 'new\n', 'the new file is back');
});

test('B restoring a stash onto changed lines: conflict reported, stash kept, a way out that loses nothing', async () => {
  const t = await team('b-stashconflict', { files: { 'shared.txt': lines(6), 'other.txt': 'o\n' } });
  write(t.me, 'shared.txt', lines(6).replace('line3', 'line3 MINE'));
  write(t.me, 'other.txt', 'o mine\n');
  write(t.me, 'untracked.txt', 'u\n');
  const mine = snapshot(t.me);
  good(await git.stash({ cwd: t.me }));
  await matePush(t.ana, { 'shared.txt': lines(6).replace('line3', 'line3 ANA') }, 'ana');
  good(await git.pull({ cwd: t.me }));
  const r = bad(await git.unstash({ cwd: t.me }), 'conflict', 'unstash with a conflict');
  ok(/still kept/i.test(r.error) && /shared\.txt/.test(r.error), r.error);
  let i = good(await git.info({ cwd: t.me }));
  eq([i.stashCount, i.conflicts, i.operation], [1, 1, null], 'stash kept, one conflict, no merge in progress');
  const text = read(t.me, 'shared.txt');
  ok(text.includes('line3 MINE') && text.includes('line3 ANA'), 'both versions are in the file');
  // nothing is stuck and nothing says "index"
  for (const [name, call] of [['unstash again', () => git.unstash({ cwd: t.me })], ['stash', () => git.stash({ cwd: t.me })], ['checkout', () => git.checkout({ cwd: t.me, name: 'x' })], ['commit', () => git.commit({ cwd: t.me, message: 'm' })]]) {
    const x = bad(await call(), null, name + ' while the stash conflict is open');
    ok(!/could not write index|resolve your current index/i.test(x.error), name + ': ' + x.error);
  }
  // way out: cancel. The conflicting files go to a backup, the folder is clean, the original stash is still there.
  const ab = good(await git.abortMerge({ cwd: t.me }), 'cancel after a stash conflict');
  ok(/^studio-backup /.test(ab.backup), 'a backup was made: ' + JSON.stringify(ab));
  i = good(await git.info({ cwd: t.me }));
  eq([i.files.length, i.conflicts, i.stashCount], [0, 0, 2], 'clean, and both the backup and my stash exist');
  eq(read(t.me, 'shared.txt'), lines(6).replace('line3', 'line3 ANA'), "the folder holds the teammate's version");
  // my original work is still complete inside the stash
  eq(await raw(t.me, ['show', 'stash@{1}:shared.txt']), lines(6).replace('line3', 'line3 MINE').trimEnd(), 'my version is in the stash');
  eq(await raw(t.me, ['show', 'stash@{1}^3:untracked.txt']), 'u', 'my untracked file is in the stash');
  ok(Object.keys(mine).length === 4, 'sanity');
  // discard works in that state too (it used to refuse forever)
  bad(await git.unstash({ cwd: t.me, index: 1 }), 'conflict', 'same conflict again');
  const d = good(await git.discard({ cwd: t.me }), 'discard while stash conflicts are open');
  ok(d.discarded >= 1 && /^studio-backup /.test(d.backup), JSON.stringify(d));
  eq(good(await git.info({ cwd: t.me })).files.length, 0, 'clean after discard');
});

test('B teammate deletes the branch I am on', async () => {
  const t = await team('b-gone');
  good(await git.newBranch({ cwd: t.me, name: 'feature/x' }));
  write(t.me, 'x.txt', 'x\n');
  good(await git.commit({ cwd: t.me, message: 'x', push: true }));
  write(t.me, 'x.txt', 'x\nlocal only\n');
  good(await git.commit({ cwd: t.me, message: 'local only' }));
  write(t.me, 'wip.txt', 'wip\n');
  const head = await raw(t.me, ['rev-parse', 'HEAD']);
  await assertLocalOrigin(t.ana);
  await raw(t.ana, ['push', '-q', 'origin', '--delete', 'feature/x']);
  // before a fetch nothing is known; pull explains it
  const p = bad(await git.pull({ cwd: t.me }), 'upstreamGone', 'pull from a deleted branch');
  ok(/no longer exists online/i.test(p.error) && /safe/i.test(p.error), p.error);
  eq([await raw(t.me, ['rev-parse', 'HEAD']), read(t.me, 'wip.txt')], [head, 'wip\n'], 'nothing lost');
  good(await git.fetch({ cwd: t.me }));
  const i = good(await git.info({ cwd: t.me }));
  eq([i.branch, i.upstreamGone, i.upstream], ['feature/x', true, 'origin/feature/x'], 'info reports that the online branch is gone');
  const b = good(await git.branches({ cwd: t.me })).branches.find((x) => x.name === 'feature/x');
  eq([b.local, b.remote, b.current], [true, false, true], 'listed as local only');
  bad(await git.pull({ cwd: t.me }), 'upstreamGone', 'pull after the fetch says the same');
  // Sync does not quietly bring back a branch a teammate deleted (it may have been merged and cleaned up).
  // It stops with the same explanation; an explicit Push is the decision to put it back.
  bad(await git.sync({ cwd: t.me }), 'upstreamGone', 'sync does not resurrect a deleted branch');
  ok(!(await rawOk(t.origin, ['rev-parse', '--verify', 'refs/heads/feature/x'])), 'still deleted online after sync');
  const s = good(await git.push({ cwd: t.me }), 'push puts the branch back');
  eq(s.pushed, true, 'pushed');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/feature/x']), head, 'the branch is online again with my commits');
  eq(good(await git.info({ cwd: t.me })).upstreamGone, false, 'no longer gone');
  // I can also leave: the branch is unmerged, so deleting needs the confirmation
  await raw(t.ana, ['push', '-q', 'origin', '--delete', 'feature/x']);
  good(await git.fetch({ cwd: t.me }));
  good(await git.stash({ cwd: t.me }));
  good(await git.checkout({ cwd: t.me, name: 'main' }));
  bad(await git.deleteBranch({ cwd: t.me, name: 'feature/x' }), 'unmerged', 'my unpushed commits are protected');
  eq(await raw(t.me, ['rev-parse', 'feature/x']), head, 'still there');
});

test('B teammate force-pushes over commits I already have', async () => {
  const t = await team('b-force', { files: { 'f.txt': lines(5) } });
  await matePush(t.ana, { 'f.txt': lines(5) + 'ana v1\n' }, 'ana v1');
  good(await git.pull({ cwd: t.me }));
  const old = await raw(t.me, ['rev-parse', 'HEAD']);
  // ana rewrites her commit and force-pushes
  await raw(t.ana, ['reset', '-q', '--hard', 'HEAD~1']);
  await matePush(t.ana, { 'f.txt': lines(5) + 'ana v2 rewritten\n' }, 'ana v2', { force: true });
  write(t.me, 'wip.txt', 'wip\n');
  // case 1: I have no commits of my own. The app must not silently throw away or keep either side.
  const before = snapshot(t.me);
  const p = bad(await git.pull({ cwd: t.me }), 'diverged', 'pull after a force-push');
  ok(/nothing was changed/i.test(p.error), p.error);
  eq([await raw(t.me, ['rev-parse', 'HEAD']), diffSnap(before, snapshot(t.me))], [old, []], 'nothing changed');
  const i = good(await git.info({ cwd: t.me }));
  eq([i.ahead, i.behind], [1, 1], 'shown as one ahead, one behind');
  // push never forces: the rewritten history online is not overwritten
  const ps = bad(await git.push({ cwd: t.me }), 'needsPull', 'push after a force-push');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/main']), await raw(t.ana, ['rev-parse', 'HEAD']), 'the remote still has the rewritten commit: ' + ps.error);
  // pull with merge: same lines on both sides -> conflict, both kept, can be cancelled
  const m = bad(await git.pull({ cwd: t.me, allowMerge: true }), 'conflict', 'merge after force-push');
  eq(m.conflicts, ['f.txt'], 'conflict listed');
  good(await git.abortMerge({ cwd: t.me }));
  eq([await raw(t.me, ['rev-parse', 'HEAD']), diffSnap(before, snapshot(t.me))], [old, []], 'cancel restores everything');
  // resolving works and reaches the remote without force
  bad(await git.pull({ cwd: t.me, allowMerge: true }), 'conflict');
  write(t.me, 'f.txt', lines(5) + 'ana v2 rewritten\n');
  good(await git.commit({ cwd: t.me, message: 'take the rewritten version' }));
  good(await git.push({ cwd: t.me }));
  ok(await rawOk(t.origin, ['merge-base', '--is-ancestor', await raw(t.ana, ['rev-parse', 'HEAD']), 'refs/heads/main']), "the teammate's rewritten commit is part of the result");
  eq(read(t.me, 'wip.txt'), 'wip\n', 'uncommitted work intact');
});

test('B teammate renames a file I edited', async () => {
  const t = await team('b-rename', { files: { 'docs/guide.txt': lines(12), 'keep.txt': 'k\n' } });
  await assertLocalOrigin(t.ana);
  await raw(t.ana, ['mv', 'docs/guide.txt', 'docs/handbook.txt']);
  await rawCommit(t.ana, 'rename guide to handbook');
  await raw(t.ana, ['push', '-q', 'origin', 'HEAD']);
  // I edited the old name and committed
  write(t.me, 'docs/guide.txt', lines(12).replace('line9', 'line9 MY EDIT'));
  good(await git.commit({ cwd: t.me, message: 'edit the guide' }));
  bad(await git.push({ cwd: t.me }), 'needsPull');
  const r = good(await git.pull({ cwd: t.me, allowMerge: true }), 'pull follows the rename');
  eq(r.merged, true, 'merged');
  ok(!exists(t.me, 'docs/guide.txt') && exists(t.me, 'docs/handbook.txt'), 'the file has the new name');
  ok(read(t.me, 'docs/handbook.txt').includes('line9 MY EDIT'), 'my edit moved to the renamed file');
  good(await git.push({ cwd: t.me }));
  // uncommitted edit on a file the teammate renames
  await raw(t.ana, ['pull', '-q']);
  await raw(t.ana, ['mv', 'keep.txt', 'kept.txt']);
  await rawCommit(t.ana, 'rename keep');
  await raw(t.ana, ['push', '-q', 'origin', 'HEAD']);
  write(t.me, 'keep.txt', 'k\nmy uncommitted line\n');
  const before = snapshot(t.me);
  const p = bad(await git.pull({ cwd: t.me }), 'wouldOverwrite', 'pull over an uncommitted edit of a renamed file');
  ok(/keep\.txt/.test(p.error), p.error);
  eq(diffSnap(before, snapshot(t.me)), [], 'my edit is untouched');
  // both edit and one deletes: a conflict that lists the file
  good(await git.commit({ cwd: t.me, message: 'edit keep' }));
  const c = await git.pull({ cwd: t.me, allowMerge: true });
  if (c.ok) {
    ok(read(t.me, 'kept.txt').includes('my uncommitted line'), 'rename followed again');
  } else {
    bad(c, 'conflict', 'rename conflict');
    ok(c.conflicts.length >= 1, 'files listed: ' + JSON.stringify(c.conflicts));
    good(await git.abortMerge({ cwd: t.me }));
  }
  // teammate deletes a file I changed: a conflict with the file named, my version still on disk
  await raw(t.ana, ['pull', '-q']).catch(() => {});
  const t2 = await team('b-moddel', { files: { 'gone.txt': lines(4) } });
  await matePush(t2.ana, { 'gone.txt': null }, 'ana deletes the file');
  write(t2.me, 'gone.txt', lines(4) + 'my addition\n');
  good(await git.commit({ cwd: t2.me, message: 'I change it' }));
  const md = bad(await git.pull({ cwd: t2.me, allowMerge: true }), 'conflict', 'modify/delete conflict');
  eq(md.conflicts, ['gone.txt'], 'the file is listed');
  eq(read(t2.me, 'gone.txt'), lines(4) + 'my addition\n', 'my version is still on disk');
  const info = good(await git.info({ cwd: t2.me }));
  eq(info.files.find((f) => f.path === 'gone.txt').status, 'U', 'shown as a conflict');
  // keeping my version: the file has no markers, so committing resolves it
  good(await git.commit({ cwd: t2.me, message: 'keep my version' }), 'commit keeps the file');
  eq(read(t2.me, 'gone.txt'), lines(4) + 'my addition\n', 'kept');
  good(await git.push({ cwd: t2.me }));
});

test('B default branch renamed on the remote', async () => {
  const t = await team('b-defrename');
  eq(good(await git.info({ cwd: t.me })).defaultBranch, 'main', 'starts as main');
  // the admin renames main to trunk on the server
  await raw(t.origin, ['branch', '-m', 'main', 'trunk']);
  await raw(t.origin, ['symbolic-ref', 'HEAD', 'refs/heads/trunk']);
  await raw(t.ana, ['fetch', '-q', '--prune', 'origin']);
  await raw(t.ana, ['checkout', '-q', '-b', 'trunk', 'origin/trunk']);
  await matePush(t.ana, { 'after.txt': 'after the rename\n' }, 'first commit on trunk');
  write(t.me, 'mine.txt', 'mine\n');
  good(await git.commit({ cwd: t.me, message: 'made on the old main' }));
  const head = await raw(t.me, ['rev-parse', 'HEAD']);
  const p = bad(await git.pull({ cwd: t.me }), 'upstreamGone', 'pull on the renamed branch');
  ok(/no longer exists online/i.test(p.error) && /renamed/i.test(p.error), p.error);
  good(await git.fetch({ cwd: t.me }));
  let i = good(await git.info({ cwd: t.me }));
  eq([i.branch, i.upstreamGone, i.defaultBranch], ['main', true, 'trunk'], 'after a fetch the app knows the new main branch');
  const b = good(await git.branches({ cwd: t.me }));
  eq(b.defaultBranch, 'trunk', 'branch list agrees');
  const trunk = b.branches.find((x) => x.name === 'trunk');
  eq([trunk.local, trunk.remote, trunk.protected], [false, true, true], 'trunk is listed, online only, protected');
  // moving over: switch to trunk, my commit is still on the old local branch and can be brought along
  good(await git.checkout({ cwd: t.me, name: 'trunk' }));
  eq(read(t.me, 'after.txt'), 'after the rename\n', 'on the new main branch');
  eq(await raw(t.me, ['rev-parse', 'main']), head, 'my commit is safe on the old local branch');
  bad(await git.deleteBranch({ cwd: t.me, name: 'main' }), null, 'the old main cannot be deleted by accident');
  i = good(await git.info({ cwd: t.me }));
  eq([i.upstream, i.upstreamGone, i.behind], ['origin/trunk', false, 0], 'tracking the new branch');
  // new branches start from the new default
  good(await git.newBranch({ cwd: t.me, name: 'topic', from: 'trunk' }));
  ok(exists(t.me, 'after.txt'), 'branched from trunk');
});

test('B remote becomes unreachable: every action fails fast with a plain message, then recovers', async () => {
  const t = await team('b-offline');
  write(t.me, 'a.txt', 'a\n');
  good(await git.commit({ cwd: t.me, message: 'local' }));
  write(t.me, 'wip.txt', 'wip\n');
  const moved = t.origin + '-moved';
  fs.renameSync(t.origin, moved);
  try {
    const head = await raw(t.me, ['rev-parse', 'HEAD']);
    const times = {};
    for (const [name, call] of [['fetch', () => git.fetch({ cwd: t.me })], ['pull', () => git.pull({ cwd: t.me })], ['push', () => git.push({ cwd: t.me })], ['sync', () => git.sync({ cwd: t.me })],
      ['commit and push', () => git.commit({ cwd: t.me, message: 'offline commit', push: true })], ['delete online branch', () => git.deleteBranch({ cwd: t.me, name: 'nope', remote: true })]]) {
      const [r, ms] = await timed(10000, name + ' with the remote gone', call);
      times[name] = ms;
      bad(r, null, name + ' offline');
      if (name !== 'delete online branch') ok(r.notFound || r.network, name + ' is flagged as a connection problem: ' + JSON.stringify(r).slice(0, 300));
      ok(!r.error.includes(t.origin), name + ' does not dump the address into the message: ' + r.error);
    }
    // commit and push: the commit is kept and the message says so
    eq(await raw(t.me, ['log', '-1', '--format=%s']), 'offline commit', 'the commit happened');
    ok(await raw(t.me, ['rev-parse', 'HEAD~1']) === head, 'on top of my earlier commit');
    // local work goes on
    good(await git.info({ cwd: t.me }));
    good(await git.branches({ cwd: t.me }));
    good(await git.newBranch({ cwd: t.me, name: 'offline-work' }));
    write(t.me, 'b.txt', 'b\n');
    good(await git.commit({ cwd: t.me, message: 'still working' }));
    good(await git.checkout({ cwd: t.me, name: 'main' }));
    good(await git.stash({ cwd: t.me }).then((r) => (r.ok ? r : { ok: true })));
    note('remote unreachable (folder renamed): ' + Object.entries(times).map(([k, v]) => k + ' ' + v + ' ms').join(', '));
  } finally {
    fs.renameSync(moved, t.origin);
  }
  // back online: everything goes through
  const s = good(await git.sync({ cwd: t.me }), 'sync after the remote is back');
  eq(s.pushed, true, 'pushed');
  eq(await raw(t.origin, ['rev-parse', 'refs/heads/main']), await raw(t.me, ['rev-parse', 'main']), 'remote has the offline commits');
});

test('B a network address that never answers: stopped by the timeout, no hang', async () => {
  // A local port nothing listens on: refused at once. No packet leaves this computer.
  const t = await team('b-refused', { third: false });
  await raw(t.me, ['remote', 'set-url', 'origin', 'http://127.0.0.1:9/nothing/here.git']);
  for (const [name, call] of [['fetch', () => git.fetch({ cwd: t.me })], ['push', () => git.push({ cwd: t.me })], ['pull', () => git.pull({ cwd: t.me })]]) {
    const [r, ms] = await timed(15000, name + ' to a closed local port', call);
    bad(r, 'network', name + ' to a closed port');
    ok(ms < 15000, name + ' took ' + ms);
  }
});
