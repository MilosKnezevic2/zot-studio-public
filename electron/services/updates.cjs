'use strict';
// Automatic updates from GitHub Releases of the public repository.
// tools\release.bat builds the installer and uploads it with its latest.yml (written by electron-builder) as a release.
// Studio reads latest.yml from the newest release (stable channel: every 30 min; beta channel: every 5 min, and also the
// newest beta's latest.yml from the fixed release "channel-beta", the higher version wins; update-feed.cjs reads them).
// A newer version is downloaded in the background and checked against the SHA-512 in latest.yml, which must be signed
// with the release key (update-sig.cjs). It installs itself silently when Studio is idle (no task, no dev
// server, nobody at the computer for a few minutes) and starts again, or when Studio is closed, or when the person
// presses "Restart now". Nothing runs that did not pass the check, and only a packaged Studio updates itself.

const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const sig = require('./update-sig.cjs');
const feed = require('./update-feed.cjs');

const REPO = 'MilosKnezevic2/zot-studio-public';
// Decision 7: how often each channel looks for a new version; a change of channel checks once at once.
const CHECK_STABLE_MS = 30 * 60 * 1000;
const CHECK_BETA_MS = 5 * 60 * 1000;
const FIRST_CHECK_MS = 20 * 1000;
const IDLE_POLL_MS = 30 * 1000;
const IDLE_NEEDED_S = 180;
const MAX_EXE = 1024 * 1024 * 1024;
const STALL = 60 * 1000;
// Decision 4a: the backup before an update settles before the update can install; one that hangs (an unplugged
// network folder) holds it up for 30 minutes at most.
const BACKUP_WAIT_MS = 30 * 60 * 1000;
// Tests may shorten the stall and backup limits; nothing else can.
const stallMs = () => (ctx && ctx.testing && +process.env.ZOT_STUDIO_UPDATE_STALL_MS) || STALL;
const backupWaitMs = () => (ctx && ctx.testing && +process.env.ZOT_STUDIO_UPDATE_BACKUP_MS) || BACKUP_WAIT_MS;

let ctx = null;
let checkTimer = null;  // the next scheduled check (only when register() started the timers)
let timed = false;
let idleTimer = null;
let last = null;        // last answer of check()
let ready = null;       // { version, file, name, sha512, from } once a checked installer is on disk and its backup settled
let downloading = null; // the running download and the backup after it (a promise), one at a time
let atExitRun = null;   // { file, args } to start after Studio has shut down
let backingUp = false;  // the backup before the update (ctx.backupForUpdate) runs; nothing is ready until it settles

const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);
const now = () => new Date().toISOString();

const { cmpVersion, parseLatest } = feed;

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
// Decision 6: the newest stable latest.yml, the beta pointer (a fixed pre-release "channel-beta" holding the signed
// latest.yml of the newest beta) and the installer, always from the release of its own version.
const GH = `https://github.com/${REPO}/releases/`;
const stableUrl = () => (testBase() ? testBase() + 'latest.yml' : GH + 'latest/download/latest.yml');
const betaUrl = () => (testBase() ? testBase() + 'beta/latest.yml' : GH + 'download/channel-beta/latest.yml');
const installerUrl = (rel) => `${testBase() || GH + 'download/'}v${encodeURIComponent(rel.version)}/${encodeURIComponent(rel.name)}`;
// The setting update.channel (zotcfg.cjs): 'beta' or, for anything else, 'stable'.
function channel() { try { return ctx && ctx.settings && ctx.settings.get('update.channel', 'stable') === 'beta' ? 'beta' : 'stable'; } catch { return 'stable'; } }
const checkEvery = () => (channel() === 'beta' ? CHECK_BETA_MS : CHECK_STABLE_MS);
// Updates run in a packaged Studio. From source (npm start) there is no installed copy to replace.
function enabled() { return !!(ctx && (ctx.packaged || (testing() && testBase()))); }
const get = (url, signal) => feed.get(url, signal, !!testBase());

