'use strict';
// Backups of the person's data. zotcfg.cjs owns the cfg:* channels and hands every function here complete options
// (its opts()). A backup copies zot's chats, Studio's attachments and Studio's top-level .json files into a time-named folder,
// never a credential file and never the per-version state copies. Restore only adds what is missing. Every function
// resolves { ok: false, error } on failure.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
// The per-version copies of the state file (studio-state.before-<version>.json) stay out of backups.
const SNAPSHOT_PREFIX = require('../state-snapshot.cjs').PREFIX.toLowerCase();

const IS_WIN = process.platform === 'win32';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const emsg = (e) => String((e && e.message) || e);
const fail = (error, extra) => ({ ok: false, error: String(error), ...(extra || {}) });
const pkey = (p) => { const r = path.resolve(String(p)); return IS_WIN ? r.toLowerCase() : r; };
const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

const BACKUP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const NEVER_COPY = /^(mcp-)?auth\.json/i;
const BIG = 500 * 1024 * 1024;
const KEEP_DEFAULT = 10;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const MAX_STATE = 50 * 1024 * 1024;
const PARTIAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.partial$/;
const STALE_PARTIAL = 6 * HOUR;

async function measure(dir, cap) {
  const res = { files: 0, bytes: 0, sessions: 0, truncated: false };
  const stack = [dir];
  let seen = 0;
  while (stack.length) {
    const d = stack.pop();
    let ents;
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (++seen > cap) { res.truncated = true; return res; }
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) {
        try { res.bytes += (await fsp.stat(full)).size; res.files++; if (/\.jsonl$/i.test(e.name)) res.sessions++; } catch { /* vanished */ }
      }
    }
  }
  return res;
}

async function listBackups(dir) {
  let ents;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of ents) {
    if (!e.isDirectory() || !BACKUP_RE.test(e.name)) continue;
    const file = path.join(dir, e.name);
    let bytes = null;
    let files = null;
    try {
      const m = JSON.parse(await fsp.readFile(path.join(file, 'backup.json'), 'utf8'));
      if (Number.isFinite(m.bytes)) bytes = m.bytes;
      if (Number.isFinite(m.files)) files = m.files;
    } catch { /* measured below */ }
    if (bytes === null) { const m = await measure(file, 50000); bytes = m.bytes; files = m.files; }
    const t = e.name.replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1:$2:$3.$4Z');
    out.push({ file, name: e.name, bytes, files, time: t });
  }
  out.sort((a, b) => (a.name < b.name ? 1 : -1));
  return out;
}

async function dataInfo(_p, o) {
  if (!o.userData) return fail('The Studio data folder is not known.');
  const sessionsDir = path.join(o.home, 'sessions');
  const m = await measure(sessionsDir, 200000);
  const t = backupTarget(o);
  return {
    ok: true, sessionsDir, sessionCount: m.sessions, sessionBytes: m.bytes, sessionsTruncated: m.truncated, studioDir: o.userData,
    backupsDir: t.dir, folder: t.chosen, machine: machineName(o), auto: setting(o, 'data.autoBackup', true), keep: keepCount(o),
    backups: await allBackups(o), lastAuto,
  };
}

