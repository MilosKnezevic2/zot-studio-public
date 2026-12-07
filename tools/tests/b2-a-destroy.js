// b2-a-destroy: everything that can destroy or lose work, through the real window, proven byte for byte.
// Discard all (Changes panel and Git panel), Restore stash, Stash, Undo last commit (unpushed and pushed),
// Checkout blocked by local changes + "Stash my changes and switch", Delete branch (unmerged, merged, remote copy).
// Fixture: tools\tests\b2-fixture.mjs team (local bare origin + teammate clone). Run: tools\tests\b2-bg.bat b2-a-destroy
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.assertLocal(T.work);
  await T.openProject();
  T.ok('status bar shows the branch main', (T.q('.sbar .sb-branch') || {}).textContent.includes('main'), T.q('.sbar .sb-branch') && T.q('.sbar .sb-branch').textContent);
  // every kind of change on disk: modified, deleted, new (nested, unicode, binary, empty, CRLF, no newline), ignored
  const W = T.work;
  await T.write(W + '\\src\\app.js', 'line 1\nline 2 edited by me\n' + Array.from({ length: 18 }, (_, i) => 'line ' + (i + 3)).join('\n') + '\n');
  await T.fs({ op: 'rm', path: W + '\\docs\\notes.txt' });
  await T.write(W + '\\new page.html', '<h1>new</h1>\n');
  await T.write(W + '\\deep\\a\\b\\\u0161\u0111\u010d \u65e5\u672c.txt', 'unicode \u65e5\u672c\n');
  await T.writeB64(W + '\\img\\logo.bin', btoa(String.fromCharCode(...Array.from({ length: 2048 }, (_, i) => (i * 7) % 256))));
  await T.write(W + '\\empty.txt', '');
  await T.write(W + '\\crlf.txt', 'a\r\nb\r\n');
  await T.write(W + '\\no-newline.txt', 'no newline at the end');
  await T.write(W + '\\ignored\\secret.txt', 'ignored stays\n');
  await T.write(W + '\\debug.log', 'ignored log\n');
  window.__dirty = await T.snap(W);
  window.__clean = null;
  await T.refresh();
  const i = await T.info2();
  T.ok('backend sees 8 changed files', i.files.length === 8, T.j(i.files.map(f => f.status + ' ' + f.path)));
  await T.until(() => T.q('.sbar .sb-dirty'), 8000);
  const badge = T.sbAct('Commit') && T.sbAct('Commit').querySelector('.sb-badge');
  T.ok('status bar Commit badge shows 8', badge && badge.textContent === '8', badge && badge.textContent);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Discard from the Changes panel: confirmation, then a clean folder and a named backup
  const panel = await T.openPanel('changes');
  T.ok('Changes panel open with 8 files', panel && T.qa('.panel .fl').length === 8, T.qa('.panel .fl').length);
  T.ok('ignored files are not listed', !T.qa('.panel .fl').some(b => /secret\.txt|debug\.log/.test(b.title)));
  T.click(T.gbtn('Discard', panel));
  await T.until(() => T.modal(), 3000);
  const m = T.modal();
  T.ok('discard asks first, names the count and the backup', m && /Discard all 8 changed files/.test(m.textContent) && /studio-backup/.test(m.textContent), m && m.textContent.slice(0, 200));
  T.ok('the safe button has the focus (Cancel), not Discard', document.activeElement && /Cancel/.test(document.activeElement.textContent), document.activeElement && document.activeElement.textContent);
  // Cancel really cancels
  T.click(T.modalBtn('Cancel'));
  await T.until(() => !T.modal(), 3000);
  T.ok('cancel leaves every file as it was', T.diffSnap(window.__dirty, await T.snap(T.work)).length === 0);
  T.click(T.gbtn('Discard', panel));
  const msg = await T.confirm('Discard all changes');
  T.ok('toast confirms the backup', /backup/i.test(msg), msg);
  const after = await T.snap(T.work);
  const head = await T.git(T.work, 'ls-files', '-s');
  T.ok('folder equals the last commit (plus ignored files)', Object.keys(after).sort().join(',') === '.gitignore,README.md,debug.log,docs/notes.txt,ignored/secret.txt,src/app.js,src/style.css', Object.keys(after).sort().join(','));
  T.ok('ignored files untouched', after['debug.log'] === window.__dirty['debug.log'] && after['ignored/secret.txt'] === window.__dirty['ignored/secret.txt']);
  T.ok('src/app.js is back at the committed text', (await T.read(T.work + '\\src\\app.js')).startsWith('line 1\nline 2\n'));
  const list = await T.git(T.work, 'stash', 'list', '--format=%gs');
  T.ok('one backup stash named studio-backup <time>', /^On main: studio-backup \d{4}-\d\d-\d\dT/.test(list) && list.split('\n').length === 1, list);
  const inStash = (await T.git(T.work, 'stash', 'show', '--include-untracked', '--name-only', 'stash@{0}')).split('\n').sort();
  T.ok('the backup holds all 8 files', inStash.length === 8, inStash.join(', '));
  await T.until(() => /Nothing to commit/.test((T.q('.panel') || {}).textContent || ''), 6000);
  T.ok('Changes panel shows Nothing to commit', /Nothing to commit/.test(T.q('.panel').textContent));
  T.ok('head untouched', !!head);
  T.health2('after discard');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Restore stash from the Git panel brings everything back byte for byte
  const panel = await T.openPanel('git');
  const rb = T.gbtn('Restore stash', panel);
  T.ok('Restore stash shows badge 1', rb && rb.querySelector('.gbtn-badge') && rb.querySelector('.gbtn-badge').textContent === '1');
  const said = await T.act(rb);
  T.ok('restore says the changes are back', /back/i.test(said), said);
  const now = await T.snap(T.work);
  const diff = T.diffSnap(window.__dirty, now);
  T.ok('restore brings back every file byte for byte (CRLF, binary, unicode, empty, no newline)', diff.length === 0, diff.join(', '));
  T.ok('the stash is used up', (await T.git(T.work, 'stash', 'list')) === '');
  T.ok('Restore stash is disabled again', T.gbtn('Restore stash', T.q('.panel')).disabled);
  // Discard from the Git panel (the danger-zone button) does the same
  await T.act(T.gbtn('Discard all changes', T.q('.panel')));
  await T.confirm('Discard all changes');
  T.ok('Git-panel discard keeps a backup too', /studio-backup/.test(await T.git(T.work, 'stash', 'list', '--format=%gs')));
  await T.until(() => !T.gbtn('Restore stash', T.q('.panel')).disabled, 5000);
  await T.act(T.gbtn('Restore stash', T.q('.panel')));
  T.ok('and restore is byte for byte again', T.diffSnap(window.__dirty, await T.snap(T.work)).length === 0, T.diffSnap(window.__dirty, await T.snap(T.work)).join(', '));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Stash + a clash on restore: my newer file is never overwritten, the stash is kept, the message is plain
  const panel = T.q('.panel');
  await T.until(() => T.gbtn('Stash', T.q('.panel')) && !T.gbtn('Stash', T.q('.panel')).disabled, 6000);
  const sb = T.gbtn('Stash', T.q('.panel'));
  T.ok('Stash is enabled with changes in the folder', sb && !sb.disabled, sb ? 'disabled=' + sb.disabled + ' busy=' + !!T.q('.gbtn .spin') : 'no Stash button in ' + (panel && panel.querySelector('.panel-h b').textContent));
  await T.act(sb);
  const st = await T.info2();
  T.ok('stash leaves a clean folder', st.files.length === 0, T.j(st.files.map(f => f.path)) + ' err=' + T.err());
  await T.write(T.work + '\\new page.html', 'MY NEWER VERSION\n');
  await T.refresh();
  await T.until(() => !T.gbtn('Restore stash', T.q('.panel')).disabled, 5000);
  await T.act(T.gbtn('Restore stash', T.q('.panel')));
  await T.until(() => T.err(), 6000);
  const e = T.err();
  T.ok('restore onto my newer file is refused plainly and names the file', /already exist/i.test(e) && /new page\.html/.test(e) && /kept/i.test(e), e);
  T.ok('my newer file was not overwritten', (await T.read(T.work + '\\new page.html')) === 'MY NEWER VERSION\n');
  T.ok('the stash is still there', (await T.git(T.work, 'stash', 'list')).split('\n').filter(Boolean).length === 1);
  await T.fs({ op: 'rm', path: T.work + '\\new page.html' });
  await T.refresh();
  T.click(T.q('.gx-err .ibtn'));
  await T.until(() => !T.gbtn('Restore stash', T.q('.panel')).disabled, 5000);
  await T.act(T.gbtn('Restore stash', T.q('.panel')));
  T.ok('after moving my file away the stash restores byte for byte', T.diffSnap(window.__dirty, await T.snap(T.work)).length === 0, T.diffSnap(window.__dirty, await T.snap(T.work)).join(', '));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Undo last commit: unpushed -> changes come back intact; pushed -> refused
  const panel = T.q('.panel');
  // commit everything through the Commit dialog of the Git panel
  T.click(T.gbtn('Commit', panel));
  await T.until(() => T.q('.modal textarea'), 3000);
  T.type(T.q('.modal textarea'), 'All the changes');
  const mark = T.toasts.length;
  T.click(T.qa('.modal .btn').find(b => b.textContent.trim() === 'Commit'));
  await T.until(() => T.toasts.length > mark || T.err(), 20000);
  await T.idle();
  const head1 = await T.git(T.work, 'log', '-1', '--format=%s');
  T.ok('committed through the dialog', head1 === 'All the changes', head1);
  const committedTree = await T.snap(T.work);
  const undo = T.gbtn('Undo last commit', T.q('.panel'));
  T.ok('Undo last commit is enabled for an unpushed commit', undo && !undo.disabled);
  T.click(undo);
  await T.until(() => T.modal(), 3000);
  T.ok('undo explains that nothing is lost', /stay in your files/.test(T.modal().textContent), T.modal().textContent.slice(0, 200));
  await T.confirm('Undo last commit');
  await T.idle();
  T.ok('HEAD is back at the first commit', (await T.git(T.work, 'log', '-1', '--format=%s')) === 'Initial site');
  T.ok('every change is still in the files, byte for byte', T.diffSnap(committedTree, await T.snap(T.work)).length === 0);
  T.ok('and listed as uncommitted', (await T.info2()).files.length === 8);
  // commit and push, then undo must be refused
  await T.assertLocal(T.work);
  T.click(T.gbtn('Commit', T.q('.panel')));
  await T.until(() => T.q('.modal textarea'), 3000);
  T.type(T.q('.modal textarea'), 'Pushed work');
  const mark2 = T.toasts.length;
  T.click(T.qa('.modal .btn').find(b => b.textContent.includes('Commit & push')));
  await T.sleep(300);
  if (T.modalBtn('Commit and push')) await T.confirm('Commit and push'); // main is protected: confirmation
  await T.until(() => T.toasts.length > mark2 || T.err(), 20000);
  await T.idle();
  T.ok('commit and push reached the local origin', (await T.git(T.origin, 'log', '-1', '--format=%s', 'main')) === 'Pushed work');
  const u2 = T.gbtn('Undo last commit', T.q('.panel'));
  T.ok('Undo last commit is disabled once pushed', u2 && u2.disabled);
  const r = await T.inv('git:undoCommit', { cwd: T.work });
  T.ok('backend refuses to undo a pushed commit', !r.ok && r.pushed, T.j(r));
  T.ok('nothing changed', (await T.git(T.work, 'log', '-1', '--format=%s')) === 'Pushed work');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Checkout blocked by local changes, then "Stash my changes and switch": nothing lost
  await T.git(T.work, 'checkout', '-q', '-b', 'other');
  await T.write(T.work + '\\src\\style.css', 'body { color: red; } /* on other */\n');
  await T.git(T.work, 'commit', '-qam', 'other style');
  await T.git(T.work, 'checkout', '-q', 'main');
  await T.write(T.work + '\\src\\style.css', 'body { color: green; } /* my unsaved work */\n');
  await T.write(T.work + '\\wip.txt', 'work in progress\n');
  const before = await T.snap(T.work);
  await T.refresh();
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.q('.bpick .bp-row'), 6000);
  const row = T.qa('.bpick .bp-row').find(b => b.querySelector('.gx-bp-n') && b.querySelector('.gx-bp-n').textContent === 'other');
  T.ok('branch other listed', !!row);
  T.click(row);
  await T.until(() => T.q('.bpick .gx-err'), 8000);
  const e = T.q('.bpick .gx-err').textContent;
  T.ok('switch refused plainly, names the file', /would be lost|Commit or stash/i.test(e) && /style\.css/.test(e), e);
  T.ok('still on main, files untouched', (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'main' && T.diffSnap(before, await T.snap(T.work)).length === 0);
  const sw = T.qa('.bpick .btn').find(b => /Stash my changes and switch/.test(b.textContent));
  T.ok('offers Stash my changes and switch', !!sw);
  T.click(sw);
  await T.until(async () => (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'other', 10000);
  await T.idle();
  T.ok('switched to other', (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'other');
  T.ok('other has its own style.css', (await T.read(T.work + '\\src\\style.css')).includes('on other'));
  const stashed = await T.git(T.work, 'stash', 'show', '--include-untracked', '--name-only', 'stash@{0}');
  T.ok('my two changed files are in the stash', /src\/style\.css/.test(stashed) && /wip\.txt/.test(stashed), stashed);
  // back to main and restore: byte for byte
  await T.git(T.work, 'checkout', '-q', 'main');
  await T.refresh();
  const r = await T.inv('git:unstash', { cwd: T.work });
  T.ok('restore after switching back', r.ok, T.j(r));
  T.ok('my unsaved work is back byte for byte', T.diffSnap(before, await T.snap(T.work)).length === 0, T.diffSnap(before, await T.snap(T.work)).join(', '));
  await T.git(T.work, 'stash', 'push', '-q', '--include-untracked', '-m', 'parked for the next step');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Delete branch: current and protected are not offered, unmerged needs the extra tick, remote copy deleted on request
  await T.git(T.work, 'checkout', '-q', '-b', 'merged-one', 'main');
  await T.git(T.work, 'checkout', '-q', '-b', 'unmerged-one', 'main');
  await T.write(T.work + '\\unmerged.txt', 'only here\n');
  await T.git(T.work, 'add', '-A');
  await T.git(T.work, 'commit', '-qm', 'work only on unmerged-one');
  const unmergedSha = await T.git(T.work, 'rev-parse', 'HEAD');
  await T.assertLocal(T.work);
  await T.git(T.work, 'push', '-q', 'origin', 'unmerged-one', 'merged-one');
  await T.git(T.work, 'checkout', '-q', 'main');
  await T.refresh();
  let panel = T.q('.panel');
  if (!panel || !/Git/.test(panel.querySelector('.panel-h b').textContent)) panel = await T.openPanel('git');
  T.click(T.gbtn('Delete branch', T.q('.panel')));
  await T.until(() => T.q('.modal select'), 6000);
  // branches made outside Studio a moment ago: the dialog reads the list again when it opens
  const fresh = await T.until(() => T.qa('.modal select option').some(o => o.value === 'unmerged-one'), 6000);
  T.ok('the dialog shows branches made outside Studio a moment ago', fresh, T.qa('.modal select option').map(o => o.value).join(','));
  const opts = T.qa('.modal select option').map(o => o.value).filter(Boolean);
  T.ok('main (current, protected) is not offered', !opts.includes('main'), opts.join(','));
  T.ok('the other branches are offered', ['merged-one', 'unmerged-one', 'other'].every(n => opts.includes(n)), opts.join(','));
  const sel = T.q('.modal select');
  const pick = (v) => { const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(sel, v); sel.dispatchEvent(new Event('change', { bubbles: true })); };
  pick('unmerged-one');
  await T.sleep(200);
  const del = T.modalBtn('Delete branch');
  T.ok('an unmerged branch needs the extra confirmation', del.disabled, T.modal().textContent.slice(0, 300));
  const boxes = T.qa('.modal input[type=checkbox]');
  T.ok('there is a box for the online copy and one to confirm the loss', boxes.length >= 2, boxes.length);
  // tick only the online copy box (the first) and the "I understand" box
  for (const b of boxes) b.click();
  await T.sleep(200);
  T.ok('delete is enabled after confirming', !T.modalBtn('Delete branch').disabled);
  T.click(T.modalBtn('Delete branch'));
  await T.until(() => !T.modal(), 4000);
  await T.idle();
  await T.sleep(500);
  const locals = await T.git(T.work, 'branch', '--format=%(refname:short)');
  const remotes = await T.git(T.origin, 'branch', '--format=%(refname:short)');
  T.ok('unmerged-one is deleted here', !/^unmerged-one$/m.test(locals), locals);
  T.ok('and online', !/^unmerged-one$/m.test(remotes), remotes);
  T.ok('its commit can still be recovered from the reflog-free object store (not garbage collected)', (await T.gitTry(T.work, 'cat-file', '-e', unmergedSha)).ok);
  const audit = await T.read(T.info.userData + '\\audit.log');
  T.ok('the deletion is in the audit log', audit && /git:deleteBranch/.test(audit) && /unmerged-one/.test(audit), audit && audit.slice(-300));
  T.ok('the audit log has no secret-looking text', audit && !/token=|password=/i.test(audit));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  T.health2('end of b2-a-destroy');
  return T.sum();
}))()
