// Task lists: per project, a list of jobs for zot that run one at a time. The person writes them, or zot proposes
// them in a read-only plan run ("Plan with AI") and the person reviews them before anything runs.
// Each task is a real run through store.startRun (same context block, overwrite guard, budgets, Pause as any chat).
// A failed task stops the list and waits for the person. Nothing starts by itself when Studio starts.
// Stored in studio-state.json under taskLists[projectId].
const crypto = require('crypto');

const LIMIT = 50, TITLE = 200, PROMPT = 20000, GOAL = 2000;
const TASK_STATUS = ['pending', 'running', 'done', 'failed', 'skipped'];
const LIST_STATUS = ['idle', 'running', 'paused', 'failed', 'stopped', 'done', 'waiting'];
const MODES = ['separate', 'single'];
const BUSY = ['running', 'paused', 'waiting'];

let ctx = null;
let runner = null, injected = false;
const uid = () => crypto.randomBytes(6).toString('hex');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, n) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').slice(0, n) : '');
const st = () => ctx.state();
const R = () => {
  if (!runner) {
    const store = require('./store.cjs');
    const checks = require('./checks.cjs');
    runner = {
      startRun: (o, internal) => store.startRun(o, internal), stopRun: (o) => store.stopRun(o), pauseRun: (o) => store.pauseRun(o),
      runChecks: (o) => checks.runChecks(o), activeRuns: () => store.listRuns().length, maxRuns: store.MAX_RUNS, chatBusy: (k) => store.chatBusy(k),
    };
  }
  return runner;
};
const project = (id) => (st().projects || []).find(p => p.id === id && !p.archived) || null;
const okModel = (o) => ({
  provider: typeof o.provider === 'string' && /^[a-z0-9][\w.-]{0,60}$/i.test(o.provider) ? o.provider : '',
  model: typeof o.model === 'string' && /^[\w.:/@-]{1,120}$/.test(o.model) ? o.model : '',
  reasoning: typeof o.reasoning === 'string' && /^(off|minimum|low|medium|high|xhigh|max)$/.test(o.reasoning) ? o.reasoning : '',
});

/* ------------------------------------------------------------------ stored shape */
function cleanTask(t) {
  if (!isObj(t)) return null;
  const title = str(t.title, TITLE).trim(), prompt = str(t.prompt, PROMPT);
  if (!title && !prompt.trim()) return null;
  return {
    id: typeof t.id === 'string' && /^[\w-]{1,40}$/.test(t.id) ? t.id : uid(),
    title: title || prompt.trim().split('\n')[0].slice(0, TITLE), prompt: prompt.trim() ? prompt : title,
    status: TASK_STATUS.includes(t.status) ? t.status : 'pending',
    chatKey: typeof t.chatKey === 'string' ? t.chatKey.slice(0, 1000) : null,
    sessionPath: typeof t.sessionPath === 'string' ? t.sessionPath.slice(0, 1000) : null,
    runId: typeof t.runId === 'string' ? t.runId.slice(0, 80) : null,
    startedAt: Number.isFinite(t.startedAt) ? t.startedAt : null, endedAt: Number.isFinite(t.endedAt) ? t.endedAt : null,
    error: str(t.error, 2000), warning: str(t.warning, 500), checks: isObj(t.checks) ? { passed: !!t.checks.passed, failed: Array.isArray(t.checks.failed) ? t.checks.failed.filter(x => typeof x === 'string').slice(0, 20) : [] } : null,
  };
}
function cleanList(l, projectId) {
  if (!isObj(l)) return null;
  const tasks = (Array.isArray(l.tasks) ? l.tasks : []).map(cleanTask).filter(Boolean).slice(0, LIMIT);
  const ids = new Set();
  for (const t of tasks) { if (ids.has(t.id)) t.id = uid(); ids.add(t.id); }
  const plan = isObj(l.plan) ? { status: ['running', 'ready', 'failed'].includes(l.plan.status) ? l.plan.status : 'failed', runId: typeof l.plan.runId === 'string' ? l.plan.runId : null, chatKey: typeof l.plan.chatKey === 'string' ? l.plan.chatKey : null, prompt: str(l.plan.prompt, PROMPT), error: str(l.plan.error, 2000), warning: str(l.plan.warning, 500), count: Number.isInteger(l.plan.count) ? l.plan.count : 0 } : null;
  return {
    id: typeof l.id === 'string' ? l.id.slice(0, 40) : uid(), projectId,
    mode: MODES.includes(l.mode) ? l.mode : 'separate', status: LIST_STATUS.includes(l.status) ? l.status : 'idle',
    goal: str(l.goal, GOAL), planChatKey: typeof l.planChatKey === 'string' ? l.planChatKey : null, chatKey: typeof l.chatKey === 'string' ? l.chatKey : null,
    ...okModel(l), current: typeof l.current === 'string' ? l.current : null, plan, tasks, updatedAt: Number.isFinite(l.updatedAt) ? l.updatedAt : Date.now(),
  };
}
function lists() {
  const s = st();
  if (!isObj(s.taskLists)) s.taskLists = {};
  return s.taskLists;
}
function getList(projectId) {
  const all = lists();
  if (!all[projectId]) all[projectId] = cleanList({}, projectId);
  return all[projectId];
}
function changed(l) {
  l.updatedAt = Date.now();
  try { ctx.saveState(); } catch (e) { ctx.log && ctx.log('task list not saved', e); }
  ctx.emit('tasks:changed', { projectId: l.projectId, list: l });
}
// Every saved list is cleaned once. A task that was running when Studio closed did not finish: it is failed, and the
// list waits for the person. Nothing is started here.
function recover() {
  const all = lists();
  for (const k of Object.keys(all)) {
    const l = cleanList(all[k], k);
    if (!l || !/^[\w-]{1,80}$/.test(k)) { delete all[k]; continue; }
    let lost = false;
    for (const t of l.tasks) if (t.status === 'running') { t.status = 'failed'; t.error = 'Studio was closed while this task ran. Check its chat, then retry or skip it.'; t.endedAt = Date.now(); lost = true; }
    if (l.plan && l.plan.status === 'running') { l.plan.status = 'failed'; l.plan.error = 'Studio was closed while zot was planning. Try again.'; }
    if (BUSY.includes(l.status)) l.status = lost ? 'failed' : 'stopped';
    l.current = l.tasks.some(t => t.id === l.current) ? l.current : null;
    all[k] = l;
  }
}

