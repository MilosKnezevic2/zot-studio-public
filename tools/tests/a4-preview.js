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
  return [T.ok('static site detected as a web project', !!p.dev, JSON.stringify(p.dev)), T.ok('Preview tab offered', !!(await T.until(() => T.tab('Preview'), 4000))), T.health('web project')].join('\n');
})()
// ---
(async () => {
  const out = [];
  const pill = await T.until(() => T.q('.sbar .devpill, .sbar [class*=dev]'), 5000);
  out.push(T.ok('dev pill in the status bar', !!pill, (T.q('.sbar') || {}).textContent));
  const r = await window.zot.invoke('dev:start', { id: window.__p.id, cwd: window.__p.path, port: 4731 });
  out.push(T.ok('dev server starts', r.ok, JSON.stringify(r).slice(0, 300)));
  const st = await T.until(async () => null, 10) || await (async () => { for (let i = 0; i < 40; i++) { const s = await window.zot.invoke('dev:status', { id: window.__p.id }); if (s.ready) return s; await T.sleep(250); } return null; })();
  window.__st = st;
  out.push(T.ok('server ready with a url', !!(st && st.url), JSON.stringify(st).slice(0, 200)));
  const second = await window.zot.invoke('dev:start', { id: 'other', cwd: window.__p.path, port: st ? st.port : 4731 });
  out.push(T.ok('busy port is refused with a suggestion', second.ok === false && !!second.suggestion, JSON.stringify(second).slice(0, 200)));
  await T.sleep(1200);
  out.push(T.ok('status bar shows the address', /localhost|127\.0\.0\.1/.test((T.q('.sbar') || {}).textContent || ''), (T.q('.sbar') || {}).textContent));
  out.push(T.health('server running'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.click(T.tab('Preview'));
  const wv = await T.until(() => T.q('.side-panel webview'), 8000);
  out.push(T.ok('preview shows a webview', !!wv, (T.q('.side-panel') || {}).textContent ? T.q('.side-panel').textContent.slice(0, 200) : ''));
  const loaded = await T.until(() => { try { return wv && /Fixture home/.test(wv.getTitle()); } catch { return false; } }, 10000);
  out.push(T.ok('the real page loaded', !!loaded, (() => { try { return wv.getURL() + ' ' + wv.getTitle(); } catch (e) { return e.message; } })()));
  let node = 'n/a';
  try { node = await wv.executeJavaScript('typeof require + typeof process + typeof window.zot'); } catch (e) { node = 'ERR ' + e.message; }
  out.push(T.ok('page inside the preview has no Node or app access', node === 'undefinedundefinedundefined', node));
  out.push(T.health('preview open'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  const origin = new URL(window.__st.url).origin;
  const scan = await window.zot.invoke('site:scan', { id: 'test-scan', baseUrl: origin, widths: [360, 1280], maxPages: 5 });
  out.push(T.ok('site scan finishes', scan.ok, JSON.stringify(scan).slice(0, 300)));
  out.push(T.ok('both pages found', scan.pages && scan.pages.length === 2, JSON.stringify(scan.pages)));
  const ov = (scan.issues || []).find(i => i.type === 'overflow' && i.path === '/');
  out.push(T.ok('overflow reported on / at 360 only', !!ov && ov.widths.includes(360) && !ov.widths.includes(1280), JSON.stringify(scan.issues).slice(0, 400)));
  out.push(T.ok('about page has no layout error', !(scan.issues || []).some(i => /about/.test(i.path) && i.sev === 'error')));
  const seo = await window.zot.invoke('seo:scan', { baseUrl: origin, paths: ['/', '/about.html'] });
  out.push(T.ok('seo scan returns a score', seo.ok && typeof seo.score === 'number' && seo.pages.length === 2, JSON.stringify(seo).slice(0, 300)));
  out.push(T.ok('seo notices the missing description on about', seo.ok && seo.pages[1].checks.some(c => !c.ok), ''));
  const bad = await Promise.all([window.zot.invoke('site:scan', { id: 'x1', baseUrl: 'file:///C:/Windows/win.ini', widths: [360] }), window.zot.invoke('seo:scan', { baseUrl: 'file:///C:/Windows/win.ini', paths: ['/'] }), window.zot.invoke('dev:start', { id: 'z', cwd: window.__p.path, port: 80 }), window.zot.invoke('dev:start', { id: 'z', cwd: window.__p.path, port: 4999, cmd: 'node x.js & calc' })]);
  out.push(T.ok('unsafe targets and commands refused', bad.every(b => b.ok === false), JSON.stringify(bad).slice(0, 400)));
  // The panel's own problem list should show the overflow too.
  const row = await T.until(() => /overflow|wider|sticks out|scroll/i.test((T.q('.side-panel') || {}).textContent || ''), 20000);
  out.push(T.ok('Problems list in the panel shows it', !!row, ((T.q('.side-panel') || {}).textContent || '').slice(-300)));
  out.push(T.health('after scan'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  window.__shot = 1;
  T.click(T.tab('Devices'));
  const board = await T.until(() => T.qa('.content webview').length >= 2, 8000);
  out.push(T.ok('device board shows several webviews', !!board, T.qa('.content webview').length));
  await T.sleep(1500);
  out.push(T.health('device board'));
  T.click(T.tab('Devices')); await T.sleep(400);
  const stop = await window.zot.invoke('dev:stop', { id: window.__p.id });
  out.push(T.ok('server stops and frees the port', stop.ok && stop.portFree !== false, JSON.stringify(stop)));
  await T.sleep(1200);
  if (!T.q('.side-panel')) { T.click(T.tab('Preview')); await T.sleep(800); }
  out.push(T.ok('preview shows the stopped state', !!T.q('.side-panel') && !T.q('.side-panel webview') && !T.q('.crash'), ((T.q('.side-panel') || {}).textContent || '').slice(0, 200)));
  out.push(T.health('server stopped'));
  const list = await window.zot.invoke('dev:list', {});
  out.push(T.ok('no server left running', list.ok && !(list.servers || []).some(s => s.running), JSON.stringify(list).slice(0, 200)));
  return out.join('\n') + '\n' + T.sum();
})()
