// b2-c-states: repository states through the real window.
//  - a plain folder: "No Git", Start tracking asks first and creates nothing else
//  - no commits yet: Discard refuses (nothing to go back to), Stash refuses, first commit works
//  - a nested Git project inside: the commit is made, and the window SAYS that its files were not included
//  - a new branch committed and pushed with Commit & push: the upstream is set automatically
//  - teammate force-pushes and renames the default branch: plain answers, nothing of mine lost
// Fixture: none for the first part (the work folder starts empty), then a local bare origin made by plain git.
// Run: tools\tests\b2-bg.bat b2-c-states none
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.write(T.work + '\\index.html', '<h1>plain</h1>\n');
  await T.write(T.work + '\\notes.txt', 'notes\n');
  await T.openProject('plain folder');
  await T.until(() => T.qa('.sbar button').some(b => /No Git/.test(b.textContent)), 8000);
  T.ok('a plain folder shows No Git in the status bar', T.qa('.sbar button').some(b => /No Git/.test(b.textContent)));
  T.ok('no Git action buttons for a plain folder', !T.sbAct('Commit') && !T.sbAct('Push'));
  await T.openPanel('changes');
  T.ok('the Changes panel says changes are not tracked yet', /not tracked yet/.test(T.q('.panel').textContent));
  T.click(T.gbtn('Start tracking changes', T.q('.panel')));
  await T.until(() => T.modal(), 3000);
  T.ok('Start tracking asks first and says nothing is uploaded', /nothing is uploaded/i.test(T.modal().textContent));
  await T.confirm('Start tracking changes');
  await T.until(() => T.q('.sbar .sb-branch'), 8000);
  T.ok('the folder is now a repository on main', /main/.test(T.q('.sbar .sb-branch').textContent), T.q('.sbar .sb-branch').textContent);
  T.ok('nothing was committed and nothing else created', (await T.gitTry(T.work, 'rev-parse', '--verify', 'HEAD')).ok === false && (await T.read(T.work + '\\index.html')) === '<h1>plain</h1>\n');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // no commits yet
  await T.git(T.work, 'config', 'user.name', 'Me Myself');
  await T.git(T.work, 'config', 'user.email', 'me@example.com');
  await T.refresh();
  await T.openPanel('changes');
  await T.until(() => T.qa('.panel .fl').length === 2, 6000);
  const before = await T.snap(T.work);
  T.click(T.gbtn('Discard', T.q('.commit')));
  await T.confirm('Discard all changes');
  await T.until(() => T.err(), 6000);
  T.ok('Discard without any commit refuses: there is nothing to go back to', /no commit yet/i.test(T.err()) && /Nothing was discarded/.test(T.err()), T.err());
  T.ok('and every file is still there', T.diffSnap(before, await T.snap(T.work)).length === 0);
  const st = await T.inv('git:stash', { cwd: T.work });
  T.ok('Stash without any commit refuses plainly', !st.ok && /first commit/i.test(st.error), T.j(st));
  T.click(T.q('.gx-err .ibtn'));
  T.type(T.q('.commit textarea'), 'First commit');
  await T.act(T.gbtn('Commit', T.q('.commit')));
  T.ok('the first commit works', (await T.git(T.work, 'log', '-1', '--format=%s')) === 'First commit');
  T.ok('Commit & push is disabled while there is no remote', !T.q('.commit') || T.gbtn('Commit & push', T.q('.commit')).disabled);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // a nested Git project: commit is made, the window says its files were not included
  await T.write(T.work + '\\tools\\inner\\inner.txt', 'inner\n');
  await T.git(T.work + '\\tools\\inner', 'init', '-q', '-b', 'main');
  await T.git(T.work + '\\tools\\inner', 'config', 'user.name', 'Inner');
  await T.git(T.work + '\\tools\\inner', 'config', 'user.email', 'inner@example.com');
  await T.git(T.work + '\\tools\\inner', 'add', '-A');
  await T.git(T.work + '\\tools\\inner', 'commit', '-qm', 'inner');
  await T.write(T.work + '\\outer.txt', 'outer\n');
  await T.refresh();
  await T.until(() => T.qa('.panel .fl').length === 2, 6000);
  T.ok('the nested project is one entry in the list', T.qa('.panel .fl').some(b => /tools\/inner/.test(b.title)), T.qa('.panel .fl').map(b => b.title).join(' | '));
  T.type(T.q('.commit textarea'), 'outer with a nested project');
  await T.act(T.gbtn('Commit', T.q('.commit')));
  await T.until(() => /Done, but read this/.test(T.err()), 6000);
  T.ok('after the commit the window says the nested project files were NOT saved', /Done, but read this/.test(T.err()) && /tools\/inner/.test(T.err()) && /not saved/.test(T.err()), T.err());
  T.ok('the notice stays until closed (not just a toast)', !!T.q('.gx-err.gx-notice'));
  T.click(T.q('.gx-err .ibtn'));
  T.ok('the nested project itself is untouched', (await T.git(T.work + '\\tools\\inner', 'log', '-1', '--format=%s')) === 'inner');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // connect a local bare origin; a new branch with Commit & push gets its upstream automatically
  const origin = T.side + '\\origin.git';
  await T.fs({ op: 'gitbare', path: origin });
  await T.git(T.work, 'remote', 'add', 'origin', origin);
  await T.assertLocal(T.work);
  await T.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': false } });
  await T.git(T.work, 'push', '-q', '-u', 'origin', 'main');
  await T.git(T.work, 'checkout', '-q', '-b', 'feature/auto-upstream');
  await T.write(T.work + '\\feature.txt', 'f\n');
  await T.refresh();
  await T.until(() => T.qa('.panel .fl').length === 1, 6000);
  T.type(T.q('.commit textarea'), 'feature commit');
  await T.assertLocal(T.work);
  await T.act(T.gbtn('Commit & push', T.q('.commit')));
  T.ok('commit and push created the branch online', (await T.git(origin, 'log', '-1', '--format=%s', 'feature/auto-upstream')) === 'feature commit');
  T.ok('and set the upstream automatically', (await T.git(T.work, 'rev-parse', '--abbrev-ref', '@{upstream}')) === 'origin/feature/auto-upstream');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // teammate force-pushes over commits I already have, and later renames the default branch
  const origin = T.side + '\\origin.git';
  const mate = T.side + '\\mate';
  await T.assertLocal(T.work);
  const cl = await T.fs({ op: 'git', cwd: T.side, args: ['clone', '-q', '--', origin, 'mate'], cfg: T.cfg });
  T.ok('teammate clone (local folder)', cl.ok, T.j(cl));
  await T.git(mate, 'config', 'user.name', 'Mate');
  await T.git(mate, 'config', 'user.email', 'mate@example.com');
  await T.git(mate, 'checkout', '-q', 'feature/auto-upstream');
  await T.git(mate, 'reset', '-q', '--hard', 'HEAD~1');
  await T.write(mate + '\\rewrite.txt', 'rewritten history\n');
  await T.git(mate, 'add', '-A');
  await T.git(mate, 'commit', '-qm', 'mate rewrote it');
  await T.git(mate, 'push', '-q', '--force', 'origin', 'feature/auto-upstream');
  const mine = await T.git(T.work, 'rev-parse', 'HEAD');
  await T.assertLocal(T.work);
  const f = await T.inv('git:fetch', { cwd: T.work });
  T.ok('fetch after a force-push works', f.ok, T.j(f));
  const p = await T.inv('git:pull', { cwd: T.work });
  T.ok('pull after a force-push does not silently drop my commit: it says both sides changed', !p.ok && p.diverged && /Nothing was changed/.test(p.error), T.j(p));
  T.ok('my commit is still my HEAD', (await T.git(T.work, 'rev-parse', 'HEAD')) === mine);
  const ps = await T.inv('git:push', { cwd: T.work });
  T.ok('push never forces over the teammate: refused with Pull first', !ps.ok && ps.needsPull, T.j(ps));
  T.ok('the teammate commit is still online', (await T.git(origin, 'log', '-1', '--format=%s', 'feature/auto-upstream')) === 'mate rewrote it');
  // default branch renamed online (main -> trunk)
  await T.git(mate, 'checkout', '-q', 'main');
  await T.git(mate, 'branch', '-m', 'main', 'trunk');
  await T.git(mate, 'push', '-q', 'origin', 'trunk');
  await T.git(origin, 'symbolic-ref', 'HEAD', 'refs/heads/trunk');
  await T.git(mate, 'push', '-q', 'origin', '--delete', 'main');
  await T.assertLocal(T.work);
  await T.inv('git:fetch', { cwd: T.work });
  const b = await T.inv('git:branches', { cwd: T.work });
  T.ok('after a fetch the app knows the new default branch (trunk)', b.ok && b.defaultBranch === 'trunk', T.j({ def: b.defaultBranch }));
  await T.refresh();
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.qa('.bpick .bp-row').length > 0, 6000);
  const trunk = T.qa('.bpick .bp-row').find(r => r.querySelector('.gx-bp-n').textContent === 'trunk');
  T.ok('the picker shows trunk as protected', trunk && /protected/.test(trunk.textContent), trunk && trunk.textContent);
  T.key('Escape');
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // a 20 MB text file and a 50 MB binary in the Changes panel: listed, diffs answer fast and say they are cut
  await T.fs({ op: 'big', path: T.work + '\\big.txt', mb: 20, line: 'an ordinary line of text that repeats ' });
  await T.writeB64(T.work + '\\seed.bin', btoa('\0\0bin'));
  await T.fs({ op: 'big', path: T.work + '\\big.bin', mb: 52, line: '\u0000\u0001binary' });
  await T.refresh();
  const t0 = performance.now();
  await T.openPanel('changes');
  await T.until(() => T.qa('.panel .fl').some(b => /big\.bin/.test(b.title)), 15000);
  T.ok('both big files are listed', T.qa('.panel .fl').filter(b => /big\.(txt|bin)/.test(b.title)).length === 2);
  const pickT = async (re) => { const s = performance.now(); T.click(T.qa('.panel .fl').find(b => re.test(b.title))); await T.until(() => T.q('.diff-head .diff-path') && re.test(T.q('.diff-head .diff-path').textContent) && !T.q('.diff-wrap .spin') && !/Loading the changes/.test(T.q('.diff-wrap').textContent), 15000); return Math.round(performance.now() - s); };
  const mt = await pickT(/big\.txt/);
  T.ok('the 20 MB text diff is cut and says so', /Only the first \d+ lines are shown/.test(T.q('.panel').textContent) && T.qa('.diff .dl').length <= 3001, T.qa('.diff .dl').length);
  const mb = await pickT(/big\.bin/);
  T.ok('the 52 MB binary shows Binary file', /Binary file/.test(T.q('.diff-wrap').textContent));
  T.ok('both diffs answered within 5 s', mt < 5000 && mb < 5000, mt + ' / ' + mb + ' ms');
  T.note('Changes panel with a 20 MB text and a 52 MB binary: list ' + Math.round(performance.now() - t0) + ' ms, text diff ' + mt + ' ms, binary diff ' + mb + ' ms');
  T.health2('with big files');
  T.click(T.gbtn('Discard', T.q('.commit')));
  await T.confirm('Discard all changes');
  T.ok('discarding 72 MB keeps a backup and leaves the folder clean', (await T.info2()).files.length === 0 && /studio-backup/.test(await T.git(T.work, 'stash', 'list', '--format=%gs')), T.err());
  await T.act(T.gbtn('Restore stash', (await T.openPanel('git'))));
  const back = await T.fs({ op: 'stat', path: T.work + '\\big.bin' });
  T.ok('restore brings the 52 MB binary back at full size', back.exists && back.size === 52 * 1024 * 1024, T.j(back));
  T.health2('end of b2-c-states');
  return T.sum();
}))()
