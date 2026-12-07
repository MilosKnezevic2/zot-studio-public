(() => {
  const T = window.T = {
    n: 0, fails: 0,
    q: (s, r) => (r || document).querySelector(s),
    qa: (s, r) => [...(r || document).querySelectorAll(s)],
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    ok(name, cond, info) { T.n++; if (!cond) T.fails++; return (cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + info + ']' : ''); },
    text: (sel, txt, r) => T.qa(sel, r).find(e => (e.textContent || '').trim().includes(txt)),
    click(el) { if (typeof el === 'string') el = T.q(el); if (!el) return false; el.click(); return true; },
    // Simulates a real drag: mousedown on the element, moves on window, mouseup.
    async drag(el, dx, dy = 0, steps = 6) {
      if (typeof el === 'string') el = T.q(el);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const ev = (type, cx, cy) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons: 1, view: window });
      el.dispatchEvent(ev('mousedown', x, y));
      for (let i = 1; i <= steps; i++) { window.dispatchEvent(ev('mousemove', x + (dx * i) / steps, y + (dy * i) / steps)); await T.sleep(12); }
      window.dispatchEvent(ev('mouseup', x + dx, y + dy));
      await T.sleep(60);
      return true;
    },
    type(el, value) {
      if (typeof el === 'string') el = T.q(el);
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    key(key, opts = {}, target) { (target || document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts })); },
    w: (el) => { if (typeof el === 'string') el = T.q(el); return el ? Math.round(el.getBoundingClientRect().width) : -1; },
    h: (el) => { if (typeof el === 'string') el = T.q(el); return el ? Math.round(el.getBoundingClientRect().height) : -1; },
    inside(el, box, pad = 1) { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.width > 0 && a.height > 0 && a.left >= b.left - pad && a.right <= b.right + pad && a.top >= b.top - pad && a.bottom <= b.bottom + pad; },
    onScreen(el) { if (typeof el === 'string') el = T.q(el); if (!el) return false; const a = el.getBoundingClientRect(); return a.width > 0 && a.height > 0 && a.left >= -1 && a.top >= -1 && a.right <= innerWidth + 1 && a.bottom <= innerHeight + 1; },
    noHScroll: () => document.documentElement.scrollWidth <= innerWidth + 1,
    // What is cut off by the window edge (ignores things inside scroll containers and the lightbox).
    over() {
      const out = [];
      for (const e of document.querySelectorAll('#root *')) {
        const r = e.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.right <= innerWidth + 1) continue;
        let p = e.parentElement, clipped = false;
        while (p && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) && p.getBoundingClientRect().right <= innerWidth + 1) { clipped = true; break; } p = p.parentElement; }
        if (!clipped) out.push((e.className && e.className.baseVal === undefined ? String(e.className).split(' ')[0] : e.tagName) + '+' + Math.round(r.right - innerWidth));
        if (out.length > 5) break;
      }
      return out.join(',');
    },
    // Is the app alive: rendered, no crash screen, no uncaught errors.
    health(label) {
      const crash = T.qa('.crash').length;
      const rootOk = !!T.q('#root') && T.q('#root').children.length > 0;
      return T.ok('health ' + label, rootOk && crash === 0 && (window.__zsErrors || 0) === 0 && T.noHScroll(), `root=${rootOk} crash=${crash} errors=${window.__zsErrors} hscroll=${!T.noHScroll()} over=${T.noHScroll() ? '' : T.over()}`);
    },
    async until(fn, ms = 6000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = fn(); if (v) return v; } catch { /* keep waiting */ } await T.sleep(60); } return null; },
    tab: (name) => T.text('.tabs3 button', name),
    async openPanel(name, cls) { if (!T.q(cls)) { T.click(T.tab(name)); } return T.until(() => T.q(cls)); },
    sum: () => `SUMMARY ${T.n - T.fails}/${T.n} passed, ${T.fails} failed`,
    rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; },
  };
  return 'lib ready';
})()
