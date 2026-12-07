// Backend helpers: zot home discovery, session indexing/parsing, swarm agents, OS processes.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const readline = require('readline');
const { execFile } = require('child_process');

const IS_WIN = process.platform === 'win32';

function zotHome() {
  if (process.env.ZOT_HOME) return process.env.ZOT_HOME;
  if (IS_WIN) return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'zot');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'zot');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'zot');
}

function execText(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 20000, ...opts },
      (err, stdout, stderr) => resolve({ err, stdout: stdout || '', stderr: stderr || '' }));
  });
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return fallback; }
}

// ---------- byte-range helpers ----------
async function readRange(file, start, length) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, start);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally { await fh.close(); }
}

function tryParse(line) { try { return JSON.parse(line); } catch { return null; } }

function firstTextFromPartial(line) {
  const m = /"text":"((?:[^"\\]|\\.){0,600})/.exec(line);
  if (!m) return '';
  // The cut can land in the middle of an escape (\n, \u00e9, half an emoji): drop the broken tail and try again.
  let s = m[1];
  for (let i = 0; i < 14 && s; i++) {
    try { return JSON.parse('"' + s + '"'); } catch { s = s.slice(0, -1); }
  }
  return '';
}

function textOf(content) {
  if (!Array.isArray(content)) return '';
  return content.filter(b => b && typeof b.text === 'string').map(b => b.text).join('\n');
}

// ---------- session index ----------
const indexCache = new Map(); // path -> { key, entry }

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

async function indexSession(file) {
  let st;
  try { st = await fsp.stat(file); } catch { return null; }
  const key = `${st.size}:${st.mtimeMs}`;
  const cached = indexCache.get(file);
  if (cached && cached.key === key) return cached.entry;

  const HEAD = 96 * 1024, TAIL = 96 * 1024;
  const head = await readRange(file, 0, Math.min(HEAD, st.size));
  const tail = st.size > HEAD ? await readRange(file, Math.max(0, st.size - TAIL), Math.min(TAIL, st.size)) : head;

  let meta = null, firstPrompt = '', userTurns = 0, title = '';
  const headLines = head.split('\n');
  for (let i = 0; i < headLines.length; i++) {
    const line = headLines[i];
    if (!line.trim()) continue;
    const o = tryParse(line);
    if (!o) {
      if (!firstPrompt && line.includes('"role":"user"')) firstPrompt = firstTextFromPartial(line);
      continue;
    }
    if (o.type === 'meta' && o.meta) {
      if (!meta) meta = { ...o.meta };
      if (o.meta.title) title = o.meta.title;
    } else if (o.type === 'message' && o.message?.role === 'user') {
      userTurns++;
      if (!firstPrompt) firstPrompt = textOf(o.message.content);
    }
  }
  let lastMeta = null, cost = 0, tokens = null, updated = null, compactions = 0;
  const tailLines = tail.split('\n');
  for (const line of tailLines) {
    if (!line.startsWith('{')) continue;
    const o = tryParse(line);
    if (!o) continue;
    if (o.type === 'meta') { lastMeta = o.meta; if (o.meta?.title) title = o.meta.title; }
    else if (o.type === 'usage' && o.cumulative) {
      cost = o.cumulative.cost_usd || 0;
      tokens = o.cumulative;
    } else if (o.type === 'message' && o.message?.time && Number.isFinite(Date.parse(o.message.time))) updated = o.message.time;
    else if (o.type === 'compaction') compactions++;
  }
  if (!meta) return null;
  // A session written by another tool or damaged by a crash can hold anything: never let one odd field hide the chat.
  for (const k of ['cwd', 'alias', 'provider', 'model', 'version']) if (meta[k] != null && typeof meta[k] !== 'string') meta[k] = '';
  if (lastMeta && typeof lastMeta === 'object') { for (const k of ['provider', 'model']) if (lastMeta[k] != null && typeof lastMeta[k] !== 'string') lastMeta[k] = ''; } else lastMeta = null;
  if (typeof title !== 'string') title = '';
  if (typeof firstPrompt !== 'string') firstPrompt = '';
  if (typeof meta.started !== 'string' || !Number.isFinite(Date.parse(meta.started))) meta.started = '';
  const base = path.basename(file, '.jsonl');
  const alias = meta.alias || (base.startsWith('named-') ? base.slice(6) : '');
  const entry = {
    id: meta.id,
    path: file,
    alias,
    title,
    cwd: meta.cwd || '',
    project: meta.cwd ? path.basename(meta.cwd) : '',
    provider: (lastMeta || meta).provider || '',
    model: (lastMeta || meta).model || '',
    started: meta.started || st.birthtime.toISOString(),
    updated: updated ? new Date(updated).toISOString() : st.mtime.toISOString(),
    mtime: st.mtime.toISOString(),
    size: st.size,
    firstPrompt: (firstPrompt || '').slice(0, 400),
    cost,
    tokens: tokens ? { input: tokens.input_tokens || 0, output: tokens.output_tokens || 0, cacheRead: tokens.cache_read_tokens || 0, cacheWrite: tokens.cache_write_tokens || 0 } : null,
    version: meta.version || '',
    empty: userTurns === 0 && !firstPrompt,
  };
  indexCache.set(file, { key, entry });
  return entry;
}

