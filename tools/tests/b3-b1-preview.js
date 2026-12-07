// b3 B1: the preview panel on a REAL Vite + React project and a REAL Next.js (app router) project.
// Page loads, hot reload after a source edit (made by the scripted zot), navigation, address field, back / forward /
// reload, and the true viewport width inside the page for every device button, the width field, the track and the handle.
// Run: tools\tests\b3-bg.bat b3-b1-preview      Ports 4877 (Vite), 4878 (Next).
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false);
  return B.step('boot', async () => {
    window.__vite = await B.project('vite-react', 4877);
    window.__next = await B.project('next-app', 4878);
    await B.select(window.__vite);
    B.ok('Preview tab is offered for a web project', !!(await T.until(() => T.tab('Preview'), 4000)));
    await B.openPreview();
    const st = await T.until(() => T.q('.side-panel .pvx-state'), 4000);
    B.ok('stopped state: says so, shows the command and a Start button', !!st && /Dev server is stopped/.test(st.textContent) && /npm run dev/.test(st.textContent) && !!B.btn('Start on :4877', st), st && st.textContent);
    B.ok('stopped state: no page, navigation buttons off', !B.wv() && T.qa('.urlbar .ibtn').slice(0, 3).every(b => b.disabled));
    B.ok('stopped state: no Fits badge, Find breaks off', !B.ovf() && B.btn('Find breaks').disabled, B.ovf());
    const cls = B.btn('Start on :4877', st);
    B.ok('the Start button is the main action and enabled', cls.classList.contains('primary') && !cls.disabled, cls.className);
    T.click(cls);
    await T.until(() => /Starting the dev server/.test((T.q('.side-panel .pvx-state') || {}).textContent || '') || B.wv(), 4000);
    const ready = await B.waitReady(window.__vite.id, 40000);
    B.ok('Start in the preview starts the server', !!ready && ready.port === 4877, ready);
  });
})()
// ---
(async () => B.step('vite: page loads', async () => {
  const wv = await T.until(() => B.wv(), 8000);
  B.ok('a webview appears when the server is ready', !!wv);
  const title = await B.waitText('#title', /Hello b3 vite/, 15000);
  B.ok('the real app rendered (React mounted)', !!title, await B.js('document.body.innerText.slice(0,200)'));
  B.ok('address field shows the path', B.addrVal() === '/', B.addrVal());
  B.ok('host shown next to it', (T.q('.pvx-host') || {}).textContent === 'localhost:4877', (T.q('.pvx-host') || {}).textContent);
  B.ok('page title is the project\'s', wv.getTitle() === 'B3 Vite React', wv.getTitle());
  const iso = await B.js('[typeof require, typeof process, typeof window.zot, typeof module, window.top === window, String(window.opener)].join()');
  B.ok('the page has no access to Node or the app', iso === 'undefined,undefined,undefined,undefined,true,null', iso);
  await T.until(() => B.ovf() === 'Fits', 6000);
  B.ok('badge says Fits', B.ovf() === 'Fits', B.ovf());
  B.ok('Reload is enabled, Back and Forward are not yet', !T.q('.urlbar .ibtn[title=Reload]').disabled && T.q('.urlbar .ibtn[title=Back]').disabled && T.q('.urlbar .ibtn[title=Forward]').disabled);
}))()
// ---
(async () => B.step('vite: hot reload', async () => {
  await B.js('window.__mark = "kept"; 1'); await B.tap('#inc'); await B.tap('#inc'); await B.waitText('#inc', /count is 2/, 4000);
  B.ok('state before the edit', (await B.js('document.getElementById("inc").textContent')) === 'count is 2');
  B.ok('text before the edit', (await B.js('document.getElementById("msg").textContent')) === 'message:original');
  const done = await B.send('please edit [b3copy b3/Message.new.txt src/Message.jsx]');
  B.ok('the scripted zot finished its task', !!done);
  const txt = await B.waitText('#msg', /message:edited/, 12000);
  B.ok('the text changes in the preview after the file edit', !!txt, txt ? '' : { shown: await B.js('document.getElementById("msg").textContent'), served: await B.js('fetch("/src/Message.jsx?b3=" + Date.now()).then(r => r.text()).then(t => (t.match(/message:\\w+/) || [])[0])'), answer: (T.qa('.amsg').pop() || {}).textContent.slice(0, 80), log: (await B.status(window.__vite.id)).log.slice(-6) });
  B.ok('without a page reload (a marker set before is still there)', (await B.js('window.__mark')) === 'kept', await B.js('String(window.__mark)'));
  B.ok('component state survived the hot update', (await B.js('document.getElementById("inc").textContent')) === 'count is 2', await B.js('document.getElementById("inc").textContent'));
  // and a second edit, back to the original: HMR keeps working
  await B.send('put it back [b3copy b3/Message.orig.txt src/Message.jsx]');
  const back = await B.waitText('#msg', /message:original/, 12000);
  B.ok('a second edit also arrives (hot reload keeps working)', !!back && (await B.js('window.__mark')) === 'kept', await B.js('document.getElementById("msg").textContent'));
  B.ok('badge still says Fits after hot updates', B.ovf() === 'Fits', B.ovf());
}))()
// ---
(async () => B.step('vite: navigation', async () => {
  const wv = B.wv();
  const back = T.q('.urlbar .ibtn[title=Back]'), fwd = T.q('.urlbar .ibtn[title=Forward]'), rel = T.q('.urlbar .ibtn[title=Reload]');
  await B.tap('#l-about');
  await T.until(() => B.addrVal() === '/about', 4000);
  B.ok('a link clicked inside the page updates the address field', B.addrVal() === '/about', B.addrVal());
  B.ok('the page followed (client-side route)', (await B.js('document.getElementById("route").textContent')) === 'route:/about');
  B.ok('still no reload (single page app navigation)', (await B.js('window.__mark')) === 'kept');
  B.ok('Back becomes available', !back.disabled && fwd.disabled);
  await B.tap('#l-team');
  await T.until(() => B.addrVal() === '/team/7', 4000);
  B.ok('second in-page navigation', B.addrVal() === '/team/7', B.addrVal());
  T.click(back);
  await T.until(() => B.addrVal() === '/about', 4000);
  B.ok('Back goes back one step and the address follows', B.addrVal() === '/about' && (await B.js('document.getElementById("route").textContent')) === 'route:/about', B.addrVal());
  B.ok('Forward becomes available', !fwd.disabled);
  T.click(fwd);
  await T.until(() => B.addrVal() === '/team/7', 4000);
  B.ok('Forward goes forward', B.addrVal() === '/team/7' && (await B.js('document.getElementById("route").textContent')) === 'route:/team/7', B.addrVal());
  // typing a path
  await B.go('/about?x=1#frag');
  await B.waitJs('location.pathname + location.search + location.hash', v => v === '/about?x=1#frag', 8000);
  B.ok('typing a path navigates there, query and hash included', (await B.js('location.href')) === 'http://localhost:4877/about?x=1#frag' && B.addrVal() === '/about?x=1#frag', [await B.js('location.href'), B.addrVal()]);
  B.ok('a typed address is a real load (the marker is gone)', (await B.js('typeof window.__mark')) === 'undefined');
  await B.go('team/9');
  await B.waitJs('location.pathname', v => v === '/team/9', 8000);
  B.ok('a path typed without the leading slash still works', (await B.js('location.pathname')) === '/team/9' && B.addrVal() === '/team/9', B.addrVal());
  // Escape gives up the draft
  const i = B.addr(); i.focus(); T.type(i, '/never'); await T.sleep(50); T.key('Escape', {}, i); await T.sleep(150);
  B.ok('Escape drops what was typed', B.addrVal() === '/team/9' && (await B.js('location.pathname')) === '/team/9', B.addrVal());
  // reload
  await B.js('window.__mark2 = 1; 1');
  T.click(rel);
  await B.waitJs('typeof window.__mark2 + document.readyState', v => v === 'undefinedcomplete', 8000);
  B.ok('Reload really reloads the page and stays on the same address', (await B.js('typeof window.__mark2')) === 'undefined' && (await B.js('location.pathname')) === '/team/9' && B.addrVal() === '/team/9', B.addrVal());
  B.ok('the app rendered again after the reload', !!(await B.waitText('#route', /route:\/team\/9/, 6000)));
  // the address is remembered when the panel is closed and opened
  await B.closePanel(); await B.openPreview();
  await T.until(() => B.wv(), 5000);
  const again = await B.waitJs('location.pathname', v => v === '/team/9', 8000);
  B.ok('closing and reopening the panel comes back to the same page', again === '/team/9' && B.addrVal() === '/team/9', [again, B.addrVal()]);
  await B.go('/');
  await B.waitText('#route', /^route:\/$/, 8000);
}))()
// ---
(async () => {
  // The viewport the page really gets must equal the chosen width, whatever the scale of the preview.
  window.__inner = async (label, want) => {
    const r = await B.waitJs('JSON.stringify([innerWidth, document.documentElement.clientWidth, matchMedia("(max-width:' + want + 'px)").matches && matchMedia("(min-width:' + want + 'px)").matches])', v => typeof v === 'string' && JSON.parse(v)[0] === want, 5000);
    const got = r ? JSON.parse(r) : JSON.parse(await B.js('JSON.stringify([innerWidth, document.documentElement.clientWidth, false])'));
    const wrap = T.q('.side-panel .frame-wrap'), vp = T.q('.side-panel .viewport');
    const scale = +(/scale\(([\d.]+)\)/.exec(T.q('.side-panel .pvx-wv').style.transform) || [0, 1])[1];
    B.ok(`${label}: innerWidth inside the page is ${want}`, got[0] === want, { inner: got[0], client: got[1], scale: +scale.toFixed(3), panel: T.w('.side-panel') });
    const exact = await B.exactW();
    B.ok(`${label}: the viewport is within half a pixel of ${want}`, Math.abs(exact - want) < 0.5, exact);
    if (exact !== want) (window.__inexact = window.__inexact || []).push(want + '->' + exact);
    B.ok(`${label}: the frame fits inside the panel`, wrap.getBoundingClientRect().right <= vp.getBoundingClientRect().right + 1 && wrap.getBoundingClientRect().left >= vp.getBoundingClientRect().left - 1, [T.w(wrap), T.w(vp)]);
    B.ok(`${label}: the width field shows ${want}`, B.widthIn().value === String(want), B.widthIn().value);
    return scale;
  };
  return B.step('vite: device buttons', async () => {
    const chips = T.qa('.devchips .dchip:not(.add)');
    B.ok('one button per saved device (6 by default)', chips.length === 6, chips.map(c => c.textContent));
    const seen = [];
    for (const chip of chips) {
      const want = +T.q('.dchip-w', chip).textContent;
      T.click(chip); await T.sleep(250);
      const scale = await window.__inner(T.q('.dchip-n', chip).textContent, want);
      B.ok(`${want}: its button is the highlighted one`, T.qa('.devchips .dchip.on').length === 1 && T.q('.devchips .dchip.on') === chip);
      const note = (T.q('.wctl-dev') || {}).textContent || '';
      B.ok(`${want}: the note names the device${scale < 1 ? ' and the scale' : ''}`, note.startsWith(T.q('.dchip-n', chip).textContent) && (scale < 1 ? note.includes('shown at ' + Math.round(scale * 100) + '%') : !/shown at/.test(note)), note);
      seen.push([want, +scale.toFixed(2)]);
    }
    B.ok('both scaled and unscaled cases were covered', seen.some(s => s[1] === 1) && seen.some(s => s[1] < 0.5), seen);
    B.ok('badge is Fits at every device width', B.ovf() === 'Fits', B.ovf());
  });
})()
// ---
(async () => B.step('vite: width field, track, handle', async () => {
  for (const w of [320, 321, 599, 1024, 2560]) { await B.setWidth(w); await window.__inner('typed ' + w, w); }
  B.ok('a width that matches no device says "Custom width"', /^Custom width/.test(T.q('.wctl-dev').textContent), T.q('.wctl-dev').textContent);
  // out of range and junk
  await B.setWidth(100); await T.sleep(150);
  B.ok('a width below 320 is raised to 320', B.widthIn().value === '320' && (await B.waitJs('innerWidth', v => v === 320, 3000)) === 320, B.widthIn().value);
  await B.setWidth(9999); await T.sleep(200);
  B.ok('a width above 2560 is lowered to 2560', B.widthIn().value === '2560' && (await B.waitJs('innerWidth', v => v === 2560, 3000)) === 2560, B.widthIn().value);
  const i = B.widthIn(); i.focus(); T.type(i, '12ab7'); await T.sleep(50);
  B.ok('letters cannot be typed into the width', i.value === '127', i.value);
  T.key('Escape', {}, i); await T.sleep(80);
  B.ok('Escape restores the current width', B.widthIn().value === '2560', B.widthIn().value);
  await B.setWidth(500);
  T.key('ArrowUp', {}, B.widthIn()); await T.sleep(120);
  T.key('ArrowUp', { shiftKey: true }, B.widthIn()); await T.sleep(120);
  await window.__inner('arrow keys (+1, then +10)', 511);
  T.key('ArrowDown', {}, B.widthIn()); await T.sleep(120);
  await window.__inner('arrow down', 510);
  // the track: a click at the position of a label sets about that width; the page gets exactly what the field says
  const track = T.q('.wtrack'); const r = track.getBoundingClientRect();
  const pct = (w) => (Math.log(w) - Math.log(320)) / (Math.log(2560) - Math.log(320));
  const ev = (type, x) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: r.top + r.height / 2, button: 0, buttons: 1, view: window });
  track.dispatchEvent(ev('mousedown', r.left + r.width * pct(768))); window.dispatchEvent(ev('mouseup', r.left + r.width * pct(768))); await T.sleep(250);
  const shown = +B.widthIn().value;
  B.ok('a click on the track at "768" sets a width close to 768', Math.abs(shown - 768) <= 8, shown);
  await window.__inner('track click', shown);
  track.dispatchEvent(ev('mousedown', r.left + 2)); window.dispatchEvent(ev('mousemove', r.left - 500)); window.dispatchEvent(ev('mouseup', r.left - 500)); await T.sleep(250);
  await window.__inner('track dragged past its left end', 320);
  track.dispatchEvent(ev('mousedown', r.right - 2)); window.dispatchEvent(ev('mousemove', r.right + 900)); window.dispatchEvent(ev('mouseup', r.right + 900)); await T.sleep(250);
  await window.__inner('track dragged past its right end', 2560);
  B.ok('the thumb shows the width', T.q('.wthumb span').textContent === '2560', T.q('.wthumb span').textContent);
  // the handle beside the page
  await B.setWidth(400);
  const before = +B.widthIn().value;
  await T.drag('.side-panel .frame-handle', 60, 0); await T.sleep(250);
  const after = +B.widthIn().value;
  B.ok('dragging the handle 60 px to the right widens the page by 120 px (it grows on both sides)', before === 400 && after === 520, [before, after]);
  await window.__inner('after the handle drag', after);
  B.ok('the drag ended cleanly (no "resizing" state left on the window)', !document.body.classList.contains('resizing'));
  B.ok('the width is remembered', localStorage.getItem('zs.previewW') === String(after), localStorage.getItem('zs.previewW'));
}))()
// ---
(async () => B.step('vite: panel sizes', async () => {
  const rz = T.q('.side-panel .rz-left');
  const setPanel = async (px) => { let n = 0; while (Math.abs(T.w('.side-panel') - px) > 16 && n++ < 120) { T.key(T.w('.side-panel') < px ? 'ArrowLeft' : 'ArrowRight', {}, rz); await T.sleep(12); } await T.sleep(250); return T.w('.side-panel'); };
  for (const px of [340, 520, 840]) {
    const got = await setPanel(px);
    B.ok(`panel resized to about ${px} px`, Math.abs(got - px) <= 16, got);
    for (const w of [360, 1366]) { await B.setWidth(w); await window.__inner(`panel ${got}px, page ${w}`, w); }
    B.ok(`panel ${got}px: nothing sticks out of the window`, T.noHScroll() && !T.over(), T.over());
    B.ok(`panel ${got}px: the controls stay inside the panel`, T.qa('.side-panel .urlbar > *, .side-panel .wctl-row > *, .side-panel .panel-h > *').every(e => e.getBoundingClientRect().width * e.getBoundingClientRect().height === 0 || T.inside(e, T.q('.side-panel'), 2)), T.qa('.side-panel .urlbar > *, .side-panel .wctl-row > *').filter(e => e.getBoundingClientRect().width && !T.inside(e, T.q('.side-panel'), 2)).map(e => e.className + ':' + e.textContent.slice(0, 20)));
  }
  await setPanel(720);
  await B.setWidth(393);
}))()
// ---
'size:900x560'
// ---
(async () => B.step('vite: small window', async () => { await T.sleep(400); for (const w of [320, 1920]) { await B.setWidth(w); await window.__inner('window 900x560, page ' + w, w); } B.note('at 900x560 the page area of the preview is ' + T.h('.side-panel .viewport') + ' px high'); B.ok('the page is still visible (the frame is at least 50 px high)', T.h('.side-panel .frame-wrap') >= 50, T.h('.side-panel .frame-wrap')); B.ok('at 900x560 the panel leaves room for the chat and nothing is cut off', T.w('.side-panel') <= 340 && T.onScreen('.side-panel .panel-h .ibtn') && T.onScreen(B.btn('Find breaks')), [T.w('.side-panel'), T.w('.center')]); B.note('exact viewport differs from the chosen width (display scale ' + devicePixelRatio + '): ' + (window.__inexact || []).join(', ')); }))()
// ---
'size:1440x920'
// ---
(async () => B.step('vite: stop while previewing', async () => {
  await T.sleep(300); await B.setWidth(393);
  await B.inv('dev:stop', { id: window.__vite.id });
  const st = await T.until(() => T.q('.side-panel .pvx-state'), 6000);
  B.ok('when the server stops the preview shows the stopped state', !!st && /Dev server is stopped/.test(st.textContent) && !B.wv(), st && st.textContent.slice(0, 80));
  B.ok('the badge and the navigation go away with it', !B.ovf() && T.q('.urlbar .ibtn[title=Reload]').disabled);
  B.ok('the address is kept for the next start', B.addrVal() === '/', B.addrVal());
}))()
// ---
(async () => B.step('next: page loads', async () => {
  await B.select(window.__next);
  await B.openPreview();
  const st = await T.until(() => T.q('.side-panel .pvx-state'), 5000);
  B.ok('the other project has its own stopped state and port', !!st && !!B.btn('Start on :4878', st), st && st.textContent.slice(0, 120));
  T.click(B.btn('Start on :4878', st));
  const ready = await B.waitReady(window.__next.id, 45000);
  B.ok('Next.js dev server ready', !!ready && ready.port === 4878, ready);
  await T.until(() => B.wv(), 8000);
  const title = await B.waitText('#title', /Hello b3 next/, 40000);
  B.ok('the home page rendered (first compile included)', !!title, await B.js('document.body.innerText.slice(0,200)'));
  B.ok('page title', B.wv().getTitle() === 'B3 Next', B.wv().getTitle());
  await B.waitJs('!!document.getElementById("inc") && Object.keys(document.getElementById("inc")).some(k => k.startsWith("__reactProps"))', v => v === true, 20000);
  // The Next dev server may reload the page once by itself right after its first compile (seen on a busy machine:
  // a click was lost and a marker vanished). That is Next, not Studio: wait until the page stays put for 3 s.
  let settled = false, reloads = -1, last = null;
  for (let i = 0; i < 10 && !settled; i++) {
    const o = await B.js('performance.timeOrigin');
    if (o !== last) { reloads++; last = o; }
    await T.sleep(3000);
    settled = (await B.js('performance.timeOrigin')) === o && typeof o === 'number';
  }
  await B.waitJs('!!document.getElementById("inc") && Object.keys(document.getElementById("inc")).some(k => k.startsWith("__reactProps"))', v => v === true, 20000);
  B.note('next settled: ' + settled + ', reloads by Next itself while waiting: ' + Math.max(0, reloads));
  await T.until(() => B.ovf() === 'Fits', 6000);
  B.ok('badge says Fits', B.ovf() === 'Fits', B.ovf());
}))()
// ---
(async () => B.step('next: hot reload', async () => {
  await B.js('window.__mark = "kept"; 1'); await B.tap('#inc');
  await B.waitText('#inc', /count is 1/, 5000);
  B.ok('the client component is interactive', (await B.js('document.getElementById("inc").textContent')) === 'count is 1', await B.js('document.getElementById("inc").textContent'));
  await B.send('edit the message [b3copy b3/Message.new.txt app/Message.js]');
  const txt = await B.waitText('#msg', /message:edited/, 25000);
  B.ok('the text changes after the file edit (Fast Refresh)', !!txt, await B.js('document.getElementById("msg").textContent'));
  B.ok('without a page reload', (await B.js('window.__mark')) === 'kept', await B.js('String(window.__mark)'));
  B.ok('component state survived', (await B.js('document.getElementById("inc").textContent')) === 'count is 1', await B.js('document.getElementById("inc").textContent'));
  await B.send('undo [b3copy b3/Message.orig.txt app/Message.js]');
  B.ok('the second edit arrives too', !!(await B.waitText('#msg', /message:original/, 25000)) && (await B.js('window.__mark')) === 'kept');
}))()
// ---
(async () => B.step('next: navigation', async () => {
  await B.tap('#l-about');
  await T.until(() => B.addrVal() === '/about', 30000);
  B.ok('a Next <Link> click updates the address field', B.addrVal() === '/about', B.addrVal());
  B.ok('the about page is shown', !!(await B.waitText('#title', /About b3 next/, 20000)));
  B.ok('client navigation: no reload', (await B.js('window.__mark')) === 'kept');
  B.ok('the title follows', (await T.until(() => B.wv().getTitle() === 'About B3 Next', 4000)) === true, B.wv().getTitle());
  await B.tap('#l-post');
  await T.until(() => B.addrVal() === '/blog/first-post', 30000);
  B.ok('dynamic route by link', B.addrVal() === '/blog/first-post' && !!(await B.waitText('#slug', /slug:first-post/, 20000)), B.addrVal());
  T.click(T.q('.urlbar .ibtn[title=Back]'));
  await T.until(() => B.addrVal() === '/about', 8000);
  B.ok('Back', B.addrVal() === '/about' && !!(await B.waitText('#title', /About b3 next/, 8000)), B.addrVal());
  T.click(T.q('.urlbar .ibtn[title=Forward]'));
  await T.until(() => B.addrVal() === '/blog/first-post', 8000);
  B.ok('Forward', B.addrVal() === '/blog/first-post', B.addrVal());
  await B.go('/blog/typed-by-hand');
  B.ok('typing a dynamic route navigates', !!(await B.waitText('#slug', /slug:typed-by-hand/, 25000)) && B.addrVal() === '/blog/typed-by-hand', B.addrVal());
  await B.go('/this/page/does/not/exist');
  const nf = await B.waitText('#title', /B3 custom 404/, 25000);
  B.ok('a missing page shows the project\'s own 404 page, not an error overlay', !!nf && !T.q('.side-panel .pvx-over') && B.addrVal() === '/this/page/does/not/exist', B.addrVal());
  B.ok('the badge still works on the 404 page', (await T.until(() => B.ovf() === 'Fits', 5000)) === true, B.ovf());
  await B.js('window.__m3 = 1; 1');
  T.click(T.q('.urlbar .ibtn[title=Reload]'));
  B.ok('Reload', (await B.waitJs('typeof window.__m3 + document.readyState', v => v === 'undefinedcomplete', 15000)) !== null && !!(await B.waitText('#title', /B3 custom 404/, 15000)));
  await B.go('/');
  await B.waitText('#title', /Hello b3 next/, 20000);
  for (const w of [360, 820, 1920]) { await B.setWidth(w); await window.__inner('next, page ' + w, w); }
  await B.setWidth(393);
}))()
// ---
'shot:tools/tests/out/b3-b1-next.png'
// ---
(async () => {
  await B.stopAll();
  return B.step('end', async () => {
    const st = await T.until(() => T.q('.side-panel .pvx-state'), 6000);
    B.ok('stopped state again', !!st);
    B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running));
    B.ok('both ports free', !(await B.listening(4877)) && !(await B.listening(4878)));
  }).then(s => s + '\n' + T.sum());
})()
