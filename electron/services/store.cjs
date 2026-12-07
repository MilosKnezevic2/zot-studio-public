// Projects, chats (zot session files), runs (one zot process per prompt), attachments and media.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const readline = require('readline');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const z = require('../zot.cjs');

const MAX_RUNS = 6;
const MAX_ATTACH = 12;
const IMG_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const ATTACH_MAX = 25 * 1024 * 1024;

const norm = (p) => String(p || '').replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
const normAny = (p) => (z.IS_WIN ? norm(p) : String(p || '').replace(/\/+$/, ''));
// Both sides are resolved first, so a path with ".." in it can never pass as being inside a folder.
const inside = (child, parent) => {
  if (typeof child !== 'string' || !child || typeof parent !== 'string' || !parent) return false;
  const c = normAny(path.resolve(child)), p = normAny(path.resolve(parent));
  return !!p && (c === p || c.startsWith(p + (z.IS_WIN ? '\\' : '/')));
};
const exists = async (p) => { try { await fsp.access(p); return true; } catch { return false; } };
const isDir = async (p) => { try { return (await fsp.stat(p)).isDirectory(); } catch { return false; } };
const uid = () => crypto.randomBytes(6).toString('hex');
const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
const safeName = (s) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
// Half of an emoji (a cut surrogate pair) and invisible direction marks have no place in a one-line label.
const cleanLabel = (s) => String(s == null ? '' : s).replace(/[\u202A-\u202E\u2066-\u2069]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
const cutLabel = (s, n) => { const a = Array.from(cleanLabel(s)); return a.length > n ? a.slice(0, n).join('') + '…' : a.join(''); };
const sessionsRoot = () => path.join(ctx.paths.zotHome, 'sessions');
const isSessionKey = (k) => typeof k === 'string' && k.endsWith('.jsonl') && inside(k, sessionsRoot());
// A new folder gets exactly the name the person typed, or a clear reason why not. Nothing is renamed silently.
const RESERVED_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
function folderNameProblem(raw) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) return 'Give the project a name.';
  if (name.length > 80) return 'That name is too long. Use 80 characters or fewer.';
  if (/[<>:"/\\|?*\x00-\x1f]/.test(name)) return 'The name cannot contain \\ / : * ? " < > |';
  if (/^\.+$/.test(name) || /[. ]$/.test(name)) return 'The name cannot be only dots or end with a dot.';
  if (RESERVED_NAME.test(name)) return `${name} is a name Windows keeps for itself. Pick another one.`;
  return '';
}

function run(cmd, args, opts = {}) {
  return new Promise(resolve => {
    execFile(cmd, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true, timeout: 20000, ...opts }, (err, stdout, stderr) => resolve({ err, stdout: stdout || '', stderr: stderr || '' }));
  });
}
function killTree(pid) {
  return new Promise(resolve => {
    if (!pid) return resolve(false);
    if (z.IS_WIN) { const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); k.on('close', c => resolve(c === 0)); k.on('error', () => resolve(false)); }
    else { try { process.kill(pid, 'SIGINT'); setTimeout(() => { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }, 1500); resolve(true); } catch { resolve(false); } }
  });
}

let ctx = null;
const st = () => ctx.state();
// Automated tests can swap zot for a scripted stand-in, so they never spend tokens.
const usesFake = () => (ctx.testing && process.env.ZOT_STUDIO_FAKE_ZOT && !process.env.ZOT_STUDIO_NO_ZOT ? process.env.ZOT_STUDIO_FAKE_ZOT : '');
function spawnZot(args, opts) {
  const fake = usesFake();
  if (fake) return spawn(process.execPath, [fake, ...args], { ...opts, env: { ...opts.env, ELECTRON_RUN_AS_NODE: '1' } });
  return spawn(ctx.zotPath(), args, opts);
}
const awareness = () => require('./awareness.cjs');
const runs = new Map(); // runId -> { proc, chatKey, pid, started, cwd, sessionPath, alias, prompt, projectId, parent, stopped }

/* ================================================================ projects */
function publicProject(p) {
  return { id: p.id, name: p.name, path: p.path, hue: p.hue, archived: !!p.archived, archivedAt: p.archivedAt || null, createdAt: p.createdAt || null, dev: p.dev || null, apps: p.apps && typeof p.apps === 'object' ? p.apps : {}, appDirs: Array.isArray(p.appDirs) ? p.appDirs.filter(x => typeof x === 'string') : [], settings: p.settings && typeof p.settings === 'object' ? p.settings : {}, missing: !!p.missing };
}
async function listProjects() {
  const s = st();
  await Promise.all(s.projects.map(async p => { p.missing = !(await isDir(p.path)); }));
  for (const p of s.projects) if (!p.dev && !p.devOff && !p.missing && !p.archived) fillDev(p).catch(() => {});
  return { ok: true, projects: s.projects.map(publicProject) };
}
// A folder can be deleted, renamed or unplugged while Studio is open: the sidebar must say so without a restart.
async function checkMissing() {
  let changed = false;
  for (const p of st().projects) { const m = !(await isDir(p.path)); if (!!p.missing !== m) { p.missing = m; changed = true; } }
  if (changed) ctx.emit('projects:changed', {});
  return changed;
}
function projectFor(cwd) {
  let best = null;
  for (const p of st().projects) if (inside(cwd, p.path) && (!best || p.path.length > best.path.length)) best = p;
  return best;
}
async function detectDev(cwd) {
  try {
    const dev = require('./devserver.cjs');
    const d = await dev.detect({ cwd });
    if (d && d.ok && d.found) return { cmd: d.cmd, port: d.defaultPort || 3000, path: '/', lan: ctx.settings.get('dev.lan', true), framework: d.framework || '' };
  } catch (e) { ctx.log('dev detect failed', e); }
  return null;
}
// A project added as an empty folder gets its dev server later (zot writes package.json or index.html). Projects
// without one are looked at again: after a run in them ends, and when the list is loaded. Only an empty `dev` is
// ever filled in; a dev setup the person changed or removed by hand is never touched (removal sets devOff).
const redetecting = new Set();
async function fillDev(p) {
  if (!p || p.dev || p.devOff || p.missing || redetecting.has(p.id)) return false;
  redetecting.add(p.id);
  try {
    const d = await detectDev(p.path);
    if (!d || p.dev || p.devOff || !st().projects.includes(p)) return false;
    p.dev = d;
    ctx.saveState();
    ctx.emit('projects:changed', {});
    return true;
  } finally { redetecting.delete(p.id); }
}
async function addProject(dir, name) {
  const s = st();
  const real = path.resolve(dir);
  const dupe = s.projects.find(p => normAny(p.path) === normAny(real));
  if (dupe) { if (dupe.archived) { dupe.archived = false; dupe.archivedAt = null; ctx.saveState(); } return dupe; }
  const p = { id: 'p-' + uid(), name: safeName(name) || path.basename(real) || 'project', path: real, hue: hue(real), archived: false, createdAt: new Date().toISOString(), dev: await detectDev(real) };
  s.projects.push(p);
  ctx.saveState();
  return p;
}

/**
 * One call builds the whole project, step by step, and reports every step so the UI can show
 * exactly what worked. A later step failing never undoes an earlier one.
 * payload: { mode: 'existing'|'new'|'clone', path, parentDir, name, cloneUrl,
 *            github: 'none'|'existing'|'new', repo (owner/name), newRepo: { name, private, description }, git: bool }
 */
async function createProject(p) {
  const steps = [];
  const step = (label, r) => { steps.push({ label, ok: !!(r && r.ok), error: r && !r.ok ? r.error : undefined, detail: r && r.message }); return !!(r && r.ok); };
  const mode = ['existing', 'new', 'clone'].includes(p.mode) ? p.mode : 'existing';
  const gh = ['none', 'existing', 'new'].includes(p.github) ? p.github : 'none';
  let dir;
  let git, github;
  try { git = require('./git.cjs'); github = require('./github.cjs'); } catch (e) { ctx.log('git services missing', e); }

  if (mode === 'existing') {
    if (typeof p.path !== 'string' || !path.isAbsolute(p.path) || !(await isDir(p.path))) return { ok: false, error: 'Choose a folder that exists.', steps };
    dir = path.resolve(p.path);
  } else {
    const bad = folderNameProblem(p.name);
    if (bad) return { ok: false, error: bad, steps };
    const name = p.name.trim();
    if (typeof p.parentDir !== 'string' || !path.isAbsolute(p.parentDir) || !(await isDir(p.parentDir))) return { ok: false, error: 'Choose where the new folder should be created.', steps };
    dir = path.join(path.resolve(p.parentDir), name);
    if (await exists(dir)) {
      if (!(await isDir(dir))) return { ok: false, error: `A file named ${name} already exists there. Pick another name.`, steps };
      const items = await fsp.readdir(dir).catch(() => ['?']);
      if (items.length) return { ok: false, error: `A folder named ${name} already exists there and is not empty. Pick another name, or open it as an existing folder.`, steps };
    }
    if (mode === 'new') {
      try { await fsp.mkdir(dir, { recursive: true }); step('Created the folder', { ok: true }); }
      catch (e) { return { ok: false, error: 'Could not create the folder: ' + e.message, steps }; }
    } else {
      if (!git) return { ok: false, error: 'Git support is not available.', steps };
      const url = String(p.cloneUrl || '').trim();
      const full = /^[\w.-]+\/[\w.-]+$/.test(url) ? `https://github.com/${url}.git` : url;
      if (!/^(https:\/\/|git@)[\w.@:/~-]+$/.test(full)) return { ok: false, error: 'Enter a repository like owner/name or a full https address.', steps };
      const r = await git.clone({ url: full, dir });
      if (!step('Downloaded the repository', r)) return { ok: false, error: r.error || 'Could not download the repository.', steps };
    }
  }

  const before = st().projects.find(x => normAny(x.path) === normAny(dir));
  const wasArchived = !!(before && before.archived);
  const proj = await addProject(dir, mode === 'existing' ? (p.name || path.basename(dir)) : p.name);
  if (!before) await remapMedia(null);
  step(before ? (wasArchived ? 'Brought back from the archive' : 'This folder was already a project') : 'Added to Zot Studio', { ok: true });
  ctx.emit('projects:changed', {});
  const out = () => ({ ok: true, project: publicProject(proj), existed: !!before, steps, warnings: steps.filter(s => !s.ok).length });

  if (mode === 'clone' || !git) return out();
  let info = await git.info({ cwd: dir }).catch(() => null);
  const wantGit = gh !== 'none' || p.git !== false;
  if (wantGit && info && info.ok && !info.isRepo) {
    if (!step('Started tracking changes with Git', await git.init({ cwd: dir }))) return out();
    info = await git.info({ cwd: dir }).catch(() => null);
  }
  if (gh === 'none' || !github) return out();
  if (info && info.remoteUrl) { step('Connected to GitHub', { ok: false, error: `This folder is already connected to ${info.remoteUrl}. Nothing was changed.` }); return out(); }
  if (gh === 'new') {
    const nr = p.newRepo || {};
    const r = await github.createRepo({ cwd: dir, name: String(nr.name || proj.name), private: nr.private !== false, description: nr.description ? String(nr.description).slice(0, 300) : undefined });
    if (step(`Created the ${nr.private === false ? 'public' : 'private'} GitHub repository`, r)) steps[steps.length - 1].detail = r.url || r.nameWithOwner;
    ctx.audit('project.createRepo', { name: nr.name, private: nr.private !== false, ok: !!(r && r.ok) });
  } else {
    const r = await github.connectRepo({ cwd: dir, nameWithOwner: String(p.repo || '') });
    if (step('Connected to the GitHub repository', r)) {
      steps[steps.length - 1].detail = r.url;
      if (r.unrelated) steps.push({ label: 'The repository on GitHub already has its own history', ok: false, error: 'Nothing was overwritten. Ask zot to help merge the two, or clone the repository instead.' });
    }
  }
  ctx.emit('git:changed', { cwd: dir });
  return out();
}

