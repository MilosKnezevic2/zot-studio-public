// b5 group D, one cycle of the kill test: busy work that the driver (b5-kill.mjs) kills at a random moment.
// The profile is reused between cycles, so every start also checks what the previous kill left behind.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const st = await window.zot.invoke('test:stateInfo', {});
  const list = await window.zot.invoke('projects:list', {});
  const chats = await window.zot.invoke('chats:list', {});
  // Every chat on disk must load (no half-written file breaks the list or a chat).
  let unreadable = 0;
  for (const c of (chats.chats || []).slice(0, 40)) { const l = await window.zot.invoke('chats:load', { key: c.key, limit: 50 }); if (!l.ok) unreadable++; }
  const notices = (await window.zot.invoke('app:notices', {})).notices || [];
  const bad = notices.filter(n => n.id === 'state' && n.level === 'error');
  console.error('[b5kill] START ' + JSON.stringify({ projects: (list.projects || []).length, chats: (chats.chats || []).length, unreadable, stateError: bad.length, notices: notices.map(n => n.id + ':' + n.level), saveFails: st.saveFails }));
  // Remember the project for this profile (one, made on the first cycle).
  let p = (list.projects || [])[0];
  if (!p) { const add = await window.zot.invoke('projects:create', { mode: 'existing', path: (await window.zot.invoke('app:pickFolder', {})).path, git: false }); p = add.project; }
  window.__p = p;
  // Heavy activity: 3 streaming chats, many state saves, a dev server and a site scan, all at once.
  window.zot.invoke('dev:start', { id: p.id, cwd: p.path, port: 4940 + Math.floor(Math.random() * 40) }); // b5 ports: 4900-4979 (4800-4899 belong to b3)
  for (let i = 0; i < 3; i++) window.zot.invoke('run:start', { runId: 'b5kill' + Date.now() + i, chatKey: 'new:b5k' + Date.now() + i, prompt: `[stream:20000:k${i}] kill test ${i}`, cwd: p.path, provider: 'anthropic', model: 'claude-test-1' });
  // A zot that is thinking (writes nothing for a minute) does not notice that Studio died: it must be stopped by the
  // cleanup at the next start. Streaming ones end by themselves on the broken pipe.
  window.zot.invoke('run:start', { runId: 'b5killthink' + Date.now(), chatKey: 'new:b5kt' + Date.now(), prompt: '[think:60000] a long think', cwd: p.path, provider: 'anthropic', model: 'claude-test-1' });
  window.__saver = setInterval(() => { const n = Date.now(); window.zot.invoke('ui:set', { key: 'b5k' + (n % 13), value: 'x'.repeat(500 + (n % 5000)) }); window.zot.invoke('projects:update', { id: p.id, patch: { name: 'Kill test ' + (n % 97) } }); }, 15);
  setTimeout(async () => {
    const s = await window.zot.invoke('dev:status', { id: p.id });
    if (s && s.url) window.zot.invoke('site:scan', { id: 'b5kscan', baseUrl: new URL(s.url).origin, widths: [360, 1280], maxPages: 4 });
  }, 2500);
  console.error('[b5kill] BUSY');
  return out.join('\n') + 'wait:25000';
})()
// ---
(() => { clearInterval(window.__saver); return 'not killed in time'; })()
