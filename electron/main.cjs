// Zot Studio main process: window, safe IPC bridge, service loading, crash containment.
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, session, Notification, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const cp = require('child_process');
const { spawn } = cp;

/* ------------------------------------------------ child process bookkeeping
   Windows does not end child processes when their parent dies. Every long-lived process Studio starts (zot runs,
   dev servers) is written down, so the next start can stop what a crash or a kill left behind. The wrapper is
   installed before any service loads, so their `spawn` is this one. */
const tracked = new Map(); // pid -> { pid, file, at }
let childFileWrite = null;
function childFile() { try { return path.join(app.getPath('userData'), 'children.json'); } catch { return ''; } }
function persistChildren() {
  if (childFileWrite) return;
  childFileWrite = setTimeout(() => {
    childFileWrite = null;
    const f = childFile();
    if (!f) return;
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify({ owner: process.pid, ownerStart: OWNER_START, kids: [...tracked.values()] })); fs.renameSync(f + '.tmp', f); } catch { /* best effort */ }
  }, 200);
}
const OWNER_START = Date.now();
const origSpawn = cp.spawn;
cp.spawn = function trackedSpawn(...a) {
  const c = origSpawn.apply(this, a);
  try {
    const at = Date.now();
    const opts = a.find(x => x && typeof x === 'object' && !Array.isArray(x)) || {};
    // Detached programs (a terminal, VS Code) belong to the person and must outlive Studio.
    if (c && c.pid && !opts.detached) {
      // .cmd and .bat files run as cmd.exe: that is the name the process has.
      const base = path.basename(String(a[0] || '')).toLowerCase();
      tracked.set(c.pid, { pid: c.pid, file: /\.(cmd|bat)$/.test(base) ? 'cmd.exe' : base, at });
      persistChildren();
      c.once('exit', () => { if (tracked.delete(c.pid)) persistChildren(); });
    }
  } catch { /* bookkeeping must never break a start */ }
  return c;
};
const z = require('./zot.cjs');

const MOCKUP = process.argv.includes('--mockup') || process.env.ZOT_STUDIO_MOCKUP === '1';
const TESTING = !!process.env.ZOT_STUDIO_SHOT;
let testNextFolder = null; // tests only: what the next folder dialog returns (test:nextFolder)
const DEV_URL = process.env.VITE_DEV_SERVER_URL || '';

// Automated runs get their own profile, so they can never touch (or be confused by) a person's real data.
if (TESTING) {
  app.setPath('userData', path.join(app.getPath('temp'), 'zot-studio-test', process.env.ZOT_STUDIO_PROFILE || 'default'));
  // zot's own folder (chats, sign-ins, settings) is replaced by an empty one inside the test profile.
  if (!process.env.ZOT_STUDIO_REAL_HOME) { process.env.ZOT_HOME = path.join(app.getPath('userData'), 'zot-home'); try { fs.mkdirSync(path.join(process.env.ZOT_HOME, 'sessions'), { recursive: true }); } catch { /* reported later */ } }
  // Tests only: map made-up host names to this computer ("MAP b5-public.example.com 127.0.0.1"), so a check can use a
  // public-looking name without any network. Only MAP rules to 127.0.0.1 are accepted.
  const rules = String(process.env.ZOT_STUDIO_TEST_HOST_RULES || '');
  if (rules && /^(MAP [a-z0-9.-]+ 127\.0\.0\.1)(, ?MAP [a-z0-9.-]+ 127\.0\.0\.1)*$/i.test(rules)) app.commandLine.appendSwitch('host-resolver-rules', rules);
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
}

// One Studio per Windows user: two copies would fight over the same state file.
if (!TESTING && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let win = null;
const windows = new Set();

/* ---------------------------------------------------------------- logging */
let logFile = null;
function log(...a) {
  // Any argument (circular, BigInt, a throwing getter) must still produce a line and never throw.
  let line;
  try { line = `[${new Date().toISOString()}] ${a.map(x => { if (typeof x === 'string') return x; try { return (x && x.stack) || JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? String(v) : v)); } catch { return String(x); } }).join(' ')}`; }
  catch { line = `[${new Date().toISOString()}] (unprintable log line)`; }
  if (TESTING) console.log('[main]', line.slice(27));
  try {
    if (!logFile) { const dir = path.join(app.getPath('userData'), 'logs'); fs.mkdirSync(dir, { recursive: true }); logFile = path.join(dir, 'studio.log'); try { if (fs.statSync(logFile).size > 2e6) fs.renameSync(logFile, logFile + '.1'); } catch { /* new */ } }
    fs.appendFile(logFile, line + '\n', () => {});
  } catch { /* logging must never break the app */ }
}

/* ------------------------------------------------- persisted state (atomic)
   Rules: Studio always starts. A file it could not read is never overwritten or deleted: it is first kept aside
   under a timestamped name and the person is told. Saves never throw; a save that fails is retried, the person is
   told, and what could not be written goes to a file of its own that the next start picks up. */
const STATE_VERSION = 2;
const stateFile = () => path.join(app.getPath('userData'), 'studio-state.json');
const DEFAULT_STATE = { version: STATE_VERSION, projects: [], chatMeta: {}, settings: {}, zotPath: '', lastChat: null, seeded: false };
let state = { ...DEFAULT_STATE, projects: [], chatMeta: {}, settings: {} };
const notices = new Map(); // id -> { id, level: 'error'|'warn'|'info', text, files: [] }, shown by the window
let mainGuard = null;      // the main file holds content that was not loaded: keep it aside before replacing it
let bakGuard = false;      // the backup could not be read and could not be kept aside: never copy over it
let mainGood = false;      // the main file on disk is known to be readable, so it may become the backup
let usedExtra = [];        // side files (unsaved-*, tmp-*) that were loaded; removed once the main file holds them
let stateClosed = false;   // the final save at exit has run; nothing may write after it
let partial = false;       // this session started without the main file (it was locked): its state is not the whole picture
let partialBase = null;    // what such a session loaded; only its own changes on top of this are added to the main file later
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const stateDir = () => path.dirname(stateFile());
const ownUnsaved = () => path.join(stateDir(), `studio-state.unsaved-${process.pid}-${OWNER_START}.json`);
function keptName(reason) { return path.join(stateDir(), `studio-state.kept-${reason}-${stamp()}-${crypto.randomBytes(2).toString('hex')}.json`); }
function notice(id, level, text, files) {
  notices.set(id, { id, level, text, files: (files || []).filter(Boolean) });
  log(`notice ${id}: ${text}`);
  try { emit('app:notice', { id }); } catch { /* no window yet */ }
}
function clearNotice(id) { if (notices.delete(id)) { try { emit('app:notice', { id, cleared: true }); } catch { /* no window */ } } }
function sleepSync(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* no wait */ } }

