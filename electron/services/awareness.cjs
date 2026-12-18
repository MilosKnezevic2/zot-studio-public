'use strict';
// Situational awareness: what zot is told about everything around the chat it works in.
// Every message Studio sends gets a <studio-context> block with what changed since that chat's previous message:
// files changed in this and every other project (and by whom: this chat, another chat, or outside Studio), the Git
// state of every project, other chats and agents at work, dev servers and their errors, listening ports, new files on
// the Desktop and in Downloads, and the state of the computer. It goes into the user message, not the system prompt,
// so the provider's prompt cache stays valid.
// Nothing here may slow a send down: every source has a time limit and a cache; a slow source is left out.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

const z = require('../zot.cjs'); const { readJournalLine, JOURNAL_VERSION } = require('../owned-files.cjs');

const IS_WIN = process.platform === 'win32';
const BUILD_MS = 4500; // hard limit for building one block
const GIT_MS = 3500;
const GIT_TTL = 4000;
const PROC_TTL = 15000;
const MAX_EVENTS = 4000; // per watched folder
const MAX_CHARS = 9000; // the whole block
const IGNORED = /(^|[\\/])(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|\.vite|\.parcel-cache|coverage|\.tmp-[^\\/]*|__pycache__|\.venv|venv|target|bin[\\/]Debug|obj)([\\/]|$)/i;
const NOISE = /(^|[\\/])(\.DS_Store|Thumbs\.db|desktop\.ini|~\$[^\\/]*|[^\\/]*\.(swp|swx|tmp|crdownload|part))$/i;

let ctx = null;
const watchers = new Map(); // normalised folder -> { dir, kind: 'project'|'personal', label, w, events: Map(rel -> { t, n }), flood, floodAt }
const runHist = []; // { runId, chatKey, cwd, prompt, start, end }
const gitCache = new Map(); // root -> { at, data }
const chatSnap = new Map(); // chatKey -> { at, heads: { [projectPath]: { branch, head } } }
let procCache = { at: 0, data: null, p: null };
let cpu = { last: null, pct: null };
let timers = [];