async function listSessions(home) {
  const files = await listSessionFiles(home);
  const entries = [];
  const BATCH = 16;
  for (let i = 0; i < files.length; i += BATCH) {
    const part = await Promise.all(files.slice(i, i + BATCH).map(f => indexSession(f).catch(() => null)));
    for (const e of part) if (e) entries.push(e);
  }
  entries.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  return entries;
}

// ---------- normalisation (shared by session files and --json events) ----------
const MAX_TEXT = 60 * 1024;
const MAX_ARG = 24 * 1024;
const MAX_IMG = 3 * 1024 * 1024;

function clip(s, n = MAX_TEXT) {
  if (typeof s !== 'string') return s;
  return s.length > n ? s.slice(0, n) + `\n… [${(s.length - n).toLocaleString()} more characters]` : s;
}

function clipArgs(v, depth = 0) {
  if (typeof v === 'string') return clip(v, MAX_ARG);
  if (depth > 6 || v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.slice(0, 200).map(x => clipArgs(x, depth + 1));
  const o = {};
  for (const k of Object.keys(v)) o[k] = clipArgs(v[k], depth + 1);
  return o;
}

function normImage(b) {
  const data = typeof b.data === 'string' ? b.data : '';
  return { type: 'image', mime: b.mime_type || 'image/png', src: data && data.length < MAX_IMG ? `data:${b.mime_type || 'image/png'};base64,${data}` : null, bytes: b.bytes || Math.round(data.length * 0.75) };
}

// The person's own message can be up to 200 000 characters (the composer's limit): it is shown in full, never cut.
const MAX_USER_TEXT = 256 * 1024;
function normBlocks(content, role) {
  const max = role === 'user' ? MAX_USER_TEXT : MAX_TEXT;
  const out = [];
  if (!Array.isArray(content)) return out;
  for (const b of content) {
    if (!b || typeof b !== 'object') continue;
    const t = b.type;
    if (t === 'tool_call' || (!t && b.name && (b.arguments !== undefined || b.args !== undefined) && b.id)) {
      out.push({ type: 'tool_call', id: b.id, name: b.name, args: clipArgs(b.args ?? b.arguments ?? {}) });
    } else if (t === 'tool_result' || (!t && b.call_id)) {
      const nested = Array.isArray(b.content) ? b.content : [];
      out.push({
        type: 'tool_result',
        callId: b.call_id || b.id,
        isError: !!b.is_error,
        text: clip(nested.filter(x => x && typeof x.text === 'string').map(x => x.text).join('\n')),
        images: nested.filter(x => x && (x.mime_type || x.type === 'image')).map(normImage),
      });
    } else if (t === 'image' || (!t && b.mime_type)) {
      out.push(normImage(b));
    } else if (t === 'reasoning' || t === 'thinking' || typeof b.thinking === 'string' || (typeof b.reasoning === 'string')) {
      const text = b.text || b.thinking || b.reasoning || '';
      if (text) out.push({ type: 'reasoning', text: clip(text) });
    } else if (typeof b.text === 'string') {
      out.push({ type: 'text', text: clip(b.text, max) });
    }
    // encrypted reasoning / signatures are intentionally dropped
  }
  return out;
}

function normMessage(m) {
  if (!m || typeof m !== 'object' || typeof m.role !== 'string') return null;
  const blocks = normBlocks(m.content, m.role);
  const rr = m.meta && m.meta.readable_reasoning;
  if (rr) blocks.unshift({ type: 'reasoning', text: clip(rr) });
  return { role: m.role, time: m.time || null, blocks };
}

async function loadSession(file, opts = {}) {
  const limit = opts.limit || 400;
  const messages = [];
  const metas = [];
  let usage = null;
  let lastUsage = null;
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const o = tryParse(line);
    if (!o) continue;
    if (typeof o !== 'object') continue;
    if (o.type === 'message') {
      let nm = null;
      try { nm = normMessage(o.message); } catch { /* one damaged message never hides the rest */ }
      if (nm) messages.push(nm);
    } else if (o.type === 'meta') {
      if (o.meta && typeof o.meta === 'object') metas.push(o.meta);
    } else if (o.type === 'usage') {
      usage = o.cumulative || usage;
      lastUsage = o.usage || lastUsage;
    } else if (o.type === 'compaction') {
      const summary = textOf(o.messages?.[0]?.content || []);
      messages.push({ role: 'compaction', time: null, blocks: [{ type: 'text', text: clip(summary) }] });
    }
  }
  const total = messages.length;
  // Never split a tool round: start the window on a user message when possible.
  let start = Math.max(0, total - limit);
  while (start > 0 && start < total && messages[start].role !== 'user' && messages[start].role !== 'compaction') start--;
  return {
    meta: metas[0] || null,
    lastMeta: metas[metas.length - 1] || null,
    messages: messages.slice(start),
    hiddenBefore: start,
    total,
    usage: usage ? {
      input: usage.input_tokens || 0, output: usage.output_tokens || 0, reasoning: usage.reasoning_tokens || 0,
      cacheRead: usage.cache_read_tokens || 0, cacheWrite: usage.cache_write_tokens || 0, cost: usage.cost_usd || 0,
    } : null,
    lastUsage: lastUsage ? { input: lastUsage.input_tokens || 0, output: lastUsage.output_tokens || 0, cacheRead: lastUsage.cache_read_tokens || 0, cacheWrite: lastUsage.cache_write_tokens || 0 } : null,
  };
}

