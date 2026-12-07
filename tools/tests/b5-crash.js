// b5 group D (second half): renderer crash recovery and error boundaries. Run: tools\tests\app-bg.bat b5-crash - - site
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 10000);
  const out = [];
  // A project with a dev server (so panels, preview and board exist), and one chat that keeps streaming.
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: (await window.zot.invoke('app:pickFolder', {})).path, git: false });
  out.push(T.ok('project added', add.ok, add.error));
  localStorage.setItem('b5.pid', add.project.id);
  localStorage.setItem('b5.draft', 'unsent words that must survive a crash');
  const r = await window.zot.invoke('run:start', { runId: 'b5crashrun1', chatKey: 'new:b5crash1', prompt: '[stream:26000:cr] keep going while the window crashes', cwd: add.project.path, provider: 'anthropic', model: 'claude-test-1' });
  out.push(T.ok('a long run started', r.ok, r.error));
  // Type a draft into the composer: it must still be there after the crash (drafts are kept in localStorage).
  T.type(T.q('.composer textarea'), 'my draft before crash 1');
  await T.sleep(400);
  localStorage.setItem('b5.t0', String(Date.now()));
  console.error('[b5crash] ' + out.join(' || '));
  await window.zot.invoke('test:crashRenderer', {});
  await T.sleep(5000); // the page dies during this sleep; the runner notices and goes on after the reload
  return 'NOT CRASHED';
})()
// ---
(async () => {
  // This step runs in the reloaded page (the old one is gone): the lib is loaded again by the runner only for step 0,
  // so it is re-created here when missing.
  if (!window.T) return 'NO LIB after crash 1: ' + location.href;
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 12000);
  const out = [];
  out.push(T.ok('crash 1: window came back by itself', !!T.q('.side') && !T.q('.crash'), location.href.slice(-30)));
  const runs = await window.zot.invoke('run:list', {});
  out.push(T.ok('crash 1: the running chat kept running in the background', runs.runs.some(x => x.runId === 'b5crashrun1'), JSON.stringify(runs.runs.map(x => x.runId))));
  out.push(T.ok('crash 1: the draft typed before the crash is still there', T.q('.composer textarea').value.includes('my draft before crash 1'), T.q('.composer textarea').value.slice(0, 60)));
  // Results go to the log before the next crash (the return value of a step that crashes is lost). T.n / T.fails
  // restart on every reload, so the totals are kept in localStorage.
  const keep = () => { const a = JSON.parse(localStorage.getItem('b5.res') || '[]'); a.push(...out); localStorage.setItem('b5.res', JSON.stringify(a)); };
  keep();
  console.error('[b5crash] ' + out.join(' || '));
  await window.zot.invoke('test:crashRenderer', {});
  await T.sleep(5000);
  return 'NOT CRASHED';
})()
// ---
(async () => {
  if (!window.T) return 'NO LIB after crash 2';
  await T.until(() => T.q('.side'), 12000);
  const r = T.ok('crash 2: window came back', !!T.q('.side'), '');
  const a = JSON.parse(localStorage.getItem('b5.res') || '[]'); a.push(r); localStorage.setItem('b5.res', JSON.stringify(a));
  console.error('[b5crash] ' + r);
  await window.zot.invoke('test:crashRenderer', {});
  await T.sleep(5000);
  return 'NOT CRASHED';
})()
// ---
(async () => {
  if (!window.T) return 'NO LIB after crash 3';
  await T.until(() => T.q('.side'), 12000);
  // Results of the steps before the crashes count in this page's summary too.
  const earlier = JSON.parse(localStorage.getItem('b5.res') || '[]');
  for (const line of earlier) { T.n++; if (line.startsWith('FAIL')) T.fails++; }
  const out = [...earlier.map(l => '(before crash) ' + l), T.ok('crash 3: window came back (the documented limit is 3 in 5 minutes)', !!T.q('.side'), '')];
  // Every result from before the crashes must be here (a step lost to a crash must never pass unnoticed).
  out.push(T.ok('all 4 results from before the crashes were kept', earlier.length === 4, earlier.length));
  // The run ends cleanly in main even though three windows died while it streamed.
  const done = await T.until(async () => false, 10) || await (async () => { for (let i = 0; i < 80; i++) { const l = await window.zot.invoke('run:list', {}); if (!l.runs.some(x => x.runId === 'b5crashrun1')) return true; await T.sleep(400); } return false; })();
  out.push(T.ok('the run that streamed through 3 crashes ended cleanly', done, ''));
  const chats = await window.zot.invoke('chats:list', {});
  const c = (chats.chats || []).find(x => /keep going while the window crashes/.test(x.title));
  out.push(T.ok('its chat is saved and listed', !!c, (chats.chats || []).map(x => x.title).join(' | ').slice(0, 200)));
  if (c) { const l = await window.zot.invoke('chats:load', { key: c.key }); out.push(T.ok('its answer is complete on disk', l.ok && l.messages.some(m => m.role === 'assistant' && m.blocks.some(b => /Fake answer to/.test(b.text || ''))), JSON.stringify(l.messages && l.messages.map(m => m.role)))); window.__b5c = c.key; }
  const st = await window.zot.invoke('test:stateInfo', {});
  out.push(T.ok('state saved normally after the crashes', st.ok && st.saveFails === 0 && st.projects === 1, JSON.stringify(st).slice(0, 160)));
  return out.join('\n');
})()
// ---
(async () => {
  // Error boundaries: trip each region; the rest stays usable and the region offers a way back.
  const out = [];
  const pid = localStorage.getItem('b5.pid');
  // Open the project (palette: "New chat in <project>") so the Changes / Preview / Devices / Git tabs exist.
  const pr = (await window.zot.invoke('projects:list', {})).projects[0];
  await window.zot.invoke('dev:start', { id: pid, cwd: pr.path, port: 4930 }); // b5 ports: 4900-4979 (4800-4899 belong to b3)
  for (let i = 0; i < 30; i++) { const s = await window.zot.invoke('dev:status', { id: pid }); if (s.ready) break; await T.sleep(250); }
  T.key('k', { ctrlKey: true }, window);
  const pin = await T.until(() => T.q('.palette input'), 2000);
  if (pin) { T.type(pin, pr.name); await T.sleep(250); const it = T.qa('.pal-i').find(b => b.textContent.includes('New chat in ' + pr.name)); if (it) it.click(); }
  const tabs = await T.until(() => T.tab('Changes') && T.tab('Devices'), 6000);
  out.push(T.ok('boundary setup: the web project is open (tabs Changes, Preview, Devices, Git)', !!tabs, T.qa('.tabs3 button').map(b => b.textContent).join('/')));
  let extraErrors = 0;
  const trip = async (id, open) => {
    if (open) { await open(); await T.sleep(500); }
    const e0 = window.__zsErrors || 0;
    window.__zsCrash = id;
    window.dispatchEvent(new Event('zs-probe'));
    const crash = await T.until(() => T.q('.crash'), 3000);
    const msg = crash ? crash.textContent : '';
    window.__zsCrash = null;
    // The simulated failure counts once in the error counter; anything beyond that is a real, unexpected error.
    extraErrors += Math.max(0, (window.__zsErrors || 0) - e0 - (crash ? 1 : 0));
    // The rest of the window still works: the sidebar (unless it is the one) and the composer (in the chat view;
    // the media library and the device board replace the chat by design) can be used.
    const sideOk = id === 'sidebar' ? true : !!T.q('.side') && !T.q('.side .crash');
    const composerOk = ['chat', 'media', 'board'].includes(id) ? true : !!T.q('.composer textarea');
    const btns = crash ? [...crash.querySelectorAll('button')].map(b => b.textContent.trim()) : [];
    // Way back: "Try again" brings the region back.
    const again = crash ? [...crash.querySelectorAll('button')].find(b => /Try again/.test(b.textContent)) : null;
    if (again) again.click();
    const back = await T.until(() => !T.q('.crash'), 3000);
    return T.ok(`boundary ${id}: contained, rest usable, way back works`, !!crash && /hit a problem/.test(msg) && sideOk && composerOk && btns.some(b => /Try again/.test(b)) && !!back && !T.q('.crash.full'), `crash=${!!crash} side=${sideOk} composer=${composerOk} buttons=${btns.join('/')} back=${!!back}`);
  };
  out.push(await trip('sidebar'));
  out.push(await trip('chat'));
  out.push(await trip('status'));
  out.push(await trip('panel', async () => { T.click(T.tab('Changes')); await T.until(() => T.q('.side-panel'), 3000); }));
  out.push(await trip('panel', async () => { T.click(T.tab('Git')); await T.until(() => T.q('.side-panel'), 3000); }));
  out.push(await trip('panel', async () => { T.click(T.tab('Preview')); await T.until(() => T.q('.side-panel'), 3000); }));
  if (T.q('.side-panel')) { const t = T.qa('.tabs3 button.on')[0]; if (t) t.click(); await T.sleep(300); }
  T.key('Escape', {}, document.body);
  await T.sleep(300);
  out.push(await trip('settings', async () => { const b = T.qa('button').find(x => /settings/i.test(x.title || x.getAttribute('aria-label') || x.textContent)); if (b) b.click(); await T.until(() => T.q('.scrim, .zs-dlg, .settings'), 3000); }));
  T.key('Escape', {}, document.body); await T.sleep(400);
  if (T.q('.scrim')) { T.q('.scrim').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await T.sleep(300); }
  out.push(await trip('newproject', async () => { T.key('k', { ctrlKey: true }, window); await T.sleep(300); const i = T.q('.palette input'); if (i) { T.type(i, 'New project'); await T.sleep(200); T.key('Enter', {}, i); } await T.until(() => T.q('.modal'), 3000); }));
  T.key('Escape', {}, document.body); await T.sleep(300);
  out.push(await trip('board', async () => { const b = T.tab('Devices'); if (b) b.click(); await T.until(() => T.q('.content webview, .board'), 4000); }));
  T.key('Escape', {}, document.body); await T.sleep(300);
  out.push(await trip('media', async () => { const b = T.qa('.side button').find(x => /media/i.test(x.textContent + (x.title || ''))); if (b) b.click(); await T.sleep(600); }));
  T.key('Escape', {}, document.body); await T.sleep(300);
  out.push(T.ok('no crash screen left at the end', !T.q('.crash'), ''));
  out.push(T.ok('no unexpected error besides the simulated ones', extraErrors === 0, extraErrors));
  window.__zsErrors = extraErrors;
  await window.zot.invoke('dev:stop', { id: pid });
  return out.join('\n');
})()
// ---
(async () => {
  // A long hang of the window (busy loop in the page) must not stop chats running in main.
  const out = [];
  const add = (await window.zot.invoke('projects:list', {})).projects[0];
  const r = await window.zot.invoke('run:start', { runId: 'b5hangrun1', chatKey: 'new:b5hang1', prompt: '[stream:3000:hg] during a hang', cwd: add.path, provider: 'anthropic', model: 'claude-test-1' });
  await window.zot.invoke('test:hangRenderer', { ms: 6000 });
  return T.ok('a run started before the hang', r.ok, r.error) + '\nwait:8000';
})()
// ---
(async () => {
  const out = [];
  let done = false;
  for (let i = 0; i < 40; i++) { const l = await window.zot.invoke('run:list', {}); if (!l.runs.some(x => x.runId === 'b5hangrun1')) { done = true; break; } await T.sleep(300); }
  out.push(T.ok('the run finished while the window hung', done, ''));
  const chats = await window.zot.invoke('chats:list', {});
  out.push(T.ok('its chat is on disk', (chats.chats || []).some(x => /during a hang/.test(x.title)), ''));
  out.push(T.health('end'));
  return out.join('\n');
})()
// ---
(() => T.sum())()