async function updateProject({ id, patch }) {
  const p = st().projects.find(x => x.id === id);
  if (!p) return { ok: false, error: 'That project no longer exists.' };
  const q = patch && typeof patch === 'object' ? patch : {};
  if (typeof q.name === 'string' && safeName(q.name)) p.name = safeName(q.name);
  if (typeof q.archived === 'boolean') { p.archived = q.archived; p.archivedAt = q.archived ? new Date().toISOString() : null; }
  if (typeof q.path === 'string') {
    if (!path.isAbsolute(q.path) || !(await isDir(q.path))) return { ok: false, error: 'That folder does not exist.' };
    const real = path.resolve(q.path);
    if (st().projects.some(x => x !== p && normAny(x.path) === normAny(real))) return { ok: false, error: 'Another project already uses that folder.' };
    p.path = real; p.missing = false;
    await remapMedia(null);
  }
  // A site or app in a subfolder of the project keeps its own dev settings under apps[subfolder].
  const sub = typeof q.app === 'string' && q.app ? cleanSub(q.app) : '';
  if (typeof q.app === 'string' && q.app && !sub) return { ok: false, error: 'That folder is not inside the project.' };
  if (sub && q.dev !== undefined) {
    if (!p.apps || typeof p.apps !== 'object') p.apps = {};
    if (q.dev === null) delete p.apps[sub];
    else if (q.dev && typeof q.dev === 'object') p.apps[sub] = devPatch(p.apps[sub], q.dev);
  }
  // dev: null is the person switching the dev server off for this project: it is not detected again by itself.
  else if (q.dev === null) { p.dev = null; p.devOff = true; }
  else if (q.dev && typeof q.dev === 'object') p.dev = devPatch(p.dev, q.dev);
  if (q.redetect) { p.dev = (await detectDev(p.path)) || p.dev; if (p.dev) p.devOff = false; }
  // A site folder the scan does not find (deeper down, or named like build output), chosen by hand: an absolute path
  // inside the project that holds something to run.
  let added = '';
  if (typeof q.addApp === 'string') {
    if (!path.isAbsolute(q.addApp)) return { ok: false, error: 'Choose a folder.' };
    const abs = path.resolve(q.addApp);
    const sub = inside(abs, p.path) ? cleanSub(path.relative(p.path, abs)) : '';
    if (!sub) return { ok: false, error: normAny(abs) === normAny(p.path) ? 'The project folder is already in the list.' : 'That folder is not inside the project.' };
    let d = null;
    try { d = await require('./devserver.cjs').detect({ cwd: abs }); } catch { d = null; }
    if (!d || !d.ok || !d.found) return { ok: false, error: 'No site was found in that folder: ' + ((d && (d.reason || d.error)) || 'it has no package.json with a dev script and no index.html.') };
    const list = Array.isArray(p.appDirs) ? p.appDirs.filter(x => typeof x === 'string') : [];
    if (!list.some(x => x.toLowerCase() === sub.toLowerCase())) { if (list.length >= 24) return { ok: false, error: 'The list is full (24 folders).' }; list.push(sub); }
    p.appDirs = list; added = sub;
  }
  if (typeof q.removeApp === 'string' && Array.isArray(p.appDirs)) {
    const sub = cleanSub(q.removeApp).toLowerCase();
    p.appDirs = p.appDirs.filter(x => typeof x === 'string' && x.toLowerCase() !== sub);
  }
  if (q.settings !== undefined) {
    const r = projectSettingsPatch(p.settings, q.settings);
    if (!r.ok) return r;
    p.settings = r.settings;
  }
  ctx.saveState();
  ctx.emit('projects:changed', {});
  return added ? { ok: true, project: publicProject(p), sub: added } : { ok: true, project: publicProject(p) };
}
// Settings of one project. Each key may be null: then the global setting is used again.
const PROJECT_KEYS = {
  provider: v => typeof v === 'string' && /^[a-z0-9][\w.-]{0,60}$/i.test(v),
  model: v => typeof v === 'string' && /^[\w.:/@-]{1,120}$/.test(v),
  reasoning: v => typeof v === 'string' && /^(off|minimum|low|medium|high|xhigh|max)$/.test(v),
  toolsBlocked: v => Array.isArray(v) && v.length <= 50 && v.every(x => typeof x === 'string' && /^[a-z0-9_-]{1,64}$/.test(x)),
  codemode: v => typeof v === 'boolean',
  maxSteps: v => Number.isInteger(v) && v >= 1 && v <= 100000,
  budgetTask: v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000,
  budgetMonth: v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000000,
  checks: v => Array.isArray(v) && v.length <= 12 && v.every(c => c && typeof c === 'object' && typeof c.cmd === 'string' && c.cmd.trim() && c.cmd.length <= 300 && !/[\r\n\0]/.test(c.cmd) && (c.name === undefined || (typeof c.name === 'string' && c.name.length <= 60))),
  checksAuto: v => typeof v === 'boolean',
  review: v => typeof v === 'boolean',
  reviewFocus: v => Array.isArray(v) && v.length <= 12 && v.every(x => typeof x === 'string' && /^[a-z0-9-]{1,30}$/.test(x)),
  reviewModel: v => v && typeof v === 'object' && typeof v.provider === 'string' && /^[a-z0-9][\w.-]{0,60}$/i.test(v.provider) && typeof v.model === 'string' && /^[\w.:/@-]{1,120}$/.test(v.model),
};
function projectSettingsPatch(cur, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, error: 'Nothing to change.' };
  const out = { ...(cur && typeof cur === 'object' ? cur : {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (!Object.prototype.hasOwnProperty.call(PROJECT_KEYS, k)) return { ok: false, error: `${k} is not a project setting.` };
    if (v === null) { delete out[k]; continue; }
    if (!PROJECT_KEYS[k](v)) return { ok: false, error: `${k} has a value that is not allowed.` };
    out[k] = k === 'checks' ? v.map(c => ({ cmd: c.cmd.trim(), ...(c.name ? { name: c.name.trim() } : {}) })) : k === 'toolsBlocked' || k === 'reviewFocus' ? [...new Set(v)] : v;
  }
  return { ok: true, settings: out };
}
function devPatch(cur, q) {
  const d = { ...(cur || {}) };
  if (typeof q.cmd === 'string') d.cmd = q.cmd.slice(0, 300);
  if (Number.isInteger(q.port) && q.port >= 1024 && q.port <= 65535) d.port = q.port;
  if (typeof q.path === 'string' && q.path.startsWith('/')) d.path = q.path.slice(0, 300);
  if (typeof q.lan === 'boolean') d.lan = q.lan;
  if (typeof q.framework === 'string') d.framework = q.framework.slice(0, 40);
  return d;
}
// Is there any site or app in this folder or one of its subfolders? Cheap: a few directory reads.
function hasApps(dir) {
  try { const r = require('./devserver.cjs').listAppsSync(dir); return !!(r && r.ok && r.apps.length); } catch { return false; }
}
// A subfolder of a project as stored: forward slashes, no leading or trailing slash, never ".." or a drive.
function cleanSub(s) {
  const t = String(s || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!t || t.length > 300 || /^[a-z]:/i.test(t) || t.split('/').some(x => !x || x === '.' || x === '..')) return '';
  return t;
}

/* ---------------------------------------------------------------- which site a chat works on */
// A project folder can hold several sites or apps. The one a chat belongs to is the one zot wrote most files into
// in that chat; a choice the person made by hand (appPicked) is kept. '' is the project folder itself.
const APP_SCAN_MAX = 80 * 1024 * 1024;
function appOfFile(file, root, apps) {
  let best = null;
  for (const a of apps) {
    const dir = a.sub ? path.join(root, ...a.sub.split('/')) : root;
    if (inside(file, dir) && (!best || a.sub.length > best.sub.length)) best = a;
  }
  return best;
}
// `since` (ms): only files written from then on count (the run that just ended).
async function guessApp(sessionPath, root, since) {
  let list;
  try { const pr = projectFor(root); list = require('./devserver.cjs').listAppsSync(root, pr && pr.appDirs); } catch { return null; }
  const apps = list && list.ok ? list.apps : [];
  if (!apps.length) return null;
  if (apps.length === 1) return apps[0].sub;
  const s = await fsp.stat(sessionPath).catch(() => null);
  if (!s || s.size > APP_SCAN_MAX) return null;
  const count = new Map();
  let cwd = root;
  const rl = readline.createInterface({ input: fs.createReadStream(sessionPath, { encoding: 'utf8' }), crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (line.length > 8 * 1024 * 1024) continue; // tool results with pictures: nothing to learn there
      if (line.startsWith('{"type":"meta"')) { try { const m = JSON.parse(line).meta; if (m && typeof m.cwd === 'string') cwd = m.cwd; } catch { /* keep */ } continue; }
      if (!line.includes('"role":"assistant"') || !(line.includes('"write"') || line.includes('"edit"'))) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      const m = o && o.message;
      if (!m || m.role !== 'assistant' || !Array.isArray(m.content)) continue;
      if (since && !(Date.parse(m.time || '') >= since - 2000)) continue;
      for (const b of m.content) {
        if (!b || (b.name !== 'write' && b.name !== 'edit')) continue;
        const a = b.arguments || b.args || {};
        const f = typeof a.path === 'string' ? a.path : typeof a.file_path === 'string' ? a.file_path : '';
        if (!f) continue;
        const hit = appOfFile(path.resolve(cwd, f), root, apps);
        if (hit) count.set(hit.sub, (count.get(hit.sub) || 0) + 1);
      }
    }
  } catch { return null; } finally { rl.close(); }
  let best = null, n = 0;
  for (const [sub, c] of count) if (c > n || (c === n && best !== null && sub.length > best.length)) { best = sub; n = c; }
  return best;
}
// After a run, and once for an older chat: remember the site the chat works on, unless the person chose one.
// A site picked by hand stays, until a later run of the chat writes its files into another site: then the chat
// follows the new work (the person can pick again).
async function settleApp(key, force, since) {
  if (!isSessionKey(key)) return null;
  const s = st();
  const m0 = s.chatMeta[key] || {};
  if (m0.appPicked && !since) return typeof m0.app === 'string' ? m0.app : null;
  if (!force && typeof m0.app === 'string') return m0.app;
  let cwd = null;
  try { const idx = (await z.listSessions(ctx.paths.zotHome)).find(e => normAny(e.path) === normAny(key)); cwd = idx ? idx.cwd : null; } catch { /* below */ }
  const p = cwd ? projectFor(cwd) : null;
  if (!p || p.missing) return null;
  // After a run, the files of that run decide: the chat follows the newest work. A run that wrote nothing leaves
  // the chat where it is. Without a run (an older chat opened) the whole chat counts.
  let g = since ? await guessApp(key, p.path, since) : null;
  if (g === null && typeof m0.app === 'string') return m0.app;
  if (g === null && !m0.appPicked) g = await guessApp(key, p.path);
  if (g === null) return typeof m0.app === 'string' ? m0.app : null;
  const m = s.chatMeta[key] || (s.chatMeta[key] = {});
  if (m.appPicked && m.app === g) return g;
  if (m.app !== g || m.appPicked) { m.app = g; m.appPicked = false; ctx.saveState(); ctx.emit('chats:changed', {}); }
  return g;
}
async function chatApp({ key }) {
  const app = await settleApp(key, false);
  return { ok: true, app };
}

async function removeProject({ id, trashChats }) {
  const s = st();
  const p = s.projects.find(x => x.id === id);
  if (!p) return { ok: false, error: 'That project no longer exists.' };
  if ([...runs.values()].some(r => r.projectId === id)) return { ok: false, error: 'A task is still running in this project. Stop it first.' };
  let trashed = 0, kept = 0;
  if (trashChats) {
    const list = await listChats();
    const done = [];
    // Only session files inside zot-home\sessions ever go; the project folder and everything in it are never touched.
    for (const c of list.chats.filter(c => c.projectId === id)) { if (!isSessionKey(c.path) || inside(p.path, c.path)) { kept++; continue; } const r = await trashFile(c.path); if (r) { trashed++; done.push(c.path); } else kept++; }
    forgetChats(done);
  }
  s.projects = s.projects.filter(x => x.id !== id);
  // Its pictures and files stay reachable: they move to the library that now owns those chats.
  await remapMedia(p);
  ctx.saveState();
  ctx.audit('project.remove', { name: p.name, trashedChats: trashed });
  ctx.emit('projects:changed', {});
  ctx.emit('chats:changed', {});
  return { ok: true, trashed, kept, message: kept ? `${kept} chat${kept === 1 ? '' : 's'} could not be moved to the Recycle Bin and ${kept === 1 ? 'was' : 'were'} kept under No project.` : '' };
}

// First start: turn the folders the person already used zot in into projects.
async function seedProjects() {
  const s = st();
  if (s.seeded) return;
  s.seeded = true;
  try {
    const sessions = await z.listSessions(ctx.paths.zotHome);
    const home = normAny(os.homedir());
    const skip = new Set([home, normAny(path.join(os.homedir(), 'Desktop')), normAny(path.join(os.homedir(), 'Documents')), normAny(path.join(os.homedir(), 'Downloads'))]);
    const seen = new Map();
    for (const x of sessions) {
      if (!x.cwd || x.empty) continue;
      const k = normAny(x.cwd);
      if (skip.has(k) || /^[a-z]:$/i.test(k) || k === '' || k === '/') continue;
      seen.set(k, { cwd: x.cwd, n: (seen.get(k) ? seen.get(k).n : 0) + 1 });
    }
    for (const { cwd } of [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 12)) if (await isDir(cwd)) await addProject(cwd);
  } catch (e) { ctx.log('seeding projects failed', e); }
  ctx.saveState();
}

/* =================================================================== chats */
async function trashFile(file) {
  // The last guard: nothing but a zot session file is ever moved away by Studio.
  if (!isSessionKey(file)) return false;
  try {
    // Automated runs must not fill the real Recycle Bin of the person at this computer.
    if (ctx.testing) { const bin = path.join(ctx.paths.userData, 'test-recycle-bin'); await fsp.mkdir(bin, { recursive: true }); await fsp.rename(file, path.join(bin, `${Date.now()}-${uid()}-${path.basename(file)}`)); }
    else await ctx.trash(file);
  } catch (e) {
    // Never delete for good: a chat that cannot go to the Recycle Bin stays where it is and the person is told.
    ctx.log('could not move a chat to the recycle bin', e);
    return false;
  }
  try { await fsp.unlink(file + '.lock'); } catch { /* no lock file */ }
  return true;
}
function chatTitle(e, meta) {
  if (meta && typeof meta.title === 'string' && meta.title) return cleanLabel(meta.title) || 'New chat';
  if (e.title && typeof e.title === 'string' && cleanLabel(e.title).trim()) return cutLabel(e.title.replace(/\s+/g, ' ').trim(), 120);
  const fp = String(e.firstPrompt || '').replace(/<studio-context\b[\s\S]*$/, '').replace(/\[Attached files[\s\S]*$/, '').replace(/\s+/g, ' ').trim();
  return (fp && cutLabel(fp, 72)) || 'New chat';
}
// Remembered details of a chat (its name, pin, parent) are dropped only when its file is really gone.
// A file that cannot be read for a moment (locked, half written, drive offline) is not a deleted chat.
async function reallyGone(file) {
  try { await fsp.access(file); return false; }
  catch (e) { return !!e && e.code === 'ENOENT' && (await isDir(sessionsRoot())); }
}
// Forgets the remembered details of chats that are gone. Their sub-chats move up one level: they are attached to the
// parent of the chat that went (or to the top level), so the tree stays as it was minus the chats that are gone.
function forgetChats(keys) {
  const s = st();
  const gone = new Set(keys);
  const upOf = (k) => { let p = k, hops = 0; while (p && gone.has(p) && hops++ < 64) p = (s.chatMeta[p] || {}).parent || null; return gone.has(p) ? null : p; };
  for (const [k, m] of Object.entries(s.chatMeta)) {
    if (gone.has(k) || !m || typeof m.parent !== 'string' || !gone.has(m.parent)) continue;
    const next = upOf(m.parent);
    m.parent = next && next !== k ? next : null;
  }
  for (const k of keys) delete s.chatMeta[k];
}
async function listChats() {
  const s = st();
  const entries = await z.listSessions(ctx.paths.zotHome);
  const live = new Set(entries.map(e => e.path));
  const goneKeys = [];
  for (const k of Object.keys(s.chatMeta)) {
    if (live.has(k) || k.startsWith('alias:')) continue;
    if (await reallyGone(k)) goneKeys.push(k);
  }
  if (goneKeys.length) { forgetChats(goneKeys); ctx.saveState(); }
  const running = new Set([...runs.values()].map(r => r.sessionPath).filter(Boolean));
  // A chat that is being created right now is shown by the window itself until its first run ends.
  const fresh = new Set([...runs.values()].filter(r => !r.sessionPath && r.alias).map(r => `named-${r.alias}.jsonl`));
  const shown = entries.filter(e => (!e.empty || running.has(e.path)) && !fresh.has(path.basename(e.path).toLowerCase()));
  // A sub-chat whose parent is not in the list (deleted, hidden, unreadable) is shown at the top level, never lost.
  const visible = new Set(shown.map(e => e.path));
  const chats = shown.map(e => {
    const m = s.chatMeta[e.path] || {};
    const p = projectFor(e.cwd);
    return {
      key: e.path, path: e.path, id: e.id, title: chatTitle(e, m), cwd: e.cwd, projectId: p ? p.id : null,
      parent: typeof m.parent === 'string' && m.parent !== e.path && visible.has(m.parent) ? m.parent : null, pinned: !!m.pinned, unread: !!m.unread,
      updated: e.updated, started: e.started, provider: e.provider, model: e.model, cost: e.cost || 0, size: e.size, quality: m.quality || null,
      app: typeof m.app === 'string' ? m.app : null,
    };
  });
  // Parents that point at each other in a circle would hide every chat in the circle.
  const up = new Map(chats.map(c => [c.key, c]));
  for (const c of chats) {
    let cur = c.parent, hops = 0;
    while (cur && hops++ < 64 && cur !== c.key) cur = (up.get(cur) || {}).parent || null;
    if (cur) c.parent = null;
  }
  return { ok: true, chats };
}

function mediaDir(sub) { return path.join(ctx.paths.userData, 'media', sub); }
// The library of a project shows the files of the chats that are listed under that project. Projects come and go
// (added, removed, folder changed), so the link is recomputed from each chat's own folder.
async function remapMedia(removed) {
  const s = st();
  if (!Array.isArray(s.media) || !s.media.length) return;
  let entries = [];
  try { entries = await z.listSessions(ctx.paths.zotHome); } catch { /* keep what we have */ }
  const cwdOf = new Map(entries.map(e => [e.path, e.cwd]));
  let n = 0;
  for (const m of s.media) {
    let next;
    if (m.chatKey && cwdOf.has(m.chatKey)) { const p = projectFor(cwdOf.get(m.chatKey)); next = p ? p.id : null; }
    else if (removed && m.projectId === removed.id) { const p = projectFor(removed.path); next = p ? p.id : null; }
    else continue;
    if ((m.projectId || null) !== next) { m.projectId = next; n++; }
  }
  if (n) ctx.saveState();
}
// Removes library entries. The copied file is deleted only when no other chat still shows it. Originals are never touched.
async function dropMedia(match) {
  const s = st();
  const all = Array.isArray(s.media) ? s.media : [];
  const hit = all.filter(match);
  if (!hit.length) return [];
  s.media = all.filter(m => !hit.includes(m));
  const root = path.join(ctx.paths.userData, 'media');
  for (const m of hit) {
    if (typeof m.file !== 'string' || !inside(m.file, root) || s.media.some(x => x.file === m.file)) continue;
    try { await fsp.unlink(m.file); } catch { /* already gone */ }
  }
  ctx.saveState();
  return hit;
}
const kindOf = (ext) => (/^(png|jpe?g|gif|webp|bmp|svg)$/.test(ext) ? 'image' : ext === 'pdf' ? 'pdf' : 'file');
function mediaEntry(file, label, bytes) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return { id: path.basename(file, path.extname(file)), file, url: pathToFileURL(file).href, name: safeName(cleanLabel(label)) || `file.${ext || 'bin'}`, kind: kindOf(ext), from: 'you', bytes, time: new Date().toISOString() };
}
// A file joins the library of its chat when the message that carries it is really sent, not when it is picked.
async function claimMedia(att, chatKey, projectId, alias) {
  for (const a of att) {
    const s = await fsp.stat(a.file).catch(() => null);
    if (!s || !s.isFile()) continue;
    addMedia({ ...mediaEntry(a.file, typeof a.name === 'string' ? a.name : path.basename(a.file), s.size), chatKey, projectId: projectId || null, ...(alias ? { alias } : {}) });
  }
}
function rekeyMedia(from, to, projectId) {
  let n = 0;
  for (const m of (st().media || [])) if (m.chatKey === from) { m.chatKey = to; delete m.alias; if (projectId !== undefined) m.projectId = projectId || null; n++; }
  if (n) ctx.saveState();
  return n;
}
function addMedia(entry) {
  const s = st();
  if (!Array.isArray(s.media)) s.media = [];
  if (s.media.some(m => m.file === entry.file && (m.chatKey || null) === (entry.chatKey || null) && (m.projectId || null) === (entry.projectId || null))) return false;
  s.media.unshift(entry);
  if (s.media.length > 5000) s.media.length = 5000;
  ctx.saveState();
  return true;
}
// Images that zot produced live inside the session file; keep a copy on disk so the media library can show them.
async function harvestImages(chatKey, cwd, messages) {
  const dir = mediaDir('zot');
  let made = false;
  for (const m of messages) {
    for (const b of m.blocks) {
      const imgs = b.type === 'image' ? [b] : b.type === 'tool_result' ? (b.images || []) : [];
      for (const img of imgs) {
        if (!img.src || !img.src.startsWith('data:')) continue;
        const ext = IMG_EXT[img.mime];
        if (!ext) continue;
        try {
          const buf = Buffer.from(img.src.slice(img.src.indexOf(',') + 1), 'base64');
          const sha = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20);
          if ((st().mediaGone || {})[`${chatKey}|${sha}`]) continue; // the person removed it from the library
          const file = path.join(dir, `${sha}.${ext}`);
          if (!made) { await fsp.mkdir(dir, { recursive: true }); made = true; }
          if (!(await exists(file))) await fsp.writeFile(file, buf);
          // Removed while this was being written: honour the removal.
          if ((st().mediaGone || {})[`${chatKey}|${sha}`]) { if (!st().media.some(x => x.file === file)) await fsp.unlink(file).catch(() => {}); continue; }
          const p = projectFor(cwd);
          addMedia({ id: sha, file, url: pathToFileURL(file).href, name: `${m.role === 'user' ? 'image' : 'screenshot'}-${sha.slice(0, 6)}.${ext}`, kind: 'image', from: m.role === 'user' ? 'you' : 'zot', bytes: buf.length, time: m.time || new Date().toISOString(), chatKey, projectId: p ? p.id : null });
        } catch { /* a broken image never blocks a chat */ }
      }
    }
  }
}
async function loadChat({ key, limit }) {
  if (!isSessionKey(key)) return { ok: false, error: 'That chat is not a zot session.' };
  if (!(await exists(key))) return { ok: false, error: 'This chat no longer exists on disk.', gone: true };
  let data;
  try { data = await z.loadSession(key, { limit: Math.min(Math.max(+limit || 300, 20), 5000) }); }
  catch (e) { const gone = !(await exists(key)); return { ok: false, gone, error: gone ? 'This chat no longer exists on disk.' : 'This chat could not be read. Another program may be using its file. Try again in a moment.' }; }
  harvestImages(key, data.meta && data.meta.cwd, data.messages).catch(() => {});
  const m = st().chatMeta[key];
  if (m && m.unread) { m.unread = false; ctx.saveState(); }
  return { ok: true, ...data };
}
function setMeta({ key, patch }) {
  if (typeof key !== 'string' || !patch || typeof patch !== 'object') return { ok: false, error: 'Nothing to save.' };
  if (!isSessionKey(key)) return { ok: false, error: 'This chat is not saved yet. Wait for the first answer.' };
  const s = st();
  const m = s.chatMeta[key] || (s.chatMeta[key] = {});
  if (typeof patch.title === 'string') m.title = Array.from(cleanLabel(patch.title.replace(/\s+/g, ' ').trim())).slice(0, 120).join('');
  if (typeof patch.pinned === 'boolean') m.pinned = patch.pinned;
  if (typeof patch.unread === 'boolean') m.unread = patch.unread;
  if (patch.parent === null || (typeof patch.parent === 'string' && patch.parent !== key)) m.parent = patch.parent;
  if (patch.quality && typeof patch.quality === 'object') m.quality = patch.quality;
  if (patch.app === '' || (typeof patch.app === 'string' && cleanSub(patch.app))) { m.app = patch.app ? cleanSub(patch.app) : ''; m.appPicked = patch.appPicked !== false; }
  ctx.saveState();
  ctx.emit('chats:changed', {});
  return { ok: true };
}
async function removeChat({ keys }) {
  const list = [...new Set((Array.isArray(keys) ? keys : []).filter(isSessionKey).map(k => path.resolve(k)))];
  if (!list.length) return { ok: false, error: 'Nothing to delete.' };
  const busy = new Set([...runs.values()].map(r => r.sessionPath).filter(Boolean).map(normAny));
  if (list.some(k => busy.has(normAny(k)))) return { ok: false, error: list.length === 1 ? 'This chat is still working. Stop it first.' : 'One of these chats is still working. Stop it first.' };
  let n = 0, failed = 0;
  const done = [];
  for (const k of list) {
    // What could not be moved (file in use) keeps its name, pin and parent: it is still a chat.
    if (!(await exists(k))) { done.push(k); continue; }
    if (await trashFile(k)) { n++; done.push(k); } else failed++;
  }
  forgetChats(done);
  ctx.saveState();
  ctx.audit('chat.delete', { count: n });
  ctx.emit('chats:changed', {});
  if (!n && failed) return { ok: false, error: failed === 1 ? 'The chat could not be moved to the Recycle Bin, so it was kept. Another program may be using its file.' : `${failed} chats could not be moved to the Recycle Bin, so they were kept.` };
  return { ok: true, removed: n, failed, message: `${n} chat${n === 1 ? '' : 's'} moved to the Recycle Bin${failed ? `, ${failed} could not be deleted` : ''}` };
}
// A sub-chat that starts with everything its parent knows: a copy of the session under a new identity.
async function forkChat({ key }) {
  if (!isSessionKey(key) || !(await exists(key))) return { ok: false, error: 'The chat to branch from no longer exists.' };
  const stat = await fsp.stat(key);
  if (stat.size > 300 * 1024 * 1024) return { ok: false, error: 'This chat is too large to copy. Start a fresh sub-chat instead.' };
  const raw = await fsp.readFile(key, 'utf8');
  const lines = raw.split('\n');
  if (lines.length && !raw.endsWith('\n')) lines.pop(); // a line still being written
  const id = crypto.randomUUID();
  let parentId = null, sawMeta = false;
  const out = [];
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('{"type":"meta"')) {
      try {
        const o = JSON.parse(line);
        if (o.meta) { if (!sawMeta) { parentId = o.meta.id; o.meta.parent = parentId; o.meta.started = new Date().toISOString(); } o.meta.id = id; delete o.meta.alias; delete o.meta.title; sawMeta = true; out.push(JSON.stringify(o)); continue; }
      } catch { /* keep the line as it is */ }
    }
    out.push(line);
  }
  if (!sawMeta) return { ok: false, error: 'This chat cannot be branched (it has no header).' };
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const name = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${id.slice(0, 8)}.jsonl`;
  const file = path.join(path.dirname(key), name);
  await fsp.writeFile(file + '.tmp', out.join('\n') + '\n');
  await fsp.rename(file + '.tmp', file);
  st().chatMeta[file] = { parent: key, title: '' };
  ctx.saveState();
  ctx.emit('chats:changed', {});
  return { ok: true, key: file };
}
// What a person can read in one line of a session: the words of the messages, not the file's own field names.
function lineTexts(o) {
  const out = [];
  if (!o || typeof o !== 'object' || o.type !== 'message' || !o.message || !Array.isArray(o.message.content)) return out;
  for (const b of o.message.content) {
    if (!b || typeof b !== 'object') continue;
    if (typeof b.text === 'string') out.push(b.text);
    if (Array.isArray(b.content)) for (const x of b.content) if (x && typeof x.text === 'string') out.push(x.text);
  }
  return out;
}
async function searchChats({ query }) {
  const q = String(query == null ? '' : query).trim().toLowerCase().slice(0, 500);
  if (q.length < 2) return { ok: true, hits: [] };
  const list = await z.listSessions(ctx.paths.zotHome);
  const hits = [];
  const t0 = Date.now();
  // Plain letters and digits look the same inside the file, so most lines can be skipped without reading them as JSON.
  const plain = /^[a-z0-9 _.,:;!?@#$%^*()\[\]{}+=|~`'-]+$/.test(q);
  let partial = false;
  for (const s of list) {
    if (Date.now() - t0 > 8000 || hits.length >= 40) { partial = true; break; }
    let count = 0, snippet = '';
    try {
      const rs = fs.createReadStream(s.path, { encoding: 'utf8', highWaterMark: 1 << 20 });
      const rl = readline.createInterface({ input: rs, crlfDelay: Infinity });
      for await (const line of rl) {
        if (line.length < q.length || (plain && !line.toLowerCase().includes(q))) continue;
        let o;
        try { o = JSON.parse(line); } catch { continue; }
        for (const raw of lineTexts(o)) {
          const text = raw.replace(/\n*\[Attached files\. Open each one with the read tool before answering\][\s\S]*$/, '').replace(/\n*<studio-context\b[\s\S]*?(<\/studio-context>|$)/, '');
          const low = text.toLowerCase();
          let idx = low.indexOf(q);
          while (idx >= 0) {
            count++;
            if (!snippet) snippet = cleanLabel(text.slice(Math.max(0, idx - 60), idx + q.length + 100)).replace(/\s+/g, ' ').trim();
            idx = low.indexOf(q, idx + q.length);
          }
        }
        if (count > 200 || Date.now() - t0 > 8000) { rl.close(); rs.destroy(); break; }
      }
    } catch { /* a file that cannot be read is skipped */ }
    if (count) hits.push({ key: s.path, count, snippet });
  }
  return { ok: true, hits, partial };
}