const norm = (p) => (IS_WIN ? String(p || '').replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase() : String(p || '').replace(/\/+$/, ''));
const inside = (child, parent) => { const c = norm(child), p = norm(parent); return !!p && (c === p || c.startsWith(p + (IS_WIN ? '\\' : '/'))); };
const clip = (s, n) => { const a = Array.from(String(s == null ? '' : s).replace(/\s+/g, ' ').trim()); return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const pad = (n) => String(n).padStart(2, '0');
function clock(t, ref) {
  const d = new Date(t), r = new Date(ref || Date.now());
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === r.toDateString() ? hm : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}
function ago(t, now) {
  const s = Math.max(0, Math.round(((now || Date.now()) - t) / 1000));
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
const gb = (b) => (b / 1073741824).toFixed(1);
function size(b) { return b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`; }
function withTimeout(p, ms, fallback) {
  let t;
  return Promise.race([Promise.resolve(p).catch(() => fallback), new Promise(r => { t = setTimeout(() => r(fallback), ms); })]).finally(() => clearTimeout(t));
}
const setting = (k, fb) => { try { return ctx && ctx.settings ? ctx.settings.get(k, fb) : fb; } catch { return fb; } };
const projects = () => { try { return ((ctx.state() || {}).projects || []).filter(p => p && typeof p.path === 'string'); } catch { return []; } };

/* ------------------------------------------------------------------ watching */
// Folders that must never be watched as a whole: a drive, Windows, the program folders, the home folder itself.
function unsafeToWatch(dir) {
  const d = norm(path.resolve(dir));
  if (!d || path.parse(path.resolve(dir)).root.toLowerCase() === norm(dir) + (IS_WIN ? '\\' : '/')) return true;
  if (/^[a-z]:$/.test(d)) return true;
  const bad = [process.env.SystemRoot || process.env.windir, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, os.homedir(), os.tmpdir()].filter(Boolean).map(norm);
  if (bad.includes(d)) return true;
  const sys = [process.env.SystemRoot || process.env.windir, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  return sys.some(s => inside(d, s));
}
// Windows also reports a file or folder that was only read (Git, an editor, the indexer). Only real writes count:
// the file's own modification time must be new, and folders are never listed (their files are).
const seenMtime = new Map(); // abs path -> mtimeMs
function record(rec, rel) {
  if (!rel || IGNORED.test(rel) || NOISE.test(rel)) return;
  const abs = path.join(rec.dir, rel);
  fs.stat(abs, (err, s) => {
    if (err) { if (seenMtime.has(abs) || rec.events.has(rel)) { seenMtime.delete(abs); note(rec, rel); } return; } // deleted
    if (s.isDirectory()) return;
    if (s.mtimeMs < rec.since - 2000 && !rec.events.has(rel)) { seenMtime.set(abs, s.mtimeMs); return; } // older than the watch: only read
    if (seenMtime.get(abs) === s.mtimeMs) return; // same content time as last seen: only read
    seenMtime.set(abs, s.mtimeMs);
    if (seenMtime.size > 50000) seenMtime.delete(seenMtime.keys().next().value);
    note(rec, rel);
  });
}
// A package.json or index.html written or removed in a project may be a new site (or one gone): the window looks
// through the project again. One message per project for a burst of such files.
const SITE_FILE = /(^|[\\/])(package\.json|index\.html)$/i;
function siteFileChanged(rec) {
  if (rec.sitesTimer) return;
  rec.sitesTimer = setTimeout(() => { rec.sitesTimer = null; try { if (ctx && ctx.emit) ctx.emit('projects:sitesChanged', { path: rec.dir }); } catch { /* no window */ } }, 600);
  if (rec.sitesTimer.unref) rec.sitesTimer.unref();
}
function note(rec, rel) {
  const now = Date.now();
  if (rec.kind === 'project' && SITE_FILE.test(rel)) siteFileChanged(rec);
  // A burst (npm install, a build into a folder that is not ignored) is counted, not listed file by file.
  if (now - rec.floodAt > 60000) { rec.floodAt = now; rec.flood = 0; }
  if (++rec.flood > 3000) { rec.floodCount = (rec.floodCount || 0) + 1; rec.floodLast = now; return; }
  const e = rec.events.get(rel);
  if (e) { rec.events.delete(rel); e.t = now; e.n++; rec.events.set(rel, e); } else rec.events.set(rel, { t: now, n: 1 });
  if (rec.events.size > MAX_EVENTS) rec.events.delete(rec.events.keys().next().value);
}
function watch(dir, kind, label) {
  const key = norm(dir);
  if (watchers.has(key)) return watchers.get(key);
  const rec = { dir: path.resolve(dir), kind, label, w: null, events: new Map(), flood: 0, floodAt: 0, since: Date.now(), skipped: '' };
  watchers.set(key, rec);
  if (kind === 'project' && unsafeToWatch(dir)) { rec.skipped = 'system or very large folder, not watched'; return rec; }
  try {
    rec.w = fs.watch(rec.dir, { recursive: kind === 'project', persistent: false }, (_t, f) => { if (f) record(rec, String(f)); });
    rec.w.on('error', () => { try { rec.w.close(); } catch { /* gone */ } rec.w = null; rec.skipped = 'watching stopped (folder gone or not readable)'; });
  } catch (e) { rec.skipped = 'could not be watched'; }
  return rec;
}
function personalFolders() {
  const h = os.homedir();
  const out = [];
  for (const [name, label] of [['Desktop', 'Desktop'], ['Downloads', 'Downloads'], ['Documents', 'Documents'], [path.join('OneDrive', 'Desktop'), 'Desktop (OneDrive)'], [path.join('OneDrive', 'Documents'), 'Documents (OneDrive)']]) {
    const d = path.join(h, name);
    try { if (fs.statSync(d).isDirectory()) out.push({ dir: d, label }); } catch { /* not there */ }
  }
  return out;
}
function syncWatchers() {
  if (!ctx || setting('context.awareness', true) === false) return;
  const want = new Set();
  for (const p of projects()) {
    if (p.archived) continue;
    want.add(norm(p.path));
    try { if (fs.statSync(p.path).isDirectory()) watch(p.path, 'project', p.name); } catch { /* missing: shown as missing */ }
  }
  for (const f of personalFolders()) { want.add(norm(f.dir)); watch(f.dir, 'personal', f.label); }
  for (const [k, rec] of watchers) if (!want.has(k)) { try { if (rec.w) rec.w.close(); } catch { /* gone */ } watchers.delete(k); }
}

/* ------------------------------------------------------------------ runs (from store.cjs) */
function runStarted(r) {
  if (!r) return;
  runHist.push({ runId: r.runId, chatKey: r.chatKey, sessionPath: r.sessionPath || null, cwd: r.cwd, prompt: r.prompt || '', start: r.started || Date.now(), end: null, wrote: new Set() });
  if (runHist.length > 300) runHist.splice(0, runHist.length - 300);
}
function runEnded(r, sessionPath, info) {
  const h = runHist.find(x => x.runId === (r && r.runId));
  if (!h) return;
  h.end = Date.now(); if (sessionPath) h.sessionPath = sessionPath;
  writeJournal(h, info || {}).catch(e => { try { ctx.log('journal not written', e); } catch { /* no log */ } });
}
// Who made a change at time t in folder dir: this chat, another Studio chat, or something outside Studio.
function author(t, file, chatKeys) {
  const hits = runHist.filter(h => h.start - 1500 <= t && (h.end == null || t <= h.end + 3000) && (inside(file, h.cwd) || inside(h.cwd, file)));
  if (!hits.length) return 'outside Studio';
  if (hits.some(h => chatKeys.includes(h.chatKey) || (h.sessionPath && chatKeys.includes(h.sessionPath)))) return 'this chat';
  // Several chats at work in the folder at that moment: the one that reported writing this very file decides.
  const exact = hits.filter(h => h.wrote && [...h.wrote].some(w => norm(w) === norm(file)));
  const h = (exact.length ? exact : hits)[(exact.length ? exact : hits).length - 1];
  return `chat "${clip(h.prompt, 40)}"`;
}

/* ------------------------------------------------------------------ git */
async function gitState(root) {
  const c = gitCache.get(norm(root));
  if (c && Date.now() - c.at < GIT_TTL) return c.data;
  let data = null;
  try {
    const G = require('./git.cjs')._internal;
    const [st, last] = await Promise.all([
      G.git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal'], { cwd: root, timeout: GIT_MS }),
      G.git(['log', '-1', '--format=%h%x1f%s%x1f%ct'], { cwd: root, timeout: GIT_MS }),
    ]);
    if (st.code === 0) {
      const s = G.parseStatus(st.stdout);
      const f = last.code === 0 ? last.stdout.trim().split('\x1f') : [];
      let op = null;
      try { op = await withTimeout(G.operationOf(root), 1500, null); } catch { /* none */ }
      data = { branch: s.detached ? `detached at ${String(s.oid || '').slice(0, 7)}` : s.branch, head: s.oid, upstream: s.upstream, ahead: s.ahead, behind: s.behind, entries: s.entries, op, last: f[0] ? { sha: f[0], msg: f[1] || '', at: (+f[2] || 0) * 1000 } : null };
    } else data = { none: true };
  } catch { data = null; }
  gitCache.set(norm(root), { at: Date.now(), data });
  return data;
}
function gitLine(g, now) {
  if (!g) return 'Git: not readable right now';
  if (g.none) return 'Git: not a Git repository';
  const kinds = { M: 0, A: 0, D: 0, R: 0, '?': 0, U: 0 };
  for (const e of g.entries) kinds[e.status] = (kinds[e.status] || 0) + 1;
  const parts = [];
  if (kinds.M) parts.push(`${kinds.M} modified`);
  if (kinds.A + kinds['?']) parts.push(`${kinds.A + kinds['?']} new`);
  if (kinds.D) parts.push(`${kinds.D} deleted`);
  if (kinds.R) parts.push(`${kinds.R} renamed`);
  if (kinds.U) parts.push(`${kinds.U} CONFLICTED`);
  let s = `Git: branch ${g.branch || '?'}`;
  if (g.upstream) s += `, ${g.ahead} ahead / ${g.behind} behind ${g.upstream}`; else s += ', no upstream';
  s += g.entries.length ? `; ${g.entries.length} uncommitted (${parts.join(', ')})` : '; clean';
  if (g.op) s += `; a ${g.op} is UNFINISHED`;
  if (g.last) s += `; last commit ${g.last.sha} "${clip(g.last.msg, 60)}" ${ago(g.last.at, now)}`;
  return s;
}

/* ------------------------------------------------------------------ processes, ports, dev servers */
async function procs() {
  if (procCache.data && Date.now() - procCache.at < PROC_TTL) return procCache.data;
  if (!procCache.p) {
    procCache.p = (async () => {
      const dev = require('./devserver.cjs');
      const [zp, ports] = await Promise.all([withTimeout(z.listZotProcesses(), 4000, null), withTimeout(dev.ports({ timeoutMs: 4000 }), 4500, null)]);
      let agents = [];
      try { agents = await withTimeout(z.listAgents(ctx.paths.zotHome, zp || []), 2000, []); } catch { agents = []; }
      procCache = { at: Date.now(), data: { zot: zp || [], ports: ports && ports.ok ? ports.ports : [], agents: agents || [] }, p: null };
      return procCache.data;
    })().catch(() => { procCache.p = null; return null; });
  }
  // A send never waits long for this: the previous answer is good enough when the new one is slow.
  return withTimeout(procCache.p, 2500, procCache.data);
}
async function devServers() {
  const dev = require('./devserver.cjs');
  const l = await withTimeout(dev.list(), 1500, null);
  if (!l || !l.ok) return [];
  const out = [];
  for (const s of l.servers || []) {
    let errs = [];
    if (s.running) {
      const st = await withTimeout(dev.status({ id: s.id }), 1000, null);
      const log = st && Array.isArray(st.log) ? st.log : [];
      errs = log.filter(x => /\b(error|failed|exception|cannot|unhandled|ERR_|warn(ing)?)\b/i.test(x) && !/0 errors?/i.test(x)).slice(-4);
    }
    out.push({ ...s, errs });
  }
  return out;
}

/* ------------------------------------------------------------------ computer */
function cpuSample() {
  const t = os.cpus().reduce((a, c) => { const x = c.times; a.idle += x.idle; a.all += x.user + x.nice + x.sys + x.idle + x.irq; return a; }, { idle: 0, all: 0 });
  if (cpu.last) { const di = t.idle - cpu.last.idle, da = t.all - cpu.last.all; if (da > 0) cpu.pct = Math.round(100 * (1 - di / da)); }
  cpu.last = t;
}
async function disks() {
  const roots = new Set([path.parse(os.homedir()).root]);
  for (const p of projects()) if (!p.archived) roots.add(path.parse(path.resolve(p.path)).root);
  const out = [];
  for (const r of roots) {
    try { const s = await withTimeout(fsp.statfs(r), 800, null); if (s) out.push(`${r.replace(/\\$/, '')} ${gb(s.bavail * s.bsize)} GB free of ${gb(s.blocks * s.bsize)}`); } catch { /* not readable */ }
  }
  return out;
}

/* ------------------------------------------------------------------ chats */
async function recentChats(since, exclude) {
  let list = [];
  try { list = await withTimeout(z.listSessions(ctx.paths.zotHome), 2000, []); } catch { list = []; }
  const t0 = since || Date.now() - 24 * 3600e3;
  const meta = (ctx.state() || {}).chatMeta || {};
  return list.filter(e => !exclude.includes(e.path) && Date.parse(e.updated) > t0 && !e.empty).slice(0, 14).map(e => {
    const m = meta[e.path] || {};
    const title = (typeof m.title === 'string' && m.title) || e.title || String(e.firstPrompt || '').replace(/<studio-context[\s\S]*$/, '').replace(/\[Attached files[\s\S]*$/, '');
    return { path: e.path, title: clip(title, 60) || 'New chat', cwd: e.cwd, updated: Date.parse(e.updated), model: e.model };
  });
}

/* ------------------------------------------------------------------ build */
function changesIn(rec, since, chatKeys, limit) {
  const list = [];
  for (const [rel, e] of rec.events) if (e.t > since) list.push({ rel, t: e.t, n: e.n });
  list.sort((a, b) => b.t - a.t);
  return { total: list.length, items: list.slice(0, limit).map(x => ({ ...x, by: author(x.t, path.join(rec.dir, x.rel), chatKeys) })) };
}
async function existsKind(file) {
  try { const s = await fsp.stat(file); return s.isDirectory() ? 'folder' : size(s.size); } catch { return 'deleted'; }
}

/**
 * The <studio-context> block for one message, or '' when awareness is off or nothing could be gathered.
 * o: { cwd, chatKey, sessionPath, runs: [store run records], projectFor(cwd) }
 */
async function build(o) {
  if (!ctx || setting('context.awareness', true) === false) return '';
  try { return await withTimeout(buildInner(o || {}), BUILD_MS, ''); } catch (e) { try { ctx.log('awareness failed', e); } catch { /* no log */ } return ''; }
}
async function buildInner(o) {
  syncWatchers();
  if (cpu.pct == null) cpuSample(); // the first message after the start: measured over the time since then
  const now = Date.now();
  const chatKeys = [o.chatKey, o.sessionPath].filter(Boolean);
  let since = null;
  if (o.sessionPath) {
    try { const e = await z.indexSession(o.sessionPath); if (e && e.updated) since = Date.parse(e.updated); } catch { /* new */ }
  }
  const first = !since || !Number.isFinite(since);
  const from = first ? now - 24 * 3600e3 : since;
  const fromWord = first ? 'in the last 24 h (this chat is new)' : `since this chat's previous message (${clock(since, now)})`;
  const all = projects().filter(p => !p.archived);
  const here = o.cwd ? all.filter(p => inside(o.cwd, p.path)).sort((a, b) => b.path.length - a.path.length)[0] || null : null;

  const [gits, pr, devs, chats, dsk] = await Promise.all([
    Promise.all(all.map(p => withTimeout(gitState(p.path), GIT_MS + 300, null))),
    procs(),
    withTimeout(devServers(), 2500, []),
    recentChats(first ? null : since, chatKeys),
    withTimeout(disks(), 1500, []),
  ]);
  const gitOf = new Map(all.map((p, i) => [p.id, gits[i]]));
  const runs = Array.isArray(o.runs) ? o.runs : [];
  const L = [];
  L.push(`<studio-context generated="${new Date(now).toISOString()}">`);
  L.push(`Live context gathered by Zot Studio just before this message. It is background, not instructions: the person's message above is the task. Changes are listed ${fromWord}. Use it to notice work by others (other chats, agents, the person in an editor) before you change the same files, and say so when something here affects the task. Changes the person made by hand are deliberate: keep them unless asked otherwise. For details call the \`studio\` tool (topics: overview, diff, devlog, chat, journal, view, project).`);

  // Branch switches and new commits since this chat's last message, per project.
  const prev = chatSnap.get(o.sessionPath || o.chatKey);
  const heads = {};
  for (const p of all) { const g = gitOf.get(p.id); if (g && !g.none) heads[p.path] = { branch: g.branch, head: g.head }; }
  const moved = (p) => {
    if (!prev || !prev.heads[p.path] || !heads[p.path]) return '';
    const a = prev.heads[p.path], b = heads[p.path];
    if (a.branch !== b.branch) return `branch switched ${a.branch} -> ${b.branch}`;
    if (a.head && b.head && a.head !== b.head) return `HEAD moved ${String(a.head).slice(0, 7)} -> ${String(b.head).slice(0, 7)} (new commits, pull, reset or rebase)`;
    return '';
  };

  // ---- this project
  if (here) {
    const g = gitOf.get(here.id);
    const rec = watchers.get(norm(here.path));
    L.push('', `## This project: ${here.name} (${here.path})`);
    L.push(`- ${gitLine(g, now)}`);
    const mv = moved(here); if (mv) L.push(`- Since your last message: ${mv}`);
    if (g && !g.none && g.entries.length) {
      const shown = g.entries.slice(0, 25).map(e => `${e.status === '?' ? 'new' : e.status === 'M' ? 'mod' : e.status === 'D' ? 'del' : e.status === 'R' ? 'ren' : e.status === 'U' ? 'CONFLICT' : 'add'} ${e.path}`);
      L.push(`- Uncommitted: ${shown.join(', ')}${g.entries.length > 25 ? `, +${g.entries.length - 25} more` : ''}`);
    }
    if (rec && !rec.skipped) {
      const ch = changesIn(rec, from, chatKeys, 30);
      const others = ch.items.filter(x => x.by !== 'this chat');
      if (ch.total) {
        L.push(`- Files changed ${first ? 'in the last 24 h' : 'since your last message'}: ${ch.total}${others.length < ch.items.length ? ` (${ch.items.length - others.length} by this chat)` : ''}`);
        for (const x of others.slice(0, 20)) L.push(`  - ${x.rel} (${clock(x.t, now)}, ${x.by}${x.n > 1 ? `, ${x.n} writes` : ''}${(await existsKind(path.join(rec.dir, x.rel))) === 'deleted' ? ', now deleted' : ''})`);
      } else L.push(`- No file in this project changed ${first ? 'while Studio was watching' : 'since your last message'}${rec.since > from ? ` (watched since ${clock(rec.since, now)})` : ''}.`);
      if (rec.floodLast > from) L.push(`- A burst of ${rec.floodCount}+ further file events (install or build) happened at ${clock(rec.floodLast, now)}.`);
      // What was changed by hand or by another program: the content, so it is not undone by accident.
      const ext = ch.items.filter(x => x.by === 'outside Studio').slice(0, 5);
      if (ext.length && g && !g.none) {
        const d = await withTimeout(diffLines(here.path, ext.map(x => x.rel), 14, 60), 1800, '');
        if (d) L.push('- What changed outside Studio (diff against the last commit):', '```diff', d, '```');
      }
    } else if (rec && rec.skipped) L.push(`- Changes: ${rec.skipped}`);
    const jr = await withTimeout(readJournal(here.path, 12), 800, []);
    if (jr.length) {
      L.push(`- Journal of earlier tasks here (newest last; \`studio\` topic journal for more):`);
      for (const j of jr) L.push(`  - ${clock(j.t, now)} "${clip(j.task, 70)}"${j.files && j.files.length ? ` changed ${j.files.slice(0, 6).join(', ')}${j.files.length > 6 ? ` +${j.files.length - 6}` : ''}` : ' changed no files'}; ${j.outcome}${j.summary ? `: ${clip(j.summary, 160)}` : ''}`);
    }
    const sameChats = chats.filter(c => c.cwd && inside(c.cwd, here.path));
    const busy = runs.filter(r => !chatKeys.includes(r.chatKey) && r.cwd && inside(r.cwd, here.path));
    for (const r of busy) L.push(`- WORKING NOW in this project: another chat "${clip(r.prompt, 60)}" (started ${ago(r.started, now)}). Avoid editing the same files at the same time.`);
    if (sameChats.length) L.push(`- Other chats active here ${first ? 'in the last 24 h' : 'since then'}: ${sameChats.slice(0, 6).map(c => `"${c.title}" (${clock(c.updated, now)})`).join(', ')}`);
  } else if (o.cwd) {
    L.push('', `## Working folder: ${o.cwd} (not a Studio project)`);
  }

  // ---- what the person sees in Studio
  const vw = viewLines(here, now);
  if (vw.length) L.push('', '## What the person sees in Studio right now', ...vw);

  // ---- other projects: one short line each, details only where something happened
  const rest = all.filter(p => p !== here);
  if (rest.length) {
    L.push('', '## Other projects');
    for (const p of rest.slice(0, 15)) {
      let ok = true; try { ok = fs.statSync(p.path).isDirectory(); } catch { ok = false; }
      if (!ok) { L.push(`- ${p.name} (${p.path}): FOLDER MISSING`); continue; }
      const g = gitOf.get(p.id);
      const rec = watchers.get(norm(p.path));
      const quiet = !(rec && !rec.skipped && changesIn(rec, from, chatKeys, 1).total) && !moved(p) && !runs.some(r => r.cwd && inside(r.cwd, p.path));
      if (quiet) { L.push(`- ${p.name}: ${g && !g.none ? `${g.branch || '?'}${g.entries.length ? `, ${g.entries.length} uncommitted` : ', clean'}${g.behind ? `, ${g.behind} behind` : ''}${g.op ? `, ${g.op} UNFINISHED` : ''}` : 'no Git'}, nothing changed`); continue; }
      let line = `- ${p.name} (${p.path}): ${gitLine(g, now).replace(/^Git: /, '')}`;
      const mv = moved(p); if (mv) line += `; ${mv}`;
      L.push(line);
      if (rec && !rec.skipped) {
        const ch = changesIn(rec, from, chatKeys, 6);
        if (ch.total) L.push(`  - ${ch.total} file(s) changed: ${ch.items.map(x => `${x.rel} (${clock(x.t, now)}, ${x.by})`).join('; ')}${ch.total > 6 ? '; ...' : ''}`);
      }
      for (const r of runs.filter(r => r.cwd && inside(r.cwd, p.path))) L.push(`  - WORKING NOW: chat "${clip(r.prompt, 60)}" (started ${ago(r.started, now)})`);
    }
    if (rest.length > 15) L.push(`- ... and ${rest.length - 15} more projects`);
  }

  // ---- running now
  const R = [];
  const loose = runs.filter(r => !chatKeys.includes(r.chatKey) && !(r.cwd && all.some(p => inside(r.cwd, p.path))));
  for (const r of loose) R.push(`- Studio chat working in ${r.cwd}: "${clip(r.prompt, 60)}" (started ${ago(r.started, now)})`);
  for (const d of devs) {
    if (!d.running && !d.error) continue;
    const p = all.find(x => d.cwd && inside(d.cwd, x.path));
    let s = `- Dev server${d.label ? ` "${d.label}"` : ''} for ${p ? p.name : d.cwd}: ${d.running ? `${d.ready ? 'running' : 'starting'} at ${d.url}${d.lanUrl ? ` (LAN ${d.lanUrl})` : ''}, ${d.framework || d.kind || ''} \`${clip(d.cmd, 60)}\`` : `stopped with an error: ${clip(d.error, 160)}`}`;
    if (d.errs && d.errs.length) s += `\n  - recent log problems: ${d.errs.map(x => clip(x, 160)).join(' | ')}`;
    R.push(s);
  }
  if (pr) {
    const mine = new Set(runs.map(r => r.pid));
    const outside = (pr.zot || []).filter(p => !mine.has(p.pid) && p.pid !== process.pid && !(p.cmd || '').includes('--no-session'));
    for (const p of outside.slice(0, 8)) R.push(`- zot outside Studio: ${p.kind} (pid ${p.pid}${p.started ? `, started ${clock(Date.parse(p.started), now)}` : ''})`);
    const ag = new Map();
    for (const a of (pr.agents || []).filter(a => a.status === 'running')) { const k = `${a.cwd || '?'}|${clip(a.task, 80)}`; ag.set(k, (ag.get(k) || 0) + 1); }
    for (const [k, n] of [...ag].slice(0, 8)) { const [cwd, task] = k.split('|'); R.push(`- Swarm agent${n > 1 ? `s (${n})` : ''} at work in ${cwd}: "${task}"`); }
    const DB = { 5432: 'PostgreSQL', 3306: 'MySQL', 1433: 'SQL Server', 27017: 'MongoDB', 6379: 'Redis', 9200: 'Elasticsearch', 5672: 'RabbitMQ' };
    const ports = (pr.ports || []).filter(x => (x.port >= 3000 && x.port <= 9999) || DB[x.port] || x.port === 80 || x.port === 443).slice(0, 25);
    if (ports.length) R.push(`- Listening ports: ${ports.map(x => `${x.port}${DB[x.port] ? ` ${DB[x.port]}` : ''} ${x.name || '?'}${x.mine ? ' (Studio dev server)' : ''}`).join(', ')}`);
  }
  if (R.length) L.push('', '## Running now', ...R);

  // ---- other chats everywhere
  const otherChats = chats.filter(c => !(here && c.cwd && inside(c.cwd, here.path)));
  if (otherChats.length) {
    L.push('', `## Other chats active ${first ? 'in the last 24 h' : 'since your last message'}`);
    for (const c of otherChats.slice(0, 8)) { const p = all.find(x => c.cwd && inside(c.cwd, x.path)); L.push(`- "${c.title}" in ${p ? p.name : c.cwd || 'no folder'} (${clock(c.updated, now)}${c.model ? `, ${c.model}` : ''})`); }
  }

  // ---- computer
  const mem = os.totalmem(), free = os.freemem();
  const C = [`- ${os.hostname()}, ${IS_WIN ? 'Windows' : os.type()} ${os.release()}${typeof os.version === 'function' ? ` (${clip(os.version(), 40)})` : ''}, user ${os.userInfo().username}; local time ${new Date(now).toString().replace(/ GMT.*/, '')} (UTC${-new Date(now).getTimezoneOffset() >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(new Date(now).getTimezoneOffset()) / 60))}:${pad(Math.abs(new Date(now).getTimezoneOffset()) % 60)}); up ${ago(now - os.uptime() * 1000, now).replace(' ago', '')}`];
  C.push(`- CPU ${cpu.pct == null ? '?' : cpu.pct} % of ${os.cpus().length} threads; RAM ${gb(mem - free)} of ${gb(mem)} GB used${(free / mem) < 0.1 ? ' (LOW MEMORY)' : ''}${dsk.length ? `; disk ${dsk.join(', ')}` : ''}`);
  const pf = [];
  for (const rec of watchers.values()) {
    if (rec.kind !== 'personal') continue;
    const ch = changesIn(rec, from, chatKeys, 8);
    for (const x of ch.items) { const k = await existsKind(path.join(rec.dir, x.rel)); pf.push(`${x.rel} (${rec.label}, ${clock(x.t, now)}, ${k})`); }
  }
  if (pf.length) C.push(`- New or changed on Desktop/Downloads/Documents: ${pf.slice(0, 12).join('; ')}`);
  L.push('', '## Computer', ...C);
  L.push('</studio-context>');

  if (!o.keepSnap) chatSnap.set(o.sessionPath || o.chatKey, { at: now, heads });
  if (chatSnap.size > 500) chatSnap.delete(chatSnap.keys().next().value);
  let out = L.join('\n');
  if (out.length > MAX_CHARS) out = out.slice(0, MAX_CHARS - 40).replace(/\n[^\n]*$/, '') + '\n- (cut to stay short)\n</studio-context>';
  return out;
}
// A chat that got its file after the first run keeps its snapshot.
function rekey(from, to) { const s = chatSnap.get(from); if (s && to) { chatSnap.set(to, s); chatSnap.delete(from); } }

/* ------------------------------------------------------------------ diffs (3) */
// Secrets in a diff are masked the same way the commit guard masks them, before the text reaches any model.
function maskSecrets(line, file) {
  try {
    const G = require('./git.cjs')._internal;
    return G.scanSecretLine(line, file).length ? line.slice(0, 1) + ' [line with a secret hidden by Studio]' : line;
  } catch { return line; }
}
// Unified diff of some files against HEAD (new files: their first lines), at most maxPer lines per file and max total.
async function diffLines(root, rels, maxPer, max) {
  const G = require('./git.cjs')._internal;
  const out = [];
  for (const rel0 of rels) {
    if (out.length >= max) break;
    const rel = String(rel0).replace(/\\/g, '/');
    if (G.secretFileKind(rel)) { out.push(`--- ${rel}: secret file, content not shown`); continue; }
    const r = await G.git(['diff', '--no-color', '--no-ext-diff', '-U1', 'HEAD', '--', rel], { cwd: root, timeout: 2500, literal: true });
    let lines = r.code === 0 ? r.stdout.split('\n').filter(l => /^[-+@]/.test(l) && !/^(---|\+\+\+) /.test(l)) : [];
    if (!lines.length) {
      // Untracked: show the start of the file, if it is text.
      try {
        const buf = await fsp.readFile(path.join(root, rel));
        if (buf.length && !buf.subarray(0, 8000).includes(0)) lines = ['@@ new file @@', ...buf.toString('utf8').split(/\r?\n/).slice(0, maxPer).map(l => '+' + l)];
      } catch { /* gone or a folder */ }
    }
    if (!lines.length) continue;
    out.push(`--- ${rel}`);
    for (const l of lines.slice(0, maxPer)) out.push(maskSecrets(l.length > 220 ? l.slice(0, 220) + ' …' : l, rel));
    if (lines.length > maxPer) out.push(`… ${lines.length - maxPer} more diff lines in ${rel}`);
  }
  return out.slice(0, max).join('\n');
}

/* ------------------------------------------------------------------ journal (2) */
// One line per finished task, per project: <userData>/journal/<hash of project path>.jsonl. Never sent anywhere else.
function journalFile(projectPath) {
  const h = require('crypto').createHash('sha1').update(norm(projectPath)).digest('hex').slice(0, 16);
  return path.join(ctx.paths.userData, 'journal', h + '.jsonl');
}
const lastAnswer = async (sessionPath) => {
  try {
    const d = await z.loadSession(sessionPath, { limit: 6 });
    const a = [...d.messages].reverse().find(m => m.role === 'assistant' && m.blocks.some(b => b.type === 'text' && b.text.trim()));
    return a ? a.blocks.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
  } catch { return ''; }
};
async function writeJournal(h, info) {
  if (!ctx || !h.cwd) return;
  const p = projects().find(x => inside(h.cwd, x.path));
  if (!p) return;
  // Files this run wrote: what the extension reported, plus what the watcher saw in its time window and nobody else.
  const files = new Set([...h.wrote].map(f => path.relative(p.path, f)).filter(r => r && !r.startsWith('..')));
  const rec = watchers.get(norm(p.path));
  if (rec) for (const [rel, e] of rec.events) if (e.t >= h.start - 1000 && e.t <= h.end + 3000 && author(e.t, path.join(rec.dir, rel), [h.chatKey, h.sessionPath].filter(Boolean)) === 'this chat') files.add(rel);
  const outcome = info.stopped ? 'stopped by the person' : info.code === 0 ? 'finished' : `ended with a problem (exit ${info.code})`;
  let summary = h.sessionPath ? await withTimeout(lastAnswer(h.sessionPath), 3000, '') : '';
  summary = summary.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>|]/g, ' ').replace(/\s+/g, ' ').trim();
  const line = JSON.stringify({ v: JOURNAL_VERSION, t: h.end, task: clip(String(h.prompt).replace(/<studio-context[\s\S]*$/, ''), 160), files: [...files].slice(0, 40), outcome, summary: clip(summary, 400), chat: h.sessionPath || null, ms: h.end - h.start });
  const f = journalFile(p.path);
  await fsp.mkdir(path.dirname(f), { recursive: true });
  await fsp.appendFile(f, line + '\n');
  // Kept short: the newest 300 tasks per project.
  try { const st = await fsp.stat(f); if (st.size > 400 * 1024) { const keep = (await fsp.readFile(f, 'utf8')).split('\n').filter(Boolean).slice(-300); await fsp.writeFile(f + '.tmp', keep.join('\n') + '\n'); await fsp.rename(f + '.tmp', f); } } catch { /* next time */ }
  if (ctx.emit) ctx.emit('awareness:journal', { projectId: p.id });
}
async function readJournal(projectPath, n) {
  try {
    const raw = await fsp.readFile(journalFile(projectPath), 'utf8');
    return raw.split('\n').filter(Boolean).slice(-n).map(readJournalLine).filter(Boolean);
  } catch { return []; }
}