async function findNamedSession(home, alias) {
  const files = await listSessionFiles(home);
  const want = `named-${alias.toLowerCase()}.jsonl`;
  return files.find(f => path.basename(f).toLowerCase() === want) || null;
}

// ---------- swarm agents ----------
async function listAgents(home, procs) {
  const root = path.join(home, 'swarm', 'agents');
  let dirs = [];
  try { dirs = await fsp.readdir(root, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const dir = path.join(root, d.name);
    const meta = await readJson(path.join(dir, 'meta.json'), null);
    if (!meta) continue;
    const evPath = meta.event_log_path || path.join(dir, 'events.jsonl');
    let lastEvent = null, lastText = '', updated = meta.started, cost = 0, evSize = 0;
    try {
      const st = await fsp.stat(evPath);
      evSize = st.size;
      updated = st.mtime.toISOString();
      const tail = await readRange(evPath, Math.max(0, st.size - 48 * 1024), Math.min(st.size, 48 * 1024));
      for (const line of tail.split('\n')) {
        if (!line.startsWith('{')) continue;
        const o = tryParse(line);
        if (!o) continue;
        if (o.type !== 'stderr' && o.type !== 'tool_progress' && o.type !== 'text_delta' && o.type !== 'tool_use_args') lastEvent = o.type;
        if (o.type === 'text' && o.text) lastText = o.text;
        if (o.type === 'usage' && o.cumulative) cost = o.cumulative.cost_usd || cost;
      }
    } catch { /* no events */ }
    const proc = (procs || []).find(p => p.cmd && (p.cmd.includes(d.name) || (meta.session_path && p.cmd.includes(meta.session_path))));
    let status = 'stopped';
    if (proc) status = (lastEvent === 'done' || lastEvent === 'turn_end' && false) ? 'idle' : 'running';
    if (!proc && lastEvent === 'done') status = 'finished';
    out.push({
      id: meta.id || d.name,
      dir,
      task: meta.task || '',
      cwd: meta.dir || '',
      model: meta.model || '',
      provider: meta.provider || '',
      started: meta.started || null,
      updated,
      sessionPath: meta.session_path || path.join(dir, 'session.json'),
      eventLog: evPath,
      eventBytes: evSize,
      lastEvent,
      lastText: clip(lastText, 600),
      cost,
      pid: proc ? proc.pid : null,
      status,
    });
  }
  out.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  return out;
}

// ---------- OS processes ----------
async function listZotProcesses() {
  if (IS_WIN) {
    const script = "Get-CimInstance Win32_Process -Filter \"Name='zot.exe'\" | ForEach-Object { [pscustomobject]@{ pid=$_.ProcessId; ppid=$_.ParentProcessId; cmd=$_.CommandLine; started=if($_.CreationDate){$_.CreationDate.ToString('o')}else{$null}; mem=$_.WorkingSetSize } } | ConvertTo-Json -Compress";
    const r = await execText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
    const txt = r.stdout.trim();
    if (!txt) return [];
    const j = tryParse(txt);
    if (!j) return [];
    return (Array.isArray(j) ? j : [j]).map(p => ({ ...p, kind: classify(p.cmd || '') }));
  }
  const r = await execText('ps', ['-eo', 'pid=,ppid=,rss=,lstart=,args=']);
  return r.stdout.split('\n').map(l => l.trim()).filter(l => /(^|\/)zot(\s|$)/.test(l.split(/\s+/).slice(8).join(' ')))
    .map(l => {
      const parts = l.split(/\s+/);
      const cmd = parts.slice(8).join(' ');
      return { pid: +parts[0], ppid: +parts[1], mem: +parts[2] * 1024, started: new Date(parts.slice(3, 8).join(' ')).toISOString(), cmd, kind: classify(cmd) };
    });
}

function classify(cmd) {
  const c = cmd.toLowerCase();
  if (/\bswarm\b|swarm[\\/]agents/.test(c)) return 'swarm';
  if (/\brpc\b/.test(c)) return 'rpc';
  if (/telegram|\btg\b/.test(c)) return 'telegram';
  if (/continuous/.test(c)) return 'continuous';
  if (/--json|\s-p\s|--print|--stream/.test(c)) return 'headless';
  return 'tui';
}

async function zotConfig(home) {
  return readJson(path.join(home, 'config.json'), {});
}

module.exports = {
  IS_WIN, zotHome, execText, readJson, listSessions, loadSession, normBlocks, normMessage,
  findNamedSession, listAgents, listZotProcesses, zotConfig, indexSession, clip,
};