// -> { file, status: 'missing'|'locked'|'empty'|'bad'|'ok', buf, json, error, mtime }
function readCandidate(file) {
  let buf = null, err = null;
  // A file that another program holds for a moment (backup tool, antivirus) gets a second chance.
  for (let i = 0; i < 4; i++) {
    try { buf = fs.readFileSync(file); err = null; break; } catch (e) { err = e; if (e.code === 'ENOENT' || e.code === 'ENOTDIR') break; sleepSync(250); }
  }
  let mtime = 0;
  try { mtime = fs.statSync(file).mtimeMs; } catch { /* gone */ }
  if (err) return { file, status: err.code === 'ENOENT' || err.code === 'ENOTDIR' ? 'missing' : 'locked', error: err.code || String(err.message), mtime };
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  if (!text.trim()) return { file, status: 'empty', buf, mtime };
  try {
    const json = JSON.parse(text, (k, v) => (k === '__proto__' ? undefined : v));
    if (!json || typeof json !== 'object' || Array.isArray(json)) return { file, status: 'bad', buf, error: 'not a settings object', mtime };
    return { file, status: 'ok', buf, json, mtime };
  } catch (e) { return { file, status: 'bad', buf, error: String(e.message).slice(0, 120), mtime }; }
}
function keepBytes(buf, reason) { const f = keptName(reason); fs.writeFileSync(f, buf, { flag: 'wx' }); return f; }
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// Values of the wrong type are repaired so no part of Studio trips over them. Returns what had to be left out.
function sanitizeState(j) {
  const s = { ...DEFAULT_STATE, ...j };
  const dropped = [];
  const projects = Array.isArray(j.projects) ? j.projects : [];
  if (j.projects !== undefined && !Array.isArray(j.projects)) dropped.push('the project list');
  const ids = new Set();
  s.projects = [];
  let badProjects = 0;
  for (const p of projects) {
    if (!isObj(p) || typeof p.path !== 'string' || !p.path.trim()) { badProjects++; continue; }
    const q = { ...p };
    if (typeof q.id !== 'string' || !q.id || ids.has(q.id)) q.id = 'p-' + crypto.randomBytes(6).toString('hex');
    ids.add(q.id);
    if (typeof q.name !== 'string' || !q.name.trim()) q.name = path.basename(q.path) || 'project';
    q.name = q.name.slice(0, 200);
    if (typeof q.hue !== 'number' || !Number.isFinite(q.hue)) q.hue = 200;
    q.archived = q.archived === true;
    if (q.dev !== null && q.dev !== undefined && !isObj(q.dev)) q.dev = null;
    if (q.dev) {
      const d = { ...q.dev };
      if (typeof d.cmd !== 'string') delete d.cmd;
      if (!Number.isInteger(d.port) || d.port < 1 || d.port > 65535) delete d.port;
      if (typeof d.path !== 'string' || !d.path.startsWith('/')) d.path = '/';
      if (typeof d.lan !== 'boolean') delete d.lan;
      q.dev = d;
    }
    // Settings of the project (model, effort, tools, checks, budgets...): checked again by store.cjs on every change;
    // here only something that is not an object is dropped.
    if (q.settings !== undefined && !isObj(q.settings)) delete q.settings;
    // Sites or apps in subfolders of the project: { 'sub/folder': { cmd, port, path, lan } }.
    if (q.apps !== undefined) {
      const apps = {};
      if (isObj(q.apps)) {
        for (const [k, v] of Object.entries(q.apps)) {
          if (!isObj(v) || !k || k.length > 300 || /^[a-z]:/i.test(k) || k.split('/').some(x => !x || x === '.' || x === '..' || x.includes('\\'))) continue;
          const d = {};
          if (typeof v.cmd === 'string') d.cmd = v.cmd.slice(0, 300);
          if (Number.isInteger(v.port) && v.port >= 1 && v.port <= 65535) d.port = v.port;
          d.path = typeof v.path === 'string' && v.path.startsWith('/') ? v.path.slice(0, 300) : '/';
          if (typeof v.lan === 'boolean') d.lan = v.lan;
          if (typeof v.framework === 'string') d.framework = v.framework.slice(0, 40);
          apps[k] = d;
        }
      }
      q.apps = apps;
    }
    delete q.missing;
    s.projects.push(q);
  }
  if (badProjects) dropped.push(`${badProjects} damaged project entr${badProjects === 1 ? 'y' : 'ies'}`);
  for (const k of ['chatMeta', 'settings', 'ui', 'mediaGone']) {
    if (j[k] === undefined) { if (k === 'chatMeta' || k === 'settings') s[k] = {}; continue; }
    if (!isObj(j[k])) { s[k] = {}; dropped.push(k === 'chatMeta' ? 'the chat names and pins' : k === 'settings' ? 'the settings' : `the saved ${k} values`); }
  }
  let badMeta = 0;
  const meta = {};
  for (const [k, v] of Object.entries(s.chatMeta)) {
    if (!isObj(v)) { badMeta++; continue; }
    const m = { ...v };
    if (m.title !== undefined && typeof m.title !== 'string') delete m.title;
    if (m.parent !== undefined && m.parent !== null && typeof m.parent !== 'string') delete m.parent;
    if (m.pinned !== undefined && typeof m.pinned !== 'boolean') m.pinned = !!m.pinned;
    if (m.unread !== undefined && typeof m.unread !== 'boolean') m.unread = !!m.unread;
    if (m.quality !== undefined && m.quality !== null && !isObj(m.quality)) delete m.quality;
    if (m.app !== undefined && typeof m.app !== 'string') delete m.app;
    if (m.appPicked !== undefined && typeof m.appPicked !== 'boolean') m.appPicked = !!m.appPicked;
    meta[k] = m;
  }
  s.chatMeta = meta;
  if (badMeta) dropped.push(`${badMeta} damaged chat detail${badMeta === 1 ? '' : 's'}`);
  if (j.media !== undefined) {
    const all = Array.isArray(j.media) ? j.media : [];
    s.media = all.filter(m => isObj(m) && typeof m.file === 'string');
    if (!Array.isArray(j.media) || s.media.length !== all.length) dropped.push('some media library entries');
  }
  if (typeof s.zotPath !== 'string') s.zotPath = '';
  s.seeded = s.seeded === true;
  return { s, dropped };
}
// Three-way merge for a session that started without the main file: only what that session itself changed
// (compared with what it loaded) is applied to the main file. Older values it merely displayed never win.
const MAPS = ['chatMeta', 'settings', 'ui', 'mediaGone'];
const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
const clone = (v) => JSON.parse(serialize(v));
// Field level: { fields: changed or new fields, gone: removed fields }
function fieldDiff(b, c) {
  const fields = {}, gone = [];
  for (const f of Object.keys(c)) if (!same(b[f], c[f])) fields[f] = c[f];
  for (const f of Object.keys(b)) if (!(f in c)) gone.push(f);
  return { fields, gone };
}
function diffState(base, cur) {
  const patch = { maps: {}, projects: { add: [], mod: [], del: [] }, scalars: {}, mediaAdd: [], mediaDel: [] };
  for (const k of MAPS) {
    const b = isObj(base[k]) ? base[k] : {}, c = isObj(cur[k]) ? cur[k] : {};
    const set = {}, mod = {}, del = [];
    for (const key of Object.keys(c)) {
      if (same(b[key], c[key])) continue;
      if (isObj(b[key]) && isObj(c[key])) mod[key] = fieldDiff(b[key], c[key]); else set[key] = c[key];
    }
    for (const key of Object.keys(b)) if (!(key in c)) del.push(key);
    if (Object.keys(set).length || Object.keys(mod).length || del.length) patch.maps[k] = { set, mod, del };
  }
  const bp = new Map((base.projects || []).map(p => [p.id, p]));
  const cpIds = new Set((cur.projects || []).map(p => p.id));
  for (const p of cur.projects || []) {
    const b = bp.get(p.id);
    if (!b) patch.projects.add.push(p);
    else if (!same(b, p)) patch.projects.mod.push({ id: p.id, path: b.path, ...fieldDiff(b, p) });
  }
  for (const [id, b] of bp) if (!cpIds.has(id)) patch.projects.del.push({ id, path: b.path });
  for (const k of Object.keys(cur)) if (!MAPS.includes(k) && !['projects', 'media', 'version', '__unsaved'].includes(k) && !same(base[k], cur[k])) patch.scalars[k] = cur[k];
  const mid = (m) => `${m.file}|${m.chatKey || ''}`;
  const bm = new Set((base.media || []).map(mid)), cm = new Set((cur.media || []).map(mid));
  patch.mediaAdd = (cur.media || []).filter(m => !bm.has(mid(m)));
  patch.mediaDel = [...bm].filter(x => !cm.has(x));
  return patch;
}
function applyPatch(target, patch) {
  const out = { ...target, projects: (target.projects || []).map(p => ({ ...p })) };
  const putFields = (obj, d) => { const o = { ...obj }; for (const f of d.gone || []) delete o[f]; return Object.assign(o, d.fields || {}); };
  for (const [k, { set, mod, del }] of Object.entries(patch.maps || {})) {
    const m = { ...(isObj(out[k]) ? out[k] : {}) };
    for (const key of del || []) delete m[key];
    Object.assign(m, set || {});
    for (const [key, d] of Object.entries(mod || {})) m[key] = putFields(isObj(m[key]) ? m[key] : {}, d);
    out[k] = m;
  }
  const key = (p) => String(p.path || '').replace(/[\\/]+$/, '').toLowerCase();
  const pr = patch.projects || {};
  const findP = (x) => out.projects.findIndex(p => p.id === x.id || (x.path && key(p) === key(x)));
  for (const d of pr.del || []) { const i = findP(d); if (i >= 0) out.projects.splice(i, 1); }
  for (const d of pr.mod || []) { const i = findP(d); if (i >= 0) out.projects[i] = { ...putFields(out.projects[i], d), id: out.projects[i].id }; }
  // A project added meanwhile whose folder is already a project keeps the existing entry (its name, settings).
  for (const p of pr.add || []) {
    if (out.projects.some(x => key(x) === key(p))) continue;
    out.projects.push(out.projects.some(x => x.id === p.id) ? { ...p, id: 'p-' + crypto.randomBytes(6).toString('hex') } : p);
  }
  Object.assign(out, patch.scalars || {});
  if ((patch.mediaAdd && patch.mediaAdd.length) || (patch.mediaDel && patch.mediaDel.length)) {
    const gone = new Set(patch.mediaDel || []);
    const seen = new Set();
    out.media = [...(patch.mediaAdd || []), ...(Array.isArray(out.media) ? out.media : [])].filter(m => { const id = `${m.file}|${m.chatKey || ''}`; if (gone.has(id) || seen.has(id)) return false; seen.add(id); return true; }).slice(0, 5000);
  }
  out.version = STATE_VERSION;
  delete out.__unsaved;
  return out;
}
function listSide(prefix) {
  try { return fs.readdirSync(stateDir()).filter(n => n.startsWith(prefix)).map(n => path.join(stateDir(), n)); } catch { return []; }
}
function loadState() {
  try { loadStateInner(); if (partial && !partialBase) partialBase = clone(state); } catch (e) {
    // Last resort: start empty, but never write over whatever is on disk until it has been kept aside.
    log('state load failed', e);
    state = { ...DEFAULT_STATE, projects: [], chatMeta: {}, settings: {} };
    mainGuard = { reason: 'unreadable' }; bakGuard = true; mainGood = false; partial = true; partialBase = clone(state);
    notice('state', 'error', 'Zot Studio could not read its saved data and started empty. Nothing was overwritten: the old files stay where they are.', [stateFile()]);
  }
}
function loadStateInner() {
  const main = readCandidate(stateFile());
  const bak = readCandidate(stateFile() + '.bak');
  const unsaved = listSide('studio-state.unsaved-').filter(f => f.endsWith('.json')).map(readCandidate);
  const tmps = listSide('studio-state.json.tmp-').map(readCandidate);
  const kept = [];
  const keep = (c, reason) => {
    try { const f = keepBytes(c.buf, reason); kept.push(f); return f; } catch (e) { log('could not keep a copy of', c.file, e); return ''; }
  };
  // The newest readable source wins. Unsaved changes from a session that could not write are newer than the main file.
  // A complete temporary file is a save that was cut off between writing and renaming (a kill, a power cut).
  // A side file written by a session that never saw the main file holds only part of the picture: it is merged, never chosen.
  const isPartial = (c) => !!(c.json && c.json.__unsaved && c.json.__unsaved.partial);
  const pool = (main.status === 'ok' ? [main] : [bak]).concat(tmps, unsaved.filter(c => !isPartial(c))).filter(c => c.status === 'ok');
  pool.sort((a, b) => b.mtime - a.mtime);
  let chosen = pool[0] || null;
  const partials = unsaved.filter(c => c.status === 'ok' && isPartial(c));

  mainGood = main.status === 'ok';
  if (main.status === 'bad') { if (!keep(main, 'unreadable')) mainGuard = { reason: 'unreadable' }; }
  else if (main.status === 'locked') { mainGuard = { reason: 'locked', error: main.error }; partial = true; }
  if (partials.length && main.status === 'locked') {
    // Still locked: the partial changes stay in their files until the main file can be read.
    chosen = chosen && !isPartial(chosen) ? chosen : null;
  } else if (partials.length) {
    let merged = chosen ? sanitizeState(chosen.json).s : { ...DEFAULT_STATE, projects: [], chatMeta: {}, settings: {} };
    for (const pc of partials.sort((a, b) => a.mtime - b.mtime)) { try { merged = applyPatch(merged, pc.json.patch || {}); } catch (e) { log('could not add unsaved changes from', pc.file, e); } }
    state = merged;
    usedExtra = partials.map(c => c.file);
    notice('state', 'info', 'Zot Studio added changes that could not be saved last time (its data file was in use by another program). Nothing was lost.', []);
    if (chosen && chosen !== main && !chosen.file.endsWith('.bak')) usedExtra.push(chosen.file);
    return;
  }
  if (bak.status === 'bad') { if (!keep(bak, 'backup-unreadable')) bakGuard = true; }
  else if (bak.status === 'locked') bakGuard = true;

  if (!chosen) {
    state = { ...DEFAULT_STATE, projects: [], chatMeta: {}, settings: {} };
    if (main.status === 'bad' || main.status === 'locked' || bak.status === 'bad') {
      const why = main.status === 'locked' ? 'its data file is being used by another program' : 'its data files are damaged';
      if (main.status === 'locked') notice('state', 'error', 'Zot Studio could not read its data file because another program is using it, so the project list and settings are empty for now. Nothing is overwritten: as soon as the file can be read, Studio adds your new changes to it. Your chats themselves are kept by zot and are not affected.', [stateFile()]);
    else notice('state', 'error', `Zot Studio could not read its saved data (${why}), so the project list, chat names, pins and settings start empty. Your chats themselves are kept by zot and are not affected.${kept.length ? ' The unreadable files were kept unchanged.' : ' Nothing was overwritten.'}`, kept.length ? kept : [stateFile()]);
    } else if (main.status === 'empty') notice('state', 'warn', 'The saved data file of Zot Studio was empty, so the project list and settings start empty.', []);
    return;
  }
  const { s, dropped } = sanitizeState(chosen.json);
  const future = typeof chosen.json.version === 'number' && chosen.json.version > STATE_VERSION;
  if ((dropped.length || future) && chosen.buf) keep(chosen, future ? `newer-v${Math.floor(chosen.json.version)}` : 'repaired');
  s.version = STATE_VERSION;
  state = s;
  if (chosen !== main) usedExtra = chosen.file.endsWith('.bak') ? [] : [chosen.file];
  if (partial) partialBase = clone(state);
  if (partial) { notice('state', 'error', `Zot Studio could not read its data file because another program is using it. Studio shows the copy from ${chosen.mtime ? new Date(chosen.mtime).toLocaleString() : 'earlier'} and will add your new changes to the file as soon as it can be read. Nothing is overwritten.`, [stateFile()]); return; }
  const when = chosen.mtime ? new Date(chosen.mtime).toLocaleString() : 'earlier';
  if (chosen !== main && main.status !== 'ok' && main.status !== 'missing') {
    notice('state', 'warn', `The saved data of Zot Studio could not be read${main.status === 'locked' ? ' (another program is using the file)' : ''}. Studio restored the copy from ${when}. Changes made after that may be missing.${kept.length ? ' The unreadable file was kept unchanged.' : ''}`, kept);
  } else if (chosen !== main && chosen.file.includes('.unsaved-')) {
    notice('state', 'info', `Zot Studio restored changes from ${when} that could not be saved at that time.`, []);
  } else if (chosen !== main && main.status === 'missing') {
    notice('state', 'warn', `The saved data file of Zot Studio was missing. Studio restored the copy from ${when}.`, []);
  }
  if (future) notice('state-newer', 'warn', 'This data was saved by a newer version of Zot Studio. This version may not know every setting. A copy of the file was kept unchanged.', kept);
  else if (dropped.length) notice('state-repaired', 'warn', `Some saved data of Zot Studio was damaged and was left out: ${dropped.join(', ')}. A copy of the original file was kept.`, kept);
  if (!notices.has('state') && (bak.status === 'bad') && kept.length) log('the backup state file was unreadable and was kept aside');
}

