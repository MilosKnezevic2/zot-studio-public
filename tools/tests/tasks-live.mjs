// Live check of task lists with the REAL zot (spends tokens): Studio's task engine (tasks.cjs) and awareness bridge
// (the extension with propose_tasks) drive real zot runs in throwaway folders under %TEMP%. Session files go to that
// folder too (--session <file>), never to the zot home. Nothing of the person's is written.
//  M) written by hand, separate chats, automatic checks: three tasks build calc.js and its test one after another.
//  F) failure: a model that does not exist; the list stops with zot's own message, then continues with a good model.
//  S) One chat mode: the second task must remember what the first one was told.
//  P) Plan with AI: read-only research of a small site, an empty folder and a vague request; repeated R times.
//  E) the plan of P on the site, then its tasks run for real, then the result is checked.
//  B) a model zot does not know: what the list does.
// Usage: node tools/tests/tasks-live.mjs [model] [MFBSPE] [R]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const A = require('../../electron/services/awareness.cjs');
const T = require('../../electron/services/tasks.cjs');
const z = require('../../electron/zot.cjs');

const MODEL = process.argv[2] || 'claude-haiku-4-5';
const WHICH = process.argv[3] || 'MFSPE';
const REPEAT = +(process.argv[4] || 1);
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-tasks-live-'));
const SESS = path.join(ROOT, 'sessions');
const userData = path.join(ROOT, 'userdata');
fs.mkdirSync(SESS, { recursive: true });
fs.mkdirSync(userData, { recursive: true });
const state = { projects: [], chatMeta: {}, settings: {}, taskLists: {} };
const logs = [];
const ctx = { testing: true, state: () => state, saveState() {}, log: (...a) => logs.push(a.join(' ')), emit: (ch, p) => { if (ch !== 'tasks:changed' && ch !== 'awareness:alert') logs.push(`EMIT ${ch} ${JSON.stringify(p).slice(0, 200)}`); }, notify() {}, settings: { get: (_k, fb) => fb }, paths: { zotHome: z.zotHome(), home: os.homedir(), userData } };
A.register(() => {}, ctx);
T._setCtx(ctx);

