// b2-e-branches: the branch picker with 300 branches (150 local, 150 only online), through the real window.
// Search, the three filters, both sorts, relative and absolute times, long names, keyboard (Enter on a single match),
// checkout of a local and of a remote-only branch (gets a tracking branch), inline new-branch validation incl. the
// name clash with an existing branch group, and render time.
// Fixture: branches. Run: tools\tests\b2-bg.bat b2-e-branches branches
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.assertLocal(T.work);
  await T.openProject();
  const t0 = performance.now();
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.qa('.bpick .bp-row').length > 50, 15000);
  const ms = Math.round(performance.now() - t0);
  const rows = T.qa('.bpick .bp-row');
  T.ok('the picker lists all 301 branches (300 + main)', rows.length === 301, rows.length);
  T.ok('opens within 5 s', ms < 5000, ms + ' ms');
  T.ok('the search box counts them', /Search 301 branches/.test(T.q('.bpick input').placeholder), T.q('.bpick input').placeholder);
  // newest first by default
  const times = rows.map(r => r.querySelector('.bp-t span').textContent);
  T.ok('rows show a relative time and the date', rows.slice(0, 5).every(r => r.querySelector('.bp-t .muted') && /\d{4}/.test(r.querySelector('.bp-t .muted').textContent)), times.slice(0, 3).join(','));
  const first = rows[0].querySelector('.gx-bp-n').textContent;
  T.ok('sorted by last change, newest first (main, just committed, is on top)', first === 'main', first);
  // tags
  const remoteOnly = rows.filter(r => /GitHub only/.test(r.textContent)).length;
  const localOnly = rows.filter(r => /local only/.test(r.textContent)).length;
  T.ok('150 branches are tagged GitHub only', remoteOnly === 150, remoteOnly);
  T.ok('150 branches are tagged local only', localOnly === 150, localOnly);
  T.ok('main is tagged current and protected', /current/.test(rows[0].textContent) && /protected/.test(rows[0].textContent));
  // long names do not break the layout
  const long = rows.find(r => /very-long-branch-name/.test(r.textContent));
  T.ok('a long name is cut with an ellipsis inside the row', long && T.inside(long.querySelector('.gx-bp-n'), long) && getComputedStyle(long.querySelector('.gx-bp-n')).textOverflow === 'ellipsis');
  T.health2('picker with 301 branches');
  window.__ms = ms;
  return '';
}))()
// ---
(async () => T.guard(async () => {
  const input = T.q('.bpick input');
  const count = () => T.qa('.bpick .bp-row').length;
  T.type(input, 'fix/');
  await T.sleep(150);
  T.ok('search narrows (fix/ = 45: every k%3, minus the k%10 that became feature/)', count() === 45, count());
  T.type(input, 'B149');
  await T.sleep(150);
  T.ok('search ignores letter case', count() === 2 && T.qa('.bpick .bp-row').every(r => /b149/.test(r.textContent)), count());
  T.type(input, 'no-such-branch-xyz');
  await T.sleep(150);
  T.ok('no match says so and offers Show all', /No branches match/.test(T.q('.bpick').textContent) && !!T.qa('.bpick .link').find(b => /Show all/.test(b.textContent)));
  T.click(T.qa('.bpick .link').find(b => /Show all/.test(b.textContent)));
  await T.sleep(150);
  T.ok('Show all clears the search', input.value === '' && count() === 301);
  const seg = (label) => T.qa('.bpick .seg button').find(b => b.textContent.trim() === label);
  T.click(seg('Local'));
  await T.sleep(150);
  T.ok('Local filter: 151 (150 + main)', count() === 151, count());
  T.click(seg('Only on GitHub'));
  await T.sleep(150);
  T.ok('Only on GitHub filter: 150', count() === 150, count());
  T.click(seg('All'));
  T.click(seg('A\u2013Z'));
  await T.sleep(150);
  const names = T.qa('.bpick .bp-row .gx-bp-n').map(n => n.textContent);
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  T.ok('A-Z sorts by name', names.join('|') === sorted.join('|'), names.slice(0, 4).join(','));
  T.click(seg('Last change'));
  await T.sleep(150);
  // keyboard: a single match + Enter switches to it
  T.type(input, 'local/b007');
  await T.sleep(150);
  T.ok('one match', count() === 1, count());
  T.key('Enter', {}, input);
  await T.until(async () => (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'local/b007', 8000);
  T.ok('Enter on the single match switches to it', (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'local/b007');
  await T.until(() => /local\/b007/.test(T.q('.sbar .sb-branch').textContent), 5000);
  T.ok('the status bar shows the new branch', /local\/b007/.test(T.q('.sbar .sb-branch').textContent), T.q('.sbar .sb-branch').textContent);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // a remote-only branch: checkout creates a local tracking branch
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.qa('.bpick .bp-row').length > 50, 10000);
  T.type(T.q('.bpick input'), 'remote-fix/b003');
  await T.sleep(200);
  const row = T.qa('.bpick .bp-row')[0];
  T.ok('remote-only branch found', row && /GitHub only/.test(row.textContent), row && row.textContent.slice(0, 100));
  T.click(row);
  await T.until(async () => (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'remote-fix/b003', 8000);
  T.ok('switched to the remote-only branch', (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'remote-fix/b003');
  T.ok('it tracks origin/remote-fix/b003', (await T.git(T.work, 'rev-parse', '--abbrev-ref', '@{upstream}')) === 'origin/remote-fix/b003');
  T.ok('its file is there', await T.exists(T.work + '\\r\\3.txt'));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // inline new-branch validation
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.q('.bpick'), 6000);
  T.click(T.qa('.bpick .btn').find(b => /New branch/.test(b.textContent)));
  await T.until(() => T.q('.bpick input.mono'), 3000);
  const input = T.q('.bpick input.mono');
  const hint = () => T.q('.bpick .gx-hint').textContent;
  const create = () => T.qa('.bpick .btn.primary').find(b => /Create branch/.test(b.textContent));
  T.type(input, 'main');
  await T.until(() => !/Checking/.test(hint()), 10000);
  for (const [name, re] of [['main', /already exists/], ['MAIN', /already exists/], ['local', /clashes with the existing branch local\//], ['local/b001/x', /clashes with the existing branch local\/b001/], ['a..b', /Two dots/], ['-x', /dash/], ['a.lock', /\.lock/], ['x'.repeat(201), /too long/]]) {
    T.type(input, name);
    await T.sleep(80);
    T.ok('refused inline: ' + name.slice(0, 20), re.test(hint()) && create().disabled, hint());
  }
  T.type(input, 'feature/new-from-default');
  await T.sleep(80);
  T.ok('a good name is fine', /This name is fine/.test(hint()) && !create().disabled, hint());
  const seg = T.qa('.bpick .gx-seg button');
  T.ok('start from offers main (latest) and the current branch', seg.length === 2 && /main/.test(seg[0].textContent) && /latest/.test(seg[0].textContent), seg.map(b => b.textContent).join(' / '));
  await T.assertLocal(T.work);
  await T.act(create());
  await T.until(async () => (await T.git(T.work, 'symbolic-ref', '--short', 'HEAD')) === 'feature/new-from-default', 8000);
  T.ok('created from the latest main and switched to it', (await T.git(T.work, 'rev-parse', 'HEAD')) === (await T.git(T.work, 'rev-parse', 'origin/main')));
  T.ok('it does not track main', !(await T.gitTry(T.work, 'rev-parse', '--abbrev-ref', '@{upstream}')).ok);
  T.health2('end of b2-e-branches');
  return T.sum();
}))()