/* ------------------------------------------------------------------ editing */
function need(projectId) {
  if (typeof projectId !== 'string' || !project(projectId)) return { error: 'That project no longer exists.' };
  return { list: getList(projectId) };
}
const done = (l) => ({ ok: true, list: l });
const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });

function addTask({ projectId, title, prompt, after } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  if (l.tasks.length >= LIMIT) return fail(`A list holds at most ${LIMIT} tasks. Remove finished ones first.`);
  const t = cleanTask({ title, prompt, status: 'pending' });
  if (!t) return fail('Write what zot should do first.');
  t.id = uid();
  const i = typeof after === 'string' ? l.tasks.findIndex(x => x.id === after) : -1;
  if (i >= 0) l.tasks.splice(i + 1, 0, t); else l.tasks.push(t);
  if (l.status === 'done') l.status = 'idle';
  changed(l); return { ...done(l), id: t.id };
}
function findTask(l, id) { return l.tasks.find(t => t.id === id) || null; }
function updateTask({ projectId, id, patch } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const t = findTask(l, id); if (!t) return fail('That task is no longer in the list.');
  if (t.status === 'running') return fail('This task is running. Wait for it, or skip it.');
  if (!isObj(patch)) return fail('Nothing to change.');
  if (patch.title !== undefined) { const v = str(patch.title, TITLE).trim(); if (!v) return fail('A task needs a title.'); t.title = v; }
  if (patch.prompt !== undefined) { const v = str(patch.prompt, PROMPT); if (!v.trim()) return fail('Write what zot should do.'); t.prompt = v; }
  // A finished or failed task can be put back in line.
  if (patch.status === 'pending' && t.status !== 'pending') { t.status = 'pending'; t.error = ''; t.checks = null; if (l.status === 'done') l.status = 'idle'; }
  changed(l); return done(l);
}
function removeTask({ projectId, id } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const t = findTask(l, id); if (!t) return fail('That task is no longer in the list.');
  if (t.status === 'running') return fail('This task is running. Skip or stop it first.');
  l.tasks = l.tasks.filter(x => x !== t);
  if (l.current === id) l.current = null;
  changed(l); return done(l);
}
function moveTask({ projectId, id, to } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const t = findTask(l, id); if (!t) return fail('That task is no longer in the list.');
  if (t.status === 'running') return fail('This task is running and cannot be moved.');
  if (!Number.isInteger(to)) return fail('Where to?');
  const rest = l.tasks.filter(x => x !== t);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, t);
  l.tasks = rest;
  changed(l); return done(l);
}
function clearTasks({ projectId, which } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  if (which === 'all') {
    if (BUSY.includes(l.status) || l.tasks.some(t => t.status === 'running') || (l.plan && l.plan.status === 'running')) return fail('The list is running. Stop it first.');
    l.tasks = []; l.goal = ''; l.plan = null; l.planChatKey = null; l.chatKey = null; l.current = null; l.status = 'idle';
  } else {
    l.tasks = l.tasks.filter(t => t.status !== 'done' && t.status !== 'skipped');
    if (l.status === 'done') l.status = 'idle';
    // An empty list starts over: new tasks do not belong to the old plan or its goal.
    if (!l.tasks.length) { l.goal = ''; l.planChatKey = null; l.chatKey = null; if (l.plan && l.plan.status !== 'running') l.plan = null; }
  }
  changed(l); return done(l);
}
function setMode({ projectId, mode } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  if (!MODES.includes(mode)) return fail('Unknown mode.');
  if (BUSY.includes(l.status)) return fail('The list is running. Change this when it has stopped.');
  if (l.mode !== mode) { l.mode = mode; l.chatKey = null; }
  changed(l); return done(l);
}