const procs = new Map(); // runId -> { proc, cost, tools }
const stats = []; // per run: { runId, kind, ms, cost, tools, code }
function sh(cmd, cwd) { try { execSync(cmd, { cwd, stdio: 'pipe', timeout: 60000, windowsHide: true }); return { ok: true, code: 0 }; } catch (e) { return { ok: false, code: e.status ?? 1, out: String(e.stdout || '') + String(e.stderr || '') }; } }
const runner = {
  activeRuns: () => procs.size, maxRuns: 6, chatBusy: (k) => [...procs.values()].some(p => p.chatKey === k),
  async startRun(o, internal = {}) {
    const plan = !!internal.plan;
    const runId = o.runId;
    const sessionPath = o.sessionPath || path.join(SESS, runId + '.jsonl');
    const r = { runId, chatKey: o.chatKey, cwd: o.cwd, prompt: o.prompt, started: Date.now() };
    A.runStarted(r);
    let env = await A.runEnv(runId, plan);
    if (plan) env = { ...env, ZOT_STUDIO_PLAN: '1' };
    const args = ['--json', '--session', sessionPath, '--no-mcp', '--no-skill', '--model', o.model, '--cwd', o.cwd, '--ext', A.extensionDir(plan), ...(plan ? ['--tools', 'read,glob'] : [])];
    const proc = spawn('zot', args, { cwd: o.cwd, env: { ...process.env, NO_COLOR: '1', ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const rec = { proc, chatKey: o.chatKey, cost: 0, tools: [], err: '', text: '' };
    procs.set(runId, rec);
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e; try { e = JSON.parse(l); } catch { continue; } if (e.type === 'usage' && !e.auxiliary && typeof e.cost_usd === 'number') rec.cost += e.cost_usd; if (e.type === 'tool_call') rec.tools.push(e.name); if (e.type === 'text_delta') rec.text += e.delta; } });
    proc.stderr.on('data', d => { rec.err = (rec.err + d).slice(-4000); });
    proc.on('error', e => { rec.err += String(e); });
    proc.stdin.end(o.prompt);
    const t0 = Date.now();
    const timer = setTimeout(() => { try { execFileSync('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { stdio: 'ignore' }); } catch { /* gone */ } }, 300000);
    proc.on('close', async (code) => {
      clearTimeout(timer);
      procs.delete(runId);
      stats.push({ runId, kind: plan ? 'plan' : 'task', ms: Date.now() - t0, cost: rec.cost, tools: rec.tools, code, stopped: !!rec.stopped, substituted: (/using "([^"]+)" instead/.exec(rec.err) || [])[1] || null });
      A.runEnded(r, fs.existsSync(sessionPath) ? sessionPath : null, { code, stopped: !!rec.stopped });
      await T.runEnded({ runId, chatKey: o.chatKey, code, stopped: !!rec.stopped, sessionPath: fs.existsSync(sessionPath) ? sessionPath : null, error: null, stderr: rec.err });
    });
    return { ok: true };
  },
  async stopRun({ runId }) { const p = procs.get(runId); if (!p) return { ok: true, gone: true }; p.stopped = true; try { execFileSync('taskkill', ['/pid', String(p.proc.pid), '/t', '/f'], { stdio: 'ignore' }); } catch { /* gone */ } return { ok: true }; },
  async pauseRun() { return { ok: false, error: 'not in this test' }; },
  async runChecks({ projectId, cwd }) {
    const p = state.projects.find(x => x.id === projectId);
    const results = (p.settings.checks || []).map(c => { const r = sh(c.cmd, cwd || p.path); return { name: c.name, cmd: c.cmd, ok: r.ok, out: r.out }; });
    return { ok: true, passed: results.every(r => r.ok), results };
  },
};
T._setRunner(runner);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pn = 0;
function project(name, files = {}, settings = {}) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), c); }
  const id = 'p' + (++pn);
  state.projects.push({ id, name, path: dir, settings });
  A.syncWatchers && A.syncWatchers();
  return { id, dir };
}
async function waitList(id, pred, ms = 600000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const l = T.getList(id); if (pred(l)) return l; await sleep(300); } return T.getList(id); }
function snapshot(dir) { const out = {}; const walk = (d, rel) => { for (const it of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + it.name : it.name; const f = path.join(d, it.name); if (it.isDirectory()) walk(f, r); else out[r] = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } }; walk(dir, ''); return out; }
const H = (ch, p) => { const fn = handlers[ch]; return fn(p); };
const handlers = {};
T.register((ch, fn) => { handlers[ch] = fn; }, ctx);
const M = { provider: 'anthropic', model: MODEL };
const res = {};
const cost = (from) => +stats.slice(from).reduce((s, x) => s + x.cost, 0).toFixed(4);
const brief = (l) => ({ status: l.status, tasks: l.tasks.map(t => ({ title: t.title, status: t.status, error: t.error || undefined, checks: t.checks || undefined })) });

