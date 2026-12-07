// b3 A2: awkward dev servers through the UI: double clicks, stop while starting, a server that dies, moves to another
// port or never gets ready, the log panel, custom commands, dev.autoStart, and what is remembered.
// Run: tools\tests\b3-bg.bat b3-a2-dev   then, when it has finished:  tools\tests\b3-bg.bat b3-a3-restart - app-b3-a2-dev
// Ports 4855-4869. At the end two servers are left running on purpose: the app must take them down when it closes.
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false);
  return B.step('boot', async () => {
    window.__p = {};
    const list = [['static30', 4855], ['odd-slow20', 4856], ['odd-diffport', 4857], ['odd-crash5', 4859], ['odd-never', 4860], ['odd-ticker', 4861], ['odd-flood', 4862], ['odd-tree', 4863], ['vite-react', 4864], ['compound', 4865]];
    for (const [n, port] of list) window.__p[n] = await B.project(n, port);
    B.ok('projects added', Object.keys(window.__p).length === 10);
    B.ok('dev.autoStart is off by default', (await B.inv('cfg:studioGet')).settings['dev.autoStart'] === false);
    await T.sleep(300);
  });
})()
// ---
(async () => B.step('double clicks', async () => {
  const p = window.__p.static30;
  await B.popFor(p);
  const b = B.startBtn();
  b.click(); b.click(); b.click();
  const st = await B.waitReady(p.id, 8000);
  B.ok('three fast clicks on Start give one running server', !!st && st.port === 4855, st);
  await T.sleep(500);
  const l = (await B.inv('dev:list')).servers.filter(s => s.running);
  B.ok('exactly one server exists', l.length === 1, l.map(s => s.id + ':' + s.port));
  B.ok('no error is shown for the extra clicks', !B.warns(), B.warns());
  B.ok('the toast reports the start, not a complaint', /Dev server (running|starting) on :4855/.test(B.toast()), B.toast());
  const s = B.stopBtn();
  s.click(); s.click(); s.click();
  const off = await B.waitStopped(p.id, 8000);
  await T.sleep(500);
  B.ok('three fast clicks on Stop stop it once', !!off && !(await B.listening(4855)), off);
  B.ok('no error is shown for the extra stop clicks', !B.warns(), B.warns());
  B.ok('the toast says stopped', B.toast() === 'Dev server stopped', B.toast());
  // The backend, asked directly and at the same moment.
  const [a, c] = await Promise.all([B.inv('dev:start', { id: p.id, cwd: p.path, port: 4855 }), B.inv('dev:start', { id: p.id, cwd: p.path, port: 4855 })]);
  B.ok('two dev:start calls at once: both answer ok with the same server', a.ok && c.ok && a.port === 4855 && c.port === 4855 && a.pid === c.pid, [a, c]);
  const [x, y, z] = await Promise.all([B.inv('dev:stop', { id: p.id }), B.inv('dev:stop', { id: p.id }), B.inv('dev:stop', { id: p.id })]);
  B.ok('three dev:stop calls at once: all ok, port free', x.ok && y.ok && z.ok && x.portFree !== false && !(await B.listening(4855)), [x, y, z]);
  const again = await B.inv('dev:stop', { id: p.id });
  B.ok('stopping a stopped server is harmless', again.ok && again.stopped === false, again);
  B.ok('stopping an unknown project is harmless', (await B.inv('dev:stop', { id: 'no-such-project' })).ok === true && (await B.inv('dev:stop', {})).ok === true);
  await B.closePop();
}))()
// ---
(async () => B.step('stop while starting', async () => {
  const p = window.__p['odd-slow20']; // needs 20 s before it opens its port
  await B.popFor(p);
  await B.openPreview();
  T.click(B.startBtn());
  await T.until(() => B.pillText() === 'Starting…', 4000);
  B.ok('pill says "Starting…" with a spinner', B.pillText() === 'Starting…' && !!T.q('.spin', B.pill()), B.pillText());
  B.ok('popover says starting', B.head() === 'Dev server starting', B.head());
  const state = await T.until(() => T.q('.side-panel .pvx-state'), 4000);
  B.ok('preview shows the starting state', !!state && /Starting the dev server/.test(state.textContent) && !B.wv(), state && state.textContent.slice(0, 120));
  await T.until(() => /warming up/.test((T.q('.side-panel .pvx-tail') || {}).textContent || ''), 5000);
  B.ok('preview shows what the server printed so far', /warming up, this takes 20 seconds/.test((T.q('.side-panel .pvx-tail') || {}).textContent || ''), (T.q('.side-panel .pvx-tail') || {}).textContent);
  const stop = B.stopBtn();
  B.ok('Stop is offered and enabled while it is still starting', !!stop && !stop.disabled, stop && stop.outerHTML.slice(0, 120));
  const pid = (await B.status(p.id)).pid;
  B.ok('the process exists', !!pid, pid);
  T.click(stop);
  const off = await B.waitStopped(p.id, 12000);
  B.ok('it stops although it never became ready', !!off && off.error === null, off || await B.status(p.id));
  await T.until(() => B.pillText() === 'Start dev server', 4000);
  B.ok('pill back to "Start dev server"', B.pillText() === 'Start dev server', B.pillText());
  B.ok('popover says stopped, nothing red', B.head() === 'Dev server stopped' && !B.warns(), B.head() + ' | ' + B.warns());
  B.ok('preview shows the stopped state without an error', /Dev server is stopped/.test((T.q('.side-panel .pvx-state') || {}).textContent || '') && !T.q('.side-panel .pvx-err'), (T.q('.side-panel .pvx-state') || {}).textContent);
  await T.sleep(21000 - 6000 > 0 ? 3000 : 0);
  B.ok('port never opened', !(await B.listening(4856)));
  sessionStorage.setItem('b3.slowPid', String(pid)); // survives the reload steps further down
  // Stop from the preview's own button, right after Start (before dev:start has even answered).
  T.click(B.startBtn());
  const stop2 = await T.until(() => B.btn('Stop', T.q('.side-panel .pvx-state')), 4000);
  B.ok('the starting state in the preview has its own Stop', !!stop2);
  T.click(stop2);
  const off2 = await B.waitStatus(p.id, s => !s.running && !s.stopping && s.pid === null, 12000);
  await T.sleep(600);
  B.ok('stop pressed within the first second also works', !!off2 && B.pillText() === 'Start dev server' && !B.warns(), [off2 && off2.running, B.pillText(), B.warns()]);
  await B.closePop();
}))()
// ---
(async () => B.step('server on another port', async () => {
  const p = window.__p['odd-diffport'];
  await B.popFor(p);
  T.click(B.startBtn());
  const st = await B.waitReady(p.id, 15000);
  B.ok('ready', !!st, st);
  if (!st) return;
  B.ok('status knows the real port', st.port === 4858 && st.requestedPort === 4857 && st.url === 'http://localhost:4858', [st.port, st.requestedPort, st.url]);
  await T.until(() => B.pillText() === 'localhost:4858', 4000);
  B.ok('pill shows the port the server really uses', B.pillText() === 'localhost:4858', B.pillText());
  const note = T.qa('.devp .pvx-hint').map(h => h.textContent).find(t => /was asked for/.test(t));
  B.ok('popover explains the difference', note === 'Port 4857 was asked for, but the server is listening on 4858.', note);
  B.ok('the port field keeps what was asked for, without a warning', B.portIn().value === '4857' && !B.portIn().classList.contains('bad') && !/is used by/.test(B.warns()), B.portIn().value + ' ' + B.warns());
  B.ok('Restart is not presented as "new settings"', B.restartBtn().textContent.trim() === 'Restart', B.restartBtn().textContent);
  B.ok('the address row has the real port', (T.q('.devp .url-v') || {}).textContent === 'http://localhost:4858/', (T.q('.devp .url-v') || {}).textContent);
  B.ok('the page answers there', (await B.title(4858)) === 'odd diffport');
  await B.openPreview();
  const wv = await T.until(() => B.wv(), 6000);
  const t = wv && await B.waitText('#title', /odd diffport/, 8000);
  B.ok('the preview loads the page from the real port', !!t && /:4858\//.test(wv.getURL()), wv && wv.getURL());
  B.ok('the project remembers the port that was asked for, so the next start is the same', (await B.fresh(p.id)).dev.port === 4857, (await B.fresh(p.id)).dev);
  T.click(B.stopBtn());
  B.ok('stops, both ports free', !!(await B.waitStopped(p.id)) && !(await B.listening(4858)) && !(await B.listening(4857)));
  await B.closePop();
}))()
// ---
(async () => B.step('server dies on its own', async () => {
  const p = window.__p['odd-crash5']; // exits with code 7 five seconds after it started
  await B.popFor(p);
  await B.openPreview();
  T.click(B.startBtn());
  const st = await B.waitReady(p.id, 15000);
  B.ok('ready', !!st, st);
  const wv = await T.until(() => B.wv(), 6000);
  // The server lives only 5 s. On a loaded machine the preview may not get the page in that time; the point of this
  // step is what happens AFTER it dies, so a missing page here is recorded, not counted (the preview of a running
  // server is tested by b1 and b2).
  const shown = !!wv && !!(await B.waitText('#title', /odd crash5/, 4000));
  if (shown) B.ok('preview shows the page while it runs', true); else B.note('the page of the 5-second server was not shown before it died (machine too busy): not counted');
  await T.until(() => B.pillText() === 'localhost:4859', 3000);
  const dead = await B.waitStatus(p.id, s => !s.running, 12000);
  B.ok('the backend notices that it died', !!dead && dead.exitCode === 7, dead);
  await T.until(() => B.pillText() === 'Start dev server', 4000);
  B.ok('pill updates by itself', B.pillText() === 'Start dev server' && !T.q('.devdot.on', B.pill()), B.pillText());
  B.ok('popover says stopped and shows why', B.head() === 'Dev server stopped' && /stopped unexpectedly|stopped right after starting/.test(B.warns()) && /exit code 7/.test(B.warns()) && /B3 deliberate crash/.test(B.warns()), B.warns());
  B.ok('the log is kept, with the last words of the server', /ready on http:\/\/localhost:4859/.test(B.logText()) && /B3 deliberate crash after five seconds/.test(B.logText()), B.logText().slice(-300));
  const state = await T.until(() => T.q('.side-panel .pvx-state'), 4000);
  B.ok('preview switches to the stopped state (no dead page left)', !!state && /Dev server is stopped/.test(state.textContent) && !B.wv(), state && state.textContent.slice(0, 200));
  B.ok('preview shows the reason and the last output', /exit code 7/.test((T.q('.side-panel .pvx-err') || {}).textContent || '') && /deliberate crash/.test((T.q('.side-panel .pvx-tail') || {}).textContent || ''), (T.q('.side-panel .pvx-err') || {}).textContent);
  B.ok('the port is free again', !(await B.listening(4859)));
  B.ok('Start is offered again in both places', !!B.startBtn() && !B.startBtn().disabled && !!B.btn('Start on :4859', state));
  window.__shotCrash = true;
}))()
// ---
(async () => (window.__shotCrash ? B.shot('b3-a2-died') : 'INFO no screenshot'))()
// ---
(async () => B.step('never ready', async () => {
  await B.closePop(); await B.closePanel();
  const p = window.__p['odd-never'];
  await B.popFor(p);
  T.click(B.startBtn());
  await T.sleep(4500); // dev:start gives up waiting after 3 s and answers "not ready yet"
  const st = await B.status(p.id);
  B.ok('still running, not ready', st.running && !st.ready, st);
  B.ok('pill keeps saying "Starting…"', B.pillText() === 'Starting…', B.pillText());
  B.ok('popover: starting, with Stop and its output', B.head() === 'Dev server starting' && !!B.stopBtn() && !B.stopBtn().disabled && /never opens a port/.test(B.logText()), B.logText());
  B.ok('the toast did not claim it is running', !/running on/.test(B.toast()), B.toast());
  B.ok('no address is shown yet', !T.q('.devp .devp-urls'));
  T.click(B.stopBtn());
  B.ok('stops', !!(await B.waitStopped(p.id)));
  await B.closePop();
}))()
// ---
(async () => B.step('log panel', async () => {
  const p = window.__p['odd-ticker']; // 260 coloured lines at once, then one line every 400 ms
  await B.popFor(p);
  T.click(B.startBtn());
  await B.waitReady(p.id, 15000);
  const pre = T.q('.devp .logs');
  await T.until(() => /tick 6\b/.test(pre.textContent), 8000);
  const lines = () => pre.textContent.split('\n');
  B.ok('escape codes are stripped', !/\u001b|\[3\dm|\[0m/.test(pre.textContent) && lines().includes('fill 260') && lines().some(l => /^tick \d+$/.test(l)), lines().slice(-3));
  B.ok('the panel shows the last 200 lines at most', lines().length === 200, lines().length);
  const ticks = () => lines().filter(l => /^tick \d+$/.test(l)).map(l => +l.slice(5));
  const consecutive = (a) => a.every((n, i) => i === 0 || n === a[i - 1] + 1);
  B.ok('no line is shown twice and none is missing', consecutive(ticks()) && new Set(lines().filter(l => /^fill/.test(l))).size === lines().filter(l => /^fill/.test(l)).length, ticks());
  const atBottom = () => pre.scrollHeight - pre.scrollTop - pre.clientHeight;
  B.ok('the panel is a scroll box, not a growing block', pre.clientHeight <= 200 && pre.scrollHeight > pre.clientHeight * 3, [pre.clientHeight, pre.scrollHeight]);
  B.ok('it is scrolled to the newest line', atBottom() < 3, atBottom());
  const n0 = ticks().length;
  await T.until(() => ticks().length >= n0 + 3, 4000);
  B.ok('it follows new output', atBottom() < 3 && ticks().length >= n0 + 3, atBottom());
  pre.scrollTop = 100; pre.dispatchEvent(new Event('scroll', { bubbles: true }));
  await T.sleep(100);
  const n1 = ticks().length ? ticks()[ticks().length - 1] : 0;
  await T.until(() => ticks()[ticks().length - 1] >= n1 + 3, 4000);
  B.ok('after scrolling up it stays where the person is reading', pre.scrollTop <= 100 && atBottom() > 100, [pre.scrollTop, atBottom()]);
  pre.scrollTop = pre.scrollHeight; pre.dispatchEvent(new Event('scroll', { bubbles: true }));
  await T.sleep(100);
  const n2 = ticks()[ticks().length - 1];
  await T.until(() => ticks()[ticks().length - 1] >= n2 + 2, 4000);
  B.ok('back at the bottom it follows again', atBottom() < 3, atBottom());
  const copy = T.q('.devp .pvx-loghead .ibtn');
  window.__clip = null;
  const before = pre.textContent;
  T.click(copy); await T.sleep(60);
  B.ok('Copy copies the output as plain text', typeof window.__clip === 'string' && window.__clip.split('\n').length === 200 && (window.__clip === before || window.__clip === pre.textContent) && !/\u001b/.test(window.__clip), (window.__clip || '').slice(-60));
  B.ok('Copy confirms with a toast', B.toast() === 'Output copied', B.toast());
  // Close and open the popover: the log is there again, still without doubles.
  await B.closePop(); await T.sleep(1300);
  await B.openPop();
  const pre2 = await T.until(() => T.q('.devp .logs'), 3000);
  await T.sleep(1500);
  const t2 = pre2.textContent.split('\n').filter(l => /^tick \d+$/.test(l)).map(l => +l.slice(5));
  B.ok('reopening the popover shows the log again, complete and without doubles', t2.length > 5 && consecutive(t2) && pre2.textContent.split('\n').length === 200, t2.slice(-8));
  B.ok('a reopened log starts at the newest line', pre2.scrollHeight - pre2.scrollTop - pre2.clientHeight < 3, pre2.scrollHeight - pre2.scrollTop - pre2.clientHeight);
  const full = await B.status(p.id);
  B.ok('the backend keeps the same 200 for the status', full.log.length === 200, full.log.length);
  T.click(B.stopBtn());
  await B.waitStopped(p.id);
  await T.until(() => /Server stopped\.\s*$/.test(T.q('.devp .logs').textContent), 3000);
  B.ok('after Stop the log stays and Copy still works', /Server stopped\.\s*$/.test(T.q('.devp .logs').textContent) && !T.q('.devp .pvx-loghead .ibtn').disabled);
  await B.closePop();
}))()
// ---
(async () => B.step('flood + secrets', async () => {
  const p = window.__p['odd-flood']; // 800 coloured lines with links, then prints an environment secret
  await B.popFor(p);
  T.click(B.startBtn());
  await B.waitReady(p.id, 15000);
  const pre = T.q('.devp .logs');
  await T.until(() => /FLOOD-END/.test(pre.textContent), 8000);
  await T.sleep(600);
  const L = pre.textContent.split('\n');
  B.ok('800 lines arrive without freezing the window; 200 are shown', L.length === 200 && L[L.length - 1] === 'FLOOD-END', [L.length, L[L.length - 1]]);
  B.ok('colours and terminal links are stripped', L.includes('FLOOD line 0800 link') && !/\u001b|\u0007|\]8;;/.test(pre.textContent), L[L.length - 3]);
  B.ok('a secret from the environment is masked', L.includes('SECRET_CHECK ***') && !pre.textContent.includes('b3-secret-value'), L[L.length - 2]);
  const nums = L.filter(l => /^FLOOD line/.test(l)).map(l => +l.slice(11, 15));
  B.ok('the lines are in order, none doubled', nums.every((n, i) => i === 0 || n === nums[i - 1] + 1), nums.slice(0, 5));
  T.click(B.stopBtn()); await B.waitStopped(p.id); await B.closePop();
}))()
// ---
(async () => B.step('custom command', async () => {
  const p = window.__p['odd-ticker'];
  await B.popFor(p);
  const cmd = B.cmdIn();
  B.ok('the detected command is in the field', cmd.value === 'npm run dev', cmd.value);
  const tryCmd = async (text) => {
    T.type(B.cmdIn(), text); await T.sleep(80);
    const before = B.warns();
    T.click(B.startBtn());
    await T.until(() => B.warns() && B.warns() !== before && !T.q('.devp .devp-actions .spin'), 5000);
    await T.sleep(120);
    return B.warns();
  };
  const cases = [
    ['node server.cjs ok & calc', /contains "&", which is not allowed/],
    ['node server.cjs ok && calc', /contains "&", which is not allowed/],
    ['node server.cjs ok | more', /contains "\|", which is not allowed/],
    ['node server.cjs ok > out.txt', /contains ">", which is not allowed/],
    ['node server.cjs ok < in.txt', /contains "<", which is not allowed/],
    ['node server.cjs ^ok', /contains "\^", which is not allowed/],
    ['node server.cjs `whoami`', /contains "`", which is not allowed/],
    ['node server.cjs %USERNAME%', /percent sign/],
    ['node\tserver.cjs ok', /control characters/],
    ['node "server.cjs ok', /quote that is never closed/],
    ["node 'server.cjs ok", /quote that is never closed/],
    ['b3-no-such-program --flag', /The program "b3-no-such-program" was not found/],
    ['npm run b3-no-such-script', /There is no "b3-no-such-script" script in package\.json/],
    ['server.cjs', /was not found|not a program that can be started directly/],
  ];
  for (const [text, re] of cases) {
    const w = await tryCmd(text);
    B.ok(`refused: ${JSON.stringify(text)}`, re.test(w), w);
  }
  const st0 = await B.status(p.id);
  B.ok('none of the refused commands started anything', !st0.running && !(await B.listening(4861)), st0);
  B.ok('a refused command is not saved', ((await B.fresh(p.id)).dev.cmd || '') === 'npm run dev', (await B.fresh(p.id)).dev);
  const link = B.btn('Use the detected command', T.q('.devp'));
  B.ok('"Use the detected command" is offered while the field differs', !!link);
  T.click(link); await T.sleep(100);
  B.ok('it puts the detected command back and clears the error', B.cmdIn().value === 'npm run dev' && !B.warns() && !B.btn('Use the detected command', T.q('.devp')), B.cmdIn().value + ' | ' + B.warns());
  // A valid command of our own.
  T.type(B.cmdIn(), 'node server.cjs ok'); await T.sleep(80);
  T.click(B.startBtn());
  const st = await B.waitReady(p.id, 15000);
  B.ok('a plain custom command starts', !!st && st.cmd === 'node server.cjs ok' && st.port === 4861, st);
  B.ok('it serves its own page (the port came from Studio)', (await B.title(4861)) === 'odd ok', await B.title(4861));
  B.ok('the custom command is remembered for the project', (await B.fresh(p.id)).dev.cmd === 'node server.cjs ok', (await B.fresh(p.id)).dev);
  // Changing the command while it runs offers a restart with new settings.
  T.type(B.cmdIn(), 'node server.cjs ticker'); await T.sleep(100);
  B.ok('editing the command of a running server offers "Restart with new settings"', B.restartBtn().textContent.trim() === 'Restart with new settings');
  T.click(B.restartBtn());
  const st2 = await B.waitStatus(p.id, s => s.ready && s.cmd === 'node server.cjs ticker', 20000);
  B.ok('restart runs the new command', !!st2 && (await B.title(4861)) === 'odd ticker', st2 || await B.status(p.id));
  B.ok('and remembers it', (await B.fresh(p.id)).dev.cmd === 'node server.cjs ticker', (await B.fresh(p.id)).dev);
  T.click(B.stopBtn()); await B.waitStopped(p.id); await B.closePop();
  // Asked directly, the backend refuses the same things (a button is not a safety barrier).
  const direct = await Promise.all(['node x & calc', 'a|b', 'a>b', 'a<b', 'a^b', 'a`b`', '%COMSPEC% /c calc', 'node x\ncalc', 'node x\r\ncalc', 'x'.repeat(1001)].map(c => B.inv('dev:start', { id: 'b3-cmd', cwd: p.path, port: 4861, cmd: c })));
  B.ok('the backend refuses every unsafe command itself', direct.every(r => r.ok === false && typeof r.error === 'string'), direct.map(r => r.ok + ':' + String(r.error).slice(0, 40)));
  // Nothing of the refused commands may run, and the stopped ticker must be gone. On a loaded machine its process can
  // take a few seconds to end after Stop returns, so: free within 10 s, and what still held it is named.
  let held = await B.listening(4861);
  for (let i = 0; i < 20 && held; i++) { await T.sleep(500); held = await B.listening(4861); }
  B.ok('and still nothing runs (port 4861 free within 10 s)', !held, held);
}))()
// ---
(async () => { await B.setting('dev.autoStart', true); await B.select(window.__p.static30); await T.sleep(300); return 'reload'; })()
// ---
(async () => {
  await B.boot();
  return B.step('autoStart on', async () => {
    const list = (await B.inv('projects:list')).projects;
    window.__p = Object.fromEntries(list.map(p => [p.name.replace(/^b3 /, ''), p]));
    const p = window.__p.static30;
    await T.until(() => T.q('.pgroup.cur'), 5000);
    B.ok('the last project is selected again after a reload', ((T.q('.pgroup.cur .pname') || {}).textContent || '') === 'b3 static30', (T.q('.pgroup.cur .pname') || {}).textContent);
    const st = await B.waitReady(p.id, 10000);
    B.ok('dev.autoStart on: the server of the open project starts by itself', !!st && st.port === 4855, st || await B.status(p.id));
    await T.until(() => B.pillText() === 'localhost:4855', 4000);
    B.ok('pill shows it running', B.pillText() === 'localhost:4855', B.pillText());
    const others = (await B.inv('dev:list')).servers.filter(s => s.running && s.id !== p.id);
    B.ok('only the open project was started, not every project', others.length === 0, others.map(s => s.id));
    // One automatic start per session: after a manual stop it stays stopped.
    await B.popFor(p);
    T.click(B.stopBtn());
    await B.waitStopped(p.id);
    await T.sleep(2500);
    B.ok('after a manual Stop it is not started again behind the person\'s back', !(await B.status(p.id)).running);
    // Selecting another project starts that one (first time it is opened).
    await B.closePop();
    await B.select(window.__p.compound);
    const st2 = await B.waitReady(window.__p.compound.id, 25000);
    B.ok('opening another project starts its server too', !!st2 && st2.port === 4865, st2);
    await B.select(window.__p.nomodules || window.__p.static30);
    await B.inv('dev:stop', { id: window.__p.compound.id });
    await B.setting('dev.autoStart', false);
  });
})()
// ---
(async () => { await B.stopAll(); await B.select(window.__p.static30); await T.sleep(300); return 'reload'; })()
// ---
(async () => {
  await B.boot();
  return B.step('autoStart off', async () => {
    const list = (await B.inv('projects:list')).projects;
    window.__p = Object.fromEntries(list.map(p => [p.name.replace(/^b3 /, ''), p]));
    await T.until(() => T.q('.pgroup.cur') && B.pill(), 6000);
    await T.sleep(3000);
    const st = await B.status(window.__p.static30.id);
    B.ok('dev.autoStart off: nothing starts by itself', !st.running && B.pillText() === 'Start dev server', [st.running, B.pillText()]);
    B.ok('no server at all is running', !(await B.inv('dev:list')).servers.some(s => s.running));
  });
})()
// ---
(async () => B.step('remembered per project', async () => {
  // Three projects, three different sets of choices, made through the popover.
  const a = window.__p.static30, b = window.__p['vite-react'], c = window.__p['odd-tree'];
  await B.popFor(a);
  await B.typePort('4866'); T.click(B.lanToggle()); await T.sleep(60);
  T.click(B.startBtn());
  B.ok('static: started on 4866 with the phone option', !!(await B.waitStatus(a.id, s => s.ready && s.port === 4866 && s.lan, 8000)));
  T.click(B.stopBtn()); await B.waitStopped(a.id);
  await B.popFor(b);
  B.ok('another project still has its own port and toggle', B.portIn().value === '4864' && B.lanToggle().getAttribute('aria-pressed') === 'false', [B.portIn().value, B.lanToggle().getAttribute('aria-pressed')]);
  T.click(B.startBtn());
  const sv = await B.waitReady(b.id, 30000);
  B.ok('vite: started on 4864', !!sv && sv.port === 4864, sv);
  await B.popFor(c);
  T.type(B.cmdIn(), 'node server.cjs tree'); await T.sleep(60);
  T.click(B.startBtn());
  const sc = await B.waitReady(c.id, 15000);
  B.ok('tree: started with a custom command on 4863', !!sc && sc.cmd === 'node server.cjs tree', sc);
  await B.popFor(a);
  B.ok('back on the first project: its own port and toggle are shown', B.portIn().value === '4866' && B.lanToggle().getAttribute('aria-pressed') === 'true', [B.portIn().value, B.lanToggle().getAttribute('aria-pressed')]);
  await B.closePop();
  const dev = (id) => B.fresh(id).then(p => p.dev);
  const da = await dev(a.id), db = await dev(b.id), dc = await dev(c.id);
  B.ok('saved: static30 port 4866, phone on', da.port === 4866 && da.lan === true, da);
  B.ok('saved: vite-react port 4864, phone off', db.port === 4864 && db.lan === false && db.cmd === 'npm run dev', db);
  B.ok('saved: odd-tree custom command', dc.port === 4863 && dc.cmd === 'node server.cjs tree', dc);
  B.ok('saved: odd-ticker keeps its custom command from before', (await dev(window.__p['odd-ticker'].id)).cmd === 'node server.cjs ticker');
}))()
// ---
(async () => {
  // Leave two servers running: a real Vite (npm > cmd > node > esbuild) and a server whose listener is a grandchild.
  const b = window.__p['vite-react'], c = window.__p['odd-tree'];
  const sb = await B.status(b.id), sc = await B.status(c.id);
  const tree = sc.log.join('\n');
  const info = { vite: { pid: sb.pid, port: sb.port, running: sb.running }, tree: { pid: sc.pid, port: sc.port, running: sc.running, wrapper: +(/wrapper pid (\d+)/.exec(tree) || [])[1], leaf: +(/leaf pid (\d+)/.exec(tree) || [])[1] }, slowPid: +sessionStorage.getItem('b3.slowPid') || 0 };
  const owners = (await B.inv('dev:ports', { fresh: true })).ports.filter(p => p.port === 4863 || p.port === 4864);
  info.owners = owners;
  return [T.ok('two servers are running when the app closes', sb.running && sc.running && owners.length === 2, JSON.stringify(info)), 'LEFT-RUNNING ' + JSON.stringify(info), T.health('before exit'), T.sum()].join('\n');
})()
