;(() => {
  // Helpers for the b4 Settings tests. Glued in after lib.js by b4-bg.bat (the leading semicolon keeps the two apart).
  const M = ['ZZSECRETZZ', '1234567890'].join('');   // the secret marker: typed into key fields, never printed
  const B = window.B = {
    M,
    inv: (ch, p) => window.zot.invoke(ch, p || {}),
    // Everything a step returns goes through here: a marker in the log is itself a failure.
    out(lines) {
      let s = (Array.isArray(lines) ? lines : [lines]).join('\n');
      if (s.includes('ZZSECRETZZ')) { T.n++; T.fails++; s = s.split(M).join('<MARKER>').split('ZZSECRETZZ').join('<MARKER>') + '\nFAIL the secret marker reached the test log'; }
      // The counters live in the page, so a 'reload' step would reset them: carry them over, the SUMMARY counts everything.
      try { sessionStorage.setItem('b4.counts', JSON.stringify([T.n, T.fails])); } catch { /* storage blocked */ }
      return s.replace(/^SUMMARY .*$/m, T.sum());
    },
    // File operations through the scripted zot (only inside %TEMP%\zot-studio-test). @@M@@ stands for the marker
    // in both directions, so no secret ever enters this window.
    _n: 0,
    async fs(op) {
      const runId = 'b4fs-' + Date.now().toString(36) + '-' + (B._n++) + '-' + Math.random().toString(36).slice(2, 8);
      let res = null; let exited = false;
      const off1 = window.zot.on('run:events', (p) => { for (const it of (p && p.items) || []) if (it.runId === runId && it.event && it.event.type === 'b1fs') res = it.event.result; });
      const off2 = window.zot.on('run:exit', (p) => { if (p && p.runId === runId) exited = true; });
      const text = JSON.stringify(op).split(M).join('@@M@@');
      const r = await B.inv('run:start', { runId, chatKey: 'new:' + runId, prompt: '[b1fs]' + text, cwd: B.work || undefined });
      if (!r || !r.ok) { off1(); off2(); return { ok: false, error: 'run:start failed: ' + JSON.stringify(r).slice(0, 200) }; }
      const t0 = Date.now();
      while (!res && !(exited && Date.now() - t0 > 400) && Date.now() - t0 < 50000) await T.sleep(25);
      if (!res) await T.sleep(150);
      while (!exited && Date.now() - t0 < 50000) await T.sleep(25);
      off1(); off2();
      return res || { ok: false, error: 'no answer from the helper' };
    },
    multi: async (ops) => { const r = await B.fs({ op: 'multi', ops }); return r.ok ? r.results : ops.map(() => r); },
    read: async (p) => { const r = await B.fs({ op: 'read', path: p, max: 2000000 }); return r.ok ? r.text : null; },
    json: async (p) => { const r = await B.fs({ op: 'json', path: p }); return r.ok && r.valid ? r.value : null; },
    write: (p, text) => B.fs({ op: 'write', path: p, text }),
    exists: async (p) => { const r = await B.fs({ op: 'stat', path: p }); return !!(r.ok && r.exists); },
    // Where the marker shows up below a folder (file names only).
    grep: (dir, skip) => B.fs({ op: 'grep', path: dir, needle: M.slice(0, 10), skip: skip || [] }),
    J: (v) => JSON.stringify(v),
    eq: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    // Paths of this run.
    async paths() {
      const i = await B.inv('app:info');
      B.info = i; B.profile = i.userData; B.home = i.zotHome;
      B.work = (await B.inv('app:pickFolder')).path;
      B.cfg = B.home + '\\config.json'; B.auth = B.home + '\\auth.json'; B.mcpFile = B.home + '\\mcp.json'; B.state = B.profile + '\\studio-state.json';
      return i;
    },
    async boot() { await T.until(() => T.q('.side'), 10000); await B.paths(); return B.info; },
    // Adds the work folder (or another folder) as a project through the backend and selects it in the sidebar.
    async project(dir) {
      const r = await B.inv('projects:create', { mode: 'existing', path: dir || B.work, github: 'none', git: false });
      if (!r.ok) return null;
      B.proj = r.project;
      const row = await T.until(() => T.qa('.phead').find(h => (h.getAttribute('title') || '').toLowerCase() === B.proj.path.toLowerCase()), 8000);
      if (row && !row.closest('.pgroup').classList.contains('cur')) row.click();
      await T.until(() => { const g = T.q('.pgroup.cur .phead'); return g && (g.getAttribute('title') || '').toLowerCase() === B.proj.path.toLowerCase(); }, 5000);
      await T.sleep(200);
      return B.proj;
    },
    /* ---------------- the Settings window ---------------- */
    win: () => T.q('.zs-win'),
    dlg: () => T.q('.zs-dlg'),
    async open(section) {
      if (!B.win()) { T.click('.side-foot .ibtn[title=Settings]'); await T.until(() => B.win(), 6000); }
      if (section) await B.go(section);
      return B.win();
    },
    async go(title) {
      const b = T.qa('.zs-nav-i').find(x => x.textContent.trim().toLowerCase().startsWith(title.toLowerCase()));
      if (!b) return false;
      b.click();
      await T.until(() => (T.q('.zs-head-t h2') || {}).textContent === b.textContent.trim(), 3000);
      await B.settled();
      return true;
    },
    // Loading skeletons gone.
    async settled(ms = 12000) { await T.sleep(60); await T.until(() => !T.q('.zs-win .zs-skel'), ms); await T.sleep(60); },
    async close() {
      for (let i = 0; i < 4 && B.win(); i++) { if (B.dlg()) { const c = T.text('.zs-dlg button', 'Discard changes') || T.q('.zs-dlg .zs-dlg-h .ibtn'); if (c) c.click(); await T.sleep(120); } const x = T.q('button[aria-label="Close settings"]'); if (x) x.click(); await T.sleep(200); }
      return !B.win();
    },
    esc() { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return T.sleep(150); },
    // A settings row by (part of) its label.
    row: (label) => T.qa('.zs-win .zs-row').find(r => ((r.querySelector('.zs-row-l') || {}).textContent || '').trim().toLowerCase().includes(label.toLowerCase())),
    sw: (label) => { const r = B.row(label); return r ? r.querySelector('[role=switch]') : null; },
    swOn: (label) => { const s = B.sw(label); return s ? s.getAttribute('aria-checked') === 'true' : null; },
    // Clicks a switch and waits until it is enabled again (the save finished).
    async flip(label) {
      const s = B.sw(label);
      if (!s) return false;
      const before = s.getAttribute('aria-checked');
      s.click();
      await T.until(() => { const x = B.sw(label); return x && !x.disabled && x.getAttribute('aria-checked') !== before; }, 5000);
      await T.sleep(40);
      return true;
    },
    seg: (label) => T.q(`.zs-win [role=group][aria-label="${label}"]`),
    segVal: (label) => { const g = B.seg(label); const on = g && g.querySelector('button.on'); return on ? on.textContent.trim() : null; },
    async segPick(label, text) {
      const g = B.seg(label);
      const b = g && [...g.querySelectorAll('button')].find(x => x.textContent.trim() === text);
      if (!b) return false;
      b.click();
      await T.until(() => { const x = B.seg(label); return x && B.segVal(label) === text && ![...x.querySelectorAll('button')].some(y => y.disabled); }, 5000);
      await T.sleep(40);
      return true;
    },
    // A select is driven the way React sees it.
    pick(sel, value) {
      if (typeof sel === 'string') sel = T.q(sel);
      if (!sel) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, value);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    prov: (name) => T.qa('.zs-win .zs-prov').find(c => ((c.querySelector('.zs-prov-n b') || {}).textContent || '').trim() === name),
    provIn: (group, name) => { const g = T.qa('.zs-win .zs-group').find(x => ((x.querySelector('.zs-group-ht b') || {}).textContent || '').trim() === group); return g ? [...g.querySelectorAll('.zs-prov')].find(c => ((c.querySelector('.zs-prov-n b') || {}).textContent || '').trim() === name) : null; },
    item: (name) => T.qa('.zs-win .zs-item').find(c => ((c.querySelector('.zs-item-n b') || {}).textContent || '').trim() === name),
    // toasts stack (newest last): the newest one is what the last action said
    toast: () => ((T.qa('.toast').pop() || {}).textContent || '').trim(),
    async toastGone() { await T.until(() => !T.q('.toast'), 5000); },
    submit() { const b = T.q('.zs-dlg button[type=submit]'); if (b) b.click(); return !!b; },
    dlgErr: () => T.qa('.zs-dlg .zs-err').map(e => e.textContent.trim()).join(' | '),
    // Nothing inside the Settings window sticks out of it or needs sideways scrolling.
    fits() {
      const w = B.win(); if (!w) return 'no window';
      const r = w.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return `window off screen ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)} in ${innerWidth}x${innerHeight}`;
      const bad = [];
      for (const e of w.querySelectorAll('*')) {
        const b = e.getBoundingClientRect();
        if (b.width <= 0 || b.height <= 0) continue;
        if (b.right > r.right + 1 || b.left < r.left - 1) {
          let p = e.parentElement, clipped = false;
          while (p && p !== w.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) && p.getBoundingClientRect().right <= r.right + 1 && p.getBoundingClientRect().left >= r.left - 1) { clipped = true; break; } p = p.parentElement; }
          if (!clipped) bad.push(String(e.className && e.className.baseVal === undefined ? e.className : e.tagName).split(' ')[0] + '+' + Math.round(b.right - r.right));
        }
        if (bad.length > 4) break;
      }
      const body = T.q('.zs-body');
      if (body && body.scrollWidth > body.clientWidth + 1) bad.push('body-scrolls-sideways+' + (body.scrollWidth - body.clientWidth));
      const d = B.dlg();
      if (d) { const db = T.q('.zs-dlg-b'); if (db && db.scrollWidth > db.clientWidth + 1) bad.push('dialog-scrolls-sideways+' + (db.scrollWidth - db.clientWidth)); }
      return bad.join(',');
    },
    // WCAG contrast of an element's text against the nearest opaque background behind it.
    contrast(el) {
      const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const cv = document.createElement('canvas').getContext('2d');
      const norm = (c) => { cv.fillStyle = '#000'; cv.fillStyle = c; const v = cv.fillStyle; if (v[0] === '#') return { r: parseInt(v.slice(1, 3), 16), g: parseInt(v.slice(3, 5), 16), b: parseInt(v.slice(5, 7), 16), a: 1 }; return parse(v); };
      const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
      const layers = [];
      for (let p = el; p; p = p.parentElement) { const c = norm(getComputedStyle(p).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
      const cs = getComputedStyle(el);
      let fg = norm(cs.color); if (!fg) return null;
      // An element in the middle of its fade-in animation is skipped: in the hidden test window animations do not
      // advance, so its opacity would stay at the first frame (0) and every text would measure 1:1.
      const op = [...(function* () { for (let p = el; p; p = p.parentElement) { const s = getComputedStyle(p); yield s.animationName && s.animationName !== 'none' ? 1 : parseFloat(s.opacity); } })()].reduce((a, b) => a * (Number.isFinite(b) ? b : 1), 1);
      fg = over({ ...fg, a: fg.a * op }, bg);
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const a = lum(fg), b = lum(bg);
      const size = parseFloat(cs.fontSize); const bold = parseInt(cs.fontWeight, 10) >= 700;
      return { ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100, large: size >= 24 || (size >= 18.66 && bold), size };
    },
    // Sends a chat message in the main window and waits for the answer to finish.
    async send(text, ms = 20000) {
      const ta = await T.until(() => T.q('.composer textarea'), 5000);
      if (!ta) return false;
      const before = T.qa('.amsg').length;
      T.type(ta, text); await T.sleep(80); T.key('Enter', {}, ta);
      const ok = await T.until(() => T.qa('.amsg').length > before && !T.q('.send.stop'), ms);
      await T.sleep(250);
      return !!ok;
    },
    // The arguments zot was last started with (recorded by the scripted zot).
    async argv(n = 1) {
      const r = await B.fs({ op: 'lines', path: B.home + '\\fake-argv.jsonl', last: n });
      if (!r.ok) return null;
      const rows = r.last.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      return n === 1 ? (rows[0] || null) : rows;
    },
    flagVal: (args, name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; },
  };
  try { const c = JSON.parse(sessionStorage.getItem('b4.counts') || 'null'); if (Array.isArray(c)) { T.n = c[0]; T.fails = c[1]; } } catch { /* first load */ }
  return 'b4 lib ready';
})()