/* ============================================================== attachments */
// Copies files into Studio's own folder so zot can read them later, whatever happens to the originals.
// The originals are only read. Nothing shows in the media library until the message is sent (see claimMedia).
async function attach({ files, dataUrl, name }) {
  const dir = mediaDir('sent');
  const out = [], problems = [];
  const add = async (buf, label) => {
    const base = path.basename(String(label).replace(/\\/g, '/'));
    const shown = safeName(cleanLabel(base)) || 'file';
    if (buf.length > ATTACH_MAX) { problems.push(`${shown} is larger than 25 MB.`); return; }
    // Only a plain extension is trusted: anything odd is stored as a neutral file and never shown as a picture.
    const rawExt = path.extname(base).slice(1).toLowerCase();
    const ext = /^[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : 'bin';
    const id = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20);
    const file = path.join(dir, `${id}.${ext}`);
    if (!(await exists(file))) {
      // Written under a temporary name first: a half-written copy must never be handed to zot.
      const tmp = `${file}.tmp-${uid()}`;
      await fsp.writeFile(tmp, buf);
      try { await fsp.rename(tmp, file); } catch (e) { await fsp.unlink(tmp).catch(() => {}); if (!(await exists(file))) throw e; }
    }
    if (!out.some(x => x.file === file)) out.push(mediaEntry(file, shown, buf.length));
  };
  try {
    await fsp.mkdir(dir, { recursive: true });
    if (dataUrl !== undefined && dataUrl !== null) {
      // Only base64 data URLs are accepted; the header must be well formed and the body must really be base64.
      const m = typeof dataUrl === 'string' ? /^data:([\w.+-]+\/[\w.+-]+)?(?:;[\w.+-]+=[\w.+-]*)*;base64,/.exec(dataUrl.slice(0, 300)) : null;
      const body = m ? dataUrl.slice(m[0].length) : '';
      if (!m || !body.trim() || /[^A-Za-z0-9+/=\s]/.test(body.slice(0, 8192)) || /[^A-Za-z0-9+/=\s]/.test(body.slice(-8192))) problems.push('That pasted item is not a picture or file Studio can read.');
      else if (body.length > ATTACH_MAX * 1.4) problems.push(`${safeName(name) || 'That item'} is larger than 25 MB.`);
      else await add(Buffer.from(body, 'base64'), (typeof name === 'string' && name.trim()) || `pasted-${Date.now()}.${IMG_EXT[m[1]] || 'png'}`);
    }
    const list = Array.isArray(files) ? files : [];
    if (list.length > 20) problems.push('Only the first 20 files were read.');
    for (const f of list.slice(0, 20)) {
      if (typeof f !== 'string' || !path.isAbsolute(f)) { problems.push('One item was not a file path.'); continue; }
      const s = await fsp.stat(f).catch(() => null);
      if (!s) { problems.push(`${path.basename(f)} was not found.`); continue; }
      if (!s.isFile()) { problems.push(`${path.basename(f)} is a folder. Attach the files inside it instead.`); continue; }
      if (s.size > ATTACH_MAX) { problems.push(`${path.basename(f)} is larger than 25 MB.`); continue; }
      let buf;
      try { buf = await fsp.readFile(f); } catch { problems.push(`${path.basename(f)} could not be read.`); continue; }
      await add(buf, path.basename(f));
    }
  } catch (e) { return { ok: false, error: 'Could not attach: ' + clip1(e.message), items: out }; }
  if (problems.length) return { ok: false, error: problems.slice(0, 3).join(' ') + (problems.length > 3 ? ` And ${problems.length - 3} more.` : ''), items: out };
  return { ok: true, items: out };
}
const clip1 = (s) => String(s || '').split('\n')[0].slice(0, 200);
async function listMedia({ projectId }) {
  const want = typeof projectId === 'string' && projectId ? projectId : null;
  const s = st();
  const all = Array.isArray(s.media) ? s.media : [];
  // A first message whose run never reported back (Studio was closed meanwhile): find its chat now.
  for (const m of all) {
    if (!m.alias || typeof m.chatKey !== 'string' || !m.chatKey.startsWith('new:')) continue;
    if ([...runs.values()].some(r => r.alias === m.alias)) continue;
    const found = await z.findNamedSession(ctx.paths.zotHome, m.alias).catch(() => null);
    if (found) rekeyMedia(m.chatKey, found); else { delete m.alias; ctx.saveState(); }
  }
  return { ok: true, items: all.filter(m => (m.projectId || null) === want).slice(0, 2000) };
}
function mediaRekey({ from, to, projectId }) {
  if (typeof from !== 'string' || !from || typeof to !== 'string' || !to) return { ok: false, error: 'Nothing to move.' };
  return { ok: true, moved: rekeyMedia(from, to, projectId === undefined ? undefined : (typeof projectId === 'string' ? projectId : null)) };
}
// Takes one item out of the library. With chatKey only that chat's entry goes; the same file sent in another chat stays.
// With file only that copy: a picture the person sent and the same picture made by zot share an id but are two files.
async function removeMedia({ id, chatKey, projectId, file }) {
  if (typeof id !== 'string' || !id) return { ok: false, error: 'Nothing to remove.' };
  const s = st();
  const match = (m) => m.id === id && (typeof file !== 'string' || normAny(m.file) === normAny(file)) && (chatKey === undefined || (m.chatKey || null) === (chatKey || null)) && (projectId === undefined || (m.projectId || null) === (projectId || null));
  // Pictures taken out of a chat's history would come straight back the next time the chat is opened (or when a run
  // ends). They are marked as removed BEFORE anything is awaited, so a collection running meanwhile skips them.
  const zotDir = mediaDir('zot');
  for (const m of (Array.isArray(s.media) ? s.media : []).filter(match)) if (m.chatKey && inside(m.file, zotDir)) { if (!s.mediaGone || typeof s.mediaGone !== 'object') s.mediaGone = {}; s.mediaGone[`${m.chatKey}|${m.id}`] = 1; }
  const hit = await dropMedia(match);
  if (!hit.length) return { ok: false, error: 'That item is no longer in the library.' };
  if (s.mediaGone) { const keys = Object.keys(s.mediaGone); for (const k of keys.slice(0, Math.max(0, keys.length - 3000))) delete s.mediaGone[k]; }
  ctx.saveState();
  return { ok: true, removed: hit.length };
}

