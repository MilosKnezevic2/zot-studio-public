'use strict';
// Zot Studio's extension for zot, loaded with --ext for every run Studio starts (never installed, so zot in the
// terminal is not affected). Two jobs:
//  1. Guard: before zot edits or overwrites a file, check that nobody else changed it since zot last read it in this
//     run (another chat, the person in an editor, a formatter). If someone did, the edit is refused with a reason, so
//     zot reads the file again instead of overwriting their work.
//  2. The `studio` tool: zot asks Studio for details on demand (diffs, dev server logs, other chats, the project
//     journal, what the person sees in the preview) instead of every message carrying all of it.
// Talks to Studio over a local HTTP endpoint (127.0.0.1, random port, random token, both in the environment).
// Any failure here must never stop zot: when Studio cannot be reached, everything is allowed and the tool says so.

const fs = require('fs');
const path = require('path');
const http = require('http');
const readline = require('readline');

const URL_ = process.env.ZOT_STUDIO_URL || '';
const TOKEN = process.env.ZOT_STUDIO_TOKEN || '';
const RUN = process.env.ZOT_STUDIO_RUN || '';
const PLAN = process.env.ZOT_STUDIO_PLAN === '1'; // the read-only plan run of a task list
const STARTED = Date.now();
const SLACK = 1500; // file systems round times; a change within this of zot's own view is zot's own

let cwd = process.cwd();
const seen = new Map(); // abs path (lower case on Windows) -> mtimeMs when zot last read or wrote it
const shells = []; // { id, start, end } zot's own shell commands (they may change files too)
const pending = new Map(); // tool id -> { name, path }
const refused = new Map(); // abs + mtime -> count

