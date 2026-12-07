;(() => {
  // Helpers shared by the b1-* step files. Added to lib.js by tools\tests\b1-common.bat, so they survive a 'reload'.
  const T = window.T;
  try { const s = JSON.parse(sessionStorage.getItem('b1.counts') || 'null'); if (s) { T.n = s.n; T.fails = s.f; } } catch { /* first load */ }
  const ok0 = T.ok;
  T.ok = (name, cond, info) => { const r = ok0(name, !!cond, info === undefined ? undefined : String(info).slice(0, 400)); try { sessionStorage.setItem('b1.counts', JSON.stringify({ n: T.n, f: T.fails })); } catch { /* ignore */ } return r; };
  // Runs one step. A step that throws is a counted failure, and the lines it already produced are kept.
  T.out = [];
  const ok1 = T.ok;
  T.ok = (...a) => { const r = ok1(...a); T.out.push(r); return r; };
  T.health0 = T.health;
  T.health = (l) => { const before = T.out.length; const r = T.health0(l); T.out.length = before; T.out.push(r); return r; };
  // A check for a bug that lives in a file the b1 task may not edit. It is printed as KNOWN-BUG (and listed in the
  // report) instead of FAIL, so that the summary still shows whether anything ELSE broke. It turns into PASS by itself
  // once the bug is fixed.
  T.known = (where, name, cond, info) => { const r = cond ? 'PASS ' + name + ' (was a known bug in ' + where + ': now fixed)' : 'KNOWN-BUG ' + where + ': ' + name + (info !== undefined ? ' [' + String(info).slice(0, 300) + ']' : ''); T.out.push(r); return r; };
  T.guard = async (fn) => {
    T.out = [];
    let res;
    try { res = await fn(); } catch (e) { T.ok('this step ran to its end', false, (e && e.message) || e); return T.out.join('\n'); }
    if (typeof res !== 'string' || /^(reload|shot:|wait:|size:)/.test(res)) return res;
    const extra = res.split('\n').filter(l => !/^(PASS|FAIL|KNOWN-BUG) /.test(l) && l.trim());
    return [...T.out, ...extra].join('\n');
  };
  const rnd = () => Math.random().toString(36).slice(2, 10);
  const on = (c, f) => window.zot.on(c, f);
  T.inv = (c, p) => window.zot.invoke(c, p || {});
  T.j = (v, n = 300) => { try { return JSON.stringify(v).slice(0, n); } catch { return String(v).slice(0, n); } };
  T.lone = (s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|\uFFFD/.test(String(s));
  T.boot = async () => {
    await T.until(() => T.q('.side') && T.q('.composer textarea'), 12000);
    T.info = await T.inv('app:info');
    T.work = (await T.inv('app:pickFolder')).path;
    T.extra = T.work + '-extra';
    T.safe = /zot-studio-test/.test(T.info.userData) && /zot-studio-test/.test(T.info.zotHome) && /zot-studio-test/.test(T.work);
    // On a busy machine the model list can take seconds; a message sent before it is there is refused ("Choose a model").
    await T.until(() => { const c = T.q('.composer .cchip-n'); return c && c.textContent && c.textContent !== 'Choose a model'; }, 20000);
    return T.safe;
  };
  // One zot run through the backend, outside the window's own chats. Resolves with everything it printed.
  T.run = (o) => new Promise((resolve) => {
    const key = o.chatKey || 'b1run:' + rnd();
    let text = ''; const events = [];
    const off = on('run:events', (p) => { for (const it of (p && p.items) || []) if (it.chatKey === key) { events.push(it.event); if (it.event.type === 'text_delta') text += it.event.delta; } });
    const offx = on('run:exit', (p) => { if (p && p.chatKey === key) { off(); offx(); resolve({ ok: true, exit: p, text, events }); } });
    T.inv('run:start', { ...o, chatKey: key }).then((r) => { if (!r.ok) { off(); offx(); resolve({ ok: false, error: r.error, start: r, events }); } });
  });
  // File work inside %TEMP%\zot-studio-test, done by the scripted zot (the window itself cannot touch files).
  T.fs = async (op) => {
    for (let i = 0; i < 40; i++) {
      const r = await T.run({ prompt: '[b1fs]' + JSON.stringify(op), cwd: T.info.userData });
      if (!r.ok) { if (r.start && (r.start.limit || r.start.busy)) { await T.sleep(400); continue; } return { ok: false, error: r.error }; }
      const ev = r.events.find(e => e.type === 'b1fs');
      return ev ? ev.result : { ok: false, error: 'no result' };
    }
    return { ok: false, error: 'six runs were busy the whole time' };
  };
  T.state = () => T.fs({ op: 'json', path: T.info.userData + '\\studio-state.json' });
  T.stateOk = async (label) => {
    await T.sleep(320);
    const r = await T.state();
    const v = r && r.value;
    return T.ok('studio-state.json is valid ' + label, r && r.ok && r.valid && v && Array.isArray(v.projects) && v.chatMeta && typeof v.chatMeta === 'object', T.j(r, 200));
  };
  T.sess = async () => ((await T.fs({ op: 'ls', path: T.info.zotHome + '\\sessions', deep: true })).items || []).filter(x => x.endsWith('.jsonl'));
  T.chats = async () => (await T.inv('chats:list')).chats || [];
  T.projects = async () => (await T.inv('projects:list')).projects || [];
  T.mkproj = async (dir, name) => { await T.fs({ op: 'mkdir', path: dir }); const r = await T.inv('projects:create', { mode: 'existing', path: dir, name, github: 'none', git: false }); return r.ok ? r.project : null; };
  T.pgroup = (name) => T.qa('.side .pgroup').find(g => { const n = g.querySelector('.phead .pname'); return n && n.textContent === name; });
  // A project group is open by itself only while it is the current project. Clicking its head pins it open.
  T.openGroup = async (name) => {
    const head = () => { const g = T.pgroup(name); return g && g.querySelector('.phead'); };
    if (!head()) return false;
    if (T.pgroup(name).querySelector('.pbody')) { head().click(); await T.sleep(150); }
    head().click(); await T.sleep(200);
    return !!T.pgroup(name).querySelector('.pbody');
  };
  T.blur = (el) => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); el.blur(); };
  T.loose = () => T.qa('.side .pgroup').find(g => g.querySelector('.phead .pmark.loose'));
  T.node = (title, root) => T.qa('.node', root || T.q('.side')).find(n => { const t = n.querySelector('.node-t'); return t && t.textContent.includes(title); });
  // Opens a chat by (part of) its title, wherever it is listed.
  T.open = async (title) => {
    let n = T.node(title);
    if (!n) {
      const c = (await T.chats()).find(x => x.title.includes(title));
      const p = c && (await T.projects()).find(x => x.id === c.projectId);
      const g = p ? T.pgroup(p.name) : T.loose();
      if (g && !g.querySelector('.pbody')) { g.querySelector('.phead').click(); await T.sleep(250); }
      n = await T.until(() => T.node(title), 4000);
    }
    if (!n) return false;
    n.click(); await T.sleep(300);
    return true;
  };
  T.rows = (name) => { const g = T.pgroup(name); return g ? T.qa('.node', g).length : -1; };
  T.newChat = async (name) => {
    const g = name === null ? T.loose() : T.pgroup(name);
    if (!g) return false;
    T.click(g.querySelector(name === null ? '.phead .node-more' : '.phead .node-more[title^="New chat"]'));
    return !!(await T.until(() => { const h = T.q('.newchat h1'); return h && (name === null ? /What do you need/.test(h.textContent) : h.textContent.includes(name)); }, 4000));
  };
  T.send = async (text) => { const ta = T.q('.composer textarea'); T.type(ta, text); await T.sleep(70); T.key('Enter', {}, T.q('.composer textarea')); await T.sleep(70); };
  T.running = () => !!T.q('.send.stop');
  T.idle = (ms = 20000) => T.until(() => !T.q('.send.stop') && !T.q('.live-chip'), ms);
  T.ask = async (text, re, ms = 20000) => { await T.send(text); const ok = await T.until(() => T.qa('.amsg').some(a => re.test(a.textContent)) && !T.q('.send.stop'), ms); await T.sleep(200); return !!ok; };
  T.noRuns = (ms = 15000) => { const t0 = Date.now(); return (async () => { while (Date.now() - t0 < ms) { const r = await T.inv('run:list'); if (r.ok && !r.runs.length) return true; await T.sleep(150); } return false; })(); };
  T.menu = async (el, label) => {
    const more = el && el.querySelector('.node-more[title=More]');
    if (!more) return false;
    more.click();
    const item = await T.until(() => T.qa('.pop .mi').find(m => m.textContent.includes(label)), 3000);
    if (!item) return false;
    item.click(); await T.sleep(150);
    return true;
  };
  // Messages stack now (newest last): read the newest one.
  T.toast = () => T.qa('.toast').map(t => t.textContent).pop() || '';
  T.threadText = () => (T.q('.thread') || {}).textContent || '';
  T.lastAnswer = () => { const a = T.qa('.amsg'); return a.length ? a[a.length - 1] : null; };
  T.png = () => Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
  // Pastes files into the composer the way Ctrl+V does.
  T.paste = async (files) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    T.q('.composer textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await T.sleep(120);
  };
  // How long the window cannot react: the longest time its main thread was blocked while fn runs.
  // (Measured with a message loop, not with animation frames: a hidden test window only paints once a second.)
  T.lag = async (fn) => {
    let max = 0, last = performance.now(), on2 = true;
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { const n = performance.now(); max = Math.max(max, n - last); last = n; if (on2) setTimeout(() => ch.port2.postMessage(0), 2); };
    ch.port2.postMessage(0);
    const t0 = performance.now();
    await fn();
    await T.sleep(30);
    on2 = false; max = Math.max(max, performance.now() - last);
    ch.port1.close();
    return { ms: Math.round(performance.now() - t0), frozen: Math.round(max) };
  };
  return 'b1 lib ready';
})()
