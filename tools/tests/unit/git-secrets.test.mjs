// Unit tests for the secret guard of git:commit (electron/services/git.cjs).
// Run: node tools\tests\unit\git-secrets.test.mjs
// Plain node, no framework, no network. Everything happens in throwaway repositories under %TEMP%\zot-studio-test.
// Fake tokens are built by string concatenation, so this file itself never contains a literal token.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const svcDir = path.resolve(here, '..', '..', '..', 'electron', 'services');

const ROOT = path.join(fs.realpathSync.native(os.tmpdir()), 'zot-studio-test');
const BASE = path.join(ROOT, 'git-secrets-' + process.pid + '-' + Math.random().toString(36).slice(2, 8));
fs.mkdirSync(BASE, { recursive: true });
const GLOBAL_CFG = path.join(BASE, 'global.gitconfig');
fs.writeFileSync(GLOBAL_CFG, '');
process.env.GIT_CONFIG_GLOBAL = GLOBAL_CFG;
process.env.GIT_CONFIG_NOSYSTEM = '1';
for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[k];

const git = require(path.join(svcDir, 'git.cjs'));
const G = git._internal;
const GIT_EXE = G.exe('git');

process.on('exit', () => {
  for (let i = 0; i < 5 && fs.existsSync(BASE); i++) {
    try { fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) { /* retry */ }
  }
});

class Failure extends Error {}
function ok(cond, msg) { if (!cond) throw new Failure(msg || 'assertion failed'); }
function eq(a, e, msg) { const x = JSON.stringify(a), y = JSON.stringify(e); if (x !== y) throw new Failure((msg || 'not equal') + ': expected ' + y + ' but got ' + x); }
const short = (r) => JSON.stringify(r).slice(0, 500);

// ---- fake credentials, assembled at run time
const ALNUM = 'aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW0xYz';
const fakeGh = 'gh' + 'p_' + ALNUM + 'Qw12';            // 40 characters after the prefix
const fakeAws = 'AK' + 'IA' + 'Q7RT5WXZ2M4N6P8K';
const fakeAnthropic = 'sk-' + 'ant-' + 'api03-' + ALNUM + 'Zz9_';
const fakePassword = 'Hunter2' + 'Rb9!xQ7z';
const ALL_FAKES = [fakeGh, fakeAws, fakeAnthropic, fakePassword];