// Anything that reached the state (a BigInt, a loop) is written in a form that can be read back; never throws.
function serialize(obj) {
  const big = (_k, v) => (typeof v === 'bigint' ? String(v) : v);
  let s;
  try { s = JSON.stringify(obj, big); }
  catch {
    const seen = new WeakSet();
    s = JSON.stringify(obj, (k, v) => { v = big(k, v); if (v && typeof v === 'object') { if (seen.has(v)) return null; seen.add(v); } return v; });
    log('the state held a value that cannot be saved as it was; it was simplified');
  }
  if (s.length < 2e6) { try { s = JSON.stringify(JSON.parse(s), null, 2); } catch { /* keep compact */ } }
  return s;
}
// Before the main file is replaced for the first time, whatever could not be read is kept aside.
function releaseGuard() {
  if (!mainGuard) return true;
  if (mainGuard.reason === 'locked') {
    // The file that was locked at start may be readable now: its content comes first, this session's changes on top.
    const c = readCandidate(stateFile());
    if (c.status === 'locked') { mainGuard.error = c.error; return false; }
    if (c.status === 'ok') {
      state = applyPatch(sanitizeState(c.json).s, diffState(partialBase || { projects: [] }, state));
      partialBase = null;
      mainGuard = null; partial = false; mainGood = true;
      notice('state', 'info', 'Zot Studio can read its data file again. Your projects and settings are back, and the changes you made meanwhile were added to them.', []);
      try { emit('projects:changed', {}); emit('chats:changed', {}); emit('settings:changed', {}); } catch { /* no window */ }
      return true;
    }
    if (c.status === 'missing') { mainGuard = null; partial = false; return true; }
    mainGuard.reason = 'unreadable';
  }
  try {
    const f = keptName(mainGuard.reason);
    fs.copyFileSync(stateFile(), f, fs.constants.COPYFILE_EXCL);
    const n = notices.get('state');
    if (n) notice('state', n.level, n.text.replace(' Nothing was overwritten.', '') + ' The file that could not be read was kept unchanged.', [f, ...n.files.filter(x => x !== stateFile())]);
  } catch (e) {
    if (e.code !== 'ENOENT') { mainGuard.error = e.code || e.message; return false; }
  }
  mainGuard = null; partial = false;
  return true;
}
function writeDurableSync(file, body) {
  const fd = fs.openSync(file, 'w');
  try { fs.writeSync(fd, body); try { fs.fsyncSync(fd); } catch { /* not supported */ } } finally { fs.closeSync(fd); }
}
async function writeDurable(file, body) {
  const fh = await fsp.open(file, 'w');
  try { await fh.writeFile(body); try { await fh.sync(); } catch { /* not supported */ } } finally { await fh.close(); }
}
async function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { await fsp.rename(from, to); return; } catch (e) { if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 80 * (i + 1))); }
  }
}
let saveFails = 0;
function saveFailed(e, body) {
  saveFails++;
  if (saveFails === 1 || saveFails % 50 === 0) log(`state save failed (${saveFails})`, e);
  // What could not be written goes to a file of its own: a crash or a kill now loses nothing.
  if (body) {
    try {
      // A session that never saw the main file writes only its own changes, so they can be added later without
      // older values winning over newer ones.
      if (partial) body = serialize({ __unsaved: { partial: true, at: new Date().toISOString() }, patch: diffState(partialBase || { projects: [] }, state) });
      const f = ownUnsaved(); writeDurableSync(f + '.tmp', body); fs.renameSync(f + '.tmp', f);
    } catch (e2) { if (saveFails === 1) log('could not write the unsaved copy either', e2); }
  }
  const why = mainGuard ? 'the old data file could not be read and is still in use by another program' : (e && /EPERM|EACCES|EBUSY/.test(String(e.code || e.message))) ? 'the file is read-only or another program is using it' : 'the disk refused the write';
  if (!notices.has('save')) notice('save', 'error', `Zot Studio cannot save its data right now (${why}). It keeps trying. Your changes are kept in a separate file so nothing is lost: ${ownUnsaved()}`, [stateFile()]);
  if (!stateClosed) { clearTimeout(retryTimer); retryTimer = setTimeout(() => { if (saveFails) writeStateNow(); }, Math.min(60000, 2000 * saveFails)); if (retryTimer.unref) retryTimer.unref(); }
}
let retryTimer = null;
function saveOk() {
  if (saveFails) log(`state saved again after ${saveFails} failed attempt(s)`);
  saveFails = 0;
  clearNotice('save');
  // Side files that were loaded, a leftover unsaved copy of this session and old temporary files are now in the main file.
  clearTimeout(retryTimer);
  const old = (f) => { try { return Date.now() - fs.statSync(f).mtimeMs > 60000; } catch { return false; } };
  for (const f of [...usedExtra, ownUnsaved(), ...listSide('studio-state.json.tmp-').filter(f => !f.endsWith(`.tmp-${process.pid}`) && (old(f) || usedExtra.includes(f)))]) { try { fs.unlinkSync(f); } catch { /* not there */ } }
  usedExtra = [];
}
let saveTimer = null, saving = Promise.resolve();
function writeStateNow() {
  saving = saving.then(async () => {
    if (stateClosed) return;
    let body = '';
    try {
      const file = stateFile();
      // First the guard (it may merge the file on disk into the state), then the body: never the other way round, or
      // the unmerged state would be written over newer data.
      const free = releaseGuard();
      body = serialize(state);
      if (!free) throw Object.assign(new Error('the unreadable data file is still locked'), { code: mainGuard.error });
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp-${process.pid}`;
      await writeDurable(tmp, body);
      if (mainGood && !bakGuard) { try { await fsp.copyFile(file, file + '.bak'); } catch { /* the main file is still complete */ } }
      try { await renameRetry(tmp, file); } catch (e) { try { await fsp.unlink(tmp); } catch { /* gone */ } throw e; }
      mainGood = true;
      saveOk();
    } catch (e) { saveFailed(e, body); }
  }).catch(e => log('state save crashed', e));
  return saving;
}
// Changes are grouped for 150 ms, but a save is never put off for longer than 1 s: under constant changes (a run
// streaming, a slider being dragged) the timer must not be pushed back forever, or a crash loses everything since start.
let firstDirty = 0;
function saveState() {
  if (stateClosed) return;
  const now = Date.now();
  if (!firstDirty) firstDirty = now;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { firstDirty = 0; writeStateNow(); }, Math.max(0, Math.min(150, firstDirty + 1000 - now)));
}
function flushStateSync() {
  clearTimeout(saveTimer);
  if (stateClosed) return;
  let body = '';
  try {
    fs.mkdirSync(stateDir(), { recursive: true });
    const free = releaseGuard();
    body = serialize(state);
    if (!free) throw new Error('the unreadable data file is still locked');
    const tmp = stateFile() + '.tmp-exit';
    writeDurableSync(tmp, body);
    if (mainGood && !bakGuard) { try { fs.copyFileSync(stateFile(), stateFile() + '.bak'); } catch { /* main stays complete */ } }
    let done = false;
    for (let i = 0; i < 5 && !done; i++) { try { fs.renameSync(tmp, stateFile()); done = true; } catch (e) { if (i === 4) { try { fs.unlinkSync(tmp); } catch { /* gone */ } throw e; } sleepSync(100); } }
    mainGood = true;
    saveOk();
  } catch (e) { log('final state save failed', e); saveFailed(e, body); }
  stateClosed = true;
}

/* ------------------------------------------------------------------ drafts
   The person's unsent text. The window's localStorage reaches the disk only a few seconds late, so a draft typed just
   before a crash or a kill was lost. Drafts live here, in drafts.json next to the state file: written 300 ms after the
   last change (tmp + rename, like the state), flushed at quit. A file that cannot be read is kept aside, never wiped.
   Keys are the composer's own keys (zs.draft.<chat>, zs.atts.<chat>); values are text (at most 200 000 characters) or
   a small list of attachment records. The whole file stays under 5 MB: the oldest drafts go first. */
const DRAFT_MAX = 200000, DRAFTS_MAX_BYTES = 5 * 1024 * 1024;
const draftsFile = () => path.join(app.getPath('userData'), 'drafts.json');
let drafts = null;            // key -> { v, at }
let draftsTimer = null, draftsDirty = false, draftsBlocked = false, draftsFromFile = false;
function loadDrafts() {
  if (drafts) return drafts;
  drafts = {};
  const f = draftsFile();
  let pick = null;
  for (const c of [f, ...listSide('drafts.json.tmp-')]) {
    try {
      const raw = fs.readFileSync(c, 'utf8').replace(/^\uFEFF/, '');
      const j = JSON.parse(raw, (k, v) => (k === '__proto__' ? undefined : v));
      if (isObj(j) && isObj(j.drafts)) { const at = fs.statSync(c).mtimeMs; if (!pick || at > pick.at) pick = { at, d: j.drafts, file: c }; }
      else if (c === f) throw new Error('not a drafts object');
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      if (c === f) {
        // Unreadable: keep a copy, then start over (nothing is lost: the copy holds every byte).
        try { fs.copyFileSync(f, path.join(stateDir(), `drafts.kept-unreadable-${stamp()}.json`), fs.constants.COPYFILE_EXCL); }
        catch (e2) { if (e2.code !== 'ENOENT') { draftsBlocked = true; log('drafts.json could not be read nor kept aside', e2); } }
        log('drafts.json could not be read; a copy was kept', e);
      }
    }
  }
  draftsFromFile = !!pick;
  if (pick) for (const [k, x] of Object.entries(pick.d)) if (validDraftKey(k) && isObj(x) && x.v !== undefined) drafts[k] = { v: cleanDraft(x.v), at: +x.at || 0 };
  return drafts;
}
const validDraftKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 2000 && /^zs\.(draft|atts)\./.test(k) && k !== '__proto__';
function cleanDraft(v) {
  if (typeof v === 'string') return v.slice(0, DRAFT_MAX);
  if (Array.isArray(v)) return v.slice(0, 50).filter(isObj).map(a => { const o = {}; for (const f of ['id', 'file', 'url', 'name', 'kind']) if (typeof a[f] === 'string') o[f] = a[f].slice(0, 4000); if (Number.isFinite(a.bytes)) o.bytes = a.bytes; return o; });
  return undefined;
}
function writeDraftsSync() {
  clearTimeout(draftsTimer); draftsTimer = null;
  if (!draftsDirty || !drafts || draftsBlocked) return;
  try {
    let entries = Object.entries(drafts).sort((a, b) => b[1].at - a[1].at);
    let body = JSON.stringify({ version: 1, drafts: Object.fromEntries(entries) });
    while (body.length > DRAFTS_MAX_BYTES && entries.length > 1) { entries = entries.slice(0, Math.floor(entries.length * 0.9)); body = JSON.stringify({ version: 1, drafts: Object.fromEntries(entries) }); }
    if (entries.length !== Object.keys(drafts).length) { drafts = Object.fromEntries(entries); log('drafts.json was over 5 MB; the oldest drafts were dropped'); }
    fs.mkdirSync(stateDir(), { recursive: true });
    const tmp = `${draftsFile()}.tmp-${process.pid}`;
    writeDurableSync(tmp, body);
    for (let i = 0; ; i++) { try { fs.renameSync(tmp, draftsFile()); break; } catch (e) { if (i >= 4) throw e; sleepSync(60); } }
    draftsDirty = false; draftsFromFile = true;
    for (const f of listSide('drafts.json.tmp-')) { try { fs.unlinkSync(f); } catch { /* in use */ } }
  } catch (e) {
    log('drafts save failed', e);
    draftsTimer = setTimeout(writeDraftsSync, 2000); if (draftsTimer.unref) draftsTimer.unref();
  }
}
function draftsChanged() { draftsDirty = true; if (!draftsTimer) { draftsTimer = setTimeout(writeDraftsSync, 300); } }
// A backup's studio-state.json merged into the live state: projects that are not here yet (by id and by folder),
// and keys of the maps (chat titles, pins, chat settings, Studio settings, layout) that are not set here. Values that
// exist here always win. Returns counts.
function restoreStateFrom(b) {
  const out = { projects: 0, entries: 0 };
  if (!isObj(b) || !Array.isArray(b.projects)) return out;
  const key = (p) => (z.IS_WIN ? path.resolve(p).toLowerCase() : path.resolve(p));
  const ids = new Set(state.projects.map(p => p.id));
  const paths = new Set(state.projects.map(p => key(p.path)));
  for (const p of b.projects) {
    if (!isObj(p) || typeof p.id !== 'string' || !p.id || typeof p.path !== 'string' || !path.isAbsolute(p.path)) continue;
    if (ids.has(p.id) || paths.has(key(p.path))) continue;
    state.projects.push({ ...p });
    ids.add(p.id); paths.add(key(p.path)); out.projects++;
  }
  for (const k of ['chatMeta', 'titles', 'pinned', 'settings', 'ui']) {
    if (!isObj(b[k])) continue;
    if (!isObj(state[k])) state[k] = {};
    for (const [kk, v] of Object.entries(b[k])) if (kk !== '__proto__' && !Object.prototype.hasOwnProperty.call(state[k], kk)) { state[k][kk] = v; out.entries++; }
  }
  if (Array.isArray(b.media)) {
    if (!Array.isArray(state.media)) state.media = [];
    const mid = (m) => `${m.file}|${m.chatKey || ''}`;
    const have = new Set(state.media.map(mid));
    for (const m of b.media) if (isObj(m) && typeof m.file === 'string' && !have.has(mid(m))) { state.media.push(m); have.add(mid(m)); out.entries++; }
  }
  if (out.projects || out.entries) saveState();
  // The sidebar and chat list pick the restored projects and chats up at once.
  try { emit('projects:changed', {}); emit('chats:changed', {}); } catch { /* no window */ }
  // Folders of restored projects may not exist on this computer: the list marks them as missing.
  try { const st = services.find(x => x.name === 'store'); if (st && st.svc.checkMissing) st.svc.checkMissing().catch(() => {}); } catch { /* next start */ }
  return out;
}
// Drafts of a backup that are not here; a draft written here is never replaced.
function restoreDraftsFrom(b) {
  if (!isObj(b) || !isObj(b.drafts)) return 0;
  const d = loadDrafts();
  let n = 0;
  for (const [k, x] of Object.entries(b.drafts)) {
    if (!validDraftKey(k) || d[k] || !isObj(x) || x.v === undefined) continue;
    const v = cleanDraft(x.v);
    if (v === undefined) continue;
    d[k] = { v, at: +x.at || 0 }; n++;
  }
  if (n) draftsChanged();
  return n;
}
function registerDrafts() {
  handle('drafts:get', ({ keys }) => {
    const d = loadDrafts();
    if (Array.isArray(keys)) { const out = {}; for (const k of keys.slice(0, 500)) if (validDraftKey(k) && d[k]) out[k] = d[k].v; return { ok: true, drafts: out }; }
    return { ok: true, exists: draftsFromFile, drafts: Object.fromEntries(Object.entries(d).map(([k, x]) => [k, x.v])) };
  });
  handle('drafts:set', ({ key, value }) => {
    if (!validDraftKey(key)) return { ok: false, error: 'That is not a draft.' };
    const v = cleanDraft(value);
    if (v === undefined) return { ok: false, error: 'A draft is text or a list of files.' };
    const d = loadDrafts();
    if (v === '' || (Array.isArray(v) && !v.length)) { if (d[key]) { delete d[key]; draftsChanged(); } return { ok: true }; }
    if (!d[key] || d[key].v !== v) { d[key] = { v, at: Date.now() }; draftsChanged(); }
    return { ok: true, cut: typeof value === 'string' && value.length > DRAFT_MAX };
  });
  handle('drafts:del', ({ keys, key }) => {
    const d = loadDrafts();
    let n = 0;
    for (const k of Array.isArray(keys) ? keys.slice(0, 500) : [key]) if (validDraftKey(k) && d[k]) { delete d[k]; n++; }
    if (n) draftsChanged();
    return { ok: true, removed: n };
  });
}

/* -------------------------------------------------------------- service ctx */
function emit(channel, payload) {
  // A window whose page crashed or is loading again gets nothing until it is back: events are hints, the page reloads
  // its data from disk when it starts.
  for (const w of windows) { try { if (!w.isDestroyed() && !w.webContents.isCrashed() && !w.webContents.isLoadingMainFrame()) w.webContents.send('zs:event', channel, payload); } catch { /* window closing */ } }
}
function audit(action, detail) {
  try {
    const f = path.join(app.getPath('userData'), 'audit.log');
    fs.appendFile(f, JSON.stringify({ time: new Date().toISOString(), user: os.userInfo().username, action, detail: detail || {} }) + '\n', () => {});
  } catch { /* never block an action on the log */ }
}
function resolveZot() {
  if (TESTING && process.env.ZOT_STUDIO_NO_ZOT) return path.join(os.tmpdir(), 'zot-studio-test', 'no-such-zot.exe');
  if (state.zotPath && fs.existsSync(state.zotPath)) return state.zotPath;
  const cands = z.IS_WIN
    ? [path.join(os.homedir(), 'bin', 'zot.exe'), path.join(process.env.LOCALAPPDATA || '', 'zot', 'bin', 'zot.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'zot', 'zot.exe'), path.join(os.homedir(), '.zot', 'bin', 'zot.exe'), path.join(os.homedir(), 'go', 'bin', 'zot.exe')]
    : [path.join(os.homedir(), '.local', 'bin', 'zot'), '/usr/local/bin/zot', '/opt/homebrew/bin/zot', path.join(os.homedir(), 'go', 'bin', 'zot')];
  for (const c of cands) { try { if (c && fs.existsSync(c)) return c; } catch { /* next */ } }
  return 'zot';
}
const ctx = {
  emit, audit, log,
  testing: TESTING,
  get paths() { return { userData: app.getPath('userData'), home: os.homedir(), zotHome: z.zotHome(), logs: path.join(app.getPath('userData'), 'logs') }; },
  zotPath: resolveZot,
  settings: {
    get: (k, fb) => (Object.prototype.hasOwnProperty.call(state.settings, k) ? state.settings[k] : fb),
    set: (k, v) => { state.settings[k] = v; saveState(); emit('settings:changed', { key: k }); },
    all: () => ({ ...state.settings }),
  },
  state: () => state,
  saveState,
  mainWindow: () => win,
  appVersion: () => app.getVersion(),
  packaged: app.isPackaged,
  // For updates: what Studio is doing right now, and how long nobody used the computer (seconds).
  async busy() {
    const svc = (n) => (services.find(s => s.name === n) || {}).svc;
    const runs = svc('store') ? svc('store').listRuns().length : 0;
    let servers = 0;
    try { const l = svc('devserver') ? await svc('devserver').list() : null; servers = l && l.ok ? l.servers.filter(x => x.running).length : 0; } catch { servers = 0; }
    return { runs, servers };
  },
  idleSeconds: () => powerMonitor.getSystemIdleTime(),
  // Backups: window banners, and a restore that only adds what is missing here (it never replaces anything).
  notice: (id, level, text) => notice(id, level, text, []),
  clearNotice: (id) => clearNotice(id),
  restoreState: (b) => restoreStateFrom(b),
  restoreDrafts: (b) => restoreDraftsFrom(b),
  // A normal quit: before-quit stops runs and dev servers first.
  quit: () => { if (!TESTING) app.quit(); },
  // Only folders are opened: a file path from the page (an .exe, a .bat, a shortcut) is never started.
  openPath: async (p) => {
    const dir = safeLocalPath(p);
    if (!dir) return 'That folder could not be opened.';
    let st = null;
    try { st = await fsp.stat(dir); } catch { return 'That folder no longer exists.'; }
    if (!st.isDirectory()) return 'Only folders can be opened here.';
    return TESTING ? '' : shell.openPath(dir);
  },
  showItem: (p) => { const f = safeLocalPath(p); if (!TESTING && f) shell.showItemInFolder(f); },
  openExternal: (u) => { if (!TESTING && typeof u === 'string' && /^https?:\/\//i.test(u)) shell.openExternal(u); },
  trash: (p) => shell.trashItem(p),
  openTerminal(cwd, cmd, args = []) {
    if (TESTING) return false;
    const safe = safeLocalPath(cwd);
    let dir = os.homedir();
    try { if (safe && fs.statSync(safe).isDirectory()) dir = safe; } catch { /* home */ }
    try {
      if (z.IS_WIN) {
        // Windows Terminal reads ";" in its arguments as "next command": a folder name must not be able to add one.
        const wt = spawn('wt.exe', ['-d', dir.replace(/;/g, '\\;'), ...(cmd ? [cmd, ...args] : [])], { detached: true, stdio: 'ignore', windowsHide: false });
        wt.on('error', () => { try { spawn('cmd.exe', ['/c', 'start', 'Zot Studio', 'cmd.exe', '/k', ...(cmd ? [cmd, ...args] : [])], { cwd: dir, detached: true, stdio: 'ignore' }).unref(); } catch (e) { log('terminal failed', e); } });
        wt.unref();
      } else if (process.platform === 'darwin') {
        const line = [cmd, ...args].filter(Boolean).map(a => `'${String(a).replace(/'/g, "'\\''")}'`).join(' ');
        spawn('osascript', ['-e', `tell application "Terminal" to do script "cd '${dir.replace(/'/g, "'\\''")}'${line ? ' && ' + line.replace(/"/g, '\\"') : ''}"`], { detached: true, stdio: 'ignore' }).unref();
      } else spawn('x-terminal-emulator', cmd ? ['-e', cmd, ...args] : [], { cwd: dir, detached: true, stdio: 'ignore' }).unref();
      return true;
    } catch (e) { log('terminal failed', e); return false; }
  },
  notify(title, body) {
    try {
      if (TESTING || !Notification.isSupported()) return;
      if (ctx.settings.get('notify.onlyWhenUnfocused', true) && win && win.isFocused()) return;
      const n = new Notification({ title, body: String(body || '').slice(0, 180), silent: false });
      n.on('click', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
      n.show();
    } catch { /* notifications are optional */ }
  },
};

