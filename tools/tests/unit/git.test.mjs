// Unit tests for electron/services/git.cjs and github.cjs.
// Run: node tools\tests\unit\git.test.mjs [--only <substring>] [--jobs <n>]
// Plain node, no framework, no network writes. Everything happens in throwaway folders under os.tmpdir().
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const svcDir = path.resolve(here, '..', '..', '..', 'electron', 'services');

// ---- sandbox: temp folder + an empty global git config, so the machine's own settings cannot change results
const BASE = path.join(fs.realpathSync.native(os.tmpdir()), 'zot-studio-git-test-' + Math.random().toString(36).slice(2, 10));
fs.mkdirSync(BASE, { recursive: true });
const GLOBAL_CFG = path.join(BASE, 'global.gitconfig');
fs.writeFileSync(GLOBAL_CFG, '');
process.env.GIT_CONFIG_GLOBAL = GLOBAL_CFG;
process.env.GIT_CONFIG_NOSYSTEM = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL', 'GIT_DIR', 'GIT_WORK_TREE']) delete process.env[k];

const git = require(path.join(svcDir, 'git.cjs'));
const gh = require(path.join(svcDir, 'github.cjs'));
const G = git._internal;
const GIT_EXE = G.exe('git');

function cleanup() {
  for (let i = 0; i < 5; i++) {
    try { fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) { /* retry */ }
    if (!fs.existsSync(BASE)) return true;
  }
  return !fs.existsSync(BASE);
}
process.on('exit', cleanup);

// ---- tiny helpers
const argv = process.argv.slice(2);
const argOf = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
const ONLY = argOf('--only');
const JOBS = Math.max(1, Number(argOf('--jobs')) || 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Failure extends Error {}
function ok(cond, msg) { if (!cond) throw new Failure(msg || 'assertion failed'); }
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Failure((msg || 'not equal') + ': expected ' + e + ' but got ' + a);
}
/** Asserts a clean failure result: ok false, a readable message, optional flag set. */
function bad(r, flag, msg) {
  const label = (msg || 'call') + ' -> ' + JSON.stringify(r).slice(0, 400);
  ok(r && r.ok === false, 'expected a failure, ' + label);
  ok(typeof r.error === 'string' && r.error.length > 10, 'expected a human error message, ' + label);
  ok(!/\u2014/.test(r.error), 'error message contains an em dash, ' + label);
  ok(!/^(fatal|error):/i.test(r.error), 'raw git error leaked into the message, ' + label);
  if (flag) ok(r[flag], 'expected flag ' + flag + ', ' + label);
  return r;
}
function good(r, msg) {
  ok(r && r.ok === true, (msg || 'call') + ' should succeed -> ' + JSON.stringify(r).slice(0, 500));
  return r;
}

let seq = 0;
function dir(label) {
  const d = path.join(BASE, String(++seq).padStart(3, '0') + '-' + label);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function write(repo, rel, content) {
  const f = path.join(repo, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}
const read = (repo, rel) => fs.readFileSync(path.join(repo, rel), 'utf8');
const exists = (repo, rel) => fs.existsSync(path.join(repo, rel));
const lines = (n, prefix = 'line') => Array.from({ length: n }, (_, i) => prefix + (i + 1)).join('\n') + '\n';

/** Raw git for test setup and for checking results independently of the code under test. */
function raw(cwd, args, env) {
  return new Promise((resolve, reject) => {
    execFile(GIT_EXE, ['-c', 'core.quotepath=false', ...args], { cwd, windowsHide: true, timeout: 30000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...(env || {}) } }, (err, stdout, stderr) => {
      if (err) reject(new Error('git ' + args.join(' ') + ' failed: ' + String(stderr || err.message).trim()));
      else resolve(String(stdout).replace(/\r?\n$/, ''));
    });
  });
}
async function rawOk(cwd, args) { try { await raw(cwd, args); return true; } catch (_) { return false; } }

async function ident(repo) {
  await raw(repo, ['config', 'user.name', 'Test User']);
  await raw(repo, ['config', 'user.email', 'test@example.com']);
}
/** New repo with identity; `commit: true` adds one commit (README.md). */
async function mkRepo(label, opt = {}) {
  const d = dir(label);
  good(await git.init({ cwd: d }), 'init');
  await ident(d);
  if (opt.commit !== false) {
    write(d, 'README.md', '# test\n');
    await raw(d, ['add', '-A']);
    await raw(d, ['commit', '-q', '-m', 'first']);
  }
  return d;
}
async function rawCommit(repo, msg, date) {
  await raw(repo, ['add', '-A']);
  const env = date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : undefined;
  await raw(repo, ['commit', '-q', '-m', msg], env);
}
async function mkBare(label) {
  const d = dir(label + '.git');
  await raw(d, ['init', '-q', '--bare', '-b', 'main']);
  return d;
}
/** bare origin + repo A (one commit, pushed, upstream set) + clone B. */
async function pair(label) {
  const origin = await mkBare(label + '-origin');
  const a = await mkRepo(label + '-a');
  good(await git.setRemote({ cwd: a, url: origin }), 'setRemote');
  good(await git.push({ cwd: a }), 'first push');
  const b = path.join(BASE, String(++seq).padStart(3, '0') + '-' + label + '-b');
  good(await git.clone({ url: origin, dir: b }), 'clone');
  await ident(b);
  return { origin, a, b };
}
const samePath = (x, y) => path.resolve(x).toLowerCase() === path.resolve(y).toLowerCase();
const fileOf = (info, p) => info.files.find((f) => f.path === p);

// ---- test registry
const tests = [];
function test(name, fn, opt = {}) { tests.push({ name, fn, serial: !!opt.serial }); }

// ============================================================ git: basics

test('plain folder: isRepo false, operations fail cleanly', async () => {
  const d = dir('plain');
  write(d, 'a.txt', 'hello\n');
  const i = good(await git.info({ cwd: d }));
  eq(i.isRepo, false, 'isRepo');
  eq(i.files, [], 'files');
  eq(i.lastCommit, null, 'lastCommit');
  eq(i.github, null, 'github');
  for (const op of ['diff', 'branches', 'log', 'commit', 'push', 'pull', 'fetch', 'sync', 'stash', 'unstash', 'discard', 'undoCommit', 'newBranch', 'checkout', 'deleteBranch', 'setRemote']) {
    bad(await git[op]({ cwd: d, path: 'a.txt', message: 'x', name: 'feature', url: 'https://github.com/a/b.git' }), 'notRepo', op);
  }
  ok(!exists(d, '.git'), 'nothing may create a .git folder');
});

test('nonexistent cwd and bad payloads', async () => {
  const missing = path.join(BASE, 'does-not-exist-' + Date.now());
  const d = dir('badcwd');
  write(d, 'file.txt', 'x');
  const all = ['info', 'diff', 'branches', 'log', 'init', 'fetch', 'pull', 'push', 'sync', 'stash', 'unstash', 'undoCommit', 'commit', 'discard', 'newBranch', 'checkout', 'deleteBranch', 'setRemote'];
  for (const op of all) {
    bad(await git[op]({ cwd: missing, message: 'x', name: 'b', path: 'a', url: 'https://github.com/a/b' }), null, op + ' missing folder');
    bad(await git[op]({ cwd: path.join(d, 'file.txt') }), null, op + ' cwd is a file');
    bad(await git[op]({}), null, op + ' no cwd');
    bad(await git[op](), null, op + ' no payload');
    bad(await git[op](null), null, op + ' null payload');
    bad(await git[op]({ cwd: 42 }), null, op + ' numeric cwd');
    bad(await git[op]({ cwd: 'bad\0path' }), null, op + ' NUL in cwd');
  }
  ok(!fs.existsSync(missing), 'the missing folder must not be created');
  bad(await git.clone({}), null, 'clone no payload');
  bad(await git.clone({ url: 'https://github.com/a/b.git', dir: 'relative\\dir' }), null, 'clone relative dir');
});

test('init: new repo, unborn branch, second init is harmless', async () => {
  const d = dir('init');
  const r = good(await git.init({ cwd: d }));
  ok(typeof r.message === 'string' && r.message, 'message');
  ok(exists(d, '.git'), '.git created');
  const i = good(await git.info({ cwd: d }));
  eq(i.isRepo, true, 'isRepo');
  eq(i.branch, 'main', 'branch');
  eq(i.detached, false, 'detached');
  eq(i.files, [], 'files');
  eq(i.lastCommit, null, 'lastCommit');
  eq(i.upstream, null, 'upstream');
  eq([i.ahead, i.behind, i.stashCount], [0, 0, 0], 'counts');
  eq(i.defaultBranch, 'main', 'defaultBranch');
  ok(samePath(i.root, d), 'root');
  const again = good(await git.init({ cwd: d }));
  eq(again.already, true, 'already');
});

test('unborn repo: info, diff, log, branches, and safe refusals', async () => {
  const d = await mkRepo('unborn', { commit: false });
  write(d, 'a.txt', 'one\ntwo\nthree\n');
  write(d, 'staged.txt', 'x\ny\n');
  await raw(d, ['add', '--', 'staged.txt']);
  const i = good(await git.info({ cwd: d }));
  eq(i.files.length, 2, 'file count');
  eq(fileOf(i, 'a.txt'), { path: 'a.txt', status: '?', add: 3, del: 0 }, 'untracked');
  eq(fileOf(i, 'staged.txt'), { path: 'staged.txt', status: 'A', add: 2, del: 0 }, 'staged');
  const da = good(await git.diff({ cwd: d, path: 'a.txt' }));
  eq(da.rows.filter((r) => r.t === '+').map((r) => [r.b, r.l]), [[1, 'one'], [2, 'two'], [3, 'three']], 'untracked rows');
  ok(da.rows.every((r) => r.t === '+' || r.t === 'h'), 'only + rows');
  const ds = good(await git.diff({ cwd: d, path: 'staged.txt' }));
  eq(ds.rows.filter((r) => r.t === '+').map((r) => [r.b, r.l]), [[1, 'x'], [2, 'y']], 'staged rows');
  eq(good(await git.log({ cwd: d })).commits, [], 'log');
  const b = good(await git.branches({ cwd: d }));
  eq(b.branches, [], 'branches');
  eq(b.current, 'main', 'current');
  bad(await git.push({ cwd: d }), null, 'push');
  bad(await git.stash({ cwd: d }), 'noCommits', 'stash');
  bad(await git.undoCommit({ cwd: d }), 'noCommits', 'undo');
  bad(await git.discard({ cwd: d }), 'noCommits', 'discard');
  eq(read(d, 'a.txt'), 'one\ntwo\nthree\n', 'file intact after refused discard');
  ok(exists(d, 'staged.txt'), 'staged file intact');
  const c = good(await git.commit({ cwd: d, message: 'first commit' }));
  ok(/^[0-9a-f]{40}$/.test(c.sha), 'sha');
  const after = good(await git.info({ cwd: d }));
  eq(after.files, [], 'clean after first commit');
  eq(after.lastCommit.msg, 'first commit', 'lastCommit');
  eq(after.lastCommit.author, 'Test User', 'author');
  ok(!Number.isNaN(Date.parse(after.lastCommit.time)), 'time is a date');
});

const SPACED = 'sp ace \u00fcn\u00ef \u6587.txt';
const NEWFILE = 'new file \u00fc.txt';

test('info: modified, deleted, renamed, untracked, spaces and unicode, numstat counts', async () => {
  const d = await mkRepo('kinds', { commit: false });
  write(d, 'mod.txt', lines(10));
  write(d, 'del.txt', 'a\nb\nc\n');
  write(d, 'ren.txt', lines(8, 'r'));
  write(d, SPACED, 'one\ntwo\n');
  write(d, 'sub/deep.txt', 'deep\n');
  await rawCommit(d, 'base');
  write(d, 'mod.txt', lines(10).replace('line5\n', 'LINE5\n') + 'line11\n');
  fs.rmSync(path.join(d, 'del.txt'));
  await raw(d, ['mv', 'ren.txt', 'renamed.txt']);
  write(d, SPACED, 'one\ntwo\nthree\n');
  write(d, NEWFILE, 'a\nb\nc\nd'); // no newline at the end: still 4 lines
  write(d, 'dir/in ner.txt', 'x\n');
  write(d, 'added.txt', 'p\nq\n');
  await raw(d, ['add', '--', 'added.txt']);
  const i = good(await git.info({ cwd: d }));
  eq(i.files.length, 7, 'file count: ' + i.files.map((f) => f.path).join('|'));
  eq(fileOf(i, 'mod.txt'), { path: 'mod.txt', status: 'M', add: 2, del: 1 }, 'modified');
  eq(fileOf(i, 'del.txt'), { path: 'del.txt', status: 'D', add: 0, del: 3 }, 'deleted');
  eq(fileOf(i, 'renamed.txt'), { path: 'renamed.txt', oldPath: 'ren.txt', status: 'R', add: 0, del: 0 }, 'renamed');
  eq(fileOf(i, SPACED), { path: SPACED, status: 'M', add: 1, del: 0 }, 'spaces + unicode');
  eq(fileOf(i, NEWFILE), { path: NEWFILE, status: '?', add: 4, del: 0 }, 'untracked unicode');
  eq(fileOf(i, 'dir/in ner.txt'), { path: 'dir/in ner.txt', status: '?', add: 1, del: 0 }, 'untracked in folder');
  eq(fileOf(i, 'added.txt'), { path: 'added.txt', status: 'A', add: 2, del: 0 }, 'staged new');
  ok(!i.filesTruncated, 'not truncated');
  // diff of the odd names
  const ds = good(await git.diff({ cwd: d, path: SPACED }));
  eq(ds.rows.filter((r) => r.t === '+').map((r) => [r.b, r.l]), [[3, 'three']], 'diff of spaced file');
  const dn = good(await git.diff({ cwd: d, path: NEWFILE }));
  eq(dn.rows.filter((r) => r.t === '+').length, 4, 'diff of untracked unicode file');
  const dr = good(await git.diff({ cwd: d, path: 'renamed.txt', oldPath: 'ren.txt' }));
  eq(dr.rows, [], 'pure rename has no changed lines');
  // staged then deleted again, and a rename with an edit
  write(d, 'renamed.txt', lines(8, 'r').replace('r3\n', 'R3\n'));
  const i2 = good(await git.info({ cwd: d }));
  const rn = fileOf(i2, 'renamed.txt');
  eq([rn.status, rn.oldPath, rn.add, rn.del], ['R', 'ren.txt', 1, 1], 'rename with edit');
});

test('diff: rows, line numbers, deleted, untracked, path safety, caps', async () => {
  const d = await mkRepo('diff', { commit: false });
  write(d, 'f.txt', lines(20, 'L'));
  write(d, 'gone.txt', 'a\nb\nc\n');
  write(d, 'big.txt', 'start\n');
  write(d, 'same.txt', 'same\n');
  await rawCommit(d, 'base');
  write(d, 'f.txt', lines(20, 'L').replace('L10\n', 'changed\n'));
  const r = good(await git.diff({ cwd: d, path: 'f.txt' }));
  eq(r.binary, false, 'binary');
  eq(r.truncated, false, 'truncated');
  ok(r.rows[0].l.startsWith('@@ -7,7 +7,7 @@'), 'hunk header: ' + r.rows[0].l);
  r.rows[0].l = '@@ -7,7 +7,7 @@'; // git may append the nearest heading line after the second @@
  eq(r.rows, [
    { t: 'h', l: '@@ -7,7 +7,7 @@' },
    { t: ' ', a: 7, b: 7, l: 'L7' }, { t: ' ', a: 8, b: 8, l: 'L8' }, { t: ' ', a: 9, b: 9, l: 'L9' },
    { t: '-', a: 10, l: 'L10' }, { t: '+', b: 10, l: 'changed' },
    { t: ' ', a: 11, b: 11, l: 'L11' }, { t: ' ', a: 12, b: 12, l: 'L12' }, { t: ' ', a: 13, b: 13, l: 'L13' },
  ], 'rows');
  // two hunks, insertions shift the new line numbers
  write(d, 'f.txt', 'new0\n' + lines(20, 'L').replace('L18\n', ''));
  const r2 = good(await git.diff({ cwd: d, path: 'f.txt' }));
  eq(r2.rows.filter((x) => x.t === 'h').length, 2, 'two hunks');
  eq(r2.rows.find((x) => x.t === '+'), { t: '+', b: 1, l: 'new0' }, 'insert at top');
  eq(r2.rows.find((x) => x.t === '-'), { t: '-', a: 18, l: 'L18' }, 'removed line');
  eq(r2.rows.find((x) => x.l === 'L17'), { t: ' ', a: 17, b: 18, l: 'L17' }, 'shifted numbers');
  // deleted
  fs.rmSync(path.join(d, 'gone.txt'));
  const del = good(await git.diff({ cwd: d, path: 'gone.txt' }));
  eq(del.rows.slice(1), [{ t: '-', a: 1, l: 'a' }, { t: '-', a: 2, l: 'b' }, { t: '-', a: 3, l: 'c' }], 'deleted rows');
  eq(del.rows[0].t, 'h', 'deleted header');
  // untracked, with CRLF endings and an absolute path inside the repo
  write(d, 'new dir/u.txt', 'x\r\ny\r\n');
  const un = good(await git.diff({ cwd: d, path: path.join(d, 'new dir', 'u.txt') }));
  eq(un.rows, [{ t: 'h', l: '@@ -0,0 +1,2 @@' }, { t: '+', b: 1, l: 'x' }, { t: '+', b: 2, l: 'y' }], 'untracked rows');
  eq(good(await git.diff({ cwd: d, path: 'new dir\\u.txt' })).rows.length, 3, 'backslash path');
  // unchanged and unknown files
  eq(good(await git.diff({ cwd: d, path: 'same.txt' })).rows, [], 'unchanged');
  eq(good(await git.diff({ cwd: d, path: 'nope.txt' })).rows, [], 'unknown');
  // never outside the repo
  const outside = path.join(BASE, 'outside-secret.txt');
  fs.writeFileSync(outside, 'TOP-SECRET\n');
  for (const p of ['..\\outside-secret.txt', '../outside-secret.txt', outside, 'sub/../../outside-secret.txt', '.', '', 42, null, '.git/config', '.git\\HEAD', 'a\0b']) {
    const o = await git.diff({ cwd: d, path: p });
    bad(o, null, 'diff ' + String(p));
    ok(JSON.stringify(o).indexOf('TOP-SECRET') === -1, 'content leaked for ' + String(p));
  }
  // pathspec magic is not interpreted
  eq(good(await git.diff({ cwd: d, path: ':(top)f.txt' })).rows, [], 'pathspec magic treated as a plain name');
  eq(good(await git.diff({ cwd: d, path: '*.txt' })).rows, [], 'glob treated as a plain name');
  // caps
  write(d, 'big.txt', 'start\n' + lines(4000, 'n'));
  const big = good(await git.diff({ cwd: d, path: 'big.txt' }));
  eq([big.rows.length, big.truncated], [3000, true], 'tracked cap');
  write(d, 'big-new.txt', lines(4000, 'n'));
  const bigNew = good(await git.diff({ cwd: d, path: 'big-new.txt' }));
  eq([bigNew.rows.length, bigNew.truncated], [3000, true], 'untracked cap');
  eq(bigNew.rows[2999].b, 2999, 'last row number');
});

test('diff and info: binary files, autocrlf', async () => {
  const d = await mkRepo('binary', { commit: false });
  const bin = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0, 255, 254, 10, 13, 0]);
  write(d, 'img.png', bin);
  write(d, 'crlf.txt', 'a\r\nb\r\nc\r\n');
  await raw(d, ['config', 'core.autocrlf', 'true']);
  await rawCommit(d, 'base');
  write(d, 'img.png', Buffer.concat([bin, Buffer.from([0, 9, 9, 9])]));
  write(d, 'new.bin', Buffer.concat([Buffer.alloc(64), bin]));
  write(d, 'crlf.txt', 'a\r\nB\r\nc\r\n');
  eq(good(await git.diff({ cwd: d, path: 'img.png' })), { ok: true, rows: [], binary: true, truncated: false }, 'tracked binary');
  eq(good(await git.diff({ cwd: d, path: 'new.bin' })), { ok: true, rows: [], binary: true, truncated: false }, 'untracked binary');
  const i = good(await git.info({ cwd: d }));
  eq(fileOf(i, 'img.png'), { path: 'img.png', status: 'M', add: 0, del: 0 }, 'binary counts');
  eq(fileOf(i, 'new.bin'), { path: 'new.bin', status: '?', add: 0, del: 0 }, 'untracked binary counts');
  eq(fileOf(i, 'crlf.txt'), { path: 'crlf.txt', status: 'M', add: 1, del: 1 }, 'crlf counts');
  const c = good(await git.diff({ cwd: d, path: 'crlf.txt' }));
  ok(c.rows.every((r) => !/\r/.test(r.l)), 'no carriage returns in rows');
  eq(c.rows.filter((r) => r.t !== ' ' && r.t !== 'h'), [{ t: '-', a: 2, l: 'b' }, { t: '+', b: 2, l: 'B' }], 'crlf rows');
});

