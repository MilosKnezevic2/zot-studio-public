'use strict';
// Automatic updates from GitHub Releases of the public repository.
// tools\release.bat builds the installer and uploads it with its latest.yml (written by electron-builder) as a release.
// Studio reads latest.yml from the newest release every few minutes. A newer version is downloaded in the background
// and checked against the SHA-512 in latest.yml, which must be signed with the release key (update-sig.cjs). It installs itself silently when Studio is idle (no task, no dev
// server, nobody at the computer for a few minutes) and starts again, or when Studio is closed, or when the person
// presses "Restart now". Nothing runs that did not pass the check, and only a packaged Studio updates itself.

const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const sig = require('./update-sig.cjs');

const REPO = 'MilosKnezevic2/zot-studio-public';
const CHECK_EVERY_MS = 5 * 60 * 1000;
const FIRST_CHECK_MS = 20 * 1000;
const IDLE_POLL_MS = 30 * 1000;
const IDLE_NEEDED_S = 180;
const MAX_YML = 64 * 1024;
const MAX_EXE = 1024 * 1024 * 1024;
const YML_TIMEOUT_MS = 20 * 1000;
const STALL = 60 * 1000;
// Tests may shorten the stall limit; nothing else can.
const stallMs = () => (ctx && ctx.testing && +process.env.ZOT_STUDIO_UPDATE_STALL_MS) || STALL;
// Release files are served by github.com, which redirects to its download host.
const GITHUB_HOSTS = /^(github\.com|([a-z0-9-]+\.)*githubusercontent\.com)$/i;

let ctx = null;
let checkTimer = null;
let idleTimer = null;
let last = null;        // last answer of check()
let ready = null;       // { version, file, name, sha512 } once a checked installer is on disk
let downloading = null; // the running download (a promise), one at a time
let atExitRun = null;   // { file, args } to start after Studio has shut down

const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);
const now = () => new Date().toISOString();

// "1.2.10" > "1.2.9"; a pre-release ("1.3.0-beta.1") counts as lower than the release it leads to.
function cmpVersion(a, b) {
  const parse = (v) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v || '').trim());
    return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null;
  };
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1;
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : -1;
}