// A plain local path: no NUL, no device or \\?\ namespace, no network share, absolute. Returns the resolved path or ''.
function safeLocalPath(p) {
  if (typeof p !== 'string' || !p || p.length > 1000 || /[\0\r\n]/.test(p)) return '';
  if (z.IS_WIN) {
    if (/^[\\/]{2}/.test(p)) return ''; // \\server\share, \\?\, \\.\
    if (!/^[a-zA-Z]:[\\/]/.test(p)) return '';
    if (/(^|[\\/])(con|prn|aux|nul|com\d|lpt\d)(\.[^\\/]*)?([\\/]|$)/i.test(p)) return '';
  } else if (!p.startsWith('/')) return '';
  return path.resolve(p);
}

/* ------------------------------------------------------------- IPC wrapper */
const handlers = new Map();
const TEST_BLOCKED = new Set(['gh:createRepo', 'gh:connectRepo', 'gh:createPr', 'gh:mergePr', 'gh:login', 'git:push', 'git:sync', 'git:pull', 'git:fetch', 'git:clone', 'git:setRemote', 'procs:kill', 'cfg:login', 'app:installZot']);
function clean(msg) { return String(msg || 'Something went wrong').replace(/\s+at .*$/s, '').slice(0, 600); }
// Payload keys that could reach an object's prototype are removed before any handler sees them.
function stripProto(v, depth = 0) {
  if (!v || typeof v !== 'object' || depth > 64) return v;
  if (Array.isArray(v)) { for (let i = 0; i < v.length && i < 100000; i++) v[i] = stripProto(v[i], depth + 1); return v; }
  if (Object.prototype.hasOwnProperty.call(v, '__proto__')) delete v.__proto__;
  for (const k of Object.keys(v)) v[k] = stripProto(v[k], depth + 1);
  return v;
}
// The page that asks must be Studio's own page, not whatever a window was navigated to.
function isAppUrl(u) {
  try {
    if (DEV_URL) return String(u).startsWith(DEV_URL);
    const a = new URL(u), b = pathToFileURL(pageFile());
    return a.protocol === 'file:' && decodeURIComponent(a.pathname).toLowerCase() === decodeURIComponent(b.pathname).toLowerCase();
  } catch { return false; }
}
function handle(channel, fn) {
  if (handlers.has(channel)) { log('duplicate handler ignored:', channel); return; }
  handlers.set(channel, fn);
}
ipcMain.handle('zs:invoke', async (e, channel, payload) => {
  // Only our own windows may talk to the backend; previews and web pages never can.
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || !windows.has(w) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame || !isAppUrl(e.senderFrame.url)) return { ok: false, error: 'Not allowed.' };
  if (typeof channel !== 'string' || channel.length > 80) return { ok: false, error: 'Not allowed.' };
  try { stripProto(payload); } catch { return { ok: false, error: 'That request could not be read.' }; }
  // Automated runs click at random: they must never reach GitHub, the network or other programs.
  if (TESTING && !process.env.ZOT_STUDIO_ALLOW_LIVE) {
    const p = payload && typeof payload === 'object' ? payload : {};
    // ZOT_STUDIO_ALLOW_LOCAL_GIT: scripted tests that use local folders as remotes may push, pull and fetch.
    const localGit = !!process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT && /^git:(push|sync|pull|fetch|setRemote)$/.test(channel);
    // Commit-and-push and deleting a branch online also reach the network.
    const netWrite = !process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT && ((channel === 'git:commit' && p.push) || (channel === 'git:deleteBranch' && p.remote));
    const live = (TEST_BLOCKED.has(channel) && !localGit) || netWrite || (channel === 'projects:create' && (p.mode === 'clone' || (p.github && p.github !== 'none')));
    if (live) return { ok: false, error: 'Switched off in automated tests.', testBlocked: true };
  }
  // ui:set values are written into the state file on every save: a huge one (50 MB) would make every later save slow.
  // The UI only stores small things there (the last project, the last folder).
  if (channel === 'ui:set' && payload && typeof payload === 'object') {
    let size = 0;
    try { size = serialize(payload.value).length; } catch { size = Infinity; }
    if (size > 64 * 1024) return { ok: false, error: 'That value is too large to remember.' };
  }
  const fn = handlers.get(channel);
  if (!fn) return { ok: false, error: `This part of Zot Studio is not available (${String(channel).slice(0, 40)}).`, missing: true };
  try {
    const r = await fn(payload && typeof payload === 'object' ? payload : {}, { window: w });
    return r === undefined || r === null ? { ok: true } : r;
  } catch (err) {
    log(`handler ${channel} failed`, err);
    return { ok: false, error: clean(err && err.message) };
  }
});