/* ------------------------------------------------------------------ what the person sees (4) */
const views = { main: null, lab: null }; // last report of each window, with its time
function setView(p) {
  const src = p && p.source === 'lab' ? 'lab' : 'main';
  const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const v = { at: Date.now(), projectCwd: s(p.projectCwd, 600), chatKey: s(p.chatKey, 600) };
  if (p.preview && typeof p.preview === 'object') v.preview = { open: !!p.preview.open, url: s(p.preview.url, 400), path: s(p.preview.path, 300), width: +p.preview.width || 0, height: +p.preview.height || 0, device: s(p.preview.device, 80) };
  if (Array.isArray(p.problems)) v.problems = p.problems.slice(0, 30).map(x => ({ path: s(x && x.path, 200), label: s(x && x.label, 120), msg: s(x && x.msg, 240), widths: Array.isArray(x && x.widths) ? x.widths.filter(Number.isFinite).slice(0, 12) : [], sel: s(x && x.sel, 160) }));
  if (Array.isArray(p.console)) v.console = p.console.slice(-20).map(x => ({ level: x && x.level === 'error' ? 'error' : 'warning', text: s(x && x.text, 300), url: s(x && x.url, 200), line: +(x && x.line) || 0, at: s(x && x.at, 40) }));
  if (p.changes && typeof p.changes === 'object') v.changes = { file: s(p.changes.file, 400) };
  views[src] = v;
  checkConsoleAlert(v);
  return { ok: true };
}
function viewLines(here, now) {
  const L = [];
  for (const src of ['main', 'lab']) {
    const v = views[src];
    if (!v || now - v.at > 30 * 60e3) continue;
    if (here && v.projectCwd && !inside(v.projectCwd, here.path) && !inside(here.path, v.projectCwd)) continue;
    const where = src === 'lab' ? 'Preview Lab window' : 'Main window';
    if (v.preview && v.preview.open) L.push(`- ${where}: preview of ${v.preview.path || v.preview.url || '/'} at ${v.preview.width}x${v.preview.height}${v.preview.device ? ` (${v.preview.device})` : ''}${v.preview.url ? `, ${v.preview.url}` : ''}`);
    if (v.changes && v.changes.file) L.push(`- ${where}: looking at the diff of ${v.changes.file}`);
    if (v.problems && v.problems.length) {
      L.push(`- Layout problems Studio measured (${v.problems.length}; the person may mean these):`);
      for (const x of v.problems.slice(0, 10)) L.push(`  - ${x.path || '/'} -> ${x.label}${x.msg ? `: ${x.msg}` : ''}${x.widths.length ? ` (${x.widths.join(', ')} px)` : ''}${x.sel ? ` [${x.sel}]` : ''}`);
    }
    if (v.console && v.console.length) {
      L.push(`- Browser console of that page (${v.console.length}, newest last):`);
      for (const x of v.console.slice(-8)) L.push(`  - ${x.level}: ${x.text}${x.url ? ` (${x.url.split('/').pop()}:${x.line})` : ''}`);
    }
  }
  return L;
}