/* ------------------------------------------------------------------ running */
const pos = (l, t) => l.tasks.indexOf(t) + 1;
function taskPrompt(l, t) {
  const n = l.tasks.length, i = pos(l, t);
  if (l.mode === 'single') return `Task ${i} of ${n}: ${t.title}\n\n${t.prompt}`;
  const before = l.tasks.slice(0, i - 1), after = l.tasks.slice(i).filter(x => x.status === 'pending');
  const lines = [`[Task ${i} of ${n} from this project's task list]`];
  if (l.goal) lines.push(`Goal of the whole list: ${l.goal}`);
  if (before.length) lines.push('Tasks before this one (other chats; read the files or the studio tool if you need details):', ...before.map(x => `${pos(l, x)}. ${x.title} (${x.status === 'done' ? 'done' : x.status === 'skipped' ? 'skipped' : x.status === 'failed' ? 'failed' : 'not done'})`));
  lines.push('', `This task: ${t.title}`, t.prompt, '');
  if (after.length) lines.push('Later tasks (they run after this one, do not do them now):', ...after.map(x => `${pos(l, x)}. ${x.title}`), '');
  lines.push('Do only this task. End with a short summary of what you changed.');
  return lines.join('\n');
}
function chatTitle(l, t) { return l.mode === 'single' ? `Tasks: ${l.goal || t.title}`.slice(0, 120) : `Task ${pos(l, t)}/${l.tasks.length}: ${t.title}`.slice(0, 120); }
function setChatTitle(key, title, parent) {
  if (typeof key !== 'string' || !key.endsWith('.jsonl')) return;
  const s = st();
  if (!isObj(s.chatMeta)) s.chatMeta = {};
  const m = s.chatMeta[key] || (s.chatMeta[key] = {});
  if (!m.title) m.title = title;
  if (parent && !m.parent) m.parent = parent;
}
function exitFor(runId, chatKey, error) {
  // The window shows the run's chat as soon as it is announced; a start that failed ends it there the usual way.
  ctx.emit('run:exit', { runId, chatKey, code: -1, stopped: false, sessionPath: null, alias: null, error, stderr: '', ms: 0, queue: true });
}
function chatBusy(key) {
  try { const r = R(); return typeof r.chatBusy === 'function' && !!r.chatBusy(key); } catch { return false; }
}
function hasSlot() {
  try { const r = R(); if (typeof r.activeRuns === 'function' && Number.isInteger(r.maxRuns)) return r.activeRuns() < r.maxRuns; } catch { /* the start says so */ }
  return true;
}
async function next(l) {
  if (l.status !== 'running' && l.status !== 'waiting') return;
  if (l.tasks.some(t => t.status === 'running')) return;
  const t = l.tasks.find(x => x.status === 'pending');
  if (!t) {
    l.status = 'done'; l.current = null; changed(l);
    if (ctx.notify && ctx.settings.get('notify.finished', true)) ctx.notify('Task list finished', (project(l.projectId) || {}).name || '');
    return;
  }
  const p = project(l.projectId);
  if (!p) { l.status = 'failed'; t.status = 'failed'; t.error = 'The project was removed.'; changed(l); return; }
  if (!hasSlot()) { l.status = 'waiting'; changed(l); return; }
  const single = l.mode === 'single' && l.chatKey;
  // One chat mode: the person is using the list's chat. Wait for that run to end instead of announcing a task there.
  if (single && chatBusy(l.chatKey)) { l.status = 'waiting'; changed(l); return; }
  const runId = crypto.randomUUID();
  const chatKey = single ? l.chatKey : 'new:' + uid();
  const parent = l.mode === 'separate' && l.planChatKey && l.planChatKey.endsWith('.jsonl') ? l.planChatKey : null;
  const prompt = taskPrompt(l, t);
  Object.assign(t, { status: 'running', runId, chatKey, sessionPath: single ? l.chatKey : null, startedAt: Date.now(), endedAt: null, error: '', warning: '', checks: null });
  delete t.skipping; delete t.stopping;
  l.current = t.id; l.status = 'running';
  changed(l);
  ctx.emit('tasks:run', { projectId: l.projectId, taskId: t.id, runId, chatKey, sessionPath: single ? l.chatKey : null, title: chatTitle(l, t), prompt, parent, cwd: p.path, provider: l.provider, model: l.model, reasoning: l.reasoning, mode: l.mode });
  let r;
  try { r = await R().startRun({ runId, chatKey, prompt, cwd: p.path, sessionPath: single ? l.chatKey : null, provider: l.provider, model: l.model, reasoning: l.reasoning, parent }, { queue: true }); }
  catch (e) { r = { ok: false, error: 'zot could not be started: ' + (e && e.message) }; }
  if (r && r.ok) {
    // Stop or Skip pressed while zot was still starting reached no process: stop it now that it runs.
    if (t.runId === runId && t.status === 'running' && (t.stopping || t.skipping)) {
      try { await R().stopRun({ runId, chatKey }); } catch (e) { ctx.log && ctx.log('task stop after start failed', e); }
    }
    return;
  }
  exitFor(runId, chatKey, (r && r.error) || 'zot could not be started.');
  if (t.status !== 'running' || t.runId !== runId) return;
  if (r && (r.limit || r.busy)) {
    // No free place right now (6 runs, or the person is using the list's chat): starts when a run ends.
    Object.assign(t, { status: 'pending', runId: null, chatKey: null, startedAt: null });
    if (l.status === 'running') l.status = 'waiting';
  } else {
    Object.assign(t, { status: 'failed', error: (r && r.error) || 'zot could not be started.', endedAt: Date.now() });
    if (l.status === 'running') l.status = 'failed';
  }
  changed(l);
}
function startList({ projectId, mode, ...o } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  if (BUSY.includes(l.status)) return fail('This list is already running.');
  if (l.plan && l.plan.status === 'running') return fail('Wait until zot has finished planning.');
  const m = okModel(o);
  if (!m.model) return fail('Choose a model first.');
  if (mode !== undefined) { if (!MODES.includes(mode)) return fail('Unknown mode.'); if (l.mode !== mode) { l.mode = mode; l.chatKey = null; } }
  // Start after a failure or a stop = try the failed task again first.
  for (const t of l.tasks) if (t.status === 'failed') { t.status = 'pending'; t.error = ''; t.checks = null; }
  if (!l.tasks.some(t => t.status === 'pending')) return fail('There is no task left to run. Add one first.');
  Object.assign(l, m, { status: 'running' });
  next(l).catch(e => ctx.log && ctx.log('task list next failed', e));
  return done(l);
}
function retry({ projectId } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  return startList({ projectId, provider: l.provider, model: l.model, reasoning: l.reasoning });
}
async function pauseList({ projectId, pause } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const on = pause !== false;
  const t = l.tasks.find(x => x.status === 'running');
  if (on) {
    if (l.status !== 'running' && l.status !== 'waiting') return fail('The list is not running.');
    l.status = 'paused'; changed(l);
    if (t && t.runId) {
      const r = await R().pauseRun({ runId: t.runId, chatKey: t.chatKey, pause: true });
      if (!r || !r.ok) return { ok: true, list: l, warning: `zot goes on with this task (${(r && r.error) || 'it could not be paused'}). The next task waits.` };
    }
    return done(l);
  }
  if (l.status !== 'paused') return fail('The list is not paused.');
  l.status = 'running'; changed(l);
  if (t && t.runId) {
    const r = await R().pauseRun({ runId: t.runId, chatKey: t.chatKey, pause: false });
    if (r && !r.ok && !r.gone) return fail(r.error || 'zot could not be resumed.');
  } else await next(l);
  return done(l);
}
async function skipTask({ projectId, id } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const t = id ? findTask(l, id) : (l.tasks.find(x => x.status === 'running') || findTask(l, l.current));
  if (!t) return fail('That task is no longer in the list.');
  if (t.status === 'running') {
    t.skipping = true; changed(l);
    const r = await R().stopRun({ runId: t.runId, chatKey: t.chatKey });
    return r && r.ok ? done(l) : fail('zot could not be stopped. Try again.');
  }
  if (t.status === 'done' || t.status === 'skipped') return fail('This task has already finished.');
  const wasFailed = t.status === 'failed';
  t.status = 'skipped'; t.endedAt = Date.now();
  // "Skip and continue" after a failure goes on with the next task.
  if (wasFailed && (l.status === 'failed' || l.status === 'stopped') && l.model) l.status = 'running';
  changed(l);
  await next(l);
  return done(l);
}
async function stopList({ projectId } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const t = l.tasks.find(x => x.status === 'running');
  if (!BUSY.includes(l.status) && !t) return fail('The list is not running.');
  l.status = 'stopped';
  if (t) t.stopping = true;
  changed(l);
  if (t) { const r = await R().stopRun({ runId: t.runId, chatKey: t.chatKey }); if (!r || !r.ok) return fail('zot could not be stopped. Try again.'); }
  return done(l);
}
// Every run Studio starts ends here (store.onRunEnd), including runs of the person's own chats: a list that waits
// for a free place goes on.
async function runEnded(info) {
  if (!isObj(info) || !ctx) return;
  const all = lists();
  const ended = [];
  for (const l of Object.values(all)) {
    if (l.plan && l.plan.runId === info.runId) planEnded(l, info);
    const t = l.tasks.find(x => x.runId === info.runId && x.status === 'running');
    if (t) ended.push([l, t]);
  }
  // The place this run held is free now: waiting lists start first, so a task's project checks (which can take
  // minutes) do not hold them up.
  const wake = async () => { for (const l of Object.values(all)) if (l.status === 'waiting') await next(l); };
  await wake();
  for (const [l, t] of ended) await taskEnded(l, t, info);
  if (ended.length) await wake();
}
// zot used another model than the list's (it did not know it): kept on the task so the person sees it in the panel.
function swapNote(info) {
  const m = isObj(info.modelSwap) ? info.modelSwap : null;
  return m && typeof m.asked === 'string' && typeof m.used === 'string' ? str(`zot does not know ${m.asked} and used ${m.used} instead. Choose another model for this list.`, 500) : '';
}
async function taskEnded(l, t, info) {
  const sp = typeof info.sessionPath === 'string' && info.sessionPath ? info.sessionPath : null;
  if (sp) { t.sessionPath = sp; t.chatKey = sp; setChatTitle(sp, chatTitle(l, t), l.mode === 'separate' && l.planChatKey && l.planChatKey.endsWith('.jsonl') ? l.planChatKey : null); if (l.mode === 'single' && !l.chatKey) l.chatKey = sp; }
  t.endedAt = Date.now();
  t.warning = swapNote(info);
  const skip = t.skipping, stop = t.stopping;
  delete t.skipping; delete t.stopping;
  if (skip) t.status = 'skipped';
  // Continue pressed while zot was still stopping: the stopped task runs again.
  else if (stop && l.status === 'running') { t.status = 'pending'; t.error = ''; t.runId = null; t.startedAt = null; t.endedAt = null; }
  else if (stop) { t.status = 'failed'; t.error = 'Stopped by you.'; }
  else if (info.stopped) { t.status = 'failed'; t.error = 'zot was stopped.'; }
  else if (info.error || info.code !== 0) {
    // The last line zot wrote to its error output usually names the problem (a sign-in, a limit, a missing model).
    const last = typeof info.stderr === 'string' ? (info.stderr.trim().split(/\r?\n/).filter(x => x.trim()).pop() || '').trim().slice(0, 300) : '';
    t.status = 'failed';
    t.error = info.error || `zot stopped with a problem (exit code ${info.code})${last ? `: ${last}` : '. Open the chat to see what happened.'}`;
  }
  else {
    const p = project(l.projectId);
    const ps = p && isObj(p.settings) ? p.settings : {};
    if (ps.checksAuto && Array.isArray(ps.checks) && ps.checks.length) {
      changed(l);
      let r;
      try { r = await R().runChecks({ projectId: l.projectId, cwd: p.path, chatKey: sp || t.chatKey }); } catch (e) { r = { ok: false, error: e && e.message }; }
      if (r && r.ok && r.passed) { t.status = 'done'; t.checks = { passed: true, failed: [] }; }
      else {
        const bad = r && Array.isArray(r.results) ? r.results.filter(x => !x.ok && !x.skipped).map(x => String(x.name || x.cmd || '')) : [];
        t.status = 'failed'; t.checks = { passed: false, failed: bad };
        t.error = bad.length ? `zot finished, but the project checks failed: ${bad.join(', ')}.` : `zot finished, but the project checks could not run: ${(r && r.error) || 'no answer'}.`;
      }
    } else t.status = 'done';
  }
  if (t.status === 'failed' && (l.status === 'running' || l.status === 'paused')) {
    l.status = 'failed';
    if (ctx.notify && ctx.settings.get('notify.failed', true)) ctx.notify('A task failed, the list waits for you', t.title);
  }
  changed(l);
  if (l.status === 'running') await next(l);
}