/* ==================================================================== runs */
// True while a run (or a start being prepared) works in this chat: the task list waits instead of announcing a task there.
function chatBusy(key) {
  if (typeof key !== 'string' || !key) return false;
  const sp = isSessionKey(key) ? normAny(path.resolve(key)) : null;
  return [...runs.values(), ...starting.values()].some(r => r.chatKey === key || (sp && r.sessionPath && normAny(r.sessionPath) === sp));
}
function listRuns() {
  return [...runs.values()].map(r => ({ runId: r.runId, chatKey: r.chatKey, started: r.started, cwd: r.cwd, pid: r.pid, prompt: r.prompt, sessionPath: r.sessionPath, projectId: r.projectId, paused: !!r.paused, cost: r.cost || 0 }));
}
function normalizeEvent(ev) {
  switch (ev.type) {
    case 'user_message': return { type: ev.type, time: ev.time, blocks: z.normBlocks(ev.content, 'user') };
    case 'assistant_message': return { type: ev.type, time: ev.time, blocks: z.normBlocks(ev.content) };
    case 'tool_result': return { type: 'tool_result', id: ev.id, isError: !!ev.is_error, text: z.clip((ev.content || []).filter(b => typeof b.text === 'string').map(b => b.text).join('\n')), images: z.normBlocks((ev.content || []).filter(b => b.mime_type || b.type === 'image')) };
    case 'tool_call': return { type: 'tool_call', id: ev.id, name: ev.name, args: ev.args };
    default: return ev;
  }
}
const QUALITY_GOAL = (q, widths) => [
  'Website quality goals for this project. They are goals to verify, not recipes: choose your own approach.',
  q.responsive ? `- Responsive: every page works from 320 to 2560 px wide with no horizontal scrolling and nothing clipped or overlapping. On touch widths tap targets are at least 44 px, text at least 12 px and form fields at least 16 px. Mind iOS Safari (visible viewport height, safe areas, input zoom) as well as Android, macOS and Windows browsers.${widths ? ` After you finish, Zot Studio measures every page at ${widths} px and shows the person what is wrong.` : ''} Zot Studio checks the layout itself, so you do not need screenshots or a downloaded browser for that. Every picture stays in this conversation and makes each later step slower and more expensive: take one only when you must see something specific, and keep it small.` : '',
  q.seo ? '- SEO at a senior level from the start: unique title and meta description per page, exactly one h1, canonical URL, lang attribute, Open Graph tags, structured data where it fits, sitemap and robots, hreflang on multilingual sites, fast Core Web Vitals.' : '',
  q.a11y ? '- Accessibility: WCAG 2.2 AA (contrast, keyboard access with visible focus, labels, alt text, landmarks).' : '',
].filter(Boolean).join('\n');

