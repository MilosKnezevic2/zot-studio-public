'use strict';
// AI cost report per project and per month, computed from zot session files. Because it reads the session files
// themselves, it also covers chats started in the terminal and the whole history, not only runs made in Studio.
//
// Each usage line carries `cumulative`, the running total of its session. The cost of one turn is the growth of that
// total since the previous usage line; it is booked to the month of the latest message seen before it. A total that
// goes down means the session started counting again (a resume), so the new total is taken as it is.
// Results are cached per file (path + size + mtime): a second report only re-reads files that changed.

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const readline = require('node:readline');
const z = require('../zot.cjs');

let ctx = null;
const cache = new Map();   // file -> { key, entry }
const pending = new Map(); // file -> Promise<entry> while it is being read
let reads = 0;             // files actually read (tests check that the cache works)

const LONG_LINE = 64 * 1024;
const TAIL = 300;
const BATCH = 8;
const MAX_MONTHS = 120;

const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const tryParse = (line) => { try { return JSON.parse(line); } catch { return null; } };

// Same rule as store.cjs inside(): resolved, case-insensitive on Windows, and only whole folder names match.
const norm = (p) => String(p || '').replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
const normAny = (p) => (z.IS_WIN ? norm(p) : String(p || '').replace(/\/+$/, ''));
const inside = (child, parent) => {
  if (typeof child !== 'string' || !child || typeof parent !== 'string' || !parent) return false;
  const c = normAny(path.resolve(child)), p = normAny(path.resolve(parent));
  return !!p && (c === p || c.startsWith(p + (z.IS_WIN ? '\\' : '/')));
};

// 'YYYY-MM' in local time, or '' when the value is not a date.
function monthOf(t) {
  if (t == null || t === '') return '';
  const d = new Date(t);
  if (!Number.isFinite(d.getTime())) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
const validMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
function addMonths(m, n) {
  const y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n;
  const d = new Date(y, mo, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function monthRange(from, to) {
  const now = monthOf(Date.now());
  let t = validMonth(to) ? to : now;
  let f = validMonth(from) ? from : addMonths(t, -11);
  if (f > t) [f, t] = [t, f];
  // At most MAX_MONTHS, and always the most recent ones.
  const floor = addMonths(t, -(MAX_MONTHS - 1));
  if (f < floor) f = floor;
  const out = [];
  for (let m = f; m <= t && out.length < MAX_MONTHS; m = addMonths(m, 1)) out.push(m);
  return out;
}

function homeDir() {
  try { if (ctx && ctx.paths && ctx.paths.zotHome) return ctx.paths.zotHome; } catch { /* fall back */ }
  return z.zotHome();
}

async function listSessionFiles(home) {
  const root = path.join(home, 'sessions');
  const out = [];
  let dirs = [];
  try { dirs = await fsp.readdir(root, { withFileTypes: true }); } catch { return out; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const dir = path.join(root, d.name);
    let files = [];
    try { files = await fsp.readdir(dir); } catch { continue; }
    for (const f of files) if (f.endsWith('.jsonl')) out.push(path.join(dir, f));
  }
  return out;
}

// The "time" of a message line, from its last characters only: used for lines that hold large images.
function timeFromTail(line) {
  const tail = line.slice(-TAIL);
  const re = /"time"\s*:\s*"([^"]{8,40})"/g;
  let m, last = '';
  while ((m = re.exec(tail))) last = m[1];
  return last;
}

// Reads one session file: { cwd, started, months: { 'YYYY-MM': { cost, tokensIn, tokensOut } } }.
function scanFile(file, st) {
  reads++;
  return new Promise((resolve, reject) => {
    const entry = { cwd: '', started: '', id: '', months: {} };
    let haveMeta = false, month = '', prev = null;
    const book = (cost, tin, tout) => {
      if (!cost && !tin && !tout) return;
      const m = month || monthOf(entry.started) || monthOf(st.mtimeMs);
      const b = entry.months[m] || (entry.months[m] = { cost: 0, tokensIn: 0, tokensOut: 0 });
      b.cost += cost; b.tokensIn += tin; b.tokensOut += tout;
    };
    const onUsage = (o) => {
      const u = o.usage && typeof o.usage === 'object' ? o.usage : {};
      const c = o.cumulative && typeof o.cumulative === 'object' ? o.cumulative : null;
      const inOf = (x) => num(x.input_tokens) + num(x.cache_read_tokens) + num(x.cache_write_tokens);
      if (!c) { book(Math.max(0, num(u.cost_usd)), Math.max(0, inOf(u)), Math.max(0, num(u.output_tokens))); return; }
      const cur = { cost: num(c.cost_usd), tin: inOf(c), tout: num(c.output_tokens) };
      // Each running total on its own: a total below the previous one starts counting again from zero.
      const step = (k) => Math.max(0, !prev || cur[k] < prev[k] ? cur[k] : cur[k] - prev[k]);
      book(step('cost'), step('tin'), step('tout'));
      prev = cur;
    };
    const onObject = (o) => {
      if (!o || typeof o !== 'object') return;
      if (o.type === 'usage') onUsage(o);
      else if (o.type === 'message') { const m = monthOf(o.message && o.message.time); if (m) month = m; }
      else if (o.type === 'meta' && !haveMeta && o.meta && typeof o.meta === 'object') {
        haveMeta = true;
        entry.cwd = typeof o.meta.cwd === 'string' ? o.meta.cwd : '';
        entry.started = typeof o.meta.started === 'string' ? o.meta.started : '';
        entry.id = typeof o.meta.id === 'string' ? o.meta.id : '';
      }
    };
    const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 256 * 1024 });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (!line) return;
      if (line.startsWith('{"type":"usage"')) { onObject(tryParse(line)); return; }
      if (line.length > LONG_LINE) {
        // Large lines are messages with images (or big tool output): only their time matters.
        if (line.startsWith('{"type":"message"')) { const m = monthOf(timeFromTail(line)); if (m) month = m; }
        return;
      }
      onObject(tryParse(line));
    });
    let error = null;
    // readline passes stream errors on to the interface: both need a listener or the main process crashes.
    const onError = (e) => { if (!error) error = e; rl.close(); stream.destroy(); };
    stream.on('error', onError);
    rl.on('error', onError);
    rl.on('close', () => (error ? reject(error) : resolve(entry)));
  });
}

