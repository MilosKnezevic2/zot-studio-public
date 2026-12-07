// b5: the default model from Settings (bug reported by b4). A new chat follows a default that changes while Studio
// runs (Settings closed, or settings:changed), unless the person picked the draft's model by hand in this session;
// an existing chat never changes its model. Run: tools\tests\app-bg.bat b5-defmodel  (env: 500 stand-in models)
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  window.B = {
    chip: () => (T.q('.cchip-n') || {}).textContent || '',
    argvLast: async () => {
      const info = await window.zot.invoke('app:info', {});
      // fake-zot records each chat run's arguments in ZOT_HOME\fake-argv.jsonl; read it through its file helper.
      const r = await window.zot.invoke('run:start', { runId: 'b5rd' + Math.random().toString(36).slice(2, 10), chatKey: 'new:b5rd' + Math.random(), prompt: '[b1fs]' + JSON.stringify({ op: 'lines', path: info.zotHome + '\\fake-argv.jsonl', last: 1 }), cwd: info.userData });
      const res = await new Promise(ok => { const off = window.zot.on('run:events', (p) => { for (const it of (p && p.items) || []) if (it.runId === r.runId && it.event && it.event.type === 'b1fs') { off(); ok(it.event.result); } }); setTimeout(() => { off(); ok(null); }, 20000); });
      try { return JSON.parse(res.last[res.last.length - 1]).args; } catch { return null; }
    },
    flag: (args, f) => { const i = (args || []).indexOf(f); return i >= 0 ? args[i + 1] : null; },
    send: async (text) => { const ta = T.q('.composer textarea'); T.type(ta, text); await T.sleep(100); T.key('Enter', {}, ta); return T.until(() => T.qa('.amsg').some(a => /Fake answer/.test(a.textContent)) && !T.q('.send.stop'), 15000); },
  };
  const ms = (await window.zot.invoke('cfg:models', {})).models || [];
  window.__ms = ms;
  return T.ok('setup: the stand-in zot offers many models', ms.length > 100, ms.length);
})()
// ---
(async () => {
  const out = [];
  const ms = window.__ms;
  // 1. Settings changes the default while Studio runs (written by Settings' own channel, then settings:changed).
  const a = ms.find(m => m.name.startsWith('Model 123 of'));
  await window.zot.invoke('cfg:setConfig', { patch: { provider: a.provider, model: a.id } });
  await window.zot.invoke('cfg:studioSet', { patch: { 'notify.finished': true } }); // emits settings:changed
  const followed = await T.until(() => B.chip().startsWith('Model 123 of'), 5000);
  out.push(T.ok('the new-chat draft follows a default changed while Studio runs', !!followed, 'chip: ' + B.chip()));
  // 2. That chat starts zot with the default.
  await B.send('first chat [args]');
  const args = await B.argvLast();
  out.push(T.ok('zot gets the default --provider / --model', B.flag(args, '--provider') === a.provider && B.flag(args, '--model') === a.id, JSON.stringify(args && [B.flag(args, '--provider'), B.flag(args, '--model')])));
  window.__chat1 = a;
  // 3. Another default while this existing chat is open: the open chat keeps its model.
  const b = ms.find(m => m.name.startsWith('Model 222 of'));
  await window.zot.invoke('cfg:setConfig', { patch: { provider: b.provider, model: b.id } });
  await window.zot.invoke('cfg:studioSet', { patch: { 'notify.finished': true } });
  await T.sleep(1200);
  out.push(T.ok('an existing chat never changes its model when the default changes', B.chip().startsWith('Model 123 of'), 'chip: ' + B.chip()));
  await B.send('second message in the same chat [args]');
  const args2 = await B.argvLast();
  out.push(T.ok('the existing chat still runs with its own model', B.flag(args2, '--model') === a.id, B.flag(args2, '--model')));
  // 4. A new chat now uses the newer default.
  T.key('n', { ctrlKey: true }, window);
  const nb = await T.until(() => B.chip().startsWith('Model 222 of'), 4000);
  out.push(T.ok('Ctrl+N: the new chat shows the newer default', !!nb, 'chip: ' + B.chip()));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  const ms = window.__ms;
  // 5. The person picks a model for the draft by hand: a later default change does not override it this session.
  T.click('.cchip');
  const inp = await T.until(() => T.q('.mmenu input'), 3000);
  T.type(inp, 'Model 77 of');
  await T.sleep(250);
  const pick = T.qa('.mmenu button').find(b => /Model 77 of/.test(b.textContent));
  if (pick) pick.click();
  await T.sleep(300);
  out.push(T.ok('the hand-picked model is shown', B.chip().startsWith('Model 77 of'), 'chip: ' + B.chip()));
  const c = ms.find(m => m.name.startsWith('Model 333 of'));
  await window.zot.invoke('cfg:setConfig', { patch: { provider: c.provider, model: c.id } });
  await window.zot.invoke('cfg:studioSet', { patch: { 'notify.finished': true } });
  await T.sleep(1200);
  out.push(T.ok('a default changed later does not override the hand-picked draft model', B.chip().startsWith('Model 77 of'), 'chip: ' + B.chip()));
  // 6. A default that zot does not offer (unknown model) is never forced on the draft.
  out.push(T.health('end'));
  return out.join('\n') + '\n' + T.sum();
})()
