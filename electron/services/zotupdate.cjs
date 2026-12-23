// @ts-check
// Keeps the zot CLI up to date by itself (owner decision 2026-12-22: the person never has to do or think about it).
// Soon after start and then once a day (also when Studio stays open overnight) it reads the newest release (zot-release.cjs). A newer one is downloaded, checked
// against its SHA-256, unpacked next to zot.exe and tried there: it must report its version and still know the options Studio
// uses, and one made-up chat (zot-probe.cjs) must be readable. It is swapped in (zot-swap.cjs) at a moment when nothing Studio started with zot runs; new starts wait meanwhile.
// When it does not work in its place, the previous zot goes back. `zot update` is not used: it cannot do the last
// three and also pulls the person's zot extensions.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const fsp = fs.promises;
const zcli = require('../zot-cli.cjs');
const { execText } = require('../zot.cjs');
const { cmpVersion } = require('./update-feed.cjs');
const rel = require('./zot-release.cjs');
const sw = require('./zot-swap.cjs');
const { probe, KEEP_ENV } = require('./zot-probe.cjs');

const FIRST_CHECK_MS = 45 * 1000;
// Owner, 2026-12-23: one check a day is enough, also when Studio stays open overnight. The timer only looks whether a new
// day began; a check that did not reach the release (offline) does not count, so the next tick tries again.
const CHECK_MS = 30 * 60 * 1000;
// A version that failed is tried again after an hour: three tries within minutes would give up on a good zot only because
// the computer was busy.
let failWaitMs = 60 * 60 * 1000;
const TRY_TIMEOUT_MS = 15 * 1000;
// A version that failed this often is left alone; the next version starts fresh. More than one try because a computer under
// heavy load can miss the time limit.
const MAX_FAILS = 3;
// What store.cjs, checks.cjs and zotcfg.cjs pass to zot. A zot without one of these would break every chat.
const NEEDED = ['--json', '--show-reasoning', '--session', '--cwd', '--ext', '--tools', '--no-session', '--provider', '--model', '--list-models-json'];

/**
 * @typedef {{ state: 'idle' | 'current' | 'waiting' | 'downloading' | 'error' | 'unsupported', error?: string, version?: string, latest?: string, checkedAt?: string }} Status
 * @typedef {{ version: string, from: string, exe: string, sha: string }} Pending
 */
/** @type {any} */
let ctx = null;
/** @type {Status} */
let status = { state: 'idle' };
/** @type {Pending | null} */
let pending = null;
/** @type {Promise<void> | null} */
let working = null;
/** @type {NodeJS.Timeout | null} */
let timer = null;
/** @type {(() => void) | null} */
let offIdle = null;
let stopped = true;
let swapping = false;
/** @type {{ version: string, at: number, status: Status } | null} the last failed try */
let lastFail = null;
/** @type {{ key: string, version: string }} the installed version, asked again only when the file changed */
let known = { key: '', version: '' };
// Ends a test chat that is running when Studio closes.
let closing = new AbortController();
/** @type {import('./zot-swap.cjs').State['last']} the last update, for Settings (read from disk only at start and after a swap) */
let last = null;

