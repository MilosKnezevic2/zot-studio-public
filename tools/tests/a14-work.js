// a14: Pause and Resume, the cost warning (zot keeps working), the prompt library in the composer, the project's own
// checks and the AI tester after a task, and the project's default model. Throwaway profile and folders (app-bg.bat),
// the scripted stand-in for zot. Nothing real is touched, no tokens are spent.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  window.__p = add.project;
  // Project settings: default model Gemini, a task budget of $1, two checks (one passes, one fails), tester focus.
  const set = await window.zot.invoke('projects:update', { id: add.project.id, patch: { settings: {
    provider: 'google', model: 'gemini-test-flash', budgetTask: 1,
    checks: [{ name: 'Node is there', cmd: 'node --version' }, { name: 'Unit tests', cmd: 'node -e "console.log(1 + 1); console.error(String.fromCharCode(70,65,73,76) + 32); process.exit(3)"' }],
    reviewFocus: ['security', 'database'],
  } } });
  out.push(T.ok('setup: project settings saved', !!(set && set.ok), JSON.stringify(set).slice(0, 200)));
  const bad = await window.zot.invoke('projects:update', { id: add.project.id, patch: { settings: { maxSteps: -4, nope: 1 } } });
  out.push(T.ok('a wrong project setting is refused', bad && bad.ok === false, JSON.stringify(bad)));
  await window.zot.invoke('cfg:studioSet', { patch: { prompts: [{ id: 'p1', name: 'Landing page', text: 'Build a landing page for {client} in {city}.' }] } });
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a14-work'));
  await T.until(newIn, 8000); T.click(newIn());
  await T.sleep(1500);
  out.push(T.ok('a new chat in the project starts on the project model', /Gemini Test Flash/.test((T.q('.composer') || {}).textContent || ''), (T.q('.composer .cchip') || {}).textContent));
  // Prompt library: pick the prompt, fill both blanks, it lands in the message box.
  T.click(T.qa('.composer .ibtn').find(b => b.title === 'Prompt library'));
  const item = await T.until(() => T.qa('.pp-item').find(i => /Landing page/.test(i.textContent)), 4000);
  out.push(T.ok('the prompt library lists the saved prompt with its blanks', !!item && /2 blanks/.test(item.textContent), item ? item.textContent : ''));
  if (item) item.click();
  const ins = await T.until(() => T.qa('.pp-form input').length === 2 && T.qa('.pp-form input'), 3000);
  if (ins) { T.type(ins[0], 'Stolarija Hrast'); T.type(ins[1], 'Valjevo'); }
  T.click(T.text('.pp-form .btn', 'Put in the message'));
  await T.sleep(300);
  const ta = T.q('.composer textarea');
  out.push(T.ok('the blanks are filled into the message', ta && ta.value === 'Build a landing page for Stolarija Hrast in Valjevo.', ta && ta.value));
  T.type(ta, '');
  out.push(T.health('setup and prompts'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Pause: a run that streams for 8 s is paused for 3 s; nothing arrives meanwhile, then it goes on and finishes.
  const ta = T.q('.composer textarea');
  T.type(ta, 'Stream for a while [stream:8000:tick]'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  const pb = await T.until(() => T.q('.send.pause'), 6000);
  out.push(T.ok('a running task has a Pause button', !!pb, ''));
  await T.until(() => (T.qa('.amsg').pop() || {}).textContent && /tick-3/.test(T.qa('.amsg').pop().textContent), 8000);
  T.click(T.q('.send.pause'));
  const paused = await T.until(() => T.q('.send.pause.on') && T.q('.live-chip.paused'), 8000);
  out.push(T.ok('after Pause the header says Paused and the button turns into Resume', !!paused, (T.q('.hdr-tools') || {}).textContent));
  await T.sleep(1000);
  // only what zot streamed counts: the elapsed time in the same row keeps counting (9s -> 10s adds a character)
  const streamed = () => [...T.qa('.amsg').pop().querySelectorAll('.prose')].reduce((n, p) => n + p.textContent.length, 0);
  const lenA = streamed();
  await T.sleep(3000);
  const lenB = streamed();
  out.push(T.ok('while paused nothing new arrives', lenA === lenB, `${lenA} -> ${lenB}`));
  const runs = (await window.zot.invoke('run:list', {})).runs;
  out.push(T.ok('the run is still alive and marked paused', runs.length === 1 && runs[0].paused === true, JSON.stringify(runs.map(r => r.paused))));
  T.click(T.q('.send.pause'));
  await T.until(() => !T.q('.send.pause.on'), 8000);
  await T.sleep(1500);
  const lenC = streamed();
  out.push(T.ok('after Resume it goes on from where it was', lenC > lenB, `${lenB} -> ${lenC}`));
  await T.until(() => !T.q('.send.stop'), 20000);
  const txt = (T.qa('.amsg').pop() || {}).textContent;
  const nums = [...txt.matchAll(/tick-(\d+)/g)].map(m => +m[1]);
  out.push(T.ok('it finished, with no gap and no repeat in what it streamed', nums.length > 5 && nums.every((n, i) => n === i), `${nums.length} pieces`));
  out.push(T.ok('only one user message (nothing was sent again)', T.qa('.umsg').length === 1, T.qa('.umsg').length));
  // Pause then Stop: a paused run can still be stopped.
  T.type(T.q('.composer textarea'), 'Stream again [stream:8000:tock]'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => T.q('.send.pause'), 6000);
  await T.sleep(1200);
  T.click(T.q('.send.pause'));
  await T.until(() => T.q('.send.pause.on'), 8000);
  T.click(T.q('.send.stop'));
  const gone = await T.until(() => !T.q('.send.stop'), 10000);
  out.push(T.ok('a paused task can be stopped', !!gone && (await window.zot.invoke('run:list', {})).runs.length === 0, ''));
  out.push(T.health('pause'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  window.__toasts = [];
  // The project's task budget is $1; this task costs $3: a warning, and zot keeps going to the end.
  const ta = T.q('.composer textarea');
  T.type(ta, 'An expensive task [cost:3] [costwait:1500]'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  const warn = await T.until(() => T.qa('.toast, .toasts > *').find(t => /over your limit of \$1\.00/.test(t.textContent)), 8000);
  out.push(T.ok('a cost warning appears while the task runs', !!warn, T.qa('.toast, .toasts > *').map(t => t.textContent).join(' | ')));
  out.push(T.ok('the warning says zot keeps working', !!warn && /keeps working/.test(warn.textContent), ''));
  const done = await T.until(() => !T.q('.send.stop') && /Fake answer to: An expensive task/.test((T.qa('.amsg').pop() || {}).textContent || ''), 10000);
  out.push(T.ok('zot was not stopped: it finished its answer', !!done, ''));
  out.push(T.health('budget'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Checks and tester, run by hand from the card under the answer.
  const card = await T.until(() => T.qa('.qcard').find(c => /AI tester/.test(c.textContent)), 5000);
  out.push(T.ok('the card under the answer offers project checks and the AI tester', !!card && /Project checks/.test(card.textContent), card ? card.textContent.slice(0, 160) : ''));
  T.click(T.qa('.qrow').find(b => /Project checks/.test(b.textContent)));
  const runBtn = await T.until(() => T.text('.q-detail .btn', 'Run the checks'), 4000);
  out.push(T.ok('before the first run the button says "Run the checks"', !!runBtn, T.qa('.q-detail .btn').map(b => b.textContent).join(' | ')));
  T.click(runBtn);
  const cdone = await T.until(() => T.qa('.qrow').find(b => /Project checks/.test(b.textContent) && /1 of 2 passed/.test(b.textContent)), 20000);
  out.push(T.ok('the checks ran: one passed, one failed', !!cdone, (T.qa('.qrow').find(b => /Project checks/.test(b.textContent)) || {}).textContent));
  const pre = T.qa('.q-detail pre').map(p => p.textContent).join('\n');
  out.push(T.ok('the failed check shows its output', /FAIL32/.test(pre), pre.slice(0, 120)));
  const fix = T.qa('.q-detail .btn').find(b => /Ask zot to fix/.test(b.textContent));
  out.push(T.ok('a failed check offers "Ask zot to fix"', !!fix, ''));
  if (fix) fix.click();
  await T.sleep(400);
  const box = T.q('.composer textarea');
  out.push(T.ok('"Ask zot to fix" puts the command and its output in the message', !!box && /Unit tests/.test(box.value) && /FAIL32/.test(box.value) && /exit 3/.test(box.value), box ? box.value.slice(0, 160) : ''));
  T.type(box, '');
  // The tester.
  T.click(T.qa('.qrow').find(b => /AI tester/.test(b.textContent)));
  const rdone = await T.until(() => T.qa('.qrow').find(b => /AI tester/.test(b.textContent) && /1 high/.test(b.textContent)), 25000);
  out.push(T.ok('the tester ran and its verdict is read', !!rdone, (T.qa('.qrow').find(b => /AI tester/.test(b.textContent)) || {}).textContent));
  const det = (T.qa('.q-detail').pop() || {}).textContent || '';
  out.push(T.ok('its findings are listed, most severe first', /high.*form posts without a CSRF token[\s\S]*medium[\s\S]*low/i.test(det), det.slice(0, 200)));
  const rep = (T.q('.tester-report') || {}).textContent || '';
  out.push(T.ok('the tester had no write or edit tool', /TOOLS read,glob,bash/.test(rep) && !/write|edit/.test((/TOOLS (\S+)/.exec(rep) || [])[1] || 'x'), (/TOOLS \S+/.exec(rep) || [''])[0]));
  out.push(T.ok('the focus areas of the project reached the tester brief', /FOCUS Database:\|Security: OWASP/.test(rep), (/FOCUS \S+/.exec(rep) || [''])[0]));
  const fix2 = T.qa('.q-detail .btn').find(b => /Ask zot to fix/.test(b.textContent) && b.closest('.qcard') && /AI tester/.test(b.closest('.qcard').textContent));
  if (fix2) fix2.click();
  await T.sleep(400);
  out.push(T.ok('"Ask zot to fix" hands the findings to zot', /\[high\] security: form posts without a CSRF token/.test((T.q('.composer textarea') || {}).value || ''), ''));
  T.type(T.q('.composer textarea'), '');
  out.push(T.health('checks and tester'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Automatic after the next task, when the project asks for it.
  await window.zot.invoke('projects:update', { id: window.__p.id, patch: { settings: { checksAuto: true, review: true } } });
  await T.sleep(500);
  T.type(T.q('.composer textarea'), 'One more small task'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => !T.q('.send.stop') && /Fake answer to: One more small task/.test((T.qa('.amsg').pop() || {}).textContent || ''), 15000);
  const auto = await T.until(() => T.qa('.qrow').find(b => /Project checks/.test(b.textContent) && /(Running|of 2 passed)/.test(b.textContent)) && T.qa('.qrow').find(b => /AI tester/.test(b.textContent) && /(Testing|high)/.test(b.textContent)), 12000);
  out.push(T.ok('after a finished task both start by themselves', !!auto, T.qa('.qrow').map(b => b.textContent.slice(0, 60)).join(' | ')));
  await T.until(() => !T.qa('.qrow').some(b => /Running|Testing/.test(b.textContent)), 25000);
  // Stopped tasks start nothing.
  T.type(T.q('.composer textarea'), 'Long one [stream:8000:x]'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => T.q('.send.stop'), 6000); await T.sleep(800);
  T.click(T.q('.send.stop'));
  await T.until(() => !T.q('.send.stop'), 10000);
  await T.sleep(2500);
  out.push(T.ok('a stopped task starts no checks and no tester', !T.qa('.qrow').some(b => /Running|Testing/.test(b.textContent)), T.qa('.qrow').map(b => b.textContent.slice(0, 50)).join(' | ')));
  out.push(T.health('automatic'));
  return out.join('\n');
})()
