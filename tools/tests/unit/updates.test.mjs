// Unit tests for electron/services/updates.cjs (automatic updates from GitHub Releases). Plain node, no network:
// a local HTTP server on 127.0.0.1 plays GitHub's "latest release" download URLs. Nothing is ever started:
// ctx.testing stops install right after the installer passed its check.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const U = require(path.join(here, '..', '..', '..', 'electron', 'services', 'updates.cjs'));
const SIG = require(path.join(here, '..', '..', '..', 'electron', 'services', 'update-sig.cjs'));
// A throwaway release key: the fake releases are signed with it, and only in test mode may Studio trust it.
const testKey = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
const otherKey = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
process.env.ZOT_STUDIO_UPDATE_PUBKEY = SIG.publicOf(testKey);
const UPD = path.join(os.tmpdir(), 'zot-studio-test', 'update'); // the test folder, never the real one

// The fake "latest release": files by name, plus switches for 404, redirects and a changed download.
const site = { files: new Map(), down: false, stall: false, redirectTo: null, hits: [] };
const server = http.createServer((req, res) => {
  let name = decodeURIComponent(req.url.slice(1));
  site.hits.push(name);
  // Like GitHub: /latest/download/<file> answers 302 with the address of the file on its download host.
  if (name.startsWith('dl/')) name = name.slice(3);
  else if (site.redirectTo) { res.writeHead(302, { Location: site.redirectTo + name }); return res.end(); }
  const f = site.files.get(name);
  if (f && site.stall && name.endsWith('.exe')) { res.writeHead(200, { 'Content-Length': f.length }); res.write(f.subarray(0, 5)); return; }
  if (!f) { res.writeHead(404); return res.end('Not Found'); }
  res.writeHead(200, { 'Content-Length': f.length }); res.end(f);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
process.env.ZOT_STUDIO_UPDATE_URL = BASE;

const emitted = [];
const audits = [];
let busy = { runs: 0, servers: 0 }, idle = 0;
const ctx = { testing: true, packaged: false, emit: (c, p) => emitted.push([c, p]), audit: (a, d) => audits.push([a, d]), log() {}, appVersion: () => '1.0.0', busy: async () => busy, idleSeconds: () => idle };
U._setCtx(ctx);

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { U._reset(); emitted.length = 0; await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

function publish(version, body, o = {}) {
  site.files.clear();
  const name = o.name || `Zot-Studio-Setup-${version}.exe`;
  const buf = Buffer.from(body);
  if (!o.noExe) site.files.set(name, o.serve ? Buffer.from(o.serve) : buf);
  const sha = crypto.createHash('sha512').update(buf).digest('base64');
  const signed = { version: o.signVersion || version, path: o.path || name, sha512: sha };
  const sigLine = o.unsigned ? '' : `zsSignature: ${o.sig || SIG.sign(signed, o.key || testKey)}\n`;
  site.files.set('latest.yml', Buffer.from(o.yml || `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${buf.length}\npath: ${o.path || name}\nsha512: ${sha}\nreleaseDate: '2026-12-07T10:00:00.000Z'\n${sigLine}`));
  return { name, sha };
}
fs.rmSync(UPD, { recursive: true, force: true });

await test('U01 versions compare like releases do', async () => {
  eq([U.cmpVersion('1.0.1', '1.0.0'), U.cmpVersion('1.0.0', '1.0.0'), U.cmpVersion('1.2.10', '1.2.9'), U.cmpVersion('2.0.0', '10.0.0'), U.cmpVersion('1.1.0-beta.1', '1.1.0'), U.cmpVersion('1.1.0-beta.1', '1.0.9'), U.cmpVersion('x', '1.0.0')], [1, 0, 1, -1, -1, 1, null]);
});
await test('U02 updates come from the public repo and are off when Studio runs from source', async () => {
  eq(U.REPO, 'MilosKnezevic2/zot-studio-public', 'repo');
  delete process.env.ZOT_STUDIO_UPDATE_URL;
  const r = await U.check(); ok(!r.ok && r.off, JSON.stringify(r));
  // A test address is only honoured in tests, and only on 127.0.0.1.
  process.env.ZOT_STUDIO_UPDATE_URL = 'http://example.com:80/'; ok((await U.check()).off, 'foreign test url ignored');
  process.env.ZOT_STUDIO_UPDATE_URL = BASE;
  ctx.testing = false; ok((await U.check()).off, 'test url ignored outside tests'); ctx.testing = true;
  eq(site.hits.length, 0, 'nothing was fetched');
});
await test('U03 no release yet and GitHub unreachable: a clear answer, never an offer', async () => {
  site.files.clear();
  let r = await U.check(); ok(!r.ok && r.empty && /No release/.test(r.error), JSON.stringify(r));
  // A port that was free a moment ago: nothing answers there.
  const s = http.createServer(); await new Promise(res => s.listen(0, '127.0.0.1', res)); const dead = s.address().port; await new Promise(res => s.close(res));
  process.env.ZOT_STUDIO_UPDATE_URL = `http://127.0.0.1:${dead}/`;
  try { r = await U.check(); } finally { process.env.ZOT_STUDIO_UPDATE_URL = BASE; }
  ok(!r.ok && r.offline && /could not be reached/.test(r.error), JSON.stringify(r));
});
await test('U04 same or older version is left alone; a newer one is announced, downloaded, checked and ready', async () => {
  publish('1.0.0', 'x'); let r = await U.check(); ok(r.ok && !r.available && r.current === '1.0.0', JSON.stringify(r));
  publish('0.9.0', 'x'); r = await U.check(); ok(r.ok && !r.available, 'older');
  eq(emitted, [], 'no event for same or older');
  const { name, sha } = publish('1.1.0', 'the new installer');
  site.hits.length = 0;
  r = await U.check(); ok(r.ok && r.available && r.latest === '1.1.0' && r.downloading, JSON.stringify(r));
  r = await U.waitDownload();
  ok(r.ready && r.readyVersion === '1.1.0' && !r.downloading, JSON.stringify(r));
  eq(emitted.map(e => e[0]), ['update:available', 'update:ready'], 'events');
  const file = path.join(UPD, name);
  ok(fs.existsSync(file) && crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64') === sha, 'the installer on disk is the checked one');
  ok(!fs.existsSync(file + '.part'), 'no .part left');
  // Checking again does not download again.
  site.hits.length = 0; emitted.length = 0;
  r = await U.check(); ok(r.ready && !r.downloading, JSON.stringify(r)); eq(site.hits, ['latest.yml'], 'only latest.yml read');
  eq(emitted, [], 'no repeated events');
});
await test('U05 a download that does not match latest.yml is deleted and never becomes ready', async () => {
  const { name } = publish('1.2.0', 'original', { serve: 'tampered on the way' });
  await U.check(); const r = await U.waitDownload();
  ok(!r.ready && /SHA-512 differs/.test(r.downloadError || ''), JSON.stringify(r));
  ok(!fs.existsSync(path.join(UPD, name)) && !fs.existsSync(path.join(UPD, name + '.part')), 'nothing kept');
  ok(!emitted.some(e => e[0] === 'update:ready'), 'no ready event');
  const missing = publish('1.2.1', 'x', { noExe: true });
  await U.check(); const m = await U.waitDownload();
  ok(!m.ready && /404/.test(m.downloadError || ''), JSON.stringify(m));
  ok(!fs.existsSync(path.join(UPD, missing.name)), 'no file for a missing installer');
});
await test('U06 latest.yml can never name a path, another address or something that is not an installer', async () => {
  for (const p of ['..\\evil.exe', 'C:\\Windows\\notepad.exe', 'sub/x.exe', 'setup.bat', 'https://evil.example/x.exe', '\\\\server\\x.exe', 'a b.exe']) {
    publish('9.0.0', 'x', { path: p });
    const r = await U.check(); ok(!r.ok, p + ' -> ' + JSON.stringify(r));
  }
  publish('2.0.0', 'x', { yml: 'version: 2.0.0\n' }); ok(!(await U.check()).ok, 'incomplete latest.yml');
  publish('2.0.0', 'x', { yml: 'x'.repeat(70 * 1024) }); ok(/too large/.test((await U.check()).error), 'oversized latest.yml');
  eq(emitted, [], 'never offered');
});
await test('U07 redirects are followed like GitHub does, but an unexpected host is never contacted', async () => {
  publish('1.0.5', 'via redirect');
  site.redirectTo = BASE + 'dl/'; site.hits.length = 0;
  await U.check(); let r = await U.waitDownload();
  ok(r.ready && r.readyVersion === '1.0.5', JSON.stringify(r));
  eq(site.hits, ['latest.yml', 'dl/latest.yml', 'Zot-Studio-Setup-1.0.5.exe', 'dl/Zot-Studio-Setup-1.0.5.exe'], 'hops');
  U._reset();
  const other = http.createServer((q, s2) => { other.hits = (other.hits || 0) + 1; s2.end('version: 9.9.9'); });
  await new Promise(res => other.listen(0, '127.0.0.1', res));
  site.redirectTo = `http://localhost:${other.address().port}/`;
  try { r = await U.check(); } finally { site.redirectTo = null; await new Promise(res => other.close(res)); }
  ok(!r.ok && /unexpected address/.test(r.error), JSON.stringify(r));
  eq(other.hits || 0, 0, 'the other host got no request');
});
await test('U08 install: checked again right before it starts; a changed file is deleted, not run', async () => {
  let r = await U.installNow(); ok(!r.ok && /No update/.test(r.error), JSON.stringify(r));
  const { name } = publish('1.3.0', 'good installer');
  await U.check(); await U.waitDownload();
  r = await U.installNow({ why: 'button' });
  ok(r.ok && r.testing && !r.started && r.version === '1.3.0' && r.args.join(' ') === '/S --force-run', JSON.stringify(r));
  ok(audits.some(a => a[0] === 'update.install' && a[1].version === '1.3.0'), 'audited');
  eq(U.atExit(), null, 'tests never start an installer at exit');
  fs.writeFileSync(path.join(UPD, name), 'swapped by something else');
  r = await U.installNow(); ok(!r.ok && r.mismatch, JSON.stringify(r));
  ok(!fs.existsSync(path.join(UPD, name)), 'the changed file was deleted');
  r = await U.installNow(); ok(!r.ok && /No update/.test(r.error), 'nothing ready any more');
});
await test('U09 idle install waits for tasks, dev servers and a person at the computer', async () => {
  let r = await U.idleTick(); ok(r.waiting === 'nothing to install', JSON.stringify(r));
  publish('1.4.0', 'idle installer'); await U.check(); await U.waitDownload();
  busy = { runs: 1, servers: 0 }; idle = 999; r = await U.idleTick(); ok(r.waiting === 'a task is running', JSON.stringify(r));
  busy = { runs: 0, servers: 1 }; r = await U.idleTick(); ok(r.waiting === 'a dev server is running', JSON.stringify(r));
  busy = { runs: 0, servers: 0 }; idle = U.IDLE_NEEDED_S - 1; r = await U.idleTick(); ok(r.waiting === 'the computer is in use', JSON.stringify(r));
  idle = U.IDLE_NEEDED_S; r = await U.idleTick(); ok(r.ok && r.testing && r.why === 'idle' && r.version === '1.4.0', JSON.stringify(r));
  ctx.busy = async () => { throw new Error('boom'); }; r = await U.idleTick(); ok(r.waiting === 'busy unknown', 'a failing busy check never installs');
  ctx.busy = async () => busy;
});
await test('U10 an even newer release replaces the downloaded one, and old installers are cleaned up', async () => {
  const a = publish('1.5.0', 'five'); await U.check(); await U.waitDownload();
  const b = publish('1.6.0', 'six'); let r = await U.check(); r = await U.waitDownload();
  ok(r.ready && r.readyVersion === '1.6.0', JSON.stringify(r));
  await new Promise(res => setTimeout(res, 200));
  ok(fs.existsSync(path.join(UPD, b.name)) && !fs.existsSync(path.join(UPD, a.name)), fs.readdirSync(UPD).join(','));
});
await test('U12 a download that stops sending data ends, and leaves nothing behind', async () => {
  const { name } = publish('1.7.0', 'a long installer body');
  site.stall = true; process.env.ZOT_STUDIO_UPDATE_STALL_MS = '700';
  const t0 = Date.now();
  try { await U.check(); var r = await U.waitDownload(); } finally { site.stall = false; delete process.env.ZOT_STUDIO_UPDATE_STALL_MS; }
  ok(!r.ready && /no data for 60 s/.test(r.downloadError || ''), JSON.stringify(r));
  ok(Date.now() - t0 < 5000, 'ended after ' + (Date.now() - t0) + ' ms');
  ok(!fs.existsSync(path.join(UPD, name)) && !fs.existsSync(path.join(UPD, name + '.part')), 'nothing kept');
});
await test('U13 only a release signed with the release key is offered: unsigned, another key or a changed field is ignored', async () => {
  for (const [what, o] of [['unsigned', { unsigned: true }], ['another key', { key: otherKey }], ['signed for another version', { signVersion: '1.0.1' }], ['garbage signature', { sig: 'A'.repeat(88) }], ['short signature', { sig: 'abc' }]]) {
    site.hits.length = 0;
    publish('4.0.0', 'x', o);
    const r = await U.check();
    ok(!r.ok && r.unsigned === true, what + ' -> ' + JSON.stringify(r));
    eq(site.hits, ['latest.yml'], what + ': the installer is never downloaded');
  }
  ok(!fs.existsSync(path.join(UPD, 'Zot-Studio-Setup-4.0.0.exe')), 'nothing on disk');
  eq(emitted, [], 'never offered');
  publish('4.0.0', 'x');
  const good = await U.check(); ok(good.ok && good.available, JSON.stringify(good));
  // The public key Studio ships with does not accept the test key (that one is only trusted in test mode).
  ok(SIG.verify({ version: '1', path: 'a.exe', sha512: 'x' }, SIG.sign({ version: '1', path: 'a.exe', sha512: 'x' }, testKey), SIG.publicOf(testKey)), 'sign and verify agree');
  ok(!SIG.verify({ version: '1', path: 'a.exe', sha512: 'x' }, SIG.sign({ version: '1', path: 'a.exe', sha512: 'x' }, testKey)), 'the shipped public key does not accept the test key');
});
await test('U14 the release script signs latest.yml only for the installer it describes, and Studio reads that signature', async () => {
  const exe = Buffer.from('built installer');
  const sha = crypto.createHash('sha512').update(exe).digest('base64');
  const yml = `version: 5.0.0\r\nfiles:\r\n  - url: Zot-Studio-Setup-5.0.0.exe\r\n    sha512: ${sha}\r\n    size: ${exe.length}\r\npath: Zot-Studio-Setup-5.0.0.exe\r\nsha512: ${sha}\r\nreleaseDate: '2026-12-11T10:00:00.000Z'\r\n`;
  const pub = SIG.publicOf(testKey);
  const out = SIG.signLatestYml(yml, exe, testKey, pub);
  const r = U.parseLatest(out.text);
  ok(r.zsSignature && SIG.verify(r, r.zsSignature, pub), 'the signed file verifies');
  eq(out.text.match(/zsSignature:/g).length, 1, 'one signature line');
  const again = SIG.signLatestYml(out.text, exe, testKey, pub);
  eq(again.text.match(/zsSignature:/g).length, 1, 'signing twice keeps one line');
  let err = ''; try { SIG.signLatestYml(yml, Buffer.from('another file'), testKey, pub); } catch (e) { err = e.message; } ok(/does not match/.test(err), 'another installer: refused (' + err + ')');
  err = ''; try { SIG.signLatestYml(yml, exe, otherKey, pub); } catch (e) { err = e.message; } ok(/does not verify/.test(err), 'a key that is not the shipped one: refused (' + err + ')');
  err = ''; try { SIG.signLatestYml('version: 5.0.0\n', exe, testKey, pub); } catch (e) { err = e.message; } ok(/no version, path or sha512/.test(err), 'incomplete latest.yml: refused');
});
await test('U11 the latest.yml that electron-builder writes is read correctly', async () => {
  const real = path.join(here, '..', '..', '..', 'release', 'latest.yml');
  if (!fs.existsSync(real)) { console.log('     (no release\\latest.yml here, skipped)'); return; }
  const r = U.parseLatest(fs.readFileSync(real, 'utf8'));
  ok(/^\d+\.\d+\.\d+/.test(r.version) && /^[\w.-]+\.exe$/.test(r.path) && r.sha512.length > 80, JSON.stringify(r));
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
server.close();
try { fs.rmSync(UPD, { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed.length ? 1 : 0);