// The release to offer: on stable the stable one; on beta the higher of stable and the beta pointer. A pointer that is
// missing, unsigned or broken never hides the stable release (it is only logged).
async function readRelease() {
  if (!enabled()) return fail('Updates are off when Studio runs from source.', { off: true });
  const o = { local: !!testBase(), publicKey: publicKey() };
  const st = await feed.readLatest(stableUrl(), o);
  if (channel() !== 'beta') return { ...st, from: 'stable' };
  const b = await feed.readLatest(betaUrl(), o);
  if (!b.ok && ctx && ctx.log) ctx.log('beta pointer not used', b.error);
  if (b.ok && (!st.ok || cmpVersion(b.version, st.version) === 1)) return { ...b, from: 'beta' };
  return { ...st, from: 'stable' };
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
    const res = await get(installerUrl(rel), ac.signal);
    if (res.status !== 200) { feed.drain(res); return fail(`The installer could not be downloaded (GitHub answered ${res.status}).`); }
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
  const busy = { downloading: !!downloading && !backingUp, backingUp };
  last = { ...(last || {}), ...extra, ready: !!ready, readyVersion: ready ? ready.version : null, ...busy };
  return last;
}

// The person's data is backed up before the update can install. A failure, a throw or the time limit is only logged.
async function backupFirst(version) {
  if (!ctx || !ctx.backupForUpdate) return;
  const say = (e) => { if (ctx && ctx.log) ctx.log('backup before the update failed', e); };
  backingUp = true;
  let timer = null;
  try {
    const late = { ok: false, error: 'it did not finish within 30 minutes' };
    const limit = new Promise(r => { timer = setTimeout(() => r(late), backupWaitMs()); });
    const b = await Promise.race([(async () => ctx.backupForUpdate(version))(), limit]);
    if (!b || !b.ok) say(b && b.error);
  } catch (e) { say(errText(e)); } finally { clearTimeout(timer); backingUp = false; }
}
// The offer changed meanwhile (the person left the beta channel, or a newer check offers another version).
const stillOffered = (rel) => !(rel.from === 'beta' && channel() !== 'beta') && !(last && last.ok && last.latest !== rel.version);
// A downloaded beta never installs once the channel is Stable, whatever a check answers: it is deleted.
const staleBeta = () => !!(ready && ready.from === 'beta' && channel() !== 'beta');
async function dropStaleBeta() {
  if (!staleBeta()) return;
  const f = ready.file;
  ready = null;
  try { await fsp.rm(f, { force: true }); } catch { /* in use */ }
  if (ctx && ctx.log) ctx.log('downloaded beta dropped, the channel is Stable', path.basename(f));
}

