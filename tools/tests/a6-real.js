// ---
(async () => {
  // One short prompt through the REAL zot, to prove the app understands its real output. No project, no tools needed.
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 10000);
  const info = await window.zot.invoke('app:info', {});
  const out = [T.ok('real zot found', info.zotFound && !/fake/.test(info.zotVersion), info.zotVersion)];
  const models = await window.zot.invoke('cfg:models', {});
  out.push(T.ok('real model list', models.ok && models.models.length > 5, models.ok ? models.models.length : models.error));
  const chats = await window.zot.invoke('chats:list', {});
  out.push(T.ok('real chats listed', chats.ok && chats.chats.length > 0, chats.ok ? chats.chats.length : chats.error));
  const prov = await window.zot.invoke('cfg:providers', {});
  out.push(T.ok('providers listed, some connected', prov.ok && prov.providers.some(p => p.connected), prov.ok ? prov.providers.filter(p => p.connected).map(p => p.id).join(',') : prov.error));
  out.push(T.ok('no credential-looking value in the provider list', !/sk-[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}/.test(JSON.stringify(prov))));
  const chip = await T.until(() => { const c = T.q('.cchip-n'); return c && !/Choose a model/.test(c.textContent) ? c : null; }, 8000);
  out.push(T.ok('default model shown', !!chip, (T.q('.cchip-n') || {}).textContent));
  window.__n0 = chats.chats.length;
  out.push(T.health('real boot'));
  return out.join('\n');
})()
// ---
(async () => {
  const ta = T.q('.composer textarea');
  T.type(ta, 'Reply with exactly the two words: studio works'); await T.sleep(100); T.key('Enter', {}, ta);
  const ans = await T.until(() => T.qa('.amsg').some(a => /studio works/i.test(a.textContent)) && !T.q('.send.stop'), 30000);
  const out = [T.ok('real answer arrived and the run ended', !!ans, ((T.q('.thread') || {}).textContent || '').slice(0, 300) + ' | err=' + ((T.q('.err-card') || {}).textContent || '').slice(0, 200))];
  await T.sleep(1200);
  const chats = await window.zot.invoke('chats:list', {});
  const mine = chats.chats.find(c => /exactly the two words/.test(c.title));
  out.push(T.ok('saved as a normal zot session', !!mine, chats.chats.length - window.__n0));
  if (mine) {
    const l = await window.zot.invoke('chats:load', { key: mine.key });
    out.push(T.ok('session reloads with user and assistant messages', l.ok && l.messages.some(m => m.role === 'user') && l.messages.some(m => m.role === 'assistant'), l.ok ? l.messages.map(m => m.role).join(',') : l.error));
    window.__mine = mine.key;
  }
  out.push(T.ok('context gauge shows usage', !!T.q('.ctx'), ''));
  out.push(T.health('real answer'));
  // Leave the person's history as it was: the test chat goes to the recycle bin.
  if (mine) { const rm = await window.zot.invoke('chats:remove', { keys: [mine.key] }); out.push(T.ok('test chat removed again', rm.ok, JSON.stringify(rm).slice(0, 160))); }
  return out.join('\n') + '\n' + T.sum();
})()