test('commit: stages everything, odd messages, nothing to commit, missing identity', async () => {
  const d = await mkRepo('commit');
  write(d, 'a.txt', 'a\n');
  write(d, SPACED, 'b\n');
  fs.rmSync(path.join(d, 'README.md'));
  bad(await git.commit({ cwd: d, message: '' }), null, 'empty message');
  bad(await git.commit({ cwd: d, message: '   \n ' }), null, 'blank message');
  bad(await git.commit({ cwd: d }), null, 'no message');
  eq(good(await git.info({ cwd: d })).files.length, 3, 'still 3 changes after refused commits');
  const msg = '--amend "quoted" & %PATH% $(x) \u010d\u0107\u017e';
  const c = good(await git.commit({ cwd: d, message: msg + '\n\nbody line' }));
  ok(/^[0-9a-f]{40}$/.test(c.sha), 'sha');
  const i = good(await git.info({ cwd: d }));
  eq(i.files, [], 'clean');
  eq(i.lastCommit.msg, msg, 'message kept literally');
  eq(i.lastCommit.sha, c.sha, 'sha matches');
  eq(await raw(d, ['rev-list', '--count', 'HEAD']), '2', 'a new commit, not an amend');
  eq((await raw(d, ['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n').sort(), ['a.txt', SPACED].sort(), 'tree');
  bad(await git.commit({ cwd: d, message: 'again' }), 'nothingToCommit', 'nothing to commit');
  eq(await raw(d, ['rev-list', '--count', 'HEAD']), '2', 'no empty commit');
  // identity
  const n = dir('noident');
  good(await git.init({ cwd: n }));
  write(n, 'x.txt', 'x\n');
  const r = bad(await git.commit({ cwd: n, message: 'hello' }), 'needsIdentity', 'no identity');
  ok(/name/i.test(r.error) && /email/i.test(r.error), 'message mentions name and email');
  ok(!(await rawOk(n, ['rev-parse', '--verify', 'HEAD'])), 'no commit was made');
  await raw(n, ['config', 'user.name', 'Only Name']);
  bad(await git.commit({ cwd: n, message: 'hello' }), 'needsIdentity', 'name without email');
  ok(!(await rawOk(n, ['rev-parse', '--verify', 'HEAD'])), 'still no commit');
});

// ============================================================ git: remotes

test('push: automatic upstream, no remote, already online, commit with push', async () => {
  const origin = await mkBare('push-origin');
  const d = await mkRepo('push');
  bad(await git.push({ cwd: d }), 'noRemote', 'push without remote');
  bad(await git.pull({ cwd: d }), 'noRemote', 'pull without remote');
  bad(await git.fetch({ cwd: d }), 'noRemote', 'fetch without remote');
  good(await git.setRemote({ cwd: d, url: origin }));
  const before = good(await git.info({ cwd: d }));
  eq(before.upstream, null, 'no upstream yet');
  const p = good(await git.push({ cwd: d }));
  eq([p.setUpstream, p.pushed, p.branch], [true, true, 'main'], 'first push');
  const i = good(await git.info({ cwd: d }));
  eq([i.upstream, i.ahead, i.behind], ['origin/main', 0, 0], 'upstream set');
  eq(await raw(origin, ['rev-parse', 'refs/heads/main']), i.lastCommit.sha, 'origin has the commit');
  write(d, 'two.txt', '2\n');
  good(await git.commit({ cwd: d, message: 'two' }));
  eq(good(await git.info({ cwd: d })).ahead, 1, 'ahead 1');
  const lg = good(await git.log({ cwd: d }));
  eq(lg.commits.map((c) => [c.msg, c.unpushed, c.merge]), [['two', true, false], ['first', false, false]], 'log unpushed flags');
  const p2 = good(await git.push({ cwd: d }));
  eq([p2.setUpstream, p2.pushed], [false, true], 'second push');
  eq(good(await git.push({ cwd: d })).pushed, false, 'nothing left to push');
  eq(good(await git.info({ cwd: d })).ahead, 0, 'ahead 0');
  // commit + push on a brand new branch sets its upstream too
  good(await git.newBranch({ cwd: d, name: 'feature/x' }));
  write(d, 'three.txt', '3\n');
  const c = good(await git.commit({ cwd: d, message: 'three', push: true }));
  eq(c.pushed, true, 'commit pushed');
  eq(good(await git.info({ cwd: d })).upstream, 'origin/feature/x', 'branch upstream');
  eq(await raw(origin, ['rev-parse', 'refs/heads/feature/x']), c.sha, 'origin has the branch');
  eq(good(await git.log({ cwd: d, limit: 1 })).commits.length, 1, 'log limit');
});

test('ahead/behind after another clone pushes, fetch, fast-forward pull, rejected push', async () => {
  const { a, b, origin } = await pair('ab');
  write(b, 'from-b.txt', 'b\n');
  good(await git.commit({ cwd: b, message: 'from b', push: true }));
  eq(good(await git.info({ cwd: a })).behind, 0, 'not known before fetch');
  good(await git.fetch({ cwd: a }));
  const i = good(await git.info({ cwd: a }));
  eq([i.ahead, i.behind], [0, 1], 'behind 1');
  const p = good(await git.pull({ cwd: a }));
  eq([p.updated, p.merged], [true, false], 'fast-forward');
  ok(/1 new commit/.test(p.message), 'message: ' + p.message);
  eq(read(a, 'from-b.txt'), 'b\n', 'file arrived');
  const i2 = good(await git.info({ cwd: a }));
  eq([i2.ahead, i2.behind, i2.files.length], [0, 0, 0], 'in sync');
  eq(good(await git.pull({ cwd: a })).updated, false, 'already up to date');
  // push rejected: origin moved on, we did not fetch
  write(b, 'more-b.txt', 'b2\n');
  good(await git.commit({ cwd: b, message: 'more b', push: true }));
  write(a, 'from-a.txt', 'a\n');
  good(await git.commit({ cwd: a, message: 'from a' }));
  const originHead = await raw(origin, ['rev-parse', 'refs/heads/main']);
  const rej = bad(await git.push({ cwd: a }), 'needsPull', 'rejected push');
  ok(/pull first/i.test(rej.error), 'says Pull first: ' + rej.error);
  ok(typeof rej.detail === 'string' && rej.detail.length > 0 && rej.detail.length <= 2000, 'detail kept');
  eq(await raw(origin, ['rev-parse', 'refs/heads/main']), originHead, 'origin not overwritten (no force)');
  // sync = pull (needs merge here) then push
  bad(await git.sync({ cwd: a }), 'diverged', 'sync without merge');
  const s = good(await git.sync({ cwd: a, allowMerge: true }));
  eq([s.pulled, s.pushed], [true, true], 'sync');
  const i3 = good(await git.info({ cwd: a }));
  eq([i3.ahead, i3.behind], [0, 0], 'synced');
  eq(await raw(origin, ['rev-parse', 'refs/heads/main']), i3.lastCommit.sha, 'origin has the merge');
});

test('pull that cannot fast-forward: clear error, repo untouched, merge only when allowed', async () => {
  const { a, b } = await pair('diverge');
  write(b, 'b.txt', 'b\n');
  good(await git.commit({ cwd: b, message: 'b work', push: true }));
  write(a, 'a.txt', 'a\n');
  good(await git.commit({ cwd: a, message: 'a work' }));
  write(a, 'wip.txt', 'not committed\n');
  const head = await raw(a, ['rev-parse', 'HEAD']);
  const r = bad(await git.pull({ cwd: a }), 'diverged', 'diverged pull');
  ok(/merge/i.test(r.error), 'message offers the merge: ' + r.error);
  eq(await raw(a, ['rev-parse', 'HEAD']), head, 'HEAD unchanged');
  ok(!exists(a, '.git/MERGE_HEAD') && !exists(a, '.git/rebase-merge') && !exists(a, '.git/rebase-apply'), 'no merge or rebase in progress');
  ok(!exists(a, 'b.txt'), 'remote file not checked out');
  eq(read(a, 'wip.txt'), 'not committed\n', 'local work intact');
  eq(good(await git.info({ cwd: a })).files.map((f) => f.path), ['wip.txt'], 'status unchanged');
  bad(await git.pull({ cwd: a, allowMerge: 'yes' }), 'diverged', 'allowMerge must be exactly true');
  eq(await raw(a, ['rev-parse', 'HEAD']), head, 'HEAD still unchanged');
  const m = good(await git.pull({ cwd: a, allowMerge: true }));
  eq([m.updated, m.merged], [true, true], 'merged');
  eq(read(a, 'b.txt'), 'b\n', 'remote file arrived');
  eq(read(a, 'wip.txt'), 'not committed\n', 'local work still intact');
  const lg = good(await git.log({ cwd: a, limit: 5 }));
  eq(lg.commits[0].merge, true, 'merge commit on top');
  eq(lg.commits.length, 4, 'four commits');
});

test('merge conflict: conflicted files are listed, U status, commit refuses markers', async () => {
  const { a, b } = await pair('conflict');
  write(b, 'README.md', '# from b\n');
  good(await git.commit({ cwd: b, message: 'b edit', push: true }));
  write(a, 'README.md', '# from a\n');
  good(await git.commit({ cwd: a, message: 'a edit' }));
  const r = bad(await git.pull({ cwd: a, allowMerge: true }), 'conflict', 'conflicting pull');
  eq(r.conflicts, ['README.md'], 'conflict list');
  ok(r.error.indexOf('README.md') !== -1, 'message names the file: ' + r.error);
  const i = good(await git.info({ cwd: a }));
  eq(fileOf(i, 'README.md').status, 'U', 'unmerged status');
  const c = bad(await git.commit({ cwd: a, message: 'oops' }), 'conflict', 'commit with markers');
  eq(c.conflicts, ['README.md'], 'commit names the file');
  bad(await git.discard({ cwd: a }), 'conflict', 'discard during a merge');
  ok(/<<<<<<< /.test(read(a, 'README.md')), 'conflict text still there');
  write(a, 'README.md', '# resolved\n');
  good(await git.commit({ cwd: a, message: 'resolved' }));
  eq(good(await git.info({ cwd: a })).files, [], 'clean after resolving');
  eq(good(await git.log({ cwd: a, limit: 1 })).commits[0].merge, true, 'merge commit');
  good(await git.push({ cwd: a }));
});

// ============================================================ git: branches

async function branchyRepo(label) {
  const origin = await mkBare(label + '-origin');
  const d = await mkRepo(label, { commit: false });
  write(d, 'f.txt', 'base\n');
  await rawCommit(d, 'c0', '2024-01-01T00:00:00Z');
  await raw(d, ['branch', 'merged-b']);
  await raw(d, ['checkout', '-q', '-b', 'feat-old']);
  write(d, 'old.txt', 'old\n');
  await rawCommit(d, 'old work', '2024-02-01T00:00:00Z');
  await raw(d, ['checkout', '-q', '-b', 'release/1.0', 'main']);
  write(d, 'rel.txt', 'rel\n');
  await rawCommit(d, 'release work', '2024-03-01T00:00:00Z');
  await raw(d, ['checkout', '-q', 'main']);
  write(d, 'main2.txt', 'm\n');
  await rawCommit(d, 'main work', '2024-04-01T00:00:00Z');
  good(await git.setRemote({ cwd: d, url: origin }));
  await raw(d, ['push', '-q', 'origin', 'main', 'feat-old:remote-only']);
  good(await git.fetch({ cwd: d }));
  return { d, origin };
}

test('branches: sorted newest first, ahead/behind, protected, merged, remote-only', async () => {
  const { d } = await branchyRepo('branches');
  const r = good(await git.branches({ cwd: d }));
  eq(r.current, 'main', 'current');
  eq(r.defaultBranch, 'main', 'defaultBranch');
  eq(r.branches.map((b) => b.name), ['main', 'release/1.0', 'feat-old', 'remote-only', 'merged-b'], 'order');
  const by = Object.fromEntries(r.branches.map((b) => [b.name, b]));
  const pick = (b) => [b.current, b.local, b.remote, b.ahead, b.behind, b.protected, b.merged];
  eq(pick(by.main), [true, true, true, 0, 0, true, false], 'main');
  eq(pick(by['release/1.0']), [false, true, false, 1, 1, true, false], 'release/1.0');
  eq(pick(by['feat-old']), [false, true, false, 1, 1, false, false], 'feat-old');
  eq(pick(by['remote-only']), [false, false, true, 1, 1, false, false], 'remote-only');
  eq(pick(by['merged-b']), [false, true, false, 0, 1, false, true], 'merged-b');
  eq(by['feat-old'].msg, 'old work', 'msg');
  eq(by['feat-old'].author, 'Test User', 'author');
  eq(new Date(by['feat-old'].time).toISOString(), '2024-02-01T00:00:00.000Z', 'time is ISO');
  ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(by.main.time), 'ISO format');
  ok(git.isProtectedBranch('master') && git.isProtectedBranch('default') && git.isProtectedBranch('release/2') && git.isProtectedBranch('develop', 'develop'), 'protected names');
  ok(!git.isProtectedBranch('feature') && !git.isProtectedBranch('release') && !git.isProtectedBranch('releases/x'), 'not protected');
});

const BAD_NAMES = ['--force', '-d', '-', 'a b', ' lead', 'trail ', 'x..y', 'feat~1', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', '', 'x'.repeat(201), 'a\tb', 'a\nb', 'a\u0000b', 'a\u007fb', 'HEAD', '@', 'a@{1}', '.hidden', 'a/.b', 'end.lock', 'end.', 'a//b', '/a', 'a/', null, undefined, 42, {}, ['main']];

test('branch names: invalid names are rejected everywhere and nothing is created', async () => {
  const { d } = await branchyRepo('badnames');
  const refsBefore = await raw(d, ['for-each-ref', '--format=%(refname) %(objectname)']);
  const headBefore = await raw(d, ['symbolic-ref', 'HEAD']);
  for (const name of BAD_NAMES) {
    const label = JSON.stringify(name === undefined ? 'undefined' : name).slice(0, 30);
    ok(!git.isValidBranchName(name), 'isValidBranchName must reject ' + label);
    bad(await git.newBranch({ cwd: d, name }), 'invalidName', 'newBranch ' + label);
    bad(await git.checkout({ cwd: d, name }), 'invalidName', 'checkout ' + label);
    bad(await git.deleteBranch({ cwd: d, name }), 'invalidName', 'deleteBranch ' + label);
    bad(await git.deleteBranch({ cwd: d, name, force: true, remote: true }), 'invalidName', 'deleteBranch forced ' + label);
    if (typeof name === 'string' && name) bad(await git.newBranch({ cwd: d, name: 'fine-name', from: name }), null, 'newBranch from ' + label);
  }
  eq(await raw(d, ['for-each-ref', '--format=%(refname) %(objectname)']), refsBefore, 'refs unchanged');
  eq(await raw(d, ['symbolic-ref', 'HEAD']), headBefore, 'HEAD unchanged');
  for (const name of ['main', 'feature/login', 'fix-123', 'v1.2.3', 'user/a_b.c', '\u017eivot', 'x'.repeat(200)]) ok(git.isValidBranchName(name), 'should accept ' + name);
});

test('newBranch, checkout (incl. remote-only), deleteBranch rules', async () => {
  const { d, origin } = await branchyRepo('branchops');
  const n = good(await git.newBranch({ cwd: d, name: 'feature/new' }));
  eq(n.branch, 'feature/new', 'branch');
  eq(good(await git.info({ cwd: d })).branch, 'feature/new', 'switched');
  bad(await git.newBranch({ cwd: d, name: 'feature/new' }), 'exists', 'duplicate');
  bad(await git.newBranch({ cwd: d, name: 'main' }), 'exists', 'duplicate of main');
  bad(await git.newBranch({ cwd: d, name: 'x', from: 'no-such-branch' }), 'notFound', 'unknown start');
  ok(!(await rawOk(d, ['show-ref', '--verify', '--quiet', 'refs/heads/x'])), 'x not created');
  good(await git.newBranch({ cwd: d, name: 'from-old', from: 'feat-old' }));
  ok(exists(d, 'old.txt') && !exists(d, 'main2.txt'), 'started from feat-old');
  // checkout
  good(await git.checkout({ cwd: d, name: 'main' }));
  eq(good(await git.info({ cwd: d })).branch, 'main', 'on main');
  good(await git.checkout({ cwd: d, name: 'main' }), 'checkout of the current branch');
  bad(await git.checkout({ cwd: d, name: 'nope' }), 'notFound', 'unknown branch');
  const t = good(await git.checkout({ cwd: d, name: 'remote-only' }));
  eq(t.branch, 'remote-only', 'tracking branch created');
  const i = good(await git.info({ cwd: d }));
  eq([i.branch, i.upstream], ['remote-only', 'origin/remote-only'], 'tracks origin');
  good(await git.checkout({ cwd: d, name: 'main' }));
  // deleteBranch
  bad(await git.deleteBranch({ cwd: d, name: 'main' }), 'current', 'current branch');
  good(await git.checkout({ cwd: d, name: 'feature/new' }));
  bad(await git.deleteBranch({ cwd: d, name: 'main' }), 'protected', 'main');
  bad(await git.deleteBranch({ cwd: d, name: 'main', force: true }), 'protected', 'main forced');
  bad(await git.deleteBranch({ cwd: d, name: 'release/1.0', force: true }), 'protected', 'release branch');
  bad(await git.deleteBranch({ cwd: d, name: 'ghost' }), 'notFound', 'unknown');
  good(await git.checkout({ cwd: d, name: 'main' }));
  const um = bad(await git.deleteBranch({ cwd: d, name: 'feat-old' }), 'unmerged', 'unmerged');
  ok(await rawOk(d, ['show-ref', '--verify', '--quiet', 'refs/heads/feat-old']), 'unmerged branch kept');
  ok(/not merged/i.test(um.error), 'message: ' + um.error);
  bad(await git.deleteBranch({ cwd: d, name: 'feat-old', force: 'true' }), 'unmerged', 'force must be exactly true');
  good(await git.deleteBranch({ cwd: d, name: 'feat-old', force: true }));
  ok(!(await rawOk(d, ['show-ref', '--verify', '--quiet', 'refs/heads/feat-old'])), 'deleted with force');
  good(await git.deleteBranch({ cwd: d, name: 'merged-b' }));
  ok(!(await rawOk(d, ['show-ref', '--verify', '--quiet', 'refs/heads/merged-b'])), 'merged branch deleted');
  // remote delete: refused when unmerged, done with force; the local bare repo plays GitHub here
  bad(await git.deleteBranch({ cwd: d, name: 'remote-only', remote: true }), 'unmerged', 'unmerged remote branch');
  ok(await rawOk(origin, ['show-ref', '--verify', '--quiet', 'refs/heads/remote-only']), 'origin branch kept');
  ok(await rawOk(d, ['show-ref', '--verify', '--quiet', 'refs/heads/remote-only']), 'local branch kept');
  const rd = good(await git.deleteBranch({ cwd: d, name: 'remote-only', remote: true, force: true }));
  eq([rd.localDeleted, rd.remoteDeleted], [true, true], 'both deleted');
  ok(!(await rawOk(origin, ['show-ref', '--verify', '--quiet', 'refs/heads/remote-only'])), 'origin branch deleted');
  ok(await rawOk(origin, ['show-ref', '--verify', '--quiet', 'refs/heads/main']), 'origin main untouched');
});

test('checkout blocked by local changes: clear error, changes intact', async () => {
  const d = await mkRepo('blocked', { commit: false });
  write(d, 'f.txt', 'base\n');
  await rawCommit(d, 'base');
  await raw(d, ['checkout', '-q', '-b', 'other']);
  write(d, 'f.txt', 'other version\n');
  write(d, 'only-other.txt', 'committed on other\n');
  await rawCommit(d, 'other');
  await raw(d, ['checkout', '-q', 'main']);
  write(d, 'f.txt', 'my unsaved work\n');
  const r = bad(await git.checkout({ cwd: d, name: 'other' }), 'wouldOverwrite', 'blocked checkout');
  eq(r.files, ['f.txt'], 'file list');
  ok(/commit or stash/i.test(r.error) && r.error.indexOf('f.txt') !== -1, 'message: ' + r.error);
  eq(read(d, 'f.txt'), 'my unsaved work\n', 'changes intact');
  eq(good(await git.info({ cwd: d })).branch, 'main', 'still on main');
  // an untracked file in the way is protected too
  await raw(d, ['checkout', '-q', '--', 'f.txt']);
  write(d, 'only-other.txt', 'my new untracked file\n');
  const u = bad(await git.checkout({ cwd: d, name: 'other' }), 'wouldOverwrite', 'untracked in the way');
  eq(u.files, ['only-other.txt'], 'untracked file list');
  eq(read(d, 'only-other.txt'), 'my new untracked file\n', 'untracked file intact');
  eq(good(await git.info({ cwd: d })).branch, 'main', 'still on main');
  // changes that do not clash travel along
  fs.rmSync(path.join(d, 'only-other.txt'));
  write(d, 'free.txt', 'free\n');
  good(await git.checkout({ cwd: d, name: 'other' }));
  eq(read(d, 'free.txt'), 'free\n', 'unrelated change kept');
});

// ============================================================ git: stash, discard, undo

test('stash and unstash', async () => {
  const d = await mkRepo('stash');
  bad(await git.stash({ cwd: d }), 'nothingToStash', 'nothing to stash');
  bad(await git.unstash({ cwd: d }), 'nothingToUnstash', 'nothing to unstash');
  write(d, 'README.md', '# changed\n');
  write(d, 'new/' + NEWFILE, 'untracked\n');
  const s = good(await git.stash({ cwd: d }));
  ok(s.label.startsWith('studio-stash '), 'label');
  const i = good(await git.info({ cwd: d }));
  eq([i.files.length, i.stashCount], [0, 1], 'clean with one stash');
  eq(read(d, 'README.md'), '# test\n', 'tracked file reset');
  ok(!exists(d, 'new/' + NEWFILE), 'untracked file put away');
  good(await git.unstash({ cwd: d }));
  eq(read(d, 'README.md'), '# changed\n', 'tracked change back');
  eq(read(d, 'new/' + NEWFILE), 'untracked\n', 'untracked file back');
  eq(good(await git.info({ cwd: d })).stashCount, 0, 'stash used up');
  bad(await git.unstash({ cwd: d, index: 3 }), null, 'bad index');
  // unstash onto a clashing change keeps the stash
  good(await git.stash({ cwd: d, message: '--weird "label"' }));
  eq(await raw(d, ['stash', 'list', '--format=%gs']), 'On main: --weird "label"', 'custom label kept literally');
  write(d, 'README.md', '# other change\n');
  bad(await git.unstash({ cwd: d }), null, 'clashing unstash');
  eq(read(d, 'README.md'), '# other change\n', 'current change intact');
  eq(good(await git.info({ cwd: d })).stashCount, 1, 'stash still kept');
});

test('discard: clean tree, studio-backup stash, backup restores everything', async () => {
  const d = await mkRepo('discard', { commit: false });
  write(d, 'mod.txt', 'original\n');
  write(d, 'del.txt', 'to delete\n');
  write(d, 'keep.txt', 'keep\n');
  await rawCommit(d, 'base');
  eq(good(await git.discard({ cwd: d })).discarded, 0, 'nothing to discard');
  eq(good(await git.info({ cwd: d })).stashCount, 0, 'no empty backup');
  write(d, 'mod.txt', 'my edit\n');
  fs.rmSync(path.join(d, 'del.txt'));
  write(d, 'staged.txt', 'staged new\n');
  await raw(d, ['add', '--', 'staged.txt']);
  write(d, 'deep/folder/' + NEWFILE, 'untracked \u00fc\n');
  write(d, 'untracked.bin', Buffer.from([0, 1, 2, 3, 0, 255]));
  const r = good(await git.discard({ cwd: d }));
  eq(r.discarded, 5, 'discarded count');
  ok(/^studio-backup \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.backup), 'backup name: ' + r.backup);
  const i = good(await git.info({ cwd: d }));
  eq([i.files.length, i.stashCount], [0, 1], 'clean tree, one backup');
  eq(read(d, 'mod.txt'), 'original\n', 'tracked file reset');
  eq(read(d, 'del.txt'), 'to delete\n', 'deleted file back');
  ok(!exists(d, 'staged.txt') && !exists(d, 'deep') && !exists(d, 'untracked.bin'), 'new files gone');
  eq(await raw(d, ['stash', 'list', '--format=%gs']), 'On main: ' + r.backup, 'stash message');
  good(await git.unstash({ cwd: d }));
  eq(read(d, 'mod.txt'), 'my edit\n', 'edit restored');
  ok(!exists(d, 'del.txt'), 'deletion restored');
  eq(read(d, 'staged.txt'), 'staged new\n', 'staged file restored');
  eq(read(d, 'deep/folder/' + NEWFILE), 'untracked \u00fc\n', 'untracked file restored');
  eq([...fs.readFileSync(path.join(d, 'untracked.bin'))], [0, 1, 2, 3, 0, 255], 'binary restored byte for byte');
  eq(good(await git.info({ cwd: d })).files.length, 5, 'all five changes are back');
  // ignored files are never touched
  write(d, '.gitignore', 'secret.env\n');
  write(d, 'secret.env', 'KEEP=1\n');
  good(await git.discard({ cwd: d }));
  eq(read(d, 'secret.env'), 'KEEP=1\n', 'ignored file left alone');
});

test('undoCommit: only the last unpushed, non-first commit', async () => {
  const origin = await mkBare('undo-origin');
  const d = await mkRepo('undo');
  const first = bad(await git.undoCommit({ cwd: d }), 'firstCommit', 'only one commit');
  ok(/first commit/i.test(first.error), first.error);
  eq(await raw(d, ['rev-list', '--count', 'HEAD']), '1', 'first commit kept');
  write(d, 'two.txt', '2\n');
  const c = good(await git.commit({ cwd: d, message: 'two' }));
  const u = good(await git.undoCommit({ cwd: d }));
  eq(u.undone, c.sha, 'undone sha');
  eq(await raw(d, ['rev-list', '--count', 'HEAD']), '1', 'one commit left');
  eq(read(d, 'two.txt'), '2\n', 'work kept');
  eq(good(await git.info({ cwd: d })).files, [{ path: 'two.txt', status: 'A', add: 1, del: 0 }], 'change is staged again');
  good(await git.commit({ cwd: d, message: 'two again' }));
  good(await git.setRemote({ cwd: d, url: origin }));
  good(await git.push({ cwd: d }));
  const head = await raw(d, ['rev-parse', 'HEAD']);
  const p = bad(await git.undoCommit({ cwd: d }), 'pushed', 'already pushed');
  ok(/online/i.test(p.error), p.error);
  eq(await raw(d, ['rev-parse', 'HEAD']), head, 'HEAD unchanged');
  write(d, 'three.txt', '3\n');
  good(await git.commit({ cwd: d, message: 'three' }));
  good(await git.undoCommit({ cwd: d }), 'unpushed commit on top of pushed ones');
  eq(await raw(d, ['rev-parse', 'HEAD']), head, 'back at the pushed commit');
  bad(await git.undoCommit({ cwd: d }), 'pushed', 'cannot go further back');
});

// ============================================================ git: odd states

test('subfolder cwd: root is reported, paths are relative to the root', async () => {
  const d = await mkRepo('subfolder', { commit: false });
  write(d, 'top.txt', 'top\n');
  write(d, 'pkg/app/src/a.txt', 'a\n');
  await rawCommit(d, 'base');
  const sub = path.join(d, 'pkg', 'app');
  write(d, 'top.txt', 'top2\n');
  write(d, 'pkg/app/src/a.txt', 'a\nb\n');
  write(d, 'pkg/app/new.txt', 'n\n');
  const i = good(await git.info({ cwd: sub }));
  ok(samePath(i.root, d), 'root: ' + i.root);
  eq(i.files.map((f) => f.path).sort(), ['pkg/app/new.txt', 'pkg/app/src/a.txt', 'top.txt'], 'paths');
  eq(fileOf(i, 'pkg/app/src/a.txt').add, 1, 'counts');
  eq(good(await git.diff({ cwd: sub, path: 'pkg/app/src/a.txt' })).rows.filter((r) => r.t === '+'), [{ t: '+', b: 2, l: 'b' }], 'diff with a root-relative path');
  eq(good(await git.branches({ cwd: sub })).current, 'main', 'branches');
  good(await git.init({ cwd: sub }), 'init inside a repo');
  ok(!exists(sub, '.git'), 'no nested repository was created');
  good(await git.commit({ cwd: sub, message: 'from subfolder' }));
  eq(good(await git.info({ cwd: d })).files, [], 'everything committed, also outside the subfolder');
});

test('detached HEAD', async () => {
  const d = await mkRepo('detached');
  write(d, 'two.txt', '2\n');
  good(await git.commit({ cwd: d, message: 'two' }));
  const firstSha = await raw(d, ['rev-parse', 'HEAD~1']);
  await raw(d, ['checkout', '-q', '--detach', 'HEAD~1']);
  write(d, 'wip.txt', 'w\n');
  const i = good(await git.info({ cwd: d }));
  eq(i.detached, true, 'detached');
  eq(i.branch, firstSha.slice(0, 7), 'branch shows the short commit id');
  eq(i.upstream, null, 'upstream');
  eq(i.files.map((f) => f.path), ['wip.txt'], 'files');
  eq(i.lastCommit.sha, firstSha, 'lastCommit');
  eq(i.defaultBranch, 'main', 'defaultBranch');
  const b = good(await git.branches({ cwd: d }));
  eq(b.current, null, 'no current branch');
  eq(b.branches.map((x) => [x.name, x.current]), [['main', false]], 'branch list');
  bad(await git.push({ cwd: d }), 'detached', 'push');
  bad(await git.pull({ cwd: d }), 'detached', 'pull');
  eq(good(await git.log({ cwd: d })).commits.length, 1, 'log');
  good(await git.checkout({ cwd: d, name: 'main' }));
  eq(good(await git.info({ cwd: d })).detached, false, 'back on a branch');
  eq(read(d, 'wip.txt'), 'w\n', 'work carried over');
});

test('remote URL parsing and setRemote validation', async () => {
  const P = git.parseGithubUrl;
  const want = { owner: 'my-org', name: 'my.repo_1' };
  for (const u of [
    'https://github.com/my-org/my.repo_1.git', 'https://github.com/my-org/my.repo_1', 'https://github.com/my-org/my.repo_1/',
    'http://github.com/my-org/my.repo_1.git', 'https://www.github.com/my-org/my.repo_1', 'https://user:ghp_abcdefghijklmnop1234@github.com/my-org/my.repo_1.git',
    'git@github.com:my-org/my.repo_1.git', 'git@github.com:my-org/my.repo_1', 'ssh://git@github.com/my-org/my.repo_1.git', 'ssh://git@github.com:22/my-org/my.repo_1',
    'git://github.com/my-org/my.repo_1.git', '  https://GitHub.com/my-org/my.repo_1.git  ',
  ]) eq(P(u), want, u);
  eq(P('https://github.com/a/b.git.git'), { owner: 'a', name: 'b.git' }, 'only one .git is cut');
  for (const u of ['https://gitlab.com/a/b.git', 'git@bitbucket.org:a/b.git', 'https://github.com/a', 'https://github.com/a/b/c', 'https://evilgithub.com/a/b', 'https://github.com.evil.io/a/b', 'C:\\repos\\thing', '', null, undefined, 5, 'https://github.com/a b/c', 'https://github.com/-a-/b$c']) {
    eq(P(u), null, String(u));
  }
  eq(gh.parseGithubUrl('git@github.com:o/n.git'), { owner: 'o', name: 'n' }, 'github.cjs shares the parser');
  // through info, with a credential in the stored URL
  const d = await mkRepo('remoteurl');
  eq(good(await git.info({ cwd: d })).remoteUrl, null, 'no remote');
  good(await git.setRemote({ cwd: d, url: 'git@github.com:acme/site.git' }));
  let i = good(await git.info({ cwd: d }));
  eq([i.remoteUrl, i.github], ['git@github.com:acme/site.git', { owner: 'acme', name: 'site' }], 'ssh');
  const s = good(await git.setRemote({ cwd: d, url: 'https://bob:ghp_SECRETsecretSECRET12345@github.com/acme/site2' }));
  eq(s.replaced, true, 'replaced');
  i = good(await git.info({ cwd: d }));
  eq(i.github, { owner: 'acme', name: 'site2' }, 'https without .git');
  ok(JSON.stringify(i).indexOf('SECRET') === -1 && JSON.stringify(s).indexOf('SECRET') === -1, 'credential must be masked');
  eq(i.remoteUrl, 'https://***@github.com/acme/site2', 'masked url');
  good(await git.setRemote({ cwd: d, url: 'https://gitlab.com/acme/site.git' }));
  eq(good(await git.info({ cwd: d })).github, null, 'not GitHub');
  const before = await raw(d, ['config', '--get', 'remote.origin.url']);
  for (const url of ['--upload-pack=calc.exe', '-oProxyCommand=calc', 'ext::sh -c calc', 'ext::calc', 'fd::17', 'a b', '', null, 42, 'not a url', 'https://github.com/a b', 'C:\\does\\not\\exist-' + Date.now()]) {
    bad(await git.setRemote({ cwd: d, url }), null, 'setRemote ' + String(url));
    bad(await git.clone({ url, dir: path.join(BASE, 'never-cloned') }), null, 'clone ' + String(url));
  }
  eq(await raw(d, ['config', '--get', 'remote.origin.url']), before, 'remote unchanged by bad input');
  ok(!fs.existsSync(path.join(BASE, 'never-cloned')), 'nothing cloned');
});

test('clone: local source, non-empty target refused, failed clone leaves nothing', async () => {
  const { origin, a } = await pair('clone');
  const target = path.join(BASE, 'clone-target-' + (++seq), 'nested', 'copy');
  const r = good(await git.clone({ url: origin, dir: target }));
  ok(samePath(r.dir, target), 'dir');
  eq(read(target, 'README.md'), '# test\n', 'files cloned');
  const i = good(await git.info({ cwd: target }));
  eq([i.branch, i.upstream, i.defaultBranch], ['main', 'origin/main', 'main'], 'clone info');
  bad(await git.clone({ url: origin, dir: a }), 'exists', 'non-empty target');
  eq(read(a, 'README.md'), '# test\n', 'existing folder untouched');
  const ghost = path.join(BASE, 'ghost-source-' + (++seq));
  fs.mkdirSync(ghost); // exists but is not a repository
  const failTarget = path.join(BASE, 'clone-fail-' + (++seq));
  bad(await git.clone({ url: ghost, dir: failTarget }), null, 'clone of a non-repository');
  ok(!fs.existsSync(failTarget), 'failed clone leaves no folder behind');
  const emptyTarget = dir('clone-empty-target');
  good(await git.clone({ url: origin, dir: emptyTarget }), 'clone into an existing empty folder');
});

// ============================================================ git: robustness

test('per-repo queue: 10 concurrent commits, repo not corrupted, no lock errors', async () => {
  const d = await mkRepo('queue');
  const jobs = [];
  for (let i = 0; i < 10; i++) {
    jobs.push((async () => {
      await sleep(i * 7);
      write(d, 'file' + i + '.txt', 'content ' + i + '\n');
      return git.commit({ cwd: d, message: 'commit ' + i });
    })());
  }
  // reads and other writes in between
  const side = [git.info({ cwd: d }), git.branches({ cwd: d }), git.log({ cwd: d }), git.diff({ cwd: d, path: 'README.md' }), git.info({ cwd: d })];
  const results = await Promise.all(jobs);
  const sideResults = await Promise.all(side);
  for (const r of results.concat(sideResults)) {
    ok(r && typeof r.ok === 'boolean', 'every call resolves to a result');
    ok(!r.locked, 'lock error: ' + JSON.stringify(r));
    ok(!/index\.lock|another git/i.test(JSON.stringify(r)), 'lock text: ' + JSON.stringify(r));
  }
  for (const r of results) ok(r.ok || r.nothingToCommit, 'commit must succeed or say nothing to commit: ' + JSON.stringify(r));
  ok(results.some((r) => r.ok), 'at least one commit succeeded');
  for (const r of sideResults) good(r, 'read during writes');
  // writes of different kinds fired together: each one resolves cleanly, none trips over another
  write(d, 'mixed.txt', 'mixed\n');
  const mixed = await Promise.all([git.stash({ cwd: d }), git.unstash({ cwd: d }), git.commit({ cwd: d, message: 'mixed' }), git.newBranch({ cwd: d, name: 'side' }), git.checkout({ cwd: d, name: 'main' }), git.discard({ cwd: d }), git.info({ cwd: d })]);
  for (const r of mixed) ok(r && typeof r.ok === 'boolean' && !r.locked && !/index\.lock|another git/i.test(JSON.stringify(r)), 'mixed write: ' + JSON.stringify(r));
  // writes run in the order they were asked for: stash, unstash, commit (on main), new branch, back to main, discard (nothing left)
  eq(mixed.slice(0, 6).map((r) => r.ok), [true, true, true, true, true, true], 'mixed writes ran in call order: ' + JSON.stringify(mixed.map((r) => r.error || r.message)));
  eq(mixed[5].discarded, 0, 'discard ran last and found nothing');
  let st = good(await git.info({ cwd: d }));
  eq([st.branch, st.stashCount], ['main', 0], 'state after the mixed writes');
  eq(read(d, 'mixed.txt'), 'mixed\n', 'no work was lost by the mixed writes');
  eq(await raw(d, ['log', '-1', '--format=%s', 'main']), 'mixed', 'the commit landed on main, before the branch was created');
  const rest = await git.commit({ cwd: d, message: 'rest' });
  ok(rest.ok || rest.nothingToCommit, 'final commit: ' + JSON.stringify(rest));
  await raw(d, ['fsck', '--strict', '--no-dangling']);
  ok(!exists(d, '.git/index.lock'), 'no index.lock left behind');
  const tree = (await raw(d, ['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n');
  for (let i = 0; i < 10; i++) ok(tree.includes('file' + i + '.txt'), 'file' + i + '.txt is committed');
  const fin = good(await git.info({ cwd: d }));
  eq([fin.files.length, fin.stashCount], [0, 0], 'clean at the end');
  // the queue itself: strictly one at a time per key, in order, and a crash does not block the next task
  let running = 0;
  let maxRunning = 0;
  const order = [];
  const task = (n, boom) => async () => {
    running++; maxRunning = Math.max(maxRunning, running);
    await sleep(5);
    order.push(n);
    running--;
    if (boom) throw new Error('boom');
    return n;
  };
  const key = path.join(BASE, 'Queue-Key');
  const qs = [G.enqueue(key, task(1)), G.enqueue(key.toUpperCase(), task(2, true)).catch(() => 'caught'), G.enqueue(key, task(3)), G.enqueue(key.toLowerCase(), task(4))];
  let otherRanMeanwhile = false;
  const other = G.enqueue(path.join(BASE, 'other-key'), async () => { otherRanMeanwhile = order.length < 4; return 'other'; });
  eq(await Promise.all(qs), [1, 'caught', 3, 4], 'queue results');
  eq(order, [1, 2, 3, 4], 'queue order');
  eq(maxRunning, 1, 'never two at once');
  eq(await other, 'other', 'other key');
  ok(otherRanMeanwhile, 'different repositories do not wait for each other');
});

test('a real index.lock gives a plain message and changes nothing', async () => {
  const d = await mkRepo('locked');
  write(d, 'a.txt', 'a\n');
  fs.writeFileSync(path.join(d, '.git', 'index.lock'), '');
  const r = bad(await git.commit({ cwd: d, message: 'blocked' }), 'locked', 'commit while locked');
  ok(/another git program is using this folder/i.test(r.error), r.error);
  ok(/index\.lock/.test(r.detail), 'raw text kept in detail');
  good(await git.info({ cwd: d }), 'reading still works while locked');
  bad(await git.stash({ cwd: d }), 'locked', 'stash while locked');
  eq(read(d, 'a.txt'), 'a\n', 'file intact');
  fs.rmSync(path.join(d, '.git', 'index.lock'));
  good(await git.commit({ cwd: d, message: 'now it works' }));
});

test('error messages: raw git text becomes plain English, secrets are masked', async () => {
  const cases = [
    ['fatal: not a git repository (or any of the parent directories): .git', 'notRepo', /not a git project/i],
    ["fatal: Unable to create 'C:/x/.git/index.lock': File exists.\n\nAnother git process seems to be running", 'locked', /another git program is using this folder/i],
    // two Studios commit at the same moment: the other one moved HEAD between our read and our write
    ["fatal: cannot lock ref 'HEAD': is at 63a19bd502ae7d3049207abd5c490da33b92ec03 but expected 9fb773f63d140810055ac9eb9334ae48b8a0d31b", 'indexLocked', /another git program is using this folder/i],
    ["remote: Invalid username or token.\nfatal: Authentication failed for 'https://github.com/a/b.git/'", 'auth', /sign in/i],
    ["fatal: could not read Username for 'https://github.com': terminal prompts disabled", 'auth', /sign in/i],
    ['git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.', 'auth', /sign in/i],
    ["fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com", 'network', /internet/i],
    ["fatal: unable to access 'https://github.com/a/b/': Failed to connect to github.com port 443 after 21050 ms: Timed out", 'network', /internet/i],
    ['remote: Repository not found.\nfatal: repository \'https://github.com/a/b.git/\' not found', 'notFound', /not found/i],
    [' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to \'x\'', 'needsPull', /pull first/i],
    [' ! [rejected]        main -> main (non-fast-forward)\nhint: Updates were rejected because the tip of your current branch is behind', 'needsPull', /pull first/i],
    ['remote: error: GH006: Protected branch update failed for refs/heads/main.', 'protectedBranch', /protected/i],
    ['fatal: Not possible to fast-forward, aborting.', 'diverged', /merge/i],
    ['fatal: refusing to merge unrelated histories', 'unrelated', /history/i],
    ['fatal: The current branch x has no upstream branch.', 'noUpstream', /push it first/i],
    ["fatal: a branch named 'x' already exists", 'exists', /already exists/i],
    ["error: The branch 'x' is not fully merged.", 'unmerged', /not merged/i],
    ['On branch main\nnothing to commit, working tree clean', 'nothingToCommit', /nothing to commit/i],
    ['Author identity unknown\n\n*** Please tell me who you are.', 'needsIdentity', /name and email/i],
    ["error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt\n\tdir/b c.txt\nPlease commit your changes or stash them before you switch branches.\nAborting", 'wouldOverwrite', /a\.txt, dir\/b c\.txt/],
    ["error: pathspec 'nope' did not match any file(s) known to git", 'notFound', /not found/i],
    ["fatal: detected dubious ownership in repository at 'C:/x'", null, /does not trust this folder/i],
    ['error: unable to write file x: No space left on device', null, /disk is full/i],
  ];
  for (const [stderr, flag, re] of cases) {
    const r = bad(await G.explain({ code: 128, stdout: '', stderr }, null), flag, stderr.slice(0, 40));
    ok(re.test(r.error), 'message for [' + stderr.slice(0, 40) + ']: ' + r.error);
    ok(typeof r.detail === 'string' && r.detail.length > 0, 'detail present');
  }
  const t = bad(await G.explain({ code: -1, stdout: '', stderr: '', timedOut: true }, null), 'timedOut');
  ok(/too long/i.test(t.error), t.error);
  // a local command (commit, add, status) that runs out of time has nothing to do with the internet
  ok(!/internet/i.test(t.error), 'local timeout without internet hint: ' + t.error);
  const tn = bad(await G.explain({ code: -1, stdout: '', stderr: '', timedOut: true, net: true }, null), 'timedOut');
  ok(/internet/i.test(tn.error), 'fetch/pull/push timeout keeps the internet hint: ' + tn.error);
  eq(bad(await G.explain({ code: -1, stdout: '', stderr: '', spawnError: 'ENOENT' }, null), 'missing').missing, 'git', 'missing git');
  const unknown = bad(await G.explain({ code: 1, stdout: '', stderr: 'hint: something\nfatal: weird thing happened with token=abcdef123456' }, null));
  ok(/weird thing happened/.test(unknown.error) && unknown.error.indexOf('abcdef123456') === -1, 'fallback: ' + unknown.error);
  // masking
  const long = 'x'.repeat(5000);
  eq(bad(await G.explain({ code: 1, stdout: '', stderr: 'fatal: ' + long }, null)).detail.length, 2000, 'detail capped at 2000');
  const secrets = ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'gho_abcdefghijklmnopqrstuvwxyz0123456789', 'github_pat_11ABCDEFG0abcdefghij_klmnopqrstuvwxyz', 'glpat-abcdefghij1234567890', 'sk-abcdefghijklmnopqrstuvwxyz123456'];
  for (const s of secrets) ok(git.mask('remote said ' + s + ' is bad').indexOf(s) === -1, 'masked ' + s.slice(0, 8));
  eq(git.mask("fatal: unable to access 'https://bob:hunter2pass@github.com/a/b.git/'"), "fatal: unable to access 'https://***@github.com/a/b.git/'", 'url credentials');
  const bearer = git.mask('Authorization: Bearer abcdefghijklmnop.qrstuv');
  ok(bearer.indexOf('abcdefgh') === -1 && bearer.indexOf('qrstuv') === -1 && bearer.indexOf('***') !== -1, 'bearer: ' + bearer);
  eq(git.mask('plain text with user@example.com and https://github.com/a/b'), 'plain text with user@example.com and https://github.com/a/b', 'harmless text untouched');
  const d = bad(await G.explain({ code: 128, stdout: '', stderr: "fatal: Authentication failed for 'https://x:ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/a/b.git/'" }, null), 'auth');
  ok(d.detail.indexOf('ghp_') === -1, 'token masked in detail: ' + d.detail);
});

test('parseDiff: hunks, no-newline marker, binary, cap', async () => {
  const text = ['diff --git a/x b/x', 'index 1..2 100644', '--- a/x', '+++ b/x', '@@ -1,3 +1,4 @@ function a()', ' one', '-two', '+TWO', '+2.5', ' three', '\\ No newline at end of file', '@@ -10 +11 @@', '---dashes', '+++pluses', ''].join('\n');
  const p = git.parseDiff(text);
  eq(p.rows, [
    { t: 'h', l: '@@ -1,3 +1,4 @@ function a()' }, { t: ' ', a: 1, b: 1, l: 'one' }, { t: '-', a: 2, l: 'two' }, { t: '+', b: 2, l: 'TWO' }, { t: '+', b: 3, l: '2.5' }, { t: ' ', a: 3, b: 4, l: 'three' },
    { t: 'h', l: '@@ -10 +11 @@' }, { t: '-', a: 10, l: '--dashes' }, { t: '+', b: 11, l: '++pluses' },
  ], 'rows');
  eq(git.parseDiff('diff --git a/i.png b/i.png\nindex 1..2 100644\nBinary files a/i.png and b/i.png differ\n'), { rows: [], binary: true, truncated: false }, 'binary');
  eq(git.parseDiff(''), { rows: [], binary: false, truncated: false }, 'empty');
  eq(git.parseDiff(null), { rows: [], binary: false, truncated: false }, 'null');
  const capped = git.parseDiff('@@ -1,5 +1,5 @@\n' + ' x\n'.repeat(10), 4);
  eq([capped.rows.length, capped.truncated], [4, true], 'cap');
  eq(git.parseDiff('@@ -0,0 +1,2 @@\r\n+a\r\n+b\r\n').rows.map((r) => r.l), ['@@ -0,0 +1,2 @@', 'a', 'b'], 'CRLF output');
});

test('git not installed: every call says so', async () => {
  G.exeOverride.git = false;
  G.exeOverride.gh = false;
  try {
    const d = dir('nogit');
    for (const op of ['info', 'diff', 'branches', 'log', 'init', 'fetch', 'pull', 'push', 'sync', 'stash', 'unstash', 'undoCommit', 'commit', 'discard', 'newBranch', 'checkout', 'deleteBranch', 'setRemote']) {
      const r = bad(await git[op]({ cwd: d, message: 'm', name: 'n', path: 'p', url: 'https://github.com/a/b' }), 'missing', op);
      eq(r.missing, 'git', op + ' missing');
      ok(/git is not installed/i.test(r.error), op + ': ' + r.error);
    }
    eq(bad(await git.clone({ url: 'https://github.com/a/b', dir: path.join(BASE, 'x-clone') }), 'missing').missing, 'git', 'clone');
    const s = good(await gh.status({ fresh: true }));
    eq([s.installed, s.loggedIn, s.user, s.missing], [false, false, null, 'gh'], 'gh status without gh');
    eq(bad(await gh.repos({}), 'missing').missing, 'gh', 'gh repos');
    eq(bad(await gh.login({}, { testing: true }), 'missing').missing, 'gh', 'gh login');
    eq(bad(await gh.createRepo({ cwd: d, name: 'x' }), 'missing').missing, 'git', 'createRepo without git');
    eq(bad(await gh.connectRepo({ cwd: d, nameWithOwner: 'a/b' }), 'missing').missing, 'git', 'connectRepo without git');
    eq(bad(await gh.prs({ cwd: d }), 'missing').missing, 'git', 'prs without git');
  } finally {
    delete G.exeOverride.git;
    delete G.exeOverride.gh;
    gh._internal.clearCache();
  }
  ok(G.exe('git') && fs.existsSync(G.exe('git')), 'git is found again');
}, { serial: true });

test('info with 300 changed files returns in under 3 seconds', async () => {
  const d = await mkRepo('many', { commit: false });
  for (let i = 0; i < 150; i++) write(d, 'src/tracked' + i + '.txt', lines(20));
  await rawCommit(d, 'base');
  for (let i = 0; i < 150; i++) write(d, 'src/tracked' + i + '.txt', lines(20) + 'extra\n');
  for (let i = 0; i < 150; i++) write(d, 'new/untracked ' + i + '.txt', lines(5));
  await git.info({ cwd: d }); // warm the file cache once, like a second click would
  const t0 = Date.now();
  const i = good(await git.info({ cwd: d }));
  const ms = Date.now() - t0;
  eq(i.files.length, 300, 'file count');
  ok(i.files.filter((f) => f.status === 'M').every((f) => f.add === 1 && f.del === 0), 'tracked counts');
  ok(i.files.filter((f) => f.status === '?').every((f) => f.add === 5), 'untracked counts');
  ok(ms < 3000, 'info took ' + ms + ' ms');
  return ms + ' ms';
}, { serial: true });

test('info caps: 5000 files with filesTruncated, 400 counted untracked files, 1 MB limit', async () => {
  const d = await mkRepo('cap');
  fs.mkdirSync(path.join(d, 'bulk'));
  for (let i = 0; i < 5050; i++) fs.writeFileSync(path.join(d, 'bulk', 'f' + String(i).padStart(4, '0') + '.txt', ), 'x\n');
  const t0 = Date.now();
  const i = good(await git.info({ cwd: d }));
  const ms = Date.now() - t0;
  eq([i.files.length, i.filesTruncated, i.filesTotal], [5000, true, 5050], 'capped');
  eq(i.files.filter((f) => f.add === 1).length, 400, 'only the first 400 untracked files are counted');
  ok(ms < 15000, 'capped info took ' + ms + ' ms');
  const e = await mkRepo('cap-size');
  write(e, 'huge.txt', 'line\n'.repeat(250000)); // 1.25 MB
  write(e, 'small.txt', 'line\n'.repeat(10));
  const j = good(await git.info({ cwd: e }));
  eq([fileOf(j, 'huge.txt').add, fileOf(j, 'small.txt').add], [0, 10], 'files over 1 MB are not counted');
  ok(!j.filesTruncated, 'no truncated flag when not capped');
  return ms + ' ms';
}, { serial: true });

// ============================================================ register wiring

function fakeHost(ctx) {
  const handlers = new Map();
  const handle = (channel, fn) => { ok(!handlers.has(channel), 'channel registered twice: ' + channel); handlers.set(channel, fn); };
  return { handlers, handle, ctx, call: (ch, p) => handlers.get(ch)(p) };
}

test('git register: all channels, git:changed events, audit entries, works without ctx', async () => {
  const events = [];
  const audits = [];
  const host = fakeHost({ emit: (ch, p) => events.push([ch, p.cwd]), audit: (a, d) => audits.push([a, d]) });
  git.register(host.handle, host.ctx);
  const want = ['info', 'diff', 'branches', 'log', 'init', 'fetch', 'pull', 'push', 'sync', 'stash', 'unstash', 'undoCommit', 'commit', 'discard', 'newBranch', 'checkout', 'deleteBranch', 'setRemote', 'clone', 'abortMerge', 'remoteCheck'].map((n) => 'git:' + n);
  eq([...host.handlers.keys()].sort(), want.slice().sort(), 'channels');
  const origin = await mkBare('reg-origin');
  const d = await mkRepo('register');
  good(await host.call('git:info', { cwd: d }));
  good(await host.call('git:branches', { cwd: d }));
  eq(events, [], 'reads emit nothing');
  good(await host.call('git:setRemote', { cwd: d, url: origin }));
  eq(events, [['git:changed', d]], 'mutation emits git:changed');
  eq(audits, [], 'setRemote is not audited');
  good(await host.call('git:push', { cwd: d }));
  write(d, 'a.txt', 'a\n');
  good(await host.call('git:commit', { cwd: d, message: 'a' }));
  eq(audits.length, 1, 'plain commit is not audited');
  write(d, 'b.txt', 'b\n');
  good(await host.call('git:commit', { cwd: d, message: 'b', push: true }));
  write(d, 'c.txt', 'c\n');
  good(await host.call('git:commit', { cwd: d, message: 'c' }));
  good(await host.call('git:undoCommit', { cwd: d }));
  good(await host.call('git:discard', { cwd: d }));
  good(await host.call('git:newBranch', { cwd: d, name: 'temp' }));
  good(await host.call('git:checkout', { cwd: d, name: 'main' }));
  good(await host.call('git:deleteBranch', { cwd: d, name: 'temp' }));
  bad(await host.call('git:deleteBranch', { cwd: d, name: '--force' }), 'invalidName');
  eq(audits.map((a) => a[0]), ['git:push', 'git:push', 'git:undoCommit', 'git:discard', 'git:deleteBranch', 'git:deleteBranch'], 'audit actions');
  eq(audits.map((a) => a[1].ok), [true, true, true, true, true, false], 'audit outcomes');
  ok(audits[3][1].backup.startsWith('studio-backup '), 'discard audit names the backup');
  eq(audits[4][1].name, 'temp', 'deleteBranch audit names the branch');
  ok(events.length >= 11 && events.every((e) => e[0] === 'git:changed' && e[1] === d), 'one git:changed per mutation');
  // payload garbage never throws
  for (const ch of want) for (const p of [undefined, null, 'text', 7, []]) bad(await host.call(ch, p), null, ch + ' with ' + JSON.stringify(p));
  // ctx missing or half empty
  for (const ctx of [undefined, null, {}, { emit: 'nope', audit: 5 }, { emit() { throw new Error('emit broke'); }, audit() { throw new Error('audit broke'); } }]) {
    const h = fakeHost(ctx);
    git.register(h.handle, ctx);
    write(d, 'ctx.txt', String(Math.random()));
    good(await h.call('git:commit', { cwd: d, message: 'ctx' }), 'commit with ctx ' + JSON.stringify(ctx));
    good(await h.call('git:push', { cwd: d }), 'push with odd ctx');
    write(d, 'ctx2.txt', 'x');
    good(await h.call('git:discard', { cwd: d }), 'discard with odd ctx');
  }
});

test('github register: channels, audit, testing mode, input checks happen before any network call', async () => {
  const events = [];
  const audits = [];
  const host = fakeHost({ testing: true, emit: (ch, p) => events.push([ch, p.cwd]), audit: (a, d) => audits.push([a, d]) });
  gh.register(host.handle, host.ctx);
  eq([...host.handlers.keys()].sort(), ['gh:connectRepo', 'gh:createPr', 'gh:createRepo', 'gh:login', 'gh:mergePr', 'gh:prs', 'gh:repos', 'gh:status'], 'channels');
  const lg = good(await host.call('gh:login', {}));
  eq(lg.skipped, true, 'login is a no-op in testing mode');
  eq(good(await gh.login({})).skipped, true, 'login without ctx is a no-op too');
  const origin = await mkBare('ghreg-origin');
  const d = await mkRepo('ghreg');
  const plain = dir('ghreg-plain');
  // no GitHub remote: nothing to ask GitHub
  eq(await host.call('gh:prs', { cwd: d }), { ok: true, prs: [], noRemote: true }, 'prs without remote');
  eq(await host.call('gh:prs', { cwd: plain }), { ok: true, prs: [], noRemote: true }, 'prs in a plain folder');
  bad(await host.call('gh:prs', { cwd: path.join(BASE, 'nope') }), null, 'prs missing folder');
  bad(await host.call('gh:prs', undefined), null, 'prs no payload');
  bad(await host.call('gh:createPr', { cwd: d, title: 'x' }), 'noRemote', 'createPr without remote');
  bad(await host.call('gh:createPr', { cwd: d, title: '  ' }), null, 'createPr without title');
  bad(await host.call('gh:createPr', { cwd: plain, title: 'x' }), 'notRepo', 'createPr in a plain folder');
  bad(await host.call('gh:mergePr', { cwd: d, number: 3 }), 'noRemote', 'mergePr without remote');
  for (const number of [0, -1, 1.5, '1; rm', '--admin', null, undefined, NaN, 1e12]) bad(await host.call('gh:mergePr', { cwd: d, number }), null, 'mergePr number ' + String(number));
  // names
  for (const name of ['', 'a b', '--public', '-x', 'a/b', '..', '.', 'x'.repeat(101), 'n\u00e4me', 'a;b', 'a"b', null, 5]) {
    bad(await host.call('gh:createRepo', { cwd: d, name }), 'invalidName', 'createRepo name ' + String(name));
    bad(await host.call('gh:createRepo', { cwd: plain, name }), 'invalidName', 'createRepo in plain folder, name ' + String(name));
  }
  ok(!exists(plain, '.git'), 'a refused createRepo does not init the folder');
  for (const nwo of ['', 'justname', 'a/b/c', '/b', 'a/', '-a/b', 'a/--b', 'a b/c', 'a/b c', '../x', 'a/..', 'https://github.com/a/b', null, 9]) {
    bad(await host.call('gh:connectRepo', { cwd: d, nameWithOwner: nwo }), 'invalidName', 'connectRepo ' + String(nwo));
  }
  bad(await host.call('gh:connectRepo', { cwd: plain, nameWithOwner: 'a/b' }), 'notRepo', 'connectRepo in a plain folder');
  bad(await host.call('gh:createRepo', { cwd: d, name: 'ok-name', owner: 'bad owner' }), 'invalidName', 'createRepo owner');
  ok(!(await rawOk(d, ['config', '--get', 'remote.origin.url'])), 'no remote was added by refused calls');
  // an existing origin is never replaced silently
  good(await git.setRemote({ cwd: d, url: origin }));
  const cr = bad(await host.call('gh:createRepo', { cwd: d, name: 'ok-name', private: true }), 'hasOrigin', 'createRepo with origin');
  ok(/already connected/i.test(cr.error), cr.error);
  const cn = bad(await host.call('gh:connectRepo', { cwd: d, nameWithOwner: 'acme/site' }), 'hasOrigin', 'connectRepo with origin');
  ok(/replace/i.test(cn.error), cn.error);
  eq(await raw(d, ['config', '--get', 'remote.origin.url']), origin, 'origin unchanged');
  ok(audits.filter((a) => a[0] === 'gh:mergePr').length === 10 && audits.some((a) => a[0] === 'gh:createRepo') && audits.some((a) => a[0] === 'gh:connectRepo'), 'sensitive calls are audited');
  ok(audits.every((a) => a[1].ok === false), 'all of them were refused');
  ok(!audits.some((a) => a[0] === 'gh:login'), 'skipped login is not audited');
  ok(events.every((e) => e[0] === 'git:changed'), 'events');
  // ctx missing
  for (const ctx of [undefined, {}, { audit() { throw new Error('x'); }, emit() { throw new Error('y'); } }]) {
    const h = fakeHost(ctx);
    gh.register(h.handle, ctx);
    bad(await h.call('gh:mergePr', { cwd: d, number: 0 }), null, 'mergePr with odd ctx');
    bad(await h.call('gh:connectRepo', { cwd: d, nameWithOwner: 'x' }), null, 'connectRepo with odd ctx');
    eq(good(await h.call('gh:login', {}), 'login with odd ctx').skipped, true, 'an incomplete ctx never opens a sign-in window');
  }
});

test('connect logic (local bare repo as the remote): fetch only, reports remote commits and unrelated history', async () => {
  const C = gh._internal.connectUrl;
  const { origin, a } = await pair('connect');
  const originHead = await raw(origin, ['rev-parse', 'refs/heads/main']);
  // unrelated local history
  const u = await mkRepo('connect-unrelated', { commit: false });
  write(u, 'mine.txt', 'mine\n');
  await rawCommit(u, 'my own start');
  const head = await raw(u, ['rev-parse', 'HEAD']);
  const r = good(await C(u, origin, false));
  eq([r.remoteHasCommits, r.localHasCommits, r.unrelated, r.replaced], [true, true, true, false], 'unrelated');
  ok(/different histories/i.test(r.message), r.message);
  eq(await raw(u, ['rev-parse', 'HEAD']), head, 'local commit untouched');
  eq(await raw(origin, ['rev-parse', 'refs/heads/main']), originHead, 'nothing was pushed');
  eq((await raw(origin, ['for-each-ref', '--format=%(refname)'])), 'refs/heads/main', 'no new refs on the remote');
  eq(read(u, 'mine.txt'), 'mine\n', 'files untouched');
  // same history
  const same = good(await C(a, origin, false));
  eq([same.remoteHasCommits, same.unrelated, same.replaced], [true, false, false], 'same url is fine and related');
  // no local commits yet
  const e = await mkRepo('connect-empty-local', { commit: false });
  const re = good(await C(e, origin, false));
  eq([re.remoteHasCommits, re.localHasCommits, re.unrelated], [true, false, false], 'empty local');
  // empty remote
  const emptyOrigin = await mkBare('connect-empty-origin');
  const l = await mkRepo('connect-empty-remote');
  const rl = good(await C(l, emptyOrigin, false));
  eq([rl.remoteHasCommits, rl.unrelated], [false, false], 'empty remote');
  eq(await raw(emptyOrigin, ['for-each-ref']), '', 'empty remote stays empty: no push');
  // replace rules
  const refuse = bad(await C(l, origin, false), 'hasOrigin', 'replace not confirmed');
  ok(refuse.currentUrl, 'tells the current url');
  eq(await raw(l, ['config', '--get', 'remote.origin.url']), emptyOrigin, 'origin unchanged');
  const rep = good(await C(l, origin, true));
  eq([rep.replaced, rep.unrelated], [true, true], 'replaced');
  eq(await raw(l, ['config', '--get', 'remote.origin.url']), origin, 'origin replaced');
  // a remote that cannot be fetched is rolled back
  const notRepo = dir('connect-not-a-repo');
  const f = await mkRepo('connect-rollback');
  bad(await C(f, notRepo, false), null, 'unreachable remote');
  ok(!(await rawOk(f, ['config', '--get', 'remote.origin.url'])), 'origin removed again after a failed fetch');
  bad(await C(l, notRepo, true), null, 'unreachable replacement');
  eq(await raw(l, ['config', '--get', 'remote.origin.url']), origin, 'old origin restored after a failed fetch');
  bad(await C(f, '--upload-pack=calc', false), null, 'option-like url');
});

// ============================================================ github: pure parts + live status

test('github: repository name and owner/name validation', async () => {
  for (const n of ['a', 'my-repo', 'My_Repo.2', 'x'.repeat(100), '.github', '123']) ok(gh.isValidRepoName(n), 'valid ' + n);
  for (const n of ['', 'a b', 'a/b', 'x'.repeat(101), '-lead', '--private', '.', '..', 'n\u00e4me', 'a\nb', 'a\u0000', 'a;b', 'a&b', 'a|b', 'a"b', "a'b", 'a%b', 'a$b', null, undefined, 5, {}, ['a']]) {
    ok(!gh.isValidRepoName(n), 'invalid ' + JSON.stringify(n));
    ok(typeof gh.repoNameError(n) === 'string', 'message for ' + JSON.stringify(n));
  }
  eq(gh.parseNameWithOwner('acme/site.js'), { owner: 'acme', name: 'site.js' }, 'parse');
  for (const n of ['a/b', 'My-Org/My_Repo.2', 'a1/' + 'x'.repeat(100)]) ok(gh.isValidNameWithOwner(n), 'valid ' + n);
  for (const n of ['', 'a', 'a/', '/b', 'a/b/c', 'a//b', '-a/b', 'a/-b', 'a_b/c', 'a.b/c', 'a b/c', 'a/b c', 'a/..', '../b', 'x'.repeat(40) + '/b', 'a/' + 'x'.repeat(101), 'https://github.com/a/b', 'a/b\n', null, 3]) {
    ok(!gh.isValidNameWithOwner(n), 'invalid ' + JSON.stringify(n));
  }
});

test('github: PR mapping from sample JSON', async () => {
  const run = (status, conclusion) => ({ __typename: 'CheckRun', name: 'build', status, conclusion });
  const ctxState = (state) => ({ __typename: 'StatusContext', context: 'ci/x', state });
  const M = gh.mapChecks;
  eq(M([]), 'none', 'empty');
  eq(M(null), 'none', 'null');
  eq(M(undefined), 'none', 'undefined');
  eq(M('x'), 'none', 'garbage');
  eq(M([null, 5]), 'none', 'garbage entries');
  eq(M([run('COMPLETED', 'SUCCESS')]), 'passing', 'success');
  eq(M([run('COMPLETED', 'SUCCESS'), run('COMPLETED', 'SKIPPED'), run('COMPLETED', 'NEUTRAL')]), 'passing', 'skipped and neutral pass');
  eq(M([run('COMPLETED', 'SUCCESS'), run('IN_PROGRESS', '')]), 'pending', 'in progress');
  eq(M([run('QUEUED', null)]), 'pending', 'queued');
  eq(M([run('COMPLETED', '')]), 'pending', 'completed without a conclusion');
  for (const c of ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']) eq(M([run('COMPLETED', 'SUCCESS'), run('COMPLETED', c)]), 'failing', c);
  eq(M([run('IN_PROGRESS', ''), run('COMPLETED', 'FAILURE')]), 'failing', 'failing wins over pending');
  eq(M([run('completed', 'success')]), 'passing', 'lower case');
  eq(M([ctxState('SUCCESS')]), 'passing', 'status context success');
  eq(M([ctxState('PENDING')]), 'pending', 'status context pending');
  eq(M([ctxState('EXPECTED')]), 'pending', 'status context expected');
  eq(M([ctxState('FAILURE')]), 'failing', 'status context failure');
  eq(M([ctxState('ERROR'), run('COMPLETED', 'SUCCESS')]), 'failing', 'status context error');
  eq(M([ctxState('SUCCESS'), run('COMPLETED', 'SUCCESS')]), 'passing', 'mixed kinds');
  eq([gh.mapReview('APPROVED'), gh.mapReview('CHANGES_REQUESTED'), gh.mapReview('REVIEW_REQUIRED'), gh.mapReview(''), gh.mapReview(null)], ['approved', 'changes_requested', 'review_required', 'none', 'none'], 'review');
  const sample = JSON.parse(JSON.stringify([
    { number: 12, title: 'Add login', headRefName: 'feature/login', isDraft: false, url: 'https://github.com/acme/site/pull/12', author: { login: 'Octo-Cat', is_bot: false }, reviewDecision: 'APPROVED', statusCheckRollup: [run('COMPLETED', 'SUCCESS')] },
    { number: 13, title: 'WIP: billing', headRefName: 'billing', isDraft: true, url: 'https://github.com/acme/site/pull/13', author: { login: 'someone-else' }, reviewDecision: '', statusCheckRollup: [run('COMPLETED', 'FAILURE'), run('IN_PROGRESS', '')] },
    { number: 14, title: 'Bump deps', headRefName: 'dependabot/npm/x', isDraft: false, url: 'https://github.com/acme/site/pull/14', author: { login: 'app/dependabot', is_bot: true }, reviewDecision: 'REVIEW_REQUIRED', statusCheckRollup: [] },
    { number: 15, title: 'Ghost', headRefName: 'ghost', isDraft: false, url: 'https://github.com/acme/site/pull/15', author: null, reviewDecision: null, statusCheckRollup: null },
    null,
  ]));
  eq(gh.mapPrs(sample, 'octo-cat'), [
    { number: 12, title: 'Add login', branch: 'feature/login', draft: false, checks: 'passing', review: 'approved', url: 'https://github.com/acme/site/pull/12', mine: true, author: 'Octo-Cat' },
    { number: 13, title: 'WIP: billing', branch: 'billing', draft: true, checks: 'failing', review: 'none', url: 'https://github.com/acme/site/pull/13', mine: false, author: 'someone-else' },
    { number: 14, title: 'Bump deps', branch: 'dependabot/npm/x', draft: false, checks: 'none', review: 'review_required', url: 'https://github.com/acme/site/pull/14', mine: false, author: 'app/dependabot' },
    { number: 15, title: 'Ghost', branch: 'ghost', draft: false, checks: 'none', review: 'none', url: 'https://github.com/acme/site/pull/15', mine: false, author: '' },
  ], 'mapPrs');
  ok(gh.mapPrs(sample, null).every((p) => !p.mine) && gh.mapPrs(sample, '').every((p) => !p.mine), 'nobody is "mine" when signed out');
  eq(gh.mapPrs(null, 'x'), [], 'null list');
  eq(gh.mapPrs({}, 'x'), [], 'object instead of list');
});

test('github: repo list merging, sorting, filtering; auth status parsing; error messages', async () => {
  const mine = [
    { nameWithOwner: 'me/old', isPrivate: false, description: null, updatedAt: '2024-01-01T00:00:00Z', url: 'https://github.com/me/old' },
    { nameWithOwner: 'me/New-Site', isPrivate: true, description: 'Marketing WEBSITE', updatedAt: '2025-06-01T00:00:00Z', url: 'https://github.com/me/New-Site' },
  ];
  const org = [
    { nameWithOwner: 'acme/api', isPrivate: true, description: 'backend', updatedAt: '2025-01-01T00:00:00Z', url: 'https://github.com/acme/api' },
    { nameWithOwner: 'ME/OLD', isPrivate: false, description: 'duplicate', updatedAt: '2026-01-01T00:00:00Z', url: 'x' },
    { bogus: true }, null,
  ];
  const all = gh.mapRepos([mine, org, null, 'junk'], '');
  eq(all.map((r) => r.nameWithOwner), ['me/New-Site', 'acme/api', 'me/old'], 'merged, de-duplicated, newest first');
  eq(all[0], { nameWithOwner: 'me/New-Site', private: true, description: 'Marketing WEBSITE', updatedAt: '2025-06-01T00:00:00Z', url: 'https://github.com/me/New-Site' }, 'shape');
  eq(all[2].description, '', 'null description becomes empty text');
  eq(gh.mapRepos([mine, org], 'ACME').map((r) => r.nameWithOwner), ['acme/api'], 'filter by owner, any case');
  eq(gh.mapRepos([mine, org], ' new-site ').map((r) => r.nameWithOwner), ['me/New-Site'], 'filter by name');
  eq(gh.mapRepos([mine, org], 'website').map((r) => r.nameWithOwner), ['me/New-Site'], 'filter by description');
  eq(gh.mapRepos([mine, org], 'zzz'), [], 'no match');
  eq(gh.mapRepos([], 'x'), [], 'empty');
  // gh auth status text, new and old formats
  const A = gh.parseAuthStatus;
  eq(A('github.com\n  \u2713 Logged in to github.com account octo-cat (keyring)\n  - Active account: true\n  - Git operations protocol: https\n  - Token: gho_************************************\n'), 'octo-cat', 'gh 2.40+');
  eq(A('github.com\n  \u2713 Logged in to github.com as old-user (oauth_token)\n  \u2713 Git operations for github.com configured to use https protocol.\n'), 'old-user', 'older gh');
  eq(A('github.com\n  \u2713 Logged in to github.com account second (keyring)\n  - Active account: false\n  \u2713 Logged in to github.com account first (keyring)\n  - Active account: true\n'), 'first', 'active account wins');
  eq(A('You are not logged into any GitHub hosts. To log in, run: gh auth login'), null, 'signed out');
  eq(A(''), null, 'empty');
  eq(A(null), null, 'null');
  // gh errors
  const E = gh._internal.explainGh;
  const cases = [
    ['To get started with GitHub CLI, please run:  gh auth login', 'loggedOut', /sign in/i],
    ['HTTP 401: Bad credentials (https://api.github.com/graphql)', 'loggedOut', /sign in/i],
    ['GraphQL: Name already exists on this account (createRepository)', 'exists', /another name/i],
    ['a pull request for branch "x" into branch "main" already exists:\nhttps://github.com/a/b/pull/7', 'exists', /already a pull request/i],
    ['GraphQL: Could not resolve to a Repository with the name \'a/b\'. (repository)', 'notFound', /not found/i],
    ['GraphQL: Pull Request is not mergeable (mergePullRequest)', 'conflict', /conflicts/i],
    ['X Pull request #3 is not mergeable: the base branch policy prohibits the merge.', 'conflict', /conflict/i],
    ['GraphQL: At least 1 approving review is required by reviewers with write access. (mergePullRequest)', 'blocked', /approval/i],
    ['error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com', 'network', /internet/i],
    ['HTTP 403: Resource not accessible by integration', 'forbidden', /not allowed/i],
    ['API rate limit exceeded for user ID 1.', 'rateLimited', /wait/i],
  ];
  for (const [stderr, flag, re] of cases) {
    const r = bad(E({ code: 1, stdout: '', stderr }), flag, stderr.slice(0, 30));
    ok(re.test(r.error), '[' + stderr.slice(0, 30) + '] -> ' + r.error);
  }
  eq(E({ code: 1, stdout: '', stderr: cases[3][0] }).number, 7, 'existing PR number');
  eq(bad(E({ code: -1, stdout: '', stderr: '', spawnError: 'ENOENT' }), 'missing').missing, 'gh', 'gh missing');
  bad(E({ code: -1, stdout: '', stderr: '', timedOut: true }), 'timedOut');
  ok(E({ code: 1, stdout: '', stderr: 'weird: token gho_abcdefghijklmnopqrstuvwxyz0123456789 leaked' }).detail.indexOf('gho_') === -1, 'token masked');
  // the 30 s cache: one load for many callers, failures are not kept
  let loads = 0;
  const cached = gh._internal.cached;
  const a = await Promise.all([1, 2, 3].map(() => cached('t:ok', async () => { loads++; await sleep(5); return { ok: true, n: loads }; }, (v) => v.ok)));
  eq([loads, a.map((x) => x.n)], [1, [1, 1, 1]], 'one load shared');
  eq((await cached('t:ok', async () => { loads++; return { ok: true, n: loads }; }, (v) => v.ok)).n, 1, 'served from cache');
  let failLoads = 0;
  await cached('t:bad', async () => { failLoads++; return { ok: false }; }, (v) => v.ok);
  await cached('t:bad', async () => { failLoads++; return { ok: false }; }, (v) => v.ok);
  eq(failLoads, 2, 'failures are not cached');
  gh._internal.clearCache();
});

test('gh:status live (read-only)', async () => {
  gh._internal.clearCache();
  const s = good(await gh.status({}));
  eq(Object.keys(s).filter((k) => ['ok', 'installed', 'loggedIn', 'user'].includes(k)).sort(), ['installed', 'loggedIn', 'ok', 'user'], 'shape');
  ok(typeof s.installed === 'boolean' && typeof s.loggedIn === 'boolean', 'booleans');
  ok(!/gh[opsu]_[A-Za-z0-9]{8,}/.test(JSON.stringify(s)), 'no token in the result');
  if (!s.installed) return 'gh not installed on this machine';
  if (!s.loggedIn) { eq(s.user, null, 'user is null when signed out'); return 'gh installed, signed out (or offline)'; }
  ok(typeof s.user === 'string' && /^[A-Za-z0-9-]+$/.test(s.user), 'user name: ' + s.user);
  const t0 = Date.now();
  const again = good(await gh.status({}));
  const ms = Date.now() - t0;
  eq(again, s, 'cached answer is identical');
  ok(ms < 100, 'second call is served from the cache (' + ms + ' ms)');
  return 'signed in, cached call ' + ms + ' ms';
}, { serial: true });

// ============================================================ runner

async function runOne(t) {
  let timer;
  const started = Date.now();
  try {
    const note = await Promise.race([
      t.fn(),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Failure('timed out after 50 s')), 50000); }),
    ]);
    console.log('PASS ' + t.name + (typeof note === 'string' ? ' (' + note + ')' : ''));
    return true;
  } catch (e) {
    const detail = e instanceof Failure ? e.message : String((e && e.stack) || e);
    console.log('FAIL ' + t.name + ' [' + detail.replace(/\s*\n\s*/g, ' | ').slice(0, 1500) + '] after ' + (Date.now() - started) + ' ms');
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const chosen = tests.filter((t) => !ONLY || t.name.toLowerCase().includes(ONLY.toLowerCase()));
  let passed = 0;
  const parallel = chosen.filter((t) => !t.serial);
  const serial = chosen.filter((t) => t.serial);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(JOBS, parallel.length) }, async () => {
    while (next < parallel.length) { const t = parallel[next++]; if (await runOne(t)) passed++; }
  }));
  for (const t of serial) if (await runOne(t)) passed++;
  let total = chosen.length;
  total++;
  if (cleanup()) { passed++; console.log('PASS temp folders deleted'); } else console.log('FAIL temp folders deleted [' + BASE + ' still exists]');
  console.log('SUMMARY ' + passed + '/' + total + ' passed');
  process.exitCode = passed === total ? 0 : 1;
}

process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception [' + String((e && e.stack) || e).replace(/\s*\n\s*/g, ' | ') + ']'); cleanup(); console.log('SUMMARY 0/' + tests.length + ' passed'); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection [' + String((e && e.stack) || e).replace(/\s*\n\s*/g, ' | ') + ']'); cleanup(); console.log('SUMMARY 0/' + tests.length + ' passed'); process.exit(1); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => { cleanup(); process.exit(1); });

main();
