// a12: "Try another model" after a failed run, named dev servers in "Running now", "Stop it and start this one"
// for a port held by another of Studio's servers, the update folder in Settings, the update banner and the update channel.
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
  // Beta channel: the stand-in also has a beta pointer (beta/latest.yml -> 9.10.0-beta.1). Stable never asked for it.
  const sel = await T.until(() => T.q('.zs-win select[aria-label="Update channel"]'), 6000);
  const crow = sel && sel.closest('.zs-row');
  // On a beta version the Stable row says the person stays on this beta; on a stable version it must not.
  const appInfo = await window.zot.invoke('app:info', {});
  const onBeta = /-beta\./.test(String(appInfo.version || ''));
  const rowText = crow ? crow.textContent : '';
  const stayText = /You stay on this beta until a newer stable version is out\./.test(rowText);
  out.push(T.ok('About has the Update channel row: Stable or Beta (early versions), Stable chosen (' + (onBeta ? 'beta version: shows the stay-on-beta text' : 'stable version: no stay-on-beta text') + ')', !!sel && sel.value === 'stable' && [...sel.options].map(o => o.textContent).join('|') === 'Stable|Beta (early versions)' && /Beta gets new versions first\. They may have bugs\./.test(rowText) && (onBeta ? stayText : !/You stay on this beta/.test(rowText)), rowText));
  const ptr = (l) => (l && l.hits ? l.hits.filter(h => h === 'beta/latest.yml').length : -1);
  const log0 = await window.zot.invoke('update:testLog', {});
  out.push(T.ok('on Stable the beta pointer was never asked for', log0.ok && log0.hits.includes('latest.yml') && ptr(log0) === 0, JSON.stringify(log0).slice(0, 200)));
  const pick = (v) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, v); sel.dispatchEvent(new Event('change', { bubbles: true })); };
  if (sel) pick('beta');
  const bb = await T.until(() => { const b = T.q('[data-notice=update]'); return b && /9\.10\.0-beta\.1 is downloaded/.test(b.textContent) ? b : null; }, 15000);
  out.push(T.ok('switching to Beta checks at once: the beta is downloaded and the banner names it', !!bb, (T.q('[data-notice=update]') || {}).textContent || 'no banner'));
  const lb = await window.zot.invoke('update:last', {});
  const sb = await window.zot.invoke('cfg:studioGet', {});
  out.push(T.ok('the setting is saved and update:last says channel beta, from beta, 9.10.0-beta.1 ready', sb.settings && sb.settings['update.channel'] === 'beta' && lb.last && lb.last.channel === 'beta' && lb.last.from === 'beta' && lb.last.readyVersion === '9.10.0-beta.1', JSON.stringify(lb.last).slice(0, 240)));
  const urow2 = T.qa('.zs-win .zs-row').find(r => ((r.querySelector('.zs-row-l') || {}).textContent || '').trim() === 'Automatic updates');
  out.push(T.ok('Settings, About shows the downloaded beta', !!urow2 && /Version 9\.10\.0-beta\.1 is downloaded/.test(urow2.textContent), urow2 ? urow2.textContent.slice(0, 160) : ''));
  // Back to Stable: one check at once, and the beta pointer is not asked for again.
  const log1 = await window.zot.invoke('update:testLog', {});
  if (sel) pick('stable');
  let ls = null;
  for (let i = 0; i < 60; i++) { ls = await window.zot.invoke('update:last', {}); if (ls.last && ls.last.channel === 'stable') break; await T.sleep(250); }
  await T.sleep(2000);
  const log2 = await window.zot.invoke('update:testLog', {});
  out.push(T.ok('back on Stable: checked at once from the stable release, no further beta pointer request', !!(ls && ls.last) && ls.last.channel === 'stable' && ls.last.from === 'stable' && ls.last.latest === '9.9.0' && ptr(log1) >= 1 && ptr(log2) === ptr(log1) && log2.hits.length > log1.hits.length,
    JSON.stringify({ before: ptr(log1), after: ptr(log2), n1: log1.hits && log1.hits.length, n2: log2.hits && log2.hits.length, last: ls && ls.last && { channel: ls.last.channel, from: ls.last.from, latest: ls.last.latest } })));
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(400);
  out.push(T.health('updates'));
  return out.join('\n');
})()
