// a17: task lists under stress, in a running window with the scripted stand-in for zot. A list of 20 tasks edited while
// it runs, the 50 task limit, many clicks at once (Start, Pause/Resume, Skip, Stop then Start), crashes and late
// failures, automatic project checks, One chat mode while the person writes in that chat, three projects against the
// limit of 6 runs, Plan with AI edge cases (12 and 60 tasks, a second propose_tasks, planning twice, stopping a plan,
// a failing plan, a plan added to written tasks), long and unusual text, a window reload in the middle of a list and a
// removed project. Throwaway profile and folders.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project A added', !!(add && add.ok), JSON.stringify(add).slice(0, 200)));
  window.__folder = folder;
  window.__A = add.project.id;
  const mk = async (name) => { const r = await window.zot.invoke('projects:create', { mode: 'new', parentDir: folder, name, git: false }); return r && r.ok ? r.project.id : null; };
  window.__B = await mk('proj-b'); window.__C = await mk('proj-c'); window.__D = await mk('proj-d');
  out.push(T.ok('setup: projects B, C and D added', !!(window.__B && window.__C && window.__D)));
  const ms = await window.zot.invoke('cfg:models', {});
  const all = (ms && (ms.models || ms.list || [])) || [];
  const m = all.find(x => /claude-test-1/.test(x.id || x.model || '')) || all[0] || {};
  window.__M = { provider: m.provider || 'anthropic', model: m.model || m.id || 'claude-test-1' };
  out.push(T.ok('setup: a model to run with', !!window.__M.model, JSON.stringify(window.__M)));
  const I = (ch, p) => window.zot.invoke(ch, p);
  window.__I = I;
  window.__get = async (pid) => (await I('tasks:get', { projectId: pid })).list;
  window.__wait = async (pid, pred, ms = 60000) => { const t0 = Date.now(); let l; while (Date.now() - t0 < ms) { l = await window.__get(pid); if (l && pred(l)) return l; await T.sleep(150); } return null; };
  window.__st = (l) => l ? l.status + ' ' + l.tasks.map(t => t.status).join(',') : 'no list';
  window.__add = async (pid, title, prompt) => (await I('tasks:add', { projectId: pid, title, prompt })).id;
  window.__start = (pid, extra) => I('tasks:start', { projectId: pid, ...window.__M, ...(extra || {}) });
  window.__runs = async () => (await I('run:list', {})).runs;
  window.__idle = async (ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!(await window.__runs()).length) return true; await T.sleep(150); } return false; };
  // Project groups in the sidebar start closed: open one to see its chats.
  window.__expand = async (name) => { const g = T.qa('.pgroup').find(x => x.querySelector('.phead') && x.querySelector('.phead').textContent.includes(name)); if (!g) return false; if (!g.querySelector('.pbody')) { T.click(g.querySelector('.phead')); await T.sleep(400); } return true; };
  out.push(T.health('setup'));
  return out.join('\n');
})()
// ---
(async () => {
  // S1: 20 tasks, edited while the list runs.
  const out = [], A = window.__A, I = window.__I;
  const ids = [];
  for (let i = 1; i <= 20; i++) ids.push(await window.__add(A, `Step ${i}`, `Do step ${i}. [think:150]`));
  out.push(T.ok('S1: 20 tasks added', (await window.__get(A)).tasks.length === 20));
  const t0 = Date.now();
  const st = await window.__start(A);
  out.push(T.ok('S1: Start', st.ok, st.error));
  await window.__wait(A, l => l.tasks[2].status === 'running', 30000);
  // The running task cannot be edited, moved or removed.
  const run = (await window.__get(A)).tasks.find(t => t.status === 'running');
  const e1 = await I('tasks:update', { projectId: A, id: run.id, patch: { title: 'Changed' } });
  const e2 = await I('tasks:remove', { projectId: A, id: run.id });
  const e3 = await I('tasks:move', { projectId: A, id: run.id, to: 15 });
  out.push(T.ok('S1: the running task cannot be edited, removed or moved', !e1.ok && !e2.ok && !e3.ok, [e1.error, e2.error, e3.error].join(' | ')));
  // Pending tasks can: move the last one to the front of what is left, remove step 10, add a new one.
  const mv = await I('tasks:move', { projectId: A, id: ids[19], to: 4 });
  const rm = await I('tasks:remove', { projectId: A, id: ids[9] });
  const nw = await window.__add(A, 'Added while running', 'A late task. [think:150]');
  out.push(T.ok('S1: pending tasks are moved, removed and added while the list runs', mv.ok && rm.ok && !!nw, [mv.error, rm.error].join(' | ')));
  let maxRuns = 0;
  const end = Date.now() + 180000;
  let l;
  while (Date.now() < end) { const r = await window.__runs(); maxRuns = Math.max(maxRuns, r.length); l = await window.__get(A); if (l.status === 'done') break; await T.sleep(120); }
  const ms = Date.now() - t0;
  out.push(T.ok('S1: the list of 20 finishes', l && l.status === 'done' && l.tasks.length === 20 && l.tasks.every(t => t.status === 'done'), window.__st(l)));
  out.push(T.ok('S1: never more than one run at a time', maxRuns === 1, 'max ' + maxRuns));
  const order = l.tasks.map(t => t.title);
  out.push(T.ok('S1: the moved task ran where it was put, the removed one never ran', order[4] === 'Step 20' && !order.includes('Step 10') && order[19] === 'Added while running', order.join(',')));
  const seq = l.tasks.every((t, i) => i === 0 || (t.startedAt >= l.tasks[i - 1].endedAt));
  out.push(T.ok('S1: each task started after the one before ended', seq));
  T.log && T.log('S1 time ' + ms + ' ms');
  out.push(T.ok('S1: time for 20 tasks ' + Math.round(ms / 1000) + ' s', ms < 180000));
  await T.sleep(500);
  await window.__expand('work-a17-tasks-stress');
  const chats =(T.q('.side').textContent.match(/Task \d+\/20:/g) || []).length;
  out.push(T.ok('S1: 20 task chats in the sidebar', chats === 20, 'found ' + chats));
  out.push(T.health('S1'));
  return out.join('\n');
})()
// ---
(async () => {
  // S2: the 50 task limit.
  const out = [], A = window.__A, I = window.__I;
  await I('tasks:clear', { projectId: A, which: 'all' });
  let okN = 0;
  for (let i = 1; i <= 50; i++) if (await window.__add(A, `Fill ${i}`, 'x')) okN++;
  const over = await I('tasks:add', { projectId: A, title: 'One too many', prompt: 'x' });
  out.push(T.ok('S2: 50 tasks fit, the 51st is refused with a reason', okN === 50 && !over.ok && /at most 50/.test(over.error || ''), okN + ' ' + over.error));
  const pl = await I('tasks:plan', { projectId: A, prompt: '[plan] more', ...window.__M });
  await T.sleep(500);
  const full = await window.__get(A);
  out.push(T.ok('S2: Plan with AI on a full list is refused, says why and starts no zot', !pl.ok && /full/.test(pl.error || '') && !full.plan && full.tasks.length === 50 && !(await window.__runs()).length, pl.error + ' n=' + full.tasks.length));
  await window.__idle();
  const c = await I('tasks:clear', { projectId: A, which: 'all' });
  out.push(T.ok('S2: Clear all empties the list', c.ok && c.list.tasks.length === 0));
  return out.join('\n');
})()
// ---
(async () => {
  // S3: many clicks at once.
  const out = [], A = window.__A, I = window.__I;
  for (let i = 1; i <= 5; i++) await window.__add(A, `Click ${i}`, `Work ${i}. [think:5000]`);
  const five = await Promise.all([1, 2, 3, 4, 5].map(() => window.__start(A)));
  out.push(T.ok('S3: five Starts at once start the list once', five.filter(r => r.ok).length === 1, five.map(r => r.ok ? 'ok' : r.error).join(' | ')));
  const tS = Date.now();
  await window.__wait(A, l => l.tasks[0].status === 'running', 10000);
  let seen = 0;
  for (let i = 0; i < 200; i++) { seen = (await window.__runs()).length; if (seen) break; await T.sleep(50); }
  const startMs = Date.now() - tS;
  out.push(T.ok('S3: one zot runs (Start to zot ' + startMs + ' ms)', seen === 1, seen));
  // Pause and Resume quickly, ten times.
  for (let i = 0; i < 5; i++) { await I('tasks:pause', { projectId: A, pause: true }); await I('tasks:pause', { projectId: A, pause: false }); }
  const afterPR = await window.__get(A);
  out.push(T.ok('S3: ten quick Pause/Resume clicks leave it running', afterPR.status === 'running', window.__st(afterPR)));
  let r = [];
  for (let i = 0; i < 40; i++) { r = await window.__runs(); if (!r.some(x => x.paused)) break; await T.sleep(200); }
  out.push(T.ok('S3: and zot is not left frozen', !r.some(x => x.paused), JSON.stringify(r.map(x => x.paused))));
  // Three Skips at once skip one task, not three.
  await window.__wait(A, l => l.tasks.some(t => t.status === 'running'), 10000);
  const before = (await window.__get(A)).tasks.findIndex(t => t.status === 'running');
  const tK = Date.now();
  await Promise.all([1, 2, 3].map(() => I('tasks:skip', { projectId: A })));
  const sk = (await window.__wait(A, l => l.tasks[before].status !== 'running', 15000)) || await window.__get(A);
  T.skipMs = Date.now() - tK;
  out.push(T.ok('S3: three Skips at once skip only the running task (' + T.skipMs + ' ms)', sk.tasks.filter(t => t.status === 'skipped').length === 1 && sk.tasks[before].status === 'skipped', window.__st(sk)));
  // Stop, then Start right away.
  await window.__wait(A, l => l.tasks.some(t => t.status === 'running'), 10000);
  const so = await I('tasks:stop', { projectId: A });
  const sa = await window.__start(A);
  out.push(T.ok('S3: Start right after Stop is accepted or says why', so.ok && (sa.ok || /already running/.test(sa.error || '')), so.error + ' / ' + (sa.ok ? 'ok' : sa.error)));
  if (!sa.ok) { await window.__wait(A, l => l.status === 'stopped', 10000); const again = await window.__start(A); out.push(T.ok('S3: Start after the stop settles', again.ok, again.error)); }
  const fin = await window.__wait(A, l => l.status === 'done' || l.status === 'failed' || l.status === 'stopped', 120000);
  out.push(T.ok('S3: the list ends done', fin && fin.status === 'done', window.__st(fin)));
  out.push(T.ok('S3: no zot left running', await window.__idle(10000)));
  out.push(T.health('S3'));
  return out.join('\n');
})()
// ---
(async () => {
  // S4: crashes and late failures.
  const out = [], A = window.__A, I = window.__I;
  await I('tasks:clear', { projectId: A, which: 'all' });
  await window.__add(A, 'Fine 1', 'ok [think:200]');
  const crash = await window.__add(A, 'Crashes', 'boom [crash]');
  await window.__add(A, 'Fine 2', 'ok [think:200]');
  await window.__add(A, 'Late fail', 'works then fails [failafter:800]');
  await window.__add(A, 'Fine 3', 'ok');
  await window.__start(A);
  let l = await window.__wait(A, l => l.status === 'failed', 40000);
  out.push(T.ok('S4: a crash stops the list at that task', l && window.__st(l) === 'failed done,failed,pending,pending,pending', window.__st(l)));
  const ct = l && l.tasks.find(t => t.id === crash);
  out.push(T.ok('S4: the crash names the exit code', ct && /exit code 137/.test(ct.error || ''), ct && ct.error));
  await I('tasks:skip', { projectId: A, id: crash });
  l = await window.__wait(A, l => l.status === 'failed' && l.tasks[3].status === 'failed', 40000);
  out.push(T.ok('S4: Skip and continue runs on until the late failure', l && window.__st(l) === 'failed done,skipped,done,failed,pending', window.__st(l)));
  out.push(T.ok('S4: the late failure shows zot\'s last error line', l && /401 unauthorized/.test(l.tasks[3].error || ''), l && l.tasks[3].error));
  await I('tasks:update', { projectId: A, id: l.tasks[3].id, patch: { prompt: 'fixed now' } });
  await I('tasks:retry', { projectId: A });
  l = await window.__wait(A, l => l.status === 'done', 40000);
  out.push(T.ok('S4: Retry after the fix finishes the list', !!l, window.__st(l || await window.__get(A))));
  out.push(T.health('S4'));
  return out.join('\n');
})()
// ---
(async () => {
  // S5: automatic project checks. The check fails as soon as zot wrote fake-output.txt ([tools]).
  const out = [], A = window.__A, I = window.__I;
  await I('tasks:clear', { projectId: A, which: 'all' });
  const u = await I('projects:update', { id: A, patch: { settings: { checks: [{ name: 'no stray file', cmd: 'node -e "process.exit(require(\'fs\').existsSync(\'fake-output.txt\')?1:0)"' }], checksAuto: true } } });
  out.push(T.ok('S5: checks switched on for the project', u && u.ok, JSON.stringify(u).slice(0, 200)));
  await window.__add(A, 'Clean task', 'nothing written [think:100]');
  await window.__add(A, 'Writes a stray file', 'write it [tools]');
  await window.__add(A, 'Never reached', 'x');
  await window.__start(A);
  const l = await window.__wait(A, l => l.status === 'failed' || l.status === 'done', 90000);
  out.push(T.ok('S5: task 1 passes its checks, task 2 fails them, task 3 waits', l && window.__st(l) === 'failed done,failed,pending', window.__st(l)));
  out.push(T.ok('S5: the passed checks are recorded', l && l.tasks[0].checks && l.tasks[0].checks.passed === true, JSON.stringify(l && l.tasks[0].checks)));
  out.push(T.ok('S5: the failure names the check', l && /project checks failed: no stray file/.test(l.tasks[1].error || ''), l && l.tasks[1].error));
  await I('projects:update', { id: A, patch: { settings: { checks: [], checksAuto: false } } });
  await I('tasks:clear', { projectId: A, which: 'all' });
  out.push(T.health('S5'));
  return out.join('\n');
})()
// ---
(async () => {
  // S6: One chat mode while the person writes in the list's chat.
  const out = [], A = window.__A, I = window.__I;
  await I('tasks:setMode', { projectId: A, mode: 'single' });
  for (let i = 1; i <= 3; i++) await window.__add(A, `One chat ${i}`, `Part ${i}. [think:600]`);
  await window.__start(A);
  let l = await window.__wait(A, l => l.tasks[0].status === 'done' && !!l.chatKey, 30000);
  out.push(T.ok('S6: task 1 made the list chat', !!l && /\.jsonl$/.test(l.chatKey || ''), l && l.chatKey));
  await I('tasks:pause', { projectId: A, pause: true });
  // Task 2 starts the moment task 1 ends. If zot was still starting when Pause came, task 2 runs to its end; if zot
  // was already running, Pause froze it and the list chat stays busy. Then the person lets just that run go on with
  // the chat's own Pause button (run:pause). Either way the list stays paused and task 3 must not start.
  let s = {}, how = 'ended on its own';
  for (const t0 = Date.now(); Date.now() - t0 < 20000; await T.sleep(150)) {
    const cur = await window.__get(A), t = cur.tasks.find(x => x.status === 'running');
    const r = t && (await window.__runs()).find(x => x.runId === t.runId);
    s = { t, frozen: !!(r && r.paused) };
    if (!t || s.frozen) break;
  }
  if (s.t && s.frozen) { how = 'was frozen, went on from its chat'; await T.sleep(800); await I('run:pause', { runId: s.t.runId, chatKey: s.t.chatKey, pause: false }); }
  const held = await window.__wait(A, l => !l.tasks.some(t => t.status === 'running'), 20000);
  await T.sleep(400);
  const still = await window.__get(A);
  out.push(T.ok('S6: after Pause the running task ends and no new task starts', !!held && window.__st(still) === 'paused done,done,pending', how + ': ' + window.__st(still)));
  const chat = (await window.__get(A)).chatKey;
  const mine = await I('run:start', { chatKey: chat, sessionPath: chat, prompt: 'A question of my own [think:3000]', cwd: window.__folder, ...window.__M });
  out.push(T.ok('S6: the person writes in the list chat', mine && mine.ok, mine && mine.error));
  await T.sleep(400);
  await I('tasks:pause', { projectId: A, pause: false });
  await T.sleep(600);
  const w = await window.__get(A);
  out.push(T.ok('S6: the list waits while the person\'s message is answered', w.status === 'waiting' && !w.tasks.some(t => t.status === 'running'), window.__st(w)));
  l = await window.__wait(A, l => l.status === 'done', 40000);
  out.push(T.ok('S6: then it goes on and finishes', !!l, window.__st(l || await window.__get(A))));
  out.push(T.ok('S6: all three tasks used the one chat', l && l.tasks.every(t => t.chatKey === l.chatKey), l && JSON.stringify(l.tasks.map(t => (t.chatKey || '').slice(-12)))));
  await window.__idle();
  await I('tasks:clear', { projectId: A, which: 'all' });
  await I('tasks:setMode', { projectId: A, mode: 'separate' });
  out.push(T.health('S6'));
  return out.join('\n');
})()
// ---
(async () => {
  // S7: three projects against the limit of 6 runs.
  const out = [], B = window.__B, C = window.__C, I = window.__I;
  const own = [];
  for (let i = 0; i < 5; i++) own.push(await I('run:start', { chatKey: 'new:own' + i + Date.now(), prompt: `My own chat ${i} [think:15000]`, cwd: window.__folder, ...window.__M }));
  out.push(T.ok('S7: five chats of the person run', own.every(r => r.ok), own.map(r => r.error).join('|')));
  for (const p of [B, C]) for (let i = 1; i <= 2; i++) await window.__add(p, `Limit ${i}`, `x [think:3000]`);
  await window.__start(B); await window.__start(C);
  await T.sleep(1500);
  const b = await window.__get(B), c = await window.__get(C);
  T.ownLeft = (await window.__runs()).length;
  out.push(T.ok('S7: one list takes the 6th place, the other waits', [b.status, c.status].sort().join(',') === 'running,waiting', b.status + ' ' + c.status + ' runs=' + T.ownLeft));
  let max = 0;
  const end = Date.now() + 120000;
  let bd, cd;
  while (Date.now() < end) { max = Math.max(max, (await window.__runs()).length); bd = await window.__get(B); cd = await window.__get(C); if (bd.status === 'done' && cd.status === 'done') break; await T.sleep(150); }
  out.push(T.ok('S7: both lists finish', bd.status === 'done' && cd.status === 'done', window.__st(bd) + ' / ' + window.__st(cd)));
  out.push(T.ok('S7: never more than 6 runs', max <= 6, 'max ' + max));
  await window.__idle(30000);
  out.push(T.health('S7'));
  return out.join('\n');
})()
// ---
(async () => {
  // S8: Plan with AI edge cases.
  const out = [], A = window.__A, I = window.__I;
  const plan = async (prompt) => { const r = await I('tasks:plan', { projectId: A, prompt, ...window.__M }); const l = await window.__wait(A, l => l.plan && l.plan.runId === r.runId && l.plan.status !== 'running', 30000); await window.__idle(15000); return { r, l }; };
  let p = await plan('[plan:12] twelve');
  out.push(T.ok('S8: 12 planned tasks arrive', p.l && p.l.plan.status === 'ready' && p.l.tasks.length === 12 && p.l.plan.count === 12, p.l && p.l.plan.status + ' n=' + p.l.tasks.length));
  out.push(T.ok('S8: nothing runs after the plan', p.l && p.l.status === 'idle' && !(await window.__runs()).length));
  await I('tasks:clear', { projectId: A, which: 'all' });
  p = await plan('[plan:60] sixty');
  out.push(T.ok('S8: a plan of 60 is cut to the limit of 50', p.l && p.l.tasks.length === 50 && p.l.plan.count === 50, p.l && 'n=' + p.l.tasks.length + ' count=' + p.l.plan.count));
  await I('tasks:clear', { projectId: A, which: 'all' });
  p = await plan('[plan] [plantwice] twice');
  out.push(T.ok('S8: a second propose_tasks is refused', p.l && p.l.tasks.length === 3 && !p.l.tasks.some(t => t.title === 'Sneaked in'), p.l && p.l.tasks.map(t => t.title).join(',')));
  await I('tasks:clear', { projectId: A, which: 'all' });
  // While zot plans: a second plan, Start and Clear all are refused.
  await window.__add(A, 'Written 1', 'a [think:100]');
  await window.__add(A, 'Written 2', 'b [think:100]');
  const r1 = await I('tasks:plan', { projectId: A, prompt: '[plan] [planwait:3000] slow plan', ...window.__M });
  await T.sleep(300);
  const r2 = await I('tasks:plan', { projectId: A, prompt: '[plan] another', ...window.__M });
  const r3 = await window.__start(A);
  const r4 = await I('tasks:clear', { projectId: A, which: 'all' });
  out.push(T.ok('S8: while zot plans, a second plan, Start and Clear all are refused', r1.ok && !r2.ok && !r3.ok && !r4.ok, [r2.error, r3.error, r4.error].join(' | ')));
  const l = await window.__wait(A, l => l.plan && l.plan.status !== 'running', 30000);
  out.push(T.ok('S8: the plan is added after the written tasks', l && l.tasks.map(t => t.title).join(',') === 'Written 1,Written 2,Plan task 1,Plan task 2,Plan task 3', l && l.tasks.map(t => t.title).join(',')));
  await window.__idle(15000);
  // Planning while the list runs is refused.
  await window.__start(A);
  await window.__wait(A, l => l.status === 'running', 5000);
  const r5 = await I('tasks:plan', { projectId: A, prompt: '[plan] during', ...window.__M });
  out.push(T.ok('S8: planning while the list runs is refused', !r5.ok, r5.error));
  await window.__wait(A, l => l.status === 'done', 40000);
  // Stop a plan.
  await I('tasks:clear', { projectId: A, which: 'all' });
  const r6 = await I('tasks:plan', { projectId: A, prompt: '[plan] [planwait:5000] to be stopped', ...window.__M });
  await T.sleep(1200);
  const s6 = await I('run:stop', { runId: r6.runId, chatKey: r6.chatKey });
  const l6 = await window.__wait(A, l => l.plan && l.plan.status !== 'running', 20000);
  out.push(T.ok('S8: a stopped plan says so and adds nothing', s6 && s6.ok && l6 && l6.plan.status === 'failed' && /stopped/i.test(l6.plan.error) && l6.tasks.length === 0, l6 && l6.plan.status + ' ' + l6.plan.error));
  // A failing plan.
  p = await plan('[fail] broken plan');
  out.push(T.ok('S8: a failing plan names the problem', p.l && p.l.plan.status === 'failed' && /exit code 1|401/.test(p.l.plan.error), p.l && p.l.plan.error));
  // The plan chat is in the sidebar and can be opened while the plan state shows in the panel.
  await window.__expand('work-a17-tasks-stress');
  out.push(T.ok('S8: plan chats are in the sidebar', /Plan: \[plan:12\] twelve/.test(T.q('.side').textContent)));
  await I('tasks:clear', { projectId: A, which: 'all' });
  out.push(T.health('S8'));
  return out.join('\n');
})()
// ---
(async () => {
  // S9: long and unusual text.
  const out = [], A = window.__A, I = window.__I;
  const odd = 'Čćžšđ "quotes" <b>tags</b> 🚀 \\ back\\slash `code` & ampersand';
  const big = 'x'.repeat(20000);
  const a1 = await I('tasks:add', { projectId: A, title: odd, prompt: 'Unicode ' + odd + ' [think:100]' });
  const a2 = await I('tasks:add', { projectId: A, title: 'Big prompt', prompt: big });
  const a3 = await I('tasks:add', { projectId: A, title: 'T'.repeat(300), prompt: 'y'.repeat(25000) });
  const a4 = await I('tasks:add', { projectId: A, title: '   ', prompt: '   ' });
  const a5 = await I('tasks:add', { projectId: A, title: 'No prompt', prompt: '' });
  const l = await window.__get(A);
  out.push(T.ok('S9: odd characters are kept as written', a1.ok && l.tasks[0].title === odd, l.tasks[0] && l.tasks[0].title));
  out.push(T.ok('S9: a 20000 character prompt is kept', a2.ok && l.tasks[1].prompt.length === 20000));
  out.push(T.ok('S9: longer text is cut (title 200, prompt 20000)', a3.ok && l.tasks[2].title.length === 200 && l.tasks[2].prompt.length === 20000, a3.ok && l.tasks[2].title.length + '/' + l.tasks[2].prompt.length));
  out.push(T.ok('S9: an empty task is refused, a title alone is its own prompt', !a4.ok && a5.ok && l.tasks[3].prompt === 'No prompt', a4.error + ' | ' + (l.tasks[3] && l.tasks[3].prompt)));
  const bad = await Promise.all([
    I('tasks:add', { projectId: 'nope', title: 'x', prompt: 'y' }), I('tasks:add', { projectId: A, title: { x: 1 }, prompt: ['a'] }),
    I('tasks:move', { projectId: A, id: l.tasks[0].id, to: 'top' }), I('tasks:setMode', { projectId: A, mode: 'parallel' }),
    I('tasks:update', { projectId: A, id: 'missing', patch: {} }), I('tasks:start', { projectId: A, model: 'bad model; rm -rf' }),
  ]);
  out.push(T.ok('S9: wrong input is refused without a crash', bad.every(r => r && r.ok === false), bad.map(r => r && r.error).join(' | ')));
  await window.__start(A);
  const d = await window.__wait(A, l => l.status === 'done' || l.status === 'failed', 60000);
  out.push(T.ok('S9: the odd and big tasks run', d && d.status === 'done', window.__st(d)));
  await I('tasks:clear', { projectId: A, which: 'all' });
  out.push(T.health('S9'));
  return out.join('\n');
})()
// ---
(async () => {
  // S10: reload the window while a list runs.
  const out = [], A = window.__A;
  for (let i = 1; i <= 3; i++) await window.__add(A, `Across reload ${i}`, `r ${i} [think:1500]`);
  await window.__start(A);
  await window.__wait(A, l => l.tasks[0].status === 'running', 10000);
  localStorage.setItem('a17.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  localStorage.setItem('a17.ids', JSON.stringify({ A: window.__A, B: window.__B, C: window.__C, D: window.__D, M: window.__M, folder: window.__folder }));
  out.push(T.ok('S10: the list runs before the reload', true));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  const out = [];
  try { const c = JSON.parse(localStorage.getItem('a17.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* counted from here */ }
  const ids = JSON.parse(localStorage.getItem('a17.ids') || '{}');
  const I = (ch, p) => window.zot.invoke(ch, p);
  await T.until(() => T.q('.side'), 15000);
  const get = async () => (await I('tasks:get', { projectId: ids.A })).list;
  let l; const t0 = Date.now();
  while (Date.now() - t0 < 40000) { l = await get(); if (l.status === 'done') break; await T.sleep(200); }
  out.push(T.ok('S10: the list went on during the reload and finished', l.status === 'done' && l.tasks.every(t => t.status === 'done'), l.status + ' ' + l.tasks.map(t => t.status).join(',')));
  // The panel shows it.
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a17-tasks-stress'));
  await T.until(newIn, 8000);
  T.click(newIn());
  const btn = await T.until(() => T.q('[data-testid=tasks-button]'), 8000);
  if (btn) T.click(btn);
  const panel = await T.until(() => T.q('[data-testid=tasks-panel]'), 5000);
  await T.sleep(500);
  out.push(T.ok('S10: the panel opens after the reload and shows the finished list', !!panel && panel.dataset.listStatus === 'done' && T.qa('[data-testid=task-row]').length === 3, panel ? panel.dataset.listStatus + ' rows=' + T.qa('[data-testid=task-row]').length : 'no panel'));
  // S12: zot swaps a model it does not know: a toast, a note on the task and on the plan, the list still finishes.
  await I('tasks:clear', { projectId: ids.A, which: 'all' });
  await I('tasks:add', { projectId: ids.A, title: 'Swapped model', prompt: 'hello [swapmodel] [think:300]' });
  await I('tasks:add', { projectId: ids.A, title: 'After the swap', prompt: 'hello [think:100]' });
  await I('tasks:start', { projectId: ids.A, ...ids.M });
  const toastSeen = await T.until(() => T.qa('.toast').find(x => /does not know the model .* and used claude-sonnet-5-5 instead/.test(x.textContent)), 20000);
  out.push(T.ok('S12: a model swap shows a toast', !!toastSeen, T.qa('.toast').map(x => x.textContent).join(' | ').slice(0, 300)));
  let sl; const t1 = Date.now();
  while (Date.now() - t1 < 30000) { sl = (await I('tasks:get', { projectId: ids.A })).list; if (sl.status === 'done') break; await T.sleep(200); }
  out.push(T.ok('S12: the list still finishes', sl.status === 'done', sl.status));
  const warn = await T.until(() => T.qa('[data-testid=task-warning]'), 5000);
  out.push(T.ok('S12: the note is on that task only', warn && warn.length === 1 && /claude-sonnet-5-5/.test(warn[0].textContent) && /Swapped model/.test(warn[0].closest('[data-testid=task-row]').textContent), warn ? warn.map(w => w.textContent).join(' | ') : 'none'));
  await I('tasks:clear', { projectId: ids.A, which: 'all' });
  await I('tasks:plan', { projectId: ids.A, prompt: '[plan] [swapmodel] plan with a swap', ...ids.M });
  const pw = await T.until(() => T.q('[data-testid=tasks-plan-warning]'), 20000);
  out.push(T.ok('S12: a plan run notes the swap too', !!pw && /claude-sonnet-5-5/.test(pw.textContent), pw ? pw.textContent : 'none'));
  for (let i = 0; i < 60 && ((await I('run:list', {})).runs || []).length; i++) await T.sleep(200);
  await I('tasks:clear', { projectId: ids.A, which: 'all' });
  // S11: a removed project. Its list is gone with it and nothing crashes.
  await I('tasks:add', { projectId: ids.D, title: 'Orphan', prompt: 'x' });
  const rm = await I('projects:remove', { id: ids.D });
  out.push(T.ok('S11: a project with a waiting list can be removed', rm && rm.ok, rm && rm.error));
  const g = await I('tasks:get', { projectId: ids.D });
  const s = await I('tasks:start', { projectId: ids.D, ...ids.M });
  out.push(T.ok('S11: its list cannot be used any more', !g.ok && !s.ok, [g.error, s.error].join(' | ')));
  const again = await I('projects:create', { mode: 'existing', path: ids.folder + '\\proj-d', git: false });
  const l2 = again && again.ok ? (await I('tasks:get', { projectId: again.project.id })).list : null;
  out.push(T.ok('S11: added again, the project starts with an empty list', !!l2 && l2.tasks.length === 0, l2 ? 'n=' + l2.tasks.length : JSON.stringify(again).slice(0, 160)));
  await T.sleep(1000);
  out.push(T.ok('nothing runs at the end', ((await I('run:list', {})).runs || []).length === 0));
  out.push(T.health('end'));
  return out.join('\n') + '\n' + T.sum();
})()