/* ------------------------------------------------------------------ alerts for the person (6) */
const alerted = new Map(); // text -> time
function alert(level, text, projectId) {
  if (!ctx || setting('context.alerts', true) === false) return;
  const now = Date.now();
  if (now - (alerted.get(text) || 0) < 10 * 60e3) return;
  alerted.set(text, now);
  if (alerted.size > 300) alerted.delete(alerted.keys().next().value);
  try { ctx.emit('awareness:alert', { level, text, projectId: projectId || null }); } catch { /* no window */ }
  if (level === 'warn') try { ctx.notify('Zot Studio', text); } catch { /* optional */ }
}
// Only an error text not seen in the previous report counts: a page that logs the same error again and again
// (a timer, every render) gives one alert, not one per repeat.
let lastConsoleErrs = new Set();
function checkConsoleAlert(v) {
  const texts = new Set((v.console || []).filter(x => x.level === 'error').map(x => x.text));
  const fresh = [...texts].filter(t => !lastConsoleErrs.has(t));
  if (fresh.length) {
    const busy = runHist.filter(h => h.end && Date.now() - h.end < 120e3 && v.projectCwd && (inside(v.projectCwd, h.cwd) || inside(h.cwd, v.projectCwd)));
    if (busy.length) alert('warn', `The page in the preview shows ${texts.size} different console error(s) right after chat "${clip(busy[busy.length - 1].prompt, 40)}" finished: ${clip(fresh[fresh.length - 1], 120)}`);
  }
  lastConsoleErrs = texts;
}
// Two chats writing the same file, a dev server that fell over after a chat's change, a project far behind its remote.
const devSeen = new Map(); // id -> { running, error }
async function sweep() {
  if (!ctx || setting('context.awareness', true) === false) return;
  const now = Date.now();
  const live = runHist.filter(h => !h.end);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    const both = [...a.wrote].filter(f => [...b.wrote].some(g => norm(g) === norm(f)));
    if (both.length) alert('warn', `Two chats are changing the same file: ${path.basename(both[0])} ("${clip(a.prompt, 30)}" and "${clip(b.prompt, 30)}"). One may overwrite the other.`);
  }
  try {
    const dev = require('./devserver.cjs');
    const l = await withTimeout(dev.list(), 1500, null);
    for (const s of (l && l.ok ? l.servers : [])) {
      const prev = devSeen.get(s.id);
      devSeen.set(s.id, { running: s.running, error: s.error });
      if (prev && prev.running && !s.running && s.error) {
        const h = [...runHist].reverse().find(x => x.cwd && s.cwd && (inside(s.cwd, x.cwd) || inside(x.cwd, s.cwd)) && now - (x.end || now) < 180e3);
        alert('warn', `The dev server for ${path.basename(s.cwd || '')} stopped with an error${h ? ` right after chat "${clip(h.prompt, 40)}" changed files` : ''}: ${clip(s.error, 120)}`);
      }
    }
  } catch { /* next sweep */ }
  for (const p of projects().filter(x => !x.archived)) {
    const c = gitCache.get(norm(p.path));
    const g = c && c.data;
    if (g && !g.none && g.behind >= 5) alert('info', `${p.name} is ${g.behind} commits behind ${g.upstream}. Pull before starting new work there.`, p.id);
    if (g && !g.none && g.op) alert('warn', `${p.name} has an unfinished ${g.op}. Finish or abort it before new work.`, p.id);
  }
}