const services = [];
function loadServices() {
  for (const name of ['store', 'git', 'github', 'devserver', 'sitecheck', 'seo', 'zotcfg', 'updates', 'costs', 'checks', 'awareness', 'tasks']) {
    try {
      const svc = require(path.join(__dirname, 'services', name + '.cjs'));
      svc.register(handle, ctx);
      services.push({ name, svc });
    } catch (e) { log(`service ${name} failed to load`, e); }
  }
}
async function shutdownServices() {
  await Promise.all(services.map(async ({ name, svc }) => {
    try {
      for (const fn of ['stopAll', 'dispose', 'shutdown']) if (typeof svc[fn] === 'function') await Promise.race([svc[fn](), new Promise(r => setTimeout(r, 6000))]);
    } catch (e) { log(`service ${name} shutdown failed`, e); }
  }));
}

/* ------------------------------------------------------ app-level handlers */
function overlayFor(t) {
  if (t && t.color) return { color: t.color, symbolColor: t.symbol || '#a3a8ae', height: 48 };
  return t && t.base === 'light' ? { color: '#f7f7f5', symbolColor: '#4d535a', height: 48 } : { color: '#0b0c0e', symbolColor: '#a3a8ae', height: 48 };
}
let versionCache = null;
async function zotVersion(force) {
  if (versionCache && !force) return versionCache;
  const fake = TESTING && process.env.ZOT_STUDIO_FAKE_ZOT && !process.env.ZOT_STUDIO_NO_ZOT;
  const r = fake ? { stdout: 'zot 9.9.9-fake (test)' } : await z.execText(resolveZot(), ['--version'], { timeout: 10000 });
  const txt = (r.stdout || '').trim();
  versionCache = { found: !r.err && /zot/i.test(txt), version: (txt.match(/zot\s+([\w.\-]+)/i) || [])[1] || '', raw: txt.slice(0, 120), path: resolveZot() };
  return versionCache;
}
function registerApp() {
  handle('app:info', async () => {
    const v = await zotVersion(false);
    return { ok: true, version: app.getVersion(), zotVersion: v.version, zotFound: v.found, zotPath: v.path, platform: process.platform, home: os.homedir(), user: os.userInfo().username, userData: app.getPath('userData'), zotHome: z.zotHome(), packaged: app.isPackaged, testing: TESTING };
  });
  handle('app:recheck', async () => { const v = await zotVersion(true); return { ok: true, ...v }; });
  handle('app:pickZot', async () => {
    if (TESTING) return { ok: false, error: 'Not available in tests.' };
    const r = await dialog.showOpenDialog(win, { title: 'Where is zot?', properties: ['openFile'], filters: z.IS_WIN ? [{ name: 'zot', extensions: ['exe'] }] : [] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
    const p = r.filePaths[0];
    const t = await z.execText(p, ['--version'], { timeout: 10000 });
    if (t.err || !/zot/i.test(t.stdout)) return { ok: false, error: 'That file did not answer like zot. Pick zot.exe.' };
    state.zotPath = p; saveState(); versionCache = null;
    return { ok: true, path: p };
  });
  // The official installer, run in a terminal the person can see. Nothing is installed silently.
  handle('app:installZot', async () => {
    const ok = z.IS_WIN
      ? ctx.openTerminal(os.homedir(), 'powershell.exe', ['-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'iwr -useb https://www.zot.sh/install.ps1 | iex'])
      : ctx.openTerminal(os.homedir(), 'bash', ['-c', 'curl -fsSL https://www.zot.sh/install.sh | bash; exec bash']);
    return ok ? { ok: true } : { ok: false, error: 'Could not open a terminal. Install zot from https://www.zot.sh and try again.' };
  });
  handle('app:pickFolder', async ({ start, title }) => {
    if (TESTING) { const next = testNextFolder; testNextFolder = null; return { ok: true, path: next || process.env.ZOT_STUDIO_TEST_FOLDER || null }; }
    const r = await dialog.showOpenDialog(win, { title: title || 'Choose a folder', properties: ['openDirectory', 'createDirectory'], defaultPath: typeof start === 'string' && start ? start : undefined });
    return { ok: true, path: r.canceled ? null : r.filePaths[0] };
  });
  // Saves text the window made (a CSV report) where the person chooses. Only .csv and .txt, nothing else.
  handle('app:saveText', async ({ name, text }) => {
    if (typeof text !== 'string' || text.length > 20 * 1024 * 1024) return { ok: false, error: 'Nothing to save.' };
    const base = String(name || 'export.csv').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 120) || 'export.csv';
    if (!/\.(csv|txt)$/i.test(base)) return { ok: false, error: 'Only .csv and .txt files can be saved here.' };
    if (TESTING) {
      const dir = process.env.ZOT_STUDIO_TEST_FOLDER;
      if (!dir) return { ok: true, canceled: true };
      const f = path.join(dir, base);
      await fsp.writeFile(f, text, 'utf8');
      return { ok: true, path: f };
    }
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), base), filters: [{ name: /\.csv$/i.test(base) ? 'CSV' : 'Text', extensions: [/\.csv$/i.test(base) ? 'csv' : 'txt'] }] });
    if (r.canceled || !r.filePath) return { ok: true, canceled: true };
    try { await fsp.writeFile(r.filePath, '\uFEFF' + text, 'utf8'); } catch (e) { return { ok: false, error: 'The file could not be saved: ' + e.message }; }
    return { ok: true, path: r.filePath };
  });
  handle('app:pickFiles', async ({ images }) => {
    if (TESTING) return { ok: true, files: [] };
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: images ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] : [] });
    return { ok: true, files: r.canceled ? [] : r.filePaths.slice(0, 20) };
  });
  handle('shell:openPath', async ({ path: p }) => { const err = await ctx.openPath(p); return err ? { ok: false, error: err } : { ok: true }; });
  handle('shell:showItem', ({ path: p }) => { ctx.showItem(p); return { ok: true }; });
  handle('shell:openExternal', ({ url }) => { ctx.openExternal(url); return { ok: true }; });
  handle('shell:openTerminal', ({ cwd }) => (ctx.openTerminal(cwd) ? { ok: true } : { ok: false, error: 'Could not open a terminal.' }));
  handle('shell:openEditor', async ({ cwd, file }) => {
    if (TESTING) return { ok: true };
    const target = safeLocalPath(file || cwd);
    if (!target || !fs.existsSync(target)) return { ok: false, error: 'That file or folder no longer exists.' };
    // `code` is a .cmd script, so it runs through cmd.exe. The path is passed inside quotes that cmd does not split,
    // and names cmd would still expand (% and ") are opened as a folder instead: "R&D" or "a&calc" can never run anything.
    if (z.IS_WIN && /["%]/.test(target)) { const e = await ctx.openPath(fs.statSync(target).isDirectory() ? target : path.dirname(target)); return e ? { ok: false, error: e } : { ok: true, fallback: true }; }
    return new Promise(resolve => {
      const p = z.IS_WIN
        ? spawn('cmd.exe', ['/d', '/s', '/c', `"code "${target}""`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true })
        : spawn('code', [target], { detached: true, stdio: 'ignore' });
      p.on('error', async () => { const e = await ctx.openPath(target); resolve(e ? { ok: false, error: 'VS Code was not found.' } : { ok: true, fallback: true }); });
      p.on('spawn', () => { p.unref(); resolve({ ok: true }); });
    });
  });
  handle('win:theme', (t, { window: w }) => {
    nativeTheme.themeSource = t && t.base === 'light' ? 'light' : 'dark';
    if (w === win && z.IS_WIN) { try { w.setTitleBarOverlay(overlayFor(t)); } catch { /* not supported */ } }
    return { ok: true };
  });
  handle('preview:lab', (params) => { openLab(params); return { ok: true }; });
  // Problems the person must know about (data that could not be read or saved). Shown as banners by the window.
  handle('app:notices', () => ({ ok: true, notices: [...notices.values()] }));
  handle('app:noticeDismiss', ({ id }) => { if (typeof id === 'string' && notices.has(id) && id !== 'save') notices.delete(id); return { ok: true }; });
  if (!TESTING) return;
  // ---- test-only hooks: registered only in automated runs, so they do not exist for a person ----
  handle('test:screenshot', async ({ file }, { window: w }) => {
    if (typeof file !== 'string') return { ok: false, error: 'Only in tests.' };
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, (await w.webContents.capturePage()).toPNG());
    return { ok: true };
  });
  handle('test:channels', () => ({ ok: true, channels: [...handlers.keys()].sort() }));
  // The folder the next folder dialog "chooses": only one inside the test folder.
  handle('test:nextFolder', ({ path: p }) => {
    const root = process.env.ZOT_STUDIO_TEST_FOLDER;
    if (!root || typeof p !== 'string' || !path.resolve(p).toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep)) return { ok: false, error: 'Only inside the test folder.' };
    testNextFolder = path.resolve(p);
    return { ok: true };
  });
  handle('test:probe', () => {
    const polluted = [Object.prototype, Array.prototype, Function.prototype, String.prototype].some(p => Object.getOwnPropertyNames(p).some(k => /^(b5|polluted|isAdmin|zsPwn)/i.test(k)));
    const m = process.memoryUsage();
    const lc = (s, ev) => { try { return s.listenerCount(ev); } catch { return -1; } };
    const prev = session.fromPartition('preview');
    return { ok: true, polluted, objKeys: Object.keys({}).length, rss: m.rss, heap: m.heapUsed, handles: (process._getActiveHandles ? process._getActiveHandles().length : -1), kids: [...tracked.values()], pid: process.pid,
      previewDownloadListeners: lc(prev, 'will-download'), defaultDownloadListeners: lc(session.defaultSession, 'will-download'), warnings: warnings.slice(-10), guestsWatched: guestWatch.size, guestLimitMb: GUEST_MEM_LIMIT_KB / 1024 };
  });
  handle('test:stateInfo', async () => { await writeStateNow(); return { ok: true, mainGuard: !!mainGuard, bakGuard, mainGood, saveFails, notices: [...notices.keys()], projects: state.projects.length, file: stateFile() }; });
  // Real keyboard input (not a synthetic DOM event): key names as in Electron's accelerator keyCodes, e.g. 'Tab', 'Escape'.
  handle('test:key', async (p, { window: w }) => {
    const keys = Array.isArray(p && p.keys) ? p.keys.slice(0, 200) : [];
    for (const k of keys) {
      const keyCode = String(k.key || k), modifiers = Array.isArray(k.mods) ? k.mods : [];
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (keyCode.length === 1) w.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await new Promise(r => setTimeout(r, +(p && p.gap) || 30));
    }
    return { ok: true, sent: keys.length };
  });
  handle('test:crashRenderer', (_p, { window: w }) => { setTimeout(() => { try { w.webContents.forcefullyCrashRenderer(); } catch { /* gone */ } }, 300); return { ok: true }; });
  handle('test:hangRenderer', (p, { window: w }) => { setTimeout(() => { try { w.webContents.executeJavaScript(`(()=>{const t=Date.now();while(Date.now()-t<${Math.min(+(p && p.ms) || 3000, 40000)}){}})()`).catch(() => {}); } catch { /* gone */ } }, 100); return { ok: true }; });
  // A second hidden window of ours: (1) Studio's page tries to navigate itself away, (2) a foreign page is forced into
  // it from the main side and asks the bridge. Reports what happened, then closes. Nothing is shown.
  handle('test:foreignPage', async (p) => {
    const url = String((p && p.url) || 'file:///C:/Windows/win.ini');
    const tw = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, spellcheck: false } });
    hardenWindow(tw);
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const out = {};
    try {
      await tw.loadFile(pageFile()).catch(() => {});
      await wait(1500);
      out.appUrl = tw.webContents.getURL();
      await tw.webContents.executeJavaScript(`setTimeout(() => { location.href = ${JSON.stringify(url)}; }, 10); 1`).catch(() => {});
      await wait(1500);
      out.afterSelfNav = tw.webContents.getURL();
      await tw.webContents.loadURL(url).catch(e => { out.loadErr = String(e.message).slice(0, 80); });
      await wait(800);
      out.forcedUrl = tw.webContents.getURL();
      out.bridge = await tw.webContents.executeJavaScript(`(async () => { if (!window.zot) return 'no bridge'; try { return JSON.stringify(await window.zot.invoke('app:info', {})); } catch (e) { return 'threw ' + e.message; } })()`).catch(e => 'exec failed ' + e.message);
    } finally { try { tw.destroy(); } catch { /* gone */ } }
    return { ok: true, ...out };
  });
}