/* backups: where, how many, which ones */
const setting = (o, k, def) => { try { return o.settings ? o.settings.get(k, def) : def; } catch { return def; } };
// The computer's name names its subfolder in a chosen folder, so several computers can share one synced folder
// (OneDrive, Google Drive) without removing each other's backups.
function machineName(o) { return String((o && o.machine) || os.hostname() || 'this-computer').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'this-computer'; }
const SHARED_SUB = 'Zot Studio backups';
function backupTarget(o) {
  const v = setting(o, 'data.backupFolder', '');
  const chosen = typeof v === 'string' && v.trim() && path.isAbsolute(v.trim()) ? path.resolve(v.trim()) : '';
  if (chosen) return { dir: path.join(chosen, SHARED_SUB, machineName(o)), chosen, root: path.join(chosen, SHARED_SUB) };
  return { dir: path.join(o.userData, 'backups'), chosen: '', root: null };
}
function keepCount(o) { const n = setting(o, 'data.keepBackups', KEEP_DEFAULT); return Number.isInteger(n) && n >= 1 && n <= 100 ? n : KEEP_DEFAULT; }
// A backup folder inside what is backed up would copy itself into itself.
function badBackupPlace(dir, o) {
  for (const inner of [path.join(o.home, 'sessions'), o.userData && path.join(o.userData, 'media')].filter(Boolean)) {
    if (within(pkey(dir), pkey(inner))) return `The backup folder cannot be inside ${inner}: the backup would copy itself.`;
  }
  return '';
}
// Every backup that can be restored: this computer's, Studio's own folder, and other computers' in the chosen folder.
async function allBackups(o) {
  const t = backupTarget(o);
  const me = machineName(o);
  const out = [];
  const seen = new Set();
  const add = async (dir, machine, mine) => {
    if (seen.has(pkey(dir))) return;
    seen.add(pkey(dir));
    for (const b of await listBackups(dir)) out.push({ ...b, machine, mine });
  };
  await add(t.dir, me, true);
  if (o.userData) await add(path.join(o.userData, 'backups'), me, !t.chosen);
  if (t.root) {
    let ents = [];
    try { ents = await fsp.readdir(t.root, { withFileTypes: true }); } catch { /* not there yet */ }
    for (const e of ents) if (e.isDirectory() && e.name !== me) await add(path.join(t.root, e.name), e.name, false);
  }
  out.sort((a, b) => (a.name < b.name ? 1 : -1));
  return out;
}

// Copies one file without ever blocking the program that writes it. fs.copyFile (CopyFileW on Windows) opens the
// source without write sharing: zot appending a line to a chat at that moment would fail with EBUSY and lose it.
// A read stream opens the file with full sharing, so zot keeps writing and the copy is a clean prefix of the file.
function copyShared(from, to) {
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(from);
    const ws = fs.createWriteStream(to);
    let done = false;
    const end = (e) => { if (done) return; done = true; if (e) { rs.destroy(); ws.destroy(); reject(e); } else resolve(); };
    rs.on('error', end);
    ws.on('error', end);
    ws.on('finish', () => end());
    rs.pipe(ws);
  });
}

async function copyTree(src, dst, stat) {
  let ents;
  try { ents = await fsp.readdir(src, { withFileTypes: true }); } catch { return; }
  await fsp.mkdir(dst, { recursive: true });
  for (const e of ents) {
    const from = path.join(src, e.name);
    const to = path.join(dst, e.name);
    if (e.isDirectory()) await copyTree(from, to, stat);
    else if (e.isFile()) {
      if (NEVER_COPY.test(e.name)) { stat.skipped++; continue; }
      try {
        const s = await fsp.stat(from);
        if (s.size > BIG) { stat.skipped++; stat.tooBig++; if (stat.bigNames.length < 20) stat.bigNames.push(path.relative(stat.root, from)); continue; }
        await copyShared(from, to);
        stat.files++; stat.bytes += s.size;
      } catch { stat.failed++; if (stat.failedNames.length < 20) stat.failedNames.push(path.relative(stat.root, from)); }
    }
    // links are not followed: a backup never leaves the folders it was asked to copy
  }
}

// A backup cut short (Studio closed or the computer turned off) leaves "<name>.partial". Those older than 6 hours are
// removed: only in the folder this backup writes to, and only by the name backupNow gives them (links are not followed).
async function removeStalePartials(dir) {
  let ents = [];
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (!e.isDirectory() || !PARTIAL_RE.test(e.name)) continue;
    const f = path.join(dir, e.name);
    try {
      if (Date.now() - (await fsp.lstat(f)).mtimeMs > STALE_PARTIAL) await fsp.rm(f, { recursive: true, force: true });
    } catch { /* next time */ }
  }
}