// The few top-level fields of electron-builder's latest.yml that are needed. Not a YAML parser.
function parseLatest(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^(version|path|sha512|releaseDate|zsSignature):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function currentVersion() {
  try { return ctx && typeof ctx.appVersion === 'function' ? ctx.appVersion() : require('../../package.json').version; } catch { return '0.0.0'; }
}
const testing = () => !!(ctx && ctx.testing);
// Tests point Studio at a local server instead of GitHub; nothing else can change where updates come from.
function testBase() {
  const t = process.env.ZOT_STUDIO_UPDATE_URL || '';
  return testing() && /^http:\/\/127\.0\.0\.1:\d{2,5}\/$/.test(t) ? t : '';
}
// The release key's public half. Tests sign their fake releases with a throwaway key; only they may swap it.
function publicKey() {
  const t = process.env.ZOT_STUDIO_UPDATE_PUBKEY || '';
  return testing() && t ? t : sig.PUBLIC_KEY;
}
function baseUrl() { return testBase() || `https://github.com/${REPO}/releases/latest/download/`; }
// Updates run in a packaged Studio. From source (npm start) there is no installed copy to replace.
function enabled() { return !!(ctx && (ctx.packaged || (testing() && testBase()))); }
function hostOk(u) {
  try {
    const x = new URL(u);
    if (testBase()) return x.protocol === 'http:' && x.hostname === '127.0.0.1';
    return x.protocol === 'https:' && GITHUB_HOSTS.test(x.hostname);
  } catch { return false; }
}
// Every address is checked BEFORE anything is requested from it, the first one and every redirect.
// A response is { status, length, stream } with a Node stream as the body.
const UA = 'Zot-Studio-Updater';
const MAX_HOPS = 6;
const BAD_HOST = 'the download was redirected to an unexpected address';
function electronNet() {
  try { const { net } = require('electron'); return net && typeof net.request === 'function' ? net : null; } catch { return null; }
}
// In Studio: Electron's net.request, which uses the system proxy (company networks). Its net.fetch cannot hand back
// a redirect for checking (it cancels it), so the redirect event is used: followed only to an expected host.
function getElectron(net, url, signal) {
  return new Promise((resolve, reject) => {
    if (!hostOk(url)) return reject(new Error(BAD_HOST));
    let hops = 0, why = null;
    const req = net.request({ url, redirect: 'manual', useSessionCookies: false, cache: 'no-store' });
    req.setHeader('User-Agent', UA);
    const stop = (e) => { why = why || e; try { req.abort(); } catch { /* done */ } };
    if (signal) { if (signal.aborted) return reject(new Error('aborted')); signal.addEventListener('abort', () => stop(new Error('aborted')), { once: true }); }
    req.on('redirect', (_status, _method, to) => {
      if (++hops > MAX_HOPS) return stop(new Error('too many redirects'));
      if (!hostOk(to)) return stop(new Error(BAD_HOST));
      req.followRedirect();
    });
    req.on('response', (res) => {
      const h = res.headers || {};
      const len = Array.isArray(h['content-length']) ? h['content-length'][0] : h['content-length'];
      resolve({ status: res.statusCode, length: +(len || 0), stream: res, abort: () => stop(new Error('aborted')) });
    });
    req.on('abort', () => reject(why || new Error('aborted')));
    req.on('error', (e) => reject(why || e));
    req.end();
  });
}
// In unit tests (plain Node): fetch with manual redirects.
async function getFetch(url, signal) {
  let u = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!hostOk(u)) throw new Error(BAD_HOST);
    const res = await fetch(u, { signal, redirect: 'manual', cache: 'no-store', headers: { 'User-Agent': UA } });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`GitHub answered ${res.status} without an address`);
      try { await res.arrayBuffer(); } catch { /* body of a redirect */ }
      u = new URL(loc, u).href;
      continue;
    }
    return { status: res.status, length: +(res.headers.get('content-length') || 0), stream: res.body ? Readable.fromWeb(res.body) : Readable.from([]), abort: () => {} };
  }
  throw new Error('too many redirects');
}
function get(url, signal) { const net = electronNet(); return net ? getElectron(net, url, signal) : getFetch(url, signal); }
function readText(res, max) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    res.stream.on('data', (d) => { n += d.length; if (n > max) { res.abort(); reject(new Error('too large')); return; } parts.push(Buffer.from(d)); });
    res.stream.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    res.stream.on('error', reject);
  });
}
const drain = (res) => { try { res.stream.resume(); } catch { /* gone */ } };

async function readRelease() {
  if (!enabled()) return fail('Updates are off when Studio runs from source.', { off: true });
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), YML_TIMEOUT_MS);
  let text;
  try {
    const res = await get(baseUrl() + 'latest.yml', ac.signal);
    if (res.status === 404) { drain(res); return fail('No release has been published yet.', { empty: true }); }
    if (res.status !== 200) { drain(res); return fail(`GitHub answered ${res.status} for the newest release.`, { offline: true }); }
    if (res.length > MAX_YML) { res.abort(); return fail('latest.yml of the newest release is too large.'); }
    try { text = await readText(res, MAX_YML); } catch (e) { if (/too large/.test(errText(e))) return fail('latest.yml of the newest release is too large.'); throw e; }
  } catch (e) {
    return fail('GitHub could not be reached: ' + (ac.signal.aborted ? 'no answer in 20 s' : errText(e)), { offline: true });
  } finally { clearTimeout(t); }
  const r = parseLatest(text);
  if (!r.version || !r.path || !r.sha512) return fail('latest.yml of the newest release is incomplete.');
  // Only a plain installer file name of the same release: never a path or another address.
  if (r.path !== path.basename(r.path) || !/^[\w.-]+\.exe$/i.test(r.path)) return fail('latest.yml names an installer that is not part of the release.');
  // Signed with the release key, or nothing is downloaded: GitHub alone (or whoever controls the account) is not enough.
  if (!sig.verify(r, r[sig.FIELD], publicKey())) return fail(r[sig.FIELD] ? 'The newest release is not signed with the Zot Studio release key. It is ignored.' : 'The newest release has no signature. It is ignored.', { unsigned: true });
  return { ok: true, version: r.version, name: r.path, sha512: r.sha512, releaseDate: r.releaseDate || null };
}

// Tests use their own folder: the real Studio's downloaded update is never touched by a test.
const updDir = () => path.join(os.tmpdir(), ...(testing() ? ['zot-studio-test', 'update'] : ['zot-studio-update']));
function sha512Of(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512');
    fs.createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('base64')));
  });
}
async function removeOthers(keep) {
  let names = [];
  try { names = await fsp.readdir(updDir()); } catch { return; }
  for (const n of names) if (n !== keep) { try { await fsp.rm(path.join(updDir(), n), { force: true, recursive: true }); } catch { /* in use */ } }
}

