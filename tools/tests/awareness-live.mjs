// Live check of awareness with real zot (spends a few cents of tokens): only in %TEMP%, never in a real project.
//  A) studio tool: zot is asked to call studio(journal) and studio(view) and report what it got.
//  B) guard: zot reads a file, the test changes it "by hand" while zot waits in a shell command, then zot must edit it:
//     the edit must be refused and the file must end with both changes.
//  P) plan run of a task list: read and glob only, Studio's own extension registers propose_tasks, the list must arrive.
// Usage: node tools/tests/awareness-live.mjs [model] [A|B|C|P]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../../electron/services/awareness.cjs');
const z = require('../../electron/zot.cjs');

const MODEL = process.argv[2] || 'claude-haiku-4-5';
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-aw-live-'));
const proj = path.join(ROOT, 'site');
const userData = path.join(ROOT, 'userdata');
fs.mkdirSync(proj, { recursive: true });
fs.writeFileSync(path.join(proj, 'notes.txt'), 'line one\nline two\n');
const state = { projects: [{ id: 'p1', name: 'site', path: proj }], chatMeta: {} };
const logs = [];
A.register((ch, fn) => {}, { testing: true, state: () => state, log: (...a) => logs.push(a.join(' ')), emit: (ch, p) => logs.push(`EMIT ${ch} ${JSON.stringify(p)}`), notify() {}, settings: { get: (_k, fb) => fb }, paths: { zotHome: z.zotHome(), home: os.homedir(), userData } });
A.syncWatchers();
A.setView({ source: 'main', projectCwd: proj, preview: { open: true, url: 'http://localhost:5173/team', path: '/team', width: 390, height: 844, device: 'iPhone 15' }, problems: [{ path: '/team', label: 'Button "Book a call" overflows', msg: 'wider than the screen by 24 px', widths: [390], sel: '.cta' }], console: [{ level: 'error', text: 'Uncaught TypeError: x is undefined', url: 'http://localhost:5173/app.js', line: 12 }] });
// A journal entry from an "earlier" task.
fs.mkdirSync(path.join(userData, 'journal'), { recursive: true });
const jf = require('node:crypto').createHash('sha1').update(proj.toLowerCase()).digest('hex').slice(0, 16);
fs.writeFileSync(path.join(userData, 'journal', jf + '.jsonl'), JSON.stringify({ t: Date.now() - 3600e3, task: 'Make the header sticky', files: ['header.css'], outcome: 'finished', summary: 'Header is sticky with a 64 px height.', chat: null, ms: 40000 }) + '\n');

async function run(runId, prompt, onEvent, plan) {
  const r = { runId, chatKey: 'new:' + runId, cwd: proj, prompt, started: Date.now() };
  A.runStarted(r);
  let env = await A.runEnv(runId, !!plan);
  const dir = A.extensionDir(!!plan);
  if (plan) env = { ...env, ZOT_STUDIO_PLAN: '1' };
  // ZS_LIVE_EXE=<installed Zot Studio.exe>: the extension runs as on a PC without Node (the exe in Node mode, the
  // script from app.asar.unpacked, no node.exe on zot's PATH).
  if (process.env.ZS_LIVE_EXE) {
    const exe = path.resolve(process.env.ZS_LIVE_EXE);
    const script = path.join(path.dirname(exe), 'resources', 'app.asar.unpacked', 'electron', 'zot-ext', 'studio-ext.cjs');
    const mf = path.join(dir, 'extension.json');
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), exec: exe, args: [script] }, null, 1));
    const PATH = String(process.env.PATH || '').split(path.delimiter).filter(d => { try { return d && !fs.existsSync(path.join(d, 'node.exe')); } catch { return true; } }).join(path.delimiter);
    env = { ...env, ELECTRON_RUN_AS_NODE: '1', PATH, Path: PATH };
  }
  const args = ['--json', '--no-session', '--no-mcp', '--no-skill', '--model', MODEL, '--cwd', proj, '--ext', dir, ...(plan ? ['--tools', 'read,glob'] : [])];
  const p = spawn('zot', args, { cwd: proj, env: { ...process.env, NO_COLOR: '1', ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const tools = []; let text = ''; let buf = ''; let err = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e; try { e = JSON.parse(l); } catch { continue; } if (e.type === 'tool_call') tools.push({ name: e.name, args: e.args }); if (e.type === 'tool_result') tools.push({ result: e.id, err: !!e.is_error, text: (e.content || []).map(c => c.text || '').join('').slice(0, 700) }); if (e.type === 'text_delta') text += e.delta || ''; if (onEvent) onEvent(e); } });
  p.stderr.on('data', d => { err += d; });
  p.stdin.end(prompt);
  const code = await new Promise(res => { const t = setTimeout(() => { p.kill(); res('timeout'); }, 170000); p.on('close', c => { clearTimeout(t); res(c); }); });
  A.runEnded(r, null, { code, stopped: false });
  return { code, tools, text, err };
}

