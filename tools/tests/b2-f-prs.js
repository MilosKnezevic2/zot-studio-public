// b2-f-prs: pull requests in the Git panel up to the network boundary, with the SCRIPTED gh.exe (b2-bg.bat puts it
// first on PATH and aborts when the real one would be found). The origin is a GitHub-looking address that is never
// contacted: every push / fetch to it is blocked by the test guard (proved below). Covered: signed out card,
// signed in list mapped from realistic sample JSON (failing, pending, passing checks, draft, review states, long and
// hostile titles), the merge dialog logic (failing checks need the extra tick, pending warns, delete branch default),
// merge and create as exact gh calls, the repo popover, and that nothing ever ran against the real GitHub.
// Fixture: team. Run: tools\tests\b2-bg.bat b2-f-prs
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  T.ghDir = T.side + '\\bin';
  const prs = [
    { number: 101, title: 'Fix the contact form', headRefName: 'fix/contact', isDraft: false, url: 'https://github.com/acme/site/pull/101', author: { login: 'b2-tester' }, reviewDecision: 'APPROVED', statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS', name: 'build' }] },
    { number: 102, title: 'Checks fail here <img src=x onerror=window.__pwned=1>', headRefName: 'feat/broken', isDraft: false, url: 'https://github.com/acme/site/pull/102', author: { login: 'ana' }, reviewDecision: 'CHANGES_REQUESTED', statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', name: 'test' }, { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS', name: 'lint' }] },
    { number: 103, title: 'Still running', headRefName: 'feat/slow', isDraft: false, url: 'https://github.com/acme/site/pull/103', author: { login: 'ben' }, reviewDecision: 'REVIEW_REQUIRED', statusCheckRollup: [{ __typename: 'StatusContext', state: 'PENDING', context: 'ci' }] },
    { number: 104, title: 'Draft idea ' + 'very long title '.repeat(20), headRefName: 'draft/' + 'x'.repeat(120), isDraft: true, url: 'https://github.com/acme/site/pull/104', author: { login: 'ana' }, reviewDecision: '', statusCheckRollup: [] },
  ];
  await T.write(T.ghDir + '\\gh-prs.json', JSON.stringify(prs));
  await T.write(T.ghDir + '\\gh-mode.txt', 'loggedout');
  await T.write(T.ghDir + '\\gh-calls.log', '');
  // a GitHub-looking origin that is never contacted (the test guard blocks every network action for it)
  await T.git(T.work, 'config', 'remote.origin.url', 'https://github.com/acme/site.git');
  const rc = await T.inv('git:remoteCheck', { cwd: T.work });
  T.ok('the origin is NOT local, so every remote action is blocked in this run', rc.ok && rc.local === false, T.j(rc));
  for (const ch of ['git:push', 'git:fetch', 'git:pull', 'git:sync']) {
    const r = await T.inv(ch, { cwd: T.work });
    T.ok(ch + ' is blocked by the test guard', r.testBlocked === true, T.j(r));
  }
  await T.openProject();
  await T.until(() => T.q('.sbar .sb-repo'), 8000);
  T.ok('the status bar shows acme/site', /acme\/site/.test((T.q('.sbar .sb-repo') || {}).textContent || ''));
  await T.openPanel('git');
  await T.until(() => /Not signed in to GitHub/.test(T.q('.panel').textContent), 8000);
  T.ok('signed out: the panel explains it and offers Sign in', /Not signed in to GitHub/.test(T.q('.panel').textContent) && !!T.qa('.panel .btn').find(b => /Sign in to GitHub/.test(b.textContent)));
  const login = await T.inv('gh:login', {});
  T.ok('gh:login opens nothing in a test run', login.testBlocked || login.skipped, T.j(login));
  // sign in (scripted) and check again
  await T.write(T.ghDir + '\\gh-mode.txt', 'loggedin');
  T.click(T.qa('.panel .btn').find(b => /Check again/.test(b.textContent)));
  await T.until(() => T.qa('.panel .prrow').length === 4, 10000);
  T.ok('signed in: 4 pull requests listed', T.qa('.panel .prrow').length === 4, T.qa('.panel .prrow').length);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  const row = (n) => T.qa('.panel .prrow').find(r => r.textContent.includes('#' + n));
  T.ok('#101 passing, approved, mine', /checks passing/.test(row(101).textContent) && /Approved/.test(row(101).textContent) && /yours/.test(row(101).textContent), row(101).textContent);
  T.ok('#102 failing, changes requested', /checks failing/.test(row(102).textContent) && /Changes requested/.test(row(102).textContent), row(102).textContent);
  T.ok('#103 checks running, review needed', /checks running/.test(row(103).textContent) && /Review needed/.test(row(103).textContent), row(103).textContent);
  T.ok('#104 draft: no merge button', /draft/.test(row(104).textContent) && !T.gbtn('Squash & merge', row(104)));
  T.ok('a hostile title is plain text, never HTML', !window.__pwned && !row(102).querySelector('img'));
  T.ok('a very long title and branch stay inside the row', T.inside(row(104).querySelector('.prrow-t'), T.q('.panel'), 2), T.w(row(104)));
  T.health2('pull request list');
  // merge dialog: failing checks need the extra tick
  T.click(T.gbtn('Squash & merge', row(102)));
  await T.until(() => T.modal(), 3000);
  T.ok('merging #102 warns that checks fail', /checks of this pull request are failing/.test(T.modal().textContent));
  T.ok('and the merge button is disabled until "Merge anyway"', T.modalBtn('Squash & merge').disabled);
  T.ok('Cancel has the focus on a risky merge', /Cancel/.test(document.activeElement.textContent), document.activeElement.textContent);
  T.click(T.modalBtn('Cancel'));
  await T.sleep(200);
  T.click(T.gbtn('Squash & merge', row(103)));
  await T.until(() => T.modal(), 3000);
  T.ok('merging #103 warns that checks still run', /still running/.test(T.modal().textContent));
  T.ok('delete the branch after merging is ticked by default', T.qa('.modal input[type=checkbox]').some(b => b.checked));
  T.click(T.modalBtn('Cancel'));
  await T.sleep(200);
  // a real merge goes through gh: blocked in tests, the exact call is never made
  T.click(T.gbtn('Squash & merge', row(101)));
  await T.until(() => T.modal(), 3000);
  await T.confirm('Squash & merge');
  await T.until(() => T.err(), 6000);
  T.ok('the merge is switched off in tests and says so', /Switched off in automated tests/.test(T.err()), T.err());
  const calls = ((await T.read(T.ghDir + '\\gh-calls.log')) || '').split('\n').filter(Boolean);
  T.ok('gh was only asked to read: auth status and pr list, never merge, create or api', calls.length > 0 && calls.every(c => /^(auth status|pr list)/.test(c)), calls.join(' | '));
  T.ok('every pr list call names the repository explicitly', calls.filter(c => /^pr list/.test(c)).every(c => /-R acme\/site/.test(c)), calls.filter(c => /^pr list/.test(c)).join(' | '));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // Create pull request dialog: needs a branch that is not the default, then blocked at the boundary
  await T.git(T.work, 'checkout', '-q', '-b', 'feat/pr-me');
  await T.write(T.work + '\\pr.txt', 'pr\n');
  await T.git(T.work, 'add', '-A');
  await T.git(T.work, 'commit', '-qm', 'Change for the PR');
  await T.refresh();
  await T.until(() => T.sbAct('Create pull request') && !T.sbAct('Create pull request').disabled, 6000);
  T.click(T.sbAct('Create pull request'));
  await T.until(() => T.modal(), 3000);
  T.ok('the dialog takes the last commit as the title', T.q('.modal input').value === 'Change for the PR', T.q('.modal input').value);
  T.ok('it says the branch is pushed first', /not on GitHub yet/.test(T.modal().textContent));
  await T.confirm('Create pull request');
  await T.until(() => T.q('.modal .gx-err') || T.err(), 6000);
  T.ok('creating is stopped at the boundary with a plain message (the push is blocked)', /Switched off in automated tests/.test((T.q('.modal') || document.body).textContent), (T.q('.modal') || {}).textContent);
  if (T.modal()) T.click(T.modalBtn('Cancel'));
  await T.sleep(200);
  // the repo popover in the status bar
  T.click(T.q('.sbar .sb-repo'));
  await T.until(() => T.q('.pop .pop-repo'), 3000);
  T.ok('the repo popover shows the scripted sign-in user', /Signed in as b2-tester/.test(T.q('.pop').textContent), T.q('.pop').textContent.slice(0, 200));
  T.click(T.qa('.pop .mi, .pop button').find(b => /Open on GitHub/.test(b.textContent)));
  await T.sleep(300);
  T.ok('Open on GitHub opens nothing in a test run (no browser), and the app is fine', !T.q('.crash'));
  const calls = ((await T.read(T.ghDir + '\\gh-calls.log')) || '').split('\n').filter(Boolean);
  T.ok('still no gh call that changes anything', calls.every(c => /^(auth status|pr list)/.test(c)), calls.join(' | '));
  await T.git(T.work, 'config', 'remote.origin.url', T.origin);
  T.health2('end of b2-f-prs');
  return T.sum();
}))()