// Downloads the installer next to a .part file, hashing while it streams. Only a file whose SHA-512 matches latest.yml
// gets its real name; anything else is deleted.
async function download(rel) {
  await fsp.mkdir(updDir(), { recursive: true });
  const file = path.join(updDir(), rel.name);
  try { if ((await sha512Of(file)) === rel.sha512) return { ok: true, file, reused: true }; } catch { /* not there yet */ }
  const part = file + '.part';
  const ac = new AbortController();
  let stall = setTimeout(() => ac.abort(), stallMs());
  const h = crypto.createHash('sha512');
  let size = 0;
  let out = null;
  try {
    const res = await get(baseUrl() + encodeURIComponent(rel.name), ac.signal);
    if (res.status !== 200) { drain(res); return fail(`The installer could not be downloaded (GitHub answered ${res.status}).`); }
    if (res.length > MAX_EXE) { res.abort(); return fail('The installer of the newest release is too large.'); }
    out = fs.createWriteStream(part);
    await new Promise((resolve, reject) => {
      const src = res.stream;
      // A stall (no data for 60 s) or a cut connection always ends the wait, whichever way the stream reports it.
      ac.signal.addEventListener('abort', () => { res.abort(); reject(new Error('aborted')); }, { once: true });
      src.on('aborted', () => reject(new Error('the connection was cut')));
      src.on('data', (d) => {
        size += d.length;
        clearTimeout(stall); stall = setTimeout(() => ac.abort(), stallMs());
        if (size > MAX_EXE) { res.abort(); reject(new Error('the installer is too large')); return; }
        h.update(d);
        if (!out.write(d)) { src.pause(); out.once('drain', () => src.resume()); }
      });
      src.on('error', reject);
      out.on('error', reject);
      src.on('end', () => out.end(resolve));
    });
  } catch (e) {
    if (out) await new Promise(r => { out.once('close', r); out.destroy(); setTimeout(r, 2000); });
    try { await fsp.rm(part, { force: true }); } catch { /* gone */ }
    return fail('The download stopped: ' + (ac.signal.aborted ? 'no data for 60 s' : errText(e)));
  } finally { clearTimeout(stall); }
  if (h.digest('base64') !== rel.sha512) {
    try { await fsp.rm(part, { force: true }); } catch { /* gone */ }
    return fail('The downloaded installer does not match latest.yml (SHA-512 differs). It was deleted.', { mismatch: true });
  }
  await fsp.rm(file, { force: true });
  await fsp.rename(part, file);
  return { ok: true, file };
}

function snapshot(extra) {
  last = { ...(last || {}), ...extra, ready: !!ready, readyVersion: ready ? ready.version : null, downloading: !!downloading };
  return last;
}

async function check() {
  const cur = currentVersion();
  const rel = await readRelease();
  if (!rel.ok) { last = null; return snapshot({ ...rel, current: cur, checkedAt: now() }); }
  const c = cmpVersion(rel.version, cur);
  if (ready && ready.version !== rel.version) ready = null; // an even newer release replaced the one on disk
  const keepErr = last && last.latest === rel.version ? last.downloadError : undefined;
  last = { ok: true, current: cur, latest: rel.version, available: c === 1, releaseDate: rel.releaseDate, checkedAt: now(), source: testBase() ? 'test' : REPO, downloadError: keepErr };
  const res = snapshot({});
  if (c === 1 && !ready && !downloading) {
    if (ctx) ctx.emit('update:available', { version: rel.version });
    downloading = (async () => {
      const d = await download(rel);
      downloading = null;
      if (!d.ok) { snapshot({ downloadError: d.error }); if (ctx && ctx.log) ctx.log('update download failed', d.error); return d; }
      ready = { version: rel.version, file: d.file, name: rel.name, sha512: rel.sha512 };
      removeOthers(rel.name).catch(() => {});
      snapshot({ downloadError: undefined });
      if (ctx) ctx.emit('update:ready', { version: rel.version });
      if (ctx && ctx.audit) ctx.audit('update.downloaded', { version: rel.version });
      return d;
    })();
    return snapshot({});
  }
  return res;
}
// For the UI and tests: the running download, if any.
async function waitDownload() { if (downloading) await downloading; return snapshot({}); }

