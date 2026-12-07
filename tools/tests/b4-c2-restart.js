// b4-c2: runs on the profile left by b4-c-models (b4-bg.bat b4-c2-restart - b4-c-models).
// After a full restart: does a new chat start with the default model saved in config.json?
// ---
(async () => {
  await B.boot();
  const out = [];
  const want = await B.json(B.work + '\\b4-default.json');
  const cfg = await B.json(B.cfg);
  out.push(T.ok('config.json still holds the default chosen before the restart', !!want && cfg && cfg.provider === want.provider && cfg.model === want.id, B.J(cfg)));
  const chip = await T.until(() => { const c = T.q('.cchip-n'); return c && !/Choose a model/.test(c.textContent) ? c.textContent : null; }, 10000);
  await T.sleep(800);
  const now = (T.q('.cchip-n') || {}).textContent || '';
  const mine = (() => { try { return localStorage.getItem('zs.model'); } catch { return 'n/a'; } })();
  out.push('   the person never picked a model in the message box in this profile (zs.model = ' + mine + ')');
  out.push(T.ok('APP BUG (App.jsx) after a restart a new chat shows the default model from Settings', !!want && now === want.name, `chip shows "${now}", Settings default is "${want && want.name}"`));
  await B.open('Models');
  out.push(T.ok('Settings itself shows the saved default', B.row('Default model').textContent.includes(`${want.provider} / ${want.id}`), B.row('Default model').textContent.slice(0, 120)));
  await B.close();
  out.push(T.health('restart'));
  return B.out([...out, T.sum()]);
})()