let backupRunning = null;
function backupNow(p, o) {
  // protect: a backup that must survive the clean-up below (the one a restore is about to read).
  const protect = isObj(p) && typeof p.protect === 'string' ? pkey(p.protect) : '';
  // reason: why the backup was made ('update 1.5.0'), written to its backup.json.
  const reason = isObj(p) && typeof p.reason === 'string' && p.reason ? { reason: p.reason.slice(0, 80) } : {};
  if (!o.userData) return Promise.resolve(fail('The Studio data folder is not known.'));
  if (backupRunning) return backupRunning;
  const job = (async () => {
    const t = backupTarget(o);
    const dir = t.dir;
    if (t.chosen) {
      // A chosen folder that is gone (a USB disk, a cloud folder not set up on this computer) is never created anew.
      let st = null;
      try { st = await fsp.stat(t.chosen); } catch { /* checked below */ }
      if (!st || !st.isDirectory()) return fail(`The backup folder cannot be reached: ${t.chosen}. Connect it, or choose another folder in Settings, Data & backup.`, { unreachable: true });
    }
    const bad = badBackupPlace(dir, o);
    if (bad) return fail(bad);
    try { await fsp.mkdir(dir, { recursive: true }); } catch (e) {
      const code = (e && e.code) || 'error';
      return fail(code === 'EEXIST' || code === 'ENOTDIR' ? `The backup could not be written: ${dir} is a file, not a folder. Move or rename that file and try again.` : `The backups folder could not be created (${code}): ${dir}`);
    }
    await removeStalePartials(dir);
    let at = Date.now();
    let name;
    for (;;) {
      name = new Date(at).toISOString().replace(/:/g, '-').replace('.', '-');
      if (!fs.existsSync(path.join(dir, name)) && !fs.existsSync(path.join(dir, `${name}.partial`))) break;
      at++;
    }
    const tmp = path.join(dir, `${name}.partial`);
    // Names (relative to the sessions folder) of what could not be copied, so the person learns WHICH chat is missing.
    const stat = { files: 0, bytes: 0, skipped: 0, tooBig: 0, failed: 0, bigNames: [], failedNames: [], root: path.join(o.home, 'sessions') };
    try {
      await fsp.mkdir(tmp, { recursive: true });
      await copyTree(path.join(o.home, 'sessions'), path.join(tmp, 'sessions'), stat);
      // Attachments (pictures and files sent in chats) live in Studio's media folder.
      stat.root = o.userData;
      await copyTree(path.join(o.userData, 'media'), path.join(tmp, 'media'), stat);
      // Studio's own state: the top-level .json files of its data folder (never a credential file).
      let ents = [];
      try { ents = await fsp.readdir(o.userData, { withFileTypes: true }); } catch { /* nothing to copy */ }
      for (const e of ents) {
        if (!e.isFile() || !/\.json$/i.test(e.name) || NEVER_COPY.test(e.name)) continue;
        if (e.name.toLowerCase().startsWith(SNAPSHOT_PREFIX)) continue;
        try {
          const s = await fsp.stat(path.join(o.userData, e.name));
          if (s.size > BIG) { stat.skipped++; stat.tooBig++; if (stat.bigNames.length < 20) stat.bigNames.push(`studio/${e.name}`); continue; }
          await fsp.mkdir(path.join(tmp, 'studio'), { recursive: true });
          await copyShared(path.join(o.userData, e.name), path.join(tmp, 'studio', e.name));
          stat.files++; stat.bytes += s.size;
        } catch { stat.failed++; if (stat.failedNames.length < 20) stat.failedNames.push(`studio/${e.name}`); }
      }
      await fsp.writeFile(path.join(tmp, 'backup.json'), JSON.stringify({ time: new Date(at).toISOString(), ...reason, files: stat.files, bytes: stat.bytes, skipped: stat.skipped, failed: stat.failed, tooBig: stat.tooBig, notCopied: [...stat.bigNames, ...stat.failedNames] }, null, 2) + '\n');
      await fsp.rename(tmp, path.join(dir, name));
    } catch (e) {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
      const code = (e && e.code) || '';
      return fail(code === 'ENOSPC' ? 'The backup could not be written: the disk is full.' : code === 'EPERM' || code === 'EACCES' || code === 'EROFS' ? `The backup could not be written: Studio is not allowed to write to ${dir} (${code}).` : `The backup could not be written (${code || emsg(e)}).`);
    }
    // Keep the newest few (Settings). Only folders this function created (by name pattern) are ever removed, and only
    // in this computer's own folder.
    const all = await listBackups(dir);
    const removed = [];
    for (const b of all.slice(keepCount(o)).filter(x => pkey(x.file) !== protect)) { try { await fsp.rm(b.file, { recursive: true, force: true }); removed.push(b.name); } catch { /* next time */ } }
    o.audit('data.backup', { folder: path.join(dir, name), files: stat.files });
    // tooBig/failed: chats that are NOT in this backup. The window has to say so, a plain "Backup created" would mislead.
    return { ok: true, folder: path.join(dir, name), files: stat.files, bytes: stat.bytes, skipped: stat.skipped, failed: stat.failed, tooBig: stat.tooBig, notCopied: [...stat.bigNames, ...stat.failedNames], removed };
  })().catch(e => fail(emsg(e)));
  backupRunning = job;
  job.then(() => { if (backupRunning === job) backupRunning = null; });
  return job;
}