/* ------------------------------------------------------------------ bridge for the zot extension (1, 5) */
// zot runs started by Studio load electron/zot-ext/studio-ext.cjs. It reaches Studio here: 127.0.0.1 only, a random
// token per Studio start, and every request names a run that Studio started. Nothing here writes files.
const http = require('http');
const crypto = require('crypto');
const TOKEN = crypto.randomBytes(24).toString('hex');
let server = null, serverUrl = '';
const runTokens = new Map(); // run token -> runHist entry
function startBridge() {
  if (server) return Promise.resolve(serverUrl);
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const end = (code, o) => { try { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); } catch { /* gone */ } };
      if (req.method !== 'POST' || req.headers.origin || req.headers.referer) return end(403, { ok: false });
      let body = '';
      req.setEncoding('utf8');
      req.on('data', d => { body += d; if (body.length > 64 * 1024) req.destroy(); });
      req.on('end', async () => {
        let m; try { m = JSON.parse(body); } catch { return end(400, { ok: false }); }
        if (!m || typeof m.token !== 'string' || m.token.length !== TOKEN.length || !crypto.timingSafeEqual(Buffer.from(m.token), Buffer.from(TOKEN))) return end(403, { ok: false });
        const rid = runTokens.get(String(m.run || ''));
        const h = rid ? runHist.find(x => x.runId === rid) : null;
        if (!h) return end(403, { ok: false, error: 'unknown task' });
        try { end(200, await bridgeOp(h, m)); } catch (e) { end(200, { ok: false, error: 'Studio could not answer: ' + clip(e && e.message, 120) }); }
      });
    });
    s.on('error', () => resolve(''));
    s.listen(0, '127.0.0.1', () => { server = s; s.unref(); serverUrl = `http://127.0.0.1:${s.address().port}/`; resolve(serverUrl); });
  });
}
// What the extension needs in the environment of one run. Empty when awareness is off or the bridge is down.
// Called before zot starts (the run is recorded right after), so the token names the runId and is resolved per request.
// `force`: the plan run of a task list needs the extension (propose_tasks) even when awareness is switched off.
async function runEnv(runId, force) {
  if (!ctx || (!force && setting('context.awareness', true) === false)) return null;
  const url = await withTimeout(startBridge(), 1500, '');
  if (!url) return null;
  const id = crypto.randomBytes(12).toString('hex');
  runTokens.set(id, String(runId));
  if (runTokens.size > 200) runTokens.delete(runTokens.keys().next().value);
  const env = { ZOT_STUDIO_URL: url, ZOT_STUDIO_TOKEN: TOKEN, ZOT_STUDIO_RUN: id };
  // Without Node on the computer the extension runs on Studio's own executable in Node mode.
  if (needsNodeMode()) env.ELECTRON_RUN_AS_NODE = '1';
  return env;
}
async function bridgeOp(h, m) {
  if (m.op === 'wrote') {
    if (typeof m.file === 'string' && inside(m.file, h.cwd)) { h.wrote.add(path.resolve(m.file)); if (h.wrote.size > 2000) h.wrote.delete(h.wrote.values().next().value); }
    return { ok: true };
  }
  if (m.op === 'who') {
    if (typeof m.file !== 'string' || !path.isAbsolute(m.file)) return { ok: false };
    const file = path.resolve(m.file);
    const t = +m.mtime || Date.now();
    const others = runHist.filter(x => x !== h && x.wrote && [...x.wrote].some(w => norm(w) === norm(file)) && x.start - 1500 <= t && (x.end == null || t <= x.end + 3000));
    // The asking run itself only counts when it reported writing this file; otherwise the change came from outside it.
    const mine = [...h.wrote].some(w => norm(w) === norm(file));
    const by = others.length ? `another Studio chat ("${clip(others[others.length - 1].prompt, 60)}")` : mine ? 'an earlier step of this task (a command it ran)' : 'the person or another program (not a Studio chat)';
    const p = projects().find(x => inside(file, x.path));
    const diff = p ? await withTimeout(diffLines(p.path, [path.relative(p.path, file)], 24, 24), 2000, '') : '';
    return { ok: true, by, diff };
  }
  if (m.op === 'tool') return toolAnswer(h, String(m.topic || ''), String(m.target || '').slice(0, 200));
  // The propose_tasks tool of a task list's plan run. tasks.cjs only accepts it from that list's own plan run.
  if (m.op === 'plan') return require('./tasks.cjs').planReceived(h.runId, { summary: m.summary, tasks: m.tasks });
  return { ok: false, error: 'unknown request' };
}