async function check() {
  const cur = currentVersion();
  const ch = channel();
  await dropStaleBeta();
  const rel = await readRelease();
  await dropStaleBeta();
  // A check that started on Beta and ended after the switch to Stable offers nothing; the switch runs its own check.
  if (rel.ok && rel.from === 'beta' && channel() !== 'beta') return fail('The update channel changed during the check.', { stale: true });
  if (!rel.ok) { last = null; return snapshot({ ...rel, current: cur, channel: ch, checkedAt: now() }); }
  const c = cmpVersion(rel.version, cur);
  if (ready && ready.version !== rel.version) ready = null; // an even newer release replaced the one on disk
  const keepErr = last && last.latest === rel.version ? last.downloadError : undefined;
  last = { ok: true, current: cur, latest: rel.version, available: c === 1, channel: ch, from: rel.from, releaseDate: rel.releaseDate, checkedAt: now(), source: testBase() ? 'test' : REPO, downloadError: keepErr };
  const res = snapshot({});
  if (c === 1 && !ready && !downloading) {
    if (ctx) ctx.emit('update:available', { version: rel.version });
    // Only this download is cleared: one left over from an earlier offer never ends a newer one.
    const done = () => { if (downloading === job) downloading = null; };
    // The offer changed while it downloaded or backed up: this installer is deleted and never installs; the current
    // offer is checked again at once.
    const drop = async (d) => {
      done();
      try { await fsp.rm(d.file, { force: true }); } catch { /* in use */ }
      if (ctx && ctx.log) ctx.log('downloaded update dropped, no longer offered', rel.version);
      check().catch(() => {});
      return fail('This version is no longer offered.', { dropped: true });
    };
    const job = (async () => {
      // A throw (the folder cannot be made, a virus scanner holds the file) is an error like any other, never "Downloading" forever.
      const d = await download(rel).catch(e => fail('The download stopped: ' + errText(e)));
      if (!d.ok) {
        done(); snapshot({ downloadError: d.error });
        if (ctx && ctx.log) ctx.log('update download failed', d.error);
        return d;
      }
      if (!stillOffered(rel)) return drop(d);
      // Ready (Restart now, idle install, install on close) only once the backup settled: it is never cut short.
      await backupFirst(rel.version);
      if (!stillOffered(rel)) return drop(d);
      done();
      ready = { version: rel.version, file: d.file, name: rel.name, sha512: rel.sha512, from: rel.from };
      removeOthers(rel.name).catch(() => {});
      snapshot({ downloadError: undefined });
      if (ctx) ctx.emit('update:ready', { version: rel.version });
      if (ctx && ctx.audit) ctx.audit('update.downloaded', { version: rel.version });
      return d;
    })().catch(e => { done(); snapshot({ downloadError: errText(e) }); return fail(errText(e)); });
    downloading = job;
    return snapshot({});
  }
  return res;
}
// The channel setting changed (zotcfg.cjs studioSet): one check at once, then the new channel's interval.
function channelChanged() {
  if (!enabled()) return Promise.resolve(null);
  if (timed) schedule(checkEvery());
  const ch = channel();
  return check().catch(e => fail(errText(e))).then(r => { if (ctx) ctx.emit('update:checked', { channel: ch }); return r; });
}
function schedule(ms) {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => { check().catch(() => {}).finally(() => { if (timed) schedule(checkEvery()); }); }, ms);
  if (checkTimer.unref) checkTimer.unref();
}
// For the UI and tests: the running download, if any.
async function waitDownload() { if (downloading) await downloading; return snapshot({}); }

// The installer is checked once more right before it starts: what runs is exactly what passed the check.
async function verifyReady() {
  await dropStaleBeta();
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
  const run = atExitRun || (ready && enabled() && !staleBeta() ? { file: ready.file, args: ['/S'] } : null);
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
  // Tests only: the request log of the local stand-in for GitHub (tools/tests/upd-server.mjs), read through the same fetch.
  if (testBase()) {
    handle('update:testLog', async () => {
      try {
        const r = await get(testBase() + '__log');
        if (r.status !== 200) { feed.drain(r); return fail(`The test server answered ${r.status}.`); }
        return { ok: true, hits: JSON.parse(await feed.readText(r, 1e6)) };
      } catch (e) { return fail('The test server log could not be read: ' + errText(e)); }
    });
  }
  if (!c.testing || process.env.ZOT_STUDIO_TEST_UPDATES) {
    timed = true;
    schedule(c.testing ? 500 : FIRST_CHECK_MS);
    if (!c.testing) {
      idleTimer = setInterval(() => { idleTick().catch(() => {}); }, IDLE_POLL_MS);
      if (idleTimer.unref) idleTimer.unref();
    }
  }
}
function dispose() {
  timed = false;
  if (checkTimer) clearTimeout(checkTimer);
  if (idleTimer) clearInterval(idleTimer);
  checkTimer = idleTimer = null;
}

module.exports = {
  register, dispose, atExit, check, waitDownload, installNow, idleTick, channelChanged, checkEvery, cmpVersion, parseLatest, readRelease,
  REPO, IDLE_NEEDED_S, BACKUP_WAIT_MS,
  _setCtx: (c) => { ctx = c; }, _reset: () => { last = null; ready = null; downloading = null; atExitRun = null; backingUp = false; },
};