if (WHICH.includes('M')) {
  const s0 = stats.length, t0 = Date.now();
  const p = project('calc', { 'README.md': '# calc\nA tiny CommonJS calculator module.\n' }, { checksAuto: true, checks: [{ name: 'loads', cmd: 'node -e "require(\'./calc.js\')"' }] });
  await H('tasks:add', { projectId: p.id, title: 'Create calc.js', prompt: 'Create calc.js (CommonJS) that exports add(a, b) and sub(a, b).' });
  await H('tasks:add', { projectId: p.id, title: 'Add mul and div', prompt: 'Add mul(a, b) and div(a, b) to calc.js and export them. div must throw new Error("Division by zero") when b is 0.' });
  await H('tasks:add', { projectId: p.id, title: 'Write test.js', prompt: 'Create test.js that uses node:assert to test all four functions of calc.js, including that div throws for 0. Running `node test.js` must exit with code 0. Run it to make sure.' });
  await H('tasks:start', { projectId: p.id, ...M });
  const l = await waitList(p.id, l => !['running', 'waiting'].includes(l.status));
  const ind = sh('node test.js', p.dir);
  let own = null;
  try { const c = require(path.join(p.dir, 'calc.js')); own = c.add(2, 3) === 5 && c.sub(2, 3) === -1 && c.mul(4, 5) === 20 && c.div(9, 3) === 3 && (() => { try { c.div(1, 0); return false; } catch (e) { return /Division by zero/.test(e.message); } })(); } catch (e) { own = 'error ' + e.message; }
  res.M = { ...brief(l), ms: Date.now() - t0, cost: cost(s0), testJsPasses: ind.ok, ownCheckOfCalc: own, separateChats: new Set(l.tasks.map(t => t.chatKey)).size, runs: stats.slice(s0).map(s => ({ ms: s.ms, cost: +s.cost.toFixed(4), tools: s.tools.length })) };
  console.log('M', JSON.stringify(res.M));
}
if (WHICH.includes('F')) {
  const s0 = stats.length;
  // The project's check wants ok.txt. Task 1 does not make it: the list stops. The person fixes the prompt and retries.
  const p = project('fail', { 'a.txt': 'a\n' }, { checksAuto: true, checks: [{ name: 'ok.txt exists', cmd: 'node -e "process.exit(require(\'fs\').existsSync(\'ok.txt\')?0:1)"' }] });
  await H('tasks:add', { projectId: p.id, title: 'Say hi', prompt: 'Reply with the single word hi. Do not use tools and do not create files.' });
  await H('tasks:add', { projectId: p.id, title: 'Say bye', prompt: 'Reply with the single word bye. Do not use tools.' });
  await H('tasks:start', { projectId: p.id, ...M });
  const l1 = brief(await waitList(p.id, l => !['running', 'waiting'].includes(l.status), 180000));
  const t1 = T.getList(p.id).tasks[0];
  await H('tasks:update', { projectId: p.id, id: t1.id, patch: { prompt: 'Create the file ok.txt with the text ok in it.' } });
  await H('tasks:retry', { projectId: p.id });
  const l2 = brief(await waitList(p.id, l => !['running', 'waiting'].includes(l.status), 180000));
  res.F = { afterFailingCheck: l1, afterFixAndRetry: l2, cost: cost(s0) };
  console.log('F', JSON.stringify(res.F));
}
if (WHICH.includes('B')) {
  // A model zot does not know (a list saved before a model was removed): zot swaps it for its default without failing.
  const s0 = stats.length;
  const p = project('badmodel', { 'a.txt': 'a\n' });
  await H('tasks:add', { projectId: p.id, title: 'Say hi', prompt: 'Reply with the single word hi. Do not use tools.' });
  await H('tasks:start', { projectId: p.id, provider: 'anthropic', model: 'claude-no-such-model-9' });
  const l = brief(await waitList(p.id, l => !['running', 'waiting'].includes(l.status), 180000));
  res.B = { ...l, ranWith: stats.slice(s0).map(s => s.substituted), cost: cost(s0) };
  console.log('B', JSON.stringify(res.B));
}
if (WHICH.includes('S')) {
  const s0 = stats.length;
  const p = project('single', { 'notes.txt': 'notes\n' });
  await H('tasks:setMode', { projectId: p.id, mode: 'single' });
  await H('tasks:add', { projectId: p.id, title: 'Remember a word', prompt: 'Remember the secret word PINEAPPLE-42 for the next task. Do not write it to any file. Just confirm.' });
  await H('tasks:add', { projectId: p.id, title: 'Use the word', prompt: 'Write the secret word from the previous task, reversed, into reversed.txt (only that text).' });
  await H('tasks:start', { projectId: p.id, ...M });
  const l = await waitList(p.id, l => !['running', 'waiting'].includes(l.status), 300000);
  let got = null; try { got = fs.readFileSync(path.join(p.dir, 'reversed.txt'), 'utf8').trim(); } catch { /* missing */ }
  res.S = { ...brief(l), oneChat: l.tasks.every(t => t.chatKey === l.chatKey), reversed: got, correct: got === '24-ELPPAENIP', cost: cost(s0) };
  console.log('S', JSON.stringify(res.S));
}
async function planOnce(name, files, ask) {
  const s0 = stats.length;
  const p = project(name, files);
  const before = snapshot(p.dir);
  const t0 = Date.now();
  const r = await H('tasks:plan', { projectId: p.id, prompt: ask, ...M });
  const l = await waitList(p.id, l => l.plan && l.plan.status !== 'running', 300000);
  while (procs.size) await sleep(200);
  const same = JSON.stringify(snapshot(p.dir)) === JSON.stringify(before);
  const st = stats.slice(s0);
  return { p, r: { ok: r.ok, error: r.error }, plan: l.plan.status, error: l.plan.error || undefined, n: l.tasks.length, goal: l.goal, titles: l.tasks.map(t => t.title), avgPrompt: Math.round(l.tasks.reduce((s, t) => s + t.prompt.length, 0) / Math.max(1, l.tasks.length)), ms: Date.now() - t0, readOnly: same, tools: [...new Set(st.flatMap(s => s.tools))], cost: cost(s0) };
}
const SITE = Object.fromEntries(['index.html', 'about.html'].map(f => [f, fs.readFileSync(path.join(here, 'fixture-site', f), 'utf8')]));
if (WHICH.includes('P')) {
  res.P = [];
  for (let i = 1; i <= REPEAT; i++) {
    const a = await planOnce(`plan-site-${i}`, SITE, 'Add a contact page with a form (name, email, message) and link it from the navigation of every page.');
    const b = await planOnce(`plan-empty-${i}`, {}, 'Build a small Node.js command line todo app: add, list and remove todos, saved in todos.json, with tests.');
    const c = await planOnce(`plan-vague-${i}`, SITE, 'make it better');
    const d = await planOnce(`plan-bs-${i}`, SITE, 'Dodaj stranicu sa cijenama (tri paketa) i link na nju u navigaciji.');
    for (const [k, x] of Object.entries({ site: a, empty: b, vague: c, bosnian: d })) { delete x.p; res.P.push({ round: i, kind: k, ...x }); console.log('P', i, k, JSON.stringify(x)); }
  }
}
if (WHICH.includes('E')) {
  const s0 = stats.length, t0 = Date.now();
  const x = await planOnce('e2e-site', SITE, 'Add a contact page (contact.html) with a form (name, email, message) and link it from the navigation of index.html and about.html.');
  const p = x.p;
  let l = T.getList(p.id);
  if (l.tasks.length) {
    await H('tasks:start', { projectId: p.id, ...M });
    l = await waitList(p.id, l => !['running', 'waiting'].includes(l.status), 900000);
  }
  const f = (n) => { try { return fs.readFileSync(path.join(p.dir, n), 'utf8'); } catch { return ''; } };
  const contact = f('contact.html');
  res.E = { plan: { n: x.n, titles: x.titles, ms: x.ms, readOnly: x.readOnly }, ...brief(l), ms: Date.now() - t0, cost: cost(s0),
    result: { contactExists: !!contact, form: /<form/i.test(contact) && /name/i.test(contact) && /email/i.test(contact) && /message/i.test(contact), navIndex: /href="\/?contact\.html"/.test(f('index.html')), navAbout: /href="\/?contact\.html"/.test(f('about.html')), navContact: /href="\/?about\.html"/.test(contact) } };
  console.log('E', JSON.stringify(res.E));
}
res.totalCost = cost(0);
res.runs = stats.length;
fs.writeFileSync(path.join(ROOT, 'result.json'), JSON.stringify(res, null, 1));
console.log('RESULT', path.join(ROOT, 'result.json'), 'total cost $' + res.totalCost, 'runs', res.runs);
console.log('LOGS', logs.filter(l => !/journal/.test(l)).slice(-8).join('\n'));
A.dispose();
process.exit(0);
