// a12: "Try another model" after a failed run, named dev servers in "Running now", "Stop it and start this one"
// for a port held by another of Studio's servers, the update folder in Settings and the update banner.
// Throwaway profile and folders (app-bg.bat), the scripted stand-in for zot, ports 4751-4759. Nothing real is touched.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const send = async (text) => {
    for (let i = 0; i < 4; i++) {
      const ta = T.q('.composer textarea');
      if (ta && !ta.value) T.type(ta, text);
      await T.sleep(300);
      T.key('Enter', {}, T.q('.composer textarea'));
      if (await T.until(() => T.qa('.umsg, .amsg').length > 0 || T.q('.send.stop'), 4000)) break;
    }
    return T.until(() => !T.q('.send.stop'), 15000);
  };
  window.__send = send;
  await T.sleep(1200);
  // The provider refuses (the same 401 a real expired sign-in gives).
  await send('Plan the menu page [fail]');
  const card = await T.until(() => T.q('.err-card'), 8000);
  out.push(T.ok('the failed run shows the error card', !!card, ''));
  const btn = card && T.qa('.err-card .btn').find(b => /Try another model/.test(b.textContent));
  out.push(T.ok('the card offers "Try another model"', !!btn, card ? card.textContent.slice(0, 160) : ''));
  if (btn) btn.click();
  const menu = await T.until(() => T.q('.mmenu'), 4000);
  const rows = menu ? T.qa('.mmenu .mrow-n').map(n => n.textContent) : [];
  out.push(T.ok('the picker leaves out the model that failed', rows.length >= 1 && !rows.includes('Claude Test 1') && rows.includes('Gemini Test Flash'), rows.join(' | ')));
  out.push(T.ok('the picker has its own title and no effort bar', /Try again with another model/.test(menu ? menu.textContent : '') && !T.q('.mmenu .mmenu-eff'), ''));
  const gem = T.qa('.mmenu .mrow').find(r => /Gemini Test Flash/.test(r.textContent));
  if (gem) gem.click();
  await T.until(() => T.q('.send.stop'), 4000);
  await T.until(() => !T.q('.send.stop'), 15000);
  await T.sleep(500);
  const users = T.qa('.umsg').map(u => u.textContent.trim());
  out.push(T.ok('the request is not sent twice: the new model is asked to carry on', users.filter(u => /Plan the menu page/.test(u)).length === 1 && users.some(u => /continue with my last request/.test(u)), JSON.stringify(users)));
  const last = T.qa('.amsg').pop();
  out.push(T.ok('the new model answered', !!last && /Fake answer to: The previous model stopped/.test(last.textContent), last ? last.textContent.slice(0, 120) : ''));
  out.push(T.ok('the error card is gone', !T.q('.err-card'), ''));
  out.push(T.ok('the chat keeps using the new model', /Gemini Test Flash/.test((T.q('.composer') || {}).textContent || ''), (T.q('.composer') || {}).textContent));
  out.push(T.health('rescue'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Two sites of one project folder, both on port 4751: the second one offers to take the port over.
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), ''));
  const pid = add.project.id;
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a12-rescue'));
  await T.until(newIn, 8000); T.click(newIn());
  await T.sleep(800);
  await window.__send('First site [mkweb]');
  await T.sleep(800);
  T.click(newIn());
  await T.until(() => !T.qa('.amsg').length, 5000);
  await T.sleep(300);
  await window.__send('Second site [mkweb:shop]');
  await T.sleep(2500);
  // The project folder site runs on 4751, started the way the panel starts it (with its label).
  const r1 = await window.zot.invoke('dev:start', { id: pid, cwd: folder, port: 4751, label: 'work-a12-rescue' });
  out.push(T.ok('setup: first site on 4751', !!(r1 && r1.ok), JSON.stringify(r1).slice(0, 160)));
  await T.sleep(800);
  // Running now names it.
  T.click(T.q('.run-pill'));
  const runRow = await T.until(() => T.qa('.runrow').find(r => /Dev server/.test(r.textContent)), 4000);
  out.push(T.ok('"Running now" says whose dev server it is', !!runRow && /Dev server: work-a12-rescue/.test(runRow.textContent), runRow ? runRow.textContent : T.qa('.pop').map(p => p.textContent.slice(0, 80)).join(' | ')));
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(300);
  // The second chat's site wants the same port.
  T.click(T.q('.sb-dev'));
  await T.until(() => T.q('#pvx-dev-port'), 5000);
  T.type(T.q('#pvx-dev-port'), '4751');
  await T.sleep(5500); // the busy-port list refreshes every 4 s
  const warn = T.qa('.devp-warn').find(w => /4751/.test(w.textContent));
  out.push(T.ok('the clash names the other site, not just "Zot Studio"', !!warn && /work-a12-rescue/.test(warn.textContent), warn ? warn.textContent : T.qa('.devp-warn').map(w => w.textContent).join(' | ')));
  const take = warn && T.qa('button', warn).find(b => /Stop it and start this one/.test(b.textContent));
  out.push(T.ok('it offers "Stop it and start this one"', !!take, ''));
  if (take) take.click();
  let st = null;
  for (let i = 0; i < 40; i++) { st = await window.zot.invoke('dev:status', { id: pid + '::shop' }); if (st.ready) break; await T.sleep(250); }
  out.push(T.ok('the second site now runs on 4751', !!(st && st.ready && /:4751$/.test(new URL(st.url).host) && /shop$/i.test(st.cwd)), JSON.stringify({ url: st && st.url, cwd: st && st.cwd })));
  const first = await window.zot.invoke('dev:status', { id: pid });
  out.push(T.ok('the first site was stopped', !first.running, JSON.stringify(first).slice(0, 100)));
  await window.zot.invoke('dev:stop', { id: pid + '::shop' });
  out.push(T.health('take over a port'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(300);
  // A newer release (9.9.0) on a local stand-in for GitHub Releases, started by a12-rescue.env.bat. Like GitHub it
  // answers with a redirect, so this also runs Electron's net.fetch through the updater's own redirect handling.
  const probe = await window.zot.invoke('update:check', {});
  out.push(T.ok('the newest release is found and offered', probe.ok && probe.available && probe.latest === '9.9.0' && probe.source === 'test', JSON.stringify(probe).slice(0, 220)));
  const banner = await T.until(() => T.q('[data-notice=update]'), 15000);
  out.push(T.ok('after the download passed its check, the window shows the banner', !!banner && /9.9.0 is downloaded/.test(banner.textContent), banner ? banner.textContent : ''));
  const last = await window.zot.invoke('update:last', {});
  out.push(T.ok('update:last says it is ready', last.ok && last.enabled && last.last && last.last.ready && last.last.readyVersion === '9.9.0', JSON.stringify(last).slice(0, 220)));
  const restart = banner && T.qa('.btn', banner).find(b => /Restart now/.test(b.textContent));
  if (restart) restart.click();
  await T.sleep(1500);
  out.push(T.ok('Restart now checks the installer (in tests it is not started, so Studio stays open)', !!restart && !!T.q('[data-notice=update]'), ''));
  const r = await window.zot.invoke('update:install', {});
  out.push(T.ok('the installer passed the SHA-512 check again and would run silently and restart', r.ok && r.testing && r.version === '9.9.0' && r.args.join(' ') === '/S --force-run', JSON.stringify(r).slice(0, 200)));
  const later = T.qa('[data-notice=update] .btn').find(b => /Later/.test(b.textContent));
  if (later) later.click();
  await T.sleep(300);
  out.push(T.ok('"Later" hides the banner', !T.q('[data-notice=update]'), ''));
  // Settings, About: the same state, and Restart now.
  T.click('.side-foot .ibtn[title=Settings]');
  await T.until(() => T.q('.zs-win'), 6000);
  const nav = T.qa('.zs-nav-i').find(x => x.textContent.trim() === 'About');
  if (nav) nav.click();
  const urow = await T.until(() => T.qa('.zs-win .zs-row').find(r => ((r.querySelector('.zs-row-l') || {}).textContent || '').trim() === 'Automatic updates'), 6000);
  const utext = urow ? urow.textContent : '';
  out.push(T.ok('Settings, About shows the downloaded version and Restart now', /Version 9\.9\.0 is downloaded/.test(utext) && /Restart now/.test(utext) && /Check now/.test(utext) && !/folder/i.test(utext), utext.slice(0, 200)));
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(400);
  out.push(T.health('updates'));
  return out.join('\n');
})()
