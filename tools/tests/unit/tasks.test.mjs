// Unit tests for electron/services/tasks.cjs: the per-project task lists, the engine that runs them one at a time,
// and the plan step. Plain node, no Electron, no zot: startRun / stopRun / pauseRun / runChecks are fakes.
// Nothing here reads or writes real data.
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'tasks-'));
const T = require(path.join(here, '..', '..', '..', 'electron', 'services', 'tasks.cjs'));

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + (e && e.stack || e) + ']'); } }
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------------------ fake app */
const PDIR = path.join(ROOT, 'proj');
fs.mkdirSync(PDIR, { recursive: true });
let state, emitted, saves, H, starts, stops, pauses, checksResult, startAnswer, notifies;
const SESS = path.join(ROOT, 'sessions');
function fresh(extraState) {
  state = { projects: [{ id: 'p1', name: 'One', path: PDIR, settings: {} }], chatMeta: {}, settings: {}, ...(extraState || {}) };
  emitted = []; saves = 0; H = {}; starts = []; stops = []; pauses = []; notifies = [];
  checksResult = { ok: true, passed: true, results: [] };
  startAnswer = null;
  const ctx = {
    testing: true,
    paths: { userData: path.join(ROOT, 'ud'), zotHome: path.join(ROOT, 'zh') },
    state: () => state,
    saveState: () => { saves++; },
    emit: (ch, p) => emitted.push({ ch, p }),
    settings: { get: (k, fb) => fb },
    log: () => {}, audit: () => {}, notify: (t, b) => notifies.push(t),
  };
  T._setRunner({
    startRun: async (o) => { starts.push(o); if (startAnswer) return startAnswer(o); return { ok: true, runId: o.runId, alias: 'a' }; },
    stopRun: async (o) => { stops.push(o); return { ok: true }; },
    pauseRun: async (o) => { pauses.push(o); return { ok: true, paused: o.pause !== false }; },
    runChecks: async () => checksResult,
  });
  T.register((ch, fn) => { H[ch] = fn; }, ctx);
}
const list = () => T.getList('p1');
const add = (title, prompt) => H['tasks:add']({ projectId: 'p1', title, prompt: prompt || title });
const sel = { projectId: 'p1', provider: 'anthropic', model: 'claude-haiku-4-5', reasoning: 'low' };
// The run of the task now running ends.
const finish = async (code = 0, extra = {}) => {
  const l = list(); const t = l.tasks.find(x => x.status === 'running'); ok(t, 'a task is running');
  await T.runEnded({ runId: t.runId, chatKey: t.chatKey, code, stopped: false, sessionPath: path.join(SESS, t.id + '.jsonl'), ...extra });
  await tick();
};