/* ----------------------------------------------------------------- windows */
// Tests may point at their own build folder, so parallel test runs do not share one dist.
const distDir = () => (TESTING && process.env.ZOT_STUDIO_DIST ? path.resolve(process.env.ZOT_STUDIO_DIST) : path.join(__dirname, '..', 'dist'));
const pageFile = () => path.join(distDir(), MOCKUP ? 'mockup.html' : 'index.html');
const PREVIEW_PARTITIONS = ['preview', 'preview-lab'];
// Session-level rules are set once per session, never per attached preview: a listener per attach would pile up on the
// shared session over a long day (MaxListenersExceededWarning). A preview may still use a session set up later (any
// partition the attach rule lets through), so the guest's own session is checked against this set.
const hardenedSessions = new WeakSet();
function hardenPreviewSession(s) {
  if (!s || hardenedSessions.has(s)) return;
  hardenedSessions.add(s);
  s.setPermissionRequestHandler((_wc, _perm, cb) => { try { cb(false); } catch { /* answered */ } });
  s.setPermissionCheckHandler(() => false);
  s.on('will-download', (ev) => ev.preventDefault());
  s.webRequest.onHeadersReceived(stripFrameHeaders);
  // A local https dev server with its own (self-signed) certificate can be previewed. Only in preview sessions and only
  // for local hosts; every other certificate is checked by Chromium as usual (-3 = use Chromium's own verdict).
  s.setCertificateVerifyProc((req, cb) => { try { cb(req.errorCode !== 0 && isLocalHost(req.hostname) ? 0 : -3); } catch { /* answered */ } });
}
function hardenSessions() {
  for (const name of PREVIEW_PARTITIONS) {
    try { hardenPreviewSession(session.fromPartition(name)); } catch (e) { log('preview session setup failed', e); }
  }
  try {
    const s = session.defaultSession;
    // Studio's own page needs to write to the clipboard; nothing else (camera, location, notifications from the page).
    const allowed = (wc, perm) => perm === 'clipboard-sanitized-write' && !!wc && isAppUrl(wc.getURL());
    s.setPermissionRequestHandler((wc, perm, cb) => { try { cb(allowed(wc, perm)); } catch { /* answered */ } });
    s.setPermissionCheckHandler((wc, perm) => allowed(wc, perm));
    s.on('will-download', (ev) => ev.preventDefault());
    s.webRequest.onHeadersReceived(stripFrameHeaders);
  } catch (e) { log('session setup failed', e); }
}
// A host on this computer or the local network: an exact name or a literal private address, never "localhost.evil.com".
function isLocalHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [+m[1], +m[2]];
  if ([m[1], m[2], m[3], m[4]].some(x => +x > 255)) return false;
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}
// Local previews must be embeddable: drop frame-blocking headers for local pages only.
function stripFrameHeaders(d, cb) {
  try {
    let host = '';
    try { host = new URL(d.url).hostname; } catch { /* not a URL */ }
    if (d.resourceType !== 'subFrame' || !isLocalHost(host)) return cb({});
    const h = { ...d.responseHeaders };
    for (const k of Object.keys(h)) if (/^(x-frame-options|content-security-policy)$/i.test(k)) delete h[k];
    cb({ responseHeaders: h });
  } catch { cb({}); }
}
// Replaces print() in one frame's page (run in every frame of a preview, see did-attach-webview).
const NO_PRINT = `(() => { try { Object.defineProperty(window, 'print', { value: function print() {}, writable: false, configurable: false }); } catch (e) { try { window.print = function print() {}; } catch (e2) {} } return String(window.print).includes('[native code]') ? 'native' : 'replaced'; })()`;
// A preview of a huge or runaway page can hold gigabytes in its renderer. Above the limit the guest's renderer is
// stopped (the preview shows "crashed" with a Reload button; the dev server and the project are not touched).
// 3 GB: far above a normal page (a 50 MB test page used 1.4 to 2.2 GB), so it only stops runaway pages. Tests may lower it.
const GUEST_MEM_LIMIT_KB = ((TESTING && +process.env.ZOT_STUDIO_GUEST_MEM_MB) || 3072) * 1024;
const guestWatch = new Set();
let guestTimer = null;
function watchGuestMemory(wc) {
  guestWatch.add(wc);
  wc.once('destroyed', () => guestWatch.delete(wc));
  if (guestTimer) return;
  guestTimer = setInterval(() => {
    if (!guestWatch.size) { clearInterval(guestTimer); guestTimer = null; return; }
    let metrics = [];
    try { metrics = app.getAppMetrics(); } catch { return; }
    for (const g of [...guestWatch]) {
      try {
        if (g.isDestroyed() || g.isCrashed()) continue;
        const pid = g.getOSProcessId();
        const m = metrics.find(x => x.pid === pid);
        const kb = m && m.memory ? m.memory.workingSetSize : 0;
        if (kb > GUEST_MEM_LIMIT_KB) {
          log(`a preview used ${Math.round(kb / 1024)} MB (limit ${Math.round(GUEST_MEM_LIMIT_KB / 1024)} MB); its page was stopped`);
          g.forcefullyCrashRenderer();
          emit('preview:memoryStopped', { url: String(g.getURL()).slice(0, 300), mb: Math.round(kb / 1024) });
        }
      } catch { /* gone */ }
    }
  }, 5000);
  if (guestTimer.unref) guestTimer.unref();
}
function hardenWindow(w) {
  windows.add(w);
  w.on('closed', () => windows.delete(w));
  w.webContents.setWindowOpenHandler(({ url }) => { ctx.openExternal(url); return { action: 'deny' }; });
  // The window only ever shows Studio's own page. A link, a dropped file, a form or a script cannot replace it.
  const guard = (e, url) => { if (!isAppUrl(url)) { e.preventDefault(); log('blocked a navigation of the window to', String(url).slice(0, 120)); if (/^https?:\/\//i.test(url)) ctx.openExternal(url); } };
  w.webContents.on('will-navigate', guard);
  w.webContents.on('will-redirect', guard);
  w.webContents.on('will-frame-navigate', (e) => { try { if (!e.isMainFrame && !/^(https?:|about:)/i.test(String(e.url))) e.preventDefault(); } catch { /* older event shape */ } });
  // Previews run in <webview>: no preload, no Node, their own storage, http(s) only.
  w.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload; delete prefs.preloadURL;
    prefs.nodeIntegration = false; prefs.nodeIntegrationInSubFrames = false; prefs.contextIsolation = true; prefs.sandbox = true; prefs.webSecurity = true;
    prefs.allowRunningInsecureContent = false; prefs.webviewTag = false; prefs.experimentalFeatures = false;
    delete params.allowpopups;
    if (!/^https?:\/\//i.test(params.src || '') && params.src !== 'about:blank') e.preventDefault();
    else if (!PREVIEW_PARTITIONS.includes(String(params.partition || prefs.partition || ''))) { params.partition = 'preview'; prefs.partition = 'preview'; }
  });
  w.webContents.on('did-attach-webview', (_e, wc) => {
    // Per guest (these die with the guest); session-level rules are set once (hardenPreviewSession).
    try { hardenPreviewSession(wc.session); } catch (e) { log('preview session setup failed', e); }
    wc.setWindowOpenHandler(({ url }) => { ctx.openExternal(url); return { action: 'deny' }; });
    wc.on('will-navigate', (ev, url) => { if (!/^https?:\/\//i.test(url)) ev.preventDefault(); });
    wc.on('will-redirect', (ev, url) => { if (!/^https?:\/\//i.test(url)) ev.preventDefault(); });
    // A page's "leave this page?" guard never traps a preview: preventDefault here lets the unload go ahead (no dialog).
    // (ZOT_STUDIO_TEST_KEEP_UNLOAD_GUARD exists only so a test can show what happens without this line.)
    if (!(TESTING && process.env.ZOT_STUDIO_TEST_KEEP_UNLOAD_GUARD)) wc.on('will-prevent-unload', (ev) => ev.preventDefault());
    // A previewed page must not open the system print dialog: print() becomes a no-op on every load (also in its
    // frames: each frame's own document is replaced by NO_PRINT through mainFrame.framesInSubtree).
    const noPrint = () => { try { for (const f of wc.mainFrame.framesInSubtree) f.executeJavaScript(NO_PRINT, true).catch(() => {}); } catch { /* navigating */ } };
    wc.on('dom-ready', noPrint);
    wc.on('did-frame-finish-load', noPrint);
    watchGuestMemory(wc);
  });
  // A renderer that dies must not leave a blank window: reload it, everything important is on disk.
  // Up to 3 times in 5 minutes; a window that keeps crashing is not reloaded in a tight loop.
  let crashes = [];
  w.webContents.on('render-process-gone', (_e, d) => {
    log('renderer gone:', d && d.reason);
    if (!d || d.reason === 'clean-exit' || w.isDestroyed() || quitting) return;
    const now = Date.now();
    crashes = crashes.filter(t => now - t < 5 * 60000);
    crashes.push(now);
    if (crashes.length <= 3) { setTimeout(() => { try { if (!w.isDestroyed()) w.webContents.reload(); } catch (e) { log('reload failed', e); } }, 250); return; }
    log('the window crashed more than 3 times in 5 minutes');
    if (TESTING) return;
    dialog.showMessageBox(w, { type: 'error', title: 'Zot Studio', message: 'This window keeps stopping.', detail: 'Your chats and projects are saved. Reload the window, or close Zot Studio and start it again.', buttons: ['Reload', 'Close Zot Studio'], defaultId: 0, cancelId: 1 })
      .then(r => { if (r.response === 0) { crashes = []; if (!w.isDestroyed()) w.webContents.reload(); } else quitCleanly(0); }).catch(() => {});
  });
  let hangTimer = null;
  w.on('unresponsive', () => {
    log('window unresponsive');
    clearTimeout(hangTimer);
    if (TESTING) return;
    hangTimer = setTimeout(() => {
      if (w.isDestroyed()) return;
      dialog.showMessageBox(w, { type: 'warning', title: 'Zot Studio', message: 'The window is not responding.', detail: 'Running chats keep working in the background and everything is saved. You can wait, or reload the window.', buttons: ['Wait', 'Reload the window'], defaultId: 0, cancelId: 0 })
        .then(r => { if (r.response === 1 && !w.isDestroyed()) w.webContents.forcefullyCrashRenderer(); }).catch(() => {});
    }, 10000);
  });
  w.on('responsive', () => { clearTimeout(hangTimer); log('window responsive again'); });
}
function openLab(params) {
  if (TESTING && !process.env.ZOT_STUDIO_LAB_SHOT) return;
  const safe = {};
  for (const [k, v] of Object.entries(params && typeof params === 'object' ? params : {})) if (/^[a-zA-Z]{1,14}$/.test(k) && (typeof v === 'string' || typeof v === 'number')) safe[k] = String(v).slice(0, 400);
  const lw = new BrowserWindow({
    width: 1500, height: 960, minWidth: 720, minHeight: 480, title: 'Preview Lab', backgroundColor: '#0b0c0e', autoHideMenuBar: true, show: false, icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, webviewTag: true, spellcheck: false },
  });
  lw.setMenuBarVisibility(false);
  lw.once('ready-to-show', () => { if (!TESTING) lw.show(); else if (!process.env.ZOT_STUDIO_TEST_HIDDEN) lw.showInactive(); });
  hardenWindow(lw);
  const hash = 'lab?' + new URLSearchParams(safe).toString();
  if (DEV_URL) lw.loadURL(`${DEV_URL}${MOCKUP ? 'mockup.html' : ''}#${hash}`); else lw.loadFile(pageFile(), { hash });
  if (process.env.ZOT_STUDIO_LAB_SHOT) runSteps(lw, process.env.ZOT_STUDIO_LAB_SHOT, 'lab').then(() => { try { lw.close(); } catch { /* gone */ } });
}

// Test hook: runs a script of steps (split by "// ---") inside a window.
async function runSteps(w, file, tag) {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  await new Promise(r => (w.webContents.isLoading() ? w.webContents.once('did-finish-load', r) : r()));
  w.webContents.on('console-message', (_e, level, message) => { if (level >= 2) console.log(`[${tag}-renderer]`, message); });
  await wait(+(process.env.ZOT_STUDIO_SHOT_WAIT || 2500));
  let steps = [];
  try { steps = fs.readFileSync(file, 'utf8').split(/^\/\/ ---$/m); } catch (e) { console.log(`[${tag}-js] cannot read steps`, e.message); }
  // A page that loaded again by itself (a renderer crash that was revived) gets the test library again (step 0).
  let loads = 0, seen = 0, gone = 0, goneSeen = 0, loadsAtGone = 0;
  w.webContents.on('did-finish-load', () => { loads++; });
  w.webContents.on('render-process-gone', () => { gone++; loadsAtGone = loads; });
  // executeJavaScript never settles when the page dies underneath it: every call races the crash and a time limit.
  const exec = (code, ms = +(process.env.ZOT_STUDIO_STEP_TIMEOUT || 180000)) => new Promise(resolve => {
    const g0 = gone;
    const t = setInterval(() => { if (gone !== g0 || w.isDestroyed()) { clearInterval(t); clearTimeout(t2); resolve('ERR the page stopped during this step'); } }, 100);
    const t2 = setTimeout(() => { clearInterval(t); resolve('ERR step took longer than ' + ms + ' ms'); }, ms);
    w.webContents.executeJavaScript(code).then(v => { clearInterval(t); clearTimeout(t2); resolve(v); }, e => { clearInterval(t); clearTimeout(t2); resolve('ERR ' + e.message); });
  });
  const pageBack = async () => { for (let i = 0; i < 150 && !w.isDestroyed() && (w.webContents.isCrashed() || w.webContents.isLoadingMainFrame()); i++) await wait(100); };
  for (const step of steps) {
    if (w.isDestroyed()) break;
    // After a crash the page is reloaded a moment later: wait for that load to finish, not only for the crash to pass.
    if (gone !== goneSeen) { for (let i = 0; i < 150 && !w.isDestroyed() && loads <= loadsAtGone; i++) await wait(100); goneSeen = gone; }
    if ((loads !== seen || w.webContents.isCrashed()) && step !== steps[0]) { await pageBack(); await wait(1200); await exec(steps[0], 15000); seen = loads; }
    const res = await exec(step);
    // A relative shot path is relative to the repository root (where the step files live).
    if (typeof res === 'string' && res.startsWith('shot:')) { const shot = path.resolve(__dirname, '..', res.slice(5)); fs.writeFileSync(shot, (await w.webContents.capturePage()).toPNG()); console.log(`[${tag}-shot] saved`, shot); }
    else if (typeof res === 'string' && res.startsWith('wait:')) await wait(+res.slice(5));
    else if (typeof res === 'string' && res.startsWith('size:')) { const [sw, sh] = res.slice(5).split('x').map(Number); w.setMinimumSize(400, 300); w.setContentSize(sw, sh); await wait(500); }
    else if (res === 'reload') { await new Promise(r => { w.webContents.once('did-finish-load', r); w.webContents.reload(); }); await wait(1500); await exec(steps[0], 15000); seen = loads; }
    else if (res !== undefined) console.log(`[${tag}-js]`, typeof res === 'string' ? res : JSON.stringify(res));
    await wait(+(process.env.ZOT_STUDIO_SHOT_STEP || 250));
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 560,
    backgroundColor: '#0b0c0e', title: MOCKUP ? 'Zot Studio (mockup)' : 'Zot Studio',
    titleBarStyle: 'hidden', titleBarOverlay: process.platform === 'darwin' ? undefined : overlayFor(null),
    trafficLightPosition: { x: 14, y: 13 }, icon: path.join(__dirname, '..', 'build', 'icon.png'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false, webviewTag: true },
  });
  hardenWindow(win);
  // Automated runs never take the keyboard or come to the front of the person's screen.
  win.once('ready-to-show', () => { if (!TESTING) win.show(); else if (!process.env.ZOT_STUDIO_TEST_HIDDEN) win.showInactive(); });
  win.on('closed', () => { win = null; });
  if (TESTING) {
    win.webContents.on('did-start-navigation', (_e, url, inPlace, isMain) => { if (isMain && !inPlace) console.log('[main] page navigation:', String(url).slice(-60)); });
    runSteps(win, process.env.ZOT_STUDIO_SHOT_JS || '', 'shot').then(async () => {
      try { if (win && !win.isDestroyed()) { fs.writeFileSync(process.env.ZOT_STUDIO_SHOT, (await win.webContents.capturePage()).toPNG()); console.log('[shot] saved', process.env.ZOT_STUDIO_SHOT); } } catch (e) { console.log('[shot] failed', e.message); }
      await quitCleanly(0);
    });
  }
  if (DEV_URL) win.loadURL(DEV_URL + (MOCKUP ? 'mockup.html' : '')); else win.loadFile(pageFile());
}

/* ---------------------------------------------------------------- lifecycle */
let quitting = false;
async function quitCleanly(code) {
  if (quitting) return;
  quitting = true;
  try { await shutdownServices(); } catch (e) { log('shutdown failed', e); }
  flushStateSync();
  try { writeDraftsSync(); } catch (e) { log('final drafts save failed', e); }
  try { clearTimeout(childFileWrite); fs.unlinkSync(childFile()); } catch { /* nothing recorded */ }
  // Last of all: a downloaded update installs now that everything is saved and stopped.
  try { const u = services.find(s => s.name === 'updates'); if (u) u.svc.atExit(); } catch (e) { log('update at exit failed', e); }
  app.exit(code || 0);
}

// What a crashed or killed earlier session left running (zot runs, dev servers) is stopped at the next start.
// A process is only stopped when it is provably the same one: same program and started within seconds of the record.
function cleanupOrphans() {
  if (!z.IS_WIN) return;
  let files = [];
  const ud = app.getPath('userData');
  // The record of the earlier session is claimed under a name of its own first: this session writes children.json
  // again as soon as it starts a process, and that new record must never be deleted by this cleanup.
  try { if (fs.existsSync(path.join(ud, 'children.json'))) fs.renameSync(path.join(ud, 'children.json'), path.join(ud, `children-${process.pid}-${Date.now()}.json`)); } catch { /* another copy holds it */ }
  try { files = fs.readdirSync(ud).filter(n => /^children-\d+-\d+\.json$/.test(n)).map(n => path.join(ud, n)); } catch { return; }
  const recs = [];
  for (const f of files) {
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && Array.isArray(j.kids)) recs.push({ f, j }); else fs.unlinkSync(f); } catch { try { fs.unlinkSync(f); } catch { /* locked */ } }
  }
  const pids = [...new Set(recs.flatMap(r => [r.j.owner, ...r.j.kids.map(k => k.pid)]).filter(n => Number.isInteger(n) && n > 4))];
  if (!pids.length) { for (const r of recs) { try { fs.unlinkSync(r.f); } catch { /* fine */ } } return; }
  const ps = `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { try { '{0}|{1}|{2}' -f $_.Id, $_.ProcessName, ([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds() } catch {} }`;
  cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 }, (err, out) => {
    const live = new Map();
    for (const line of String(out || '').split(/\r?\n/)) { const [id, name, t] = line.trim().split('|'); if (id) live.set(+id, { name: String(name).toLowerCase(), start: +t }); }
    for (const r of recs) {
      if (r.j.owner === process.pid) continue;
      const o = live.get(r.j.owner);
      // The session that wrote the record is still running (two test copies on one profile): leave its processes alone.
      if (o && Math.abs(o.start - (r.j.ownerStart || 0)) < 30000) continue;
      let left = 0;
      for (const k of r.j.kids) {
        const p = live.get(k.pid);
        const same = p && Math.abs(p.start - k.at) < 5000 && (!k.file || p.name === String(k.file).toLowerCase().replace(/\.exe$/, ''));
        if (!same) continue;
        left++;
        log(`stopping a process left behind by an earlier session: ${k.file} pid ${k.pid}`);
        try { cp.execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(k.pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }, () => {}); } catch { /* gone */ }
      }
      if (left) notice('orphans', 'info', `Zot Studio did not close properly last time. It stopped ${left} program${left === 1 ? '' : 's'} (zot or a dev server) that were still running in the background.`, []);
      try { fs.unlinkSync(r.f); } catch { /* locked */ }
    }
  });
}
if (TESTING) setTimeout(() => { console.log('[main] test watchdog: run took too long, exiting'); quitCleanly(3); }, +(process.env.ZOT_STUDIO_TEST_TIMEOUT || 240000)).unref();
// Node warnings (for example MaxListenersExceededWarning) are logged, and kept for the test probe.
const warnings = [];
process.on('warning', (w) => { warnings.push(String((w && w.name) || '') + ': ' + String((w && w.message) || '').slice(0, 160)); if (warnings.length > 50) warnings.shift(); log('warning', w && w.name, w && w.message); });
process.on('uncaughtException', (e) => { log('uncaught', e); });
process.on('unhandledRejection', (e) => { log('unhandled rejection', e); });

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  loadState();
  cleanupOrphans();
  hardenSessions();
  registerApp();
  registerDrafts();
  loadServices();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('before-quit', (e) => { if (!quitting) { e.preventDefault(); quitCleanly(0); } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') quitCleanly(0); });
