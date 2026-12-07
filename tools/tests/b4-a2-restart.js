// b4-a2: runs on the profile left behind by b4-a-controls (b4-bg.bat b4-a2-restart - b4-a-controls):
// every setting survived a full app restart, in the files and in the UI.
// ---
(async () => {
  await B.boot();
  const out = [];
  const exp = await B.json(B.work + '\\b4-expect.json');
  out.push(T.ok('profile of the previous run is in use', !!exp && /app-b4-a-controls/.test(B.profile), B.profile));
  if (!exp) return B.out([...out, T.sum()]);
  const s = (await B.json(B.state)).settings;
  out.push(T.ok('Studio settings on disk equal the state before the restart', B.eq(s, exp.settings), B.J(s).slice(0, 300)));
  out.push(T.ok('config.json equals the state before the restart', B.eq(await B.json(B.cfg), exp.config)));
  const g = await B.inv('cfg:studioGet');
  out.push(T.ok('cfg:studioGet returns the stored values', g.ok && Object.keys(exp.settings).every(k => B.eq(g.settings[k], exp.settings[k])), B.J(g.settings).slice(0, 300)));
  await T.until(() => T.qa('.phead').length > 0, 6000);
  out.push(T.ok('the project is still there', T.qa('.phead').length >= 1));
  await B.open('Tools');
  const perm = (id) => T.qa('.zs-win .zs-perm').find(p => (p.querySelector('code') || {}).firstChild.textContent.trim() === id);
  const state = ['read', 'write', 'edit', 'glob', 'bash', 'powershell'].map(id => perm(id).querySelector('.seg button.on').textContent.trim()[0]).join('');
  out.push(T.ok('after restart: tool switches', state === 'ABBABA', state));
  out.push(T.ok('after restart: zot limits', B.swOn('PowerShell tool') === true && B.swOn('Keep zot inside') === false && T.q('.zs-win input[aria-label="Shell timeout in seconds"]').value === '300' && B.swOn('Start chats without MCP') === true));
  await B.go('Models');
  out.push(T.ok('after restart: show reasoning on, threshold 85%', B.swOn('Show reasoning') === true && B.segVal('Auto-compact threshold') === '85%', `${B.swOn('Show reasoning')} ${B.segVal('Auto-compact threshold')}`));
  await B.go('Quality');
  out.push(T.ok('after restart: quality switches off', B.swOn('Responsive') === false && B.swOn('SEO') === false && B.swOn('Accessibility') === false));
  await B.go('Git');
  out.push(T.ok('after restart: git switches and branch list', B.swOn('Ask before pushing') === false && B.swOn('Confirm before merging') === false && B.eq(T.qa('.zs-win .zs-pill').map(p => p.textContent.trim()), ['main', 'production', 'release/*', 'hotfix/ünï'])));
  await B.go('Dev server');
  out.push(T.ok('after restart: dev switches', B.swOn('Start when a project opens') === true && B.swOn('Reachable from your network') === false));
  await B.go('Notifications');
  out.push(T.ok('after restart: notification switches', B.swOn('A task stopped') === false && B.swOn('Only when the window') === false));
  await B.close();
  out.push(T.health('restart'));
  return B.out([...out, T.sum()]);
})()
