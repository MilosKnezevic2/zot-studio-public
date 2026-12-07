'use strict';
// Updates from a shared folder (a network share, Syncthing or OneDrive folder): no account, no token, no server.
// tools\publish.bat copies a new installer and its latest.yml (written by electron-builder) into that folder.
// Studio reads latest.yml, offers a newer version, checks the installer's SHA-512 against latest.yml, copies it to
// the temp folder and starts it. Nothing is downloaded from the internet and nothing runs that did not pass the check.

const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

let ctx = null;
let timer = null;
let last = null; // last answer of check()
const MAX_YML = 64 * 1024;
const MAX_EXE = 1024 * 1024 * 1024;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);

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
    const m = /^(version|path|sha512|releaseDate):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function folderSetting() {
  const v = ctx && ctx.settings ? ctx.settings.get('update.folder', '') : '';
  return typeof v === 'string' ? v.trim() : '';
}
function currentVersion() {
  try { return ctx && typeof ctx.appVersion === 'function' ? ctx.appVersion() : require('../../package.json').version; } catch { return '0.0.0'; }
}

async function readRelease(folder) {
  if (!folder) return fail('No update folder is set.', { noFolder: true });
  if (!path.isAbsolute(folder)) return fail('The update folder must be a full path.');
  let st;
  try { st = await fsp.stat(folder); } catch { return fail('The update folder cannot be reached: ' + folder, { unreachable: true }); }
  if (!st.isDirectory()) return fail('The update folder is not a folder: ' + folder);
  const yml = path.join(folder, 'latest.yml');
  let text;
  try {
    const s = await fsp.stat(yml);
    if (s.size > MAX_YML) return fail('latest.yml in the update folder is too large.');
    text = await fsp.readFile(yml, 'utf8');
  } catch { return fail('There is no release in the update folder yet (latest.yml is missing).', { empty: true }); }
  const r = parseLatest(text);
  if (!r.version || !r.path || !r.sha512) return fail('latest.yml in the update folder is incomplete.');
  // Only a plain file name next to latest.yml: never a path that leads somewhere else.
  if (r.path !== path.basename(r.path) || !/\.exe$/i.test(r.path) || /[\\/:]/.test(r.path)) return fail('latest.yml names an installer outside the update folder.');
  return { ok: true, version: r.version, file: path.join(folder, r.path), name: r.path, sha512: r.sha512, releaseDate: r.releaseDate || null };
}

async function check() {
  const folder = folderSetting();
  const cur = currentVersion();
  const rel = await readRelease(folder);
  if (!rel.ok) { last = { ...rel, current: cur, folder, checkedAt: new Date().toISOString() }; return last; }
  const c = cmpVersion(rel.version, cur);
  last = { ok: true, current: cur, latest: rel.version, available: c === 1, releaseDate: rel.releaseDate, folder, checkedAt: new Date().toISOString() };
  if (last.available && ctx) ctx.emit('update:available', { version: rel.version });
  return last;
}

function sha512Of(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512');
    fs.createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('base64')));
  });
}

async function install() {
  const rel = await readRelease(folderSetting());
  if (!rel.ok) return rel;
  if (cmpVersion(rel.version, currentVersion()) !== 1) return fail('There is no newer version in the update folder.');
  let s;
  try { s = await fsp.stat(rel.file); } catch { return fail('The installer named in latest.yml is missing: ' + rel.name); }
  if (!s.isFile() || s.size > MAX_EXE) return fail('The installer in the update folder is not usable.');
  // Copied first and checked on the copy: the file that runs is exactly the file that was checked.
  const dir = path.join(os.tmpdir(), 'zot-studio-update');
  await fsp.mkdir(dir, { recursive: true });
  const copy = path.join(dir, rel.name);
  try { await fsp.copyFile(rel.file, copy); } catch (e) { return fail('The installer could not be copied: ' + errText(e)); }
  let sum;
  try { sum = await sha512Of(copy); } catch (e) { return fail('The installer could not be read: ' + errText(e)); }
  if (sum !== rel.sha512) {
    try { await fsp.unlink(copy); } catch { /* gone */ }
    return fail('The installer does not match latest.yml (SHA-512 differs). It was not started. Publish the release again.', { mismatch: true });
  }
  if (ctx && ctx.audit) ctx.audit('update.install', { version: rel.version });
  if (ctx && ctx.testing) return { ok: true, started: false, version: rel.version, file: copy, testing: true };
  try {
    spawn(copy, [], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  } catch (e) { return fail('The installer could not be started: ' + errText(e)); }
  // The installer replaces the running app: Studio closes itself (servers and runs are stopped as on a normal quit).
  if (ctx && typeof ctx.quit === 'function') setTimeout(() => ctx.quit(), 800);
  return { ok: true, started: true, version: rel.version };
}

function register(handle, c) {
  ctx = c;
  handle('update:check', async () => { try { return await check(); } catch (e) { return fail('Could not check for updates: ' + errText(e)); } });
  handle('update:last', async () => ({ ok: true, last }));
  handle('update:install', async () => { try { return await install(); } catch (e) { return fail('The update could not be installed: ' + errText(e)); } });
  // A first look shortly after start, then every six hours. Only a folder read: cheap and quiet when nothing is set.
  if (!c.testing || process.env.ZOT_STUDIO_TEST_UPDATES) {
    setTimeout(() => { check().catch(() => {}); }, c.testing ? 500 : 15000).unref?.();
    timer = setInterval(() => { check().catch(() => {}); }, CHECK_EVERY_MS);
    if (timer.unref) timer.unref();
  }
}
function dispose() { if (timer) clearInterval(timer); timer = null; }

module.exports = { register, dispose, check, install, cmpVersion, parseLatest, readRelease, _setCtx: (c) => { ctx = c; } };