/* ------------------------------------------------------------------ plan with AI */
const PLAN_RULES = [
  'You are planning, not doing. Research this project read-only: read the files that matter, look at the structure, use the studio tool for Git changes and what earlier chats did. You cannot change files in this step.',
  'Then split the work into 2 to 12 tasks, in the order they should run. Each task must be something a coding agent can finish in one go, and its prompt must stand on its own: say what to change, where, and how to tell it is done. Do not add tasks nobody asked for.',
  'Submit the list by calling the propose_tasks tool exactly once (summary: one or two sentences on the goal). After that, stop. The person reviews and edits the list before anything runs.',
].join('\n');
function planList({ projectId, prompt, ...o } = {}) {
  const { list: l, error } = need(projectId); if (error) return fail(error);
  const ask = str(prompt, PROMPT).trim();
  if (!ask) return fail('Say what zot should plan.');
  if (BUSY.includes(l.status)) return fail('The list is running. Plan when it has stopped.');
  if (l.plan && l.plan.status === 'running') return fail('zot is already planning.');
  if (l.tasks.length >= LIMIT) return fail(`The list is full (${LIMIT} tasks). Remove finished ones first.`);
  const m = okModel(o);
  if (!m.model) return fail('Choose a model first.');
  const p = project(projectId);
  const runId = crypto.randomUUID(), chatKey = 'new:' + uid();
  l.plan = { status: 'running', runId, chatKey, prompt: ask, error: '', count: 0 };
  Object.assign(l, m);
  changed(l);
  const text = `${ask}\n\n[Plan for the task list of this project]\n${PLAN_RULES}`;
  const title = `Plan: ${ask.replace(/\s+/g, ' ')}`.slice(0, 120);
  ctx.emit('tasks:run', { projectId, plan: true, runId, chatKey, sessionPath: null, title, prompt: text, parent: null, cwd: p.path, ...m, mode: 'plan' });
  Promise.resolve().then(() => R().startRun({ runId, chatKey, prompt: text, cwd: p.path, sessionPath: null, ...m }, { plan: true })).then(r => {
    if (r && r.ok) return;
    exitFor(runId, chatKey, (r && r.error) || 'zot could not be started.');
    if (l.plan && l.plan.runId === runId && l.plan.status === 'running') { l.plan.status = 'failed'; l.plan.error = (r && r.error) || 'zot could not be started.'; changed(l); }
  }, e => { if (l.plan && l.plan.runId === runId) { l.plan.status = 'failed'; l.plan.error = 'zot could not be started: ' + (e && e.message); changed(l); } });
  return { ok: true, list: l, runId, chatKey };
}
// From the bridge: the propose_tasks tool of the plan run. Only the list's current plan run is listened to.
function planReceived(runId, m) {
  if (!ctx || typeof runId !== 'string') return fail('Unknown run.');
  const l = Object.values(lists()).find(x => x.plan && x.plan.runId === runId);
  if (!l) return fail('This run is not planning a task list.');
  if (l.plan.status !== 'running') return fail('The plan was already received. Stop now.');
  const raw = isObj(m) && Array.isArray(m.tasks) ? m.tasks : [];
  const room = LIMIT - l.tasks.length;
  const add = raw.map(x => cleanTask({ ...(isObj(x) ? x : {}), id: undefined, status: 'pending' })).filter(Boolean);
  if (!add.length) return fail('The list is empty. Call propose_tasks again with at least one task, each with a title and a prompt.');
  if (room <= 0) {
    // Tasks were added while zot planned. The plan fails with that reason; zot is told to stop.
    l.plan.status = 'failed'; l.plan.error = `The list filled up while zot was planning (${LIMIT} tasks). Remove finished ones and plan again.`;
    changed(l);
    return fail(`The list is full (${LIMIT} tasks). Stop now.`);
  }
  for (const t of add.slice(0, room)) { t.id = uid(); l.tasks.push(t); }
  const summary = isObj(m) ? str(m.summary, GOAL).trim() : '';
  if (summary) l.goal = summary;
  l.plan.status = 'ready'; l.plan.count = Math.min(add.length, room); l.plan.error = '';
  if (l.status === 'done') l.status = 'idle';
  changed(l);
  return { ok: true, count: l.plan.count, text: `Received ${l.plan.count} task${l.plan.count === 1 ? '' : 's'}${add.length > room ? ` (${add.length - room} did not fit)` : ''}. The person reviews them now. Stop here and do not do the tasks.` };
}
function planEnded(l, info) {
  l.plan.warning = swapNote(info);
  const sp = typeof info.sessionPath === 'string' && info.sessionPath ? info.sessionPath : null;
  // Only a plan that delivered tasks becomes the chat its tasks hang under in the sidebar.
  if (sp) { l.plan.chatKey = sp; if (l.plan.status === 'ready') l.planChatKey = sp; setChatTitle(sp, `Plan: ${l.plan.prompt.replace(/\s+/g, ' ')}`.slice(0, 120)); }
  if (l.plan.status === 'running') {
    l.plan.status = 'failed';
    l.plan.error = info.stopped ? 'Planning was stopped.' : info.error || info.code ? `zot stopped with a problem while planning${info.error ? `: ${info.error}` : ` (exit code ${info.code})`}.` : 'zot did not return a task list. Try again or write the tasks yourself.';
  }
  changed(l);
}