// Starts that are still being prepared count too: two clicks in the same instant must never become two runs,
// and seven chats started together must not all slip under the limit of six.
const starting = new Map(); // token -> { chatKey, sessionPath }
// `internal` comes only from other services in the main process (task lists), never from the window:
// { queue: true } marks a task list run, { plan: true } is the read-only plan run of a task list.
async function startRun(o, internal) {
  internal = internal && typeof internal === 'object' ? internal : {};
  o = o && typeof o === 'object' ? o : {};
  const prompt = (typeof o.prompt === 'string' ? o.prompt : '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  const wanted = Array.isArray(o.attachments) ? o.attachments : [];
  if (!prompt.trim() && !wanted.length) return { ok: false, error: 'Type a message first.' };
  if (o.sessionPath != null && !isSessionKey(o.sessionPath)) return { ok: false, error: 'That chat is not a zot session.' };
  const sessionPath = o.sessionPath ? path.resolve(o.sessionPath) : null;
  const chatKey = String(o.chatKey || sessionPath || '');
  if (!chatKey) return { ok: false, error: 'This message does not belong to a chat.' };
  const active = [...runs.values(), ...starting.values()];
  if (active.some(r => r.chatKey === chatKey || (sessionPath && r.sessionPath && normAny(r.sessionPath) === normAny(sessionPath)))) return { ok: false, error: 'This chat is already working.', busy: true };
  if (active.length >= MAX_RUNS) return { ok: false, error: `${MAX_RUNS} tasks are already running. Wait for one to finish or stop one.`, limit: true };
  const token = {};
  starting.set(token, { chatKey, sessionPath });
  try { return await startRunNow(o, prompt, wanted, chatKey, sessionPath, token, internal); }
  catch (e) { return { ok: false, error: 'zot could not be started: ' + clip1(e && e.message) }; }
  finally { starting.delete(token); }
}
async function startRunNow(o, prompt, wanted, chatKey, sessionPathIn, token, internal = {}) {
  o = { ...o, sessionPath: sessionPathIn };
  let cwd = typeof o.cwd === 'string' && o.cwd ? o.cwd : os.homedir();
  if (!path.isAbsolute(cwd) || !(await isDir(cwd))) { checkMissing().catch(() => {}); return { ok: false, error: `The project folder was moved or deleted: ${cwd}. Put it back, or remove the project from Studio.`, folderMissing: true }; }
  cwd = path.resolve(cwd);
  const proj = projectFor(cwd);
  if (o.sessionPath && !(await exists(o.sessionPath))) return { ok: false, error: 'This chat no longer exists on disk.', gone: true };

  const args = ['--json', '--show-reasoning'];
  let alias = null;
  if (o.sessionPath) args.push('--session', o.sessionPath);
  else { alias = 'studio-' + uid(); args.push('-s', alias); }
  args.push('--cwd', cwd);
  if (o.provider && /^[a-z0-9][\w.-]{0,60}$/i.test(o.provider)) args.push('--provider', o.provider);
  if (o.model && /^[\w.:/@-]{1,120}$/.test(o.model)) args.push('--model', o.model);
  if (o.reasoning && /^(off|minimum|low|medium|high|xhigh|max)$/.test(o.reasoning)) args.push('--reasoning', o.reasoning);
  if (ctx.settings.get('run.noMcp', false)) args.push('--no-mcp');
  // Project settings (Settings, This project) win over the global ones for runs in that project.
  const ps = proj && proj.settings && typeof proj.settings === 'object' ? proj.settings : {};
  // Blocked tools: zot takes an allow-list, so it is only sent when the person blocked something.
  const blocked = Array.isArray(ps.toolsBlocked) ? ps.toolsBlocked : ctx.settings.get('tools.blocked', []);
  const codemode = typeof ps.codemode === 'boolean' ? ps.codemode : ctx.settings.get('run.codemode', false);
  if (codemode) args.push('--codemode');
  const maxSteps = Number.isInteger(ps.maxSteps) ? ps.maxSteps : ctx.settings.get('run.maxSteps', 0);
  if (Number.isInteger(maxSteps) && maxSteps > 0) args.push('--max-steps', String(Math.min(maxSteps, 100000)));
  // The plan step of a task list only reads: no write, edit or shell. Studio's extension adds propose_tasks.
  if (internal.plan) args.push('--tools', 'read,glob');
  else if (Array.isArray(blocked) && blocked.length) {
    const cfg = await z.zotConfig(ctx.paths.zotHome).catch(() => ({}));
    const known = ['read', 'write', 'edit', 'glob', 'bash', ...(cfg && cfg.powershell_enabled ? ['powershell'] : [])];
    const allow = known.filter(t => !blocked.includes(t));
    if (allow.length) args.push('--tools', allow.join(',')); else args.push('--no-tools');
  }
  if (proj && (proj.dev || (!proj.devOff && hasApps(proj.path)))) {
    const q = { responsive: ctx.settings.get('quality.responsive', true), seo: ctx.settings.get('quality.seo', true), a11y: ctx.settings.get('quality.a11y', true) };
    if (q.responsive || q.seo || q.a11y) args.push('--append-system-prompt', QUALITY_GOAL(q, Array.isArray(o.widths) ? o.widths.filter(Number.isFinite).slice(0, 24).join(', ') : ''));
  }

  let text = prompt;
  // Only copies that Studio made itself are handed to zot, and only while they still exist.
  const mediaRoot = path.join(ctx.paths.userData, 'media');
  const att = [];
  for (const a of wanted) {
    if (!a || typeof a.file !== 'string' || !inside(a.file, mediaRoot)) continue;
    const file = path.resolve(a.file);
    if (att.some(x => x.file === file)) continue;
    const s = await fsp.stat(file).catch(() => null);
    if (!s || !s.isFile()) return { ok: false, error: `The attached file ${safeName(a.name) || path.basename(file)} is no longer available. Attach it again.` };
    att.push({ file, name: a.name });
  }
  if (att.length > MAX_ATTACH) return { ok: false, error: `A message can carry at most ${MAX_ATTACH} files. Remove ${att.length - MAX_ATTACH} and send again.` };
  if (!prompt.trim() && !att.length) return { ok: false, error: 'Type a message first.' };
  // What happens around this chat (other projects, other chats, Git, dev servers, the computer): see awareness.cjs.
  // Between the person's words and the attachment list, so both keep their place when the message is shown again.
  try {
    const block = await awareness().build({ cwd, chatKey, sessionPath: o.sessionPath || null, runs: [...runs.values()] });
    if (block) text += `\n\n${block}`;
  } catch (e) { ctx.log('awareness not added', e); }
  if (att.length) text += `\n\n[Attached files. Open each one with the read tool before answering]\n${att.map(a => `- ${a.file}`).join('\n')}`;

  const runId = /^[\w-]{8,64}$/.test(o.runId || '') ? o.runId : crypto.randomUUID();
  // Studio's zot extension: refuses edits over files someone else changed meanwhile, and gives zot the `studio` tool.
  let awEnv = null;
  try {
    const dir = awareness().extensionDir(!!internal.plan);
    awEnv = dir ? await awareness().runEnv(runId, !!internal.plan) : null;
    if (dir && awEnv) args.push('--ext', dir);
  } catch (e) { ctx.log('studio extension not added', e); awEnv = null; }
  if (internal.plan && !awEnv) return { ok: false, error: 'Studio could not prepare the planning tool for zot. Try again, or write the tasks yourself.' };
  if (!usesFake()) { const zp = ctx.zotPath(); if (path.isAbsolute(String(zp || '')) && !(await exists(zp))) return { ok: false, error: 'zot was not found on this computer. Set it up first.', zotMissing: true }; }
  let proc;
  try {
    proc = spawnZot(args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', ZOT_STUDIO: '1', ...(awEnv || {}), ...(internal.plan && awEnv ? { ZOT_STUDIO_PLAN: '1' } : {}) } });
  } catch (e) { return { ok: false, error: 'zot could not be started: ' + e.message, zotMissing: true }; }
  const r = { runId, proc, chatKey, pid: proc.pid, started: Date.now(), cwd, sessionPath: o.sessionPath || null, alias, prompt: prompt.slice(0, 160), projectId: proj ? proj.id : null, parent: isSessionKey(o.parent) ? o.parent : null, queue: !!(internal.queue || internal.plan), stopped: false, paused: false, cost0: null, cost: 0 };
  runs.set(runId, r);
  starting.delete(token);
  try { awareness().runStarted(r); } catch { /* awareness is optional */ }
  if (att.length) await claimMedia(att, o.sessionPath || chatKey, proj ? proj.id : null, alias).catch(e => ctx.log('media not recorded', e));

  // Events are batched: a fast model sends hundreds of small pieces per second.
  let batch = [], timer = null;
  const flush = () => { timer = null; if (batch.length) { ctx.emit('run:events', { items: batch }); batch = []; } };
  const push = (event) => { batch.push({ runId, chatKey, event }); if (batch.length > 400) flush(); else if (!timer) timer = setTimeout(flush, 33); };

  let buf = '', stderr = '', spawnError = null;
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { push({ type: 'log', text: line.slice(0, 2000) + '\n' }); continue; }
      try { push(normalizeEvent(ev)); } catch (e) { ctx.log('bad event', e); }
      if (ev && ev.type === 'usage' && !ev.auxiliary) watchBudget(r, ev);
    }
    if (buf.length > 64 * 1024 * 1024) buf = ''; // a runaway line must not eat memory
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', d => { stderr = (stderr + d).slice(-20000); push({ type: 'stderr', text: String(d).slice(0, 4000) }); watchModelSwap(r, stderr); });
  proc.stdin.on('error', () => {});
  proc.on('error', e => { spawnError = e; });
  proc.on('close', async code => {
    clearTimeout(timer); flush();
    let sessionPath = r.sessionPath;
    try { if (!sessionPath && alias) sessionPath = await z.findNamedSession(ctx.paths.zotHome, alias); } catch { /* reported below */ }
    // Only now does the run stop counting: until here the new chat is shown by the window, not by the list from disk.
    runs.delete(runId);
    try { awareness().runEnded(r, sessionPath, { code: spawnError ? -1 : code, stopped: r.stopped }); if (sessionPath && !r.sessionPath) awareness().rekey(chatKey, sessionPath); } catch { /* awareness is optional */ }
    if (sessionPath && r.parent && !r.sessionPath) { const s = st(); (s.chatMeta[sessionPath] || (s.chatMeta[sessionPath] = {})).parent = r.parent; ctx.saveState(); }
    // The files sent with a first message now belong to the saved chat, even if no window is listening.
    if (sessionPath && !r.sessionPath) rekeyMedia(chatKey, sessionPath);
    const missing = spawnError && spawnError.code === 'ENOENT';
    ctx.emit('run:exit', {
      runId, chatKey, code: spawnError ? -1 : code, stopped: r.stopped, sessionPath, alias, zotMissing: !!missing,
      error: missing ? 'zot was not found on this computer.' : spawnError ? `zot could not be started: ${spawnError.message}` : '',
      stderr: code ? stderr.slice(-3000) : '', ms: Date.now() - r.started, queue: r.queue, modelSwap: r.modelSwap || null,
    });
    for (const fn of runEndListeners) {
      try { Promise.resolve(fn({ runId, chatKey, code: spawnError ? -1 : code, stopped: r.stopped, sessionPath, modelSwap: r.modelSwap || null, stderr: code ? stderr.slice(-3000) : '', error: missing ? 'zot was not found on this computer.' : spawnError ? `zot could not be started: ${spawnError.message}` : '' })).catch(e => ctx.log('run end listener failed', e)); } catch (e) { ctx.log('run end listener failed', e); }
    }
    ctx.emit('run:list', { runs: listRuns() });
    ctx.emit('chats:changed', {});
    if (r.cwd) ctx.emit('git:changed', { cwd: r.cwd });
    // zot may just have created the web project in this folder: offer the dev server button now.
    { const p = projectFor(r.cwd); if (p) fillDev(p).catch(() => {}); }
    // ... or a second site in a subfolder: the chat follows the site it worked on.
    if (sessionPath && !spawnError) settleApp(sessionPath, true, r.started).catch(() => {});
    // Pictures zot made in this run join the library now, not only when the chat is opened again later.
    if (sessionPath && !spawnError) {
      z.loadSession(sessionPath, { limit: 400 }).then(d => harvestImages(sessionPath, (d.meta && d.meta.cwd) || r.cwd, d.messages)).catch(() => { /* collected when the chat is opened */ });
    }
    if (!r.stopped && !spawnError) {
      if (code === 0 && ctx.settings.get('notify.finished', true)) ctx.notify('zot finished', r.prompt);
      else if (code !== 0 && ctx.settings.get('notify.failed', true)) ctx.notify('zot stopped with a problem', r.prompt);
    }
  });
  try { proc.stdin.end(text); } catch { /* the close handler reports it */ }
  ctx.emit('run:list', { runs: listRuns() });
  return { ok: true, runId, alias };
}
// Other services (task lists) follow every run end: { runId, chatKey, code, stopped, sessionPath, error }.
const runEndListeners = [];
function onRunEnd(fn) { if (typeof fn === 'function' && !runEndListeners.includes(fn)) runEndListeners.push(fn); }
async function stopRun({ runId, chatKey }) {
  const r = runId ? runs.get(runId) : [...runs.values()].find(x => x.chatKey === chatKey);
  if (!r) return { ok: true, already: true };
  // A paused zot cannot react to being stopped: it goes on first, and is ended right away.
  if (r.paused) await setPaused(r, false).catch(() => {});
  return { ok: await endRun(r) };
}

/* ---------------------------------------------------------------- pause */
// Pause freezes zot and everything it started (a build, a test run) exactly where they are, through the operating
// system; Resume lets them go on from there. Nothing is ended, no message is sent again, the session stays as it is.
// A model answer that was streaming may time out on the provider's side during a long pause: zot then reports it as
// an ordinary error and "Try another model" or a new message carries on.
// In the installed app the script sits unpacked next to app.asar (package.json asarUnpack): PowerShell cannot read
// files inside the archive.
function pauseScript() { return path.join(__dirname, '..', 'pause.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'); }
function setPaused(r, on) {
  return new Promise(resolve => {
    if (!r || !r.pid) return resolve({ ok: false, error: 'This task is not running.' });
    if (!z.IS_WIN) {
      try { process.kill(-r.pid, on ? 'SIGSTOP' : 'SIGCONT'); } catch { try { process.kill(r.pid, on ? 'SIGSTOP' : 'SIGCONT'); } catch (e) { return resolve({ ok: false, error: 'zot could not be ' + (on ? 'paused' : 'resumed') + ': ' + e.message }); } }
      r.paused = on; return resolve({ ok: true, paused: on });
    }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', pauseScript(), '-Id', String(r.pid), '-Mode', on ? 'suspend' : 'resume'], { windowsHide: true, timeout: 20000 }, (err, out) => {
      const s = String(out || '').trim();
      if (/^ok \d+/.test(s) && +s.split(' ')[1] > 0) { r.paused = on; r.pausedAt = on ? Date.now() : null; return resolve({ ok: true, paused: on }); }
      resolve({ ok: false, error: 'zot could not be ' + (on ? 'paused' : 'resumed') + ': ' + (s.replace(/^error /, '') || (err && err.message) || 'no answer') });
    });
  });
}
async function pauseRun({ runId, chatKey, pause }) {
  const r = runId ? runs.get(runId) : [...runs.values()].find(x => x.chatKey === chatKey);
  if (!r) return { ok: false, error: 'This task is no longer running.', gone: true };
  if (r.stopped) return { ok: false, error: 'This task is being stopped.' };
  const on = pause !== false;
  if (r.paused === on) return { ok: true, paused: on };
  if (r.pausing) return { ok: false, error: 'Wait a moment, the last click is still being handled.' };
  r.pausing = true;
  try {
    const res = await setPaused(r, on);
    if (res.ok) { ctx.emit('run:paused', { runId: r.runId, chatKey: r.chatKey, paused: on }); ctx.emit('run:list', { runs: listRuns() }); }
    return res;
  } finally { r.pausing = false; }
}