async function fileEntry(file) {
  let st;
  try { st = await fsp.stat(file); } catch { return { gone: true }; }
  const key = st.size + ':' + st.mtimeMs;
  const c = cache.get(file);
  if (c && c.key === key) return c.entry;
  const p = pending.get(file);
  if (p && p.key === key) return p.promise;
  const promise = scanFile(file, st).then((entry) => { cache.set(file, { key, entry }); return entry; })
    .finally(() => { if (pending.get(file)?.promise === promise) pending.delete(file); });
  pending.set(file, { key, promise });
  return promise;
}

// All session files with their per-month numbers. Files that could not be read are counted, not fatal.
async function collect() {
  const files = await listSessionFiles(homeDir());
  const seen = new Set(files);
  for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k);
  const out = [];
  let failed = 0;
  for (let i = 0; i < files.length; i += BATCH) {
    const part = await Promise.all(files.slice(i, i + BATCH).map(f => fileEntry(f).catch(() => ({ failed: true }))));
    for (const e of part) {
      if (e.failed) failed++;
      else if (!e.gone) out.push(e);
    }
  }
  return { entries: out, failed };
}

function projectList() {
  let list = [];
  try { const s = ctx && typeof ctx.state === 'function' ? ctx.state() : null; list = (s && Array.isArray(s.projects)) ? s.projects : []; } catch { list = []; }
  return list.filter(p => p && typeof p.path === 'string' && p.path)
    .map(p => ({ id: p.id, name: typeof p.name === 'string' && p.name ? p.name : path.basename(p.path), path: p.path, len: normAny(path.resolve(p.path)).length }));
}
function projectFor(cwd, projects) {
  let best = null;
  if (!cwd) return null;
  for (const p of projects) if (inside(cwd, p.path) && (!best || p.len > best.len)) best = p;
  return best;
}

