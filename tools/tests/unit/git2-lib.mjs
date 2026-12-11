// Shared harness for git2.test.mjs (the b2 Git/GitHub QA suite). Plain node, no Electron, no window, no network.
// Everything lives in throwaway folders under %TEMP%\zot-studio-test\b2-unit-<random>.
import { createRequire } from 'node:module';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const here = path.dirname(fileURLToPath(import.meta.url));
const svcDir = path.resolve(here, '..', '..', '..', 'electron', 'services');

export const ROOT = path.join(fs.realpathSync.native(os.tmpdir()), 'zot-studio-test');
export const BASE = path.join(ROOT, 'b2-unit-' + Math.random().toString(36).slice(2, 10));
fs.mkdirSync(BASE, { recursive: true });
const GLOBAL_CFG = path.join(BASE, 'global.gitconfig');
fs.writeFileSync(GLOBAL_CFG, '');
// The machine's own git settings must not change results, and nothing here may read the person's .gitconfig.
process.env.GIT_CONFIG_GLOBAL = GLOBAL_CFG;
process.env.GIT_CONFIG_NOSYSTEM = '1';
// Seat belt: should anything ever try to reach a real server, it is sent to a closed port on this computer.
for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) process.env[k] = 'http://127.0.0.1:9';
process.env.NO_PROXY = '';
process.env.GIT_SSH_COMMAND = 'zs-no-ssh-in-tests';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL', 'GIT_DIR', 'GIT_WORK_TREE', 'GH_TOKEN', 'GITHUB_TOKEN']) delete process.env[k];

// No relative folder name may ever resolve into the zot-studio repository this suite is started from.
process.chdir(ROOT);

export const git = require(path.join(svcDir, 'git.cjs'));
export const gh = require(path.join(svcDir, 'github.cjs'));
export const G = git._internal;
export const GIT_EXE = G.exe('git');
// The real GitHub CLI is never run by this suite: it counts as "not installed" unless a test swaps in the scripted one.
G.exeOverride.gh = false;
export const REAL_GH_BLOCKED = () => G.exeOverride.gh === false || (typeof G.exeOverride.gh === 'string' && G.exeOverride.gh.toLowerCase().startsWith(ROOT.toLowerCase()));

export function cleanup() {
  for (let i = 0; i < 5; i++) {
    try { fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) { /* retry */ }
    if (!fs.existsSync(BASE)) return true;
  }
  return !fs.existsSync(BASE);
}
process.on('exit', cleanup);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export class Failure extends Error {}
export function ok(cond, msg) { if (!cond) throw new Failure(msg || 'assertion failed'); }
export function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Failure((msg || 'not equal') + ': expected ' + e + ' but got ' + a);
}
const show = (r) => JSON.stringify(r).slice(0, 500);
/** A clean failure: ok false, a plain message a person can read, optional flag. */
export function bad(r, flag, msg) {
  const label = (msg || 'call') + ' -> ' + show(r);
  ok(r && r.ok === false, 'expected a failure, ' + label);
  ok(typeof r.error === 'string' && r.error.length > 10, 'expected a human error message, ' + label);
  ok(!/\u2014/.test(r.error), 'error message contains an em dash, ' + label);
  ok(!/^(fatal|error|hint|warning):/i.test(r.error), 'raw git text leaked into the message, ' + label);
  ok(!/\n/.test(r.error), 'the message has more than one line, ' + label);
  ok(r.error.length <= 600, 'the message is too long for a person (' + r.error.length + '), ' + label);
  if (flag) ok(r[flag], 'expected flag ' + flag + ', ' + label);
  return r;
}
export function good(r, msg) {
  ok(r && r.ok === true, (msg || 'call') + ' should succeed -> ' + show(r));
  return r;
}
/** Runs fn and fails when it takes longer than `ms`. Returns [result, elapsed]. */
// Speed limits are measured on a normal desktop. A shared CI runner (CI=true, slow disk, virus scan) gets three times
// as long: the limits still catch a change that makes git work scale badly, without failing on the machine itself.
export const SLOWER = process.env.CI ? 3 : 1;
export async function timed(ms, label, fn) {
  ms *= SLOWER;
  const t0 = Date.now();
  const r = await fn();
  const took = Date.now() - t0;
  ok(took <= ms, label + ' took ' + took + ' ms (limit ' + ms + ')');
  return [r, took];
}