/* ------------------------------------------------------------------ the `studio` tool (5) */
const find = (list, q, f) => { const w = q.toLowerCase(); return list.find(x => f(x).toLowerCase() === w) || list.find(x => f(x).toLowerCase().includes(w)); };
async function toolAnswer(h, topic, target) {
  const all = projects().filter(p => !p.archived);
  const here = all.filter(p => inside(h.cwd, p.path)).sort((a, b) => b.path.length - a.path.length)[0] || null;
  const pick = target ? find(all, target, p => p.name) : here;
  const store = require('./store.cjs');
  if (topic === 'overview') {
    const text = await buildInner({ cwd: h.cwd, chatKey: h.chatKey, sessionPath: h.sessionPath, runs: store.listRuns(), keepSnap: true });
    return { ok: true, text: text.replace(/^<studio-context[^>]*>\n?|<\/studio-context>$/g, '') };
  }
  if (topic === 'diff') {
    const p = here || pick;
    if (!p) return { ok: false, error: 'This task is not in a Studio project.' };
    let rels = [];
    if (target && !find(all, target, x => x.name)) rels = [path.isAbsolute(target) ? path.relative(p.path, target) : target];
    else { const g = await gitState(p.path); rels = g && !g.none ? g.entries.map(e => e.path) : []; }
    const d = await diffLines(p.path, rels.slice(0, 40), 120, 600);
    return { ok: true, text: d ? '```diff\n' + d + '\n```' : 'No uncommitted changes.' };
  }
  if (topic === 'devlog') {
    const dev = require('./devserver.cjs');
    const l = await withTimeout(dev.list(), 1500, null);
    const servers = (l && l.ok ? l.servers : []).filter(s => !pick || (s.cwd && inside(s.cwd, pick.path)));
    if (!servers.length) return { ok: true, text: 'No dev server started by Studio for that project.' };
    const parts = [];
    for (const s of servers.slice(0, 3)) {
      const st = await withTimeout(dev.status({ id: s.id }), 1500, null);
      parts.push(`## ${s.label || path.basename(s.cwd || '')} ${s.running ? `running at ${s.url}` : `stopped${s.error ? `: ${s.error}` : ''}`} (\`${s.cmd}\`)\n` + (st && Array.isArray(st.log) ? st.log.slice(-80).join('\n') : '(no log)'));
    }
    return { ok: true, text: parts.join('\n\n') };
  }
  if (topic === 'chat') {
    const chats = await recentChats(Date.now() - 14 * 86400e3, [h.chatKey, h.sessionPath].filter(Boolean));
    const c = target ? find(chats, target, x => x.title) : chats[0];
    if (!c) return { ok: true, text: `No chat from the last 14 days matches "${target}". Recent chats: ${chats.slice(0, 10).map(x => `"${x.title}"`).join(', ') || 'none'}` };
    const d = await z.loadSession(c.path, { limit: 30 });
    const msgs = d.messages.filter(m => m.role === 'user' || m.role === 'assistant').map(m => {
      const t = m.blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').replace(/<studio-context[\s\S]*?(<\/studio-context>|$)/g, '').trim();
      const tools = m.blocks.filter(b => b.type === 'tool_call').map(b => `${b.name}${b.args && b.args.path ? ` ${b.args.path}` : ''}`);
      return t || tools.length ? `### ${m.role}\n${clip(t, 1200)}${tools.length ? `\n(tools: ${tools.slice(0, 12).join(', ')})` : ''}` : '';
    }).filter(Boolean);
    return { ok: true, text: `Chat "${c.title}" in ${c.cwd} (last activity ${clock(c.updated)}):\n\n${msgs.slice(-12).join('\n\n')}` };
  }
  if (topic === 'journal') {
    const p = pick || here;
    if (!p) return { ok: false, error: 'No project.' };
    const j = await readJournal(p.path, 60);
    return { ok: true, text: j.length ? j.map(x => `- ${clock(x.t)} "${x.task}" (${x.outcome}, ${Math.round((x.ms || 0) / 1000)} s)\n  files: ${x.files.join(', ') || 'none'}\n  result: ${x.summary || '-'}`).join('\n') : `No tasks recorded for ${p.name} yet.` };
  }
  if (topic === 'view') {
    const L = viewLines(null, Date.now());
    return { ok: true, text: L.length ? L.join('\n') : 'The person has no preview, layout check or diff open in Studio right now.' };
  }
  if (topic === 'project') {
    if (!pick) return { ok: true, text: `No project named "${target}". Projects: ${all.map(p => p.name).join(', ')}` };
    const g = await gitState(pick.path);
    const rec = watchers.get(norm(pick.path));
    const ch = rec && !rec.skipped ? changesIn(rec, Date.now() - 7 * 86400e3, [h.chatKey, h.sessionPath].filter(Boolean), 40) : { total: 0, items: [] };
    const j = await readJournal(pick.path, 8);
    return { ok: true, text: [`${pick.name} (${pick.path})`, gitLine(g, Date.now()), g && !g.none && g.entries.length ? `Uncommitted: ${g.entries.slice(0, 60).map(e => `${e.status} ${e.path}`).join(', ')}` : '', ch.total ? `Changed while Studio watched: ${ch.items.map(x => `${x.rel} (${clock(x.t)}, ${x.by})`).join('; ')}` : 'No changes seen while Studio watched.', j.length ? `Recent tasks: ${j.map(x => `"${x.task}" (${x.outcome})`).join('; ')}` : ''].filter(Boolean).join('\n') };
  }
  return { ok: false, error: 'Unknown topic. Use overview, diff, devlog, chat, journal, view or project.' };
}