async function report(p) {
  const opts = p && typeof p === 'object' ? p : {};
  const months = monthRange(opts.from, opts.to);
  const inRange = new Set(months);
  const { entries, failed } = await collect();
  const projects = projectList();
  const byId = new Map();
  const mapCache = new Map();
  let total = 0;
  for (const e of entries) {
    let pr = mapCache.get(e.cwd);
    if (pr === undefined) { pr = projectFor(e.cwd, projects); mapCache.set(e.cwd, pr); }
    const id = pr ? pr.id : null;
    let row = byId.get(id);
    let used = false;
    for (const [m, b] of Object.entries(e.months)) {
      if (!inRange.has(m)) continue;
      if (!row) {
        row = { projectId: id, name: pr ? pr.name : 'No project', total: 0, months: {}, chats: 0, tokensIn: 0, tokensOut: 0, detail: {} };
        byId.set(id, row);
      }
      used = true;
      row.total += b.cost; total += b.cost;
      row.months[m] = (row.months[m] || 0) + b.cost;
      row.tokensIn += b.tokensIn; row.tokensOut += b.tokensOut;
      const d = row.detail[m] || (row.detail[m] = { chats: 0, tokensIn: 0, tokensOut: 0 });
      d.chats++; d.tokensIn += b.tokensIn; d.tokensOut += b.tokensOut;
    }
    if (used) row.chats++;
  }
  const rows = [...byId.values()].map(r => {
    const m = {};
    for (const k of Object.keys(r.months).sort()) m[k] = round4(r.months[k]);
    return { ...r, total: round4(r.total), months: m };
  });
  rows.sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name)));
  const out = { ok: true, from: months[0], to: months[months.length - 1], months, projects: rows, total: round4(total) };
  if (failed) { out.partial = true; out.unreadable = failed; }
  return out;
}

// Cost of one project (null = chats outside every project) in one month. Cheap after the first report.
async function monthCost(projectId, month) {
  const m = validMonth(month) ? month : monthOf(Date.now());
  const r = await report({ from: m, to: m });
  const row = r.projects.find(x => x.projectId === (projectId == null ? null : projectId));
  return row ? row.total : 0;
}

function csvField(v) {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csv(rep) {
  const r = rep && typeof rep === 'object' ? rep : {};
  const lines = [['Project', 'Month', 'Cost USD', 'Chats', 'Input tokens', 'Output tokens']];
  let chats = 0, tin = 0, tout = 0;
  for (const p of Array.isArray(r.projects) ? r.projects : []) {
    chats += num(p.chats); tin += num(p.tokensIn); tout += num(p.tokensOut);
    for (const m of Object.keys(p.months || {}).sort()) {
      const cost = num(p.months[m]);
      if (!cost) continue;
      const d = (p.detail && p.detail[m]) || {};
      lines.push([p.name, m, cost.toFixed(4), num(d.chats), num(d.tokensIn), num(d.tokensOut)]);
    }
  }
  const span = r.from && r.to ? (r.from === r.to ? r.from : r.from + ' to ' + r.to) : '';
  lines.push(['Total', span, num(r.total).toFixed(4), chats, tin, tout]);
  return lines.map(l => l.map(csvField).join(',')).join('\r\n') + '\r\n';
}

function register(handle, c) {
  ctx = c;
  handle('costs:report', async (p) => { try { return await report(p); } catch (e) { return fail('The cost report could not be made: ' + errText(e)); } });
  handle('costs:csv', async (p) => {
    try {
      const r = await report(p);
      if (!r.ok) return r;
      return { ok: true, text: csv(r) };
    } catch (e) { return fail('The cost report could not be exported: ' + errText(e)); }
  });
}
function dispose() { cache.clear(); pending.clear(); }

module.exports = {
  register, dispose, report, monthCost, csv, monthRange, monthOf, fileEntry,
  _setCtx: (c) => { ctx = c; },
  _clearCache: () => { cache.clear(); pending.clear(); },
};
Object.defineProperty(module.exports, '_reads', { get: () => reads, set: (v) => { reads = num(v); }, enumerable: false });
