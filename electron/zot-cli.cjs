'use strict';
// Locates zot, starts it and asks its version. main.cjs configures it once; store and checks start zot through
// spawnZot and keep their own argument lists. Not yet here (they move in Phase 2): app:pickZot in main.cjs runs its own
// --version on the picked file, and zotcfg.cjs (runZot, the /login terminals) spawns zot with its own fake handling.
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const z = require('./zot.cjs');

// The zot version Studio was last tested with (2026-12-11). Older ones may print events Studio does not know.
const MIN_VERSION = '0.4.86';

let cfg = { testing: false, savedPath: () => '', log: () => {} };
let configured = false;
// cp.spawn is looked up at call time: main.cjs wraps it to keep track of child processes.
const DEFAULT_DEPS = { exec: (...a) => z.execText(...a), spawn: (...a) => cp.spawn(...a), exists: (p) => fs.existsSync(p) };
let deps = { ...DEFAULT_DEPS };
let cache = null;

function configure(o) {
  o = o && typeof o === 'object' ? o : {};
  cfg = {
    testing: !!o.testing,
    savedPath: typeof o.savedPath === 'function' ? o.savedPath : () => '',
    log: typeof o.log === 'function' ? o.log : () => {},
  };
  configured = true;
  cache = null;
}
// Tests only: replace exec, spawn or exists (the ones not given go back to the real ones).
function _inject(d) { deps = { ...DEFAULT_DEPS, ...(d || {}) }; }

function candidates() {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || '';
  return z.IS_WIN
    ? [path.join(home, 'bin', 'zot.exe'), path.join(local, 'zot', 'bin', 'zot.exe'), path.join(local, 'Programs', 'zot', 'zot.exe'), path.join(home, '.zot', 'bin', 'zot.exe'), path.join(home, 'go', 'bin', 'zot.exe')]
    : [path.join(home, '.local', 'bin', 'zot'), '/usr/local/bin/zot', '/opt/homebrew/bin/zot', path.join(home, 'go', 'bin', 'zot')];
}

function resolve() {
  if (cfg.testing && process.env.ZOT_STUDIO_NO_ZOT) return path.join(os.tmpdir(), 'zot-studio-test', 'no-such-zot.exe');
  let saved = '';
  try { saved = String(cfg.savedPath() || ''); } catch { saved = ''; }
  try { if (saved && deps.exists(saved)) return saved; } catch { /* try the usual places */ }
  for (const c of candidates()) { try { if (c && deps.exists(c)) return c; } catch { /* next */ } }
  return 'zot';
}

// Automated tests swap zot for a scripted stand-in, so they never spend tokens. "zot is not installed" wins.
function fakeScript() {
  return cfg.testing && process.env.ZOT_STUDIO_FAKE_ZOT && !process.env.ZOT_STUDIO_NO_ZOT ? process.env.ZOT_STUDIO_FAKE_ZOT : '';
}

function spawnZot(args, opts) {
  opts = opts || {};
  // A test that forgot configure() would otherwise start the real zot (tokens, the real zot home).
  if (!configured && process.env.ZOT_STUDIO_FAKE_ZOT) throw new Error('zot-cli is not configured: call configure() before starting zot.');
  if (closing) throw new Error('Zot Studio is closing.');
  const fake = fakeScript();
  if (fake) return track(deps.spawn(process.execPath, [fake, ...args], { ...opts, env: { ...opts.env, ELECTRON_RUN_AS_NODE: '1' } }));
  return track(deps.spawn(resolve(), args, opts));
}

// The zot update (services/zotupdate.cjs) swaps zot.exe only while nothing started here runs, and holds new starts for
// the moment the swap takes. Every start waits in whenFree() right before spawnZot, with no other await between.
let active = 0;
// Set when Studio quits: a start that waited for a swap must not run zot after everything else was stopped.
let closing = false;
function setClosing(v) { closing = !!v; }
let hold = null;
const idleListeners = new Set();
function track(child) {
  if (!child || typeof child.once !== 'function') return child;
  active++;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true; active--;
    if (!active) for (const fn of idleListeners) { try { fn(); } catch { /* a listener never breaks a run */ } }
  };
  child.once('exit', end);
  // Without a pid it never started, so no exit follows. An error of a running one (a failed kill) does not end it.
  child.once('error', () => { if (!child.pid) end(); });
  return child;
}
// Returns the function that lets starts through again, or null while something runs or another hold is on. The limit
// ends a hold by itself, so an update that hangs can never keep a chat from starting.
function holdStarts(maxMs = 45000) {
  if (active > 0 || hold) return null;
  let open = () => {};
  const mine = { wait: new Promise((r) => { open = r; }) };
  const timer = setTimeout(() => free(), maxMs);
  const free = () => { clearTimeout(timer); if (hold === mine) hold = null; open(); };
  hold = mine;
  return free;
}
async function whenFree() { while (hold) await hold.wait; }
function onIdle(fn) { idleListeners.add(fn); return () => { idleListeners.delete(fn); }; }

const XYZ = /^(\d+)\.(\d+)\.(\d+)$/;
function cmp(a, b) {
  const x = XYZ.exec(String(a == null ? '' : a)), y = XYZ.exec(String(b == null ? '' : b));
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

// Tests only: ZOT_STUDIO_TEST_ZOT_VERSION stands in for the version the scripted zot reports.
function fakeVersion() {
  const v = cfg.testing ? String(process.env.ZOT_STUDIO_TEST_ZOT_VERSION || '').trim() : '';
  return /^[\w.+-]{1,40}$/.test(v) ? v : '9.9.9-fake';
}

// -> { found, version, raw, path, supported: true | false | null (version not readable) }
async function version(force) {
  if (cache && !force) return cache;
  await whenFree();
  const where = resolve();
  let r;
  try { r = fakeScript() ? { stdout: `zot ${fakeVersion()} (test)` } : await deps.exec(where, ['--version'], { timeout: 10000 }); }
  catch (e) { r = { err: e, stdout: '' }; }
  r = r || {};
  if (r.err) { try { cfg.log(`zot --version failed at ${where}: ${String((r.err && r.err.code) || (r.err && r.err.message) || r.err).slice(0, 160)}`); } catch { /* logging never breaks a check */ } }
  const txt = String(r.stdout || '').trim();
  // A program that answers but says nothing is still taken as zot; one that names something else is not.
  const found = !r.err && (!txt || /zot/i.test(txt));
  const ver = (txt.match(/zot\s+([\w.+-]+)/i) || [])[1] || '';
  // A pre-release or build suffix (0.5.0-rc1+abc) is compared on its x.y.z part.
  const core = (/^(\d+\.\d+\.\d+)(?:[-+][\w.+-]*)?$/.exec(ver) || [])[1] || '';
  const c = found && core ? cmp(core, MIN_VERSION) : null;
  cache = { found, version: ver, raw: txt.slice(0, 120), path: where, supported: c === null ? null : c >= 0 };
  return cache;
}

module.exports = { MIN_VERSION, configure, resolve, candidates, fakeScript, spawnZot, cmp, version, holdStarts, whenFree, onIdle, setClosing, _inject };