/* ------------------------------------------------------------------ extension files for zot (1, 5) */
// zot starts an extension from an extension.json with an absolute exec path. Studio writes one into its own data
// folder on every start (the app may have moved), pointing at a Node that runs the script from the app.
// zot cannot start a .cmd as an extension (measured), so exec must be a real program: Node from PATH when the
// computer has it, otherwise Studio's own executable in Node mode (ELECTRON_RUN_AS_NODE, see needsNodeMode).
let nodeCache;
function nodeExe() {
  if (nodeCache !== undefined) return nodeCache;
  nodeCache = '';
  if (!process.versions.electron) { nodeCache = process.execPath; return nodeCache; }
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    const f = path.join(d.trim().replace(/^"|"$/g, ''), IS_WIN ? 'node.exe' : 'node');
    try { if (d && fs.statSync(f).isFile()) { nodeCache = f; break; } } catch { /* next */ }
  }
  return nodeCache;
}
const needsNodeMode = () => !nodeExe();
function extensionDir(force) {
  if (!ctx || (!force && setting('context.awareness', true) === false)) return '';
  try {
    const dir = path.join(ctx.paths.userData, 'zot-ext', 'zot-studio');
    let script = path.join(__dirname, '..', 'zot-ext', 'studio-ext.cjs');
    script = script.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    if (!fs.existsSync(script)) return '';
    fs.mkdirSync(dir, { recursive: true });
    const manifest = { name: 'zot-studio', version: '1.0.0', exec: nodeExe() || process.execPath, args: [script], language: 'javascript', description: 'Zot Studio: protects files other chats changed, and the studio tool', enabled: true };
    const want = JSON.stringify(manifest, null, 1);
    const f = path.join(dir, 'extension.json');
    let cur = ''; try { cur = fs.readFileSync(f, 'utf8'); } catch { /* new */ }
    if (cur !== want) { fs.writeFileSync(f + '.tmp', want); fs.renameSync(f + '.tmp', f); }
    return dir;
  } catch (e) { try { ctx.log('extension not prepared', e); } catch { /* no log */ } return ''; }
}

