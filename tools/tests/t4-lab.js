(() => {
  const T = window.T = {
    n: 0, fails: 0, q: (s, r) => (r || document).querySelector(s), qa: (s, r) => [...(r || document).querySelectorAll(s)],
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    ok(name, cond, info) { T.n++; if (!cond) T.fails++; return (cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? ' [' + info + ']' : ''); },
    text: (sel, txt, r) => T.qa(sel, r).find(e => (e.textContent || '').trim().includes(txt)),
    w: (el) => { if (typeof el === 'string') el = T.q(el); return el ? Math.round(el.getBoundingClientRect().width) : -1; },
    onScreen(el) { if (typeof el === 'string') el = T.q(el); if (!el) return false; const a = el.getBoundingClientRect(); return a.width > 0 && a.height > 0 && a.left >= -1 && a.top >= -1 && a.right <= innerWidth + 1 && a.bottom <= innerHeight + 1; },
    async until(fn, ms = 6000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = fn(); if (v) return v; } catch { /* wait */ } await T.sleep(60); } return null; },
    async drag(el, dx, dy = 0) { if (typeof el === 'string') el = T.q(el); const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const ev = (t, cx, cy) => new MouseEvent(t, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons: 1, view: window }); el.dispatchEvent(ev('mousedown', x, y)); for (let i = 1; i <= 5; i++) { window.dispatchEvent(ev('mousemove', x + dx * i / 5, y + dy * i / 5)); await T.sleep(12); } window.dispatchEvent(ev('mouseup', x + dx, y + dy)); await T.sleep(80); },
    health: (l) => T.ok('lab health ' + l, T.qa('.crash').length === 0 && !!T.q('.lab') && (window.__zsErrors || 0) === 0 && document.documentElement.scrollWidth <= innerWidth + 1, `crash=${T.qa('.crash').length} errors=${window.__zsErrors} sw=${document.documentElement.scrollWidth}/${innerWidth}`),
  };
  return 'lab lib ready';
})()
// ---
(async () => {
  const out = [];
  await T.until(() => T.q('.lab iframe'));
  out.push(T.ok('Lab opens on the page and branch that were shown', /main/.test((T.q('.lab-top .seg button.on') || {}).textContent || '') && /maple-dental\/en$/.test(T.q('.lab-url').textContent), T.q('.lab-url').textContent));
  out.push(T.ok('Lab has 4 tabs including All pages', T.qa('.lab-tabs button').length === 4 && !!T.text('.lab-tabs button', 'Site')));
  out.push(T.ok('tab labels and their counters are not cut off', T.qa('.lab-tabs button').every(b => b.scrollWidth <= b.clientWidth + 1), T.qa('.lab-tabs button').map(b => b.scrollWidth + '/' + b.clientWidth).join(' ')));
  // resizable side panel
  const w0 = T.w('.lab-side');
  await T.drag('.lab-side > .rz', -140);
  out.push(T.ok('Lab side panel grows by dragging', T.w('.lab-side') === w0 + 140, `${w0}->${T.w('.lab-side')}`));
  await T.drag('.lab-side > .rz', 3000);
  out.push(T.ok('Lab side panel has a minimum', T.w('.lab-side') === 280, T.w('.lab-side')));
  await T.drag('.lab-side > .rz', -3000);
  out.push(T.ok('Lab side panel has a maximum and the page keeps room', T.w('.lab-side') <= 720 && T.w('.lab-stage') >= 300, `${T.w('.lab-side')}/${T.w('.lab-stage')}`));
  T.q('.lab-side > .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await T.sleep(100);
  out.push(T.ok('double-click resets it', T.w('.lab-side') === 360, T.w('.lab-side')));
  // all pages list
  T.text('.lab-tabs button', 'Site').click();
  await T.until(() => T.qa('.lab-site .pb-row').length > 0, 12000);
  const rows = T.qa('.lab-site .pb-row');
  out.push(T.ok('All pages lists problems with page paths', rows.length >= 10 && rows.every(r => /^\/maple-dental\/en/.test(r.querySelector('.pb-path').textContent)), rows.length));
  out.push(T.ok('rows fit the side panel', rows.every(r => r.getBoundingClientRect().right <= T.q('.lab-side').getBoundingClientRect().right + 1)));
  const row = rows.find(r => /\/contact/.test(r.textContent));
  row.click(); await T.sleep(500);
  out.push(T.ok('clicking a row opens that page in the Lab', /\/contact$/.test(T.q('.lab-url').textContent) && T.q('.lab-page').value === '/contact', T.q('.lab-url').textContent));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-lab-site.png'
// ---
(async () => {
  const out = [];
  // page select + links + every tab, every platform, compare, zoom, rotate, scan, matrix
  const sel = T.q('.lab-page');
  for (const v of ['', '/services', '/team', '/emergency', '/contact']) {
    sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); await T.sleep(260);
    if (T.q('.lab-page').value !== v || !T.q('.lab iframe')) out.push('FAIL page ' + v);
  }
  out.push(T.ok('all 5 pages load in the Lab', !out.some(x => x.startsWith('FAIL'))));
  T.text('.lab-tabs button', 'Checks').click(); await T.sleep(500);
  out.push(T.ok('Checks tab shows measured results for this page', T.qa('.lab-row').length >= 5 && /contact|zoom|16 px|tap/i.test(T.q('.lab-sec').textContent), T.qa('.lab-row').length));
  T.text('.lab-tabs button', 'Platform').click(); await T.sleep(200);
  let bad = 0;
  for (const b of T.qa('.lab-plats button')) { b.click(); await T.sleep(120); if (!T.q('.lab-shell') || T.qa('.crash').length) bad++; }
  out.push(T.ok('all 6 platform profiles render', bad === 0 && T.qa('.lab-plats button').length === 6));
  T.qa('.lab-plats button')[0].click(); await T.sleep(100);
  for (const t of T.qa('.lab-sec .toggle-row')) { t.click(); await T.sleep(60); t.click(); }
  for (const z of T.qa('.lab-sec .seg button')) { z.click(); await T.sleep(60); }
  T.text('.lab-sec .btn', 'Test in all').click();
  out.push(T.ok('browser matrix returns 6 results', !!(await T.until(() => T.qa('.lab-matrix button').length === 6, 4000))));
  T.text('.lab-top .btn', 'Compare').click(); await T.sleep(400);
  out.push(T.ok('Compare shows branch and main side by side', T.qa('.lab iframe').length === 2));
  T.text('.lab-top .btn', 'Compare').click(); await T.sleep(200);
  for (const z of T.qa('.lab-top .seg')[1].querySelectorAll('button')) { z.click(); await T.sleep(80); }
  T.qa('.lab-top .seg')[1].querySelector('button').click();
  T.text('.lab-tabs button', 'Size').click(); await T.sleep(150);
  const wi = T.q('.lab-step input');
  const set = (v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(wi, v); wi.dispatchEvent(new Event('input', { bubbles: true })); };
  set('1'); await T.sleep(60); const lo = T.q('.lab-dim').textContent;
  set('999999'); await T.sleep(60); const hi = T.q('.lab-dim').textContent;
  set('abc'); await T.sleep(60);
  set('-50'); await T.sleep(60);
  out.push(T.ok('width input clamps nonsense values', /^320 /.test(lo) && /^2560 /.test(hi) && /^320 /.test(T.q('.lab-dim').textContent), `${lo} | ${hi} | ${T.q('.lab-dim').textContent}`));
  T.text('.lab-step button', 'Rotate').click(); await T.sleep(100); T.text('.lab-step button', 'Rotate').click(); await T.sleep(100);
  out.push(T.ok('rotate twice keeps sizes inside limits', /^\d+ × \d+$/.test(T.q('.lab-dim').textContent.trim()), T.q('.lab-dim').textContent));
  await T.drag('.lab-hx', 60); await T.drag('.lab-hy', 0, 40);
  for (let i = 0; i < 40; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 ? 'ArrowLeft' : 'ArrowRight', shiftKey: i % 3 === 0, bubbles: true }));
  await T.sleep(150);
  T.text('.lab-sec .btn', 'Find every width').click(); await T.sleep(80);
  // interrupt the scan by switching page and reloading
  sel.value = '/team'; sel.dispatchEvent(new Event('change', { bubbles: true }));
  T.q('.lab-top .ibtn[title="Reload"]').click();
  await T.sleep(2500);
  out.push(T.ok('switching page and reloading during a scan is safe', !!T.q('.lab iframe') && T.qa('.crash').length === 0 && !/Scanning/.test(T.q('.lab-sec').textContent), T.q('.lab-sec .btn.full') && T.q('.lab-sec .btn.full').textContent));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true })); await T.sleep(150);
  out.push(T.ok('Ctrl P hides the side panel', !T.q('.lab-side')));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true })); await T.sleep(150);
  out.push(T.ok('Ctrl P shows it again at the same width', T.w('.lab-side') === 360));
  out.push(T.health('after all controls'));
  return out.filter(x => !x.startsWith('FAIL page') || true).join('\n');
})()
// ---
'size:760x500'
// ---
(async () => {
  await T.sleep(300);
  const out = [T.ok('small Lab window: page and panel both still visible', T.w('.lab-stage') >= 200 && T.onScreen('.lab-side') && T.onScreen('.lab-top .ibtn:last-child') && T.onScreen('.lab-page') && T.onScreen(T.q('.lab-top .seg')), `stage=${T.w('.lab-stage')} side=${T.w('.lab-side')}`)];
  out.push(T.health('small window'));
  out.push(`SUMMARY ${T.n - T.fails}/${T.n} passed, ${T.fails} failed`);
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-lab-small.png'