// The backup folder: chosen once (a OneDrive or Google Drive folder keeps the backups off this disk), checked here.
async function setBackupFolder(p, o) {
  if (!o.settings || typeof o.settings.set !== 'function') return fail('Studio settings are not available.');
  const raw = isObj(p) && typeof p.path === 'string' ? p.path.trim() : '';
  if (!raw) { o.settings.set('data.backupFolder', ''); return { ok: true, folder: '' }; }
  if (!path.isAbsolute(raw) || raw.length > 500 || /[\u0000-\u001f]/.test(raw)) return fail('Choose a full folder path.');
  const dir = path.resolve(raw);
  let st = null;
  try { st = await fsp.stat(dir); } catch { /* checked below */ }
  if (!st || !st.isDirectory()) return fail(`That folder does not exist: ${dir}`);
  const bad = badBackupPlace(path.join(dir, SHARED_SUB), o);
  if (bad) return fail(bad);
  // Writable? A test file that is removed at once.
  const probe = path.join(dir, `.zot-studio-write-test-${process.pid}`);
  try { await fsp.writeFile(probe, 'x'); await fsp.rm(probe, { force: true }); } catch (e) { return fail(`Studio cannot write to that folder (${(e && e.code) || 'error'}): ${dir}`); }
  o.settings.set('data.backupFolder', dir);
  o.audit('data.backupFolder', { folder: dir });
  return { ok: true, folder: dir, backupsDir: backupTarget(o).dir };
}

// Copies what is missing, never replaces a file that is there. Returns counts.
async function copyMissing(src, dst, stat) {
  let ents;
  try { ents = await fsp.readdir(src, { withFileTypes: true }); } catch { return; }
  await fsp.mkdir(dst, { recursive: true });
  for (const e of ents) {
    const from = path.join(src, e.name);
    const to = path.join(dst, e.name);
    if (e.isDirectory()) await copyMissing(from, to, stat);
    else if (e.isFile()) {
      if (NEVER_COPY.test(e.name)) continue;
      try { await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL); stat.added++; } catch (err) { if (err && err.code === 'EEXIST') stat.kept++; else stat.failed++; }
    }
  }
}
async function readJsonCapped(file) {
  try { const st = await fsp.stat(file); if (st.size > MAX_STATE) return { tooBig: true }; return { v: JSON.parse(await fsp.readFile(file, 'utf8')) }; } catch (e) { return { missing: e && e.code === 'ENOENT', bad: !(e && e.code === 'ENOENT') }; }
}

// Restore adds what is missing and never overwrites: chats, attachments, projects, titles, settings and drafts that
// exist here stay as they are. A fresh backup of the current state is made first, so even a restore can be undone.
let restoreRunning = null;
function restoreBackup(p, o) {
  if (!o.userData) return Promise.resolve(fail('The Studio data folder is not known.'));
  if (!o.restoreState) return Promise.resolve(fail('Restoring is not available.'));
  if (restoreRunning) return Promise.resolve(fail('A restore is already running.'));
  const job = (async () => {
    const want = isObj(p) && typeof p.file === 'string' ? p.file : '';
    const b = (await allBackups(o)).find(x => pkey(x.file) === pkey(want));
    if (!b) return fail('That backup is not in the list any more. Look at the list again.');
    const safety = await backupNow({ protect: b.file }, o);
    if (!safety.ok) return fail('Nothing was restored: a backup of the current state has to be made first, and it failed: ' + safety.error);
    if (!fs.existsSync(b.file)) return fail('That backup was removed meanwhile. Nothing was restored.');
    const chats = { added: 0, kept: 0, failed: 0 };
    const media = { added: 0, kept: 0, failed: 0 };
    await copyMissing(path.join(b.file, 'sessions'), path.join(o.home, 'sessions'), chats);
    await copyMissing(path.join(b.file, 'media'), path.join(o.userData, 'media'), media);
    let stateRes = { projects: 0, entries: 0 };
    const st = await readJsonCapped(path.join(b.file, 'studio', 'studio-state.json'));
    if (st.v) stateRes = await o.restoreState(st.v) || stateRes;
    let draftsAdded = 0;
    const dr = await readJsonCapped(path.join(b.file, 'studio', 'drafts.json'));
    if (dr.v && o.restoreDrafts) draftsAdded = (await o.restoreDrafts(dr.v)) || 0;
    o.audit('data.restore', { from: b.file, chats: chats.added, projects: stateRes.projects });
    return {
      ok: true, from: b.file, safety: safety.folder,
      chatsAdded: chats.added, chatsKept: chats.kept, mediaAdded: media.added, failed: chats.failed + media.failed,
      projectsAdded: stateRes.projects, entriesAdded: stateRes.entries, draftsAdded,
      stateMissing: !st.v, stateUnreadable: !!(st.bad || st.tooBig),
    };
  })().catch(e => fail(emsg(e)));
  restoreRunning = job;
  job.then(() => { if (restoreRunning === job) restoreRunning = null; });
  return job;
}