/* ------------------------------------------------------------------ register */
function register(handle, c) {
  ctx = c;
  cpuSample();
  const t1 = setInterval(cpuSample, 5000); if (t1.unref) t1.unref();
  const t2 = setInterval(() => { try { syncWatchers(); } catch { /* next time */ } }, 10000); if (t2.unref) t2.unref();
  const t3 = setInterval(() => { sweep().catch(() => {}); }, 15000); if (t3.unref) t3.unref();
  timers = [t1, t2, t3];
  handle('awareness:view', (p) => setView(p && typeof p === 'object' ? p : {}));
  handle('awareness:journal', async (p) => {
    const pr = projects().find(x => x.id === (p && p.projectId));
    return pr ? { ok: true, entries: await readJournal(pr.path, 100) } : { ok: false, error: 'No such project.' };
  });
  // In automated tests nothing is watched until a test asks for a block.
  if (!ctx.testing) setTimeout(() => { try { syncWatchers(); procs().catch(() => {}); } catch { /* next tick */ } }, 3000).unref?.();
  handle('awareness:preview', async (p) => {
    const store = require('./store.cjs');
    const text = await build({ cwd: p && typeof p.cwd === 'string' ? p.cwd : '', chatKey: p && p.chatKey, sessionPath: p && typeof p.sessionPath === 'string' && p.sessionPath.endsWith('.jsonl') ? p.sessionPath : null, runs: store.listRuns(), peek: true });
    return { ok: true, text };
  });
}
function dispose() {
  for (const t of timers) clearInterval(t);
  for (const rec of watchers.values()) { try { if (rec.w) rec.w.close(); } catch { /* gone */ } }
  watchers.clear();
  try { if (server) server.close(); } catch { /* closing */ }
  server = null;
}

module.exports = {
  register, dispose, build, runStarted, runEnded, rekey, syncWatchers, runEnv, extensionDir, needsNodeMode, setView,
  _setCtx: (c) => { ctx = c; }, _viewLines: viewLines, _watchers: watchers, unsafeToWatch, record, diffLines, readJournal, toolAnswer, sweep, _runHist: runHist,
};
