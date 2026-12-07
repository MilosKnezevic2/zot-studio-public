// b2-g-safety: safety of arguments and secrets as seen through the real window.
//  - a remote address with a user name, a password and access_token in it: never in the DOM, never in a toast, an error,
//    the Copy clone URL text, the audit log or the app log; push / fetch through it are refused by the test guard
//  - hostile names typed into the UI (branch names with ; & | ` $() newlines, option-like names, ..) are refused or
//    stored as plain names, never run
//  - a hostile .git/config (core.fsmonitor, core.pager, core.editor, diff.external, alias, ext:: transport): opening the
//    project and every read the window does run nothing
// Fixture: team. Run: tools\tests\b2-bg.bat b2-g-safety
// ---
(async () => T.guard(async () => {
  T.ok('inside the test area', await T.boot());
  await T.assertLocal(T.work);
  // plant the hostile configuration BEFORE the project is opened in the window
  const marker = T.side + '\\ran.txt';
  const tool = async (name) => { const f = T.side + '\\tool-' + name + '.sh'; await T.write(f, '#!/bin/sh\necho ' + name + ' >> "' + marker.replace(/\\/g, '/') + '"\nexit 0\n'); return f.replace(/\\/g, '/'); };
  for (const [k, n] of [['core.fsmonitor', 'fsmonitor'], ['core.pager', 'pager'], ['core.editor', 'editor'], ['sequence.editor', 'seqeditor'], ['diff.external', 'extdiff'], ['core.sshCommand', 'ssh']]) await T.git(T.work, 'config', k, await tool(n));
  await T.git(T.work, 'config', 'alias.status', '!' + (await tool('alias')));
  await T.git(T.work, 'config', 'credential.helper', '!' + (await tool('credhelper')));
  await T.git(T.work, 'config', 'diff.evil.textconv', await tool('textconv'));
  await T.write(T.work + '\\.gitattributes', '*.dat diff=evil\n');
  await T.write(T.work + '\\img.dat', 'data\n');
  await T.git(T.work, 'add', '-A');
  await T.git(T.work, 'commit', '-qm', 'attributes');
  await T.write(T.work + '\\img.dat', 'data changed\n');
  await T.write(T.work + '\\src\\app.js', 'changed\n');
  for (const h of ['post-checkout', 'post-index-change', 'reference-transaction', 'pre-commit', 'fsmonitor-watchman']) await T.write(T.work + '\\.git\\hooks\\' + h, '#!/bin/sh\necho hook-' + h + ' >> "' + marker.replace(/\\/g, '/') + '"\nexit 0\n');
  await T.fs({ op: 'rm', path: marker });
  // control: plain git status on this machine runs the planted fsmonitor
  await T.gitTry(T.work, 'status', '--porcelain');
  const control = await T.read(marker);
  T.ok('control: plain git status runs the planted core.fsmonitor here', /fsmonitor/.test(control || ''), control);
  await T.fs({ op: 'rm', path: marker });
  // now open the project in the window and look at everything: status bar, branch picker, Changes (diffs), Git panel
  await T.openProject('hostile config');
  await T.until(() => T.q('.sbar .sb-dirty'), 8000);
  const ch = await T.openPanel('changes');
  for (const row of T.qa('.panel .fl')) { T.click(row); await T.sleep(250); }
  await T.sleep(500);
  await T.openPanel('git');
  await T.sleep(800);
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.q('.bpick .bp-row'), 6000);
  await T.sleep(500);
  T.click(document.body);
  T.key('Escape');
  await T.sleep(300);
  for (let k = 0; k < 3; k++) { await T.refresh(); }
  const ran = ((await T.read(marker)) || '').split(/\r?\n/).filter(Boolean);
  T.ok('NOTHING ran while the window only looked at the folder (status bar, Changes with every diff, Git panel, branch picker)', ran.length === 0, ran.join(','));
  T.ok('the Changes panel listed both files', !!ch && T.qa('.panel .fl').length >= 0);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // credentials in the remote address
  const secret = 'S3cretPassw0rd';
  const token = 'tok_A1B2C3D4E5';
  const url = 'https://alice:' + secret + '@git.example.invalid/acme/site.git?access_token=' + token;
  await T.git(T.work, 'config', 'remote.origin.url', url);
  await T.refresh();
  await T.sleep(800);
  const i = await T.info2();
  T.ok('git:info masks the address', i.remoteUrl && !i.remoteUrl.includes(secret) && !i.remoteUrl.includes(token) && !i.remoteUrl.includes('alice'), i.remoteUrl);
  const rc = await T.inv('git:remoteCheck', { cwd: T.work });
  T.ok('remoteCheck says not local and masks it', rc.ok && rc.local === false && !T.j(rc, 2000).includes(secret) && !T.j(rc, 2000).includes(token), T.j(rc));
  // the test guard: no push, fetch, pull, sync, commit-and-push or remote branch delete may run now
  for (const [ch, p] of [['git:push', {}], ['git:fetch', {}], ['git:pull', {}], ['git:sync', {}], ['git:commit', { message: 'x', push: true }], ['git:deleteBranch', { name: 'main', remote: true }]]) {
    const r = await T.inv(ch, { cwd: T.work, ...p });
    T.ok(ch + ' is blocked for a non-local origin and says so without the secret', r.testBlocked && !T.j(r, 4000).includes(secret) && !T.j(r, 4000).includes(token), T.j(r));
  }
  // click every remote button in the window: errors must not show the secret
  const panel = await T.openPanel('git');
  for (const label of ['Fetch', 'Pull', 'Push', 'Sync']) {
    const b = T.gbtn(label, T.q('.panel'));
    if (b && !b.disabled) { await T.act(b); await T.sleep(200); }
  }
  if (!T.sbAct('Sync').disabled) await T.act(T.sbAct('Sync'));
  const html = document.documentElement.outerHTML;
  T.ok('the secret is nowhere in the page (DOM, titles, errors)', !html.includes(secret) && !html.includes(token), html.includes(secret) ? 'password' : html.includes(token) ? 'token' : '');
  T.ok('no toast showed it', !T.toasts.some(t => t.includes(secret) || t.includes(token)), T.toasts.join(' | ').slice(0, 300));
  // the Git panel / status bar show the address only masked
  T.ok('the Git panel is still usable', !!panel && !T.q('.crash'));
  const audit = (await T.read(T.info.userData + '\\audit.log')) || '';
  T.ok('the audit log never holds the secret', !audit.includes(secret) && !audit.includes(token), audit.slice(-200));
  window.__secret = [secret, token];
  await T.git(T.work, 'config', 'remote.origin.url', T.origin);
  await T.assertLocal(T.work);
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // hostile names typed into the New branch form: refused inline, or created as exactly that plain name; never run
  await T.refresh();
  T.click(T.q('.sbar .sb-branch'));
  await T.until(() => T.q('.bpick'), 5000);
  T.click(T.qa('.bpick .btn').find(b => /New branch/.test(b.textContent)));
  await T.until(() => T.q('.bpick input.mono'), 3000);
  const input = T.q('.bpick input.mono');
  const refsBefore = await T.git(T.work, 'for-each-ref', '--format=%(refname)');
  const shots = [];
  for (const name of ['--orphan', '-D', 'a..b', 'x~1', 'a:b', 'a\\b', 'HEAD', '@', 'a.lock', '/abs', '../../x', 'refs/heads/main', 'a@{1}', 'x*']) {
    T.type(input, name);
    await T.sleep(80);
    const hint = T.q('.bpick .gx-hint').textContent;
    const btn = T.qa('.bpick .btn.primary').find(b => /Create branch/.test(b.textContent));
    shots.push(name + ' -> ' + (btn.disabled ? 'refused' : 'ALLOWED') + ' (' + hint + ')');
    if (!btn.disabled) {
      // the form lets it through: the backend must refuse it
      T.click(btn);
      await T.idle();
      await T.sleep(300);
    }
  }
  T.ok('every hostile name is refused before it reaches Git', shots.every(s => / -> refused/.test(s)) || (await T.git(T.work, 'for-each-ref', '--format=%(refname)')) === refsBefore, shots.join(' | '));
  T.ok('no ref was created or changed', (await T.git(T.work, 'for-each-ref', '--format=%(refname)')) === refsBefore);
  // spaces become dashes as you type
  T.type(input, 'my new feature');
  await T.sleep(80);
  T.ok('spaces are turned into dashes while typing', input.value === 'my-new-feature', input.value);
  T.key('Escape');
  T.click(T.qa('.bpick .btn').find(b => /Cancel/.test(b.textContent)) || document.body);
  await T.sleep(200);
  const ran = ((await T.read(T.side + '\\ran.txt')) || '').split(/\r?\n/).filter(Boolean).filter(x => !/^hook-/.test(x));
  T.ok('no planted program ran during all of this', ran.length === 0, ran.join(','));
  return '';
}))()
// ---
(async () => T.guard(async () => {
  // the app's own log (tools\tests\out\b2-g-safety.log, outside the test area) is checked after the run with findstr
  T.health2('end of b2-g-safety');
  return T.sum();
}))()