// Daily backup while Studio runs: checked shortly after start and every hour; it backs up when this computer's
// newest backup is a day old. A failure stays visible as a banner until a backup works again.
let lastAuto = null;
let autoTimers = [];
// A notice or emit hook that throws still gets an answer, like every function here.
const answered = (fn) => async (p, o) => { try { return await fn(p, o); } catch (e) { return fail(emsg(e)); } };
const autoBackupTick = answered(async (_p, o) => {
  if (!o.userData) return { ok: true, skipped: 'no data folder' };
  if (!setting(o, 'data.autoBackup', true)) return { ok: true, skipped: 'off' };
  const mine = await listBackups(backupTarget(o).dir);
  const newest = mine[0] ? Date.parse(mine[0].time) : 0;
  if (newest && Date.now() - newest < DAY) return { ok: true, skipped: 'recent', newest: mine[0].time };
  const r = await backupNow({}, o);
  lastAuto = { at: new Date().toISOString(), ok: !!r.ok, error: r.ok ? undefined : r.error, folder: r.folder, files: r.files };
  if (r.ok) { if (o.clearNotice) o.clearNotice('backup'); } else if (o.notice) o.notice('backup', 'warn', `The automatic backup did not work: ${r.error} Settings, Data & backup shows the details.`);
  o.emit('data:backup', lastAuto);
  return r;
});
// When an update is ready to install: a backup marked with its version, also when the daily backup is off. A backup
// from the last hour is enough. Never in the way of the update: the caller only logs a failure.
const backupForUpdate = answered(async (version, o) => {
  if (!o.userData) return fail('The Studio data folder is not known.');
  const mine = await listBackups(backupTarget(o).dir);
  const newest = mine[0] ? Date.parse(mine[0].time) : 0;
  if (newest && Date.now() - newest < HOUR) return { ok: true, skipped: 'recent', folder: mine[0].file };
  const r = await backupNow({ reason: `update ${String(version).slice(0, 40)}` }, o);
  if (r.ok) { if (o.clearNotice) o.clearNotice('backup'); } else if (o.notice) o.notice('backup', 'warn', `The backup before the update did not work: ${r.error} Settings, Data & backup shows the details.`);
  o.emit('data:backup', { at: new Date().toISOString(), ok: !!r.ok, error: r.ok ? undefined : r.error, folder: r.folder, files: r.files });
  // Not backupNow's own answer: its `skipped` counts files, here `skipped` means "no backup was needed".
  return r.ok ? { ok: true, folder: r.folder, files: r.files } : r;
});
// getOpts: the complete options of the moment (the backup folder setting can change while Studio runs).
function startAutoBackup(testing, getOpts) {
  if (testing && !process.env.ZOT_STUDIO_TEST_AUTOBACKUP) return;
  const tick = () => { autoBackupTick({}, getOpts()).catch(() => {}); };
  const first = setTimeout(tick, testing ? 1500 : 2 * 60 * 1000);
  const every = setInterval(tick, 60 * 60 * 1000);
  for (const t of [first, every]) if (t.unref) t.unref();
  autoTimers = [first, every];
}

function stopAutoBackup() { for (const t of autoTimers) { clearTimeout(t); clearInterval(t); } autoTimers = []; }

module.exports = {
  dataInfo, backupNow, backupForUpdate, restoreBackup, setBackupFolder, autoBackupTick, startAutoBackup, stopAutoBackup,
  allBackups, backupTarget, machineName,
};