const which = process.argv[3] || 'AB';
const res = {};
if (which.includes('A')) {
  const a = await run('live-a-0001', 'Call the `studio` tool twice: first with topic "journal", then with topic "view". Then answer in two short lines: what the earlier task in this project did, and what page, width and problem the person is looking at. Do not use any other tool.');
  res.A = { code: a.code, studioCalls: a.tools.filter(t => t.name === 'studio').map(t => t.args), results: a.tools.filter(t => t.result).map(t => t.text.slice(0, 300)), answer: a.text.trim(), stderr: a.err.slice(-600) };
}
if (which.includes('B')) {
  let changed = false;
  const b = await run('live-b-0001', 'Do exactly these steps and nothing else. 1) Read notes.txt with the read tool. 2) Run the shell command: ping -n 9 127.0.0.1 >nul 3) Use the write tool to overwrite notes.txt with the same lines you read, but with "line two" changed to "line two (edited by zot)". 4) If the write is refused, read the file again and write it again based on its current content. Then say DONE.', (e) => {
    // Right after zot has read the file, the person changes it in an editor (before zot's shell command starts).
    if (!changed && e.type === 'tool_result' && /line two/.test(JSON.stringify(e.content || ''))) {
      changed = true;
      fs.writeFileSync(path.join(proj, 'notes.txt'), 'line zero (added by hand)\nline one\nline two\n');
    }
  });
  const final = fs.readFileSync(path.join(proj, 'notes.txt'), 'utf8');
  res.B = { code: b.code, changedByHand: changed, calls: b.tools.filter(t => t.name).map(t => t.name), refused: b.tools.filter(t => t.result && /Not applied/.test(t.text)).map(t => t.text.slice(0, 500)), final, keptBoth: /added by hand/.test(final) && /edited by zot/.test(final), namedPerson: b.tools.some(t => t.result && /the person or another program/.test(t.text)), stderr: b.err.slice(-600) };
  await new Promise(r => setTimeout(r, 1500)); // the journal line is written in the background
  const j = await A.readJournal(proj, 5);
  res.journal = j.map(x => ({ task: x.task.slice(0, 50), files: x.files, outcome: x.outcome }));
}
if (which.includes('C')) {
  // Two chats: B reads notes2.txt and waits; meanwhile chat A rewrites it; then B tries to overwrite it.
  fs.writeFileSync(path.join(proj, 'notes2.txt'), 'alpha\nbeta\n');
  let aRun = null;
  const b = run('live-c-000b', 'Do exactly these steps and nothing else. 1) Read notes2.txt with the read tool. 2) Run the shell command: ping -n 25 127.0.0.1 >nul 3) Use the write tool to overwrite notes2.txt with the same lines you read, but with "beta" changed to "beta (chat B)". 4) If the write is refused, read the file again and write it again based on its current content. Then say DONE.', (e) => {
    if (!aRun && e.type === 'tool_call' && /ping/.test(JSON.stringify(e.args || {}))) {
      aRun = run('live-c-000a', 'Use the write tool once to overwrite notes2.txt with exactly these two lines: "alpha (chat A)" and "beta". Do not read it first. Then say DONE.');
    }
  });
  const rb = await b; const ra = await aRun;
  const final = fs.readFileSync(path.join(proj, 'notes2.txt'), 'utf8');
  res.C = { a: ra && ra.tools.filter(t => t.name).map(t => t.name), b: rb.tools.filter(t => t.name).map(t => t.name), refused: rb.tools.filter(t => t.result && /Not applied/.test(t.text)).map(t => t.text.slice(0, 300)), final, keptBoth: /chat A/.test(final) && /chat B/.test(final) };
}
if (which.includes('P')) {
  const T = require('../../electron/services/tasks.cjs');
  const ts = { projects: state.projects, chatMeta: {}, taskLists: { p1: { id: 'L', mode: 'separate', status: 'idle', plan: { status: 'running', runId: 'live-p-0001', prompt: 'x' }, tasks: [] } } };
  T._setCtx({ state: () => ts, saveState() {}, emit() {}, settings: { get: (k, fb) => fb }, log() {} });
  const t0 = Date.now();
  const p = await run('live-p-0001', 'Add a short "Contact" section to notes.txt and a test that checks it exists.\n\n' + T.PLAN_RULES, null, true);
  const l = ts.taskLists.p1;
  res.P = { code: p.code, ms: Date.now() - t0, calls: p.tools.filter(t => t.name).map(t => t.name), wrote: p.tools.some(t => /^(write|edit|bash)$/.test(t.name || '')), plan: l.plan.status, goal: l.goal, tasks: l.tasks.map(t => ({ title: t.title, prompt: t.prompt.slice(0, 120) })), notesUnchanged: fs.readFileSync(path.join(proj, 'notes.txt'), 'utf8') === 'line one\nline two\n', stderr: p.err.slice(-400) };
}
console.log(JSON.stringify(res, null, 1));
console.log('LOGS', logs.filter(l => !/awareness:journal/.test(l)).slice(-10));
A.dispose();
process.exit(0);