/* ------------------------------------------------------------------ Task 1: editing */
await test('edit: add, update, move, remove, clear finished', async () => {
  fresh();
  const a = await add('First', 'do one');
  ok(a.ok, a.error); eq(a.list.tasks.length, 1);
  await add('Second'); await add('Third');
  const ids = list().tasks.map(t => t.id);
  const u = await H['tasks:update']({ projectId: 'p1', id: ids[1], patch: { title: 'Second!', prompt: 'p2' } });
  ok(u.ok, u.error); eq(list().tasks[1].title, 'Second!'); eq(list().tasks[1].prompt, 'p2');
  const m = await H['tasks:move']({ projectId: 'p1', id: ids[2], to: 0 });
  ok(m.ok, m.error); eq(list().tasks.map(t => t.title), ['Third', 'First', 'Second!']);
  const r = await H['tasks:remove']({ projectId: 'p1', id: ids[0] });
  ok(r.ok, r.error); eq(list().tasks.map(t => t.title), ['Third', 'Second!']);
  list().tasks[0].status = 'done';
  const c = await H['tasks:clear']({ projectId: 'p1', which: 'finished' });
  ok(c.ok, c.error); eq(list().tasks.map(t => t.title), ['Second!']);
  ok(saves > 0, 'saved'); ok(emitted.some(e => e.ch === 'tasks:changed' && e.p.projectId === 'p1'), 'tasks:changed');
  ok(state.taskLists && state.taskLists.p1, 'stored in state.taskLists');
});
await test('edit: limits and bad input', async () => {
  fresh();
  eq((await add('', '')).ok, false, 'empty task');
  const long = await add('x'.repeat(500), 'y'.repeat(30000));
  ok(long.ok); eq(list().tasks[0].title.length, 200); eq(list().tasks[0].prompt.length, 20000);
  for (let i = 1; i < 50; i++) await add('t' + i);
  const over = await add('one too many');
  eq(over.ok, false, '51st task'); ok(/50/.test(over.error), over.error);
  eq((await H['tasks:add']({ projectId: 'nope', title: 'x' })).ok, false, 'unknown project');
  eq((await H['tasks:update']({ projectId: 'p1', id: 'missing', patch: { title: 'x' } })).ok, false, 'unknown task');
  eq((await H['tasks:setMode']({ projectId: 'p1', mode: 'weird' })).ok, false, 'bad mode');
  ok((await H['tasks:setMode']({ projectId: 'p1', mode: 'single' })).ok); eq(list().mode, 'single');
});
await test('edit: the running task cannot be changed, moved or removed', async () => {
  fresh();
  await add('A'); await add('B');
  ok((await H['tasks:start'](sel)).ok);
  await tick();
  const run = list().tasks[0]; eq(run.status, 'running');
  eq((await H['tasks:update']({ projectId: 'p1', id: run.id, patch: { title: 'x' } })).ok, false, 'update running');
  eq((await H['tasks:remove']({ projectId: 'p1', id: run.id })).ok, false, 'remove running');
  eq((await H['tasks:move']({ projectId: 'p1', id: run.id, to: 1 })).ok, false, 'move running');
  eq((await H['tasks:clear']({ projectId: 'p1', which: 'all' })).ok, false, 'clear all while running');
  // A pending task may still be edited while another runs.
  ok((await H['tasks:update']({ projectId: 'p1', id: list().tasks[1].id, patch: { prompt: 'new B' } })).ok);
});
await test('load: damaged saved lists are cleaned, never thrown', async () => {
  fresh({ taskLists: { p1: { mode: 7, status: 'nonsense', tasks: [null, { title: 5 }, { id: 'x', title: 'ok', prompt: 'p', status: 'weird' }, 'str'] }, p2: 'bad', p3: null } });
  const l = list();
  eq(l.tasks.length, 1); eq(l.tasks[0].status, 'pending'); eq(l.mode, 'separate'); eq(l.status, 'idle');
  ok(!state.taskLists.p2 && !state.taskLists.p3, 'bad lists dropped');
});
await test('start of Studio: a task left running is failed, nothing starts', async () => {
  fresh({ taskLists: { p1: { id: 'L', mode: 'separate', status: 'running', current: 't2', tasks: [
    { id: 't1', title: 'a', prompt: 'a', status: 'done' }, { id: 't2', title: 'b', prompt: 'b', status: 'running', runId: 'old' }, { id: 't3', title: 'c', prompt: 'c', status: 'pending' }] } } });
  await tick(20);
  const l = list();
  eq(l.tasks.map(t => t.status), ['done', 'failed', 'pending']);
  ok(/closed/i.test(l.tasks[1].error), l.tasks[1].error); eq(l.status, 'failed');
  eq(starts.length, 0, 'nothing started');
});

