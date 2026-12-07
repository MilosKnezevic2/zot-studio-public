// a16: task lists in a running window. Tasks written by hand run one after another; a failing task stops the list and
// Retry / Skip and continue work; Plan with AI fills the list from the plan run (scripted zot [plan]) and nothing runs
// before Start; a plan without tasks says so; Skip, Pause and Stop on a running task; the list is still there after
// the window reloads and nothing runs by itself. Throwaway profile and folder, the scripted stand-in for zot.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), JSON.stringify(add).slice(0, 200)));
  window.__p = add.project;
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a16-tasks'));
  await T.until(newIn, 8000);
  T.click(newIn());
  await T.until(() => /work-a16-tasks/.test((T.q('.newchat') || {}).textContent || ''), 5000);
  await T.until(() => T.q('.composer textarea') && !T.q('.composer textarea').disabled, 8000);
  const btn = await T.until(() => T.q('[data-testid=tasks-button]'), 5000);
  out.push(T.ok('the Tasks button is in the panel bar', !!btn));
  T.click(btn);
  out.push(T.ok('the Tasks panel opens', !!(await T.until(() => T.q('[data-testid=tasks-panel]'), 5000))));
  out.push(T.ok('an empty list says how to start', /No tasks yet/.test(T.q('[data-testid=tasks-panel]').textContent)));
  // The model list must be loaded before Start can be used.
  await T.until(() => /claude-test-1|gemini-test/.test(T.q('[data-testid=tasks-panel]').textContent), 10000);
  window.__status = () => (T.q('[data-testid=tasks-panel]') || {}).dataset ? T.q('[data-testid=tasks-panel]').dataset.listStatus : '';
  window.__rows = () => T.qa('[data-testid=task-row]').map(r => r.dataset.status);
  window.__titles = () => T.qa('[data-testid=task-title]').map(r => r.textContent.replace(/^\d+\.\s*/, '').trim());
  window.__addTask = async (title, prompt) => {
    T.click('[data-testid=task-add]');
    await T.until(() => T.q('[data-testid=task-add-prompt]'), 3000);
    T.type('[data-testid=task-add-title]', title); T.type('[data-testid=task-add-prompt]', prompt);
    await T.sleep(80);
    const n = T.qa('[data-testid=task-row]').length;
    T.click('[data-testid=task-add-save]');
    return T.until(() => T.qa('[data-testid=task-row]').length === n + 1, 4000);
  };
  out.push(T.health('setup'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  await window.__addTask('First step', 'Say hello for the first task.');
  await window.__addTask('Second step', 'Say hello for the second task.');
  await window.__addTask('Third step', 'This one breaks [fail]');
  out.push(T.ok('three tasks written by hand', JSON.stringify(window.__titles()) === JSON.stringify(['First step', 'Second step', 'Third step']), window.__titles().join(',')));
  out.push(T.ok('nothing runs before Start', (await window.zot.invoke('run:list', {})).runs.length === 0 && window.__status() === 'idle', window.__status()));
  T.click('[data-testid=tasks-start]');
  const seenRunning = await T.until(() => window.__rows()[0] === 'running' || window.__rows()[0] === 'done', 8000);
  out.push(T.ok('Start runs the first task', !!seenRunning, window.__rows().join(',')));
  const stopped = await T.until(() => window.__status() === 'failed', 40000);
  out.push(T.ok('the failing task stops the list', !!stopped, window.__status() + ' ' + window.__rows().join(',')));
  out.push(T.ok('tasks 1 and 2 done, 3 failed, in that order', window.__rows().join(',') === 'done,done,failed', window.__rows().join(',')));
  const fail = T.q('[data-testid=tasks-failure]');
  out.push(T.ok('the list asks what to do', !!fail && /Task 3 failed/.test(fail.textContent) && /401 unauthorized/.test(fail.textContent), fail ? fail.textContent.slice(0, 200) : 'no box'));
  out.push(T.ok('the strip above the message box says it too', /Task 3 failed/.test((T.q('[data-testid=task-strip]') || {}).textContent || ''), ''));
  out.push(T.ok('the task chats are in the sidebar', /Task 1\/3: First step/.test(T.q('.side').textContent) && /Task 2\/3: Second step/.test(T.q('.side').textContent), ''));
  // Fix the task, then Retry.
  T.click(T.qa('[data-testid=task-title]')[2]);
  await T.until(() => T.q('[data-testid=task-edit-prompt]'), 3000);
  T.type('[data-testid=task-edit-prompt]', 'This one works now.');
  await T.sleep(80);
  T.click('[data-testid=task-save]');
  await T.until(() => !T.q('[data-testid=task-edit-prompt]'), 3000);
  T.click('[data-testid=tasks-retry]');
  const all = await T.until(() => window.__status() === 'done', 30000);
  out.push(T.ok('Retry runs the fixed task and the list finishes', !!all && window.__rows().join(',') === 'done,done,done', window.__status() + ' ' + window.__rows().join(',')));
  out.push(T.ok('no strip when the list is done', !T.q('[data-testid=task-strip]')));
  out.push(T.health('manual list'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.click(T.text('.tasks-panel button', 'Clear finished'));
  await T.until(() => window.__rows().length === 0, 3000);
  T.type('[data-testid=tasks-plan-input]', '[plan] Make a contact page');
  await T.sleep(80);
  T.click('[data-testid=tasks-plan]');
  const ready = await T.until(() => { const s = T.q('[data-testid=tasks-plan-state]'); return s && s.dataset.state === 'ready'; }, 30000);
  out.push(T.ok('Plan with AI fills the list', !!ready && window.__rows().join(',') === 'pending,pending,pending', window.__rows().join(',') + ' ' + ((T.q('[data-testid=tasks-plan-state]') || {}).textContent || '')));
  // The plan is ready as soon as propose_tasks arrives; the plan run itself ends a moment later.
  let left = -1;
  for (let i = 0; i < 100 && left !== 0; i++) { left = (await window.zot.invoke('run:list', {})).runs.length; if (left) await T.sleep(150); }
  await T.sleep(300);
  out.push(T.ok('the planned tasks wait for the person', window.__status() === 'idle' && (await window.zot.invoke('run:list', {})).runs.length === 0, window.__status() + ' runs=' + left));
  return out.join('\n');
})()
// ---
(async () => { await T.sleep(600); return 'shot:tools/tests/out/a16-plan.png'; })()
// ---
(async () => {
  const out = [];
  out.push(T.ok('the plan chat is in the sidebar', /Plan: \[plan\] Make a contact page/.test(T.q('.side').textContent), ''));
  // Edit the first title, remove the second.
  T.click(T.qa('[data-testid=task-title]')[0]);
  await T.until(() => T.q('[data-testid=task-edit-title]'), 3000);
  T.type('[data-testid=task-edit-title]', 'Contact form');
  await T.sleep(80);
  T.click('[data-testid=task-save]');
  await T.until(() => window.__titles()[0] === 'Contact form', 3000);
  T.click(T.qa('[data-testid=task-remove]')[1]);
  await T.until(() => window.__rows().length === 2, 3000);
  out.push(T.ok('the person edits and removes planned tasks', JSON.stringify(window.__titles()) === JSON.stringify(['Contact form', 'Plan task 3']), window.__titles().join(',')));
  T.click('[data-testid=tasks-start]');
  const done = await T.until(() => window.__status() === 'done', 30000);
  out.push(T.ok('the confirmed plan runs to the end', !!done && window.__rows().join(',') === 'done,done', window.__status() + ' ' + window.__rows().join(',')));
  // A plan run that does not propose anything.
  T.type('[data-testid=tasks-plan-input]', 'Nothing to propose here');
  await T.sleep(80);
  T.click('[data-testid=tasks-plan]');
  const failed = await T.until(() => { const s = T.q('[data-testid=tasks-plan-state]'); return s && s.dataset.state === 'failed' ? s : null; }, 30000);
  out.push(T.ok('a plan without tasks says so', !!failed && /did not return a task list/.test(failed.textContent), failed ? failed.textContent : ''));
  out.push(T.health('plan'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.click(T.text('.tasks-panel button', 'Clear finished'));
  await T.until(() => window.__rows().length === 0, 3000);
  await window.__addTask('Long one', 'Write a lot [slow]');
  await window.__addTask('Short one', 'Say hello.');
  T.click('[data-testid=tasks-start]');
  await T.until(() => window.__rows()[0] === 'running', 8000);
  const strip = await T.until(() => T.q('[data-testid=task-strip]'), 4000);
  out.push(T.ok('the strip shows the running task', !!strip && /Task 1 of 2: Long one/.test(strip.textContent), strip ? strip.textContent : ''));
  await T.sleep(800);
  T.click('[data-testid=tasks-pause]');
  const paused = await T.until(() => window.__status() === 'paused', 15000);
  out.push(T.ok('Pause holds the list', !!paused, window.__status()));
  // Freezing the process tree takes PowerShell a moment.
  let r1 = [];
  for (let i = 0; i < 60; i++) { r1 = (await window.zot.invoke('run:list', {})).runs; if (r1.length === 1 && r1[0].paused) break; await T.sleep(250); }
  out.push(T.ok('and freezes zot', r1.length === 1 && r1[0].paused === true, JSON.stringify(r1.map(r => r.paused))));
  T.click('[data-testid=tasks-resume]');
  await T.until(() => window.__status() === 'running', 15000);
  T.click('[data-testid=tasks-skip]');
  const after = await T.until(() => window.__status() === 'done', 30000);
  out.push(T.ok('Skip ends the running task and the next one runs', !!after && window.__rows().join(',') === 'skipped,done', window.__status() + ' ' + window.__rows().join(',')));
  // Stop: the task is failed ("stopped"), the list waits.
  await window.__addTask('Another long one', 'Write more [slow]');
  T.click('[data-testid=tasks-start]');
  await T.until(() => window.__rows()[2] === 'running', 8000);
  await T.sleep(500);
  T.click('[data-testid=tasks-stop]');
  const st = await T.until(() => window.__status() === 'stopped' && window.__rows()[2] === 'failed', 15000);
  out.push(T.ok('Stop stops zot and the list', !!st && (await window.zot.invoke('run:list', {})).runs.length === 0, window.__status() + ' ' + window.__rows().join(',')));
  out.push(T.ok('the stopped task says why', /was stopped/.test((T.q('[data-testid=tasks-failure]') || {}).textContent || ''), ''));
  T.click('[data-testid=tasks-skip-failed]');
  await T.until(() => window.__rows()[2] === 'skipped', 5000);
  out.push(T.ok('Skip and continue after a stop', window.__rows().join(',') === 'skipped,done,skipped', window.__rows().join(',')));
  out.push(T.health('controls'));
  // The counts survive the reload, so the last SUMMARY covers the whole file.
  localStorage.setItem('a16.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  const out = [];
  try { const c = JSON.parse(localStorage.getItem('a16.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* counted from here */ }
  await T.until(() => T.q('.side'), 15000);
  const r = await window.zot.invoke('tasks:get', { projectId: (await window.zot.invoke('projects:list', {})).projects.find(p => /work-a16-tasks/.test(p.path)).id });
  out.push(T.ok('the list is still there after a reload', r.ok && r.list.tasks.map(t => t.status).join(',') === 'skipped,done,skipped', JSON.stringify(r.list && r.list.tasks.map(t => t.status))));
  await T.sleep(1500);
  out.push(T.ok('nothing runs by itself', (await window.zot.invoke('run:list', {})).runs.length === 0));
  out.push(T.health('after reload'));
  return out.join('\n') + '\n' + T.sum();
})()