// ---- repositories
let seq = 0;
function sh(cwd, args, input) {
  return execFileSync(GIT_EXE, args, { cwd, encoding: 'utf8', input, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
}
function repo(label) {
  const d = path.join(BASE, String(++seq).padStart(2, '0') + '-' + label);
  fs.mkdirSync(d, { recursive: true });
  sh(d, ['init', '-q', '-b', 'main']);
  sh(d, ['config', 'user.name', 'Test Person']);
  sh(d, ['config', 'user.email', 'test@example.invalid']);
  sh(d, ['config', 'core.autocrlf', 'false']);
  write(d, 'README.md', '# test\n');
  sh(d, ['add', '-A']);
  sh(d, ['commit', '-q', '-m', 'first']);
  return d;
}
function write(d, rel, content) {
  const f = path.join(d, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}
const head = (d) => sh(d, ['rev-parse', 'HEAD']).trim();
const count = (d) => Number(sh(d, ['rev-list', '--count', 'HEAD']).trim());
const stagedNames = (d) => sh(d, ['diff', '--cached', '--name-only']).split(/\r?\n/).filter(Boolean).sort();
const indexBytes = (d) => fs.readFileSync(path.join(d, '.git', 'index'));

// the IPC path, exactly as main.cjs wires it: ctx.settings.get is read on every call
function ipc(settings) {
  const h = {};
  const audits = [];
  git.register((ch, fn) => { h[ch] = fn; }, {
    emit() {},
    audit(a, d) { audits.push([a, d]); },
    settings: { get: (k, def) => (Object.prototype.hasOwnProperty.call(settings, k) ? settings[k] : def) },
  });
  return { call: (ch, p) => h[ch](p), audits };
}
const lines = (n, prefix) => Array.from({ length: n }, (_, i) => prefix + (i + 1)).join('\n') + '\n';

// ---- tests
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('token in a .js file is caught with the right file and line, nothing committed', async () => {
  const d = repo('token-js');
  const before = head(d);
  write(d, 'src/config.js', lines(6, '// filler ') + 'const ghToken = ' + JSON.stringify(fakeGh) + ';\n' + 'export default ghToken;\n');
  const r = await git.commit({ cwd: d, message: 'add config' });
  ok(r && r.ok === false, 'commit should be refused: ' + short(r));
  ok(Array.isArray(r.secrets) && r.secrets.length >= 1, 'secrets list expected: ' + short(r));
  const s = r.secrets.find((x) => x.file === 'src/config.js');
  ok(s, 'finding for src/config.js expected: ' + short(r.secrets));
  eq(s.line, 7, 'line number');
  eq(s.kind, 'GitHub token', 'kind');
  ok(/^Studio stopped this commit: it looks like it contains a password or key/.test(r.error), 'error text: ' + r.error);
  ok(r.error.includes('src/config.js:7'), 'error says where: ' + r.error);
  ok(!/\u2014/.test(r.error), 'no em dash');
  eq(head(d), before, 'HEAD unchanged');
});

test('more kinds on their lines: AWS key, Anthropic key, password assignment, private key block', async () => {
  const d = repo('kinds');
  const body = [
    'const a = 1;',
    'const aws = ' + JSON.stringify(fakeAws) + ';',
    'const anth = ' + JSON.stringify(fakeAnthropic) + ';',
    'db_password = ' + JSON.stringify(fakePassword),
    '-----' + 'BEGIN RSA ' + 'PRIVATE KEY' + '-----',
  ].join('\n') + '\n';
  write(d, 'app.py', body);
  const r = await git.commit({ cwd: d, message: 'kinds' });
  ok(r.ok === false && Array.isArray(r.secrets), 'refused: ' + short(r));
  const at = (line) => r.secrets.filter((x) => x.file === 'app.py' && x.line === line).map((x) => x.kind);
  ok(at(2).includes('AWS access key'), 'AWS on line 2: ' + short(r.secrets));
  ok(at(3).includes('Anthropic API key'), 'Anthropic on line 3: ' + short(r.secrets));
  ok(at(4).includes('Password or key in the code'), 'password on line 4: ' + short(r.secrets));
  ok(at(5).includes('Private key'), 'private key on line 5: ' + short(r.secrets));
  ok(!at(1).length, 'line 1 is clean');
});

test('.env is caught by its name, .env.example is not', async () => {
  const d = repo('env');
  write(d, '.env', 'PORT=3000\n');
  write(d, '.env.example', 'API_KEY=your_api_key_here\nPORT=3000\n');
  const r = await git.commit({ cwd: d, message: 'env' });
  ok(r.ok === false && Array.isArray(r.secrets), 'refused: ' + short(r));
  const files = r.secrets.map((x) => x.file);
  ok(files.includes('.env'), '.env reported: ' + short(r.secrets));
  ok(!files.includes('.env.example'), '.env.example not reported: ' + short(r.secrets));
  eq(r.secrets.find((x) => x.file === '.env').line, null, 'a whole file has no line');
  // only .env.example: commits fine
  fs.rmSync(path.join(d, '.env'));
  const r2 = await git.commit({ cwd: d, message: 'env example only' });
  ok(r2.ok === true, '.env.example alone commits: ' + short(r2));
  ok(!r2.secrets, 'no findings');
});

test('secret files by name: .pem, id_rsa, credentials.json, .env.local, service-account json', async () => {
  for (const name of ['server.pem', 'keys/id_rsa', 'credentials.json', '.env.local', 'cfg/service-account-prod.json']) ok(G.secretFileKind(name), name + ' is a secret file');
  for (const name of ['.env.example', '.env.sample', '.env.template', 'keyboard.js', 'README.md', 'package.json']) ok(!G.secretFileKind(name), name + ' is not');
});

test('placeholders and environment lookups are not reported', async () => {
  const d = repo('placeholders');
  const body = [
    'const password = "your_password_here";',
    'const api_key = "xxxxxxxxxxxxxxxxxxxx";',
    'token: "<YOUR_TOKEN_GOES_HERE>"',
    'secret = "${SECRET_FROM_VAULT}"',
    'const apiKey = process.env.OPENAI_API_KEY;',
    'const token = import.meta.env.VITE_TOKEN;',
    'password = os.environ["DB_PASSWORD"]',
    'password: "changeme12345"',
    'api_key = "example-key-1234567"',
    'secret: "************"',
    'const short = { token: "abc123" };',
    'const name = "sk-this-is-a-long-kebab-case-css-class-name-for-buttons";',
  ].join('\n') + '\n';
  write(d, 'settings.js', body);
  const r = await git.commit({ cwd: d, message: 'placeholders' });
  ok(r.ok === true, 'placeholders commit fine: ' + short(r));
  ok(r.secretScan && r.secretScan.scannedLines === 12, 'all 12 lines were checked: ' + short(r.secretScan));
});

test('the index is exactly as it was after a refusal (staged stays staged)', async () => {
  const d = repo('index');
  write(d, 'a.txt', 'staged by hand\n');
  sh(d, ['add', 'a.txt']);
  write(d, 'b.js', 'const t = ' + JSON.stringify(fakeGh) + ';\n');
  const before = indexBytes(d);
  const namesBefore = stagedNames(d);
  eq(namesBefore, ['a.txt'], 'staged before');
  const r = await git.commit({ cwd: d, message: 'x' });
  ok(r.ok === false && r.secrets && r.indexRestored === true, 'refused and restored: ' + short(r));
  eq(stagedNames(d), namesBefore, 'same files staged after');
  ok(Buffer.compare(indexBytes(d), before) === 0, 'index bytes identical');
  ok(!fs.existsSync(path.join(d, '.git', 'index.lock')), 'no lock left behind');
  ok(fs.existsSync(path.join(d, 'b.js')), 'the file is still there');
  const status = sh(d, ['status', '--porcelain']);
  ok(/^A  a\.txt/m.test(status) && /^\?\? b\.js/m.test(status), 'status as before: ' + status);
});

test('allowSecrets commits anyway', async () => {
  const d = repo('allow');
  write(d, 'b.js', 'const t = ' + JSON.stringify(fakeGh) + ';\n');
  const n = count(d);
  const r = await git.commit({ cwd: d, message: 'on purpose', allowSecrets: true });
  ok(r.ok === true && r.committed, 'committed: ' + short(r));
  eq(count(d), n + 1, 'one more commit');
  ok(!r.secretScan, 'no scan when allowed');
});

test('IPC: setting git.secretGuard false skips the check, default (unset) checks', async () => {
  const d = repo('setting');
  write(d, 'b.js', 'const t = ' + JSON.stringify(fakeGh) + ';\n');
  const on = ipc({});
  const r1 = await on.call('git:commit', { cwd: d, message: 'guarded' });
  ok(r1.ok === false && r1.secrets, 'default setting refuses: ' + short(r1));
  const a = on.audits.find((x) => x[0] === 'git:secretGuard');
  ok(a && a[1].files.includes('b.js'), 'audited by file name: ' + JSON.stringify(on.audits));
  ok(!JSON.stringify(on.audits).includes(fakeGh), 'audit never holds the secret');
  const off = ipc({ 'git.secretGuard': false });
  const r2 = await off.call('git:commit', { cwd: d, message: 'guard off' });
  ok(r2.ok === true && r2.committed, 'setting off commits: ' + short(r2));
  // a payload can never switch the guard off by itself
  write(d, 'c.js', 'const t2 = ' + JSON.stringify(fakeAws) + ';\n');
  const r3 = await on.call('git:commit', { cwd: d, message: 'try', secretGuard: false, 'git.secretGuard': false });
  ok(r3.ok === false && r3.secrets, 'payload cannot disable: ' + short(r3));
});

test('a 3 MB file is skipped, its secret is not read', async () => {
  const d = repo('big');
  const filler = 'x'.repeat(100) + '\n';
  let big = 'const t = ' + JSON.stringify(fakeGh) + ';\n';
  while (big.length < 3 * 1024 * 1024) big += filler;
  write(d, 'dist/big.js', big);
  write(d, 'small.js', 'export const n = 1;\n');
  const r = await git.commit({ cwd: d, message: 'big' });
  ok(r.ok === true, 'commits: ' + short(r));
  ok(r.secretScan && r.secretScan.skipped.includes('dist/big.js'), 'big file listed as skipped: ' + short(r.secretScan));
  eq(r.secretScan.scannedLines, 1, 'only the small file was read');
});

test('scan is capped at the line limit and says so', async () => {
  const d = repo('cap');
  write(d, 'many.txt', lines(G.SECRET_MAX_LINES + 50, 'row '));
  const r = await git.commit({ cwd: d, message: 'many' });
  ok(r.ok === true, 'commits: ' + short(r));
  ok(r.secretScan.capped === true && r.secretScan.scannedLines === G.SECRET_MAX_LINES, 'capped: ' + short(r.secretScan));
  ok(/checked only the first/.test(r.warning || ''), 'warning says so: ' + r.warning);
});

test('binary files are not read', async () => {
  const d = repo('binary');
  const buf = Buffer.concat([Buffer.from([0, 1, 2, 0, 255]), Buffer.from('const t = ' + JSON.stringify(fakeGh) + ';\n'), Buffer.from([0, 0, 0])]);
  write(d, 'blob.bin', buf);
  const r = await git.commit({ cwd: d, message: 'bin' });
  ok(r.ok === true, 'binary commits: ' + short(r));
});

test('masked previews never contain the full value', async () => {
  const d = repo('mask');
  write(d, 'all.js', 'export const keys = [\n' + ALL_FAKES.map((v) => '  { password: ' + JSON.stringify(v) + ' },').join('\n') + '\n];\n');
  write(d, '.npmrc', '//registry.npmjs.org/:_authToken=' + 'npm_' + ALNUM + '\n');
  const r = await git.commit({ cwd: d, message: 'mask' });
  ok(r.ok === false && r.secrets.length >= 4, 'refused: ' + short(r));
  const text = JSON.stringify(r);
  for (const v of ALL_FAKES.concat(['npm_' + ALNUM])) {
    ok(!text.includes(v), 'full value leaked: ' + v.slice(0, 4));
    ok(!text.includes(v.slice(0, 12)), 'too much of the value leaked: ' + v.slice(0, 4));
  }
  for (const s of r.secrets.filter((x) => x.line)) ok(/^.{0,4}\*\*\*\(\d+\)$/.test(s.preview), 'preview shape: ' + s.preview);
  ok(r.secrets.some((x) => x.file === '.npmrc' && x.kind === 'npm token (.npmrc)'), '.npmrc token found: ' + short(r.secrets));
  eq(G.maskSecret(fakeGh), fakeGh.slice(0, 4) + '***(' + fakeGh.length + ')', 'mask shape');
});

test('modified file: line numbers come from the new version', async () => {
  const d = repo('modified');
  write(d, 'm.js', lines(20, '// line '));
  sh(d, ['add', '-A']); sh(d, ['commit', '-q', '-m', 'm']);
  const old = fs.readFileSync(path.join(d, 'm.js'), 'utf8').split('\n');
  old.splice(14, 0, 'const k = ' + JSON.stringify(fakeAws) + ';');
  write(d, 'm.js', old.join('\n'));
  const r = await git.commit({ cwd: d, message: 'mod' });
  ok(r.ok === false && r.secrets, 'refused: ' + short(r));
  eq(r.secrets[0].file + ':' + r.secrets[0].line, 'm.js:15', 'new line number');
});

// ---- runner
let pass = 0, failed = 0;
for (const t of tests) {
  try {
    await t.fn();
    pass++;
    console.log('PASS ' + t.name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + t.name + ': ' + (e instanceof Failure ? e.message : (e && e.stack) || e));
  }
}
console.log('SUMMARY ' + pass + '/' + tests.length + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