/* ------------------------------------------------------------------ Task 2: engine */
await test('run: tasks run in order, one at a time, to done', async () => {
  fresh();
  await add('A', 'pa'); await add('B', 'pb'); await add('C', 'pc');
  const r = await H['tasks:start'](sel); ok(r.ok, r.error); await tick();
  eq(starts.length, 1, 'one run at a time'); eq(list().tasks.map(t => t.status), ['running', 'pending', 'pending']);
  eq(starts[0].model, 'claude-haiku-4-5'); eq(starts[0].cwd, PDIR); ok(starts[0].chatKey.startsWith('new:'));
  ok(emitted.some(e => e.ch === 'tasks:run' && e.p.runId === starts[0].runId), 'tasks:run announced');
  await finish(0); eq(starts.length, 2); ok(/This task: B/.test(starts[1].prompt), starts[1].prompt);
  await finish(0); await finish(0);
  eq(list().tasks.map(t => t.status), ['done', 'done', 'done']); eq(list().status, 'done'); eq(starts.length, 3);
  const sp = list().tasks[0].sessionPath; ok(sp && sp.endsWith('.jsonl')); ok(/^Task 1\/3: A/.test(state.chatMeta[sp].title), 'chat titled');
});
await test('run: a failed task stops the list and asks', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  await finish(1);
  eq(list().tasks.map(t => t.status), ['failed', 'pending']); eq(list().status, 'failed'); eq(starts.length, 1, 'next not started');
  ok(/exit code 1/.test(list().tasks[0].error), list().tasks[0].error); ok(notifies.length, 'person told');
  ok((await H['tasks:retry']({ projectId: 'p1' })).ok); await tick();
  eq(starts.length, 2, 'retry starts it again'); eq(list().tasks[0].status, 'running');
  await finish(0); await finish(0); eq(list().status, 'done');
});
await test('run: the failure says what zot said last', async () => {
  fresh();
  await add('A');
  await H['tasks:start'](sel); await tick();
  await finish(1, { stderr: 'some log\nerror: 401 unauthorized: please login again\n' });
  ok(/exit code 1\): error: 401 unauthorized: please login again/.test(list().tasks[0].error), list().tasks[0].error);
});
await test('run: failing project checks fail the task', async () => {
  fresh();
  state.projects[0].settings = { checksAuto: true, checks: [{ name: 'build', cmd: 'npm run build' }] };
  checksResult = { ok: true, passed: false, results: [{ name: 'build', ok: false }] };
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick(); await finish(0);
  eq(list().tasks[0].status, 'failed'); ok(/build/.test(list().tasks[0].error)); eq(list().status, 'failed'); eq(starts.length, 1);
  checksResult = { ok: true, passed: true, results: [] };
  await H['tasks:retry']({ projectId: 'p1' }); await tick(); await finish(0);
  eq(list().tasks[0].status, 'done'); eq(list().tasks[0].checks.passed, true);
});
await test('run: skip the running task continues with the next', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  const first = list().tasks[0];
  ok((await H['tasks:skip']({ projectId: 'p1' })).ok); eq(stops[0].runId, first.runId);
  await T.runEnded({ runId: first.runId, chatKey: first.chatKey, code: 1, stopped: true, sessionPath: null }); await tick();
  eq(list().tasks.map(t => t.status), ['skipped', 'running']); eq(list().status, 'running');
});
await test('run: skip a failed task = skip and continue; skip a pending task', async () => {
  fresh();
  await add('A'); await add('B'); await add('C');
  ok((await H['tasks:skip']({ projectId: 'p1', id: list().tasks[2].id })).ok); eq(list().tasks[2].status, 'skipped'); eq(starts.length, 0);
  await H['tasks:start'](sel); await tick(); await finish(1);
  ok((await H['tasks:skip']({ projectId: 'p1', id: list().tasks[0].id })).ok); await tick();
  eq(list().tasks.map(t => t.status), ['skipped', 'running', 'skipped']);
});
await test('run: stop marks the task failed and the list stopped', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  const t = list().tasks[0];
  ok((await H['tasks:stop']({ projectId: 'p1' })).ok); eq(list().status, 'stopped');
  await T.runEnded({ runId: t.runId, chatKey: t.chatKey, code: 1, stopped: true, sessionPath: null }); await tick();
  eq(list().tasks.map(x => x.status), ['failed', 'pending']); ok(/Stopped by you/.test(list().tasks[0].error)); eq(starts.length, 1);
});
await test('run: pause and resume pause zot and hold the list', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  ok((await H['tasks:pause']({ projectId: 'p1', pause: true })).ok); eq(list().status, 'paused'); eq(pauses[0].pause, true);
  // The run ends anyway (zot could not be frozen): the next task waits for Resume.
  await finish(0); eq(starts.length, 1);
  ok((await H['tasks:pause']({ projectId: 'p1', pause: false })).ok); await tick();
  eq(starts.length, 2); eq(list().status, 'running');
});
await test('run: no free run place -> waiting, starts when a run ends', async () => {
  fresh();
  startAnswer = () => ({ ok: false, error: '6 tasks are already running.', limit: true });
  await add('A');
  await H['tasks:start'](sel); await tick();
  eq(list().status, 'waiting'); eq(list().tasks[0].status, 'pending');
  ok(emitted.some(e => e.ch === 'run:exit' && e.p.queue), 'announced chat ended');
  startAnswer = null;
  await T.runEnded({ runId: 'someone-else', chatKey: 'x', code: 0 }); await tick();
  eq(list().status, 'running'); eq(list().tasks[0].status, 'running');
});
await test('run: an old or repeated run end changes nothing', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  const t = list().tasks[0];
  await finish(0);
  await T.runEnded({ runId: t.runId, chatKey: t.chatKey, code: 1, sessionPath: null }); await tick();
  eq(list().tasks.map(x => x.status), ['done', 'running']); eq(starts.length, 2);
});
await test('run: folder gone fails the task with the reason', async () => {
  fresh();
  startAnswer = () => ({ ok: false, error: 'The project folder was moved or deleted.', folderMissing: true });
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  eq(list().tasks.map(x => x.status), ['failed', 'pending']); eq(list().status, 'failed'); ok(/moved/.test(list().tasks[0].error));
});
await test('run: start needs a model and a pending task', async () => {
  fresh();
  eq((await H['tasks:start']({ projectId: 'p1', model: '' })).ok, false, 'no model');
  eq((await H['tasks:start'](sel)).ok, false, 'no tasks');
  await add('A'); ok((await H['tasks:start'](sel)).ok); await tick();
  eq((await H['tasks:start'](sel)).ok, false, 'already running');
});
await test('prompt: separate chats carry done and later tasks; one chat is short', async () => {
  fresh();
  await add('Make header', 'header prompt'); await add('Make footer', 'footer prompt'); await add('Tests', 'test prompt');
  const l = list(); l.goal = 'A nicer site'; l.tasks[0].status = 'done';
  const p = T.taskPrompt(l, l.tasks[1]);
  ok(/Task 2 of 3/.test(p) && /A nicer site/.test(p) && /1\. Make header \(done\)/.test(p) && /footer prompt/.test(p) && /3\. Tests/.test(p) && /Do only this task/.test(p), p);
  l.mode = 'single';
  eq(T.taskPrompt(l, l.tasks[1]), 'Task 2 of 3: Make footer\n\nfooter prompt');
});
await test('run: one chat mode reuses the chat of the first task', async () => {
  fresh();
  await H['tasks:setMode']({ projectId: 'p1', mode: 'single' });
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  eq(starts[0].sessionPath, null);
  await finish(0);
  const sp = list().tasks[0].sessionPath;
  eq(list().chatKey, sp); eq(starts[1].sessionPath, sp); eq(starts[1].chatKey, sp);
});

