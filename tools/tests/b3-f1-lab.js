// b3 F1, main window side: opens the Preview Lab for the crafted site and waits while tools\tests\b3-f1-lab-steps.js
// runs inside the Lab. The Lab tells it is finished by writing a marker into the project's saved dev settings
// (projects:update), which this window can read. Then: the Lab when the server stops, and a second Lab.
// Run: tools\tests\b3-bg.bat b3-f1-lab tools\tests\b3-f1-lab-steps.js      Ports 4873-4879 (crafted; started on 4873 = its variant 0: no robots, no sitemap).
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', true);
  return B.step('boot', async () => {
    localStorage.removeItem('zs.myDevices');
    const p = window.__craft = await B.project('craft', 4873, { path: '/bk', lan: true });
    await B.select(p);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4873, lan: true });
    const st = await B.waitReady(p.id, 20000);
    B.ok('crafted server started, open to the network', r.ok && !!st && /^http:\/\/\d+\.\d+\.\d+\.\d+:4873$/.test(st.lanUrl), st && st.lanUrl);
    window.__lan = st && st.lanUrl;
    await B.openPreview();
    await T.until(() => B.wv(), 8000);
    await B.waitJs('document.title', v => v === 'Breaks', 10000);
    // "Open Lab": what it hands over (project, address, page, width) is checked inside the Lab itself
    window.__w = B.widthIn().value;
    T.click(B.btn('Open Lab', T.q('.side-panel')));
    await T.sleep(300);
    B.ok('"Open Lab" opens the Lab and says so', /Preview Lab opened/.test(B.toast()), B.toast());
  });
})()
// ---
(async () => {
  // wait for the Lab steps (up to 4 minutes); they end by saving dev.path = '/lab-done'
  const t0 = Date.now();
  for (;;) {
    const p = await B.fresh(window.__craft.id);
    if (p && p.dev && p.dev.path === '/lab-done') break;
    if (Date.now() - t0 > 240000) break;
    await T.sleep(1000);
  }
  return B.step('the Lab finished its steps', async () => {
    const p = await B.fresh(window.__craft.id);
    B.ok('the Lab steps ran to the end', p.dev.path === '/lab-done', p.dev);
    B.note('lab steps took ' + Math.round((Date.now() - t0) / 1000) + ' s');
    B.ok('the main window stayed healthy meanwhile', !T.q('.crash') && (await B.inv('app:info')).ok);
    // the Lab used its own storage partition: the main preview is untouched
    B.ok('the main preview still shows its page', (await B.js('document.title')) === 'Breaks', await B.js('document.title'));
  });
})()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
