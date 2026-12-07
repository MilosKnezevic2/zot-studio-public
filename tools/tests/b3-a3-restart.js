// b3 A3: a second start of the app with the profile that b3-a2-dev left behind.
// Run after b3-a2-dev has finished:  tools\tests\b3-bg.bat b3-a3-restart - app-b3-a2-dev
// Checks that nothing of the first run survived its exit and that port / phone option / command are remembered.
// ---
(async () => {
  await B.boot();
  return B.step('after a restart', async () => {
    const list = (await B.inv('projects:list')).projects;
    const P = Object.fromEntries(list.map(p => [p.name.replace(/^b3 /, ''), p]));
    window.__p = P;
    B.ok('the projects of the first run are still there', list.length === 10, list.map(p => p.name));
    if (list.length !== 10) return;
    const l = await B.inv('dev:list');
    B.ok('a fresh start knows no running server', (l.servers || []).length === 0, l.servers);
    const ports = (await B.inv('dev:ports', { fresh: true })).ports.filter(x => x.port >= 4855 && x.port <= 4869);
    B.ok('ports 4855-4869 are free: the servers of the closed app are gone', ports.length === 0, ports);
    B.ok('saved: static30 port 4866, phone on', P.static30.dev.port === 4866 && P.static30.dev.lan === true, P.static30.dev);
    B.ok('saved: vite-react port 4864, phone off', P['vite-react'].dev.port === 4864 && P['vite-react'].dev.lan === false, P['vite-react'].dev);
    B.ok('saved: odd-tree command', P['odd-tree'].dev.cmd === 'node server.cjs tree' && P['odd-tree'].dev.port === 4863, P['odd-tree'].dev);
    B.ok('saved: odd-ticker command', P['odd-ticker'].dev.cmd === 'node server.cjs ticker' && P['odd-ticker'].dev.port === 4861, P['odd-ticker'].dev);
    const s = (await B.inv('cfg:studioGet')).settings;
    B.ok('settings survived: autoStart off, responsive check off', s['dev.autoStart'] === false && s['quality.responsive'] === false, [s['dev.autoStart'], s['quality.responsive']]);
    await T.until(() => T.q('.pgroup.cur') && B.pill(), 6000);
    B.ok('the project that was open last is open again', ((T.q('.pgroup.cur .pname') || {}).textContent || '') === 'b3 static30', (T.q('.pgroup.cur .pname') || {}).textContent);
    await T.sleep(2500);
    B.ok('with autoStart off nothing was started', !(await B.inv('dev:list')).servers.some(x => x.running) && B.pillText() === 'Start dev server', B.pillText());
  });
})()
// ---
(async () => B.step('popover shows what was saved', async () => {
  const P = window.__p;
  await B.popFor(P.static30);
  B.ok('static30: port 4866 and the phone toggle on', B.portIn().value === '4866' && B.lanToggle().getAttribute('aria-pressed') === 'true' && B.startBtn().textContent.trim() === 'Start on :4866', [B.portIn().value, B.lanToggle().getAttribute('aria-pressed')]);
  await B.popFor(P['vite-react']);
  B.ok('vite-react: port 4864, toggle off, detected command', B.portIn().value === '4864' && B.lanToggle().getAttribute('aria-pressed') === 'false' && B.cmdIn().value === 'npm run dev', [B.portIn().value, B.cmdIn().value]);
  await B.popFor(P['odd-tree']);
  B.ok('odd-tree: the custom command is in the field', B.cmdIn().value === 'node server.cjs tree' && B.portIn().value === '4863', B.cmdIn().value);
  B.ok('and the detected one is one click away', !!B.btn('Use the detected command', T.q('.devp')));
  // The saved choices really are what gets started.
  T.click(B.startBtn());
  const st = await B.waitReady(P['odd-tree'].id, 15000);
  B.ok('Start uses the saved command and port', !!st && st.cmd === 'node server.cjs tree' && st.port === 4863, st);
  T.click(B.stopBtn()); await B.waitStopped(P['odd-tree'].id);
  await B.popFor(P.static30);
  T.click(B.startBtn());
  const ss = await B.waitReady(P.static30.id, 8000);
  const ip = (await B.inv('dev:lanIp')).ip;
  B.ok('static30 starts on 4866 with the phone address', !!ss && ss.port === 4866 && ss.lan === true && ss.lanUrl === 'http://' + ip + ':4866', ss);
  const img = await T.until(() => T.q('.devp .lan img.qr'), 4000);
  B.ok('its QR code decodes to that address', (await B.qr(img)) === 'http://' + ip + ':4866/', await B.qr(img));
  T.click(B.stopBtn()); await B.waitStopped(P.static30.id);
  await B.closePop();
}))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
