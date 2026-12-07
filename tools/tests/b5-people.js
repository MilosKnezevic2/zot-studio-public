// b5 group E: one of four copies (each its own profile) chatting and scanning at the same time for ~3 minutes, all on
// the same shared project folder (work-b5-shared). Each copy marks its chats with its own name; at the end it checks
// that it sees no cross-talk (no events or answers of another copy). Run four at once with b5-people.bat.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const me = (await window.zot.invoke('app:info', {})).userData.match(/app-(b5-p\d)/)[1];
  window.__me = me;
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok(`${me}: shared project added`, add.ok, add.error));
  window.__p = add.project;
  // Every event this window receives is checked for the other copies' markers.
  window.__foreign = [];
  window.__mine = 0;
  window.zot.on('run:events', (p) => { for (const it of (p && p.items) || []) { const t = JSON.stringify(it.event || {}); const m = t.match(/b5-p\d/g) || []; for (const x of m) { if (x !== me) window.__foreign.push(x); else window.__mine++; } } });
  const port = 4900 + +me.slice(-1) * 7;
  const st = await window.zot.invoke('dev:start', { id: add.project.id, cwd: folder, port });
  out.push(T.ok(`${me}: own dev server on its own port`, st.ok || st.busyBy, JSON.stringify(st).slice(0, 120)));
  window.__t0 = Date.now();
  window.__rounds = 0;
  window.__frames = [];
  let last = performance.now();
  const tick = () => { const n = performance.now(); window.__frames.push(n - last); last = n; if (window.__frames.length > 20000) window.__frames.splice(0, 10000); window.__raf = requestAnimationFrame(tick); };
  window.__raf = requestAnimationFrame(tick);
  return out.join('\n');
})()
// ---
(async () => {
  // About 3 minutes: two chats at a time with this copy's marker, a site scan every round, a burst of state saves.
  const me = window.__me, p = window.__p;
  const s = await window.zot.invoke('dev:status', { id: p.id });
  const origin = s && s.url ? new URL(s.url).origin : '';
  let scans = 0, scanFail = 0, runFail = 0;
  while (Date.now() - window.__t0 < 170000) {
    const id = `${me}-${window.__rounds}`;
    const rs = await Promise.all([0, 1].map(k => window.zot.invoke('run:start', { runId: `${id}-${k}xxxx`, chatKey: `new:${id}-${k}`, prompt: `[stream:6000:${me}] round ${window.__rounds} chat ${k} from ${me}`, cwd: p.path, provider: 'anthropic', model: 'claude-test-1' })));
    runFail += rs.filter(r => !r.ok).length;
    if (origin) { const sc = await window.zot.invoke('site:scan', { id: 'scan-' + id, baseUrl: origin, widths: [360, 1280], maxPages: 3 }); scans++; if (!sc.ok) scanFail++; }
    for (let i = 0; i < 20; i++) window.zot.invoke('ui:set', { key: me + '-k' + i, value: id });
    for (let i = 0; i < 60; i++) { const l = await window.zot.invoke('run:list', {}); if (!l.runs.length) break; await T.sleep(250); }
    window.__rounds++;
  }
  window.__scan = { scans, scanFail, runFail };
  return `[info] ${me}: rounds=${window.__rounds} scans=${scans} scanFail=${scanFail} runFail=${runFail}`;
})()
// ---
(async () => {
  const me = window.__me, p = window.__p;
  cancelAnimationFrame(window.__raf);
  const out = [];
  await T.sleep(1500);
  out.push(T.ok(`${me}: never saw an event of another copy`, window.__foreign.length === 0, [...new Set(window.__foreign)].join(',')));
  out.push(T.ok(`${me}: saw its own streaming events`, window.__mine > 50, window.__mine));
  const chats = (await window.zot.invoke('chats:list', {})).chats || [];
  // All four copies write into the same project folder but each has its own zot folder: a copy lists only its own chats.
  const other = chats.filter(c => /b5-p\d/.test(c.title) && !c.title.includes(me));
  const mine = chats.filter(c => c.title.includes(me));
  out.push(T.ok(`${me}: lists only its own chats (each copy has its own zot folder)`, other.length === 0 && mine.length >= window.__rounds * 2 - 2, `mine=${mine.length} other=${other.length} rounds=${window.__rounds}`));
  let broken = 0;
  for (const c of mine.slice(0, 30)) { const l = await window.zot.invoke('chats:load', { key: c.key, limit: 20 }); const t = JSON.stringify(l.messages || []); if (!l.ok || /b5-p\d/.test(t.replace(new RegExp(me, 'g'), ''))) broken++; }
  out.push(T.ok(`${me}: every chat holds only its own text`, broken === 0, broken));
  const ui = await Promise.all(Array.from({ length: 20 }, (_, i) => window.zot.invoke('ui:get', { key: me + '-k' + i })));
  out.push(T.ok(`${me}: its own saved values are its own`, ui.every(v => String(v.value || '').startsWith(me)), ui.map(v => v.value).slice(0, 3).join(',')));
  out.push(T.ok(`${me}: scans and runs worked under load`, window.__scan.scanFail === 0 && window.__scan.runFail === 0, JSON.stringify(window.__scan)));
  const f = window.__frames.slice().sort((a, b) => a - b);
  const pct = (q) => f.length ? Math.round(f[Math.floor(f.length * q)]) : -1;
  const pr = await window.zot.invoke('test:probe', {});
  out.push(`[info] ${me}: frames=${f.length} p50=${pct(0.5)}ms p95=${pct(0.95)}ms p99=${pct(0.99)}ms max=${Math.round(f[f.length - 1] || 0)}ms main rss=${Math.round(pr.rss / 1e6)}MB heap=${Math.round(pr.heap / 1e6)}MB page heap=${performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : '?'}MB`);
  await window.zot.invoke('dev:stop', { id: p.id });
  out.push(T.health(me + ' end'));
  return out.join('\n');
})()
// ---
(() => T.sum())()