/* ------------------------------------------------------------------ register */
function register(handle, c) {
  ctx = c;
  recover();
  if (!injected) { try { require('./store.cjs').onRunEnd(info => runEnded(info).catch(e => ctx.log && ctx.log('task list run end failed', e))); } catch (e) { ctx.log && ctx.log('task lists cannot follow runs', e); } }
  const P = (fn) => async (p) => fn(isObj(p) ? p : {});
  handle('tasks:get', P(({ projectId }) => { const r = need(projectId); return r.error ? fail(r.error) : done(r.list); }));
  handle('tasks:add', P(addTask));
  handle('tasks:update', P(updateTask));
  handle('tasks:remove', P(removeTask));
  handle('tasks:move', P(moveTask));
  handle('tasks:clear', P(clearTasks));
  handle('tasks:setMode', P(setMode));
  handle('tasks:start', P(startList));
  handle('tasks:retry', P(retry));
  handle('tasks:pause', P(pauseList));
  handle('tasks:skip', P(skipTask));
  handle('tasks:stop', P(stopList));
  handle('tasks:plan', P(planList));
}

module.exports = {
  register, getList: (id) => getList(id), runEnded, planReceived, taskPrompt, recover, PLAN_RULES,
  _setCtx: (c) => { ctx = c; }, _setRunner: (r) => { runner = r; injected = !!r; }, LIMIT, TITLE, PROMPT,
};
