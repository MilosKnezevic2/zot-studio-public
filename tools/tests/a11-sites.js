// a11: one project folder with several sites. The dev server button runs the site of the chat that is open.
// Throwaway profile and folder (app-bg.bat), the scripted stand-in for zot, ports 4741-4749. Nothing real is touched.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), JSON.stringify(add).slice(0, 200)));
  window.__p = add.project;
  // The project folder is the first site (as the stolarija site was), made by a first chat in that project.
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a11-sites'));
  await T.until(newIn, 8000);
  T.click(newIn());
  await T.until(() => /work-a11-sites/.test((T.q('.newchat') || {}).textContent || ''), 5000);
  // Sending waits for the model list; a message that did not leave is sent again (never twice: the box is empty then).
  window.__send = async (text) => {
    for (let i = 0; i < 4; i++) {
      const ta = T.q('.composer textarea');
      if (ta && !ta.value) T.type(ta, text);
      await T.sleep(300);
      T.key('Enter', {}, T.q('.composer textarea'));
      if (await T.until(() => T.qa('.amsg').length > 0 || T.q('.send.stop'), 4000)) break;
    }
    return T.until(() => !T.q('.send.stop') && T.qa('.amsg').length > 0, 15000);
  };
  await T.until(() => T.q('.composer textarea') && !T.q('.composer textarea').disabled, 8000);
  await T.sleep(1000);
  await window.__send('Build the first site [mkweb]');
  await T.sleep(1500);
  const pill = await T.until(() => T.q('.sb-dev'), 8000);
  out.push(T.ok('first chat: the dev server button is there', !!pill, (T.q('.sbar') || {}).textContent));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // A second chat in the same project builds another site in a subfolder (as auto-limar was).
  T.click(T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a11-sites')));
  await T.until(() => T.q('.composer textarea') && !T.qa('.amsg').length && /work-a11-sites/.test((T.q('.newchat') || {}).textContent || ''), 6000);
  await T.sleep(200);
  await window.__send('Build a second site for a body shop [mkweb:limar]');
  // the run ended: Studio works out which site the chat worked on
  // T.until does not wait for promises: poll by hand
  let settled = null;
  for (let i = 0; i < 40 && !settled; i++) {
    const l = await window.zot.invoke('chats:list', {});
    const c = l.chats.find(x => /second site/.test(x.title || ''));
    if (c && c.app === 'limar') settled = c; else await T.sleep(250);
  }
  out.push(T.ok('the second chat is linked to the limar subfolder', !!settled, JSON.stringify(((await window.zot.invoke('chats:list', {})).chats || []).map(c => [c.title, c.app]))));
  window.__second = settled && settled.key;
  T.click(T.q('.sb-dev'));
  const panel = await T.until(() => T.q('.devp'), 5000);
  out.push(T.ok('dev server panel opens', !!panel, ''));
  const sel = await T.until(() => T.q('#pvx-dev-app'), 5000);
  out.push(T.ok('the panel offers both sites', !!sel && sel.options.length === 2, sel ? [...sel.options].map(o => o.value + '=' + o.textContent).join(' | ') : 'none'));
  out.push(T.ok('the second chat has its own site chosen', !!sel && sel.value === 'limar', sel && sel.value));
  // the port is set before starting so the test stays in its own range
  T.type(T.q('#pvx-dev-port'), '4741');
  await T.sleep(150);
  T.click(T.text('.devp-actions .btn', 'Start'));
  const up = await T.until(() => T.q('.devp .lan-url') || T.q('.devp-urls .url-v'), 15000);
  out.push(T.ok('the server starts', !!up, (T.q('.devp') || {}).textContent ? T.q('.devp').textContent.slice(0, 200) : ''));
  const st = await window.zot.invoke('dev:status', { id: window.__p.id + '::limar' });
  out.push(T.ok('it serves the limar folder, not the project folder', !!(st && st.running && /limar$/i.test(st.cwd || '')), JSON.stringify({ cwd: st && st.cwd, running: st && st.running })));
  // The app window may not read other ports (by design); the built-in server's log names the folder it serves.
  out.push(T.ok('the server answers on the chosen port', st.ready && /:4741$/.test(new URL(st.url).host), st.url));
  out.push(T.ok('the server is the static one of the limar folder', st.kind === 'static', st.kind));
  const other = await window.zot.invoke('dev:status', { id: window.__p.id });
  out.push(T.ok('the project folder site is not running', !other.running, JSON.stringify(other).slice(0, 100)));
  out.push(T.health('second site running'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Back to the first chat: the button now belongs to the first site.
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(300);
  const first = T.qa('.node-t').find(n => /first site/.test(n.textContent));
  out.push(T.ok('setup: first chat in the sidebar', !!first, T.qa('.node-t').map(n => n.textContent).join(' | ')));
  T.click(first);
  await T.until(() => /first site/.test((T.q('.hc-cur') || {}).textContent || ''), 5000);
  await T.sleep(1200);
  const sb = (T.q('.sb-dev') || {}).textContent || '';
  out.push(T.ok('in the first chat the button is for a stopped server', /Start dev server/.test(sb), sb));
  T.click(T.q('.sb-dev'));
  const sel = await T.until(() => T.q('#pvx-dev-app'), 5000);
  out.push(T.ok('the first chat has the project folder chosen', !!sel && sel.value === '', sel && sel.value));
  // picking by hand: this chat now uses the limar site, and that sticks
  sel.value = 'limar';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await T.sleep(800);
  const sb2 = (T.q('.sb-dev') || {}).textContent || '';
  out.push(T.ok('after picking limar the button shows the running server', /localhost:4741|127\.0\.0\.1:4741/.test(sb2), sb2));
  const l = await window.zot.invoke('chats:list', {});
  const c = l.chats.find(x => /first site/.test(x.title || ''));
  out.push(T.ok('the choice is saved with the chat', !!c && c.app === 'limar', JSON.stringify(c && c.app)));
  // and back again
  const sel2 = T.q('#pvx-dev-app');
  if (sel2) { sel2.value = ''; sel2.dispatchEvent(new Event('change', { bubbles: true })); }
  await T.sleep(600);
  out.push(T.ok('picking the project folder again switches back', /Start dev server/.test((T.q('.sb-dev') || {}).textContent || ''), (T.q('.sb-dev') || {}).textContent));
  await window.zot.invoke('dev:stop', { id: window.__p.id + '::limar' });
  out.push(T.health('switching sites'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(300);
  // A third chat builds a generated site (tools + site/index.html), as a real chat once did.
  T.click(T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a11-sites')));
  await T.until(() => T.q('.composer textarea') && !T.qa('.amsg').length, 6000);
  await T.sleep(300);
  await window.__send('Copy the dental practice site [mkgen:praxis]');
  let settled = null;
  for (let i = 0; i < 40 && !settled; i++) {
    const l = await window.zot.invoke('chats:list', {});
    const c = l.chats.find(x => /dental practice/.test(x.title || ''));
    if (c && c.app === 'praxis') settled = c; else await T.sleep(250);
  }
  out.push(T.ok('the third chat is linked to the generated site', !!settled, JSON.stringify(((await window.zot.invoke('chats:list', {})).chats || []).map(c => [c.title.slice(0, 20), c.app]))));
  await T.sleep(800);
  T.click(T.q('.sb-dev'));
  const sel = await T.until(() => T.q('#pvx-dev-app'), 5000);
  out.push(T.ok('the panel lists three sites and has praxis chosen', !!sel && sel.options.length === 3 && sel.value === 'praxis', sel ? [...sel.options].map(o => o.value).join(',') + ' -> ' + sel.value : 'none'));
  T.type(T.q('#pvx-dev-port'), '4742');
  await T.sleep(150);
  T.click(T.text('.devp-actions .btn', 'Start'));
  let st = null;
  for (let i = 0; i < 40; i++) { st = await window.zot.invoke('dev:status', { id: window.__p.id + '::praxis' }); if (st.ready) break; await T.sleep(250); }
  out.push(T.ok('it serves the built pages from praxis/site', !!(st && st.ready && st.kind === 'static'), JSON.stringify({ ready: st && st.ready, kind: st && st.kind, cwd: st && st.cwd })));
  await window.zot.invoke('dev:stop', { id: window.__p.id + '::praxis' });
  out.push(T.health('generated site'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await T.sleep(300);
  const opts = () => { const s = T.q('#pvx-dev-app'); return s ? [...s.options].map(o => o.value) : []; };
  // A site made after the run, by another program (not by zot): it shows up in the open panel by itself.
  T.click(T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a11-sites')));
  await T.until(() => T.q('.composer textarea') && !T.qa('.amsg').length, 6000);
  await T.sleep(300);
  await window.__send('Plan the shop site [mklater:shop:4000] [mklater:clients/deep:200]');
  await T.sleep(1000);
  T.click(T.q('.sb-dev'));
  await T.until(() => T.q('#pvx-dev-app'), 5000);
  const before = opts();
  out.push(T.ok('the shop site is not there yet', !before.includes('shop'), before.join(',')));
  // the file watcher of the project tells the window: no click, no new run
  let live = false;
  for (let i = 0; i < 60 && !live; i++) { await T.sleep(250); live = opts().includes('shop'); }
  out.push(T.ok('a site made outside Studio appears in the open panel', live, opts().join(',')));
  out.push(T.ok('a site two folders down is not found by the scan', !opts().includes('clients/deep'), opts().join(',')));
  // closed and opened again: the panel looks again (also without the watcher)
  T.click(T.q('.sb-dev')); await T.sleep(300); T.click(T.q('.sb-dev'));
  await T.until(() => T.q('#pvx-dev-app'), 5000);
  out.push(T.ok('reopening keeps the list', opts().includes('shop'), opts().join(',')));
  // Choose folder: a folder without a site is refused with a message, the deep one is added and chosen.
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const nf = await window.zot.invoke('test:nextFolder', { path: folder + '/clients' });
  out.push(T.ok('test hook sets the folder', !!(nf && nf.ok), JSON.stringify(nf) + ' ' + folder));
  T.click(await T.until(() => T.q('[data-testid="dev-choose-app"]'), 4000));
  const refused = await T.until(() => [...document.querySelectorAll('.toast')].some(t => /No site was found/.test(t.textContent)), 4000);
  out.push(T.ok('a folder without a site is refused', !!refused, [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')));
  await window.zot.invoke('test:nextFolder', { path: folder + '/clients/deep' });
  T.click(T.q('[data-testid="dev-choose-app"]'));
  const added = await T.until(() => opts().includes('clients/deep') && T.q('#pvx-dev-app').value === 'clients/deep', 5000);
  out.push(T.ok('the chosen folder is listed and picked', !!added, opts().join(',') + ' -> ' + (T.q('#pvx-dev-app') || {}).value));
  const pl = await window.zot.invoke('projects:list', {});
  const proj = (pl.projects || []).find(p => p.id === window.__p.id);
  out.push(T.ok('it is saved with the project', !!proj && JSON.stringify(proj.appDirs) === '["clients/deep"]', JSON.stringify(proj && proj.appDirs)));
  T.click(await T.until(() => T.q('[data-testid="dev-remove-app"]'), 4000));
  const gone = await T.until(() => !opts().includes('clients/deep'), 5000);
  out.push(T.ok('Remove from list takes it out again', !!gone, opts().join(',')));
  out.push(T.health('sites found later'));
  return out.join('\n');
})()
