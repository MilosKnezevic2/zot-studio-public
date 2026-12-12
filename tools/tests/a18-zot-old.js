// a18: a zot older than the tested version. The scripted zot reports 0.4.10 (ZOT_STUDIO_TEST_ZOT_VERSION in
// a18-zot-old.env.bat): the warning bar names both versions, Settings, About says it on the zot row, and a chat still
// gets its answer. Throwaway profile and folder (app-bg.bat). Run: tools\tests\app-bg.bat a18-zot-old
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const want = 'Zot Studio was tested with zot 0.4.86 or newer. This computer has zot 0.4.10. Update zot to avoid errors.';
  const bar = await T.until(() => T.qa('.notice-txt').find(n => n.textContent.includes('tested with zot')), 10000);
  out.push(T.ok('the warning bar shows the old zot text', !!bar && bar.textContent.trim() === want, bar ? bar.textContent : 'no bar'));
  const info = await window.zot.invoke('app:info', {});
  out.push(T.ok('app:info reports zotMin, zotSupported false and the version', info.ok && info.zotMin === '0.4.86' && info.zotSupported === false && info.zotVersion === '0.4.10' && info.zotFound === true, JSON.stringify({ min: info.zotMin, sup: info.zotSupported, v: info.zotVersion })));
  const re = await window.zot.invoke('app:recheck', {});
  const n = await window.zot.invoke('app:notices', {});
  const old = (n.notices || []).filter(x => x.id === 'zot-old');
  out.push(T.ok('a recheck keeps exactly one warning', re.ok && re.supported === false && old.length === 1 && old[0].level === 'warn', JSON.stringify({ sup: re.supported, n: old.length })));
  out.push(T.health('warning bar'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.click('.side-foot .ibtn[title=Settings]');
  out.push(T.ok('Settings opens', !!(await T.until(() => T.q('.zs-win'), 6000)), ''));
  const about = T.qa('.zs-nav-i').find(b => b.textContent.trim() === 'About');
  if (about) about.click();
  const row = await T.until(() => T.qa('.zs-win .zs-row-l').find(r => /^zot /.test(r.textContent.trim())), 8000);
  const label = row ? row.textContent.trim() : '';
  out.push(T.ok('About shows the version as older than the tested one', label === 'zot 0.4.10, older than the tested version (0.4.86)', label));
  out.push(T.health('about'));
  // The first Escape may only leave the search field; the window closes on the next one.
  for (let i = 0; i < 3 && T.q('.zs-win'); i++) { T.key('Escape', {}, document.activeElement || T.q('.zs-win')); await T.sleep(300); }
  out.push(T.ok('Settings closes', !!(await T.until(() => !T.q('.zs-win'), 4000)), ''));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), JSON.stringify(add).slice(0, 160)));
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a18-zot-old'));
  await T.until(newIn, 8000); T.click(newIn());
  await T.sleep(1200);
  const exits = [];
  const off = window.zot.on('run:exit', (p) => exits.push(p));
  const ta = T.q('.composer textarea');
  T.type(ta, 'Hello from a18'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  const ex = await T.until(() => exits[0], 30000);
  const last = await T.until(() => T.qa('.amsg').find(m => /Fake answer to: Hello from a18/.test(m.textContent)), 10000);
  await T.until(() => !T.q('.send.stop'), 10000);
  off();
  out.push(T.ok('the run of the scripted zot ends with exit code 0', !!ex && ex.code === 0, JSON.stringify(ex || null).slice(0, 200)));
  out.push(T.ok('a chat message still gets an answer from the scripted zot', !!last, T.qa('.amsg').map(m => m.textContent.slice(0, 60)).join(' | ')));
  out.push(T.ok('nothing is still running', !T.q('.send.stop'), ''));
  out.push(T.health('chat'));
  return out.join('\n');
})()
// ---
(async () => T.sum())()
