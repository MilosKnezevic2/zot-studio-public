// Unit tests for electron/services/updates.cjs (updates from a shared folder). Plain node, everything in %TEMP%.
// Nothing is started: ctx.testing stops install() right after the installer passed its check.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const U = require(path.join(here, '..', '..', '..', 'electron', 'services', 'updates.cjs'));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'upd-'));
let setting = '';
const emitted = [];
U._setCtx({ testing: true, settings: { get: (k, fb) => (k === 'update.folder' ? setting : fb) }, emit: (c, p) => emitted.push([c, p]), audit() {}, appVersion: () => '1.0.0' });

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

function release(dir, version, body, o = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const name = o.name || `Zot-Studio-Setup-${version}.exe`;
  const buf = Buffer.from(body);
  if (!o.noExe) fs.writeFileSync(path.join(dir, name), buf);
  const sha = o.sha || crypto.createHash('sha512').update(buf).digest('base64');
  fs.writeFileSync(path.join(dir, 'latest.yml'), `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${buf.length}\npath: ${o.path || name}\nsha512: ${sha}\nreleaseDate: '2026-12-01T10:00:00.000Z'\n`);
  return name;
}

await test('U01 versions compare like releases do', async () => {
  eq([U.cmpVersion('1.0.1', '1.0.0'), U.cmpVersion('1.0.0', '1.0.0'), U.cmpVersion('1.2.10', '1.2.9'), U.cmpVersion('2.0.0', '10.0.0'), U.cmpVersion('1.1.0-beta.1', '1.1.0'), U.cmpVersion('1.1.0-beta.1', '1.0.9'), U.cmpVersion('x', '1.0.0')], [1, 0, 1, -1, -1, 1, null]);
});
await test('U02 no folder, missing folder, empty folder: a clear answer, never an offer', async () => {
  setting = ''; let r = await U.check(); ok(!r.ok && r.noFolder, JSON.stringify(r));
  setting = path.join(ROOT, 'nope'); r = await U.check(); ok(!r.ok && r.unreachable, JSON.stringify(r));
  setting = path.join(ROOT, 'empty'); fs.mkdirSync(setting); r = await U.check(); ok(!r.ok && r.empty, JSON.stringify(r));
  setting = 'relative\\folder'; r = await U.check(); ok(!r.ok && /full path/.test(r.error), JSON.stringify(r));
});
await test('U03 same or older version is not offered; a newer one is, and announced once per check', async () => {
  const d = path.join(ROOT, 'same'); release(d, '1.0.0', 'x'); setting = d;
  let r = await U.check(); ok(r.ok && !r.available && r.current === '1.0.0', JSON.stringify(r));
  const o = path.join(ROOT, 'older'); release(o, '0.9.0', 'x'); setting = o;
  r = await U.check(); ok(r.ok && !r.available, 'older');
  const n = path.join(ROOT, 'newer'); release(n, '1.1.0', 'new build'); setting = n;
  emitted.length = 0;
  r = await U.check(); ok(r.ok && r.available && r.latest === '1.1.0', JSON.stringify(r));
  eq(emitted, [['update:available', { version: '1.1.0' }]], 'event');
});
await test('U04 install: a matching installer passes, a changed one is refused and removed', async () => {
  const d = path.join(ROOT, 'good'); release(d, '1.2.0', 'the real installer'); setting = d;
  let r = await U.install(); ok(r.ok && r.testing && r.version === '1.2.0' && fs.existsSync(r.file), JSON.stringify(r));
  ok(!r.file.startsWith(d), 'runs a copy, not the file in the shared folder');
  const b = path.join(ROOT, 'bad'); const name = release(b, '1.3.0', 'original'); fs.writeFileSync(path.join(b, name), 'tampered'); setting = b;
  r = await U.install(); ok(!r.ok && r.mismatch, JSON.stringify(r));
  ok(!fs.existsSync(path.join(os.tmpdir(), 'zot-studio-update', name)), 'the copy that failed is deleted');
  const m = path.join(ROOT, 'missing'); release(m, '1.4.0', 'x', { noExe: true }); setting = m;
  r = await U.install(); ok(!r.ok && /missing/.test(r.error), JSON.stringify(r));
  const same = path.join(ROOT, 'same'); setting = same;
  r = await U.install(); ok(!r.ok && /no newer/.test(r.error), JSON.stringify(r));
});
await test('U05 latest.yml can never point outside the update folder or at something that is not an installer', async () => {
  for (const p of ['..\\evil.exe', 'C:\\Windows\\notepad.exe', 'sub/x.exe', 'setup.bat', '\\\\server\\x.exe']) {
    const d = path.join(ROOT, 'p' + crypto.randomBytes(3).toString('hex')); release(d, '9.0.0', 'x', { path: p }); setting = d;
    const r = await U.check(); ok(!r.ok, p + ' -> ' + JSON.stringify(r));
  }
  const d = path.join(ROOT, 'half'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'latest.yml'), 'version: 2.0.0\n'); setting = d;
  ok(!(await U.check()).ok, 'incomplete latest.yml');
  const big = path.join(ROOT, 'big'); fs.mkdirSync(big); fs.writeFileSync(path.join(big, 'latest.yml'), 'x'.repeat(70 * 1024)); setting = big;
  ok(!(await U.check()).ok, 'oversized latest.yml');
});
await test('U06 the latest.yml that electron-builder writes is read correctly', async () => {
  const real = path.join(here, '..', '..', '..', 'release', 'latest.yml');
  if (!fs.existsSync(real)) { console.log('     (no release\\latest.yml here, skipped)'); return; }
  const r = U.parseLatest(fs.readFileSync(real, 'utf8'));
  ok(/^\d+\.\d+\.\d+/.test(r.version) && /\.exe$/.test(r.path) && r.sha512.length > 80, JSON.stringify(r));
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); fs.rmSync(path.join(os.tmpdir(), 'zot-studio-update'), { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed.length ? 1 : 0);
