// ---
(async () => { await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000); return T.health('boot'); })()
// ---
(async () => {
  const info = await window.zot.invoke('app:info', {});
  window.__info = info;
  return [T.ok('app:info ok', info.ok && info.testing === true, JSON.stringify(info).slice(0, 200)),
    T.ok('test profile is isolated', /zot-studio-test/.test(info.userData) && /zot-studio-test/.test(info.zotHome), info.zotHome),
    T.ok('zot found (stand-in)', info.zotFound, info.zotVersion),
    T.ok('no setup banner', !T.q('.banner'), (T.q('.banner') || {}).textContent)].join('\n');
})()
// ---
(async () => {
  const chip = await T.until(() => { const c = T.q('.cchip-n'); return c && !/Choose a model/.test(c.textContent) ? c : null; }, 8000);
  return T.ok('a model is preselected', !!chip, (T.q('.cchip-n') || {}).textContent);
})()
// ---
(async () => {
  // New project: the three GitHub choices must be offered right away.
  T.click(T.q('.side-btn.icon'));
  const modal = await T.until(() => T.q('.modal'));
  const opts = T.qa('.modal .opt').map(o => o.textContent);
  const out = [T.ok('new project modal opens', !!modal),
    T.ok('three GitHub choices offered at once', opts.length === 3 && /Without GitHub/.test(opts[0]) && /existing GitHub/.test(opts[1]) && /new GitHub/.test(opts[2]), opts.join(' | ').slice(0, 200))];
  const create = T.text('.modal .btn.primary', 'Create project');
  out.push(T.ok('create disabled until a folder and a choice exist', create && create.disabled));
  T.click(T.text('.modal .btn', 'Choose'));
  const got = await T.until(() => (T.q('.modal .path-row input') || {}).value);
  out.push(T.ok('folder picked', !!got, got));
  out.push(T.ok('still disabled without a GitHub choice', T.text('.modal .btn.primary', 'Create project').disabled, T.q('.modal .muted.small') && T.q('.modal .muted.small').textContent));
  // The other two choices show the sign-in/list state instead of breaking.
  T.click(T.qa('.modal .opt')[1]); await T.sleep(500);
  out.push(T.ok('existing-repo choice expands', !!T.q('.modal .opt-body'), ''));
  T.click(T.qa('.modal .opt')[2]); await T.sleep(500);
  out.push(T.ok('new-repo choice expands', !!T.q('.modal .opt-body'), ''));
  T.click(T.qa('.modal .opt')[0]); await T.sleep(150);
  out.push(T.ok('create enabled for Without GitHub', !T.text('.modal .btn.primary', 'Create project').disabled, (T.q('.modal .muted.small') || {}).textContent));
  T.click(T.text('.modal .btn.primary', 'Create project'));
  const done = await T.until(() => !T.q('.modal') && T.q('.pgroup.cur .pname'), 15000);
  out.push(T.ok('project created and selected', !!done, (T.q('.modal') || {}).textContent ? T.q('.modal').textContent.slice(0, 300) : ''));
  const list = await window.zot.invoke('projects:list', {});
  window.__proj = (list.projects || [])[0];
  const gi = await window.zot.invoke('git:info', { cwd: window.__proj.path });
  out.push(T.ok('folder is a git repo now', gi.ok && gi.isRepo, JSON.stringify(gi).slice(0, 200)));
  out.push(T.ok('status bar shows the folder', !!T.q('.sbar') && T.q('.sbar').textContent.length > 3, (T.q('.sbar') || {}).textContent));
  out.push(T.health('after project'));
  return out.join('\n');
})()
// ---
(async () => {
  window.__send = async (text) => { const ta = T.q('.composer textarea'); T.type(ta, text); await T.sleep(80); T.key('Enter', {}, ta); };
  await window.__send('hello there');
  const ans = await T.until(() => T.qa('.amsg').find(a => /Fake answer to: hello there/.test(a.textContent)) && !T.q('.send.stop'), 15000);
  const out = [T.ok('answer streamed in', !!ans, (T.q('.thread') || {}).textContent ? T.q('.thread').textContent.slice(0, 300) : 'no thread')];
  out.push(T.ok('markdown list rendered', T.qa('.amsg li').length >= 2, T.qa('.amsg li').length));
  out.push(T.ok('script in answer did not run', window.__pwned === undefined && !T.q('.amsg script') && !T.q('.amsg img[onerror]'), String(window.__pwned)));
  out.push(T.ok('user bubble shown once', T.qa('.umsg').length === 1, T.qa('.umsg').length));
  const chats = await T.until(async () => { return null; }, 10) || (await window.zot.invoke('chats:list', {}));
  const mine = (chats.chats || []).filter(c => c.projectId === window.__proj.id);
  out.push(T.ok('chat saved as a zot session in the project', mine.length === 1 && /hello there/.test(mine[0].title), JSON.stringify(mine).slice(0, 300)));
  out.push(T.ok('sidebar lists it once', T.qa('.pgroup.cur .node').length === 1 || T.qa('.pgroup.cur .node-t').length === 1, T.qa('.pgroup.cur .node-t').length));
  out.push(T.health('after first answer'));
  return out.join('\n');
})()
// ---
(async () => {
  await window.__send('second message [tools]');
  const ans = await T.until(() => T.qa('.amsg').some(a => /Fake answer to: second message/.test(a.textContent)) && !T.q('.send.stop'), 15000);
  const out = [T.ok('follow-up in the same chat', !!ans && T.qa('.umsg').length === 2, T.qa('.umsg').length)];
  out.push(T.ok('tool steps shown', T.qa('.step').length >= 2 || T.qa('.work-h').length >= 1, T.qa('.step').length + '/' + T.qa('.work-h').length));
  const gi = await T.until(() => null, 1500) || await window.zot.invoke('git:info', { cwd: window.__proj.path });
  out.push(T.ok('git sees the new file', gi.ok && (gi.files || []).some(f => /fake-output/.test(f.path)), JSON.stringify(gi.files)));
  const tab = await T.until(() => { const t = T.tab('Changes'); return t && t.querySelector('.cnt') ? t : null; }, 25000);
  out.push(T.ok('Changes tab shows a count', !!tab, (T.tab('Changes') || {}).textContent));
  T.click(T.tab('Changes'));
  const panel = await T.until(() => T.q('.side-panel') && /fake-output/.test(T.q('.side-panel').textContent), 8000);
  out.push(T.ok('changes panel lists the file', !!panel, (T.q('.side-panel') || {}).textContent ? T.q('.side-panel').textContent.slice(0, 200) : 'none'));
  const diff = await T.until(() => T.q('.side-panel') && /from/.test(T.q('.side-panel').textContent) && /fake zot/.test(T.q('.side-panel').textContent), 8000);
  out.push(T.ok('diff of the new file shown', !!diff));
  out.push(T.health('changes panel'));
  return out.join('\n');
})()
// ---
(async () => {
  T.click(T.tab('Git'));
  const g = await T.until(() => T.q('.side-panel') && !/fake zot/.test(T.q('.side-panel').textContent) && T.q('.side-panel').textContent.length > 40, 8000);
  const out = [T.ok('git panel opens', !!g, (T.q('.side-panel') || {}).textContent ? T.q('.side-panel').textContent.slice(0, 160) : 'none'), T.health('git panel')];
  T.click(T.tab('Git')); await T.sleep(300);
  out.push(T.ok('git panel closes', !T.q('.side-panel')));
  return out.join('\n');
})()
// ---
(async () => {
  await window.__send('long job [slow]');
  const stopBtn = await T.until(() => T.q('.send.stop'), 6000);
  const out = [T.ok('stop button while running', !!stopBtn), T.ok('working chip in header', !!T.q('.live-chip'))];
  await T.until(() => T.qa('.amsg').some(a => /tick 3/.test(a.textContent)), 6000);
  // queue a message while it runs
  T.type(T.q('.composer textarea'), 'queued one'); await T.sleep(80); T.key('Enter', {}, T.q('.composer textarea'));
  out.push(T.ok('message queued while running', !!(await T.until(() => T.q('.queue-i'), 3000))));
  T.click(T.q('.send.stop'));
  const stopped = await T.until(() => !T.q('.send.stop') && !T.q('.live-chip'), 8000);
  out.push(T.ok('stop ends the run', !!stopped));
  await T.sleep(600);
  out.push(T.ok('queue cleared on stop, nothing auto-sent', !T.q('.queue-i') && !T.q('.send.stop')));
  out.push(T.ok('partial answer kept', T.qa('.amsg').some(a => /tick 1/.test(a.textContent))));
  const runs = await window.zot.invoke('run:list', {});
  out.push(T.ok('no run left behind', runs.ok && runs.runs.length === 0, JSON.stringify(runs.runs)));
  out.push(T.health('after stop'));
  return out.join('\n');
})()
// ---
(async () => {
  await window.__send('this one breaks [fail]');
  const err = await T.until(() => T.q('.err-card'), 10000);
  const out = [T.ok('failure shown as an error card', !!err && /401|login|sign/i.test(err.textContent), err ? err.textContent.slice(0, 200) : 'none')];
  out.push(T.ok('composer usable after failure', !T.q('.composer textarea').disabled && !T.q('.send.stop')));
  await window.__send('crash please [crash]');
  const err2 = await T.until(() => T.qa('.err-card').length && !T.q('.send.stop'), 10000);
  out.push(T.ok('crash of zot is reported, app survives', !!err2));
  await window.__send('noise [garbage]');
  const ok = await T.until(() => T.qa('.amsg').some(a => /Fake answer to: noise/.test(a.textContent)) && !T.q('.send.stop'), 10000);
  out.push(T.ok('unknown output lines are ignored', !!ok));
  await window.__send('huge [big]');
  const big = await T.until(() => T.qa('.amsg').some(a => /Line 399/.test(a.textContent)) && !T.q('.send.stop'), 20000);
  out.push(T.ok('very long answer renders', !!big));
  out.push(T.ok('table and code block rendered', !!T.q('.amsg table') && !!T.q('.amsg pre'), ''));
  out.push(T.health('after failures'));
  return out.join('\n');
})()
// ---
(async () => {
  // Palette, settings, media, theme: open and close without damage.
  const out = [];
  T.key('k', { ctrlKey: true }, window);
  out.push(T.ok('palette opens', !!(await T.until(() => T.q('.palette')))));
  T.type(T.q('.palette input'), 'hello'); await T.sleep(700);
  out.push(T.ok('palette finds the chat', T.qa('.pal-i').some(i => /hello there/.test(i.textContent)), T.qa('.pal-i').length));
  T.type(T.q('.palette input'), 'zzzzqqqq'); await T.sleep(700);
  out.push(T.ok('palette empty state', !!T.q('.pal-empty')));
  T.key('Escape', {}, T.q('.palette input')); await T.sleep(200);
  out.push(T.ok('palette closes', !T.q('.palette')));
  T.click(T.q('.side-foot .ibtn[title=Settings]'));
  const s = await T.until(() => T.q('.zs-win'), 6000);
  out.push(T.ok('settings opens', !!s));
  await T.sleep(1200);
  out.push(T.health('settings open'));
  const navs = T.qa('.zs-win nav button, .zs-nav button').filter(b => b.textContent.trim());
  let bad = '';
  for (const b of navs) { b.click(); await T.sleep(350); if (T.q('.crash')) { bad = b.textContent; break; } }
  out.push(T.ok('every settings section opens (' + navs.length + ')', navs.length >= 10 && !bad, bad));
  out.push(T.health('settings sections'));
  T.key('Escape', {}, document.body); await T.sleep(300);
  if (T.q('.zs-win')) { const x = T.q('.zs-win .ibtn[title*=lose], .zs-win [aria-label*=lose]'); if (x) x.click(); await T.sleep(300); }
  out.push(T.ok('settings closes', !T.q('.zs-win')));
  T.click(T.q('.media-btn'));
  out.push(T.ok('media opens', !!(await T.until(() => T.q('.media-host')))));
  await T.sleep(400);
  out.push(T.health('media'));
  T.click(T.q('.media-btn')); await T.sleep(300);
  out.push(T.ok('media closes', !T.q('.media-host')));
  const before = document.documentElement.getAttribute('data-theme');
  T.click(T.q('.side-foot .ibtn[title^=Switch]')); await T.sleep(300);
  out.push(T.ok('theme toggles', document.documentElement.getAttribute('data-theme') !== before, before));
  T.click(T.q('.side-foot .ibtn[title^=Switch]')); await T.sleep(200);
  return out.join('\n');
})()
// ---
(async () => {
  // Sub-chat from the current chat.
  const cur = T.q('.pgroup.cur .node.on, .pgroup.cur .node.cur, .pgroup.cur .node');
  const chats = (await window.zot.invoke('chats:list', {})).chats;
  const parent = chats.find(c => /hello there/.test(c.title));
  const f = await window.zot.invoke('chats:fork', { key: parent.key });
  const out = [T.ok('fork creates a new session', f.ok && f.key !== parent.key, JSON.stringify(f).slice(0, 200))];
  const after = (await window.zot.invoke('chats:list', {})).chats;
  const kid = after.find(c => c.key === f.key);
  out.push(T.ok('sub-chat is linked to its parent', kid && kid.parent === parent.key, JSON.stringify(kid).slice(0, 200)));
  const l = await window.zot.invoke('chats:load', { key: f.key });
  out.push(T.ok('sub-chat carries the history', l.ok && l.messages.length >= 2, l.messages && l.messages.length));
  // bad inputs never throw
  const bad = await Promise.all([window.zot.invoke('chats:load', { key: 'C:\\Windows\\win.ini' }), window.zot.invoke('chats:fork', { key: null }), window.zot.invoke('chats:remove', { keys: ['C:\\Windows\\win.ini', '..\\..\\x'] }), window.zot.invoke('projects:update', { id: 'nope', patch: {} }), window.zot.invoke('no:such', {}), window.zot.invoke('git:info', { cwd: 'Z:\\nope' }), window.zot.invoke('run:start', {}), window.zot.invoke('projects:create', { mode: 'existing', path: 'Z:\\nope', github: 'none' })]);
  out.push(T.ok('bad requests are refused politely', bad.every(r => r && r.ok === false && typeof r.error === 'string') , JSON.stringify(bad).slice(0, 400)));
  const fs0 = await window.zot.invoke('chats:load', { key: 'C:\\Windows\\win.ini' });
  out.push(T.ok('cannot read files outside sessions', fs0.ok === false && !fs0.messages));
  await T.sleep(800);
  out.push(T.health('after fork'));
  return out.join('\n');
})()
// ---
'size:900x560'
// ---
(async () => { await T.sleep(400); const out = [T.health('900x560')]; T.click(T.tab('Changes')); await T.sleep(500); out.push(T.health('900x560 + changes')); out.push(T.ok('status bar inside window', T.onScreen('.sbar'), T.over())); T.click(T.tab('Changes')); return out.join('\n'); })()
// ---
'size:1440x900'
// ---
'reload'
// ---
(async () => {
  await T.until(() => T.q('.side') && T.qa('.pname').length >= 1, 8000);
  const out = [T.health('after reload')];
  out.push(T.ok('project survives a reload', T.qa('.pname').some(p => /work-a1/.test(p.textContent)), T.qa('.pname').map(p => p.textContent).join(',')));
  const node = await T.until(() => T.qa('.node-t').find(n => /hello there/.test(n.textContent)), 6000);
  out.push(T.ok('chat survives a reload', !!node));
  if (node) node.click();
  const th = await T.until(() => T.qa('.amsg').some(a => /Fake answer to: hello there/.test(a.textContent)), 8000);
  out.push(T.ok('history loads from disk', !!th, (T.q('.thread') || {}).textContent ? T.q('.thread').textContent.slice(0, 200) : ''));
  out.push(T.ok('tool steps restored', T.qa('.work-h').length >= 1 || T.qa('.step').length >= 1));
  return out.join('\n') + '\n' + T.sum();
})()
