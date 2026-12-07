// ---
(async () => { await T.until(() => T.q('.side'), 8000); await T.sleep(500); return T.health('boot without zot'); })()
// ---
(async () => {
  const info = await window.zot.invoke('app:info', {});
  const out = [T.ok('zot reported missing', info.ok && info.zotFound === false, JSON.stringify(info).slice(0, 160))];
  out.push(T.ok('banner explains it', !!T.q('.banner') && /not installed/.test(T.q('.banner').textContent)));
  out.push(T.ok('setup card shown', !!T.q('.onb-card') && T.qa('.onb-card .opt').length === 2, T.qa('.onb-card .opt').length));
  T.click(T.text('.onb-card .btn', 'Check again'));
  await T.sleep(1500);
  out.push(T.ok('check again keeps the app alive', !!T.q('.onb-card') || !!T.q('.composer')));
  T.click(T.text('.onb-card .btn', 'Close')); await T.sleep(300);
  // The rest of the app still works without zot.
  T.click(T.q('.side-foot .ibtn[title=Settings]'));
  out.push(T.ok('settings opens without zot', !!(await T.until(() => T.q('.zs-win'), 6000))));
  await T.sleep(1500);
  const navs = T.qa('.zs-nav button').filter(b => b.textContent.trim());
  let bad = '';
  for (const b of navs) { b.click(); await T.sleep(300); if (T.q('.crash')) { bad = b.textContent; break; } }
  out.push(T.ok('settings sections survive a missing zot', !bad, bad));
  out.push(T.health('settings without zot'));
  T.key('Escape', {}, document.body); await T.sleep(300);
  const r = await window.zot.invoke('run:start', { runId: 'x', chatKey: 'new:x', prompt: 'hi', cwd: info.home, provider: 'anthropic', model: 'm' });
  out.push(T.ok('starting a run fails politely', r.ok === false && typeof r.error === 'string', JSON.stringify(r).slice(0, 200)));
  out.push(T.health('end'));
  return out.join('\n') + '\n' + T.sum();
})()
