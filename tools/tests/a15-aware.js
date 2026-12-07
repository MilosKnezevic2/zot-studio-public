// a15: awareness in a running window. What the person sees (the Preview, its size, the page's console errors) reaches
// the <studio-context> block through awareness:view, and a console error right after a chat finished shows up as an
// alert toast (once). With alerts switched off no toast. Throwaway profile and folder (app-bg.bat ... site), the
// scripted stand-in for zot, dev server port 4761. Nothing real is touched, no tokens are spent.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), JSON.stringify(add).slice(0, 200)));
  window.__p = add.project;
  window.__block = async () => ((await window.zot.invoke('awareness:preview', { cwd: window.__p.path })) || {}).text || '';
  window.__toasts = () => T.qa('.toasts .toast').map(t => t.textContent.trim());
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a15-aware'));
  await T.until(newIn, 8000);
  T.click(newIn());
  await T.until(() => /work-a15-aware/.test((T.q('.newchat') || {}).textContent || ''), 5000);
  await T.until(() => T.q('.composer textarea') && !T.q('.composer textarea').disabled, 8000);
  await T.sleep(1000);
  // Sending waits for the model list; a message that did not leave is sent again (never twice: the box is empty then).
  let done = false;
  for (let i = 0; i < 4 && !done; i++) {
    const ta = T.q('.composer textarea');
    if (ta && !ta.value) T.type(ta, 'Rewrite the menu script');
    await T.sleep(300);
    T.key('Enter', {}, T.q('.composer textarea'));
    done = !!(await T.until(() => T.qa('.amsg').length > 0 || T.q('.send.stop'), 4000));
  }
  const ended = await T.until(() => !T.q('.send.stop') && T.qa('.amsg').length > 0, 15000);
  out.push(T.ok('setup: a chat ran and finished in the project', !!ended, (T.q('.chat') || {}).textContent ? T.q('.chat').textContent.slice(0, 200) : ''));
  out.push(T.ok('no alert toast before anything happened', !window.__toasts().some(t => /console error/.test(t)), window.__toasts().join(' | ')));
  out.push(T.health('setup'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  const r = await window.zot.invoke('dev:start', { id: window.__p.id, cwd: window.__p.path, port: 4761 });
  out.push(T.ok('dev server starts', !!(r && r.ok), JSON.stringify(r).slice(0, 200)));
  let st = null;
  for (let i = 0; i < 40 && !(st && st.ready); i++) { st = await window.zot.invoke('dev:status', { id: window.__p.id }); if (!st.ready) await T.sleep(250); }
  window.__st = st;
  T.click(T.tab('Preview'));
  const wv = await T.until(() => T.q('.side-panel webview'), 8000);
  const loaded = await T.until(() => { try { return wv && /Fixture home/.test(wv.getTitle()); } catch { return false; } }, 12000);
  out.push(T.ok('the preview shows the real page', !!loaded, (() => { try { return wv.getURL(); } catch (e) { return e.message; } })()));
  window.__wv = wv;
  // The view is sent at most every 700 ms: poll the block the next message would get.
  let text = '';
  for (let i = 0; i < 30; i++) { text = await window.__block(); if (/Main window: preview of/.test(text)) break; await T.sleep(300); }
  const line = (text.split('\n').find(l => /Main window: preview of/.test(l)) || '');
  out.push(T.ok('the block says what the person sees: the preview in the main window', !!line, text.slice(0, 600)));
  out.push(T.ok('with its size and address', /at \d+x\d+/.test(line) && line.includes(':4761'), line));
  out.push(T.ok('under its own heading', text.includes('## What the person sees in Studio right now'), ''));
  out.push(T.health('preview open'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // A real error in the page's own console, right after the chat finished: the window reports it, Studio warns.
  try { await window.__wv.executeJavaScript('console.error("ZS-A15 menu is undefined")'); } catch (e) { out.push(T.ok('console error raised in the page', false, e.message)); }
  const toast = await T.until(() => window.__toasts().find(t => /console error/.test(t) && /ZS-A15/.test(t)), 8000);
  out.push(T.ok('an alert toast names the error and the chat', !!toast && /Rewrite the menu script/.test(toast), toast || window.__toasts().join(' | ')));
  let text = '';
  for (let i = 0; i < 20; i++) { text = await window.__block(); if (/ZS-A15/.test(text)) break; await T.sleep(300); }
  out.push(T.ok('the block lists the console error', /- Browser console of that page \(\d+, newest last\):/.test(text) && /error: ZS-A15 menu is undefined/.test(text), text.slice(0, 800)));
  // The same error again: no second toast.
  try { await window.__wv.executeJavaScript('console.error("ZS-A15 menu is undefined")'); } catch { /* checked above */ }
  await T.sleep(2000);
  out.push(T.ok('the same alert is not shown twice', window.__toasts().filter(t => /ZS-A15/.test(t)).length <= 1, window.__toasts().join(' | ')));
  out.push(T.health('alert shown'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Alerts off in Settings: a new console error reaches the block, but no toast.
  const s = await window.zot.invoke('cfg:studioSet', { patch: { 'context.alerts': false } });
  out.push(T.ok('alerts switched off', !!(s && s.ok), JSON.stringify(s).slice(0, 200)));
  await T.sleep(9500); // the earlier warning toast lives 9 s
  try { await window.__wv.executeJavaScript('console.error("ZS-A15 second error")'); } catch { /* reported below */ }
  let text = '';
  for (let i = 0; i < 20; i++) { text = await window.__block(); if (/ZS-A15 second error/.test(text)) break; await T.sleep(300); }
  out.push(T.ok('the new error still reaches the block', /ZS-A15 second error/.test(text), text.slice(0, 400)));
  await T.sleep(1500);
  out.push(T.ok('no toast while alerts are off', !window.__toasts().some(t => /ZS-A15 second error/.test(t)), window.__toasts().join(' | ')));
  await window.zot.invoke('cfg:studioSet', { patch: { 'context.alerts': true } });
  // Closing the Preview: the block no longer says a preview is open.
  T.click(T.tab('Preview'));
  const closed = await T.until(() => !T.q('.side-panel webview'), 4000);
  out.push(T.ok('the Preview closes', !!closed, ''));
  let gone = false;
  for (let i = 0; i < 20 && !gone; i++) { text = await window.__block(); gone = !/Main window: preview of/.test(text); if (!gone) await T.sleep(300); }
  out.push(T.ok('after the Preview closes the block no longer reports it', gone, text.split('\n').find(l => /preview of/.test(l)) || ''));
  await window.zot.invoke('dev:stop', { id: window.__p.id });
  out.push(T.health('end'));
  return out.join('\n');
})()
// ---
T.sum()
