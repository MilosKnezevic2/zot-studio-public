// b3 B2: the preview panel against crafted pages: Fits / Overflows badge, Find breaks, picking a problem,
// load failures, hostile pages (popups, downloads, permissions, escapes), heavy pages, a stuck page and a crash.
// Run: tools\tests\b3-bg.bat b3-b2-preview      Ports 4890-4896 (craft), 4897 (https), 4899 must stay unused.
// NOT done here on purpose: alert / confirm / prompt / print pages. Nothing in main.cjs switches dialogs off for the
// preview, so they would open a real, visible dialog on this computer. See the report.
// ---
(async () => {
  await B.boot();
  return B.step('boot', async () => {
    const p = window.__craft = await B.project('craft', 4890, { path: '/d/' });
    window.__https = await B.project('odd-https', 4897);
    await B.select(p);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4890 });
    B.ok('crafted server started', r.ok && !!(await B.waitReady(p.id, 20000)), r);
    await B.openPreview();
    await T.until(() => B.wv(), 8000);
    B.ok('the preview opens on the project\'s start page (/d/)', (await B.waitJs('location.pathname', v => v === '/d/', 8000)) === '/d/' && B.addrVal() === '/d/', B.addrVal());
    window.__msgs = [];
    window.addEventListener('message', (e) => window.__msgs.push(String(JSON.stringify(e.data)).slice(0, 80)));
    window.__load = async (path, titleRe) => { await B.go(path); return B.waitJs('document.title', v => typeof v === 'string' && titleRe.test(v), 12000); };
  });
})()
// ---
(async () => B.step('Fits / Overflows badge', async () => {
  await B.setWidth(393);
  const badge = async (path, want, w) => {
    if (w) await B.setWidth(w);
    await window.__load(path, /Overflow/);
    const got = await T.until(() => (B.ovf() === want ? want : null), 6000);
    B.ok(`${path} at ${B.widthIn().value}px: "${want}"`, got === want, B.ovf());
  };
  await badge('/ov/0', 'Fits');
  await badge('/ov/1', 'Overflows by 1px');
  await badge('/ov/37', 'Overflows by 37px');
  await badge('/ov/300', 'Overflows by 300px');
  await badge('/ov/w500', 'Overflows by 107px');           // a 500 px box in a 393 px page
  const b = T.q('.wctl .ovf');
  B.ok('the overflow badge is the red one, Fits the green one', b.classList.contains('bad') && !b.classList.contains('good'));
  // the same page, other widths: the badge follows without a reload
  for (const [w, want] of [[499, 'Overflows by 1px'], [500, 'Fits'], [501, 'Fits'], [320, 'Overflows by 180px'], [360, 'Overflows by 140px']]) {
    await B.setWidth(w);
    const got = await T.until(() => (B.ovf() === want ? want : null), 5000);
    B.ok(`500 px box at ${w}px: "${want}"`, got === want, B.ovf());
  }
  // scaled preview: the number is in page pixels, not in screen pixels
  await badge('/ov/37', 'Overflows by 37px', 1366);
  B.ok('at 1366 the preview is scaled down', /shown at \d+%/.test(T.q('.wctl-dev').textContent), T.q('.wctl-dev').textContent);
  await badge('/ov/37', 'Overflows by 37px', 2560);
  await badge('/ov/0', 'Fits', 2560);
  // the page changes by itself (as after a hot reload): the badge notices within a few seconds
  await B.setWidth(393);
  await B.js('document.getElementById("box").style.width = "calc(100% + 64px)"; 1');
  B.ok('a change inside the page is noticed without any action', (await T.until(() => (B.ovf() === 'Overflows by 64px' ? 1 : 0), 8000)) === 1, B.ovf());
  await B.js('document.getElementById("box").style.width = "100%"; 1');
  B.ok('and so is the fix', (await T.until(() => (B.ovf() === 'Fits' ? 1 : 0), 8000)) === 1, B.ovf());
}))()
// ---
(async () => B.step('Find breaks', async () => {
  await B.setWidth(393);
  await window.__load('/bk', /Breaks/);
  await T.until(() => T.qa('.wtrack .wbp').length >= 4, 5000);
  B.ok('CSS breakpoints of the page are marked on the track', T.qa('.wtrack .wbp span').map(s => s.textContent).join() === '399,600,799,1024', T.qa('.wtrack .wbp span').map(s => s.textContent));
  B.ok('at 393 the page overflows by 50', (await T.until(() => (B.ovf() === 'Overflows by 50px' ? 1 : 0), 5000)) === 1, B.ovf());
  // How long does the page take to get a new width? (explains a sweep that measures stale widths)
  {
    const node = B.wv(); const lat = [];
    for (const w of [320, 328, 600, 393]) {
      const t0 = performance.now(); node.style.width = w + 'px';
      const got = await B.waitJs('innerWidth', v => Math.abs(v - w) <= 1, 3000);
      lat.push(w + ':' + (got === null ? 'never' : Math.round(performance.now() - t0) + 'ms'));
    }
    node.style.width = '393px';
    B.note('page resize latency ' + lat.join(' '));
    await B.waitJs('innerWidth', v => v === 393, 3000);
  }
  const btn = () => T.qa('.wctl-row .btn').find(b => /Find breaks|Stop/.test(b.textContent));
  T.click(btn());
  await T.until(() => /Stop/.test(btn().textContent), 2000);
  B.ok('while measuring: the button says Stop and the page says so', /Stop/.test(btn().textContent) && !!T.q('.frame-scan') && !!T.q('.wtrack .wscan'), btn().textContent);
  const t0 = Date.now();
  const toast = await T.until(() => (/overflows at|fits at every/.test(B.toast()) ? B.toast() : null), 50000);
  B.note('Find breaks took ' + (Date.now() - t0) + ' ms');
  B.ok('the result names both ranges', toast === 'This page overflows at 320 to 392px, 600 to 792px', toast || B.toast());
  const zones = T.qa('.wtrack .wzone').map(z => z.getAttribute('title'));
  B.ok('both ranges are drawn on the track', zones.join('|') === 'Overflow between 320 and 392 px|Overflow between 600 and 792 px', zones);
  B.ok('the button is back to Find breaks', /Find breaks/.test(btn().textContent) && !T.q('.frame-scan'));
  B.ok('the width is restored', B.widthIn().value === '393' && (await B.waitJs('innerWidth', v => v === 393, 4000)) === 393, [B.widthIn().value, await B.js('innerWidth')]);
  B.ok('the badge is right again after the sweep', (await T.until(() => (B.ovf() === 'Overflows by 50px' ? 1 : 0), 6000)) === 1, B.ovf());
  // a page that fits everywhere
  await window.__load('/ov/0', /Overflow/);
  B.ok('the marks of the previous page are gone on another page', T.qa('.wtrack .wzone').length === 0);
  // the toast of the first sweep must be gone first, or it would be read as the answer of the second one
  await T.until(() => !/overflows at|fits at every/.test(B.toast()), 15000);
  T.click(btn());
  const t2 = await T.until(() => (/overflows at|fits at every/.test(B.toast()) ? B.toast() : null), 50000);
  B.ok('a clean page: "fits at every width"', t2 === 'This page fits at every width from 320 to 1920 px' && T.qa('.wtrack .wzone').length === 0, t2);
  // cancel
  await window.__load('/bk', /Breaks/);
  await B.setWidth(700);
  T.click(btn()); await T.sleep(1500);
  B.ok('it is measuring', /Stop/.test(btn().textContent));
  T.click(btn());
  const t3 = await T.until(() => (B.toast() === 'Stopped looking for breaks' ? 1 : 0), 5000);
  B.ok('Stop cancels it and says so', t3 === 1 && /Find breaks/.test(btn().textContent), B.toast());
  B.ok('after a cancel the width is restored too', B.widthIn().value === '700' && (await B.waitJs('innerWidth', v => v === 700, 4000)) === 700, await B.js('innerWidth'));
  B.ok('a cancelled sweep draws no half result', T.qa('.wtrack .wzone').length === 0, T.qa('.wtrack .wzone').length);
  // closing the panel midway
  T.click(btn()); await T.sleep(1200);
  await B.closePanel();
  await T.sleep(1500);
  B.ok('closing the panel in the middle of a sweep leaves the app healthy', !T.q('.crash') && !(window.__zsErrors > 0) && !document.body.classList.contains('resizing'));
  await B.openPreview();
  await T.until(() => B.wv(), 6000);
  await B.waitJs('document.title', v => v === 'Breaks', 8000);
  B.ok('after reopening: same page, same width, nothing still measuring', B.addrVal() === '/bk' && B.widthIn().value === '700' && (await B.waitJs('innerWidth', v => v === 700, 4000)) === 700 && /Find breaks/.test(btn().textContent), [B.addrVal(), B.widthIn().value]);
  await B.setWidth(393);
}))()
// ---
(async () => B.step('Problems list: pick, filter, copy, ask', async () => {
  const done = await T.until(() => T.qa('.problems .pb-row').length >= 7 && !/checking/.test(T.q('.problems-h').textContent), 45000);
  B.ok('the site check ran by itself and the list is filled', !!done, T.q('.problems').textContent.slice(0, 200));
  const head = T.q('.problems-h').textContent;
  B.ok('header: 2 layout breaks, 5 warnings, 15 pages × 6 sizes', /2 layout breaks/.test(head) && /5 warnings/.test(head) && /15 pages × 6 sizes/.test(head), head);
  const rows = () => T.qa('.problems .pb-row');
  B.ok('seven rows, layout breaks marked as errors', rows().length === 7 && rows().filter(r => r.classList.contains('error')).length === 2, rows().length);
  const row = (re) => rows().find(r => re.test(r.textContent));
  const ov = row(/div\.wide/);
  B.ok('the overflow row: page, element, what is wrong, where', !!ov && ov.textContent.replace(/\s+/g, ' ').includes('/d/overflow→Block div.wide is 500px wide on a 360px screen') && T.q('.pb-w', ov).textContent === '360, 393, 430 px', ov && ov.textContent);
  B.ok('a problem at every size says "every size"', T.q('.pb-w', row(/Tiny legal text/)).textContent === 'every size', T.q('.pb-w', row(/Tiny legal text/)).textContent);
  B.ok('footer names pages and widths', T.q('.pb-foot').textContent === 'Checked 15 pages at 360, 393, 430, 820, 1366, 1920 px', T.q('.pb-foot').textContent);
  // pick the overflow problem
  await B.setWidth(1024);
  T.click(ov);
  await B.waitJs('location.pathname', v => v === '/d/overflow', 8000);
  B.ok('picking a problem navigates to its page', (await B.js('location.pathname')) === '/d/overflow' && B.addrVal() === '/d/overflow', B.addrVal());
  B.ok('and sets the width where it is worst', B.widthIn().value === '360' && (await B.waitJs('innerWidth', v => v === 360, 4000)) === 360, B.widthIn().value);
  const hl = await B.waitJs('(function(){var e=document.querySelector("[data-zs-focus]");if(!e)return "";var s=getComputedStyle(e);return e.tagName+"."+e.className+"|"+s.outlineStyle+"|"+s.outlineColor+"|"+document.querySelectorAll("[data-zs-focus]").length})()', v => !!v && v !== '', 6000);
  B.ok('and outlines exactly that element in red', hl === 'DIV.wide|solid|rgb(255, 59, 59)|1', hl);
  B.ok('the row is marked as the active one', row(/div\.wide/).classList.contains('on') && rows().filter(r => r.classList.contains('on')).length === 1);
  const chip = T.q('.frame-focus');
  B.ok('a chip over the page names what is highlighted', !!chip && chip.textContent.trim() === 'Block div.wide', chip && chip.textContent);
  B.ok('the badge agrees with the checker', (await T.until(() => (B.ovf() === 'Overflows by 140px' ? 1 : 0), 6000)) === 1, B.ovf());
  B.ok('the address field counts the problems of this page', (T.q('.pvx-url .url-bad') || {}).textContent === '1', (T.q('.pvx-url .url-bad') || {}).textContent);
  T.click(chip);
  B.ok('clicking the chip removes the highlight', (await B.waitJs('document.querySelectorAll("[data-zs-focus]").length', v => v === 0, 4000)) === 0 && !T.q('.frame-focus'));
  // pick one on another page
  T.click(row(/Button “Go”/));
  await B.waitJs('location.pathname', v => v === '/d/tap', 8000);
  const hl2 = await B.waitJs('(function(){var e=document.querySelector("[data-zs-focus]");return e?e.tagName+":"+e.textContent:""})()', v => !!v, 6000);
  B.ok('picking the tap target problem goes to /d/tap and outlines the button', hl2 === 'BUTTON:Go' && B.addrVal() === '/d/tap' && B.widthIn().value === '360', [hl2, B.addrVal(), B.widthIn().value]);
  // the highlight survives a reload of the page
  T.click(T.q('.urlbar .ibtn[title=Reload]'));
  await T.sleep(1200);
  B.ok('the highlight is put back after a reload', (await B.waitJs('(document.querySelector("[data-zs-focus]")||{}).tagName||""', v => v === 'BUTTON', 6000)) === 'BUTTON');
  // filters
  const seg = (re) => T.qa('.problems .pb-bar .seg button').find(b => re.test(b.textContent));
  B.ok('filter counts: all 7, this page 1, breaks layout 2', seg(/All pages/).textContent.trim() === 'All pages 7' && seg(/This page/).textContent.trim() === 'This page 1' && seg(/Breaks layout/).textContent.trim() === 'Breaks layout 2', T.qa('.problems .pb-bar .seg button').map(b => b.textContent));
  T.click(seg(/This page/)); await T.sleep(120);
  B.ok('"This page" shows only the problem of /d/tap', rows().length === 1 && /Button “Go”/.test(rows()[0].textContent), rows().map(r => r.textContent));
  T.click(seg(/Breaks layout/)); await T.sleep(120);
  B.ok('"Breaks layout" shows the two errors', rows().length === 2 && rows().every(r => r.classList.contains('error')), rows().length);
  window.__clip = null;
  T.click(T.q('.problems .pb-bar .ibtn[title^=Copy]')); await T.sleep(80);
  B.ok('Copy copies the filtered list as text', typeof window.__clip === 'string' && window.__clip.split('\n').length === 2 && window.__clip.startsWith('/d/overflow -> Block div.wide is 500px wide on a 360px screen (at 360, 393, 430 px) [div.wide]'), window.__clip);
  T.click(seg(/All pages/)); await T.sleep(120);
  // go to a clean page: "This page" is empty and says so
  await window.__load('/d/tap-ok', /Case tap-ok/);
  T.click(seg(/This page/)); await T.sleep(150);
  B.ok('on a clean page "This page" says there is nothing, and offers the full list', /No problems on this page\./.test(T.q('.problems .pb-list').textContent) && !!B.btn('Show all 7', T.q('.problems')), T.q('.problems .pb-list').textContent);
  T.click(B.btn('Show all 7', T.q('.problems'))); await T.sleep(120);
  B.ok('"Show all" goes back to all pages', rows().length === 7);
  // ask zot
  T.click(B.btn('Ask zot to fix', T.q('.problems')) || T.q('.problems .pb-bar .btn.primary')); await T.sleep(300);
  const ta = T.q('.composer textarea');
  B.ok('"Ask zot to fix" puts the list into the message box, nothing is sent', !!ta && /found 7 problems/.test(ta.value) && ta.value.includes('/d/overflow -> Block div.wide') && ta.value.includes('/d/alt -> Image img has no alt text') && !T.q('.send.stop') && T.qa('.umsg').length === 0, ta && ta.value.slice(0, 200));
  T.type(ta, '');
  // the page menu of the address field
  T.click(T.q('.pvx-url .ibtn')); 
  const menu = await T.until(() => T.q('.pop .pvx-pages'), 3000);
  const items = menu ? T.qa('.mi', menu) : [];
  B.ok('the page menu lists the pages of the site with their problem counts', items.length === 15 && items.some(i => /\/d\/overflow/.test(i.textContent) && /1 problem/.test(i.textContent)) && items.some(i => /\/d\/overflow-ok/.test(i.textContent) && !/problem/.test(i.textContent)), items.length);
  T.click(items.find(i => /\/d\/small$|\/d\/smallCase small/.test(i.textContent.replace(/1 problem/, '')) || /^\/d\/small/.test(T.q('.mi-label', i).textContent) && T.q('.mi-label', i).textContent === '/d/small'));
  B.ok('picking a page from the menu navigates', (await B.waitJs('location.pathname', v => v === '/d/small', 8000)) === '/d/small' && !T.q('.pop .pvx-pages'), B.addrVal());
  // collapse / expand
  T.click(T.q('.problems-h')); await T.sleep(150);
  B.ok('the list can be folded away', !T.q('.problems.open') && !T.q('.problems .pb-list') && /2 layout breaks/.test(T.q('.problems-h').textContent));
  T.click(T.q('.problems-h')); await T.sleep(150);
  B.ok('and opened again', !!T.q('.problems.open .pb-list'));
  window.__shot1 = true;
}))()
// ---
(async () => { T.click(T.qa('.problems .pb-row').find(r => /div\.wide/.test(r.textContent))); await T.sleep(1800); return B.shot('b3-b2-problem'); })()
// ---
(async () => B.step('failed to load', async () => {
  await B.setting('quality.responsive', false); await T.sleep(300);
  await B.setWidth(393);
  await B.go('http://localhost:4899/nothing-here');
  const over = await T.until(() => T.q('.side-panel .pvx-over'), 10000);
  B.ok('a page that cannot be reached shows "This page did not load"', !!over && /This page did not load/.test(over.textContent), over && over.textContent);
  B.ok('with the reason and the address', !!over && /ERR_CONNECTION_REFUSED/.test(over.textContent) && /-102/.test(over.textContent) && over.textContent.includes('http://localhost:4899/nothing-here'), over && over.textContent);
  B.ok('no Fits badge and no Find breaks over an error', !B.ovf() && T.qa('.wctl-row .btn').find(b => /Find breaks/.test(b.textContent)).disabled, B.ovf());
  B.ok('the address field shows the full address that failed', B.addrVal() === 'http://localhost:4899/nothing-here', B.addrVal());
  T.click(B.btn('Retry', over));
  const again = await T.until(() => { const o = T.q('.side-panel .pvx-over'); return o && /ERR_CONNECTION_REFUSED/.test(o.textContent) ? o : null; }, 6000);
  B.ok('Retry tries again (and fails again the same way)', !!again, (T.q('.side-panel .pvx-over') || {}).textContent);
  await window.__load('/ok', /Craft ok/);
  B.ok('typing a good path afterwards works and the error is gone', !T.q('.side-panel .pvx-over') && (await B.js('location.href')) === 'http://localhost:4890/ok' && B.addrVal() === '/ok', [B.addrVal(), await B.js('location.href')]);
  B.ok('badge is back', (await T.until(() => (B.ovf() === 'Fits' ? 1 : 0), 6000)) === 1, B.ovf());
  // a 404 answer is a page, not a load failure
  await window.__load('/no/such/page', /Not found/);
  B.ok('a 404 page of the site is shown as the page it is', !T.q('.side-panel .pvx-over') && (await B.js('document.getElementById("title").textContent')) === 'Craft 404');
  // a slow page shows the loading bar, then the page
  await B.go('/h/slow?ms=2500');
  const bar = await T.until(() => T.q('.side-panel .pvx-loadbar'), 2000);
  B.ok('a slow page shows a loading bar', !!bar);
  B.ok('and then the page', (await B.waitJs('document.title', v => v === 'Slow page', 8000)) === 'Slow page' && !!(await T.until(() => !T.q('.side-panel .pvx-loadbar'), 4000)));
  // a page that never finishes loading: what there is of it is shown, and the app is not blocked
  await B.go('/h/hang');
  await T.sleep(2500);
  B.ok('a page that never finishes: the app stays usable, the address is right and the loading bar shows', B.wv().getURL() === 'http://localhost:4890/h/hang' && B.wv().isLoading() && !!T.q('.side-panel .pvx-loadbar') && !T.q('.crash') && (await B.inv('app:info')).ok, [B.wv().getURL(), B.wv().isLoading()]);
  await T.sleep(11000);
  B.ok('a page that is only slow to load is not called "not responding"', !T.qa('.side-panel .pvx-over').some(o => /not responding/.test(o.textContent)), (T.q('.side-panel .pvx-over') || {}).textContent);
  await window.__load('/ok', /Craft ok/);
  B.ok('leaving the never-ending page works', (await B.js('location.pathname')) === '/ok');
}))()
// ---
(async () => B.step('redirects, strict headers', async () => {
  await B.go('/h/redirect-in');
  B.ok('a redirect inside the site: the address field shows where it ended', (await B.waitJs('location.search', v => v === '?from=redirect-in', 8000)) !== null && B.addrVal() === '/ok?from=redirect-in', B.addrVal());
  await B.go('/h/redirect-out');
  const there = await B.waitJs('location.href', v => v === 'http://127.0.0.1:4890/ok?from=preview', 8000);
  B.ok('a redirect to another origin is followed like in a browser', there === 'http://127.0.0.1:4890/ok?from=preview', await B.js('location.href'));
  B.ok('the address field then shows the whole address, so it is clear the site was left', B.addrVal() === 'http://127.0.0.1:4890/ok?from=preview', B.addrVal());
  B.ok('the page there still has no access to the app', (await B.js('typeof window.zot + typeof require')) === 'undefinedundefined');
  await window.__load('/ok', /Craft ok/);
  B.ok('typing a path goes back to the project\'s own site', (await B.js('location.origin')) === 'http://localhost:4890', await B.js('location.href'));
  await window.__load('/h/xfo', /Strict headers/);
  B.ok('a page with X-Frame-Options: DENY and a strict CSP is previewed', (await B.js('document.getElementById("title").textContent')) === 'Strict headers' && !T.q('.side-panel .pvx-over'));
  B.ok('measuring works on it (Fits badge)', (await T.until(() => (B.ovf() === 'Fits' ? 1 : 0), 6000)) === 1, B.ovf());
  B.ok('width changes work on it', (await B.setWidth(500), await B.waitJs('innerWidth', v => v === 500, 4000)) === 500);
  await B.setWidth(393);
}))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
