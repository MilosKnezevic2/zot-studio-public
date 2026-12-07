// b2-h-busy: concurrency and odd repository states through the real window.
//  - 20 clicks on Commit in a row: exactly one commit, no error, nothing corrupted
//  - Sync pressed while a commit runs: ordered, no lock error
//  - the scripted zot writes files while I commit and discard: nothing lost, newer files stay
//  - index.lock held by another program: plain message, nothing changed, works again after
//  - unfinished rebase: banner, Commit refused, Cancel the rebase restores everything
//  - detached HEAD: status bar says so, Commit dialog warns, Push / Sync disabled
//  - 5000 changed files: Changes panel render time, filter time, scroll, the "N of M listed" note
// Fixture: team. Run: tools\tests\b2-bg.bat b2-h-busy
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.assertLocal(T.work);
  await T.openProject();
  await T.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': false } });
  for (let k = 0; k < 30; k++) await T.write(T.work + '\\many\\f' + k + '.txt', 'v' + k + '\n');
  await T.refresh();
  await T.openPanel('changes');
  await T.until(() => T.qa('.panel .fl').length === 30, 8000);
  T.type(T.q('.commit textarea'), 'the one commit');
  await T.sleep(100);
  const btn = T.gbtn('Commit', T.q('.commit'));
  const before = Number(await T.git(T.work, 'rev-list', '--count', 'HEAD'));
  const mark = T.toasts.length;
  for (let k = 0; k < 20; k++) btn.click();
  await T.sleep(300);
  await T.idle();
  await T.sleep(800);
  const after = Number(await T.git(T.work, 'rev-list', '--count', 'HEAD'));
  T.ok('20 clicks on Commit make exactly one commit', after === before + 1, before + ' -> ' + after);
  T.ok('it holds all 30 files', (await T.git(T.work, 'show', '--name-only', '--format=', 'HEAD')).split('\n').filter(Boolean).length === 30);
  T.ok('no error is shown', !T.err(), T.err());
  T.ok('one success toast', T.toasts.slice(mark).filter(t => /Committed/.test(t)).length === 1, T.toasts.slice(mark).join(' | '));
  T.ok('the message box is empty again after the success', T.q('.panel textarea') ? T.q('.panel textarea').value === '' : true);
  const fsck = await T.gitTry(T.work, 'fsck', '--no-dangling');
  T.ok('repository intact', fsck.ok && !/error|missing|corrupt/i.test(fsck.out + (fsck.error || '')), T.j(fsck));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Sync pressed while a big commit runs (the status bar Sync and the panel Commit)
  await T.fs({ op: 'bulk', dir: T.work + '\\bulk', count: 300, prefix: 'b', text: 'bulk file {i}\n' });
  await T.refresh();
  await T.until(() => T.qa('.panel .fl, .panel .fl-dir').length > 0, 8000);
  T.type(T.q('.commit textarea'), 'big commit');
  await T.sleep(100);
  await T.assertLocal(T.work);
  T.gbtn('Commit', T.q('.commit')).click();
  await T.sleep(30);
  const sync = T.sbAct('Sync');
  const syncDisabled = sync.disabled;
  sync.click();
  await T.sleep(200);
  await T.idle();
  await T.sleep(800);
  T.ok('the commit went through', (await T.git(T.work, 'log', '-1', '--format=%s')) === 'big commit');
  T.ok('Sync was either refused while busy (disabled) or ran after the commit', syncDisabled || (await T.git(T.origin, 'log', '-1', '--format=%s', 'main')) === 'big commit', 'disabled=' + syncDisabled);
  T.ok('no lock error reached the screen', !/another git program|lock/i.test(T.err()), T.err());
  await T.assertLocal(T.work);
  await T.act(T.sbAct('Sync'));
  T.ok('a Sync afterwards pushes everything', (await T.git(T.origin, 'rev-parse', 'main')) === (await T.git(T.work, 'rev-parse', 'HEAD')));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // the scripted zot writes 60 files while I press Discard: every file is in the backup or still in the folder
  await T.write(T.work + '\\README.md', 'my edit before the agent\n');
  await T.refresh();
  const key = 'b2agent:' + Date.now();
  const done = new Promise((resolve) => { const off = window.zot.on('run:exit', (p) => { if (p && p.chatKey === key) { off(); resolve(); } }); });
  // [b1fs] multi: 60 writes, 25 ms apart (about 1.5 s); the Discard is pressed once the first files exist
  const ops = [];
  for (let k = 0; k < 60; k++) ops.push({ op: 'write', path: T.work + '\\agent\\out' + k + '.txt', text: 'agent file ' + k + '\n', repeat: 2000 }, { op: 'sleep', ms: 25 });
  T.inv('run:start', { prompt: '[b1fs]' + JSON.stringify({ op: 'multi', ops }), cwd: T.info.userData, chatKey: key });
  await T.until(async () => (await T.info2()).files.some(f => /^agent\//.test(f.path)), 8000);
  await T.sleep(150);
  const r = await T.inv('git:discard', { cwd: T.work });
  await done;
  T.ok('discard during the agent writes answers cleanly', r.ok || r.fileBusy || r.locked, T.j(r));
  const files = r.backup ? (await T.git(T.work, 'stash', 'show', '--include-untracked', '--name-only', 'stash@{0}')).split('\n') : [];
  const missing = [];
  for (let k = 0; k < 60; k++) { const rel = 'agent/out' + k + '.txt'; if (!files.includes(rel) && !(await T.exists(T.work + '\\agent\\out' + k + '.txt'))) missing.push(rel); }
  T.ok('no file the agent wrote is lost', missing.length === 0, missing.join(', '));
  const inBackup = files.filter(f => f.startsWith('agent/')).length;
  T.note('agent wrote 60 files around a Discard: ' + inBackup + ' went into the backup, ' + (60 - inBackup) + ' were written later and stayed in the folder' + (r.kept && r.kept.length ? ', ' + r.kept.length + ' left alone because they changed during the backup' : ''));
  T.ok('it really was a race: some files were written after the backup', inBackup > 0 && inBackup < 60, inBackup + ' of 60 in the backup');
  if (r.backup) {
    const readme = await T.gitTry(T.work, 'show', 'stash@{0}:README.md');
    T.ok('my own edit is in the backup', readme.ok && /my edit before the agent/.test(readme.out), T.j(readme));
  }
  // tidy up for the next step: restore what was set aside on top of what is there, then commit it all
  await T.git(T.work, 'add', '-A');
  await T.gitTry(T.work, 'commit', '-qm', 'agent output');
  if (r.backup) { const u = await T.inv('git:unstash', { cwd: T.work }); T.note('restore after: ' + (u.ok ? 'ok' : u.error)); await T.gitTry(T.work, 'stash', 'clear'); await T.gitTry(T.work, 'checkout', '-q', '--', '.'); await T.gitTry(T.work, 'clean', '-fdq'); }
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // index.lock held by another program
  await T.write(T.work + '\\src\\app.js', 'edited while locked\n');
  await T.write(T.work + '\\.git\\index.lock', '');
  const before = await T.snap(T.work);
  const head = await T.git(T.work, 'rev-parse', 'HEAD');
  await T.refresh();
  await T.until(() => T.qa('.panel .fl').length === 1, 6000);
  T.ok('the status is still readable with a lock', T.qa('.panel .fl').length === 1, T.qa('.panel .fl').length);
  T.type(T.q('.commit textarea'), 'while locked');
  await T.sleep(100);
  const t0 = Date.now();
  await T.act(T.gbtn('Commit', T.q('.commit')));
  await T.until(() => T.err(), 8000);
  T.ok('commit says another Git program is using the folder', /another git program/i.test(T.err()), T.err());
  T.ok('and gave up within 6 s (retries included)', Date.now() - t0 < 6000, (Date.now() - t0) + ' ms');
  T.click(T.gbtn('Discard', T.q('.commit')));
  await T.confirm('Discard all changes');
  await T.until(() => /another git program/i.test(T.err()), 8000);
  T.ok('discard says the same, nothing discarded', /another git program/i.test(T.err()));
  T.ok('nothing changed', T.diffSnap(before, await T.snap(T.work)).length === 0 && (await T.git(T.work, 'rev-parse', 'HEAD')) === head);
  T.ok("the other program's lock was not removed", await T.exists(T.work + '\\.git\\index.lock'));
  await T.fs({ op: 'rm', path: T.work + '\\.git\\index.lock' });
  T.click(T.q('.gx-err .ibtn'));
  await T.act(T.gbtn('Commit', T.q('.commit')));
  T.ok('commit works once the lock is gone', (await T.git(T.work, 'log', '-1', '--format=%s')) === 'while locked', T.err());
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // unfinished rebase: banner, commit refused, Cancel the rebase restores everything
  await T.git(T.work, 'checkout', '-q', '-b', 'topic');
  await T.write(T.work + '\\src\\app.js', 'topic version\n');
  await T.git(T.work, 'commit', '-qam', 'topic change');
  await T.git(T.work, 'checkout', '-q', 'main');
  await T.write(T.work + '\\src\\app.js', 'main version\n');
  await T.git(T.work, 'commit', '-qam', 'main change');
  await T.git(T.work, 'checkout', '-q', 'topic');
  const topicHead = await T.git(T.work, 'rev-parse', 'HEAD');
  const before = await T.snap(T.work);
  const rb = await T.gitTry(T.work, 'rebase', 'main');
  T.ok('a rebase stopped at a conflict (set up outside Studio)', !rb.ok, T.j(rb));
  await T.refresh();
  await T.openPanel('git');
  await T.until(() => T.q('.gx-op'), 6000);
  T.ok('the Git panel says a rebase is not finished', /rebase is not finished/i.test((T.q('.gx-op') || {}).textContent || ''), (T.q('.gx-op') || {}).textContent);
  T.ok('the status bar does not claim a branch it is not on', !!T.q('.sbar .sb-branch'));
  const c = await T.inv('git:commit', { cwd: T.work, message: 'during a rebase' });
  T.ok('commit during the rebase is refused plainly', !c.ok && c.operation === 'rebase', T.j(c));
  const nb = await T.inv('git:newBranch', { cwd: T.work, name: 'escape' });
  T.ok('new branch during the rebase is refused plainly', !nb.ok && nb.operation === 'rebase', T.j(nb));
  T.click(T.qa('.gx-op .btn').find(b => /Cancel the rebase/.test(b.textContent)));
  await T.confirm('Cancel the rebase');
  await T.until(async () => !(await T.info2()).operation, 6000);
  T.ok('after Cancel the rebase: back on topic at the same commit', (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'topic' && (await T.git(T.work, 'rev-parse', 'HEAD')) === topicHead);
  T.ok('every file as before the rebase', T.diffSnap(before, await T.snap(T.work)).length === 0, T.diffSnap(before, await T.snap(T.work)).join(', '));
  await T.until(() => !T.q('.gx-op'), 5000);
  T.ok('the banner is gone', !T.q('.gx-op'));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // detached HEAD
  await T.git(T.work, 'checkout', '-q', '--detach', 'HEAD~1');
  await T.write(T.work + '\\detached.txt', 'x\n');
  await T.refresh();
  await T.until(() => /detached/.test(T.q('.sbar .sb-branch').textContent), 6000);
  T.ok('the status bar says detached', /detached at [0-9a-f]{7}/.test(T.q('.sbar .sb-branch').textContent), T.q('.sbar .sb-branch').textContent);
  T.ok('Sync and Push are disabled', T.sbAct('Sync').disabled && T.sbAct('Push').disabled);
  T.click(T.gbtn('Commit', T.q('.panel')));
  await T.until(() => T.modal(), 3000);
  T.ok('the Commit dialog warns that the commit is easy to lose', /not on a branch/i.test(T.modal().textContent));
  T.ok('and offers no Commit & push', !T.qa('.modal .btn').some(b => /Commit & push/.test(b.textContent)));
  T.click(T.modalBtn('Cancel'));
  await T.sleep(200);
  await T.fs({ op: 'rm', path: T.work + '\\detached.txt' });
  await T.git(T.work, 'checkout', '-q', 'main');
  await T.refresh();
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // 5000+ changed files: render, filter, scroll
  await T.fs({ op: 'bulk', dir: T.work + '\\huge\\a', count: 2600, prefix: 'n', text: 'n {i}\n' });
  await T.fs({ op: 'bulk', dir: T.work + '\\huge\\b', count: 2600, prefix: 'm', text: 'm {i}\n' });
  await T.refresh();
  const t0 = performance.now();
  await T.openPanel('changes');
  await T.until(() => T.qa('.panel .fl').length > 100, 20000);
  const ms = Math.round(performance.now() - t0);
  const i = await T.info2();
  T.ok('backend caps the list at 5000 and says so', i.files.length === 5000 && i.filesTruncated && i.filesTotal === 5200, i.files.length + ' ' + i.filesTotal);
  T.ok('the panel shows at most 600 rows in the DOM', T.qa('.panel .fl').length <= 600, T.qa('.panel .fl').length);
  T.ok('it says how many are listed of the total', /5000 of 5200 listed/.test(T.q('.panel').textContent));
  T.ok('render within 8 s', ms < 8000, ms + ' ms');
  const input = T.q('.chg-tools input');
  const t1 = performance.now();
  // the filter searches the 5000 listed files: a file within them (the last 200 are beyond the cap, see the note)
  T.type(input, 'm00007');
  await T.until(() => T.qa('.panel .fl').length === 1, 5000);
  const fms = Math.round(performance.now() - t1);
  T.ok('the filter finds one file of 5200 quickly', T.qa('.panel .fl').length === 1 && fms < 1500, T.qa('.panel .fl').length + ' rows, ' + fms + ' ms');
  T.type(input, 'm02599');
  await T.sleep(400);
  T.note('LIMIT: with more than 5000 changed files the filter only searches the 5000 listed; m02599 (one of the last 200) is found ' + T.qa('.panel .fl').length + ' times. The panel says "5000 of 5200 listed". Commit and Discard still include all 5200.');
  T.type(input, '');
  await T.sleep(300);
  const list = T.q('.flist');
  list.scrollTop = list.scrollHeight;
  await T.sleep(200);
  T.ok('the list scrolls to the end', list.scrollTop > 0);
  T.ok('the "more files, use the filter" note is shown', /more files, use the filter/.test(T.q('.panel').textContent));
  T.note('5200 changed files: Changes panel first rows after ' + ms + ' ms, filter ' + fms + ' ms');
  T.health2('with 5200 changed files');
  // Discard says the real total
  T.click(T.gbtn('Discard', T.q('.commit')));
  await T.until(() => T.modal(), 3000);
  T.ok('Discard names the real total (5200), not the capped list', /Discard all 5200 changed files/.test(T.modal().textContent), T.modal().textContent.slice(0, 80));
  T.click(T.modalBtn('Cancel'));
  await T.fs({ op: 'rm', path: T.work + '\\huge' });
  return '';
}))()
// ---
(async () => T.guard(async () => {
  T.health2('end of b2-h-busy');
  return T.sum();
}))()
