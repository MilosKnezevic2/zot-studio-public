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
const Z = require(path.join(here, '..', '..', '..', 'electron', 'services', 'zotcfg.cjs'));
const SIG = require(path.join(here, '..', '..', '..', 'electron', 'services', 'update-sig.cjs'));
// A throwaway release key: the fake releases are signed with it, and only in test mode may Studio trust it.
const testKey = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
const otherKey = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
process.env.ZOT_STUDIO_UPDATE_PUBKEY = SIG.publicOf(testKey);
const UPD = path.join(os.tmpdir(), 'zot-studio-test', 'update'); // the test folder, never the real one

// The fake releases: "latest.yml" (newest stable), "beta/latest.yml" (the beta pointer) and "v<version>/<installer>",
// plus switches for 404, redirects and a changed download.
const site = { files: new Map(), down: false, stall: false, slowMs: 0, redirectTo: null, hits: [], onHit: null };
const server = http.createServer((req, res) => {
  let name = decodeURIComponent(req.url.slice(1));
  site.hits.push(name);
  if (site.onHit) site.onHit(name);
  // Like GitHub: a release download answers 302 with the address of the file on its download host.
  if (name.startsWith('dl/')) name = name.slice(3);
  else if (site.redirectTo) { res.writeHead(302, { Location: site.redirectTo + name }); return res.end(); }
  const f = site.files.get(name);
  if (f && site.stall && name.endsWith('.exe')) { res.writeHead(200, { 'Content-Length': f.length }); res.write(f.subarray(0, 5)); return; }
  if (!f) { res.writeHead(404); return res.end('Not Found'); }
  // A slow installer: half now, the rest after site.slowMs.
  if (site.slowMs && name.endsWith('.exe')) {
    res.writeHead(200, { 'Content-Length': f.length }); res.write(f.subarray(0, 5));
    return void setTimeout(() => res.end(f.subarray(5)), site.slowMs);
  }
  res.writeHead(200, { 'Content-Length': f.length }); res.end(f);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
process.env.ZOT_STUDIO_UPDATE_URL = BASE;

const emitted = [];
const audits = [];
let busy = { runs: 0, servers: 0 }, idle = 0;
const prefs = {}; // Studio settings (update.channel); unset = stable
const settings = { get: (k, fb) => (k in prefs ? prefs[k] : fb), set: (k, v) => { prefs[k] = v; } };
let appVersion = '1.0.0';
const ctx = { testing: true, packaged: false, emit: (c, p) => emitted.push([c, p]), audit: (a, d) => audits.push([a, d]), log() {}, appVersion: () => appVersion, busy: async () => busy, idleSeconds: () => idle, settings };
U._setCtx(ctx);

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { U._reset(); emitted.length = 0; await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

// A stable release replaces everything served; a beta adds its pointer and installer next to it.
function publish(version, body, o = {}) { site.files.clear(); return release('latest.yml', version, body, o); }
const publishBeta = (version, body, o = {}) => release('beta/latest.yml', version, body, o);
function release(yml, version, body, o) {
  const name = o.name || `Zot-Studio-Setup-${version}.exe`;
  const buf = Buffer.from(body);
  if (!o.noExe) site.files.set(`v${version}/${name}`, o.serve ? Buffer.from(o.serve) : buf);
  const sha = crypto.createHash('sha512').update(buf).digest('base64');
  const signed = { version: o.signVersion || version, path: o.path || name, sha512: sha };
  const sigLine = o.unsigned ? '' : `zsSignature: ${o.sig || SIG.sign(signed, o.key || testKey)}\n`;
  site.files.set(yml, Buffer.from(o.yml || `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${buf.length}\npath: ${o.path || name}\nsha512: ${sha}\nreleaseDate: '2026-12-07T10:00:00.000Z'\n${sigLine}`));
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
  eq(site.hits, ['latest.yml', 'dl/latest.yml', 'v1.0.5/Zot-Studio-Setup-1.0.5.exe', 'dl/v1.0.5/Zot-Studio-Setup-1.0.5.exe'], 'hops');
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
const sleep = (ms) => new Promise(res => setTimeout(res, ms));
await test('U-bk1 the update is ready only after its backup: one backup with the new version, nothing can install before', async () => {
  const asked = [];
  let finish = null;
  ctx.backupForUpdate = (v) => { asked.push(v); return new Promise(r => { finish = r; }); };
  try {
    publish('2.1.0', 'installer with a backup');
    await U.check();
    for (let i = 0; i < 300 && !asked.length; i++) await sleep(10);
    eq(asked, ['2.1.0'], 'asked once with the new version');
    let s = await U.check(); // a check while the backup runs starts nothing new
    ok(!s.ready && s.backingUp && !s.downloading, 'not ready while the backup runs: ' + JSON.stringify(s));
    eq(asked, ['2.1.0'], 'not again on the next check');
    ok(!emitted.some(e => e[0] === 'update:ready'), 'no update:ready (no Restart now banner) while the backup runs');
    const i = await U.installNow({ why: 'button' });
    ok(!i.ok, 'Restart now cannot start the installer before the backup: ' + JSON.stringify(i));
    busy = { runs: 0, servers: 0 }; idle = 999;
    let t = await U.idleTick();
    eq(t.waiting, 'nothing to install', 'idle install waits for the backup');
    finish({ ok: true, folder: 'x' }); finish = null;
    s = await U.waitDownload();
    ok(s.ready && s.readyVersion === '2.1.0' && !s.backingUp, JSON.stringify(s));
    ok(emitted.some(e => e[0] === 'update:ready'), 'update:ready once the backup is done');
    t = await U.idleTick();
    ok(t.ok && t.testing && t.why === 'idle' && t.version === '2.1.0', JSON.stringify(t));
  } finally { if (finish) finish({ ok: true }); delete ctx.backupForUpdate; idle = 0; }
});
await test('U-bk2 a backup that fails, rejects, throws or cannot reach its folder still leads to ready, after it settled', async () => {
  const logs = [];
  const oldLog = ctx.log, oldEmit = ctx.emit;
  ctx.log = (...a) => logs.push(a.join(' '));
  let loggedBeforeReady = null;
  ctx.emit = (c, p) => {
    if (c === 'update:ready') loggedBeforeReady = logs.some(l => /backup before the update/.test(l));
    emitted.push([c, p]);
  };
  try {
    const kinds = [['returns ok:false', async () => { await sleep(50); return { ok: false, error: 'disk full' }; }],
      ['unreachable folder', async () => ({ ok: false, unreachable: true, error: 'The backup folder cannot be reached' })],
      ['rejects', async () => { throw new Error('boom'); }], ['throws at once', () => { throw new Error('sync boom'); }]];
    for (const [what, fn] of kinds) {
      U._reset(); emitted.length = 0; logs.length = 0; loggedBeforeReady = null;
      ctx.backupForUpdate = fn;
      publish('2.2.0', 'installer ' + what);
      await U.check();
      const r = await U.waitDownload();
      ok(r.ready && r.readyVersion === '2.2.0', what + ': ready ' + JSON.stringify(r));
      ok(emitted.some(e => e[0] === 'update:ready'), what + ': update:ready emitted');
      eq(loggedBeforeReady, true, what + ': the failure was known before update:ready');
      const i = await U.installNow({ why: 'button' });
      ok(i.ok && i.testing && i.version === '2.2.0', what + ': installNow works ' + JSON.stringify(i));
      busy = { runs: 0, servers: 0 }; idle = 999;
      const t = await U.idleTick();
      ok(t.ok && t.why === 'idle', what + ': idle install is not held up ' + JSON.stringify(t));
    }
  } finally { ctx.log = oldLog; ctx.emit = oldEmit; delete ctx.backupForUpdate; idle = 0; }
});
await test('U-bk3 a backup that hangs holds the update up for 30 minutes at most', async () => {
  eq(U.BACKUP_WAIT_MS, 30 * 60 * 1000, 'the limit');
  let finish = null;
  ctx.backupForUpdate = () => new Promise(r => { finish = r; });
  process.env.ZOT_STUDIO_UPDATE_BACKUP_MS = '400';
  try {
    publish('2.3.0', 'installer with a hanging backup');
    await U.check();
    await sleep(150);
    let s = await U.check();
    ok(!s.ready && s.backingUp, 'not ready while the backup is young: ' + JSON.stringify(s));
    s = await U.waitDownload();
    ok(s.ready && s.readyVersion === '2.3.0' && !s.backingUp, 'ready after the limit: ' + JSON.stringify(s));
    ok(emitted.some(e => e[0] === 'update:ready'), 'update:ready after the limit');
    busy = { runs: 0, servers: 0 }; idle = 999;
    const t = await U.idleTick();
    ok(t.ok && t.testing && t.why === 'idle' && t.version === '2.3.0', 'installs: ' + JSON.stringify(t));
  } finally { delete process.env.ZOT_STUDIO_UPDATE_BACKUP_MS; if (finish) finish({ ok: true }); delete ctx.backupForUpdate; idle = 0; }
});

// Beta channel (Decision 6): a beta is a signed pre-release; the fixed release "channel-beta" holds the signed latest.yml
// of the newest beta. On the beta channel Studio reads both files and takes the higher version.
const exeHits = () => site.hits.filter(h => h.endsWith('.exe'));
await test('U-beta1 pre-release versions are ordered by semver rules', async () => {
  eq([U.cmpVersion('1.5.0-beta.10', '1.5.0-beta.2'), U.cmpVersion('1.5.0', '1.5.0-beta.9'), U.cmpVersion('1.5.0-beta.1', '1.3.9'),
    U.cmpVersion('1.5.0-beta.2', '1.5.0-beta.10'), U.cmpVersion('1.5.0-alpha.9', '1.5.0-beta.1'), U.cmpVersion('1.5.0-beta', '1.5.0-beta.1'),
    U.cmpVersion('1.5.0-beta.1', '1.5.0-beta.1'), U.cmpVersion('1.5.0-beta.x', '1.5.0-beta.3')], [1, 1, 1, -1, -1, -1, 0, 1]);
});
await test('U-beta2 channel stable: only the stable file is requested and a higher beta is never offered', async () => {
  for (const ch of [undefined, 'stable']) {
    U._reset(); emitted.length = 0; fs.rmSync(UPD, { recursive: true, force: true });
    if (ch) prefs['update.channel'] = ch; else delete prefs['update.channel'];
    publish('1.3.3', 'stable 1.3.3'); publishBeta('1.5.0-beta.1', 'beta 1.5.0-beta.1');
    site.hits.length = 0;
    let r = await U.check();
    ok(r.ok && r.available && r.latest === '1.3.3' && r.from === 'stable' && r.channel === 'stable', String(ch) + ' ' + JSON.stringify(r));
    r = await U.waitDownload();
    ok(r.ready && r.readyVersion === '1.3.3', JSON.stringify(r));
    eq(site.hits, ['latest.yml', 'v1.3.3/Zot-Studio-Setup-1.3.3.exe'], String(ch) + ': requests');
  }
  delete prefs['update.channel'];
});
await test('U-beta3 channel beta, pointer missing, unsigned or wrongly signed: the stable release is offered as on stable', async () => {
  const pick = (r) => ({ ok: r.ok, latest: r.latest, available: r.available, from: r.from, ready: r.ready, readyVersion: r.readyVersion });
  prefs['update.channel'] = 'stable';
  publish('1.3.3', 'stable 1.3.3'); await U.check(); const want = pick(await U.waitDownload());
  prefs['update.channel'] = 'beta';
  try {
    for (const [what, o] of [['404', null], ['unsigned', { unsigned: true }], ['another key', { key: otherKey }], ['garbage', { yml: 'not a latest.yml' }], ['too large', { yml: 'x'.repeat(70 * 1024) }]]) {
      U._reset(); emitted.length = 0; fs.rmSync(UPD, { recursive: true, force: true });
      publish('1.3.3', 'stable 1.3.3');
      if (o) publishBeta('1.5.0-beta.1', 'beta 1.5.0-beta.1', o);
      site.hits.length = 0;
      const r = await U.check();
      ok(r.channel === 'beta', what + ': channel ' + JSON.stringify(r));
      eq(pick(await U.waitDownload()), want, what);
      ok(site.hits.includes('beta/latest.yml'), what + ': the pointer was asked');
      eq(exeHits(), ['v1.3.3/Zot-Studio-Setup-1.3.3.exe'], what + ': only the stable installer');
    }
  } finally { delete prefs['update.channel']; }
});
await test('U-beta4 channel beta, stable 1.5.0 and pointer 1.5.0-beta.3: 1.5.0 is offered, from stable', async () => {
  prefs['update.channel'] = 'beta';
  try {
    publish('1.5.0', 'stable 1.5.0'); publishBeta('1.5.0-beta.3', 'beta 3');
    site.hits.length = 0;
    const r = await U.check();
    ok(r.ok && r.available && r.latest === '1.5.0' && r.from === 'stable' && r.channel === 'beta', JSON.stringify(r));
    const d = await U.waitDownload();
    ok(d.ready && d.readyVersion === '1.5.0', JSON.stringify(d));
    eq(exeHits(), ['v1.5.0/Zot-Studio-Setup-1.5.0.exe'], 'installer');
  } finally { delete prefs['update.channel']; }
});
await test('U-beta5 channel beta, stable 1.3.3 and pointer 1.5.0-beta.1: the beta is offered and comes from its own release', async () => {
  prefs['update.channel'] = 'beta';
  try {
    publish('1.3.3', 'stable 1.3.3'); const b = publishBeta('1.5.0-beta.1', 'beta 1.5.0-beta.1');
    site.hits.length = 0;
    const r = await U.check();
    ok(r.ok && r.available && r.latest === '1.5.0-beta.1' && r.from === 'beta' && r.channel === 'beta', JSON.stringify(r));
    const d = await U.waitDownload();
    ok(d.ready && d.readyVersion === '1.5.0-beta.1', JSON.stringify(d));
    eq(exeHits(), ['v1.5.0-beta.1/Zot-Studio-Setup-1.5.0-beta.1.exe'], 'installer path');
    const file = path.join(UPD, b.name);
    ok(fs.existsSync(file) && crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64') === b.sha, 'the checked beta installer is on disk');
    const i = await U.installNow({ why: 'button' });
    ok(i.ok && i.testing && i.version === '1.5.0-beta.1', JSON.stringify(i));
  } finally { delete prefs['update.channel']; }
});
await test('U-beta6 a beta with channel stable and an older stable release: nothing is offered (never a downgrade)', async () => {
  appVersion = '1.5.0-beta.2'; prefs['update.channel'] = 'stable';
  try {
    publish('1.3.3', 'stable 1.3.3'); publishBeta('1.5.0-beta.1', 'older beta');
    site.hits.length = 0;
    const r = await U.check();
    ok(r.ok && !r.available && r.current === '1.5.0-beta.2' && r.latest === '1.3.3', JSON.stringify(r));
    await U.waitDownload();
    eq(exeHits(), [], 'nothing downloaded'); eq(emitted, [], 'nothing announced');
    prefs['update.channel'] = 'beta';
    const b = await U.check();
    ok(b.ok && !b.available && b.latest === '1.5.0-beta.1', 'an older beta is not offered either: ' + JSON.stringify(b));
  } finally { appVersion = '1.0.0'; delete prefs['update.channel']; }
});
await test('U-beta7 changing the channel setting runs one check at once; other settings do not', async () => {
  const checked = () => emitted.filter(e => e[0] === 'update:checked');
  const waitChecked = async (n) => { for (let i = 0; i < 100 && checked().length < n; i++) await new Promise(res => setTimeout(res, 30)); };
  publish('1.0.0', 'same as running'); publishBeta('1.0.0-beta.5', 'older beta');
  site.hits.length = 0;
  let r = await Z.studioSet({ patch: { 'update.channel': 'beta' } }, { settings });
  ok(r.ok && r.settings['update.channel'] === 'beta', JSON.stringify(r).slice(0, 200));
  await waitChecked(1); await new Promise(res => setTimeout(res, 300));
  eq(site.hits, ['latest.yml', 'beta/latest.yml'], 'one check with both files');
  eq(checked().map(e => e[1].channel), ['beta'], 'update:checked');
  eq(U.checkEvery(), 5 * 60 * 1000, 'beta: every 5 minutes');
  site.hits.length = 0;
  r = await Z.studioSet({ patch: { 'update.channel': 'stable' } }, { settings });
  await waitChecked(2); await new Promise(res => setTimeout(res, 300));
  eq(site.hits, ['latest.yml'], 'back on stable: no pointer request');
  eq(U.checkEvery(), 30 * 60 * 1000, 'stable: every 30 minutes');
  site.hits.length = 0;
  await Z.studioSet({ patch: { 'quality.seo': false } }, { settings });
  await new Promise(res => setTimeout(res, 300));
  eq(site.hits, [], 'another setting starts no check');
  eq(checked().length, 2, 'two checks in all');
  r = await Z.studioSet({ patch: { 'update.channel': 'nightly' } }, { settings });
  ok(!r.ok && prefs['update.channel'] === 'stable', 'only stable or beta: ' + JSON.stringify(r));
  delete prefs['update.channel']; delete prefs['quality.seo'];
});
await test('U-beta8 a beta download that finishes after the switch back to Stable is dropped, deleted and never installs', async () => {
  const sleep = (ms) => new Promise(res => setTimeout(res, ms));
  fs.rmSync(UPD, { recursive: true, force: true });
  prefs['update.channel'] = 'beta';
  try {
    publish('1.3.3', 'stable 1.3.3'); const b = publishBeta('1.5.0-beta.1', 'a slow beta installer');
    site.slowMs = 700;
    const r = await U.check();
    ok(r.available && r.from === 'beta' && r.downloading, JSON.stringify(r));
    await sleep(100);
    // The person switches back while the beta still downloads; the check at once cannot start the stable download yet.
    await Z.studioSet({ patch: { 'update.channel': 'stable' } }, { settings });
    let s = null;
    for (let i = 0; i < 200; i++) { s = await U.waitDownload(); if (s.ready && !s.downloading) break; await sleep(20); }
    ok(s.ready && s.readyVersion === '1.3.3', 'the stable release is downloaded instead: ' + JSON.stringify(s));
    ok(!emitted.some(e => e[0] === 'update:ready' && e[1].version === '1.5.0-beta.1'), 'no ready event for the beta');
    ok(!fs.existsSync(path.join(UPD, b.name)) && !fs.existsSync(path.join(UPD, b.name + '.part')), 'the dropped beta installer is deleted');
    const i = await U.installNow({ why: 'button' });
    ok(i.ok && i.version === '1.3.3', 'only the stable release can install: ' + JSON.stringify(i));
    // Without the check at once (setting changed, no new answer yet): the beta is dropped as well.
    U._reset(); emitted.length = 0; fs.rmSync(UPD, { recursive: true, force: true });
    prefs['update.channel'] = 'beta';
    await U.check();
    prefs['update.channel'] = 'stable';
    for (let k = 0; k < 200; k++) { s = await U.waitDownload(); if (!s.downloading) break; await sleep(20); }
    ok(!(s.ready && s.readyVersion === '1.5.0-beta.1'), 'not ready as beta: ' + JSON.stringify(s));
    ok(!fs.existsSync(path.join(UPD, b.name)), 'deleted again');
    eq(U.atExit(), null, 'nothing runs at exit');
  } finally { site.slowMs = 0; delete prefs['update.channel']; }
});
await test('U-beta9 a ready beta is dropped once the channel is Stable, whatever the stable check answers', async () => {
  fs.rmSync(UPD, { recursive: true, force: true });
  prefs['update.channel'] = 'beta';
  try {
    publish('1.3.3', 'stable 1.3.3'); const b = publishBeta('1.5.0-beta.1', 'beta to drop');
    await U.check();
    let s = await U.waitDownload();
    ok(s.ready && s.readyVersion === '1.5.0-beta.1', JSON.stringify(s));
    prefs['update.channel'] = 'stable';
    site.files.delete('latest.yml'); // the stable check fails
    const r = await U.check();
    ok(!r.ok && !r.ready, 'the failed check leaves nothing ready: ' + JSON.stringify(r));
    ok(!fs.existsSync(path.join(UPD, b.name)), 'the beta installer is deleted');
    const i = await U.installNow({ why: 'button' });
    ok(!i.ok, 'nothing installs: ' + JSON.stringify(i));
    busy = { runs: 0, servers: 0 }; idle = 999;
    eq((await U.idleTick()).waiting, 'nothing to install', 'idle install has nothing');
    // A check that started on Beta and ends after the switch never announces the beta.
    U._reset(); emitted.length = 0; fs.rmSync(UPD, { recursive: true, force: true });
    prefs['update.channel'] = 'beta';
    publish('1.0.0', 'same as running'); publishBeta('1.5.0-beta.1', 'beta to drop');
    site.onHit = (n) => { if (n === 'beta/latest.yml') prefs['update.channel'] = 'stable'; };
    site.hits.length = 0;
    const late = await U.check();
    site.onHit = null;
    await U.waitDownload();
    ok(!late.available || late.latest !== '1.5.0-beta.1', 'not offered: ' + JSON.stringify(late));
    eq(emitted.filter(e => e[0] === 'update:available'), [], 'no update:available for the beta');
    eq(exeHits(), [], 'nothing downloaded');
  } finally { site.onHit = null; idle = 0; delete prefs['update.channel']; }
});
await test('U-throw a download that throws (folder cannot be made) ends as an error, and the next check downloads again', async () => {
  fs.rmSync(UPD, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(UPD), { recursive: true });
  fs.writeFileSync(UPD, 'a file where the update folder should be'); // mkdir throws, as when a virus scanner holds it
  try {
    publish('1.3.3', 'stable 1.3.3');
    await U.check();
    let s;
    try { s = await U.waitDownload(); } catch (e) { throw new Error('the download threw out of the job: ' + e.message); }
    ok(!s.downloading && !s.ready, 'not stuck in Downloading: ' + JSON.stringify(s));
    ok(/download stopped/i.test(s.downloadError || ''), 'the error is shown: ' + s.downloadError);
    fs.rmSync(UPD, { force: true });
    await U.check();
    s = await U.waitDownload();
    ok(s.ready && s.readyVersion === '1.3.3', 'the next check downloads it: ' + JSON.stringify(s));
  } finally { try { if (fs.statSync(UPD).isFile()) fs.rmSync(UPD, { force: true }); } catch { /* gone */ } }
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
