// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000);
  T.click(T.q('.side-btn.icon')); await T.until(() => T.q('.modal'));
  T.click(T.text('.modal .btn', 'Choose')); await T.until(() => (T.q('.modal .path-row input') || {}).value);
  T.click(T.qa('.modal .opt')[2]); await T.sleep(1500);
  return 'shot:' + 'tools/tests/out/s-newproject.png';
})()
// ---
(async () => {
  T.click(T.qa('.modal .opt')[0]); await T.sleep(150);
  T.click(T.text('.modal .btn.primary', 'Create project'));
  await T.until(() => !T.q('.modal') && T.q('.pgroup.cur'), 15000);
  window.__p = (await window.zot.invoke('projects:list', {})).projects[0];
  const ta = T.q('.composer textarea'); T.type(ta, 'Please change the header [tools]'); await T.sleep(80); T.key('Enter', {}, ta);
  await T.until(() => T.qa('.amsg').some(a => /Fake answer/.test(a.textContent)) && !T.q('.send.stop'), 15000);
  await window.zot.invoke('dev:start', { id: window.__p.id, cwd: window.__p.path, port: 4741 });
  T.click(T.tab('Preview'));
  await T.until(() => T.q('.side-panel webview'), 8000);
  await T.sleep(6000);
  return 'shot:' + 'tools/tests/out/s-preview.png';
})()
// ---
(async () => { T.click(T.tab('Changes')); await T.sleep(1500); return 'shot:' + 'tools/tests/out/s-changes.png'; })()
// ---
(async () => { T.click(T.tab('Git')); await T.sleep(1500); return 'shot:' + 'tools/tests/out/s-git.png'; })()
// ---
(async () => { T.click(T.tab('Git')); await T.sleep(200); const b = T.q('.sbar [class*=dev]'); if (b) (b.closest('button') || b).click(); await T.sleep(1500); return 'shot:' + 'tools/tests/out/s-dev.png'; })()
// ---
(async () => { T.key('Escape', {}, document.body); await T.sleep(200); T.click(T.q('.side-foot .ibtn[title=Settings]')); await T.sleep(2000); return 'shot:' + 'tools/tests/out/s-settings.png'; })()
// ---
(async () => { T.key('Escape', {}, document.body); await T.sleep(300); T.click(T.tab('Devices')); await T.sleep(5000); return 'shot:' + 'tools/tests/out/s-board.png'; })()
// ---
(async () => { await window.zot.invoke('dev:stop', { id: window.__p.id }); return 'done'; })()