// A runner whose start takes a while (Studio builds the context block first) and whose stop only reaches runs that
// have really started, like store.stopRun.
function slowRunner() {
  const live = new Set(); let release = null;
  T._setRunner({
    startRun: async (o) => { starts.push(o); await new Promise(r => { release = r; }); live.add(o.runId); return { ok: true, runId: o.runId }; },
    stopRun: async (o) => { if (live.has(o.runId)) stops.push(o); return { ok: true, already: !live.has(o.runId) }; },
    pauseRun: async (o) => { pauses.push(o); return live.has(o.runId) ? { ok: true } : { ok: false, gone: true, error: 'This task is no longer running.' }; },
    runChecks: async () => checksResult,
  });
  return () => release && release();
}
await test('run: stop or skip pressed while zot is still starting stops zot once it runs', async () => {
  for (const how of ['tasks:stop', 'tasks:skip']) {
    fresh(); const release = slowRunner();
    await add('A'); await add('B');
    await H['tasks:start'](sel); await tick();
    const t = list().tasks[0];
    ok((await H[how]({ projectId: 'p1' })).ok, how);
    eq(stops.length, 0, 'nothing to stop yet');
    release(); await tick();
    ok(stops.some(s => s.runId === t.runId), how + ': zot is stopped as soon as it has started');
  }
});
await test('run: Pause pressed while zot is still starting: that task finishes, the next waits for Resume', async () => {
  fresh(); const release = slowRunner();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  const p = await H['tasks:pause']({ projectId: 'p1', pause: true });
  ok(p.ok && /next task waits/.test(p.warning || ''), JSON.stringify(p)); eq(list().status, 'paused');
  release(); await tick();
  eq(list().status, 'paused', 'a start that lands after Pause does not resume the list');
  await finish(0);
  eq(starts.length, 1, 'no task starts while paused'); eq(list().tasks.map(t => t.status), ['done', 'pending']);
  const resumed = H['tasks:pause']({ projectId: 'p1', pause: false }); await tick();
  eq(starts.length, 2); eq(list().tasks[1].status, 'running');
  release(); ok((await resumed).ok);
});
await test('run: Continue pressed right after Stop, before zot has ended, runs the stopped task again', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  const first = list().tasks[0].runId;
  ok((await H['tasks:stop']({ projectId: 'p1' })).ok);
  // zot has not ended yet; the person presses Continue.
  const c = await H['tasks:start'](sel); await tick();
  ok(c.ok, c.error);
  await T.runEnded({ runId: first, chatKey: list().tasks[0].chatKey, code: 1, stopped: true, sessionPath: null }); await tick();
  eq(list().status, 'running', 'the list goes on'); eq(starts.length, 2, 'the stopped task starts again');
  eq(list().tasks[0].status, 'running'); ok(list().tasks[0].runId !== first);
  await finish(0); await finish(0);
  eq(list().status, 'done');
});
await test('run: a model zot swapped is noted on the task and the plan, the list goes on', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  await finish(0, { modelSwap: { asked: 'claude-haiku-4-5', used: 'claude-sonnet-5-5' } });
  const t = list().tasks[0];
  eq(t.status, 'done', 'not a failure'); eq(list().status, 'running', 'the list goes on');
  ok(/claude-sonnet-5-5/.test(t.warning || '') && /claude-haiku-4-5/.test(t.warning), t.warning);
  await finish(0);
  eq(list().tasks[1].warning || '', '', 'only where it happened');
  // Kept across a restart (stored shape), cleared when the task runs again.
  T.recover(); ok(/claude-sonnet-5-5/.test(list().tasks[0].warning || ''), 'kept');
  await H['tasks:update']({ projectId: 'p1', id: t.id, patch: { status: 'pending' } });
  await H['tasks:start'](sel); await tick();
  eq(list().tasks[0].warning || '', '', 'cleared on a new run');
  // The plan run too.
  fresh();
  const r = await H['tasks:plan']({ ...sel, prompt: 'Plan it' }); await tick();
  T.planReceived(r.runId, { tasks: [{ title: 'One', prompt: 'x' }] });
  await T.runEnded({ runId: r.runId, chatKey: r.chatKey, code: 0, sessionPath: null, modelSwap: { asked: 'claude-haiku-4-5', used: 'claude-sonnet-5-5' } }); await tick();
  eq(list().plan.status, 'ready'); ok(/claude-sonnet-5-5/.test(list().plan.warning || ''), list().plan.warning);
});
await test('run: a task failing while the list is paused stops the list', async () => {
  fresh();
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  ok((await H['tasks:pause']({ projectId: 'p1', pause: true })).ok);
  await finish(1);
  eq(list().status, 'failed'); ok(notifies.length > 0, 'the person is told');
  eq((await H['tasks:pause']({ projectId: 'p1', pause: false })).ok, false, 'Resume does not run past the failure');
  eq(starts.length, 1);
});
await test('run: one chat mode waits while the person uses the list chat, without touching that chat', async () => {
  fresh();
  let busyKey = null;
  T._setRunner({
    startRun: async (o) => { starts.push(o); if (busyKey && o.chatKey === busyKey) return { ok: false, busy: true, error: 'This chat is already working.' }; return { ok: true, runId: o.runId }; },
    stopRun: async (o) => { stops.push(o); return { ok: true }; },
    pauseRun: async (o) => { pauses.push(o); return { ok: true }; },
    runChecks: async () => checksResult,
    chatBusy: (key) => !!busyKey && key === busyKey,
  });
  await H['tasks:setMode']({ projectId: 'p1', mode: 'single' });
  await add('A'); await add('B');
  await H['tasks:start'](sel); await tick();
  const t0 = list().tasks[0];
  busyKey = path.join(SESS, t0.id + '.jsonl'); // the person sends a message in the list's chat right away
  emitted = [];
  await finish(0);
  eq(list().status, 'waiting'); eq(list().tasks[1].status, 'pending');
  ok(!emitted.some(e => (e.ch === 'tasks:run' || e.ch === 'run:exit') && e.p.chatKey === busyKey), 'the busy chat gets no task message and no exit');
  busyKey = null;
  await T.runEnded({ runId: 'persons-run', chatKey: list().chatKey, code: 0 }); await tick();
  eq(list().tasks[1].status, 'running');
});
await test('run: project checks after a task do not hold up a list waiting in another project', async () => {
  const P2 = path.join(ROOT, 'proj2'); fs.mkdirSync(P2, { recursive: true });
  fresh();
  state.projects.push({ id: 'p2', name: 'Two', path: P2, settings: {} });
  state.projects[0].settings = { checksAuto: true, checks: [{ name: 'test', cmd: 'npm test' }] };
  let endChecks = null;
  T._setRunner({
    startRun: async (o) => { starts.push(o); if (startAnswer) return startAnswer(o); return { ok: true, runId: o.runId }; },
    stopRun: async (o) => { stops.push(o); return { ok: true }; },
    pauseRun: async (o) => { pauses.push(o); return { ok: true }; },
    runChecks: () => new Promise(r => { endChecks = () => r({ ok: true, passed: true, results: [] }); }),
  });
  await add('A');
  await H['tasks:add']({ projectId: 'p2', title: 'Other', prompt: 'other' });
  await H['tasks:start'](sel); await tick();
  startAnswer = () => ({ ok: false, limit: true, error: '6 tasks are already running.' });
  await H['tasks:start']({ ...sel, projectId: 'p2' }); await tick();
  eq(T.getList('p2').status, 'waiting');
  startAnswer = null;
  const t = list().tasks[0];
  const ending = T.runEnded({ runId: t.runId, chatKey: t.chatKey, code: 0, sessionPath: null });
  await tick(20);
  ok(endChecks, 'checks are running');
  eq(T.getList('p2').tasks[0].status, 'running', 'the waiting list got the free place during the checks');
  endChecks(); await ending; await tick();
  eq(list().tasks[0].status, 'done');
});

