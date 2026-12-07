// b1: projects through the real window (new-project dialog, sidebar menus) plus the backend for what the folder picker cannot reach.
// ---
(async () => { const safe = await T.boot(); window.__stop = !safe; return [T.ok('test data is isolated', safe, T.info.userData + ' | ' + T.info.zotHome + ' | ' + T.work), T.health('boot')].join('\n'); })()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // NEW FOLDER: name validation in the dialog. The parent folder is switched to the test folder before anything is created.
  const out = [];
  const D = window.__dlg = {
    open: async () => { T.click(T.q('.side-btn.icon')); return T.until(() => T.q('.modal'), 4000); },
    mode: async (i) => { T.click(T.qa('.modal .seg.full')[0].querySelectorAll('button')[i]); await T.sleep(120); },
    name: () => T.q('.modal input[placeholder^="Project name"]'),
    parent: () => T.q('.modal .path-row input'),
    create: () => T.text('.modal .btn.primary', 'Create project'),
    why: () => ((T.q('.modal .modal-a .muted.small') || {}).textContent || ''),
    err: () => ((T.q('.modal .inline-err') || {}).textContent || ''),
    close: async () => { const c = T.text('.modal .btn', 'Cancel') || T.text('.modal .btn', 'Back'); if (c) c.click(); await T.sleep(150); if (T.q('.modal')) { const c2 = T.text('.modal .btn', 'Cancel') || T.text('.modal .btn', 'Close'); if (c2) c2.click(); await T.sleep(150); } },
  };
  out.push(T.ok('dialog opens', !!(await D.open())));
  await D.mode(1);
  T.click(T.text('.modal .btn', 'Change')); 
  const par = await T.until(() => D.parent() && D.parent().value === T.work, 4000);
  out.push(T.ok('new folders go into the test folder', !!par, D.parent() && D.parent().value));
  if (!par) { window.__stop = true; await D.close(); return out.join('\n'); }
  T.click(T.qa('.modal .opt')[0]); await T.sleep(120);
  const before = (await T.fs({ op: 'ls', path: T.work })).items.length;
  const tryName = async (name) => {
    T.type(D.name(), name); await T.sleep(110);
    const disabled = D.create().disabled, why = D.why();
    let after = '';
    if (!disabled) { D.create().click(); await T.sleep(200); await T.until(() => !T.q('.modal') || T.q('.modal .steps-res') || (D.create() && !/Working/.test(D.create().textContent)), 8000); await T.sleep(100); after = D.err() || (T.q('.modal') ? (T.q('.modal').textContent || '').slice(0, 120) : 'CREATED'); if (T.q('.modal .steps-res')) { T.click(T.text('.modal .btn', 'Back')); await T.sleep(150); } }
    return { disabled, why, after };
  };
  const bad = { empty: '', spaces: '     ', dotdot: '..', dot: '.', slash: 'a/b', backslash: 'a\\b', con: 'CON', conLower: 'con', nulExt: 'nul.txt', lpt: 'LPT1', trailingDot: 'name.', colon: 'a:b', star: 'a*b', quote: 'a"b', angle: '<b>', pipe: 'a|b', long300: 'x'.repeat(300), control: 'a\u0001b' };
  for (const [k, name] of Object.entries(bad)) {
    const r = await tryName(name);
    const refused = r.disabled ? r.why.length > 5 : (r.after !== 'CREATED' && r.after.length > 5 && !/ENOENT|EINVAL|Error:| at /.test(r.after));
    out.push(T.ok(`name refused with a reason: ${k}`, refused && !!T.q('.modal'), T.j(r, 200)));
    if (!T.q('.modal')) { await D.open(); await D.mode(1); T.click(T.text('.modal .btn', 'Change')); await T.sleep(300); T.click(T.qa('.modal .opt')[0]); await T.sleep(100); }
  }
  const after = (await T.fs({ op: 'ls', path: T.work })).items;
  out.push(T.ok('no folder was created by any refused name', after.length === before, after.join(',')));
  out.push(T.ok('no project was added', (await T.projects()).length === 0));
  // a name that already exists as a non-empty folder, and as a file
  await T.fs({ op: 'write', path: T.work + '\\taken\\keep.txt', text: 'keep me' });
  await T.fs({ op: 'write', path: T.work + '\\afile', text: 'x' });
  const taken = await tryName('taken'), afile = await tryName('afile');
  out.push(T.ok('existing non-empty folder: refused, says why', !taken.disabled && /already exists there and is not empty/.test(taken.after), T.j(taken)));
  out.push(T.ok('existing file with that name: refused, says why', !afile.disabled && /file named afile/.test(afile.after), T.j(afile)));
  out.push(T.ok('its content is untouched', (await T.fs({ op: 'read', path: T.work + '\\taken\\keep.txt' })).text === 'keep me'));
  out.push(T.health('dialog after 20 refusals'));
  // a good unicode name
  T.type(D.name(), 'Čaj & Šećer'); await T.sleep(120);
  out.push(T.ok('path preview shows the new folder', (T.q('.modal .muted.small.mono') || {}).textContent === T.work + '\\Čaj & Šećer', (T.q('.modal .muted.small.mono') || {}).textContent));
  out.push(T.ok('unicode name with spaces and & is accepted', !D.create().disabled, D.why()));
  D.create().click();
  const done = await T.until(() => !T.q('.modal') && T.pgroup('Čaj & Šećer'), 15000);
  out.push(T.ok('project created, listed and selected', !!done && T.pgroup('Čaj & Šećer').classList.contains('cur'), (T.q('.modal') || {}).textContent));
  const st = await T.fs({ op: 'stat', path: T.work + '\\Čaj & Šećer' });
  out.push(T.ok('the folder exists with exactly that name', st.exists && st.dir));
  const gi = await T.inv('git:info', { cwd: T.work + '\\Čaj & Šećer' });
  out.push(T.ok('change tracking (git) was started in it', gi.ok && gi.isRepo, T.j(gi, 120)));
  out.push(T.ok('header shows the project', /Čaj & Šećer/.test((T.q('.hdr-crumbs') || {}).textContent)));
  out.push(await T.stateOk('after creating a project'));
  out.push(T.health('after first project'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // EXISTING FOLDER through the dialog, then every way of naming the same folder again.
  const out = [], D = window.__dlg;
  await D.open(); await D.mode(0);
  T.click(T.text('.modal .btn', 'Choose'));
  await T.until(() => D.parent() && D.parent().value === T.work, 4000);
  out.push(T.ok('create is disabled until a GitHub choice is made', D.create().disabled && /GitHub/.test(D.why()), D.why()));
  T.click(T.qa('.modal .opt')[0]); await T.sleep(120);
  T.type(T.q('.modal input[placeholder^="Name shown"]'), 'Main work'); await T.sleep(100);
  D.create().click();
  out.push(T.ok('existing folder becomes a project with the chosen name', !!(await T.until(() => !T.q('.modal') && T.pgroup('Main work'), 15000))));
  const n1 = (await T.projects()).length;
  // the same folder again through the dialog
  await D.open(); await D.mode(0); T.click(T.text('.modal .btn', 'Choose')); await T.sleep(300); T.click(T.qa('.modal .opt')[0]); await T.sleep(100);
  T.type(T.q('.modal input[placeholder^="Name shown"]'), 'Second name'); await T.sleep(100);
  D.create().click();
  await T.until(() => !T.q('.modal'), 10000);
  out.push(T.ok('same folder again: no second project, the person is told', (await T.projects()).length === n1 && /already the project Main work/.test(T.toast()), T.toast()));
  out.push(T.ok('the first name is kept', !!T.pgroup('Main work') && !T.pgroup('Second name')));
  const main = (await T.projects()).find(p => p.name === 'Main work');
  const variants = { upper: T.work.toUpperCase(), lower: T.work.toLowerCase(), trailingBackslash: T.work + '\\', trailingSlash: T.work + '/', forward: T.work.replace(/\\/g, '/'), dotSegment: T.work + '\\.', upAndBack: T.work + '\\taken\\..' };
  for (const [k, v] of Object.entries(variants)) {
    const r = await T.inv('projects:create', { mode: 'existing', path: v, name: 'dupe ' + k, github: 'none', git: false });
    out.push(T.ok(`same folder written as ${k}: still one project`, r.ok && r.project.id === main.id && r.existed === true, T.j(r, 160)));
  }
  out.push(T.ok('project count unchanged', (await T.projects()).length === n1, (await T.projects()).length));
  // a folder inside another project is allowed and gets its own chats
  const inner = await T.mkproj(T.work + '\\taken\\inner app', 'Inner');
  out.push(T.ok('folder inside another project can be its own project', !!inner && inner.id !== main.id));
  const a = await T.run({ prompt: 'outer chat', cwd: T.work }), b = await T.run({ prompt: 'inner chat', cwd: T.work + '\\taken\\inner app' }), c = await T.run({ prompt: 'deeper chat', cwd: T.work + '\\taken' });
  const chats = await T.chats();
  const pid = (t) => (chats.find(x => x.title === t) || {}).projectId;
  out.push(T.ok('chats group under the deepest matching project', a.ok && b.ok && c.ok && pid('outer chat') === main.id && pid('inner chat') === inner.id && pid('deeper chat') === main.id, T.j(chats.map(x => [x.title, x.projectId]))));
  await T.until(() => T.rows('Main work') === 2 || (T.pgroup('Main work') && !T.pgroup('Main work').querySelector('.pbody')), 5000);
  out.push(T.ok('sidebar counts match', (T.pgroup('Main work').querySelector('.pcount') || {}).textContent === '2' && (T.pgroup('Inner').querySelector('.pcount') || {}).textContent === '1', T.qa('.pcount').map(x => x.textContent).join(',')));
  const bad = await Promise.all([null, 5, '', 'relative\\path', 'Z:\\no\\such\\folder', T.work + '\\afile', T.work + '\\nope'].map(p => T.inv('projects:create', { mode: 'existing', path: p, github: 'none' })));
  out.push(T.ok('missing, relative and non-folder paths are refused politely', bad.every(r => r.ok === false && typeof r.error === 'string' && r.error.length > 5), T.j(bad)));
  out.push(await T.stateOk('after duplicates'));
  out.push(T.health('after existing-folder cases'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // RENAME, ARCHIVE, RESTORE through the sidebar.
  const out = [];
  out.push(T.ok('rename from the project menu', await T.menu(T.pgroup('Inner'), 'Rename project')));
  const inp = await T.until(() => T.q('.phead input.input'), 3000);
  T.type(inp, '  Inner   <b>Šećer</b> 🚀  '); await T.sleep(80); T.key('Enter', {}, inp);
  const named = await T.until(() => T.qa('.pname').find(p => /^Inner .*Šećer/.test(p.textContent)), 5000);
  out.push(T.ok('new name shown, as text (no html)', !!named && named.textContent === 'Inner -b-Šećer--b- 🚀' && !named.querySelector('b'), named && named.textContent));
  const nm = named ? named.textContent : 'Inner';
  await T.menu(T.pgroup(nm), 'Rename project');
  const inp2 = await T.until(() => T.q('.phead input.input'), 3000);
  T.type(inp2, '    '); await T.sleep(60); T.key('Enter', {}, inp2); await T.sleep(400);
  out.push(T.ok('blank name keeps the old one', !!T.pgroup(nm)));
  await T.menu(T.pgroup(nm), 'Rename project');
  const inp3 = await T.until(() => T.q('.phead input.input'), 3000);
  T.type(inp3, 'thrown away'); await T.sleep(60); T.key('Escape', {}, inp3); await T.sleep(400);
  out.push(T.ok('Esc cancels a rename', !!T.pgroup(nm) && !T.pgroup('thrown away')));
  await T.menu(T.pgroup(nm), 'Rename project');
  const inp4 = await T.until(() => T.q('.phead input.input'), 3000);
  T.type(inp4, 'Inner'); await T.sleep(60); T.key('Enter', {}, inp4);
  await T.until(() => T.pgroup('Inner'), 4000);
  // archive
  out.push(T.ok('archive from the menu', await T.menu(T.pgroup('Inner'), 'Archive project')));
  await T.until(() => !T.pgroup('Inner'), 5000);
  out.push(T.ok('archived project leaves the list', !T.pgroup('Inner') && /archived/.test(T.toast()), T.toast()));
  out.push(T.ok('archive counter shows 1', (T.q('.archive-toggle .pcount') || {}).textContent === '1'));
  T.click(T.q('.archive-toggle')); await T.sleep(250);
  out.push(T.ok('archive lists it with its chat count', T.qa('.arow').length === 1 && /Inner/.test(T.q('.arow').textContent) && /1 chats/.test(T.q('.arow').textContent), (T.q('.arow') || {}).textContent));
  out.push(T.ok('its chats and folder still exist', (await T.chats()).some(c => c.title === 'inner chat') && (await T.fs({ op: 'stat', path: T.work + '\\taken\\inner app' })).exists));
  T.key('k', { ctrlKey: true }, window); await T.until(() => T.q('.palette'), 3000);
  out.push(T.ok('archived project is not offered for a new chat', !T.qa('.pal-i').some(i => /New chat in Inner/.test(i.textContent)) && T.qa('.pal-i').some(i => /New chat in Main work/.test(i.textContent))));
  T.key('Escape', {}, T.q('.palette input')); await T.sleep(200);
  T.click(T.q('.arow .ibtn[title=Restore]'));
  out.push(T.ok('restore brings it back with its chat', !!(await T.until(() => T.pgroup('Inner') && (T.pgroup('Inner').querySelector('.pcount') || {}).textContent === '1', 5000))));
  out.push(T.ok('archive is empty again', (T.q('.archive-toggle .pcount') || {}).textContent === '0'));
  out.push(await T.stateOk('after rename and archive'));
  out.push(T.health('after rename and archive'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // REMOVE: without and with deleting the chats. The folder must never be touched.
  const out = [];
  const keepDir = T.extra + '\\keep me', binDir = T.extra + '\\bin me';
  await T.fs({ op: 'write', path: keepDir + '\\src\\index.html', text: '<h1>mine</h1>' }); await T.fs({ op: 'write', path: binDir + '\\src\\index.html', text: '<h1>mine too</h1>' });
  const pk = await T.mkproj(keepDir, 'Keeper'), pb = await T.mkproj(binDir, 'Binner');
  for (const [d, l] of [[keepDir, 'keeper'], [binDir, 'binner']]) for (let i = 0; i < 3; i++) { const r = await T.run({ prompt: `${l} chat ${i}`, cwd: i === 2 ? d + '\\src' : d }); if (!r.ok || r.exit.code !== 0) out.push(T.ok('setup run', false, T.j(r, 200))); }
  const other = await T.run({ prompt: 'unrelated chat', cwd: T.work });
  const s0 = await T.sess();
  await T.until(() => T.pgroup('Keeper') && T.pgroup('Binner'), 5000);
  // 1. keep the chats
  await T.menu(T.pgroup('Keeper'), 'Remove from Studio');
  const m1 = await T.until(() => T.q('.modal'), 3000);
  out.push(T.ok('remove asks first and says the folder is not touched', !!m1 && /not/.test(m1.textContent) && m1.textContent.includes(keepDir) && /Also delete its 3 chats/.test(m1.textContent), m1 && m1.textContent.slice(0, 200)));
  T.click(T.text('.modal .btn', 'Cancel')); await T.sleep(250);
  out.push(T.ok('cancel changes nothing', !!T.pgroup('Keeper') && (await T.sess()).length === s0.length));
  await T.menu(T.pgroup('Keeper'), 'Remove from Studio'); await T.until(() => T.q('.modal'), 3000);
  T.click(T.q('.modal .btn.danger'));
  await T.until(() => !T.q('.modal') && !T.pgroup('Keeper'), 8000);
  const s1 = await T.sess();
  out.push(T.ok('removed without deleting chats: every session file is still there', s1.length === s0.length, `${s0.length} -> ${s1.length}`));
  const c1 = await T.chats();
  out.push(T.ok('its chats moved to No project', c1.filter(c => /^keeper chat/.test(c.title)).length === 3 && c1.filter(c => /^keeper chat/.test(c.title)).every(c => c.projectId === null)));
  out.push(T.ok('they are listed under No project in the sidebar', !!(await T.until(() => T.qa('.node', T.loose()).filter(n => /keeper chat/.test(n.textContent)).length === 3, 5000))));
  // 2. delete the chats too
  await T.menu(T.pgroup('Binner'), 'Remove from Studio'); await T.until(() => T.q('.modal'), 3000);
  T.click(T.q('.modal .toggle-row')); await T.sleep(150);
  out.push(T.ok('the switch for deleting chats turns on', !!T.q('.modal .toggle.on')));
  const named = T.qa('.modal .confirm-list li').map(li => li.textContent).sort();
  out.push(T.ok('the question then lists each chat that goes, by name', T.j(named) === T.j(['binner chat 0', 'binner chat 1', 'binner chat 2']), T.j(named)));
  out.push(T.ok('and still says the folder itself is not touched', T.q('.modal').textContent.includes(binDir) && /are not touched/.test(T.q('.modal').textContent)));
  T.click(T.q('.modal .btn.danger'));
  await T.until(() => !T.q('.modal') && !T.pgroup('Binner'), 8000);
  const s2 = await T.sess(), c2 = await T.chats();
  out.push(T.ok('removed with chats: exactly its 3 sessions left zot-home\\sessions', s2.length === s0.length - 3 && !c2.some(c => /^binner chat/.test(c.title)), `${s0.length} -> ${s2.length}`));
  out.push(T.ok('chats of other projects were not touched', c2.some(c => c.title === 'unrelated chat') && c2.filter(c => /^keeper chat/.test(c.title)).length === 3 && c2.some(c => c.title === 'inner chat')));
  const bin = await T.fs({ op: 'ls', path: T.info.userData + '\\test-recycle-bin' });
  out.push(T.ok('the deleted chats went to the recycle bin (test stand-in), not into nothing', (bin.items || []).length === 3, T.j(bin)));
  for (const d of [keepDir, binDir]) { const l = await T.fs({ op: 'ls', path: d, deep: true }); out.push(T.ok('project folder is complete: ' + d.split('\\').pop(), l.ok && l.items.includes('src/index.html'), T.j(l.items))); }
  out.push(T.ok('file content untouched', (await T.fs({ op: 'read', path: binDir + '\\src\\index.html' })).text === '<h1>mine too</h1>'));
  const again = await T.inv('projects:remove', { id: pb.id, trashChats: true });
  out.push(T.ok('removing a project twice is refused politely', again.ok === false && /no longer exists/.test(again.error)));
  // 3. a project with a running task cannot be removed
  const pr = await T.mkproj(T.extra + '\\busy', 'Busy');
  const run = T.run({ prompt: '[stream:2500:busy]', cwd: T.extra + '\\busy' });
  await T.sleep(600);
  const refuse = await T.inv('projects:remove', { id: pr.id, trashChats: true });
  out.push(T.ok('a project that is working cannot be removed', refuse.ok === false && /still running/.test(refuse.error), T.j(refuse)));
  await run;
  const okNow = await T.inv('projects:remove', { id: pr.id, trashChats: true });
  out.push(T.ok('after it finished it can', okNow.ok && okNow.trashed === 1, T.j(okNow)));
  out.push(T.ok('the folder of the removed project still exists', (await T.fs({ op: 'stat', path: T.extra + '\\busy' })).exists));
  void pk; void other;
  out.push(await T.stateOk('after removals'));
  out.push(T.health('after removals'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // FOLDER DISAPPEARS while the app runs.
  const out = [];
  const dir = T.extra + '\\will vanish';
  const p = await T.mkproj(dir, 'Vanisher');
  await T.until(() => T.pgroup('Vanisher'), 5000);
  out.push(T.ok('new chat in the project', await T.newChat('Vanisher')));
  out.push(T.ok('first answer arrives', await T.ask('before the folder vanished', /Fake answer to: before the folder vanished/)));
  await T.until(() => T.node('before the folder vanished', T.pgroup('Vanisher')), 5000);
  const r = await T.fs({ op: 'rename', from: dir, to: dir + ' (renamed)' });
  out.push(T.ok('folder renamed on disk', r.ok, T.j(r)));
  const t0 = Date.now();
  const warn = await T.until(() => T.pgroup('Vanisher') && T.pgroup('Vanisher').querySelector('.phead .warn-t'), 12000);
  out.push(T.ok('the project is marked as missing without a restart', !!warn, `${Date.now() - t0} ms`));
  out.push(T.ok('the sidebar says what happened', /moved or deleted/.test(T.pgroup('Vanisher').textContent)));
  out.push(T.ok('its chat is still listed and readable', !!T.node('before the folder vanished', T.pgroup('Vanisher')) && /Fake answer to: before the folder vanished/.test(T.threadText())));
  const sBefore = (await T.sess()).length;
  await T.send('after the folder vanished');
  const card = await T.until(() => T.q('.err-card'), 6000);
  out.push(T.ok('sending in the old chat is refused politely', !!card && /moved or deleted/.test(card.textContent) && !/ENOENT|spawn|Error:/.test(card.textContent), card && card.textContent.slice(0, 200)));
  out.push(T.ok('the message is marked as not delivered and can be edited', !!T.q('.umsg.failed') && /Edit and send again/.test(T.q('.umsg.failed').textContent)));
  out.push(T.ok('composer still works', !T.q('.composer textarea').disabled && !T.running()));
  await T.newChat('Vanisher');
  await T.send('a new chat in the missing folder');
  await T.sleep(500);
  out.push(T.ok('a new chat is refused with a clear message, the text is kept', /moved or deleted/.test(T.toast()) && T.q('.composer textarea').value === 'a new chat in the missing folder' && !T.running(), T.toast()));
  out.push(T.ok('nothing was started and nothing was written', (await T.inv('run:list')).runs.length === 0 && (await T.sess()).length === sBefore));
  out.push(T.health('folder missing'));
  await T.fs({ op: 'rename', from: dir + ' (renamed)', to: dir });
  const back = await T.until(() => T.pgroup('Vanisher') && !T.pgroup('Vanisher').querySelector('.phead .warn-t'), 12000);
  out.push(T.ok('when the folder is back the warning goes away', !!back));
  out.push(T.ok('and the kept text can be sent', await T.ask('a new chat in the missing folder', /Fake answer to: a new chat in the missing folder/)));
  // deleted for good
  await T.fs({ op: 'rm', path: dir });
  out.push(T.ok('deleted folder: marked missing again', !!(await T.until(() => T.pgroup('Vanisher') && T.pgroup('Vanisher').querySelector('.phead .warn-t'), 12000))));
  const rm = await T.inv('projects:remove', { id: p.id, trashChats: false });
  out.push(T.ok('a project without a folder can still be removed', rm.ok));
  await T.until(() => !T.pgroup('Vanisher'), 5000);
  out.push(T.ok('the view falls back to a new chat, no dead screen', !!(await T.until(() => T.q('.newchat') || T.q('.thread'), 4000)) && !T.q('.crash')));
  out.push(await T.stateOk('after the folder vanished'));
  out.push(T.health('after missing folder'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // PATH WITH SPACES AND UNICODE, READ-ONLY FOLDER.
  const out = [];
  const dir = T.extra + '\\Müller & Söhne GmbH\\Čaj (2026) 日本 🚀';
  const p = await T.mkproj(dir, 'Unicode path');
  out.push(T.ok('project on a path with spaces, umlauts, brackets, kanji and emoji', !!p && p.path === dir, p && p.path));
  await T.until(() => T.pgroup('Unicode path'), 5000);
  await T.newChat('Unicode path');
  out.push(T.ok('zot runs there and gets the exact folder', await T.ask('where [args]', /ARGS and PROMPT/) && T.threadText().includes(JSON.stringify(dir).slice(1, -1)), T.threadText().slice(0, 300)));
  out.push(T.ok('the tool writes into it', await T.ask('write [tools]', /Fake answer to: write/) && (await T.fs({ op: 'stat', path: dir + '\\fake-output.txt' })).exists));
  const c = (await T.chats()).filter(x => x.projectId === p.id);
  out.push(T.ok('one chat, saved under that project', c.length === 1 && c[0].cwd === dir, T.j(c.map(x => x.cwd))));
  out.push(T.ok('title bar of the project shows the full path on hover', T.pgroup('Unicode path').querySelector('.phead').title === dir));
  const ro = T.extra + '\\read only';
  await T.fs({ op: 'write', path: ro + '\\existing.txt', text: 'old' });
  const deny = await T.fs({ op: 'deny', path: ro });
  try {
    const probe = await T.fs({ op: 'write', path: ro + '\\probe.txt', text: 'x' });
    out.push(T.ok('the folder really is read-only', deny.ok && probe.ok === false, T.j([deny, probe])));
    const pr = await T.mkproj(ro, 'Read only');
    out.push(T.ok('a read-only folder can be a project', !!pr));
    await T.until(() => T.pgroup('Read only'), 5000);
    await T.newChat('Read only');
    out.push(T.ok('a run in it still answers', await T.ask('try to write [tools]', /Fake answer to: try to write/)));
    out.push(T.ok('no crash, no stuck run', !T.q('.crash') && !T.running() && (await T.inv('run:list')).runs.length === 0));
    const nf = await T.inv('projects:create', { mode: 'new', parentDir: ro, name: 'child', github: 'none', git: false });
    out.push(T.ok('creating a new project folder inside it fails with a plain message', nf.ok === false && /Could not create the folder/.test(nf.error), T.j(nf)));
    out.push(T.health('read-only project'));
  } finally { const al = await T.fs({ op: 'allow', path: ro }); out.push(T.ok('read-only test folder unlocked again', al.ok, T.j(al))); }
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // FORTY PROJECTS.
  const out = [];
  const t0 = performance.now();
  for (let i = 0; i < 40; i++) { const r = await T.inv('projects:create', { mode: 'new', parentDir: T.extra, name: `Kunde ${String(i).padStart(2, '0')} ${i % 3 ? 'Zürich' : 'a very long customer name that will not fit in the sidebar at all'}`, github: 'none', git: false }); if (!r.ok) out.push(T.ok('create ' + i, false, r.error)); }
  const made = Math.round(performance.now() - t0);
  const ok = await T.until(() => T.qa('.side .pgroup .phead .pname').filter(n => /^Kunde /.test(n.textContent)).length === 40, 10000);
  out.push(T.ok('40 more projects are all listed', !!ok, T.qa('.pname').length + ` (created in ${made} ms)`));
  const lag = await T.lag(async () => { await T.inv('projects:list'); await T.inv('chats:list'); T.click(T.q('.side-mode button:nth-child(2)')); await T.sleep(200); T.click(T.q('.side-mode button:nth-child(1)')); await T.sleep(200); });
  out.push(T.ok('lists and view switch stay responsive with 45+ projects', lag.frozen < 400, T.j(lag)));
  const list = T.q('.side-list');
  out.push(T.ok('sidebar scrolls instead of growing', list.scrollHeight > list.clientHeight && T.onScreen('.side-foot')));
  out.push(T.ok('long names are cut, not wrapped or overflowing', T.qa('.side .phead').every(h => h.getBoundingClientRect().right <= T.q('.side').getBoundingClientRect().right + 1 && h.getBoundingClientRect().height < 40)));
  const last = T.pgroup('Kunde 39 a very long customer name that will not fit in the sidebar at all');
  last.querySelector('.phead').scrollIntoView(); T.click(last.querySelector('.phead')); await T.sleep(300);
  out.push(T.ok('the last one can be opened', last.classList.contains('cur') && /Kunde 39/.test((T.q('.newchat h1') || {}).textContent), (T.q('.newchat h1') || {}).textContent));
  T.click(T.q('.nc-chip')); const pop = await T.until(() => T.q('.pop'), 3000);
  out.push(T.ok('project picker with 45+ entries fits on screen and scrolls', !!pop && pop.getBoundingClientRect().bottom <= innerHeight && pop.getBoundingClientRect().top >= 0 && T.qa('.pop .mi').length >= 42, pop && T.j(pop.getBoundingClientRect())));
  T.key('Escape', {}, document.body); await T.sleep(200);
  out.push(T.ok('ids are unique', new Set((await T.projects()).map(p => p.id)).size === (await T.projects()).length));
  out.push(await T.stateOk('with 45+ projects'));
  out.push(T.health('40 projects'));
  return out.join('\n');
})()
// ---
'size:900x560'
// ---
(async () => { if (window.__stop) return 'SKIPPED'; await T.sleep(300); return T.health('40 projects at 900x560'); })()
// ---
'size:1440x900'
// ---
(async () => { if (window.__stop) return 'SKIPPED'; window.__before = null; sessionStorage.setItem('b1.before', JSON.stringify({ projects: (await T.projects()).map(p => [p.id, p.name, p.path, p.archived]), chats: (await T.chats()).map(c => [c.key, c.title, c.projectId]).sort() })); return 'saved the expected state'; })()
// ---
'reload'
// ---
(async () => {
  await T.boot();
  const out = [T.health('after reload')];
  const want = JSON.parse(sessionStorage.getItem('b1.before') || 'null');
  if (!want) return T.ok('state before reload was recorded', false);
  const got = { projects: (await T.projects()).map(p => [p.id, p.name, p.path, p.archived]), chats: (await T.chats()).map(c => [c.key, c.title, c.projectId]).sort() };
  out.push(T.ok(`all ${want.projects.length} projects are the same after a reload`, T.j(got.projects, 1e6) === T.j(want.projects, 1e6)));
  out.push(T.ok(`all ${want.chats.length} chats are the same after a reload`, T.j(got.chats, 1e6) === T.j(want.chats, 1e6)));
  const shown = () => T.qa('.side .pgroup').filter(g => !g.querySelector('.pmark.loose')).length;
  out.push(T.ok('sidebar shows them', !!(await T.until(() => shown() === want.projects.filter(p => !p[3]).length, 8000)), shown()));
  out.push(T.ok('the project that was open is open again', /Kunde 39/.test((T.q('.newchat h1') || {}).textContent), (T.q('.newchat h1') || {}).textContent));
  out.push(await T.stateOk('after reload'));
  out.push(T.ok('nothing is running', (await T.inv('run:list')).runs.length === 0));
  return out.join('\n') + '\n' + T.sum();
})()
