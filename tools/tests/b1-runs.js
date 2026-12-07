// b1: runs of zot through the real window: two and six at once, rapid switching, stop, double send, queue, drafts, errors, sub-chats.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  window.__P = [];
  for (let i = 1; i <= 7; i++) window.__P.push(await T.mkproj(i === 1 ? T.work : `${T.extra}\\p${i}`, 'P' + i));
  T.ok('seven projects ready', window.__P.every(Boolean) && !!(await T.until(() => T.pgroup('P7'), 6000)));
  for (let i = 1; i <= 7; i++) await T.openGroup('P' + i);
  // the sub-chat tree of a project as [title, parent title], the same way before and after the reload
  window.__treeOf = (pid) => (chats) => T.j(chats.filter(c => c.projectId === pid).map(c => [c.title.slice(0, 14), c.parent ? (chats.find(x => x.key === c.parent) || { title: '?' }).title.slice(0, 14) : null]).sort(), 5000);
  window.__tree = window.__treeOf(window.__P[1].id);
  window.__argv = async () => { const r = await T.fs({ op: 'lines', path: T.info.zotHome + '\\fake-argv.jsonl', last: 400 }); return r.ok ? r.last.map(l => JSON.parse(l)) : []; };
  return '';
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // TWO CHATS STREAMING IN TWO PROJECTS, switching fast between them: no text may land in the wrong chat.
  await T.newChat('P1'); await T.send('alpha job [stream:7000:alpha]');
  await T.until(() => /alpha-2/.test(T.threadText()), 6000);
  await T.newChat('P2'); await T.send('beta job [stream:7000:beta]');
  await T.until(() => /beta-2/.test(T.threadText()), 6000);
  T.ok('two runs at the same time', (await T.inv('run:list')).runs.length === 2 && /2 running/.test(T.q('.run-pill').textContent), T.q('.run-pill').textContent);
  T.ok('both rows show a spinner', !!T.node('alpha job').querySelector('.spin') && !!T.node('beta job').querySelector('.spin'));
  let wrong = '', switches = 0, sawA = 0, sawB = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 4500) {
    const a = switches % 2 === 0;
    T.node(a ? 'alpha job' : 'beta job').click(); switches++;
    await T.sleep(switches % 5 === 0 ? 5 : 45 + (switches % 4) * 30);
    const txt = T.threadText(), head = (T.q('.hc-cur') || {}).textContent || '';
    const isA = /alpha job/.test(head);
    if (isA ? /beta-\d/.test(txt) : /alpha-\d/.test(txt)) { wrong = `${head}: ${txt.slice(0, 160)}`; break; }
    if (isA && /alpha-\d/.test(txt)) sawA++; if (!isA && /beta-\d/.test(txt)) sawB++;
  }
  T.ok(`after ${switches} fast switches no text of one chat showed in the other`, !wrong && sawA > 5 && sawB > 5, wrong || `${sawA}/${sawB}`);
  T.ok('the header shows a working chip for the open chat', !!T.q('.live-chip'));
  await T.noRuns(15000); await T.sleep(900);
  const num = (txt, l) => (txt.match(new RegExp(l + '-(\\d+)', 'g')) || []).map(x => +x.split('-')[1]);
  for (const [name, l, other] of [['alpha job', 'alpha', 'beta'], ['beta job', 'beta', 'alpha']]) {
    T.node(name).click(); await T.until(() => new RegExp('Fake answer to: ' + name).test(T.threadText()), 5000);
    const txt = T.threadText(), ns = num(txt, l);
    T.ok(`${l}: the whole stream arrived, in order, nothing lost or doubled`, ns.length > 40 && ns.every((n, i) => n === i) && num(txt, other).length === 0 && T.qa('.amsg').length === 1 && T.qa('.umsg').length === 1, `${ns.length} pieces, first gap at ${ns.findIndex((n, i) => n !== i)}`);
    const disk = await T.inv('chats:load', { key: (await T.chats()).find(c => c.title.startsWith(name)).key });
    T.ok(`${l}: the saved session holds only its own text`, new RegExp(l + '-40').test(T.j(disk.messages, 1e5)) && !new RegExp(other + '-\\d').test(T.j(disk.messages, 1e5)));
  }
  T.ok('each chat is in its own project, one session each', T.rows('P1') === 1 && T.rows('P2') === 1 && (await T.sess()).length === 2, `${T.rows('P1')}/${T.rows('P2')}/${(await T.sess()).length}`);
  T.ok('nobody got an unread dot for a chat that was open when it finished, the other one did', T.qa('.node.unread').length <= 1, T.qa('.node.unread').length);
  return T.health('two streams');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // SIX AT ONCE IS THE LIMIT. The seventh is refused politely and can be sent again later.
  for (let i = 1; i <= 6; i++) { await T.newChat('P' + i); await T.send(`limit run ${i} [stream:12000:lim${i}]`); await T.sleep(120); }
  await T.until(async () => false, 700);
  const runs = (await T.inv('run:list')).runs;
  T.ok('six runs at the same time', runs.length === 6 && new Set(runs.map(r => r.projectId)).size === 6, runs.length);
  T.ok('the footer says 6 running', /6 running/.test(T.q('.run-pill').textContent), T.q('.run-pill').textContent);
  T.click(T.q('.run-pill')); const pop = await T.until(() => T.q('.pop'), 3000);
  T.ok('the running list names all six and fits on screen', !!pop && T.qa('.pop .runrow').length === 6 && pop.getBoundingClientRect().top >= 0 && pop.getBoundingClientRect().bottom <= innerHeight, T.qa('.pop .runrow').length);
  T.key('Escape', {}, document.body); await T.sleep(200);
  await T.newChat('P7'); await T.send('the seventh one');
  const card = await T.until(() => T.q('.err-card'), 5000);
  T.ok('the seventh is refused with a plain sentence', !!card && /6 tasks are already running\. Wait for one to finish or stop one\./.test(card.textContent), card && card.textContent.slice(0, 200));
  T.ok('its message is kept as not delivered', !!T.q('.umsg.failed') && /the seventh one/.test(T.q('.umsg.failed').textContent) && !T.running());
  T.ok('still six runs, no seventh process', (await T.inv('run:list')).runs.length === 6);
  // One after the other: only one chat can be on screen at a time.
  const streaming = [];
  for (const i of [1, 2, 3, 4, 5, 6]) {
    T.node(`limit run ${i}`).click();
    const n0 = await T.until(() => { const m = T.threadText().match(new RegExp(`lim${i}-(\\d+)`, 'g')); return m && m.length; }, 3000);
    await T.sleep(600);
    const m = T.threadText().match(new RegExp(`lim${i}-(\\d+)`, 'g'));
    const foreign = [1, 2, 3, 4, 5, 6].some(j => j !== i && new RegExp(`lim${j}-\\d`).test(T.threadText()));
    streaming.push(!!n0 && !!m && m.length > n0 && !foreign ? 'ok' : `${i}:${n0}->${m && m.length}${foreign ? ' foreign' : ''}`);
  }
  T.ok('all six keep streaming, each in its own chat', streaming.every(s => s === 'ok'), streaming.join(' '));
  T.health('six running');
  await T.noRuns(20000); await T.sleep(600);
  T.node('the seventh one') ? T.node('the seventh one').click() : 0; await T.sleep(300);
  T.click(T.text('.umsg.failed .link', 'Edit and send again')); await T.sleep(200);
  T.ok('"Edit and send again" puts the text back', T.q('.composer textarea').value === 'the seventh one', T.q('.composer textarea').value);
  T.key('Enter', {}, T.q('.composer textarea'));
  T.ok('and now it goes through', !!(await T.until(() => /Fake answer to: the seventh one/.test(T.threadText()) && !T.running(), 10000)));
  await T.sleep(900);
  T.known('App.jsx', 'a message that was refused is not shown twice after it is sent again', T.qa('.umsg').length === 1, T.qa('.umsg').length + ' bubbles');
  T.ok('seven chats, each in its project', (await T.chats()).filter(c => /^limit run|^the seventh/.test(c.title)).length === 7 && T.rows('P7') === 1, T.rows('P7'));
  await T.stateOk('after six at once');
  return T.health('after the limit');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // STOP: while thinking, inside a tool, at the very end. DOUBLE SEND. ENTER WITH ONLY SPACES.
  const procs = async () => (await T.inv('run:list')).runs.length;
  for (const [name, prompt, sign] of [['thinking', 'stop while thinking [think:20000]', () => !!T.q('.think-txt') || /Thinking/.test(T.threadText())], ['in a tool', 'stop in a tool [toolhang:20000]', () => /Ran sleep 999/.test(T.threadText())], ['at the end', 'stop at the end [linger:20000]', () => /Fake answer to: stop at the end/.test(T.threadText())]]) {
    await T.newChat('P3'); await T.send(prompt);
    T.ok(`${name}: the run reached that point`, !!(await T.until(sign, 8000)) && T.running(), T.threadText().slice(0, 160));
    const t0 = Date.now();
    const stop = T.q('.send.stop'); stop.click(); stop.click();
    const ended = await T.until(() => !T.running() && !T.q('.live-chip'), 8000);
    T.ok(`${name}: stop ends it (double click on stop is harmless)`, !!ended && await procs() === 0, `${Date.now() - t0} ms`);
    T.ok(`${name}: no error card, the person asked for it`, !T.q('.err-card'), (T.q('.err-card') || {}).textContent);
    T.ok(`${name}: what was said so far is kept`, T.qa('.umsg').length === 1 && (name === 'thinking' || T.qa('.amsg').length >= 1));
    if (name === 'at the end') T.ok('at the end: a finished answer is not marked as cut off', !/cut off/.test(T.threadText()), T.threadText().slice(-160));
    await T.sleep(700);
    T.ok(`${name}: the chat is saved once and can go on`, await T.ask('continue after the stop', /Fake answer to: continue after the stop/) && T.qa('.umsg').length === 2, T.qa('.umsg').length);
  }
  T.ok('three stopped chats, three rows, three sessions more', T.rows('P3') === 4, T.rows('P3'));
  // Esc twice stops
  await T.newChat('P3'); await T.send('stop with escape [stream:20000:esc]'); await T.until(() => /esc-2/.test(T.threadText()), 6000);
  T.key('Escape', {}, document.body); await T.sleep(250);
  T.ok('one Esc only asks', T.running() && /Press Esc again/.test(T.toast()), T.toast());
  T.key('Escape', {}, document.body);
  T.ok('the second Esc stops zot', !!(await T.until(() => !T.running(), 8000)) && await procs() === 0);
  T.ok('the cut-off answer says so', /cut off before zot finished/.test(T.threadText()));
  // double send in an existing chat
  const n0 = (await window.__argv()).length;
  T.type(T.q('.composer textarea'), 'double send [stream:1200:dbl]'); await T.sleep(80);
  const b = T.q('.composer .send'); b.click(); b.click(); T.key('Enter', {}, T.q('.composer textarea')); T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => T.running(), 3000); await T.sleep(400);
  T.ok('four sends in the same instant: one run, nothing queued', await procs() === 1 && T.qa('.queue-i').length === 0, `${await procs()} runs, ${T.qa('.queue-i').length} queued`);
  await T.idle(); await T.sleep(500);
  T.ok('zot was started once for it', (await window.__argv()).length === n0 + 1, (await window.__argv()).length - n0);
  T.ok('one question, one answer', T.qa('.umsg').filter(u => /double send/.test(u.textContent)).length === 1 && (T.threadText().match(/Fake answer to: double send/g) || []).length === 1);
  // only spaces
  const s0 = (await T.sess()).length, u0 = T.qa('.umsg').length;
  for (const blank of ['', '     ', '\n\n\n', ' \t \u00a0 ']) { T.type(T.q('.composer textarea'), blank); await T.sleep(60); T.key('Enter', {}, T.q('.composer textarea')); await T.sleep(120); }
  T.ok('Enter with nothing or only spaces sends nothing', !T.running() && T.qa('.umsg').length === u0 && await procs() === 0 && T.q('.composer .send').disabled);
  await T.newChat('P4'); T.type(T.q('.composer textarea'), '    '); await T.sleep(60); T.key('Enter', {}, T.q('.composer textarea')); await T.sleep(400);
  T.ok('in a new chat too: no chat is created', !!T.q('.newchat') && (await T.sess()).length === s0 && !T.q('.err-card'));
  T.type(T.q('.composer textarea'), 'line one'); await T.sleep(50); T.key('Enter', { shiftKey: true }, T.q('.composer textarea')); await T.sleep(150);
  T.ok('Shift+Enter does not send', !!T.q('.newchat') && T.q('.composer textarea').value === 'line one');
  // the box grows with its lines, stops at 260 px, and shrinks back when the text gets shorter
  const box = () => T.q('.composer textarea').getBoundingClientRect().height;
  T.type(T.q('.composer textarea'), ''); await T.sleep(60); const h0 = box();
  T.type(T.q('.composer textarea'), 'a\nb\nc\nd'); await T.sleep(60); const h4 = box();
  T.type(T.q('.composer textarea'), Array.from({ length: 40 }, (_, i) => 'line ' + i).join('\n')); await T.sleep(60); const h40 = box();
  T.type(T.q('.composer textarea'), 'a\nb'); await T.sleep(60); const h2 = box();
  T.type(T.q('.composer textarea'), ''); await T.sleep(60); const hz = box();
  T.ok('the box grows with its lines, stops at 260 px and shrinks back', h4 > h0 + 20 && h40 <= 262 && h40 > h4 && h2 < h4 && Math.abs(hz - h0) <= 2, [h0, h4, h40, h2, hz].map(Math.round).join(','));
  await T.stateOk('after stops');
  return T.health('stops and double sends');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // 200 000 CHARACTERS in one message.
  await T.newChat('P4');
  const big = 'BIGSTART ' + 'Ž€😀 <script>window.__pwned=9</script> "q" \\ line\n'.repeat(4100).slice(0, 199980) + ' BIGEND';
  let lag = await T.lag(async () => { T.type(T.q('.composer textarea'), big); await T.sleep(250); });
  T.ok(`typing/pasting ${big.length} characters: composer stays small and usable (freeze ${lag.frozen} ms)`, T.h('.composer textarea') <= 262 && T.onScreen('.composer .send') && lag.frozen < 1500, T.j(lag));
  lag = await T.lag(async () => { T.key('Enter', {}, T.q('.composer textarea')); await T.until(() => /Fake answer to: BIGSTART/.test(T.threadText()) && !T.running(), 30000); });
  T.ok(`a ${big.length}-character message is sent and answered (${lag.ms} ms, freeze ${lag.frozen} ms)`, /Fake answer to: BIGSTART/.test(T.threadText()) && !T.q('.err-card') && lag.frozen < 2500, (T.q('.err-card') || {}).textContent);
  await T.sleep(900);
  const c = (await T.chats()).find(x => x.title.startsWith('BIGSTART'));
  const disk = c && await T.inv('chats:load', { key: c.key });
  const raw = c && await T.fs({ op: 'stat', path: c.key });
  T.ok('zot received all of it', !!disk && raw.size > 200000 && disk.messages[0].blocks[0].text.startsWith('BIGSTART Ž€😀'), raw && raw.size);
  T.ok('the bubble is folded, the title is short, nothing ran', !!T.text('.umsg .link', 'Show all') && Array.from(c.title).length <= 73 && window.__pwned === undefined && T.h('.umsg .ububble') < 400, T.h('.umsg .ububble'));
  T.click(T.text('.umsg .link', 'Show all')); await T.sleep(300);
  T.ok('"Show all" shows it without breaking the layout', /BIGEND/.test(T.q('.umsg').textContent) && T.noHScroll(), T.over());
  T.click(T.text('.umsg .link', 'Show less')); await T.sleep(200);
  return T.health('200 000 characters');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // QUEUE: several messages while zot works. Order kept, removable, cleared on stop, continues after success, not after failure.
  const q = () => T.qa('.queue-i').map(x => x.textContent.replace(/^Next: /, ''));
  const queue = async (t) => { T.type(T.q('.composer textarea'), t); await T.sleep(60); T.key('Enter', {}, T.q('.composer textarea')); await T.sleep(120); };
  await T.newChat('P5'); await T.send('queue base [stream:2500:qa]'); await T.until(() => /qa-2/.test(T.threadText()), 6000);
  for (const t of ['queued one', 'queued two', 'queued three', 'queued four']) await queue(t);
  T.ok('four messages wait in order', T.j(q()) === T.j(['queued one', 'queued two', 'queued three', 'queued four']), T.j(q()));
  T.ok('the hint says they are sent later', /sent when it finishes/.test(T.q('.composer textarea').placeholder) && T.q('.composer textarea').value === '');
  T.ok('only one zot runs meanwhile', (await T.inv('run:list')).runs.length === 1);
  T.click(T.qa('.queue-i')[1].querySelector('button')); await T.sleep(150);
  T.ok('one can be taken out', T.j(q()) === T.j(['queued one', 'queued three', 'queued four']), T.j(q()));
  const done = await T.until(() => /Fake answer to: queued four/.test(T.threadText()) && !T.running(), 30000);
  const asked = T.qa('.umsg').map(u => u.textContent.trim().slice(0, 14));
  T.ok('after each answer the next one is sent by itself, in order', !!done && T.j(asked) === T.j(['queue base [st', 'queued one', 'queued three', 'queued four']), T.j(asked));
  T.ok('the removed one was never sent', !/queued two/.test(T.threadText()) && T.qa('.queue-i').length === 0);
  await T.sleep(700);
  const disk = (await T.inv('chats:load', { key: (await T.chats()).find(c => c.title.startsWith('queue base')).key })).messages.filter(m => m.role === 'user').map(m => m.blocks[0].text.slice(0, 12));
  // P5 also holds "limit run 5" from the step above: the queue chat must still be one session, one row.
  T.ok('same order in the session file, one session', T.j(disk) === T.j(['queue base [', 'queued one', 'queued three', 'queued four']) && (await T.chats()).filter(c => c.title.startsWith('queue base')).length === 1 && T.rows('P5') === 2, `${T.j(disk)} rows=${T.rows('P5')}`);
  // cleared on stop
  await T.send('queue stop [stream:20000:qs]'); await T.until(() => /qs-2/.test(T.threadText()), 6000);
  await queue('never sent A'); await queue('never sent B');
  T.ok('with text waiting, a typed message shows both Send and Stop', (T.type(T.q('.composer textarea'), 'x'), await T.sleep(80), T.qa('.composer .send').length === 2 && !!T.q('.send.stop')));
  T.type(T.q('.composer textarea'), ''); await T.sleep(80);
  T.click(T.q('.send.stop')); await T.until(() => !T.running(), 8000); await T.sleep(900);
  T.ok('stop clears the queue and nothing is sent afterwards', T.qa('.queue-i').length === 0 && !T.running() && !/never sent/.test(T.threadText()) && (await T.inv('run:list')).runs.length === 0);
  // not after a failure
  // [failafter] works for a moment and then fails ([fail] fails at once, before anything can be queued).
  await T.send('queue fail [failafter:2500]'); await T.until(() => T.running(), 3000);
  await queue('after the failure A'); await queue('after the failure B');
  const card = await T.until(() => !T.running() && T.q('.err-card'), 20000); await T.sleep(900);
  T.ok('a failure does not send the waiting messages', !!card && !T.running() && !/Fake answer to: after the failure/.test(T.threadText()) && (await T.inv('run:list')).runs.length === 0);
  T.ok('they are still there for the person to decide', T.j(q()) === T.j(['after the failure A', 'after the failure B']), T.j(q()));
  if (!card) return T.ok('the failure is shown as an error card', false, `running=${T.running()} ${T.threadText().slice(-200)}`);
  // COMPOSER AFTER AN ERROR
  T.ok('the error is explained with a sign-in button', /could not sign in/.test(card.textContent) && !!T.text('.err-card .btn', 'Open sign-in'), card.textContent.slice(0, 120));
  T.ok('composer works after the error', !T.q('.composer textarea').disabled && !T.q('.composer .send.stop'));
  T.click(T.text('.err-card .btn', 'Dismiss')); await T.sleep(200);
  T.ok('the error can be dismissed', !T.q('.err-card'));
  T.click(T.qa('.queue-i')[0].querySelector('button')); await T.sleep(100);
  T.ok('sending again works and then the rest of the queue follows', await T.ask('recovered after the failure', /Fake answer to: after the failure B/, 20000) && /Fake answer to: recovered after the failure/.test(T.threadText()) && !/Fake answer to: after the failure A/.test(T.threadText()), T.threadText().slice(-200));
  await T.send('crash now [crash]');
  const c2 = await T.until(() => !T.running() && T.q('.err-card'), 10000);
  T.ok('a crash of zot is reported and the half answer is kept', !!c2 && /zot exited with code 137|stopped with a problem/.test(c2.textContent) && /About to crash/.test(T.threadText()) && /cut off/.test(T.threadText()), c2 && c2.textContent.slice(0, 160));
  T.ok('and the chat still works after it', await T.ask('alive after the crash', /Fake answer to: alive after the crash/));
  await T.stateOk('after queue');
  return T.health('queue');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // DRAFTS: text typed and not sent survives switching chats.
  const ta = () => T.q('.composer textarea');
  const store_ = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  await T.open('alpha job'); T.type(ta(), 'draft for alpha Šećer 😀\nsecond line'); await T.sleep(80);
  await T.open('beta job'); T.ok('another chat starts with an empty box', ta().value === '', ta().value);
  T.type(ta(), 'draft for beta'); await T.sleep(80);
  await T.newChat('P6'); T.ok('a new chat starts empty', ta().value === ''); T.type(ta(), 'draft for a new chat in P6'); await T.sleep(80);
  await T.newChat('P7'); T.ok('a new chat in another project has its own', ta().value === ''); T.type(ta(), 'draft for a new chat in P7'); await T.sleep(80);
  await T.newChat(null); T.type(ta(), 'draft without a project'); await T.sleep(80);
  await T.open('alpha job'); T.ok('first chat still has its draft, line break and all', ta().value === 'draft for alpha Šećer 😀\nsecond line', ta().value);
  await T.open('beta job'); T.ok('second chat still has its draft', ta().value === 'draft for beta', ta().value);
  await T.newChat('P6'); T.ok('new chat in P6 kept its draft', ta().value === 'draft for a new chat in P6', ta().value);
  await T.newChat('P7'); T.ok('new chat in P7 kept its draft', ta().value === 'draft for a new chat in P7', ta().value);
  await T.newChat(null); T.ok('chat without a project kept its draft', ta().value === 'draft without a project', ta().value);
  // sending clears only that one
  await T.newChat('P7'); T.key('Enter', {}, ta());
  await T.until(() => /Fake answer to: draft for a new chat in P7/.test(T.threadText()) && !T.running(), 10000); await T.sleep(600);
  T.ok('sent: box empty', ta().value === '');
  await T.newChat('P7'); T.ok('the next new chat in that project starts empty', ta().value === '', ta().value);
  await T.newChat('P6'); T.ok('the other drafts are untouched', ta().value === 'draft for a new chat in P6');
  // typed while the first answer of a new chat is still coming
  // (in P7: its new-chat box is empty again; P6 keeps its unsent draft)
  await T.newChat('P7'); T.type(ta(), 'first [stream:1500:fd]'); await T.sleep(60); T.key('Enter', {}, ta());
  await T.until(() => /fd-2/.test(T.threadText()), 5000);
  T.type(ta(), 'typed while the first answer was coming'); await T.sleep(100);
  await T.idle(); await T.sleep(900);
  T.ok('text typed during the first answer of a new chat is still in the box when it ends', ta().value === 'typed while the first answer was coming', ta().value);
  await T.open('alpha job'); await T.open('first [stream');
  T.ok('and is still that chat\'s draft after switching away and back', ta().value === 'typed while the first answer was coming', ta().value);
  // typed during the first answer, then the person leaves BEFORE the answer ends (the box is not on screen when the
  // new chat gets its real identity)
  await T.newChat('P7'); T.type(ta(), 'left early [stream:2500:le]'); await T.sleep(60); T.key('Enter', {}, ta());
  await T.until(() => /le-2/.test(T.threadText()), 5000);
  T.type(ta(), 'typed then left before the answer ended'); await T.sleep(100);
  await T.open('alpha job');
  T.ok('leaving a new chat during its first answer does not touch the other chat', ta().value === 'draft for alpha Šećer 😀\nsecond line', ta().value);
  // wait until the window has heard that the first answer ended (on a busy machine this can take seconds)
  await T.noRuns(15000);
  await T.until(async () => (await T.chats()).some(c => c.title.startsWith('left early')) && !Object.keys(localStorage).some(k => /^zs\.(draft|atts)\.new:/.test(k)), 15000);
  await T.sleep(300);
  await T.open('left early');
  T.ok('the text typed before leaving is back when the chat is opened again', ta().value === 'typed then left before the answer ended', ta().value);
  T.ok('no draft is left behind under a temporary key', !Object.keys(localStorage).some(k => /^zs\.(draft|atts)\.new:/.test(k)), T.j(Object.keys(localStorage).filter(k => /^zs\.(draft|atts)\.new:/.test(k))));
  const all = Object.keys(localStorage).filter(k => k.startsWith('zs.draft.')).map(k => store_(k));
  T.ok('every draft is stored exactly once', ['draft for alpha Šećer 😀\nsecond line', 'draft for beta', 'draft for a new chat in P6', 'draft without a project', 'typed while the first answer was coming', 'typed then left before the answer ended'].every(d => all.filter(x => x === d).length === 1), T.j(all));
  // PUSHED TEXT ("Edit and send again", a starter, "Ask zot to fix") goes into ONE chat only, never into the drafts of
  // the others, never into a new chat, and is added to what was already typed there instead of replacing it.
  await T.newChat('P4'); T.type(ta(), 'my own words first'); await T.sleep(80);
  T.click(T.text('.starter', 'Fix a ticket')); await T.sleep(250);
  T.ok('a starter adds its text below what was typed, nothing is replaced', /^my own words first\n\nFix this ticket:/.test(ta().value), ta().value.slice(0, 60));
  const pushed = ta().value;
  await T.open('alpha job'); T.ok('pushed text does not reach another chat', ta().value === 'draft for alpha Šećer 😀\nsecond line', ta().value.slice(0, 60));
  await T.newChat('P5'); T.ok('pushed text does not reach a new chat of another project', ta().value === '', ta().value.slice(0, 60));
  await T.newChat(null); T.ok('pushed text does not reach a new chat without a project', ta().value === 'draft without a project', ta().value.slice(0, 60));
  await T.newChat('P4'); T.ok('it waits in the chat it was pushed into', ta().value === pushed);
  T.ok('it is saved exactly once', Object.keys(localStorage).filter(k => k.startsWith('zs.draft.')).map(store_).filter(v => v === pushed).length === 1);
  T.type(ta(), ''); await T.sleep(80);
  sessionStorage.setItem('b1.keys', T.j(Object.keys(localStorage).filter(k => k.startsWith('zs.draft.')).length));
  return T.health('drafts');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // SUB-CHATS: fork carries the history, three levels, fork while the parent works, deleting a parent.
  const g = () => T.pgroup('P2');
  await T.open('beta job');
  T.ok('"New sub-chat" from the chat menu', await T.menu(T.node('beta job'), 'New sub-chat'));
  T.ok('the new sub-chat screen names its parent', !!(await T.until(() => /New sub-chat/.test((T.q('.newchat h1') || {}).textContent) && /Continues from beta job/.test(T.q('.nc-parent').textContent), 4000)), (T.q('.newchat') || {}).textContent.slice(0, 120));
  await T.send('child level one');
  T.ok('it starts with the history of the parent', !!(await T.until(() => /beta-40/.test(T.threadText()) && /Fake answer to: child level one/.test(T.threadText()) && !T.running(), 40000)), T.threadText().slice(0, 100));
  const kid = () => T.node('child level one', g());
  await T.until(() => kid(), 10000); await T.sleep(400);
  // P2 also holds "limit run 2" (one row) from the six-at-once step.
  T.ok('it is listed under its parent, indented', !!kid() && getComputedStyle(kid()).getPropertyValue('--d').trim() === '1' && T.rows('P2') === 3, `${kid() && getComputedStyle(kid()).getPropertyValue('--d')} rows=${T.rows('P2')}`);
  T.ok('the header shows parent / child', /beta job/.test(T.q('.hdr-crumbs').textContent) && /child level one/.test(T.q('.hc-cur').textContent), T.q('.hdr-crumbs').textContent);
  // from the answer footer: second level
  T.click(T.q('.amsg-foot .mini[title^="New sub-chat"]')); await T.until(() => /Continues from child level one/.test((T.q('.nc-parent') || {}).textContent), 4000);
  await T.send('grandchild level two'); await T.until(() => /Fake answer to: grandchild level two/.test(T.threadText()) && !T.running(), 40000); await T.until(() => T.node('grandchild level two', g()), 10000); await T.sleep(400);
  await T.menu(T.node('grandchild level two', g()), 'New sub-chat'); await T.until(() => /Continues from grandchild/.test((T.q('.nc-parent') || {}).textContent), 4000);
  await T.send('great-grandchild level three'); await T.until(() => /Fake answer to: great-grandchild level three/.test(T.threadText()) && !T.running(), 40000); await T.until(() => T.node('great-grandchild level three', g()), 10000); await T.sleep(400);
  const depth = (t) => getComputedStyle(T.node(t, g())).getPropertyValue('--d').trim();
  T.ok('three levels deep in the sidebar', depth('child level one') === '1' && depth('grandchild level two') === '2' && depth('great-grandchild level three') === '3', [depth('child level one'), depth('grandchild level two'), depth('great-grandchild level three')].join(','));
  const users = () => T.qa('.umsg').map(u => u.textContent.trim().slice(0, 12));
  T.ok('the third level carries all three earlier questions', T.j(users()) === T.j(['beta job [st', 'child level ', 'grandchild l', 'great-grandc']), T.j(users()));
  const chats = await T.chats(); const by = (t) => chats.find(c => c.title.startsWith(t));
  T.ok('parent links on disk: 3 -> 2 -> 1 -> root', by('great-grandchild').parent === by('grandchild').key && by('grandchild').parent === by('child level').key && by('child level').parent === by('beta job').key && by('beta job').parent === null);
  T.ok('the parents were not changed by their children', (await T.inv('chats:load', { key: by('beta job').key })).messages.filter(m => m.role === 'user').length === 1);
  T.ok('four chats, four separate session files', new Set([by('beta job'), by('child level'), by('grandchild'), by('great-grandchild')].map(c => c.key)).size === 4);
  // collapse
  T.click(T.node('beta job', g()).querySelector('.node-tw')); await T.sleep(200);
  T.ok('a parent can be folded', T.rows('P2') === 2, T.rows('P2')); T.click(T.node('beta job', g()).querySelector('.node-tw')); await T.sleep(200);
  T.ok('and unfolded', T.rows('P2') === 5, T.rows('P2'));
  // fork while the parent is working
  await T.open('beta job'); await T.send('parent keeps working [toolhang:20000]'); await T.until(() => /Ran sleep 999/.test(T.threadText()), 6000);
  await T.menu(T.node('beta job', g()), 'New sub-chat'); await T.until(() => /Continues from beta job/.test((T.q('.nc-parent') || {}).textContent), 4000);
  await T.send('forked while the parent worked');
  // "while its parent is still working": the sub-chat's answer comes while the parent's tool (20 s) is still running
  const forkDone = await T.until(() => /Fake answer to: forked while the parent worked/.test(T.threadText()) && !T.running(), 18000);
  const parentBusy = (await T.inv('run:list')).runs.length;
  T.ok('a sub-chat can be started and answered while its parent is still working', !!forkDone && parentBusy === 1, (T.q('.err-card') || {}).textContent || T.toast() || `${parentBusy} running`);
  await T.until(async () => T.node('forked while the parent worked', g()), 10000);
  T.ok('it has the history up to that moment and not the unfinished part', /beta-40/.test(T.threadText()) && !/finally done/.test(T.threadText()));
  await T.noRuns(30000); await T.sleep(900);
  await T.open('beta job');
  T.ok('the parent finished normally and has only its own messages', /Fake answer to: parent keeps working/.test(T.threadText()) && !/forked while/.test(T.threadText()), T.threadText().slice(-160));
  // Sending from beta job used up its draft (as it should); type a new one for the reload check.
  T.type(T.q('.composer textarea'), 'draft for beta'); await T.sleep(80);
  sessionStorage.setItem('b1.tree', window.__tree(await T.chats()));
  await T.stateOk('after sub-chats');
  return T.health('sub-chats');
})()
// ---
'reload'
// ---
(async () => {
  await T.boot();
  T.health('after reload');
  for (let i = 1; i <= 7; i++) await T.openGroup('P' + i);
  const ta = () => T.q('.composer textarea');
  const chats = await T.chats();
  const p2 = (await T.projects()).find(p => p.name === 'P2').id;
  const tree = T.j(chats.filter(c => c.projectId === p2).map(c => [c.title.slice(0, 14), c.parent ? (chats.find(x => x.key === c.parent) || { title: '?' }).title.slice(0, 14) : null]).sort(), 5000);
  T.ok('sub-chat tree is the same after a reload', tree === sessionStorage.getItem('b1.tree'), tree);
  const depth = (t) => { const n = T.node(t, T.pgroup('P2')); return n ? getComputedStyle(n).getPropertyValue('--d').trim() : 'missing'; };
  T.ok('and is drawn three levels deep again', depth('child level one') === '1' && depth('grandchild level two') === '2' && depth('great-grandchild level three') === '3' && depth('forked while the parent worked') === '1', [depth('child level one'), depth('grandchild level two'), depth('great-grandchild level three'), depth('forked while the parent worked')].join(','));
  await T.open('alpha job'); T.ok('draft of chat one survived the reload', ta().value === 'draft for alpha Šećer 😀\nsecond line', ta().value);
  await T.open('beta job'); T.ok('draft of chat two survived', ta().value === 'draft for beta', ta().value);
  await T.newChat(null); T.ok('draft of the chat without a project survived', ta().value === 'draft without a project', ta().value);
  await T.open('first [stream'); T.ok('draft typed during a first answer survived', ta().value === 'typed while the first answer was coming', ta().value);
  await T.open('left early'); T.ok('draft typed before leaving a first answer survived', ta().value === 'typed then left before the answer ended', ta().value);
  await T.newChat('P6'); T.ok('draft of a new chat in P6 survived', ta().value === 'draft for a new chat in P6', ta().value);
  await T.newChat('P4'); T.ok('after the reload the earlier pushed text does not come back anywhere', ta().value === '', ta().value.slice(0, 60));
  T.ok('no draft anywhere holds the pushed text', !Object.keys(localStorage).filter(k => k.startsWith('zs.draft.')).some(k => /Fix this ticket/.test(localStorage.getItem(k) || '')));
  await T.open('queue base'); T.ok('the queue of a failed run does not come back as a surprise send', !T.running() && (await T.inv('run:list')).runs.length === 0);
  // DELETING A PARENT WITH CHILDREN
  const g = () => T.pgroup('P2');
  T.node('beta job', g()).querySelector('.node-more').click();
  const item = await T.until(() => T.qa('.pop .mi').find(m => /Delete with/.test(m.textContent)), 3000);
  T.ok('the menu says how many sub-chats go with it', !!item && /Delete with 4 sub-chats/.test(item.textContent), item && item.textContent);
  item.click(); const m = await T.until(() => T.q('.modal'), 3000);
  T.ok('the question says how many sub-chats go', !!m && /and its 4 sub-chats will be moved to the Recycle Bin/.test(m.textContent), m && m.textContent.slice(0, 160));
  const listed = T.qa('.modal .confirm-list li').map(li => li.textContent.slice(0, 14)).sort();
  T.ok('and lists each one by name', T.j(listed) === T.j(['child level on', 'forked while t', 'grandchild lev', 'great-grandchi']), T.j(listed));
  T.click(T.text('.modal .btn', 'Cancel')); await T.sleep(250);
  T.ok('cancel keeps all five (plus limit run 2)', T.rows('P2') === 6, T.rows('P2'));
  // delete only the middle one behind the window's back (terminal, another tool): its children must stay reachable
  const mid = chats.find(c => c.title.startsWith('child level one'));
  await T.fs({ op: 'rm', path: mid.key });
  const moved = await T.until(() => !T.node('child level one', g()) && T.node('grandchild level two', g()) && depth('grandchild level two') === '1' && depth('great-grandchild level three') === '2', 10000);
  T.ok('a parent deleted outside Studio: its sub-chats move up one level and stay visible', !!moved, [depth('grandchild level two'), depth('great-grandchild level three')].join(','));
  T.ok('no chat is unreachable', (await T.chats()).filter(c => c.projectId === mid.projectId).length === T.rows('P2'), `${(await T.chats()).filter(c => c.projectId === mid.projectId).length} chats, ${T.rows('P2')} rows`);
  await T.open('grandchild level two');
  T.ok('they still open with their full history', !!(await T.until(() => /Fake answer to: child level one/.test(T.threadText()) && /Fake answer to: grandchild level two/.test(T.threadText()), 5000)));
  // now the real delete with everything below
  await T.menu(T.node('beta job', g()), 'Delete with 3 sub-chats'); await T.until(() => T.q('.modal'), 3000);
  const s0 = (await T.sess()).length;
  T.click(T.q('.modal .btn.danger'));
  T.ok('deleting the root removes it and every sub-chat below it', !!(await T.until(() => !T.q('.modal') && T.rows('P2') === 1, 8000)) && T.j((await T.chats()).filter(c => c.projectId === mid.projectId).map(c => c.title.slice(0, 11))) === T.j(['limit run 2']), T.rows('P2'));
  T.ok('the four files went to the recycle bin of the test profile, nothing was deleted for good', (await T.sess()).length === s0 - 4 && ((await T.fs({ op: 'ls', path: T.info.userData + '\\test-recycle-bin' })).items || []).filter(f => f.endsWith('.jsonl')).length === 4, (await T.sess()).length + ' sessions');
  T.ok('chats of other projects are untouched', T.rows('P1') === 2 && T.rows('P5') === 2, `${T.rows('P1')}/${T.rows('P5')}`);
  T.ok('nothing is left running and the state file is fine', (await T.inv('run:list')).runs.length === 0);
  await T.stateOk('at the end');
  T.health('end');
  return T.sum();
})()