const log = (/** @type {unknown[]} */ ...a) => { try { if (ctx && ctx.log) ctx.log('zot update:', ...a); } catch { /* logging never breaks an update */ } };
const errText = (/** @type {any} */ e) => String((e && e.message) || e || 'unknown error').slice(0, 300);
// Tests only: a local stand-in for GitHub and a scripted exe inside %TEMP%\zot-studio-test. Both must be set, so a test can
// never replace the real zot. In a normal start neither variable is read.
function testSetup() {
  if (!ctx || !ctx.testing) return null;
  const base = process.env.ZOT_STUDIO_ZOT_UPDATE_URL || '', exe = path.resolve(process.env.ZOT_STUDIO_TEST_ZOT_EXE || '.');
  const root = path.join(os.tmpdir(), 'zot-studio-test') + path.sep;
  return /^http:\/\/127\.0\.0\.1:\d{2,5}\/$/.test(base) && exe.toLowerCase().startsWith(root.toLowerCase()) ? { base, exe } : null;
}
// Only the installed app does this, like Studio's own updates: a Studio run from source leaves zot alone.
const enabled = () => !!(ctx && process.platform === 'win32' && (ctx.testing ? testSetup() : ctx.packaged));
const base = () => { const t = testSetup(); return t ? { base: t.base } : {}; };
const wanted = () => { try { return ctx.settings.get('zot.autoUpdate', true) !== false; } catch { return true; } };
const stateFile = () => path.join(ctx.paths.userData, 'zot-update.json');
/** @type {(() => string) | null} tests only */
let fakeToday = null;
const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
const today = () => { if (fakeToday) return fakeToday(); const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const checkedToday = () => sw.readState(stateFile()).checked === today();
async function markChecked() {
  const s = sw.readState(stateFile());
  s.checked = today();
  await sw.writeState(stateFile(), s).catch((e) => log('state not saved', errText(e)));
}

// The zot.exe chats use. 'zot' alone means Windows finds it on PATH.
async function locate() {
  const t = testSetup();
  if (t) return t.exe;
  const p = zcli.resolve();
  if (path.isAbsolute(p)) return p;
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    const f = path.join(d, 'zot.exe');
    try { if (path.isAbsolute(d) && (await fsp.stat(f)).isFile()) return f; } catch { /* next folder */ }
  }
  return '';
}
// A package manager's link or shim is not zot itself: replacing it would break that installation.
/** @param {string} exe @returns {Promise<string>} the reason, or '' */
async function unsupported(exe) {
  if (!exe) return 'zot was not found on this computer.';
  if (path.basename(exe).toLowerCase() !== 'zot.exe') return 'Studio only updates a file named zot.exe.';
  try {
    if (!(await fsp.lstat(exe)).isFile() || !/\.exe$/i.test(exe)) return 'This zot was installed by another program, which also updates it.';
  } catch { return 'zot was not found on this computer.'; }
  const shim = await fsp.access(exe.replace(/\.exe$/i, '.shim')).then(() => true, () => false);
  return shim ? 'This zot was installed by another program, which also updates it.' : '';
}

// A new zot is only asked for its version and help, with an empty zot home, so it touches none of the person's data. It
// has not passed the test chat yet: like there, it gets none of the person's environment (keys, tokens, proxies).
/** @param {string} exe @param {string[]} args */
async function ask(exe, args) {
  const home = path.join(os.tmpdir(), ctx.testing ? 'zot-studio-test' : 'zot-studio-update', 'zot-try-home');
  await fsp.mkdir(home, { recursive: true }).catch(() => {});
  /** @type {Record<string, string>} */
  const env = { ZOT_HOME: home, USERPROFILE: home, HOME: home, APPDATA: home, LOCALAPPDATA: home, NO_COLOR: '1' };
  for (const k of KEEP_ENV) if (process.env[k]) env[k] = String(process.env[k]);
  const r = await execText(exe, args, { timeout: TRY_TIMEOUT_MS, env });
  return r.err ? '' : r.stdout;
}
/** @param {string} exe */
async function versionOf(exe) { return (/^zot\s+v?(\d+\.\d+\.\d+(?:-[\w.]+)?)/i.exec((await ask(exe, ['--version'])).trim()) || [])[1] || ''; }
/** @param {string} exe */
async function installedVersion(exe) {
  const st = await fsp.stat(exe);
  const key = `${exe}|${st.size}|${st.mtimeMs}`;
  if (known.key !== key || !known.version) known = { key, version: await versionOf(exe) };
  return known.version;
}
/** @type {import('./zot-swap.cjs').Check} */
const works = async (exe, version) => (await versionOf(exe)) === version;
/** @param {string} exe @param {string} version @returns {Promise<string>} the problem, or '' */
async function problem(exe, version) {
  if (!(await works(exe, version))) return `zot ${version} did not start on this computer`;
  const help = await ask(exe, ['--help']);
  if (!help) return `zot ${version} did not answer in time`;
  const gone = NEEDED.filter((f) => !new RegExp(`(^|\\s)${f}(?![\\w-])`, 'm').test(help));
  if (gone.length) return `zot ${version} does not know ${gone.join(', ')}, which Studio needs`;
  const root = path.join(os.tmpdir(), ctx.testing ? 'zot-studio-test' : 'zot-studio-update');
  const bad = await probe(exe, { root, signal: closing.signal });
  return bad && `zot ${version} does not fit this Studio: ${bad}`;
}
/** @param {string} file */
async function shaOf(file) {
  const h = crypto.createHash('sha256');
  for await (const part of fs.createReadStream(file)) h.update(part);
  return h.digest('hex');
}