const key = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const abs = (p) => path.resolve(cwd, String(p || ''));
const mtime = (p) => { try { const s = fs.statSync(p); return s.isFile() ? s.mtimeMs : null; } catch { return null; } };
const out = (o) => { try { process.stdout.write(JSON.stringify(o) + '\n'); } catch { /* zot is gone */ } };
const log = (s) => { if (process.env.ZOT_STUDIO_EXT_DEBUG) try { process.stderr.write(`[${new Date().toISOString()}] ${s}\n`); } catch { /* none */ } };
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`; };

function ask(op, body, timeout) {
  return new Promise((resolve) => {
    if (!URL_ || !TOKEN) return resolve(null);
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const data = JSON.stringify({ token: TOKEN, run: RUN, op, ...body });
      const req = http.request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }, timeout: timeout || 3000 }, (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (d) => { buf += d; if (buf.length > 2e6) req.destroy(); });
        res.on('end', () => { try { finish(JSON.parse(buf)); } catch { finish(null); } });
      });
      req.on('timeout', () => { req.destroy(); finish(null); });
      req.on('error', () => finish(null));
      req.end(data);
    } catch { finish(null); }
    setTimeout(() => finish(null), (timeout || 3000) + 500);
  });
}

// Was a change at time t made by one of zot's own shell commands in this run?
// A command needs a moment to start before it can write: a change in its very first 250 ms is not its own.
const ownShell = (t) => shells.some(s => t >= s.start + 250 && t <= (s.end == null ? Date.now() : s.end) + SLACK);

async function guard(ev) {
  const name = ev.tool_name;
  const args = ev.tool_args || {};
  if (name !== 'edit' && name !== 'write') return {};
  if (typeof args.path !== 'string' || !args.path) return {};
  const file = abs(args.path);
  const now = mtime(file);
  if (now == null) return {}; // a new file: nothing to overwrite
  const last = seen.get(key(file));
  const base = last != null ? last : STARTED;
  log(`guard ${name} ${file} now=${now} base=${base} last=${last}`);
  if (now <= base + SLACK) return {};
  if (ownShell(now)) {
    // Probably zot's own command (a formatter, a generator). Only another Studio chat that reported this file says no.
    const who = await ask('who', { file, since: base, mtime: now }, 2000);
    if (!(who && who.ok && /^another Studio chat/.test(who.by || ''))) { seen.set(key(file), now); return {}; }
  }
  // Refused twice for the same change: zot has seen the warning; do not trap it in a loop.
  const rk = key(file) + '|' + now;
  const n = (refused.get(rk) || 0) + 1;
  refused.set(rk, n);
  if (n > 2) return {};
  const who = await ask('who', { file, since: base, mtime: now }, 2500);
  const by = who && who.ok && who.by ? who.by : 'someone else (another chat, the person, or another program)';
  const when = last != null ? `after you last read it (${hhmm(last)})` : `after this task started (${hhmm(STARTED)}) and you have not read it in this task`;
  const reason = `Not applied: ${args.path} was changed at ${hhmm(now)} by ${by}, ${when}. Read the file again and redo your change on top of the current content, so their work is not lost.${who && who.ok && who.diff ? `\nTheir change:\n${who.diff}` : ''}`;
  return { block: true, reason };
}

async function studioTool(args) {
  const r = await ask('tool', { topic: args.topic, target: args.target || '' }, 20000);
  if (!r) return { text: 'Zot Studio could not be reached (it may be closed). Work without this information.', error: true };
  return { text: String(r.text || r.error || 'Nothing found.'), error: !r.ok };
}

// The plan run hands its task list to Studio; the person reviews it there before anything runs.
async function proposeTasks(args) {
  const tasks = Array.isArray(args.tasks) ? args.tasks.slice(0, 60).map(t => ({ title: String((t && t.title) || '').slice(0, 400), prompt: String((t && t.prompt) || '').slice(0, 20000) })) : [];
  const r = await ask('plan', { summary: String(args.summary || '').slice(0, 2000), tasks }, 10000);
  if (!r) return { text: 'Zot Studio could not be reached, so the list was not delivered. Write the list as your answer instead.', error: true };
  return { text: String(r.text || r.error || (r.ok ? 'Received.' : 'Not accepted.')), error: !r.ok };
}

function onEvent(ev) {
  if (ev.cwd) cwd = ev.cwd;
  if (ev.event === 'tool_call') {
    const a = ev.tool_args || {};
    if (ev.tool_name === 'bash' || ev.tool_name === 'powershell') shells.push({ id: ev.tool_id, start: Date.now(), end: null });
    if (shells.length > 500) shells.shift();
    if (typeof a.path === 'string') {
      const p = abs(a.path);
      // The version zot is about to read is the one on disk now. Taken before the read, so a change made while the
      // result travels back still counts as someone else's (at worst zot is asked once to read again).
      pending.set(ev.tool_id, { name: ev.tool_name, path: p, before: ev.tool_name === 'read' ? mtime(p) : null });
    }
  } else if (ev.event === 'tool_result') {
    const s = shells.find(x => x.id === ev.tool_id);
    if (s) s.end = Date.now();
    const p = pending.get(ev.tool_id) || (ev.tool_args && typeof ev.tool_args.path === 'string' ? { name: ev.tool_name, path: abs(ev.tool_args.path) } : null);
    pending.delete(ev.tool_id);
    if (!p || ev.status !== 'completed') return;
    if (p.name === 'read' || p.name === 'edit' || p.name === 'write') {
      const m = p.name === 'read' ? p.before : mtime(p.path);
      if (m != null) { const k = key(p.path); seen.set(k, Math.max(seen.get(k) || 0, m)); }
      log(`${p.name} ${p.path} seen=${m}`);
      if (p.name !== 'read') ask('wrote', { file: p.path }, 2000);
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
out({ type: 'hello', name: 'zot-studio', version: '1.0.0', capabilities: ['tools'] });
rl.on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  try {
    if (m.type === 'hello_ack') {
      if (m.cwd) cwd = m.cwd;
      out({
        type: 'register_tool', name: 'studio',
        description: 'Ask Zot Studio (the app this task runs in) about everything around this task. topic: overview (fresh full situation: all projects, other chats, running servers, computer), diff (target: a file path or empty for the whole project: uncommitted changes), devlog (target: optional project name: recent dev server output and errors), chat (target: words from another chat\'s title: what that chat asked and answered), journal (what earlier chats did in this project), view (what the person currently sees in the Studio preview: page, width, layout problems, browser console errors), project (target: project name: its Git state and recent changes).',
        schema: { type: 'object', properties: { topic: { type: 'string', enum: ['overview', 'diff', 'devlog', 'chat', 'journal', 'view', 'project'] }, target: { type: 'string' } }, required: ['topic'] },
      });
      if (PLAN) {
        out({
          type: 'register_tool', name: 'propose_tasks',
          description: 'Submit the finished task list to Zot Studio. Call it exactly once, when your research is done. The person reviews and edits the list before anything runs. Each task: a short title and a prompt that a coding agent can act on alone (what to change, where, how to tell it is done).',
          schema: { type: 'object', properties: { summary: { type: 'string', description: 'One or two sentences: the goal of the whole list.' }, tasks: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'object', properties: { title: { type: 'string' }, prompt: { type: 'string' } }, required: ['title', 'prompt'] } } }, required: ['summary', 'tasks'] },
        });
      }
      out({ type: 'subscribe', events: ['tool_call', 'tool_result'], intercept: ['tool_call'] });
      out({ type: 'ready' });
    } else if (m.type === 'event_intercept') {
      let res = {};
      if (m.event === 'tool_call') { try { res = await guard(m); } catch { res = {}; } }
      out({ type: 'event_intercept_response', id: m.id, ...res });
    } else if (m.type === 'event') {
      onEvent(m);
    } else if (m.type === 'tool_call') {
      const r = m.name === 'studio' ? await studioTool(m.args || {}) : m.name === 'propose_tasks' && PLAN ? await proposeTasks(m.args || {}) : { text: 'Unknown tool.', error: true };
      out({ type: 'tool_result', id: m.id, content: [{ type: 'text', text: r.text }], is_error: !!r.error });
    } else if (m.type === 'shutdown') {
      out({ type: 'shutdown_ack' });
      setTimeout(() => process.exit(0), 50);
    }
  } catch (e) {
    try { process.stderr.write('studio-ext: ' + (e && e.message) + '\n'); } catch { /* nothing */ }
    if (m && m.type === 'event_intercept') out({ type: 'event_intercept_response', id: m.id });
    if (m && m.type === 'tool_call') out({ type: 'tool_result', id: m.id, content: [{ type: 'text', text: 'Studio tool failed.' }], is_error: true });
  }
});
rl.on('close', () => process.exit(0));