/* ------------------------------------------------------------------ Task 3: plan */
await test('plan: read-only run, tasks from its own run only', async () => {
  fresh();
  const r = await H['tasks:plan']({ ...sel, prompt: 'Add a contact page' }); ok(r.ok, r.error); await tick();
  eq(starts.length, 1); ok(/propose_tasks/.test(starts[0].prompt) && /Add a contact page/.test(starts[0].prompt));
  eq(list().plan.status, 'running');
  eq(T.planReceived('other-run', { tasks: [{ title: 'x', prompt: 'y' }] }).ok, false, 'other run ignored');
  eq(list().tasks.length, 0);
  const got = T.planReceived(r.runId, { summary: 'Contact page', tasks: [{ title: 'Form', prompt: 'Build the form' }, { title: 'Mail', prompt: 'Send mail' }, { title: '' }] });
  ok(got.ok, got.error); eq(got.count, 2); eq(list().tasks.map(t => [t.title, t.status]), [['Form', 'pending'], ['Mail', 'pending']]);
  eq(list().goal, 'Contact page'); eq(list().plan.status, 'ready'); eq(list().status, 'idle', 'nothing runs before the person confirms');
  eq(T.planReceived(r.runId, { tasks: [{ title: 'again', prompt: 'x' }] }).ok, false, 'second call refused');
  await T.runEnded({ runId: r.runId, chatKey: r.chatKey, code: 0, sessionPath: path.join(SESS, 'plan.jsonl') }); await tick();
  eq(list().plan.status, 'ready'); eq(list().planChatKey, path.join(SESS, 'plan.jsonl')); eq(starts.length, 1, 'no task started');
  // Separate chats of this list hang under the plan chat.
  await H['tasks:start'](sel); await tick(); eq(starts[1].parent, path.join(SESS, 'plan.jsonl'));
});
await test('plan: a run that never proposes tasks fails with a clear reason', async () => {
  fresh();
  const r = await H['tasks:plan']({ ...sel, prompt: 'Plan it' }); await tick();
  await T.runEnded({ runId: r.runId, chatKey: r.chatKey, code: 0, sessionPath: path.join(SESS, 'failedplan.jsonl') }); await tick();
  eq(list().plan.status, 'failed'); ok(/did not return a task list/.test(list().plan.error), list().plan.error);
  eq((await H['tasks:plan']({ ...sel, prompt: '' })).ok, false, 'empty prompt');
  eq(list().planChatKey, null, 'a failed plan is not the parent of later tasks');
});
await test('plan: an emptied list forgets the old plan and goal', async () => {
  fresh();
  const r = await H['tasks:plan']({ ...sel, prompt: 'Plan it' }); await tick();
  T.planReceived(r.runId, { summary: 'Old goal', tasks: [{ title: 'One', prompt: 'x' }] });
  await T.runEnded({ runId: r.runId, chatKey: r.chatKey, code: 0, sessionPath: path.join(SESS, 'p.jsonl') }); await tick();
  eq(list().planChatKey, path.join(SESS, 'p.jsonl'));
  list().tasks[0].status = 'done';
  await H['tasks:clear']({ projectId: 'p1', which: 'finished' });
  eq(list().planChatKey, null); eq(list().goal, '');
  await add('Manual'); await H['tasks:start'](sel); await tick();
  eq(starts[starts.length - 1].parent, null, 'manual task is not nested under the old plan');
});
await test('plan: proposed tasks are cut to the limits', async () => {
  fresh();
  for (let i = 0; i < 48; i++) await add('t' + i);
  const r = await H['tasks:plan']({ ...sel, prompt: 'more' }); await tick();
  const got = T.planReceived(r.runId, { tasks: [1, 2, 3, 4].map(i => ({ title: 'x'.repeat(400), prompt: 'p' + i })) });
  ok(got.ok); eq(got.count, 2); eq(list().tasks.length, 50); eq(list().tasks[49].title.length, 200);
  eq(T.planReceived('nope', null).ok, false);
});

await test('plan: a full list is refused before zot starts, and a list that filled up meanwhile says why', async () => {
  fresh();
  for (let i = 0; i < 50; i++) await add('t' + i);
  const r = await H['tasks:plan']({ ...sel, prompt: 'more' }); await tick();
  eq(r.ok, false, 'refused'); ok(/full|at most 50/.test(r.error || ''), r.error); eq(starts.length, 0, 'zot not started');
  // The list fills up while zot plans: the plan fails with that reason, not with "did not return a task list".
  fresh();
  for (let i = 0; i < 49; i++) await add('t' + i);
  const r2 = await H['tasks:plan']({ ...sel, prompt: 'more' }); await tick();
  await add('late');
  eq(T.planReceived(r2.runId, { tasks: [{ title: 'x', prompt: 'y' }] }).ok, false);
  await T.runEnded({ runId: r2.runId, chatKey: r2.chatKey, code: 0, sessionPath: null }); await tick();
  eq(list().plan.status, 'failed'); ok(/filled up/.test(list().plan.error), list().plan.error); eq(list().tasks.length, 50);
});

console.log(`SUMMARY ${pass}/${total} passed`);
if (failed.length) process.exitCode = 1;