/** @param {string} version @param {number} [by] */
async function countFail(version, by = 1) {
  const s = sw.readState(stateFile());
  s.failed[version] = (s.failed[version] || 0) + by;
  lastFail = { version, at: Date.now(), status };
  await sw.writeState(stateFile(), s).catch((e) => log('state not saved', errText(e)));
}
async function drop() {
  const p = pending;
  pending = null;
  if (p) await sw.remove(sw.names(p.exe).fresh);
}
/** @param {Status} s */
function set(s) {
  status = { ...s, checkedAt: new Date().toISOString() };
  if (lastFail && s.state === 'error' && s.latest === lastFail.version) lastFail.status = status;
}

// Step 1: is there a newer one? Then download, check, unpack and try it. Leaves `pending` when it is ready to go in.
async function prepare() {
  const exe = await locate();
  const why = await unsupported(exe);
  if (why) { await drop(); return set({ state: 'unsupported', error: why }); }
  if (!pending) await sw.remove(sw.names(exe).fresh); // left by a Studio that was killed
  const from = await installedVersion(exe);
  // 0.0.0 or no number: someone's own build. zot's own updater refuses those too.
  if (!from || from.startsWith('0.0.0')) { await drop(); return set({ state: 'unsupported', error: 'This zot is not a released version, so it is not replaced.' }); }
  const r = await rel.readLatest(base());
  if (!r.ok) { if (!pending) set({ state: 'error', error: r.error, version: from }); return; }
  await markChecked();
  if (cmpVersion(r.version, from) !== 1) { await drop(); return set({ state: 'current', version: from }); }
  if (pending && pending.version === r.version && pending.exe === exe) return;
  await drop();
  const info = { version: from, latest: r.version };
  if ((sw.readState(stateFile()).failed[r.version] || 0) >= MAX_FAILS) return set({ state: 'error', error: `zot ${r.version} does not work with Studio on this computer. Studio waits for the next version.`, ...info });
  if (lastFail && lastFail.version === r.version && Date.now() - lastFail.at < failWaitMs) return set(lastFail.status);
  set({ state: 'downloading', ...info });
  const { fresh } = sw.names(exe);
  try {
    await fsp.writeFile(fresh, ''); // a folder Studio may not write to is found before 15 MB are downloaded
    const d = await rel.download(r, base());
    if (!d.ok) {
      if (d.mismatch) await countFail(r.version);
      throw new Error(d.error.replace(/\.$/, ''));
    }
    const bin = await rel.fileFromZip(d.zip, 'zot.exe');
    await fsp.writeFile(fresh, bin, { flush: true });
    const bad = await problem(fresh, r.version);
    if (stopped) throw new Error('Studio is closing');
    if (bad) {
      await countFail(r.version, bad.includes('does not know') ? MAX_FAILS : 1);
      throw new Error(bad);
    }
    pending = { version: r.version, from, exe, sha: crypto.createHash('sha256').update(bin).digest('hex') };
    set({ state: 'waiting', ...info });
  } catch (e) {
    await sw.remove(fresh);
    const code = /** @type {any} */ (e).code;
    const error = code === 'EPERM' || code === 'EACCES' ? `Studio may not change files in ${path.dirname(exe)}.` : `${errText(e)}.`;
    log(error);
    set({ state: 'error', error, ...info });
  }
}

