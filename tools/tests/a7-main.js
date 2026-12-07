// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000);
  T.click(T.q('.side-btn.icon')); await T.until(() => T.q('.modal'));
  T.click(T.text('.modal .btn', 'Choose')); await T.until(() => (T.q('.modal .path-row input') || {}).value);
  T.click(T.qa('.modal .opt')[0]); await T.sleep(150);
  T.click(T.text('.modal .btn.primary', 'Create project'));
  await T.until(() => !T.q('.modal') && T.q('.pgroup.cur'), 15000);
  const p = (await window.zot.invoke('projects:list', {})).projects[0];
  window.__p = p;
  const r = await window.zot.invoke('dev:start', { id: p.id, cwd: p.path, port: 4751 });
  await T.sleep(1500);
  const lab = await window.zot.invoke('preview:lab', { id: p.id, name: p.name, cwd: p.path, origin: 'http://localhost:4751', path: '/', w: 393 });
  return T.ok('lab window requested', r.ok && lab.ok, JSON.stringify([r, lab]).slice(0, 300));
})()
// ---
'wait:22000'
// ---
(async () => { await window.zot.invoke('dev:stop', { id: window.__p.id }); return T.health('main window after the lab') + '\n' + T.sum(); })()