// The installer is checked once more right before it starts: what runs is exactly what passed the check.
async function verifyReady() {
  if (!ready) return fail('No update has been downloaded yet.');
  let sum;
  try { sum = await sha512Of(ready.file); } catch { ready = null; return fail('The downloaded update is gone. It is downloaded again at the next check.'); }
  if (sum !== ready.sha512) { try { await fsp.rm(ready.file, { force: true }); } catch { /* gone */ } ready = null; return fail('The downloaded update was changed on disk. It was deleted and is downloaded again.', { mismatch: true }); }
  return { ok: true };
}

// relaunch: Studio starts again after the silent install. Without it (Studio is closing anyway) it stays closed.
async function installNow(o = {}) {
  const v = await verifyReady();
  if (!v.ok) return v;
  const args = o.relaunch === false ? ['/S'] : ['/S', '--force-run'];
  if (ctx && ctx.audit) ctx.audit('update.install', { version: ready.version, why: o.why || 'button' });
  if (testing()) return { ok: true, started: false, testing: true, version: ready.version, file: ready.file, args, why: o.why || 'button' };
  atExitRun = { file: ready.file, args };
  if (ctx) ctx.emit('update:installing', { version: ready.version });
  // A normal quit first (runs and dev servers stop, state and drafts are saved); atExit() then starts the installer.
  if (ctx && typeof ctx.quit === 'function') setTimeout(() => ctx.quit(), 300);
  return { ok: true, started: true, version: ready.version };
}

// Called by the main process as the very last step of a quit. A downloaded update installs silently on close.
function atExit() {
  if (testing()) return null;
  const run = atExitRun || (ready && enabled() ? { file: ready.file, args: ['/S'] } : null);
  if (!run) return null;
  try { spawn(run.file, run.args, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch (e) { if (ctx && ctx.log) ctx.log('update installer could not start', e); return null; }
  return run;
}

// Idle: nothing running in Studio and nobody used the computer for a few minutes.
async function idleTick() {
  if (!ready || atExitRun) return { ok: true, waiting: !ready ? 'nothing to install' : 'already installing' };
  let busy = { runs: 0, servers: 0 };
  try { busy = (ctx && typeof ctx.busy === 'function') ? await ctx.busy() : busy; } catch { return { ok: true, waiting: 'busy unknown' }; }
  let idle = 0;
  try { idle = ctx && typeof ctx.idleSeconds === 'function' ? ctx.idleSeconds() : 0; } catch { idle = 0; }
  if (busy.runs > 0) return { ok: true, waiting: 'a task is running' };
  if (busy.servers > 0) return { ok: true, waiting: 'a dev server is running' };
  if (idle < IDLE_NEEDED_S) return { ok: true, waiting: 'the computer is in use' };
  return installNow({ why: 'idle' });
}

function register(handle, c) {
  ctx = c;
  handle('update:check', async () => { try { return await check(); } catch (e) { return fail('Could not check for updates: ' + errText(e)); } });
  handle('update:last', async () => ({ ok: true, last: last ? snapshot({}) : null, enabled: enabled(), source: testBase() ? 'test' : REPO }));
  handle('update:install', async () => { try { return await installNow({ why: 'button' }); } catch (e) { return fail('The update could not be installed: ' + errText(e)); } });
  if (!enabled()) return;
  if (!c.testing || process.env.ZOT_STUDIO_TEST_UPDATES) {
    setTimeout(() => { check().catch(() => {}); }, c.testing ? 500 : FIRST_CHECK_MS).unref?.();
    checkTimer = setInterval(() => { check().catch(() => {}); }, CHECK_EVERY_MS);
    if (checkTimer.unref) checkTimer.unref();
    if (!c.testing) {
      idleTimer = setInterval(() => { idleTick().catch(() => {}); }, IDLE_POLL_MS);
      if (idleTimer.unref) idleTimer.unref();
    }
  }
}
function dispose() {
  if (checkTimer) clearInterval(checkTimer);
  if (idleTimer) clearInterval(idleTimer);
  checkTimer = idleTimer = null;
}

module.exports = {
  register, dispose, atExit, check, waitDownload, installNow, idleTick, cmpVersion, parseLatest, readRelease, REPO, IDLE_NEEDED_S,
  _setCtx: (c) => { ctx = c; }, _reset: () => { last = null; ready = null; downloading = null; atExitRun = null; },
};
