;
// Helpers for steps that run inside the Preview Lab window (glued in front of a lab steps file by b3-bg.bat).
// The lab has no window.T: L is a small copy. Results are printed as "PASS lab: ..." lines; the main window's
// T.sum() does not count them, so the lab file ends with its own "SUMMARY lab x/y".
(() => {
  const q = (s, r) => (r || document).querySelector(s), qa = (s, r) => [...(r || document).querySelectorAll(s)];
  const L = window.L = {
    n: 0, f: 0, out: [],
    q, qa,
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    ok(name, c, info) { this.n++; if (!c) this.f++; const l = (c ? 'PASS ' : 'FAIL ') + 'lab: ' + name + (info !== undefined && !c ? ' [' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 600) + ']' : ''); this.out.push(l); return !!c; },
    note(t) { this.out.push('INFO lab: ' + t); },
    flush() { const s = this.out.join('\n'); this.out = []; return s; },
    async until(fn, ms = 6000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = fn(); if (v) return v; } catch (e) { /* keep waiting */ } await L.sleep(60); } return null; },
    type(el, value) { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); },
    key(key, opts, target) { (target || document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, opts || {}))); },
    btn: (txt, root) => qa('button', root).find(b => (b.textContent || '').trim().replace(/\s+/g, ' ').startsWith(txt)),
    wv: () => q('.lab-view webview'),
    js(code, ms = 6000) {
      const el = L.wv();
      if (!el) return Promise.resolve('ERR no webview');
      return Promise.race([Promise.resolve().then(() => el.executeJavaScript(code)).catch(e => 'ERR ' + String(e && e.message || e).slice(0, 200)), new Promise(r => setTimeout(() => r('TIMEOUT'), ms))]);
    },
    async waitJs(code, test, ms = 12000) { const t0 = Date.now(); let v; for (;;) { v = await L.js(code, 3000); if (test(v)) return v; if (Date.now() - t0 > ms) return null; await L.sleep(150); } },
    tab: (name) => qa('.lab-tabs button').find(b => b.textContent.trim().startsWith(name)),
    width: () => q('.lab-step input[aria-label="Width in pixels"]'),
    height: () => q('.lab-step input[aria-label="Height in pixels"]'),
    async setNum(el, v) { el.focus(); L.type(el, String(v)); await L.sleep(60); L.key('Enter', {}, el); el.blur(); await L.sleep(150); },
    dim: () => (q('.lab-dim') || {}).textContent || '',
    health(label) { const ok = !q('.crash') && document.getElementById('root').children.length > 0 && !(window.__zsErrors > 0) && document.documentElement.scrollWidth <= innerWidth + 1; return L.ok('health ' + label, ok, { crash: !!q('.crash'), errors: window.__zsErrors, hscroll: document.documentElement.scrollWidth - innerWidth }); },
    async step(name, fn) { try { await fn(); } catch (e) { L.ok(name + ': step threw', false, String(e && e.stack || e).slice(0, 500)); } L.health(name); return L.flush(); },
    sum: () => `SUMMARY lab ${L.n - L.f}/${L.n} passed, ${L.f} failed`,
  };
  try { navigator.clipboard.writeText = (t) => { window.__clip = String(t); return Promise.resolve(); }; } catch (e) { /* ignore */ }
  return 'lab lib ready';
})()