/* ---------------------------------------------------------------- budget */
// Warnings, never a stop: the run goes on. Per task (one message and everything zot does for it) and per project
// per month (the costs service adds up every saved chat). Each warning is sent once per run.
function budgets(r) {
  const p = r.projectId ? st().projects.find(x => x.id === r.projectId) : null;
  const ps = p && p.settings && typeof p.settings === 'object' ? p.settings : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return { task: num(ps.budgetTask) || num(ctx.settings.get('budget.task', 0)), month: num(ps.budgetMonth), project: p };
}
// zot runs a model it does not know with its default model instead and says so only on its error output. Studio tells
// the person once per run (the default can cost more than the model they chose).
const SWAP = /model "([^"\r\n]{1,120})" is not in the active catalogue; using "([^"\r\n]{1,120})" instead/;
function watchModelSwap(r, text) {
  if (r.modelSwap) return;
  const m = SWAP.exec(text);
  if (!m) return;
  r.modelSwap = { asked: m[1], used: m[2] };
  const msg = `zot does not know the model ${m[1]} and used ${m[2]} instead. Choose a model from the list for this chat.`;
  ctx.emit('run:model', { runId: r.runId, chatKey: r.chatKey, asked: m[1], used: m[2], text: msg });
}
function watchBudget(r, ev) {
  const cum = ev.cumulative && typeof ev.cumulative.cost_usd === 'number' ? ev.cumulative.cost_usd : null;
  if (cum == null) return;
  if (r.cost0 == null) r.cost0 = Math.max(0, cum - (typeof ev.cost_usd === 'number' ? ev.cost_usd : 0));
  r.cost = Math.max(0, cum - r.cost0);
  const b = budgets(r);
  if (b.task && !r.warnedTask && r.cost >= b.task) {
    r.warnedTask = true;
    const msg = `This task has cost $${r.cost.toFixed(2)} so far, over your limit of $${b.task.toFixed(2)}. zot keeps working: stop or pause it if that is too much.`;
    ctx.emit('run:budget', { runId: r.runId, chatKey: r.chatKey, kind: 'task', cost: r.cost, limit: b.task, text: msg });
    if (ctx.notify) ctx.notify('Task over its cost limit', msg);
  }
  // zot writes every step to the session file as it goes, so the costs service already counts this run. Looked at
  // again at most once a minute.
  if (b.month && b.project && !r.warnedMonth && !r.checkingMonth && Date.now() - (r.monthCheckedAt || 0) > 60000) {
    r.checkingMonth = true;
    r.monthCheckedAt = Date.now();
    let costs = null;
    try { costs = require('./costs.cjs'); } catch { /* not available */ }
    const d = new Date();
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    Promise.resolve(costs && typeof costs.monthCost === 'function' ? costs.monthCost(b.project.id, month) : null).then(spent => {
      r.checkingMonth = false;
      if (typeof spent !== 'number') return;
      const total = spent;
      if (total >= b.month && !r.warnedMonth) {
        r.warnedMonth = true;
        const msg = `${b.project.name} has used $${total.toFixed(2)} this month, over its limit of $${b.month.toFixed(2)}. zot keeps working.`;
        ctx.emit('run:budget', { runId: r.runId, chatKey: r.chatKey, kind: 'month', cost: total, limit: b.month, text: msg });
        if (ctx.notify) ctx.notify('Project over its monthly limit', msg);
      }
    }, () => { r.checkingMonth = false; });
  }
}
// Two stop requests for one run (Esc twice, Stop clicked twice) share one kill. What counts is that zot is gone:
// a kill that reports a failure because the process was already ending is still a success.
function endRun(r) {
  r.stopped = true;
  if (!r.ending) {
    r.ending = (async () => {
      const gone = () => r.proc.exitCode !== null || r.proc.signalCode !== null || !runs.has(r.runId);
      if (gone()) return true;
      if (await killTree(r.pid)) return true;
      for (let i = 0; i < 30 && !gone(); i++) await new Promise(res => setTimeout(res, 50));
      return gone();
    })();
    r.ending.then(ok => { if (!ok) r.ending = null; }, () => { r.ending = null; });
  }
  return r.ending;
}
async function stopAll() {
  await Promise.all([...runs.values()].map(r => endRun(r)));
}

/* ------------------------------------------------- zot processes on this PC */
let lastProcs = [];
async function listProcs() {
  let list = [];
  try { list = await z.listZotProcesses(); } catch { /* shown as empty */ }
  const ours = new Map([...runs.values()].map(r => [r.pid, r]));
  lastProcs = list.map(p => { const r = ours.get(p.pid); return { pid: p.pid, kind: r ? 'studio' : p.kind, started: p.started, mem: p.mem, chatKey: r ? r.chatKey : null, prompt: r ? r.prompt : '', cmd: String(p.cmd || '').replace(/--api-key\s+\S+/g, '--api-key ***').slice(0, 300) }; });
  return { ok: true, procs: lastProcs };
}
async function killProc({ pid }) {
  if (!lastProcs.some(p => p.pid === pid)) return { ok: false, error: 'That is not a zot process.' };
  const r = [...runs.values()].find(x => x.pid === pid);
  ctx.audit('process.stop', { pid });
  return { ok: r ? await endRun(r) : await killTree(pid) };
}

/* ------------------------------------------------- commit message from zot */
async function commitMessage({ cwd }) {
  if (typeof cwd !== 'string' || !(await isDir(cwd))) return { ok: false, error: 'The project folder was not found.' };
  const g = (args) => run('git', ['-c', 'core.quotepath=false', ...args], { cwd });
  const status = await g(['status', '--porcelain']);
  if (status.err) return { ok: false, error: 'Git could not read this folder.' };
  if (!status.stdout.trim()) return { ok: false, error: 'There is nothing to commit.' };
  const stat = await g(['diff', 'HEAD', '--stat']);
  const diff = await g(['diff', 'HEAD', '--unified=1']);
  const body = `Changed files:\n${status.stdout.slice(0, 4000)}\n\nSummary:\n${stat.stdout.slice(0, 3000)}\n\nDiff (may be cut):\n${diff.stdout.slice(0, 22000)}`;
  const ask = 'Write a Git commit message for the changes below. First line: imperative, at most 72 characters, no trailing period. Then a blank line and one to three short lines saying what changed and why. Plain text only: no code fences, no quotes, no preamble.\n\n' + body;
  return new Promise(resolve => {
    let out = '', err = '', done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    let p;
    try { p = spawnZot(['--no-tools', '--no-session', '--no-context-files', '--no-mcp', '--no-ext', '--no-skill', '--reasoning', 'low', '--cwd', cwd], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } }); }
    catch (e) { return finish({ ok: false, error: 'zot could not be started: ' + e.message }); }
    const t = setTimeout(() => { killTree(p.pid); finish({ ok: false, error: 'zot took too long to answer. Try again.' }); }, 75000);
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    p.stdout.on('data', d => { out = (out + d).slice(0, 8000); });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    p.stdin.on('error', () => {});
    p.on('error', e => finish({ ok: false, error: e.code === 'ENOENT' ? 'zot was not found on this computer.' : e.message }));
    p.on('close', code => {
      const msg = out.replace(/^```[a-z]*\n?|```\s*$/g, '').trim();
      if (code === 0 && msg) finish({ ok: true, message: msg });
      else finish({ ok: false, error: (err.trim().split('\n').pop() || 'zot did not return a message.').slice(0, 300) });
    });
    try { p.stdin.end(ask); } catch { /* handled by close */ }
  });
}

