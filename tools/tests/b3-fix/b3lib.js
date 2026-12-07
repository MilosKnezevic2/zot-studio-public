;
// Shared helpers of the b3 tests. Glued to lib.js by each b3-*.env.bat, so it is there again after a 'reload' step.
(() => {
  const T = window.T;
  // lib.js starts counting from zero again after a 'reload' step: carry the totals over.
  try { const s = JSON.parse(sessionStorage.getItem('b3.count') || 'null'); if (s) { T.n = s.n; T.fails = s.f; } } catch (e) { /* first load */ }
  const ok0 = T.ok;
  T.ok = function (name, cond, info) { const l = ok0.call(T, name, cond, info); try { sessionStorage.setItem('b3.count', JSON.stringify({ n: T.n, f: T.fails })); } catch (e) { /* ignore */ } return l; };
  const inv = (c, p) => window.zot.invoke(c, p || {});
  const B = window.B = {
    inv,
    out: [],
    ok(name, cond, info) { const l = T.ok(name, !!cond, info === undefined ? '' : (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 700)); B.out.push(l); return !!cond; },
    note(text) { B.out.push('INFO ' + text); },
    // A check for a bug that is known, reported, and lives in a file this test's owner may not edit.
    // It is printed as KNOWN-BUG (not counted as a failure) and turns into a normal PASS once the bug is fixed.
    known(name, cond, info) { if (cond) return B.ok(name, true); B.out.push('KNOWN-BUG ' + name + ' [' + (typeof info === 'string' ? info : JSON.stringify(info === undefined ? '' : info)).slice(0, 500) + ']'); return false; },
    flush(extra) { const s = B.out.concat(extra || []).join('\n'); B.out = []; return s; },
    // Runs a step body; an exception becomes one FAIL line instead of a lost step.
    async step(name, fn) {
      try { await fn(); } catch (e) { B.ok(name + ': step threw', false, String(e && e.stack || e).slice(0, 500)); }
      B.out.push(T.health(name));
      return B.flush();
    },
    async root() {
      if (!B._root) { const i = await inv('app:info'); B._root = i.userData.replace(/[\\/][^\\/]+$/, '') + '\\b3-projects'; }
      return B._root;
    },
    async boot() { await T.until(() => T.q('.side') && T.q('.sbar'), 12000); await B.root(); return true; },
    // A project for one of the fixture folders (created once per profile, found again after a restart).
    // `port` is always saved first: the tests may only use ports 4800-4899, never a framework's default port.
    async project(name, port, extra) {
      const dir = (await B.root()) + '\\' + name;
      const list = (await inv('projects:list')).projects || [];
      let p = list.find(x => String(x.path).toLowerCase() === dir.toLowerCase());
      const isNew = !p;
      if (!p) { const r = await inv('projects:create', { mode: 'existing', path: dir, github: 'none', git: false, name: 'b3 ' + name }); if (!r.ok) throw new Error('projects:create ' + name + ': ' + r.error); p = r.project; }
      p.detectedAtCreate = isNew ? p.dev : undefined;
      if (isNew || extra) {
        if (!(port >= 4800 && port <= 4899)) throw new Error('test port out of range for ' + name);
        const r = await inv('projects:update', { id: p.id, patch: { dev: Object.assign({ port, lan: false }, extra || {}) } });
        if (r.ok) p = Object.assign(r.project, { detectedAtCreate: p.detectedAtCreate });
      }
      return p;
    },
    async fresh(id) { return ((await inv('projects:list')).projects || []).find(x => x.id === id); },
    // Selects the project in the sidebar the way a person does.
    async select(p) {
      const head = await T.until(() => T.qa('.phead').find(h => (h.getAttribute('title') || '').toLowerCase() === String(p.path).toLowerCase()), 8000);
      if (!head) throw new Error('project not in the sidebar: ' + p.name);
      if (!head.closest('.pgroup').classList.contains('cur')) head.click();
      await T.until(() => head.closest('.pgroup').classList.contains('cur'), 4000);
      await T.sleep(250);
      return head;
    },
    pill: () => T.q('.sbar .sb-dev'),
    pillText: () => ((T.q('.sbar .sb-dev') || {}).textContent || '').trim(),
    async openPop() {
      if (T.q('.devp')) return T.q('.devp');
      const pill = await T.until(B.pill, 8000);
      if (!pill) throw new Error('no dev pill in the status bar: ' + (T.q('.sbar') || {}).textContent);
      pill.click();
      return T.until(() => T.q('.devp'), 4000);
    },
    async closePop() { if (!T.q('.devp')) return; T.click(T.q('.devp .devp-h .ibtn')); await T.until(() => !T.q('.devp'), 3000); },
    // Select a project and open its dev server popover, fresh (the fields are filled when it opens).
    async popFor(p) { await B.closePop(); await B.select(p); await T.until(() => B.pill(), 8000); await T.sleep(350); return B.openPop(); },
    head: () => ((T.q('.devp .devp-h b') || {}).textContent || '').trim(),
    fw: () => ((T.q('.devp .devp-h .muted') || {}).textContent || '').trim(),
    async typePort(v) { T.type(B.portIn(), String(v)); await T.sleep(120); },
    startBtn: () => T.qa('.devp .devp-actions .btn').find(b => /^Start/.test(b.textContent.trim())),
    stopBtn: () => T.qa('.devp .devp-actions .btn').find(b => /^Stop/.test(b.textContent.trim())),
    restartBtn: () => T.qa('.devp .devp-actions .btn').find(b => /^Restart/.test(b.textContent.trim())),
    lanToggle: () => T.q('.devp .devp-toggle'),
    // Reads a QR code image with the real decoder (jsQR, glued in by b3-bg.bat). Returns the text or 'ERR ...'.
    async qr(img) {
      if (typeof window.jsQR !== 'function') return 'ERR no decoder';
      if (!img || !img.src) return 'ERR no image';
      if (!img.complete) await new Promise(r => { img.onload = r; setTimeout(r, 1500); });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height);
      const r = window.jsQR(d.data, d.width, d.height);
      return r ? r.data : 'ERR not decodable (' + c.width + 'x' + c.height + ')';
    },
    // Copy buttons must not touch the clipboard of the person at this computer: catch the text instead.
    trapClipboard() { window.__clip = null; try { navigator.clipboard.writeText = (t) => { window.__clip = String(t); return Promise.resolve(); }; } catch (e) { return false; } return true; },
    btn: (txt, root) => T.qa('button', root || document).find(b => (b.textContent || '').trim().replace(/\s+/g, ' ').startsWith(txt)),
    portIn: () => T.q('#pvx-dev-port'),
    cmdIn: () => T.q('#pvx-dev-cmd'),
    warns: () => T.qa('.devp .devp-warn').map(w => w.textContent.trim()).join(' | '),
    chips: () => T.qa('.devp .chip-s').map(c => +c.textContent),
    logText: () => (T.q('.devp .logs') || {}).textContent || '',
    status: (id) => inv('dev:status', { id }),
    async waitStatus(id, fn, ms = 20000) { const t0 = Date.now(); let s; for (;;) { s = await inv('dev:status', { id }); if (fn(s)) return s; if (Date.now() - t0 > ms) return null; await T.sleep(150); } },
    waitReady: (id, ms = 40000) => B.waitStatus(id, s => s.ready, ms),
    waitStopped: (id, ms = 15000) => B.waitStatus(id, s => !s.running && !s.stopping, ms),
    // What a visitor gets from this address: the title of the page, loaded for real in a hidden window.
    async title(port, path, scheme) {
      const r = await inv('site:scan', { id: 'b3-title-' + port, baseUrl: (scheme || 'http') + '://localhost:' + port, widths: [800], maxPages: 1, startPath: path || '/' });
      return r.ok && r.pages && r.pages[0] ? r.pages[0].title : 'ERR ' + (r.error || JSON.stringify(r.failed || r).slice(0, 200));
    },
    setting: (key, value) => inv('cfg:studioSet', { patch: { [key]: value } }),
    async stopAll() { const l = await inv('dev:list'); for (const s of (l.servers || [])) if (s.running) await inv('dev:stop', { id: s.id }); },
    // Is anything listening on this port? (asks the backend, which probes the port itself)
    async listening(port) { const r = await inv('dev:ports', { fresh: true }); return (r.ports || []).find(p => p.port === port) || null; },
    /* ---- preview */
    wv: () => T.q('.side-panel webview'),
    async openPreview() { if (!T.q('.side-panel .pv-body')) T.click(T.tab('Preview')); return T.until(() => T.q('.side-panel .pv-body'), 6000); },
    async closePanel() { if (T.q('.side-panel')) { const t = T.qa('.tabs3 button').find(b => b.classList.contains('on')); if (t) t.click(); await T.until(() => !T.q('.side-panel'), 3000); } },
    // Runs code inside the previewed page. Never throws: 'ERR ...' on failure, 'TIMEOUT' when the page does not answer.
    js(code, w, ms = 6000) {
      const el = w || B.wv();
      if (!el) return Promise.resolve('ERR no webview');
      return Promise.race([
        Promise.resolve().then(() => el.executeJavaScript(code)).catch(e => 'ERR ' + String(e && e.message || e).slice(0, 200)),
        new Promise(r => setTimeout(() => r('TIMEOUT'), ms)),
      ]);
    },
    // A click made the way a person makes it (with a user gesture: history entries made without one are skipped by Back).
    tap(sel, w) { const el = w || B.wv(); return Promise.resolve().then(() => el.executeJavaScript(`document.querySelector(${JSON.stringify(sel)}).click(); 1`, true)).catch(e => 'ERR ' + e.message); },
    // The exact width of the viewport as media queries see it (innerWidth is rounded).
    exactW: (w) => B.js(`(function(){var lo=0,hi=5000;for(var i=0;i<40;i++){var m=(lo+hi)/2;if(matchMedia('(min-width:'+m+'px)').matches)lo=m;else hi=m}return Math.round(lo*100)/100})()`, w),
    async waitJs(code, test, ms = 15000, w) { const t0 = Date.now(); let v; for (;;) { v = await B.js(code, w, 3000); if (test(v)) return v; if (Date.now() - t0 > ms) return null; await T.sleep(150); } },
    waitText: (sel, re, ms, w) => B.waitJs(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`, v => typeof v === 'string' && re.test(v), ms, w),
    addr: () => T.q('.pvx-url input'),
    addrVal: () => (T.q('.pvx-url input') || {}).value,
    async go(path) { const i = B.addr(); i.focus(); T.type(i, path); await T.sleep(60); T.key('Enter', {}, i); await T.sleep(150); },
    widthIn: () => T.q('.wctl .wnum input'),
    async setWidth(n) { const i = B.widthIn(); i.focus(); T.type(i, String(n)); await T.sleep(40); T.key('Enter', {}, i); i.blur(); await T.sleep(120); },
    ovf: () => ((T.q('.wctl .ovf') || {}).textContent || '').trim(),
    // toasts stack (newest last): the newest one is what the last action said
    toast: () => ((T.qa('.toast').pop() || {}).textContent || '').trim(),
    async panelWidth(px) { localStorage.setItem('zs.panelW.preview', JSON.stringify(px)); },
    // The composer, used to let the scripted zot change a file of the project.
    // Returns null when no run started (the text is still in the box), so a test can never mistake "nothing happened"
    // for "zot finished". In a fresh profile the model list arrives a moment after start: one more try after 1.5 s.
    async send(text) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const ta = await T.until(() => T.q('.composer textarea:not([disabled])'), 5000);
        if (!ta) return null;
        if (ta.value.trim() !== text.trim()) { T.type(ta, text); await T.sleep(80); }
        T.key('Enter', {}, ta);
        const started = await T.until(() => T.q('.send.stop') || (T.q('.composer textarea') && T.q('.composer textarea').value === '' ? 'sent' : null), 4000);
        if (started) { await T.until(() => T.q('.send.stop'), 2000); return T.until(() => !T.q('.send.stop'), 25000); }
        await T.sleep(1500);
      }
      return null;
    },
    shot: (name) => 'shot:tools/tests/out/' + name + '.png',
    async theme(id) { localStorage.setItem('zs.themeId', id); },
    // Everything a person must be able to reach in the preview panel.
    must: () => [
      ['close', T.q('.side-panel .panel-h .ibtn[title="Close panel"]')], ['Open Lab', B.btn('Open Lab', T.q('.side-panel'))],
      ['back', T.q('.urlbar .ibtn[title=Back]')], ['reload', T.q('.urlbar .ibtn[title=Reload]')], ['address', T.q('.pvx-url input')],
      ['width', B.widthIn()], ['Find breaks', B.btn('Find breaks', T.q('.side-panel'))], ['All devices', B.btn('All devices', T.q('.side-panel'))],
      ['problems header', T.q('.problems-h')], ['dev pill', B.pill()],
    ],
    // On screen, not cut by a clipping parent, big enough, and the topmost thing at its centre.
    usable(el) {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return false;
      let p = el.parentElement;
      while (p && p !== document.body) {
        const s = getComputedStyle(p);
        if (/(hidden|clip|auto|scroll)/.test(s.overflowX + s.overflowY)) { const q = p.getBoundingClientRect(); if (r.right > q.right + 1 || r.left < q.left - 1 || r.bottom > q.bottom + 1 || r.top < q.top - 1) return false; }
        p = p.parentElement;
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
    },
    unusable: () => B.must().filter(([, el]) => !B.usable(el)).map(([n]) => n),
    // Contrast ratio (WCAG) of an element's text against the first opaque background behind it.
    contrast(el) {
      if (!el) return 0;
      const rgb = (s) => { const m = String(s).match(/[\d.]+/g) || []; return { r: +m[0] || 0, g: +m[1] || 0, b: +m[2] || 0, a: m[3] === undefined ? 1 : +m[3] }; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const fg = rgb(getComputedStyle(el).color);
      let bg = null, p = el;
      while (p) { const c = rgb(getComputedStyle(p).backgroundColor); if (c.a >= 0.95) { bg = c; break; } p = p.parentElement; }
      if (!bg) bg = { r: 255, g: 255, b: 255 };
      const a = lum(fg), b = lum(bg);
      return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
    },
    // One theme, after a reload: the preview, its controls, the problem list, the dev popover. For b3-g1-layout.
    async themeStep(name) {
      await B.boot();
      const list = (await inv('projects:list')).projects || [];
      const p = list.find(x => /\\craft$/i.test(x.path));
      if (p) await B.select(p);
      await B.openPreview();
      await T.until(() => B.wv(), 8000);
      await T.until(() => T.qa('.problems .pb-row').length >= 7, 40000);
      await T.until(() => T.q('.wctl .ovf'), 10000); // the Fits badge appears after the first measurement
      await T.sleep(400);
      return B.step('theme ' + name, async () => {
        const id = localStorage.getItem('zs.themeId');
        B.ok(name + ': theme applied (' + document.documentElement.dataset.theme + ')', !!document.documentElement.dataset.theme && (name.startsWith(id) || name === id), id);
        const bad = B.unusable();
        B.ok(name + ': every preview control is on screen and clickable', bad.length === 0, bad);
        const texts = [['problem row', T.q('.problems .pb-row')], ['address', T.q('.pvx-url input')], ['width', B.widthIn()], ['panel title', T.q('.side-panel .panel-h b')], ['dev pill', B.pill()], ['badge', T.q('.wctl .ovf')]];
        const low = texts.map(([n, el]) => [n, el ? B.contrast(el) : 'missing']).filter(([, c]) => c === 'missing' || c < 3);
        B.ok(name + ': key texts have a contrast of at least 3:1', low.length === 0, low);
        B.ok(name + ': no sideways scroll', T.noHScroll(), T.over());
      });
    },
  };
  B.trapClipboard();
  return 'b3 lib ready';
})();
