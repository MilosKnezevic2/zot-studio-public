// b3 F1, inside the Preview Lab window (see b3-f1-lab.js). Crafted site on port 4873, page /bk:
// overflows by 50 below 400 px and by 30 from 600 to 799 px; CSS breakpoints 399, 600, 799, 1024.
// ---
(async () => L.step('opens', async () => {
  const wv = await L.until(() => L.wv(), 10000);
  L.ok('the Lab shows the page in a webview', !!wv);
  L.ok('the page is the one the preview showed (/bk)', (await L.waitJs('document.title', v => v === 'Breaks', 12000)) === 'Breaks');
  L.ok('the window title names the project', /^Preview Lab · b3 craft$/.test(document.title), document.title);
  const w0 = +L.width().value;
  L.ok('the width is the preview\'s width, and true inside the page', (await L.waitJs('innerWidth', v => v === w0, 8000)) === w0, [w0, await L.js('innerWidth')]);
  L.ok('four tabs', ['Size', 'Platform', 'Checks', 'Site'].every(t => !!L.tab(t)));
  window.__w0 = w0;
}))()
// ---
(async () => L.step('width and height controls change the true viewport', async () => {
  L.tab('Size').click(); await L.sleep(200);
  await L.setNum(L.width(), 500);
  L.ok('typed width 500: the page is 500 wide', (await L.waitJs('innerWidth', v => v === 500, 8000)) === 500 && /^500 ×/.test(L.dim()), [await L.js('innerWidth'), L.dim()]);
  for (const [txt, want] of [['+10', 510], ['+1', 511], ['−1', 510], ['−10', 500]]) {
    L.qa('.lab-step button').find(b => b.textContent.trim() === txt).click();
    L.ok(`${txt}: ${want}`, (await L.waitJs('innerWidth', v => v === want, 6000)) === want, await L.js('innerWidth'));
  }
  // arrow keys on the window (not in a field)
  document.activeElement && document.activeElement.blur();
  L.key('ArrowRight', {}, document.body); await L.sleep(50);
  L.ok('→ moves 1 px', (await L.waitJs('innerWidth', v => v === 501, 6000)) === 501, await L.js('innerWidth'));
  L.key('ArrowLeft', { shiftKey: true }, document.body);
  L.ok('Shift+← moves 10 px', (await L.waitJs('innerWidth', v => v === 491, 6000)) === 491, await L.js('innerWidth'));
  // arrow keys inside the width field change it too (NumField)
  const wf = L.width(); wf.focus(); L.key('ArrowUp', {}, wf); await L.sleep(100); wf.blur();
  L.ok('↑ in the width field adds 1', (await L.waitJs('innerWidth', v => v === 492, 6000)) === 492);
  // limits
  await L.setNum(L.width(), 100);
  L.ok('a width below the minimum is clamped (320)', (await L.waitJs('innerWidth', v => v === 320, 6000)) === 320, await L.js('innerWidth'));
  await L.setNum(L.width(), 9999);
  const big = +L.width().value;
  L.ok('a width above the maximum is clamped', big <= 3840 && big >= 2560 && (await L.waitJs('innerWidth', v => v === big, 8000)) === big, [big, await L.js('innerWidth')]);
  // height: the visible page height is the device height minus the browser bars of the platform
  await L.setNum(L.width(), 393);
  await L.setNum(L.height(), 700);
  const ih = await L.waitJs('innerHeight', v => typeof v === 'number', 6000);
  L.ok('height 700: the page height follows (700 minus the bars of the platform)', ih > 400 && ih <= 700 && /× 700$/.test(L.dim().trim()), [ih, L.dim()]);
  await L.setNum(L.height(), 100);
  L.ok('a height below 320 is clamped', /× 320$/.test(L.dim().trim()), L.dim());
  await L.setNum(L.height(), 852);
  // drag handles
  const hx = L.q('.lab-hx');
  const r = hx.getBoundingClientRect();
  const ev = (type, x, y) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1, view: window });
  const before = +L.width().value;
  hx.dispatchEvent(ev('mousedown', r.left + 3, r.top + 20));
  for (let i = 1; i <= 6; i++) { window.dispatchEvent(ev('mousemove', r.left + 3 + i * 10, r.top + 20)); await L.sleep(20); }
  window.dispatchEvent(ev('mouseup', r.left + 63, r.top + 20)); await L.sleep(200);
  const after = +L.width().value;
  L.ok('dragging the side handle widens the page, and the page follows', after > before && (await L.waitJs('innerWidth', v => v === after, 6000)) === after, [before, after]);
  L.ok('no stuck drag state', !document.body.classList.contains('resizing') && !document.body.classList.contains('resizing-y'));
  // rotate
  await L.setNum(L.width(), 393); await L.setNum(L.height(), 852);
  L.btn('Rotate', L.q('.lab-sec')).click(); await L.sleep(200);
  L.ok('Rotate swaps width and height', /^852 × 393$/.test(L.dim().trim()) && (await L.waitJs('innerWidth', v => v === 852, 6000)) === 852, L.dim());
  L.btn('Rotate', L.q('.lab-sec')).click(); await L.sleep(200);
}))()
// ---
(async () => L.step('breakpoints, badge and Find breaks', async () => {
  const bps = await L.until(() => L.qa('.lab-bps .bp-main').map(b => b.textContent).join() || null, 6000);
  L.ok('the CSS breakpoints of the page are listed', bps === '399,600,799,1024', bps);
  L.qa('.lab-bps button').find(b => b.textContent === '398').click();
  L.ok('one click goes 1 px below a breakpoint', (await L.waitJs('innerWidth', v => v === 398, 6000)) === 398);
  const hint = await L.until(() => { const h = L.qa('.lab-hint').find(x => /scrolls sideways by/.test(x.textContent)); return h ? h.textContent : null; }, 8000);
  L.ok('at 398 the hint says: scrolls sideways by 50px', /At 398px this page scrolls sideways by 50px/.test(hint || ''), hint);
  L.ok('the header badge counts the issue', /issue/.test(L.q('.lab-top .ovf').textContent), L.q('.lab-top .ovf').textContent);
  L.qa('.lab-bps button').find(b => b.textContent === '400').click();
  const fits = await L.until(() => L.qa('.lab-hint').find(x => /Current width fits/.test(x.textContent)), 8000);
  L.ok('at 400 it fits', !!fits);
  // Find breaks: the same two ranges as in the main preview
  L.btn('Find every width that breaks', L.q('.lab-sec')).click();
  const zones = await L.until(() => { const z = L.qa('.lab-zones button').map(b => b.textContent.trim()); return z.length ? z : null; }, 60000);
  L.ok('Find breaks: 320 to 392 and 600 to 792', !!zones && zones.join('|') === '320 to 392 px|600 to 792 px', zones);
  L.ok('the width is restored afterwards', (await L.waitJs('innerWidth', v => v === 400, 6000)) === 400, await L.js('innerWidth'));
  L.qa('.lab-zones button')[1].click();
  L.ok('a range button jumps to its first width', (await L.waitJs('innerWidth', v => v === 600, 6000)) === 600);
}))()
// ---
(async () => L.step('platforms change the user agent and reload', async () => {
  L.tab('Platform').click(); await L.sleep(200);
  const plats = L.qa('.lab-plats button');
  L.ok('six platforms', plats.length === 6, plats.length);
  const want = { iOS: /iPhone OS 18_5.*Safari/, Android: /Android 10; K.*Mobile Safari/, 'macOS Safari': /Macintosh.*Version\/18\.5 Safari/, 'macOS Chrome': /Macintosh.*Chrome\/140/, 'Windows Chrome / Edge': /Windows NT 10\.0.*Chrome\/140/, 'Windows Firefox': /Windows NT 10\.0.*Firefox\/143/ };
  L.ok('the platform of the starting device (iPhone 393) is iOS Safari', plats[0].classList.contains('on'));
  // the active one last: clicking the platform that is already chosen changes nothing
  for (const b of [...plats.slice(1), plats[0]]) {
    const label = L.q('b', b).textContent + ' ' + L.q('span span', b).textContent;
    await L.js('window.__mark = 1; 1');
    b.click();
    const ua = await L.waitJs('navigator.userAgent', v => typeof v === 'string' && Object.entries(want).some(([k, re]) => label.startsWith(k) && re.test(v)), 10000);
    const reloaded = await L.waitJs('typeof window.__mark', v => v === 'undefined', 8000);
    L.ok(`${label}: navigator.userAgent changes and the page reloads`, !!ua && reloaded === 'undefined', [label, await L.js('navigator.userAgent')]);
    L.ok(`${label}: the page shown is the UA string`, (L.q('.pvx-ua') || {}).textContent === ua, (L.q('.pvx-ua') || {}).textContent);
  }
  // touch platforms show browser bars and a toggle; collapsing the bars gives the page more height
  plats[0].click(); await L.sleep(800);
  const h1 = await L.waitJs('innerHeight', v => typeof v === 'number', 6000);
  const tg = L.qa('.lab-sec button.toggle-row').find(x => /Browser bars hidden/.test(x.textContent));
  if (tg) tg.click(); await L.sleep(400);
  const h2 = await L.waitJs('innerHeight', v => typeof v === 'number' && v !== h1, 6000);
  L.ok('iOS: hiding the bars makes the visible page taller', !!tg && h2 > h1, [h1, h2, !!tg]);
  if (tg) tg.click(); await L.sleep(300);
}))()
// ---
(async () => L.step('zoom', async () => {
  L.tab('Size').click(); await L.sleep(100);
  await L.setNum(L.width(), 600);
  L.tab('Platform').click(); await L.sleep(150);
  const zb = (z) => L.qa('.lab-sec .seg button').find(b => b.textContent.trim() === z + '%');
  zb(150).click();
  L.ok('150 %: the page lays itself out at 400 CSS px', (await L.waitJs('innerWidth', v => v === 400, 8000)) === 400, await L.js('innerWidth'));
  L.ok('and the hint says so', /as if it were 400px wide/.test(L.q('.lab-sec').textContent));
  zb(200).click();
  L.ok('200 %: 300 CSS px (the 320 minimum does not apply to zoom)', (await L.waitJs('innerWidth', v => v === 300, 8000)) === 300, await L.js('innerWidth'));
  // the zoom survives a reload of the page
  L.q('.lab-top .ibtn[title=Reload]').click(); await L.sleep(1500);
  L.ok('the zoom stays after a reload', (await L.waitJs('innerWidth', v => v === 300, 8000)) === 300, await L.js('innerWidth'));
  zb(100).click();
  L.ok('back to 100 %', (await L.waitJs('innerWidth', v => v === 600, 8000)) === 600);
  // view zoom (Fit / 50 / 75 / 100) only scales the drawing, not the page
  const vz = (t) => L.qa('.lab-top .seg button').find(b => b.textContent.startsWith(t));
  vz('50%').click(); await L.sleep(300);
  L.ok('view 50 %: the page keeps its width', (await L.js('innerWidth')) === 600);
  vz('Fit').click(); await L.sleep(200);
}))()
// ---
(async () => L.step('Checks tab and overlays', async () => {
  L.tab('Size').click(); await L.sleep(100);
  await L.setNum(L.width(), 393);
  L.tab('Checks').click(); await L.sleep(200);
  const row = await L.until(() => L.qa('.lab-row b').find(b => /Scrolls sideways by 50px/.test(b.textContent)), 8000);
  L.ok('Checks: scrolls sideways by 50px at 393', !!row, L.qa('.lab-row b').map(b => b.textContent));
  const prob = await L.until(() => L.qa('.lab-row b').find(b => /Block div\.x/.test(b.textContent)), 20000);
  L.ok('the site check of this page at 393 names the culprit', !!prob, L.qa('.lab-row').map(r => r.textContent.slice(0, 80)));
  L.ok('Checks counts it in its tab', !!L.q('.lab-tabs .cnt.bad'));
  // overflow overlay on by default: the culprit is marked inside the page
  const marked = await L.waitJs('document.querySelectorAll("[data-zs=overflow]").length', v => v >= 1, 6000);
  L.ok('the overflow overlay marks the culprit in the page', marked >= 1, marked);
  const tgl = (re) => L.qa('.lab-sec button.toggle-row').find(b => re.test(b.textContent));
  const ov = tgl(/Elements that cause overflow/);
  ov.click(); await L.sleep(500);
  L.ok('switched off: no outline style is applied', (await L.js('getComputedStyle(document.querySelector("[data-zs=overflow]") || document.body).outlineStyle')) !== 'solid' || (await L.js('document.querySelectorAll("[data-zs=overflow]").length')) === 0);
  ov.click(); await L.sleep(400);
  const bx = tgl(/Every box/);
  bx.click(); await L.sleep(500);
  L.ok('"Every box" outlines every element', /solid/.test(await L.js('getComputedStyle(document.querySelector("p")).outlineStyle')));
  bx.click(); await L.sleep(400);
  L.ok('and off again', !/solid/.test(await L.js('getComputedStyle(document.querySelector("p")).outlineStyle')));
  // show the culprit
  const show = L.q('.lab-culprits .pvx-culprit');
  if (show) show.click();
  const hl = await L.waitJs('(document.querySelector("[data-zs-focus]")||{}).className||""', v => v === 'x', 6000);
  L.ok('"show" outlines the culprit', hl === 'x', hl);
  // copy buttons (clipboard is trapped in the test)
  window.__clip = null;
  L.btn('Copy as a request for zot', L.q('.lab-sec')).click(); await L.sleep(100);
  L.ok('Copy as a request for zot copies the problem list', typeof window.__clip === 'string' && /\/bk -> Block div\.x/.test(window.__clip), window.__clip);
}))()
// ---
(async () => L.step('Site tab', async () => {
  L.tab('Site').click();
  const rows = await L.until(() => (L.qa('.lab-site .pb-row').length ? L.qa('.lab-site .pb-row') : null), 45000);
  L.ok('the Site tab lists the problems of every page', !!rows && rows.length >= 1, L.q('.lab-site') && L.q('.lab-site').textContent.slice(0, 200));
  // /bk links nowhere and this port has no sitemap: the site is that one page, with its one problem
  const opts = L.qa('.lab-top .lab-page option').map(o => o.textContent);
  L.ok('the page picker lists the pages of the site with their problem count', opts.join('|') === 'Pick a page…|/bk (1)', opts);
}))()
// ---
(async () => L.step('phone address and QR', async () => {
  L.tab('Platform').click(); await L.sleep(200);
  const url = (L.q('.pvx-phone .lan-url') || {}).textContent || '';
  L.ok('the phone address is the LAN address of the server with the page', /^http:\/\/\d+\.\d+\.\d+\.\d+:4873\/bk$/.test(url), url);
  const img = L.q('.pvx-phone img.qr');
  L.ok('a QR code is shown for it', !!img && /^data:image\/png/.test(img.src));
  window.__clip = null;
  L.btn('Copy link', L.q('.pvx-phone')).click(); await L.sleep(100);
  L.ok('Copy link copies exactly that address', window.__clip === url, window.__clip);
}))()
// ---
'size:720x480'
// ---
(async () => L.step('the smallest Lab window (720x480)', async () => {
  await L.sleep(400);
  L.ok('no sideways scroll of the window at 720x480', document.documentElement.scrollWidth <= innerWidth + 1, [document.documentElement.scrollWidth, innerWidth]);
  const top = L.q('.lab-top');
  const cut = L.qa('.lab-top > *').filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; }).map(e => e.className || e.tagName);
  L.ok('nothing in the top bar is cut off by the window edge', cut.length === 0, cut);
  L.ok('the panel toggle is reachable', (() => { const b = L.q('.lab-top .ibtn[title^="Toggle panel"]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight; })());
  for (const t of ['Size', 'Platform', 'Checks', 'Site']) { L.tab(t).click(); await L.sleep(250); }
  L.ok('every tab opens at this size without a crash', !L.q('.crash'));
}))()
// ---
'shot:tools/tests/out/b3-f1-lab-small.png'
// ---
'size:1500x960'
// ---
(async () => L.step('Ctrl+P hides and shows the panel', async () => {
  L.key('p', { ctrlKey: true }, document.body); await L.sleep(200);
  L.ok('Ctrl+P hides the panel', !L.q('.lab-side'));
  L.key('p', { ctrlKey: true }, document.body); await L.sleep(200);
  L.ok('and shows it again', !!L.q('.lab-side'));
  L.tab('Size').click();
}))()
// ---
'shot:tools/tests/out/b3-f1-lab.png'
// ---
(async () => L.step('the Lab when the server stops', async () => {
  const id = new URLSearchParams(location.hash.replace(/^#lab\??/, '')).get('id');
  await window.zot.invoke('dev:stop', { id });
  const st = await L.until(() => L.q('.pvx-labstate'), 10000);
  L.ok('the Lab shows the stopped state, no webview left', !!st && /stopped/i.test(st.textContent) && !L.wv(), st && st.textContent.slice(0, 80));
  // the Lab may start it again
  const start = L.qa('.pvx-labstate button').find(b => /Start/.test(b.textContent));
  L.ok('with a Start button', !!start);
  start.click();
  const wv = await L.until(() => L.wv(), 20000);
  L.ok('Start from the Lab brings the page back', !!wv && (await L.waitJs('document.title', v => v === 'Breaks', 15000)) === 'Breaks');
  // tell the main window we are done
  await window.zot.invoke('projects:update', { id, patch: { dev: { port: 4873, path: '/lab-done', lan: true } } });
}))()
// ---
(async () => L.sum())()
