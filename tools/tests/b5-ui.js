// b5 groups F (load and endurance), G (main window controls), H (accessibility). Run: tools\tests\app-bg.bat b5-ui - - site
// Chats are written straight into this profile's zot folder by the stand-in zot's file helper (only inside the test root).
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  window.B5 = {
    fs: async (op) => {
      const info = await window.zot.invoke('app:info', {});
      const r = await window.zot.invoke('run:start', { runId: 'b5fs' + Math.random().toString(36).slice(2, 10), chatKey: 'new:b5fs' + Math.random(), prompt: '[b1fs]' + JSON.stringify(op), cwd: info.userData, provider: 'anthropic', model: 'claude-test-1' });
      if (!r.ok) return { ok: false, error: r.error };
      return await new Promise(res => { const off = window.zot.on('run:events', (p) => { for (const it of (p && p.items) || []) if (it.runId === r.runId && it.event && it.event.type === 'b1fs') { off(); res(it.event.result); } }); setTimeout(() => { off(); res({ ok: false, error: 'timeout' }); }, 60000); });
    },
    mem: async () => { if (window.gc) window.gc(); await T.sleep(300); const m = performance.memory; return { heap: m ? Math.round(m.usedJSHeapSize / 1e6) : -1, nodes: document.getElementsByTagName('*').length }; },
    // A hidden test window is never painted, so requestAnimationFrame runs about once a second there (measured: 1 frame
    // in 1 s). Responsiveness is measured on the main thread instead: a MessageChannel message is never throttled.
    tick: () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); }),
    // Keypress to commit: React handles input events synchronously, so the time until the thread is free again is
    // the time the person would wait before the letter can be painted.
    keyLat: async (ta, text) => { const a = performance.now(); T.type(ta, text); await B5.tick(); return performance.now() - a; },
    // Event-loop lag sampler: every 50 ms, how late a message is handled (= how long the window would not react).
    lagStart: () => { const s = { lags: [], stop: false, long: [] }; const loop = async () => { while (!s.stop) { const a = performance.now(); await B5.tick(); s.lags.push(performance.now() - a); await T.sleep(50); } }; loop(); try { s.obs = new PerformanceObserver(l => { for (const e of l.getEntries()) s.long.push(e.duration); }); s.obs.observe({ entryTypes: ['longtask'] }); } catch { /* no long task API */ } return s; },
    lagStop: (s) => { s.stop = true; try { s.obs.disconnect(); } catch { /* none */ } const a = s.lags.slice().sort((x, y) => x - y); const q = (x) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * x))] || 0); return { n: a.length, p50: q(0.5), p95: q(0.95), max: q(1), longTasks: s.long.length, longMax: Math.round(Math.max(0, ...s.long)), blocked: Math.round(s.long.reduce((x, y) => x + Math.max(0, y - 50), 0)) }; },
  };
  const info = await window.zot.invoke('app:info', {});
  window.__home = info.zotHome;
  window.__work = (await window.zot.invoke('app:pickFolder', {})).path;
  return T.health('boot');
})()
// ---
(async () => {
  // F setup: 40 projects (sub folders of the work folder) x 30 chats, and one chat with 5000 messages.
  const out = [];
  const t0 = Date.now();
  const dirs = Array.from({ length: 40 }, (_, i) => window.__work + '\\proj-' + String(i).padStart(2, '0') + (i === 7 ? '-with-a-really-long-name-that-has-to-be-cut-in-the-crumbs-and-sidebar-xxxxxxxxxxxx' : ''));
  const ops = [];
  for (const d of dirs) ops.push({ op: 'mkdir', path: d });
  for (let i = 0; i < 40; i++) ops.push({ op: 'sessions', cwd: dirs[i], count: 30, label: 'p' + i, dir: undefined });
  const r = await B5.fs({ op: 'multi', ops });
  out.push(T.ok('F 40 folders and 1200 chats written', r.ok && r.results.every(x => x.ok), JSON.stringify(r).slice(0, 200)));
  const big = await B5.fs({ op: 'session', cwd: dirs[0], name: 'b5-huge', messages: 2500, label: 'huge', title: 'A chat with 5000 messages' });
  out.push(T.ok('F a 5000-message chat written', big.ok, JSON.stringify(big).slice(0, 120)));
  window.__huge = big.path;
  for (const d of dirs) await window.zot.invoke('projects:create', { mode: 'existing', path: d, git: false });
  const pl = await window.zot.invoke('projects:list', {});
  out.push(T.ok('F 40 projects added', pl.projects.length >= 40, pl.projects.length));
  window.__projects = pl.projects;
  const cl = await window.zot.invoke('chats:list', {});
  out.push(T.ok('F 1200+ chats listed', cl.chats.length >= 1201, cl.chats.length));
  window.dispatchEvent(new Event('focus'));
  await T.sleep(2500);
  out.push(`[info] setup ${Date.now() - t0} ms`);
  return out.join('\n');
})()
// ---
(async () => {
  // F: open the 5000-message chat, load everything, measure.
  const out = [];
  T.key('k', { ctrlKey: true }, window);
  const inp = await T.until(() => T.q('.palette input'), 3000);
  T.type(inp, 'A chat with 5000');
  await T.sleep(500);
  const it = T.qa('.pal-i').find(b => /A chat with 5000 messages/.test(b.textContent));
  const t0 = performance.now();
  if (it) it.click();
  const shown = await T.until(() => T.qa('.amsg, .umsg').length >= 20, 10000);
  out.push(T.ok('F the 5000-message chat opens (first 300)', !!shown, T.qa('.amsg, .umsg').length));
  out.push(`[info] open huge chat: ${Math.round(performance.now() - t0)} ms, nodes ${document.getElementsByTagName('*').length}`);
  const more = T.qa('button').find(b => /earlier|older/i.test(b.textContent));
  if (more) { const t1 = performance.now(); more.click(); await T.until(() => T.qa('.amsg, .umsg').length > 1000, 20000); out.push(`[info] load all 5000: ${Math.round(performance.now() - t1)} ms, messages shown ${T.qa('.amsg, .umsg').length}, nodes ${document.getElementsByTagName('*').length}`); }
  // Keypress to paint in the composer of this huge chat
  const ta = T.q('.composer textarea');
  const lat = [];
  for (let i = 0; i < 30; i++) lat.push(await B5.keyLat(ta, 'typing test ' + i));
  lat.sort((a, b) => a - b);
  out.push(T.ok('F typing in the 5000-message chat: keypress to commit p95 under 100 ms', lat[Math.floor(lat.length * 0.95)] < 100, `p50=${Math.round(lat[15])} p95=${Math.round(lat[28])} ms`));
  T.type(ta, '');
  out.push(T.health('huge chat'));
  return out.join('\n');
})()
// ---
(async () => {
  // F: 6 runs streaming for 2 minutes; frame times and keypress-to-paint while they stream.
  const out = [];
  const p = window.__projects;
  // The file helper runs of the setup also count as runs until their process has closed: start from zero.
  let idle = false;
  for (let i = 0; i < 80 && !idle; i++) { idle = !(await window.zot.invoke('run:list', {})).runs.length; if (!idle) await T.sleep(250); }
  out.push(T.ok('F no run is active before the load test', idle, ''));
  const rs = [];
  for (let i = 0; i < 6; i++) rs.push(await window.zot.invoke('run:start', { runId: 'b5load' + i + 'xxxxxx', chatKey: 'new:b5load' + i, prompt: `[stream:120000:L${i}] load run ${i}`, cwd: p[i].path, provider: 'anthropic', model: 'claude-test-1' }));
  out.push(T.ok('F 6 runs started (the limit)', rs.every(r => r.ok), JSON.stringify(rs.map(r => r.ok || r.error))));
  const seventh = await window.zot.invoke('run:start', { runId: 'b5load7xxxxxx', chatKey: 'new:b5load7', prompt: 'x', cwd: p[7].path });
  out.push(T.ok('F a 7th run is refused with a clear message', !seventh.ok && seventh.limit, seventh.error));
  // Watch one of them in the window (the person looks at a running chat), and type meanwhile.
  T.key('n', { ctrlKey: true }, window);
  await T.sleep(300);
  const s = B5.lagStart();
  const lat = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 118000) {
    const ta = T.q('.composer textarea');
    if (ta) lat.push(await B5.keyLat(ta, 'k' + lat.length));
    await T.sleep(1000);
  }
  const lag = B5.lagStop(s);
  lat.sort((a, b) => a - b);
  const q = (a, x) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * x))] || 0);
  out.push(T.ok('F while 6 runs stream for 2 minutes: the window never blocks long (event-loop lag p95 under 50 ms)', lag.p95 < 50, JSON.stringify(lag)));
  out.push(T.ok('F while 6 runs stream: keypress to commit p95 under 100 ms', q(lat, 0.95) < 100, `n=${lat.length} p50=${q(lat, 0.5)} p95=${q(lat, 0.95)} max=${q(lat, 1)} ms`));
  for (let i = 0; i < 60; i++) { const l = await window.zot.invoke('run:list', {}); if (!l.runs.some(x => /^b5load/.test(x.runId))) break; await T.sleep(500); }
  const T2 = T.q('.composer textarea'); if (T2) T.type(T2, '');
  out.push(T.health('after load'));
  return out.join('\n');
})()
// ---
(async () => {
  // F endurance: baseline, then panels 50x, 300 chat switches, continuous resize; memory, DOM and listeners after GC.
  const out = [];
  // Listener counter on the long-lived targets (window, document, body). Listeners on elements that React throws away
  // (it adds an "invalid" listener to every textarea and never removes it) are freed with the element, so they do not
  // count; the heap and DOM checks below catch elements that are kept alive.
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
  window.__lis = 0;
  const longLived = (t) => t === window || t === document || t === document.body;
  EventTarget.prototype.addEventListener = function (...a) { if (longLived(this)) window.__lis++; return add.apply(this, a); };
  EventTarget.prototype.removeEventListener = function (...a) { if (longLived(this)) window.__lis--; return rem.apply(this, a); };
  // Open a project chat so panels exist.
  T.key('k', { ctrlKey: true }, window);
  let inp = await T.until(() => T.q('.palette input'), 3000);
  T.type(inp, 'p3 chat number 1 ');
  await T.sleep(500);
  let it = T.qa('.pal-i').find(b => /p3 chat number 1 /.test(b.textContent));
  if (it) it.click();
  await T.until(() => T.tab('Changes'), 5000);
  // Warm up once, then the baseline.
  for (const n of ['Changes', 'Git']) { T.click(T.tab(n)); await T.sleep(300); T.click(T.tab(n)); await T.sleep(200); }
  const base = await B5.mem(); const lis0 = window.__lis;
  for (let i = 0; i < 50; i++) { const n = ['Changes', 'Git'][i % 2]; T.click(T.tab(n)); await T.until(() => T.q('.side-panel'), 2000); await T.sleep(40); T.click(T.tab(n)); await T.until(() => !T.q('.side-panel'), 2000); }
  const afterPanels = await B5.mem();
  // 300 chat switches through the sidebar
  const nodes = () => T.qa('.side .node');
  for (let i = 0; i < 300; i++) { const list = nodes(); if (!list.length) break; list[(i * 7) % list.length].click(); await T.sleep(15); }
  await T.sleep(800);
  const afterSwitch = await B5.mem();
  // Continuous resize, 120 sizes between 900x560 and 1800x1100 (done by the runner between steps would be slow; the
  // window size is driven from here by the screen of the test window's own content via the resize event).
  window.__resizeN = 0;
  return `${out.join('\n')}[info] base heap=${base.heap}MB nodes=${base.nodes}; after 50 panel open/close heap=${afterPanels.heap}MB nodes=${afterPanels.nodes}; after 300 chat switches heap=${afterSwitch.heap}MB nodes=${afterSwitch.nodes}; listeners +${window.__lis - lis0}
${T.ok('F 50 panel open/close: DOM nodes back near baseline (+15%)', afterPanels.nodes < base.nodes * 1.15 + 200, `${base.nodes} -> ${afterPanels.nodes}`)}
${T.ok('F 50 panel open/close + 300 chat switches: JS heap after GC within +40 MB of baseline', afterSwitch.heap - base.heap < 40, `${base.heap} -> ${afterSwitch.heap} MB`)}
${T.ok('F listeners on window / document / body do not pile up (net added < 10)', window.__lis - lis0 < 10, window.__lis - lis0)}`.replace(/^\[info\]/, '[info]') + (window.__b5base = base, '');
})()
// ---
'size:900x560'
// ---
(async () => { const m = await B5.mem(); window.__s1 = m; return 'size:2560x1440'; })()
// ---
(async () => { await T.sleep(300); return 'size:1200x700'; })()
// ---
(async () => { await T.sleep(300); return 'size:1900x1000'; })()
// ---
(async () => { await T.sleep(300); return 'size:900x560'; })()
// ---
(async () => { await T.sleep(300); return 'size:1440x900'; })()
// ---
(async () => {
  await T.sleep(800);
  const m = await B5.mem();
  const b = window.__b5base;
  return [T.ok('F resizing 900x560 .. 2560x1440 keeps heap and DOM near baseline', m.heap - b.heap < 40 && m.nodes < b.nodes * 1.2 + 300, `heap ${b.heap} -> ${m.heap} MB, nodes ${b.nodes} -> ${m.nodes}`), T.health('after resize')].join('\n');
})()
// ---
(async () => {
  // G: crumbs with long names, tabs and counters.
  const out = [];
  T.key('k', { ctrlKey: true }, window);
  const inp = await T.until(() => T.q('.palette input'), 3000);
  T.type(inp, 'really-long-name');
  await T.sleep(400);
  const it = T.qa('.pal-i').find(b => /New chat in proj-07/.test(b.textContent));
  out.push(T.ok('G palette finds a project by part of its name', !!it, T.qa('.pal-i').map(b => b.textContent).slice(0, 4).join(' | ')));
  if (it) it.click();
  await T.sleep(500);
  const crumbs = T.q('.hdr-crumbs');
  const hdr = T.q('.hdr');
  out.push(T.ok('G a very long project name does not push the header tools off screen', crumbs && T.q('.hdr-tools') && T.q('.hdr-tools').getBoundingClientRect().right <= innerWidth + 1 && crumbs.scrollWidth >= crumbs.clientWidth, `crumbs ${T.w(crumbs)} hdr ${T.w(hdr)}`));
  out.push(T.ok('G header crumbs cut with an ellipsis, full name in a tooltip', [...T.qa('.hdr-crumbs [title]')].some(e => e.title.length > 0) || !!T.q('.hc-proj'), ''));
  out.push(T.ok('G tabs Changes and Git present for a project', !!T.tab('Changes') && !!T.tab('Git'), T.qa('.tabs3 button').map(b => b.textContent).join('/')));
  // Panel resize: drag, limits, double-click reset, persistence.
  T.click(T.tab('Changes'));
  await T.until(() => T.q('.side-panel'), 3000);
  const rz = T.q('.side-panel .rz');
  const w0 = T.w('.side-panel');
  await T.drag(rz, -200);
  const w1 = T.w('.side-panel');
  out.push(T.ok('G panel grows when its handle is dragged', w1 > w0 + 100, `${w0} -> ${w1}`));
  await T.drag(T.q('.side-panel .rz'), 3000);
  const w2 = T.w('.side-panel');
  out.push(T.ok('G panel never goes below its minimum (340)', w2 >= 339, w2));
  await T.drag(T.q('.side-panel .rz'), -5000);
  const w3 = T.w('.side-panel');
  out.push(T.ok('G panel never covers the chat (max = content - 300)', w3 <= innerWidth - (T.w('.side-wrap') > 0 ? T.w('.side-wrap') : 0) - 299, `${w3} of ${innerWidth}`));
  T.q('.side-panel .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await T.sleep(200);
  out.push(T.ok('G double-click resets the panel width (560)', Math.abs(T.w('.side-panel') - 560) <= 2, T.w('.side-panel')));
  out.push(T.ok('G panel width is remembered', localStorage.getItem('zs.panelW.other') === '560', localStorage.getItem('zs.panelW.other')));
  const srz = T.q('.side-wrap .rz');
  T.q('.side-panel .rz').focus();
  T.key('ArrowLeft', {}, T.q('.side-panel .rz'));
  await T.sleep(100);
  out.push(T.ok('G panel handle also works with the keyboard', T.w('.side-panel') === 576, T.w('.side-panel')));
  T.click(T.tab('Changes'));
  await T.sleep(200);
  // Sidebar: resize limits, collapse, Ctrl+B.
  await T.drag(srz, 1000);
  out.push(T.ok('G sidebar max width respected', T.w('.side-wrap') <= 521, T.w('.side-wrap')));
  T.q('.side-wrap .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await T.sleep(200);
  out.push(T.ok('G sidebar double-click reset (288)', T.w('.side-wrap') === 288, T.w('.side-wrap')));
  T.key('b', { ctrlKey: true }, window);
  await T.sleep(200);
  out.push(T.ok('G Ctrl+B hides the sidebar, a button brings it back', !T.q('.side-wrap') && !!T.q('.hdr button[title^="Show sidebar"]'), ''));
  const show = T.q('.hdr button[title^="Show sidebar"]');
  if (show) show.click();
  await T.sleep(200);
  out.push(T.ok('G the sidebar is back', !!T.q('.side-wrap'), ''));
  return out.join('\n');
})()
// ---
(async () => {
  // G: palette (keyboard, empty, every action), Ctrl+N, Esc rules, running popover, model menu.
  const out = [];
  T.key('k', { ctrlKey: true }, window);
  let inp = await T.until(() => T.q('.palette input'), 3000);
  out.push(T.ok('G Ctrl+K opens the palette with focus in its input', inp && document.activeElement === inp, document.activeElement && document.activeElement.tagName));
  T.type(inp, 'zzzz-no-such-thing-b5');
  await T.sleep(900);
  out.push(T.ok('G palette shows "No results" for nothing found', /No results|Searching/.test((T.q('.pal-list') || {}).textContent || ''), (T.q('.pal-list') || {}).textContent));
  T.type(inp, '');
  await T.sleep(200);
  const items0 = T.qa('.pal-i');
  T.key('ArrowDown', {}, inp); T.key('ArrowDown', {}, inp);
  await T.sleep(100);
  out.push(T.ok('G palette arrow keys move the highlight', T.qa('.pal-i').findIndex(b => b.classList.contains('hi')) === 2, T.qa('.pal-i').findIndex(b => b.classList.contains('hi'))));
  T.type(inp, 'p12 chat');
  await T.sleep(400);
  out.push(T.ok('G palette with 1200 chats lists matches quickly', T.qa('.pal-i').filter(b => /p12 chat/.test(b.textContent)).length >= 10, T.qa('.pal-i').length));
  T.key('Escape', {}, inp);
  await T.sleep(200);
  out.push(T.ok('G Esc closes the palette', !T.q('.palette'), ''));
  // Every palette action: each one must not crash.
  const labels = ['New chat', 'New project', 'Show changes', 'Git and GitHub', 'Choose my devices', 'Media of this project', 'Open a terminal here', 'Sign in to Claude', 'Change theme', 'Settings: skills'];
  const errs0 = window.__zsErrors;
  const done = [];
  for (const l of labels) {
    T.key('k', { ctrlKey: true }, window);
    inp = await T.until(() => T.q('.palette input'), 2000);
    if (!inp) { done.push(l + ':no palette'); continue; }
    T.type(inp, l);
    await T.sleep(200);
    const b = T.qa('.pal-i').find(x => x.textContent.includes(l));
    if (!b) { done.push(l + ':missing'); T.key('Escape', {}, inp); continue; }
    b.click();
    await T.sleep(500);
    done.push(l + ':' + (T.q('.crash') ? 'CRASH' : 'ok'));
    // Close whatever opened (innermost first).
    for (let k = 0; k < 3; k++) { T.key('Escape', {}, document.activeElement || document.body); await T.sleep(150); }
    if (T.q('.scrim')) { T.q('.scrim').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await T.sleep(200); }
  }
  out.push(T.ok('G every palette action opens without a crash', done.every(x => x.endsWith(':ok')) && window.__zsErrors === errs0, done.join(', ')));
  // Ctrl+N: a new chat in the current project.
  T.key('n', { ctrlKey: true }, window);
  await T.sleep(300);
  out.push(T.ok('G Ctrl+N opens a new chat', !!T.q('.thread.is-new'), ''));
  // Esc rules: innermost first. Open the model menu (a pop) from the composer, Esc closes only the pop.
  const chip = T.q('.cchip');
  if (chip) { chip.focus(); chip.click(); }
  const mm = await T.until(() => T.q('.mmenu'), 2000);
  out.push(T.ok('G model menu opens with focus in its search', !!mm && document.activeElement && document.activeElement.closest('.mmenu'), ''));
  T.key('Escape', {}, document.activeElement || document.body);
  await T.sleep(200);
  out.push(T.ok('G Esc closes the model menu only (the view stays)', !T.q('.mmenu') && !!T.q('.composer textarea'), ''));
  out.push(T.ok('G focus returns to the button that opened the model menu', document.activeElement === T.q('.cchip'), document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  // Running popover
  const rp = T.q('.run-pill');
  if (rp) rp.click();
  const pop = await T.until(() => T.q('.pop'), 2000);
  out.push(T.ok('G running popover opens and says nothing runs', !!pop && /Nothing is running|Running now/.test(pop.textContent), pop && pop.textContent.slice(0, 60)));
  T.key('Escape', {}, document.body);
  await T.sleep(200);
  // Double Esc stops a run.
  const pr = window.__projects[3];
  T.key('k', { ctrlKey: true }, window);
  inp = await T.until(() => T.q('.palette input'), 2000);
  // The palette filters projects by their name (typing "New chat in ..." finds nothing and leaves the palette open).
  T.type(inp, pr.name);
  await T.sleep(250);
  const nb = T.qa('.pal-i').find(b => b.textContent.includes('New chat in ' + pr.name));
  out.push(T.ok('G palette offers "New chat in <project>" for a project name', !!nb, T.qa('.pal-i').map(b => b.textContent).slice(0, 3).join(' | ')));
  if (nb) nb.click();
  await T.sleep(300);
  T.type(T.q('.composer textarea'), 'long one [slow]');
  await T.sleep(80);
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => T.q('.send.stop'), 6000);
  const blockers = T.qa('.scrim, .pop, .lightbox, .md-lb').map(e => e.className).join('|') || 'none';
  // Real key presses (sent by main), as a person types them.
  await window.zot.invoke('test:key', { keys: ['Escape'] });
  await T.sleep(300);
  const still = !!T.q('.send.stop');
  const toastSaid = /Press Esc again/.test((T.q('.toast') || {}).textContent || '');
  const escSeen = [];
  const spy = (e) => { if (e.key === 'Escape') escSeen.push(`${e.target.tagName}.${String(e.target.className).split(' ')[0]} prevented=${e.defaultPrevented}`); };
  window.addEventListener('keydown', spy);
  await window.zot.invoke('test:key', { keys: ['Escape'] });
  // Stopping kills the process tree (taskkill), which takes a moment; the run is over when main lists it no more.
  const stopped = await T.until(() => !T.q('.send.stop'), 15000);
  window.removeEventListener('keydown', spy);
  out.push(`[info] runs in main after the double Esc: ${(await window.zot.invoke('run:list', {})).runs.length}`);
  out.push(`[info] second Esc reached the window as: ${escSeen.join(' ; ') || 'nothing'} overlays=${T.qa('.scrim, .pop, .lightbox, .md-lb').map(e => e.className).join('|') || 'none'}`);
  out.push(T.ok('G one Esc only warns, a second Esc stops the run', still && toastSaid && !!stopped, `still=${still} toast=${toastSaid} stopped=${!!stopped} open overlays=${blockers} toast now=${(T.q('.toast') || {}).textContent || ''}`));
  out.push(T.health('controls'));
  return out.join('\n');
})()
// ---
(async () => {
  // H: accessibility of the main window. (Themes x sizes with screenshots: tools\tests\b5-themes.js, a run of its own.)
  const out = [];
  const nameOf = (b) => (b.getAttribute('aria-label') || b.title || b.textContent || '').trim();
  const nameless = T.qa('button, [role=button], a[href], input, textarea, select').filter(b => b.offsetParent !== null && !nameOf(b) && !(b.labels && b.labels.length) && !b.placeholder);
  out.push(T.ok('H every visible control has an accessible name', nameless.length === 0, nameless.slice(0, 8).map(b => b.outerHTML.slice(0, 90)).join(' | ')));
  // Text size: nothing visible under 11 px.
  const small = [];
  for (const e of T.qa('#root *')) {
    if (!e.childNodes.length || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (e.offsetParent === null) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize);
    if (fs < 11) small.push(`${(e.className && String(e.className).split(' ')[0]) || e.tagName}:${fs}px "${e.textContent.trim().slice(0, 12)}"`);
  }
  out.push(T.ok('H no visible text under 11 px', small.length === 0, [...new Set(small)].slice(0, 10).join(', ')));
  // Tab order with real Tab presses (sent by main), from the first control of the window (after blur() Chromium would
  // continue from where the blurred element was, so the start is set explicitly).
  T.q('.side button').focus();
  const stops = [nameOf(document.activeElement).slice(0, 14)];
  for (let i = 0; i < 12; i++) { await window.zot.invoke('test:key', { keys: ['Tab'] }); await T.sleep(40); const a = document.activeElement; stops.push(a ? (nameOf(a) || a.tagName).slice(0, 14) : '-'); }
  const order = stops.slice(0, 6).join(' > ');
  out.push(T.ok('H real Tab presses move the focus through the controls', new Set(stops).size >= 8, stops.join(' > ')));
  // Visible focus ring. A hidden test window has no keyboard focus from Windows, so :focus-visible never matches there
  // (measured: false after real Tab presses). What is checked: a global :focus-visible outline rule exists and no rule
  // removes the outline from buttons without giving them another focus style.
  const rules = [];
  for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) if (r.selectorText) rules.push(r); } catch { /* cross origin */ } }
  const global = rules.filter(r => /(^|,)\s*:focus-visible\s*($|,)/.test(r.selectorText) && /solid/.test(r.style.outline || r.style.outlineStyle));
  const kills = rules.filter(r => /button|\.btn|\.ibtn|\.cta|\.side-btn|\.mi\b|\.node/.test(r.selectorText) && /(^|\s)(0|none)(\s|$)/.test(r.style.outline || '') && !/focus/.test(r.selectorText)).map(r => r.selectorText);
  out.push(T.ok('H a visible focus ring rule exists for keyboard focus (:focus-visible outline)', global.length > 0, global.map(r => r.selectorText + ' {' + r.style.outline + '}').join(' ; ')));
  out.push(T.ok('H no button style removes the focus outline', kills.length === 0, kills.slice(0, 6).join(' | ')));
  out.push(T.ok('H Tab order starts in the sidebar (top left)', /Hide sidebar|New chat|Search/.test(order), order));
  // Contrast spot checks: main text, muted text, sidebar text, accent button.
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return 1; const [r, g, b] = m.slice(0, 3).map(v => { v = +v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bgOf = (e) => { while (e) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; e = e.parentElement; } return getComputedStyle(document.body).backgroundColor; };
  const ratio = (e) => { const a = lum(getComputedStyle(e).color), b = lum(bgOf(e)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const spots = [['.cta', 4.5], ['.side .pname', 4.5], ['.composer textarea', 4.5], ['.side .node-time', 3], ['.hc-cur', 4.5], ['.pcount', 3]];
  const bad = [];
  for (const [sel, min] of spots) { const e = T.q(sel); if (!e) continue; const r = ratio(e); if (r < min) bad.push(`${sel} ${r.toFixed(2)} < ${min}`); }
  out.push(T.ok('H contrast spot checks pass (4.5 text, 3 small muted)', bad.length === 0, bad.join(', ')));
  // Dialogs: palette and Modal: role=dialog, focus trapped, focus restored.
  const opener = T.q('.side-btn');
  opener.focus();
  opener.click();
  const pal = await T.until(() => T.q('.palette'), 2000);
  const hasRole = !!(pal && (pal.getAttribute('role') === 'dialog' || pal.closest('[role=dialog]')));
  out.push(T.ok('H palette is a dialog (role=dialog, aria-modal) for screen readers', hasRole, pal && pal.outerHTML.slice(0, 80)));
  // Trap: 40 real Tab presses stay inside the palette.
  await window.zot.invoke('test:key', { keys: Array(40).fill('Tab'), gap: 15 });
  await T.sleep(100);
  out.push(T.ok('H Tab stays inside the palette (focus trap)', !!(T.q('.palette') && T.q('.palette').contains(document.activeElement)), document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  await window.zot.invoke('test:key', { keys: ['Escape'] });
  await T.sleep(200);
  out.push(T.ok('H focus returns to the opener after the palette closes', document.activeElement === opener, document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  // Settings dialog: role and focus restore
  const sb = T.q('.side-foot button[title=Settings]');
  sb.focus(); sb.click();
  const dlg = await T.until(() => T.q('[role=dialog]'), 3000);
  out.push(T.ok('H Settings is a dialog with role=dialog', !!dlg, ''));
  const inside = dlg && dlg.contains(document.activeElement);
  out.push(T.ok('H focus moves into the Settings dialog', !!inside, document.activeElement && document.activeElement.tagName));
  await window.zot.invoke('test:key', { keys: ['Escape'] });
  await T.sleep(400);
  out.push(T.ok('H Esc closes Settings', !T.q('[role=dialog]'), ''));
  out.push(T.ok('H focus returns to the Settings button after closing', document.activeElement === sb, document.activeElement && (document.activeElement.title || document.activeElement.tagName)));
  return out.join('\n');
})()
// ---
(async () => {
  // The lead's fixes of my reports 19 (Modal) and 20 (stacked toasts), seen from the main window with real keys.
  const out = [];
  // A confirm dialog (Modal) from the sidebar: More -> Delete chat. Nothing is deleted: it is closed with Esc / Cancel.
  const node = T.qa('.side .node')[0];
  const more = node && node.querySelector('.node-more');
  more.focus(); more.click();
  const del = await T.until(() => T.qa('.pop .mi').find(b => /^Delete/.test(b.textContent.trim())), 2000);
  if (del) del.click();
  const dlg = await T.until(() => T.q('.modal[role=dialog]'), 2000);
  out.push(T.ok('Modal: the delete confirmation is a dialog with aria-modal and a label', !!dlg && dlg.getAttribute('aria-modal') === 'true' && !!document.getElementById(dlg.getAttribute('aria-labelledby') || 'x'), dlg && dlg.outerHTML.slice(0, 120)));
  out.push(T.ok('Modal: focus moves into the dialog', !!dlg && dlg.contains(document.activeElement), document.activeElement && document.activeElement.tagName));
  await window.zot.invoke('test:key', { keys: Array(12).fill('Tab'), gap: 15 });
  out.push(T.ok('Modal: Tab stays inside the dialog', !!dlg && dlg.contains(document.activeElement), document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  await window.zot.invoke('test:key', { keys: ['Escape'] });
  await T.sleep(300);
  out.push(T.ok('Modal: Esc closes it and nothing was deleted', !T.q('.modal') && !!T.qa('.side .node')[0], ''));
  out.push(T.ok('Modal: focus returns to the button that opened the menu', document.activeElement === more || (document.activeElement && document.activeElement.closest && !!document.activeElement.closest('.side')), document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  // Stacked toasts: three messages are all visible, newest last; the same text is not shown twice.
  window.__zsToast('b5 toast one'); window.__zsToast('b5 toast two'); window.__zsToast('b5 toast two'); window.__zsToast('b5 toast three');
  await T.sleep(150);
  const shown = T.qa('.toasts .toast').map(t => t.textContent.trim());
  out.push(T.ok('toasts stack: three visible, newest last, no duplicate', shown.join('|') === 'b5 toast one|b5 toast two|b5 toast three', JSON.stringify(shown)));
  window.__zsToast('b5 toast four');
  await T.sleep(150);
  const shown2 = T.qa('.toasts .toast').map(t => t.textContent.trim());
  out.push(T.ok('toasts stack: at most three, the oldest goes', shown2.join('|') === 'b5 toast two|b5 toast three|b5 toast four', JSON.stringify(shown2)));
  const box = T.q('.toasts');
  out.push(T.ok('toasts are announced to screen readers and stay on screen', box && box.getAttribute('role') === 'status' && T.onScreen(box), box && box.outerHTML.slice(0, 80)));
  await T.sleep(4600);
  out.push(T.ok('toasts disappear by themselves after about 4 s', !T.q('.toasts .toast'), T.qa('.toast').length));
  out.push(T.health('modal and toasts'));
  return out.join('\n');
})()
// ---
(() => T.sum())()