let seq = 0;
export function dir(label) {
  const d = path.join(BASE, String(++seq).padStart(3, '0') + '-' + label);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
export function newPath(label) { return path.join(BASE, String(++seq).padStart(3, '0') + '-' + label); }
export function write(repo, rel, content) {
  const f = path.join(repo, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}
export const read = (repo, rel) => fs.readFileSync(path.join(repo, rel), 'utf8');
export const exists = (repo, rel) => fs.existsSync(path.join(repo, rel));
export const lines = (n, prefix = 'line') => Array.from({ length: n }, (_, i) => prefix + (i + 1)).join('\n') + '\n';

/** Raw git for setup and for checking results independently of the code under test. */
export function raw(cwd, args, env, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(GIT_EXE, ['-c', 'core.quotepath=false', ...args], { cwd, windowsHide: true, timeout: 45000 * SLOWER, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...(env || {}) } }, (err, stdout, stderr) => {
      if (err) reject(new Error('git ' + args.join(' ').slice(0, 200) + ' failed: ' + String(stderr || err.message).trim().slice(0, 600)));
      else resolve(String(stdout).replace(/\r?\n$/, ''));
    });
    try { child.stdin.on('error', () => {}); child.stdin.end(input != null ? input : undefined); } catch (_) { /* ignore */ }
  });
}
export async function rawOk(cwd, args) { try { await raw(cwd, args); return true; } catch (_) { return false; } }

export async function ident(repo, name) {
  await raw(repo, ['config', 'user.name', name || 'Test User']);
  await raw(repo, ['config', 'user.email', (name || 'test').toLowerCase().replace(/\W+/g, '.') + '@example.com']);
}
export async function mkRepo(label, opt = {}) {
  const d = dir(label);
  good(await git.init({ cwd: d }), 'init');
  await ident(d, opt.who);
  if (opt.commit !== false) {
    write(d, 'README.md', '# test\n');
    await raw(d, ['add', '-A']);
    await raw(d, ['commit', '-q', '-m', 'first']);
  }
  return d;
}
export async function rawCommit(repo, msg, date) {
  await raw(repo, ['add', '-A']);
  const env = date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : undefined;
  await raw(repo, ['commit', '-q', '-m', msg], env);
}
export async function mkBare(label) {
  const d = dir(label + '.git');
  await raw(d, ['init', '-q', '--bare', '-b', 'main']);
  return d;
}
/** A remote address is acceptable for these tests only when it is a folder on this computer, inside the test area. */
export function assertLocalRemote(url) {
  ok(typeof url === 'string' && path.isAbsolute(url) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && path.resolve(url).toLowerCase().startsWith(ROOT.toLowerCase() + path.sep), 'origin is not a local test folder: ' + url);
}
export async function assertLocalOrigin(repo) {
  assertLocalRemote(await raw(repo, ['remote', 'get-url', 'origin']));
  assertLocalRemote(await raw(repo, ['remote', 'get-url', '--push', 'origin']));
}
export async function cloneOf(origin, label, who) {
  assertLocalRemote(origin);
  const d = newPath(label);
  await raw(BASE, ['clone', '-q', '--', origin, d]);
  await ident(d, who || label);
  return d;
}
/** bare origin + my repo (one commit, pushed, upstream set) + two teammates' clones. */
export async function team(label, opt = {}) {
  const origin = await mkBare(label + '-origin');
  const me = await mkRepo(label + '-me', { who: 'Me Myself' });
  if (opt.files) { for (const [rel, content] of Object.entries(opt.files)) write(me, rel, content); await rawCommit(me, 'base files'); }
  good(await git.setRemote({ cwd: me, url: origin }), 'setRemote');
  await assertLocalOrigin(me);
  good(await git.push({ cwd: me }), 'first push');
  const ana = await cloneOf(origin, label + '-ana', 'Ana Teammate');
  const ben = opt.third === false ? null : await cloneOf(origin, label + '-ben', 'Ben Teammate');
  return { origin, me, ana, ben };
}
/** A teammate changes files, commits and pushes. */
export async function matePush(repo, files, msg, opt = {}) {
  await assertLocalOrigin(repo);
  for (const [rel, content] of Object.entries(files)) { if (content === null) fs.rmSync(path.join(repo, rel), { force: true }); else write(repo, rel, content); }
  await rawCommit(repo, msg || 'teammate change');
  await raw(repo, ['push', '-q', ...(opt.force ? ['--force'] : []), 'origin', 'HEAD']);
}

