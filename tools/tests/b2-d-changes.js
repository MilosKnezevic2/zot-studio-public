// b2-d-changes: the Changes panel through the real window.
// Selection survives a refresh, arrow keys, filter, folder groups, the list/diff divider persists across a reload,
// diffs for every file kind, "Write with zot" (success, [fail], typing cancels, double click = one call), the commit
// box after success and after failure (the message is kept), commit message edge cases from the UI, and the
// protected-branch push confirmation on and off (cfg:studioSet).
// Fixture: team. Run: tools\tests\b2-bg.bat b2-d-changes
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.assertLocal(T.work);
  await T.openProject();
  const W = T.work;
  for (let k = 0; k < 6; k++) await T.write(W + '\\pages\\p' + k + '.html', '<p>' + k + '</p>\n');
  await T.write(W + '\\src\\app.js', 'line 1\nline 2 CHANGED\n' + Array.from({ length: 18 }, (_, i) => 'line ' + (i + 3)).join('\n') + '\n');
  await T.fs({ op: 'rm', path: W + '\\docs\\notes.txt' });
  await T.writeB64(W + '\\img\\pic.bin', btoa('\0\x01\x02binary\0'));
  await T.write(W + '\\empty.txt', '');
  await T.write(W + '\\space name \u00fc.txt', 'unicode name\n');
  await T.git(W, 'mv', 'src/style.css', 'src/theme.css');
  await T.refresh();
  await T.openPanel('changes');
  await T.until(() => T.qa('.panel .fl').length === 12, 8000);
  T.ok('12 changed files listed', T.qa('.panel .fl').length === 12, T.qa('.panel .fl').map(b => b.title).join(' | '));
  T.ok('more than 8 files: grouped by folder', T.qa('.panel .fl-dir').length >= 4, T.qa('.panel .fl-dir').length);
  // diffs for every kind
  const pick = async (re) => { const b = T.qa('.panel .fl').find(x => re.test(x.title)); T.click(b); await T.until(() => T.q('.diff-head .diff-path') && re.test(T.q('.diff-head .diff-path').textContent) && !T.q('.diff-wrap .spin'), 6000); await T.sleep(150); return T.q('.diff-wrap').textContent; };
  let t = await pick(/app\.js/);
  T.ok('modified file: the changed line is shown as removed and added', T.qa('.diff .dl.add').some(r => /line 2 CHANGED/.test(r.textContent)) && T.qa('.diff .dl.del').some(r => /line 2$/.test(r.textContent.trim())), t.slice(0, 200));
  t = await pick(/notes\.txt/);
  T.ok('deleted file: says so', /This file was deleted/.test(T.q('.panel').textContent));
  t = await pick(/pic\.bin/);
  T.ok('binary file: no text preview', /Binary file/.test(t), t.slice(0, 100));
  t = await pick(/empty\.txt/);
  T.ok('empty new file: says empty', /empty/i.test(t), t.slice(0, 100));
  t = await pick(/theme\.css/);
  T.ok('renamed file: says renamed from', /Renamed from/.test(T.q('.panel').textContent) && /style\.css/.test(T.q('.panel').textContent));
  t = await pick(/space name/);
  T.ok('unicode name with a space: diff shows the line', /unicode name/.test(t));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // selection survives a refresh; arrows move it; filter narrows; groups collapse
  const sel = () => (T.q('.panel .fl.on') || {}).title || '';
  T.click(T.qa('.panel .fl').find(x => /p3\.html/.test(x.title)));
  await T.sleep(200);
  await T.write(T.work + '\\pages\\p0.html', '<p>0 changed again</p>\n');
  await T.refresh();
  await T.sleep(800);
  T.ok('the selected file stays selected after a refresh', /p3\.html/.test(sel()), sel());
  T.q('.flist').focus();
  T.key('ArrowDown', {}, T.q('.flist'));
  await T.sleep(150);
  T.ok('ArrowDown selects the next file', /p4\.html/.test(sel()), sel());
  T.key('ArrowUp', {}, T.q('.flist'));
  await T.sleep(120);
  T.key('ArrowUp', {}, T.q('.flist'));
  await T.sleep(150);
  T.ok('ArrowUp twice goes back two', /p2\.html/.test(sel()), sel());
  // key repeat: 6 presses, 35 ms apart (a held-down arrow key)
  for (let k = 0; k < 6; k++) { T.key('ArrowDown', {}, T.q('.flist')); await T.sleep(35); }
  await T.sleep(150);
  T.ok('a held-down arrow key moves one file per repeat', /theme\.css|p5\.html|space name|empty|pic\.bin|notes|app\.js/.test(sel()) && !/p2\.html|p3\.html/.test(sel()), sel());
  T.type(T.q('.chg-tools input'), 'theme');
  await T.sleep(200);
  T.ok('the filter narrows the list', T.qa('.panel .fl').length === 1 && /1 of 12/.test(T.q('.chg-tools').textContent), T.qa('.panel .fl').length);
  T.key('Escape', {}, T.q('.chg-tools input'));
  await T.sleep(150);
  T.ok('Escape clears the filter', T.q('.chg-tools input').value === '' && T.qa('.panel .fl').length === 12);
  const dir = T.qa('.panel .fl-dir').find(d => /pages/.test(d.title));
  T.click(dir);
  await T.sleep(150);
  T.ok('a folder group collapses', !T.qa('.panel .fl').some(x => /pages\//.test(x.title)), T.qa('.panel .fl').length);
  T.click(dir);
  await T.sleep(150);
  T.ok('and opens again', T.qa('.panel .fl').filter(x => /pages\//.test(x.title)).length === 6);
  // the divider between list and diff: drag, then reload, the height stays
  const list = T.q('.flist');
  const h0 = T.h(list);
  await T.drag(T.q('.panel .rz, .panel [aria-label="Resize the file list"]'), 0, 60);
  await T.sleep(200);
  const h1 = T.h(T.q('.flist'));
  T.ok('the divider moves the list edge', Math.abs(h1 - h0) >= 30, h0 + ' -> ' + h1);
  window.__h1 = h1;
  sessionStorage.setItem('b2.h1', String(h1));
  sessionStorage.setItem('b2.n', String(T.n)); sessionStorage.setItem('b2.f', String(T.fails));
  return '';
}))()
// ---
'reload'
// ---
(async () => T.guard(async () => {
  T.n = +sessionStorage.getItem('b2.n') || 0; T.fails = +sessionStorage.getItem('b2.f') || 0;
  await T.boot();
  await T.until(() => T.q('.sbar .sb-branch'), 10000);
  if (!T.q('.sbar .sb-branch')) { T.click(T.pgroup('b2 team site').querySelector('.phead')); await T.until(() => T.q('.sbar .sb-branch'), 8000); }
  await T.openPanel('changes');
  await T.until(() => T.qa('.panel .fl').length === 12, 8000);
  const h1 = +sessionStorage.getItem('b2.h1');
  const h2 = T.h(T.q('.flist'));
  T.ok('the divider position survives a reload', Math.abs(h2 - h1) <= 2, h1 + ' -> ' + h2);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Write with zot: success fills the box; typing cancels a running one; a double click makes one call; [fail] is shown
  const calls = async () => (((await T.read(T.info.zotHome + '\\b2-commitmsg-calls.txt')) || '').split('\n').filter(Boolean).length);
  const n0 = await calls();
  const ta = () => T.q('.commit textarea');
  T.type(ta(), '');
  const link = () => T.qa('.commit .link').find(b => /Write with zot/.test(b.textContent));
  T.click(link());
  await T.until(() => /update files/.test(ta().value), 15000);
  T.ok('Write with zot fills the message', /^test: update files/.test(ta().value), ta().value);
  T.ok('one zot call', (await calls()) === n0 + 1, (await calls()) - n0);
  // slow message + typing cancels
  // the scripted zot only sees tracked changes (git diff HEAD), so the switch goes into a tracked file
  await T.write(T.work + '\\README.md', '# Team site\n[slowmsg:4000]\n');
  await T.refresh();
  T.type(ta(), '');
  T.click(link());
  await T.until(() => /type to cancel/.test(T.q('.commit').textContent), 4000);
  T.ok('while zot writes, the box says typing cancels', /type to cancel/.test(T.q('.commit').textContent));
  T.type(ta(), 'My own words');
  await T.sleep(5000);
  T.ok('my typed text wins: the late answer does not overwrite it', ta().value === 'My own words', ta().value);
  // double click: one call
  const n1 = await calls();
  T.type(ta(), '');
  link().click(); link() && link().click();
  await T.sleep(5200);
  T.ok('a double click makes one zot call', (await calls()) === n1 + 1, (await calls()) - n1);
  // [fail]
  await T.write(T.work + '\\README.md', '# Team site\n[fail]\n');
  await T.refresh();
  T.type(ta(), '');
  T.click(link());
  await T.until(() => /zot could not write the message/.test(T.q('.commit').textContent), 15000);
  T.ok('a failed zot call is shown plainly and the box stays usable', /zot could not write the message/.test(T.q('.commit').textContent) && !ta().disabled);
  await T.write(T.work + '\\README.md', '# Team site\n');
  T.type(ta(), 'typing clears the zot error');
  await T.sleep(150);
  T.ok('typing clears the zot error', !/zot could not write the message/.test(T.q('.commit').textContent));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // commit box: a failure keeps the message; a success clears it. Messages from the UI: spaces only, leading dash,
  // multi-line unicode, 5000 characters.
  const ta = () => T.q('.commit textarea');
  await T.refresh();
  T.type(ta(), '   ');
  await T.sleep(100);
  T.ok('a message of spaces only cannot be committed', T.gbtn('Commit', T.q('.commit')).disabled);
  // failure: index.lock -> plain error, message kept
  await T.write(T.work + '\\.git\\index.lock', '');
  T.type(ta(), '-m --amend leading dash stays text\n\nZeile zwei: \u00e4\u00f6\u00fc \u65e5\u672c \ud83d\ude80');
  await T.act(T.gbtn('Commit', T.q('.commit')));
  await T.until(() => T.err(), 8000);
  T.ok('a failed commit shows why', /another git program/i.test(T.err()), T.err());
  T.ok('and keeps my message', ta().value.startsWith('-m --amend'), ta().value.slice(0, 40));
  await T.fs({ op: 'rm', path: T.work + '\\.git\\index.lock' });
  T.click(T.q('.gx-err .ibtn'));
  await T.act(T.gbtn('Commit', T.q('.commit')));
  const msg = await T.git(T.work, 'log', '-1', '--format=%B');
  T.ok('the leading-dash multi-line unicode message is stored exactly as text', msg.trim() === '-m --amend leading dash stays text\n\nZeile zwei: \u00e4\u00f6\u00fc \u65e5\u672c \ud83d\ude80', JSON.stringify(msg));
  T.ok('the author is me, not changed by the message', (await T.git(T.work, 'log', '-1', '--format=%an')) === 'Me Myself');
  await T.until(() => /Nothing to commit/.test(T.q('.panel').textContent), 6000);
  T.ok('after a success the panel says Nothing to commit', /Nothing to commit/.test(T.q('.panel').textContent));
  // 5000 characters
  await T.write(T.work + '\\long.txt', 'long\n');
  await T.refresh();
  await T.until(() => T.q('.commit textarea'), 6000);
  T.ok('after a success the message box is empty', ta().value === '', ta().value.slice(0, 40));
  const long = 'L'.repeat(5000);
  T.type(ta(), long);
  await T.act(T.gbtn('Commit', T.q('.commit')));
  T.ok('a 5000-character message is committed whole', (await T.git(T.work, 'log', '-1', '--format=%s')).length === 5000);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // protected-branch push confirmation: on (default) asks, off pushes straight away
  const set = (v) => T.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': v } });
  await set(true);
  await T.sleep(400);
  await T.write(T.work + '\\push-me.txt', 'p\n');
  await T.refresh();
  await T.until(() => T.q('.commit textarea'), 6000);
  T.type(T.q('.commit textarea'), 'push with confirmation');
  await T.assertLocal(T.work);
  T.click(T.gbtn('Commit & push', T.q('.commit')));
  await T.until(() => T.modal(), 3000);
  T.ok('on main, Commit & push asks first (setting on)', T.modal() && /protected branch/.test(T.modal().textContent), T.modal() && T.modal().textContent.slice(0, 120));
  T.click(T.modalBtn('Cancel'));
  await T.sleep(300);
  T.ok('cancel: nothing committed, nothing pushed', (await T.git(T.work, 'log', '-1', '--format=%s')) !== 'push with confirmation' && (await T.info2()).files.length === 1);
  await set(false);
  await T.sleep(500);
  await T.assertLocal(T.work);
  await T.act(T.gbtn('Commit & push', T.q('.commit')));
  T.ok('setting off: no dialog, committed and pushed', !T.modal() && (await T.git(T.origin, 'log', '-1', '--format=%s', 'main')) === 'push with confirmation', T.err());
  await set(true);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  T.health2('end of b2-d-changes');
  return T.sum();
}))()