// Step 2: swap, when nothing runs. Otherwise the next end of a run (zcli.onIdle) or the next check tries again.
async function install() {
  const p = pending;
  if (!p) return;
  if (stopped || !wanted() || (await locate()) !== p.exe) return drop();
  // Long enough for one check of the old zot and two of the new one (TRY_TIMEOUT_MS each) and the renames.
  const free = zcli.holdStarts(4 * TRY_TIMEOUT_MS + 15000);
  if (!free) return;
  swapping = true;
  try {
    const { fresh } = sw.names(p.exe);
    // The file waited on disk, perhaps for hours: only what passed the check goes in. And zot may have been updated by hand.
    if ((await shaOf(fresh).catch(() => '')) !== p.sha || !(await works(p.exe, p.from))) { await drop(); return set({ state: 'idle' }); }
    if (stopped) return drop(); // Studio began to close meanwhile
    const t0 = Date.now();
    const r = await sw.swap({ exe: p.exe, from: p.from, to: p.version, stateFile: stateFile(), check: works });
    pending = null;
    if (!r.ok) {
      await sw.remove(fresh);
      await countFail(p.version);
      log(r.error, r.rolledBack ? 'the previous zot is back' : '');
      return set({ state: 'error', error: `zot ${p.version} could not be installed: ${r.error}.${r.rolledBack ? ` zot ${p.from} is back in use.` : ''}`, version: p.from, latest: p.version });
    }
    log(`${p.from} -> ${p.version} in ${Date.now() - t0} ms`);
    last = sw.readState(stateFile()).last;
    set({ state: 'current', version: p.version });
    if (ctx.audit) ctx.audit('zot.updated', { from: p.from, to: p.version });
  } finally { swapping = false; free(); }
  await zcli.version(true);
  ctx.emit('zotUpdate:done', { version: p.version, from: p.from });
}

// A swap that an earlier Studio did not finish. Starts wait: the exe may be renamed.
async function repair() {
  if (!sw.readState(stateFile()).swap) return;
  const free = zcli.holdStarts();
  if (!free) return;
  try { log('unfinished swap:', await sw.recover(stateFile(), versionOf)); last = sw.readState(stateFile()).last; } finally { free(); }
}

// One pass at a time; a second call waits for the running one.
/** @param {{ check?: boolean, daily?: boolean }} [o] check: false only installs what is ready; daily: the timer, which checks once a day */
function run(o = {}) {
  if (working) return working;
  const job = (async () => {
    try {
      await repair();
      if (!wanted()) { await drop(); return set({ state: 'idle' }); }
      if (o.check !== false && !(o.daily && checkedToday())) await prepare();
      await install();
    } catch (e) { log('failed', errText(e)); set({ state: 'error', error: `zot could not be updated: ${errText(e)}` }); }
  })().finally(() => { working = null; });
  working = job;
  return job;
}
/** @param {number} ms */
function schedule(ms) {
  if (timer) clearTimeout(timer);
  if (stopped) return;
  timer = setTimeout(() => { run({ daily: true }).finally(() => schedule(CHECK_MS)); }, ms);
  timer.unref();
}
// The switch in Settings (zotcfg.cjs studioSet): on checks at once, off deletes what was waiting.
function settingChanged() { if (enabled() && !stopped) run().finally(() => schedule(CHECK_MS)); }

/** @param {(channel: string, fn: (p: any) => unknown) => void} handle @param {any} c */
function register(handle, c) {
  ctx = c;
  zcli.setClosing(false);
  handle('zotUpdate:status', async () => ({ ok: true, enabled: enabled(), on: wanted(), ...status, last }));
  if (!enabled()) return;
  last = sw.readState(stateFile()).last;
  try { sw.recoverSync(stateFile()); } catch (e) { log('the previous zot could not be put back', errText(e)); }
  stopped = false;
  closing = new AbortController();
  offIdle = zcli.onIdle(() => { if (pending) run({ check: false }); });
  schedule(c.testing ? +(process.env.ZOT_STUDIO_ZOT_UPDATE_FIRST_MS || 500) : FIRST_CHECK_MS);
}
// Studio closes: a swap that is running (well under a second) is finished first, a waiting download is dropped.
async function dispose() {
  stopped = true;
  zcli.setClosing(true);
  closing.abort();
  if (timer) clearTimeout(timer);
  if (offIdle) offIdle();
  timer = offIdle = null;
  if (working && swapping) await working;
  await drop();
}

module.exports = {
  register, dispose, settingChanged, run, NEEDED, MAX_FAILS,
  _status: () => status, _pending: () => pending, _reset: () => { pending = null; lastFail = null; status = { state: 'idle' }; }, _setFailWait: (/** @type {number} */ ms) => { failWaitMs = ms; },
  _tick: () => run({ daily: true }), _setToday: (/** @type {string | null} */ d) => { fakeToday = d ? () => d : null; },
};