export const samePath = (x, y) => path.resolve(x).toLowerCase() === path.resolve(y).toLowerCase();
export const fileOf = (info, p) => info.files.find((f) => f.path === p);
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Every file under a folder (not .git) -> sha256, for byte-for-byte comparisons. */
export function snapshot(root, skip) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (skip && skip(r)) continue;
      const abs = path.join(d, e.name);
      if (e.isSymbolicLink()) out[r] = 'link:' + fs.readlinkSync(abs);
      else if (e.isDirectory()) walk(abs, r);
      else out[r] = sha256(fs.readFileSync(abs));
    }
  };
  walk(root, '');
  return out;
}
export function diffSnap(a, b) {
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) out.push((a[k] ? (b[k] ? 'changed ' : 'missing ') : 'extra ') + k);
  return out.sort();
}
/** Runs a node script hidden and returns { code, stdout, stderr }. */
export function node(args, opt = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, args, { windowsHide: true, env: process.env, cwd: opt.cwd });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    const t = setTimeout(() => { try { p.kill(); } catch (_) { /* gone */ } }, opt.timeout || 40000);
    p.on('close', (code) => { clearTimeout(t); resolve({ code, stdout, stderr }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, stdout, stderr: String(e) }); });
  });
}
/** A scripted gh.exe in its own folder (see tools/tests/b2-gh.cs). Returns { exe, dir, mode(), prs(), calls() } or null. */
export async function fakeGh(label) {
  const d = dir('gh-' + label);
  const exe = path.join(d, 'gh.exe');
  const shared = path.join(ROOT, 'b2-bin', 'gh.exe');
  if (!fs.existsSync(shared)) {
    const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    if (!fs.existsSync(csc)) return null;
    fs.mkdirSync(path.dirname(shared), { recursive: true });
    const tmp = shared + '.' + process.pid + '.tmp';
    await new Promise((resolve) => execFile(csc, ['/nologo', '/target:exe', '/out:' + tmp, path.resolve(here, '..', 'b2-gh.cs')], { windowsHide: true, timeout: 40000 }, () => resolve()));
    try { if (!fs.existsSync(shared)) fs.renameSync(tmp, shared); else fs.rmSync(tmp, { force: true }); } catch (_) { /* another run was faster */ }
    if (!fs.existsSync(shared)) return null;
  }
  fs.copyFileSync(shared, exe);
  const file = (n) => path.join(d, n);
  return {
    exe, dir: d,
    mode: (m) => fs.writeFileSync(file('gh-mode.txt'), m),
    prs: (list) => fs.writeFileSync(file('gh-prs.json'), JSON.stringify(list)),
    set: (name, text) => (text == null ? fs.rmSync(file(name), { force: true }) : fs.writeFileSync(file(name), text)),
    calls: () => (fs.existsSync(file('gh-calls.log')) ? fs.readFileSync(file('gh-calls.log'), 'utf8').split('\n').filter(Boolean) : []),
  };
}

/** No secret may appear anywhere in a value that leaves the service. */
export function noSecret(value, secret, label) {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  ok(s.indexOf(secret) === -1, 'secret leaked in ' + label + ': ' + s.slice(Math.max(0, s.indexOf(secret) - 80), s.indexOf(secret) + 60));
}

// ---------------------------------------------------------------- registry and runner
export const tests = [];
export function test(name, fn, opt = {}) { tests.push({ name, fn, serial: !!opt.serial, timeout: (opt.timeout || 50000) * SLOWER }); }
export const notes = [];
/** Records an observation that is documented in the report but is not a pass/fail check. */
export function note(text) { notes.push(text); }

async function runOne(t) {
  let timer;
  const started = Date.now();
  try {
    if (!REAL_GH_BLOCKED()) throw new Failure('the real GitHub CLI is reachable: refusing to run');
    const res = await Promise.race([
      t.fn(),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Failure('timed out after ' + t.timeout + ' ms')), t.timeout); }),
    ]);
    console.log('PASS ' + t.name + (typeof res === 'string' ? ' (' + res + ')' : '') + ' ' + (Date.now() - started) + ' ms');
    return true;
  } catch (e) {
    const detail = e instanceof Failure ? e.message : String((e && e.stack) || e);
    console.log('FAIL ' + t.name + ' [' + detail.replace(/\s*\n\s*/g, ' | ').slice(0, 1800) + '] after ' + (Date.now() - started) + ' ms');
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function main() {
  const argv = process.argv.slice(2);
  const argOf = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
  const only = argOf('--only');
  const jobs = Math.max(1, Number(argOf('--jobs')) || 5);
  const chosen = tests.filter((t) => !only || only.split(',').some((o) => t.name.toLowerCase().includes(o.toLowerCase())));
  let passed = 0;
  const parallel = chosen.filter((t) => !t.serial);
  const serial = chosen.filter((t) => t.serial);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, parallel.length) }, async () => {
    while (next < parallel.length) { const t = parallel[next++]; if (await runOne(t)) passed++; }
  }));
  for (const t of serial) if (await runOne(t)) passed++;
  let total = chosen.length;
  total++;
  if (cleanup()) { passed++; console.log('PASS temp folders deleted'); } else console.log('FAIL temp folders deleted [' + BASE + ' still exists]');
  for (const n of notes) console.log('NOTE ' + n);
  console.log('SUMMARY ' + passed + '/' + total + ' passed, ' + (total - passed) + ' failed');
  // a timed-out test may still have work running in the background: the suite ends here, whatever is left
  process.exit(passed === total ? 0 : 1);
}

process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception [' + String((e && e.stack) || e).replace(/\s*\n\s*/g, ' | ') + ']'); cleanup(); console.log('SUMMARY 0/' + tests.length + ' passed'); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection [' + String((e && e.stack) || e).replace(/\s*\n\s*/g, ' | ') + ']'); cleanup(); console.log('SUMMARY 0/' + tests.length + ' passed'); process.exit(1); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => { cleanup(); process.exit(1); });
