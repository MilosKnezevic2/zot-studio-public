// b2-b-team: team situations through the real window. A teammate (Ana, a second clone of the same local bare origin)
// pushes while I work. Covered: plain push refused -> Pull -> Push; diverged Pull offers "Pull with merge"; the same
// lines edited on both sides (conflict named, neither side lost, Cancel the merge restores my state byte for byte,
// resolving and committing finishes it); Sync; teammate deletes my branch online; remote unreachable fails fast.
// Every push/pull/fetch/sync is preceded by T.assertLocal (origin must be a folder in the test area).
// Run: tools\tests\b2-bg.bat b2-b-team
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.assertLocal(T.work);
  await T.assertLocal(T.ana);
  await T.openProject();
  // settings: protected-branch confirmation off for this run, so pushes to main go straight through (tested on/off in b2-d)
  const s = await T.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': false } });
  T.ok('protected-branch confirmation switched off for this run', s && s.ok !== false, T.j(s));
  await T.sleep(400);
  // Ana pushes a change to README.md; I commit a change to style.css locally
  await T.write(T.ana + '\\README.md', '# Team site\nAna was here\n');
  await T.git(T.ana, 'commit', '-qam', 'Ana: readme');
  await T.git(T.ana, 'push', '-q', 'origin', 'main');
  await T.write(T.work + '\\src\\style.css', 'body { color: navy; }\n');
  await T.git(T.work, 'commit', '-qam', 'Me: style');
  await T.refresh();
  const panel = await T.openPanel('git');
  await T.assertLocal(T.work);
  const push = T.gbtn('Push', panel);
  T.ok('Push is enabled with 1 commit to push', push && !push.disabled && /1/.test(push.textContent), push && push.textContent);
  T.click(push);
  await T.idle();
  await T.until(() => T.err(), 8000);
  T.ok('push refused in plain words: pull first', /Pull first/i.test(T.err()) && !/conflict/i.test(T.err()), T.err());
  T.ok('nothing reached the origin', (await T.git(T.origin, 'log', '-1', '--format=%s', 'main')) === 'Ana: readme');
  // Pull: both sides have commits -> plain refusal with the next step offered
  await T.assertLocal(T.work);
  await T.act(T.gbtn('Pull', T.q('.panel')));
  await T.until(() => /both have new commits/i.test(T.err()), 8000);
  T.ok('pull says both sides have new commits and that nothing changed', /both have new commits/i.test(T.err()) && /Nothing was changed/i.test(T.err()), T.err());
  const pm = T.qa('.gx-err .btn').find(b => /Pull with merge/.test(b.textContent));
  T.ok('the error offers Pull with merge', !!pm);
  T.click(pm);
  await T.until(() => T.modal(), 3000);
  T.ok('Pull with merge explains itself first', /nothing is overwritten/i.test(T.modal().textContent), T.modal().textContent.slice(0, 200));
  await T.assertLocal(T.work);
  await T.confirm('Pull with merge');
  await T.idle();
  await T.sleep(500);
  const log = await T.git(T.work, 'log', '--format=%s', '-3');
  T.ok('a merge commit combines both sides', /^Merge/.test(log.split('\n')[0]) && /Me: style/.test(log) && /Ana: readme/.test(log), log);
  T.ok('both changes are in the files', (await T.read(T.work + '\\README.md')).includes('Ana was here') && (await T.read(T.work + '\\src\\style.css')).includes('navy'));
  // now push works
  await T.assertLocal(T.work);
  await T.until(() => T.gbtn('Push', T.q('.panel')) && !T.gbtn('Push', T.q('.panel')).disabled, 6000);
  const pb = T.gbtn('Push', T.q('.panel'));
  T.ok('Push is enabled after the merge, with 2 commits', pb && !pb.disabled && /2/.test(pb.textContent), pb && pb.textContent + ' disabled=' + pb.disabled);
  const said = await T.act(pb);
  T.ok('push works after the pull', /^Merge/.test(await T.git(T.origin, 'log', '-1', '--format=%s', 'main')), said + ' err=' + T.err());
  T.ok('no error left on screen', !T.err(), T.err());
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // The same lines edited on both sides: conflict named, nothing lost, Cancel the merge brings my state back
  await T.git(T.ana, 'pull', '-q', '--no-rebase', 'origin', 'main');
  const lines = (await T.read(T.ana + '\\src\\app.js')).split('\n');
  lines[4] = 'line 5 ANA VERSION';
  await T.write(T.ana + '\\src\\app.js', lines.join('\n'));
  await T.git(T.ana, 'commit', '-qam', 'Ana: line 5');
  await T.git(T.ana, 'push', '-q', 'origin', 'main');
  const mine = (await T.read(T.work + '\\src\\app.js')).split('\n');
  mine[4] = 'line 5 MY VERSION';
  await T.write(T.work + '\\src\\app.js', mine.join('\n'));
  await T.git(T.work, 'commit', '-qam', 'Me: line 5');
  await T.write(T.work + '\\notes-uncommitted.txt', 'my uncommitted notes\n'); // must survive everything
  const before = await T.snap(T.work);
  const headBefore = await T.git(T.work, 'rev-parse', 'HEAD');
  await T.refresh();
  await T.assertLocal(T.work);
  const r = await T.inv('git:pull', { cwd: T.work });
  T.ok('plain pull is refused without touching anything', !r.ok && r.diverged && T.diffSnap(before, await T.snap(T.work)).length === 0, T.j(r));
  await T.act(T.gbtn('Pull', T.q('.panel')));
  await T.until(() => T.qa('.gx-err .btn').some(b => /Pull with merge/.test(b.textContent)), 8000);
  T.click(T.qa('.gx-err .btn').find(b => /Pull with merge/.test(b.textContent)));
  await T.assertLocal(T.work);
  await T.confirm('Pull with merge');
  await T.idle();
  await T.until(() => /same lines were changed/i.test(T.err()), 8000);
  T.ok('the conflict is said clearly and names the file', /same lines were changed in two places: src\/app\.js/i.test(T.err()), T.err());
  const text = await T.read(T.work + '\\src\\app.js');
  T.ok('both versions are in the file, nothing lost', text.includes('MY VERSION') && text.includes('ANA VERSION') && text.includes('<<<<<<<'), text.slice(0, 200));
  T.ok('my uncommitted file is untouched', (await T.read(T.work + '\\notes-uncommitted.txt')) === 'my uncommitted notes\n');
  await T.refresh();
  await T.until(() => T.q('.gx-op'), 6000);
  const op = T.q('.gx-op');
  T.ok('the Git panel shows that a merge is not finished', op && /merge is not finished/i.test(op.textContent), op && op.textContent);
  T.ok('with a Cancel the merge button', op && !!T.qa('.btn', op).find(b => /Cancel the merge/.test(b.textContent)));
  // the UI is not stuck: other buttons react with plain messages
  const c = await T.inv('git:checkout', { cwd: T.work, name: 'other-does-not-matter' });
  T.ok('checkout during the merge is refused plainly', !c.ok && /merge is not finished/i.test(c.error), T.j(c));
  const d = await T.inv('git:discard', { cwd: T.work });
  T.ok('discard during the merge is refused plainly, nothing discarded', !d.ok && /Cancel the merge first/i.test(d.error), T.j(d));
  window.__conflictText = text;
  T.click(T.qa('.btn', op).find(b => /Cancel the merge/.test(b.textContent)));
  await T.until(() => T.modal(), 3000);
  T.ok('cancel asks first and says what happens', /puts every file back/i.test(T.modal().textContent));
  await T.confirm('Cancel the merge');
  await T.idle();
  await T.sleep(500);
  T.ok('after Cancel the merge HEAD is my commit again', (await T.git(T.work, 'rev-parse', 'HEAD')) === headBefore);
  const diff = T.diffSnap(before, await T.snap(T.work));
  T.ok('and every file is byte for byte as before the pull (uncommitted notes included)', diff.length === 0, diff.join(', '));
  await T.until(() => !T.q('.gx-op'), 5000);
  T.ok('the unfinished-merge banner is gone', !T.q('.gx-op'));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Second way out: resolve the conflict in the file and commit through the Changes panel
  await T.assertLocal(T.work);
  const r = await T.inv('git:pull', { cwd: T.work, allowMerge: true });
  T.ok('pull with merge stops at the conflict again', !r.ok && r.conflict, T.j(r));
  await T.refresh();
  const panel = await T.openPanel('changes');
  // under full machine load the status refresh can take a few seconds: wait for the row itself
  await T.until(() => T.qa('.panel .fl').some(b => /app\.js/.test(b.title) && /Conflict/.test(b.title)) && T.q('.panel .gx-op'), 15000);
  const row = T.qa('.panel .fl').find(b => /app\.js/.test(b.title));
  T.ok('the conflicted file is listed and marked', row && /Conflict/.test(row.title) && row.querySelector('.fl-st').textContent === '!', row && row.title);
  T.ok('the Changes panel shows the merge banner', !!T.q('.panel .gx-op'));
  // commit with the markers still in the file: refused
  T.type(T.q('.commit textarea'), 'Merge with Ana');
  await T.sleep(100);
  await T.act(T.gbtn('Commit', T.q('.commit')));
  await T.until(() => T.err(), 6000);
  T.ok('commit with conflict markers left is refused and names the file', /conflict markers/i.test(T.err()) && /src\/app\.js/.test(T.err()), T.err());
  // resolve: keep both lines
  const fixed = window.__conflictText.replace(/<<<<<<<[^\n]*\n([\s\S]*?)=======\n([\s\S]*?)>>>>>>>[^\n]*\n/, '$1$2');
  await T.write(T.work + '\\src\\app.js', fixed);
  await T.refresh();
  T.click(T.q('.gx-err .ibtn'));
  await T.act(T.gbtn('Commit', T.q('.commit')));
  const parents = (await T.git(T.work, 'rev-list', '--parents', '-n', '1', 'HEAD')).split(' ').length;
  T.ok('the commit finishes the merge (two parents)', parents === 3, parents);
  const final = await T.read(T.work + '\\src\\app.js');
  T.ok('both lines survive in the result', final.includes('MY VERSION') && final.includes('ANA VERSION') && !final.includes('<<<<<<<'));
  T.ok('my uncommitted notes are still there (and were committed with it)', (await T.read(T.work + '\\notes-uncommitted.txt')) === 'my uncommitted notes\n');
  // Sync from the status bar pushes it
  await T.assertLocal(T.work);
  await T.until(() => T.sbAct('Sync') && !T.sbAct('Sync').disabled, 6000);
  await T.act(T.sbAct('Sync'));
  T.ok('Sync pushed the merge', (await T.git(T.origin, 'rev-parse', 'main')) === (await T.git(T.work, 'rev-parse', 'HEAD')));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Teammate deletes my branch online
  await T.git(T.work, 'checkout', '-q', '-b', 'my-feature');
  await T.write(T.work + '\\feature.txt', 'feature\n');
  await T.git(T.work, 'add', '-A');
  await T.git(T.work, 'commit', '-qm', 'feature work');
  await T.assertLocal(T.work);
  await T.git(T.work, 'push', '-q', '-u', 'origin', 'my-feature');
  await T.git(T.ana, 'fetch', '-q', 'origin');
  await T.git(T.ana, 'push', '-q', 'origin', '--delete', 'my-feature');
  await T.write(T.work + '\\feature.txt', 'feature\nmore\n');
  await T.git(T.work, 'commit', '-qam', 'more feature work');
  await T.refresh();
  await T.assertLocal(T.work);
  await T.openPanel('git');
  await T.act(T.gbtn('Fetch', T.q('.panel')));
  await T.until(() => /no longer exists online/.test(T.q('.panel').textContent), 6000);
  T.ok('the Git panel says the branch no longer exists online', /no longer exists online/.test(T.q('.panel').textContent));
  await T.assertLocal(T.work);
  const pull = await T.inv('git:pull', { cwd: T.work });
  T.ok('pull says it plainly', !pull.ok && pull.upstreamGone && /no longer exists online/.test(pull.error), T.j(pull));
  T.ok('my commits are untouched', (await T.git(T.work, 'log', '-1', '--format=%s')) === 'more feature work');
  await T.assertLocal(T.work);
  const p = await T.inv('git:push', { cwd: T.work });
  T.ok('push puts the branch back online', p.ok && (await T.git(T.origin, 'log', '-1', '--format=%s', 'my-feature')) === 'more feature work', T.j(p));
  await T.git(T.work, 'checkout', '-q', 'main');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Remote unreachable: the origin folder is renamed away. Every remote action fails fast and plainly, then recovers.
  await T.assertLocal(T.work);
  await T.fs({ op: 'rename', from: T.origin, to: T.origin + '.away' });
  await T.refresh();
  const t0 = Date.now();
  for (const ch of ['git:fetch', 'git:pull', 'git:push', 'git:sync']) {
    const r = await T.inv(ch, { cwd: T.work });
    T.ok(ch + ' fails plainly when the remote is gone', !r.ok && /not found|could not reach|access/i.test(r.error) && !/fatal:/.test(r.error), T.j(r));
  }
  T.ok('all four answered within 10 s', Date.now() - t0 < 10000, (Date.now() - t0) + ' ms');
  await T.act(T.gbtn('Fetch', T.q('.panel')));
  await T.until(() => T.err(), 6000);
  T.ok('the Fetch button shows the plain error, the UI is not stuck', !!T.err() && !T.q('.gbtn .spin'), T.err());
  await T.fs({ op: 'rename', from: T.origin + '.away', to: T.origin });
  await T.assertLocal(T.work);
  const f = await T.inv('git:fetch', { cwd: T.work });
  T.ok('fetch works again once the remote is back', f.ok, T.j(f));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  T.health2('end of b2-b-team');
  return T.sum();
}))()