/* ---------------------------------------------------------------- register */
let watcher = null, watchTimer = null, missingTimer = null;
function register(handle, c) {
  ctx = c;
  handle('projects:list', async () => { await seedProjects(); return listProjects(); });
  handle('projects:create', createProject);
  handle('projects:update', updateProject);
  handle('projects:remove', removeProject);
  handle('chats:list', listChats);
  handle('chats:load', loadChat);
  handle('chats:setMeta', setMeta);
  handle('chats:app', chatApp);
  handle('chats:remove', removeChat);
  handle('chats:fork', forkChat);
  handle('chats:search', searchChats);
  handle('chats:attach', attach);
  handle('media:list', listMedia);
  handle('media:remove', removeMedia);
  handle('media:rekey', mediaRekey);
  handle('run:start', (p) => startRun(p));
  handle('run:stop', stopRun);
  handle('run:pause', pauseRun);
  handle('run:list', () => ({ ok: true, runs: listRuns() }));
  handle('procs:list', listProcs);
  handle('procs:kill', killProc);
  handle('ai:commitMessage', commitMessage);
  handle('ui:get', ({ key }) => ({ ok: true, value: (st().ui || {})[key] }));
  handle('ui:set', ({ key, value }) => { const s = st(); if (!s.ui || typeof s.ui !== 'object') s.ui = {}; if (typeof key === 'string' && key.length < 60 && key !== '__proto__') { s.ui[key] = value; ctx.saveState(); } return { ok: true }; });
  missingTimer = setInterval(() => { checkMissing().catch(() => {}); }, 4000);
  if (missingTimer.unref) missingTimer.unref();
  // Chats made in the terminal show up in Studio without a restart.
  try {
    const dir = path.join(ctx.paths.zotHome, 'sessions');
    fs.mkdirSync(dir, { recursive: true });
    watcher = fs.watch(dir, { recursive: true }, (_t, f) => {
      if (f && !String(f).endsWith('.jsonl')) return;
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => ctx.emit('chats:changed', {}), 1200);
    });
    watcher.on('error', () => {});
  } catch (e) { ctx.log('session watch failed', e); }
}
function dispose() { try { if (watcher) watcher.close(); } catch { /* closing */ } clearTimeout(watchTimer); clearInterval(missingTimer); }

module.exports = {
  register, stopAll, dispose, createProject, updateProject, removeProject, listProjects, checkMissing, listChats, loadChat, setMeta, removeChat, forkChat, searchChats,
  attach, listMedia, removeMedia, mediaRekey, startRun, stopRun, listRuns, chatBusy, onRunEnd,
  projectFor: (cwd) => projectFor(cwd), _setCtx: (c) => { ctx = c; }, norm, inside, cleanSub, guessApp, settleApp, projectSettingsPatch, pauseRun, watchBudget, safeName, folderNameProblem, cleanLabel, cutLabel, chatTitle, MAX_RUNS, MAX_ATTACH,
};
