// b4-h: Quality guard, Git safety, Dev server, Notifications: each switch is stored AND consumed by the code that
// is supposed to read it, end to end in the real window. Run: b4-bg.bat b4-h-guard - - fresh   (b4-h-guard.env.bat
// allows local git, so the Git panel works against a local bare repository; nothing ever reaches the network).
// What b4-f-run already covers (tool flags, --no-mcp, quality goals in --append-system-prompt, page check on/off) is
// not repeated here.
// ---
(async () => {
  await B.boot();
  const out = [];
  // a local repository with a local bare "remote" and three branches, all inside the test folder
  const W = B.work;
  window.__W = W;
  out.push(T.ok('the run is isolated', /zot-studio-test/.test(W) && /zot-studio-test/.test(B.home)));
  await B.write(W + '\\index.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>H fixture</title></head><body><h1>H</h1></body></html>');
  await B.write(W + '\\README.md', '# h\n');
  const g = (args) => B.inv('git:init', { cwd: W }).then(() => args);
  await g();
  const p = await B.project();
  out.push(T.ok('the folder is a web project with Git', !!p && !!p.dev, B.J(p && p.dev)));
  // first commit through Studio's own channel (local only)
  const c1 = await B.inv('git:commit', { cwd: W, message: 'first' });
  out.push(T.ok('first commit (local)', c1.ok, B.J(c1).slice(0, 200)));
  for (const b of ['production', 'hotfix/one', 'feature-x', 'feature-y']) { const r = await B.inv('git:newBranch', { cwd: W, name: b }); if (!r.ok) out.push('   newBranch ' + b + ': ' + B.J(r).slice(0, 160)); }
  const co = await B.inv('git:checkout', { cwd: W, name: 'main' });
  const info = await B.inv('git:info', { cwd: W });
  out.push(T.ok('back on the default branch', info.ok && (info.branch === 'main' || info.branch === 'master'), B.J({ co: co.ok, branch: info.branch, def: info.defaultBranch })));
  window.__def = info.branch;
  return B.out(out);
})()
// ---
(async () => {
  // git.protectedBranches: the delete dialog of the Git panel only offers branches that are NOT protected
  const out = [];
  const offered = async () => {
    T.click(T.qa('.tabs button, button').find(b => /^\s*Git\s*$/.test(b.textContent) && b.title === 'Git and GitHub'));
    await T.until(() => T.qa('.gbtn').some(b => /Delete a branch|Delete branch/.test(b.textContent)), 8000);
    T.click(T.qa('.gbtn').find(b => /Delete a branch|Delete branch/.test(b.textContent)));
    const sel = await T.until(() => T.q('select[aria-label="Branch to delete"]') || (T.q('.modal') && /no local branch/i.test(T.q('.modal').textContent) ? 'none' : null), 8000);
    const names = sel && sel !== 'none' ? [...sel.options].map(o => o.value).filter(Boolean) : [];
    T.click(T.qa('.modal button').find(b => b.textContent.trim() === 'Cancel')); await T.sleep(200);
    T.click(T.qa('button').find(b => b.title === 'Git and GitHub')); await T.sleep(200);
    return names.sort();
  };
  await B.inv('cfg:studioSet', { patch: { 'git.protectedBranches': ['main', 'master'] } });
  await T.sleep(400);
  let n = await offered();
  out.push(T.ok('default list: production, hotfix/one and the features can be deleted', B.eq(n, ['feature-x', 'feature-y', 'hotfix/one', 'production']), B.J(n)));
  // through the real Settings editor
  await B.open('Git');
  const inp = () => T.q('.zs-win input[aria-label="Add branch"]');
  // a synthetic Enter does not submit a form, so the form is submitted the way the browser does on Enter
  for (const v of ['production', 'hotfix/*']) { T.type(inp(), v); await T.sleep(40); inp().form.requestSubmit(); await T.until(() => T.qa('.zs-win .zs-pill').some(x => x.textContent.trim() === v) && !T.q('.zs-win .zs-list button[type=submit]').disabled, 4000); await T.sleep(300); }
  out.push(T.ok('the editor stored both', B.eq((await B.inv('cfg:studioGet')).settings['git.protectedBranches'], ['main', 'master', 'production', 'hotfix/*'])));
  await B.close(); await T.sleep(500);
  n = await offered();
  out.push(T.ok('git.protectedBranches is consumed: production and hotfix/* are no longer offered for deletion', B.eq(n, ['feature-x', 'feature-y']), B.J(n)));
  // the backend refuses only main/master/default/release/*: a custom protected branch is protected by the UI only
  const d = await B.inv('git:deleteBranch', { cwd: window.__W, name: 'production' });
  out.push('   NOTE git:deleteBranch production called directly: ' + B.J({ ok: d.ok, protected: !!d.protected }).slice(0, 120) + ' (git.cjs protects only main/master/default/release/*; the list is enforced in the UI)');
  window.__prodDeleted = !!d.ok;
  return B.out(out);
})()
// ---
(async () => {
  // git.confirmPushDefault: Push on a protected branch asks first; switched off, it does not
  const out = [];
  const W = window.__W;
  // a local bare remote, so Push is enabled (git:setRemote/push are allowed for local folders by the env file)
  // a sibling of the work folder (inside %TEMP%\zot-studio-test, outside the repository)
  const R = W + '-remote.git';
  window.__R = R;
  // b4-bg.bat wipes only work-<name>: a remote left by an earlier run would already hold pushed branches
  await B.fs({ op: 'rm', path: R });
  const init = await B.fs({ op: 'gitbare', path: R });
  const sr = await B.inv('git:setRemote', { cwd: W, url: R });
  out.push('   remote: ' + B.J({ init: init.ok, setRemote: sr.ok, err: sr.error }).slice(0, 200));
  await B.inv('git:checkout', { cwd: W, name: window.__def });
  await T.sleep(600);
  const openGit = async () => { if (!T.q('.gactions')) T.click(T.qa('button').find(b => b.title === 'Git and GitHub')); await T.until(() => T.q('.gactions'), 6000); await T.sleep(300); };
  const pushBtn = () => T.qa('.gactions .gbtn').find(b => /^Push/.test(b.textContent.trim()));
  await openGit();
  const pb = await T.until(() => pushBtn() && !pushBtn().disabled ? pushBtn() : null, 8000);
  out.push(T.ok('Push is available on the default branch', !!pb, pushBtn() ? 'disabled=' + pushBtn().disabled : 'no button'));
  if (pb) {
    await B.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': true } }); await T.sleep(500);
    pb.click(); await T.sleep(400);
    const m = T.q('.modal');
    out.push(T.ok('confirmPushDefault ON: pushing to a protected branch asks first and names it', !!m && /protected branch/.test(m.textContent) && m.textContent.includes(window.__def), m ? m.textContent.slice(0, 120) : 'no dialog'));
    if (m) { T.click(T.qa('.modal button').find(b => b.textContent.trim() === 'Cancel')); await T.sleep(300); }
    const remoteRefs = await B.fs({ op: 'gitq', path: R, args: ['for-each-ref'] });
    out.push(T.ok('Cancel pushed nothing', remoteRefs.ok && remoteRefs.out.trim() === '', B.J(remoteRefs).slice(0, 160)));
    await B.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': false } }); await T.sleep(600);
    pushBtn().click(); await T.sleep(400);
    out.push(T.ok('confirmPushDefault OFF: no question (the setting is consumed)', !T.q('.modal') || !/protected branch/.test(T.q('.modal').textContent), T.q('.modal') ? T.q('.modal').textContent.slice(0, 80) : 'no dialog'));
    await T.until(() => !pushBtn() || !pushBtn().querySelector('.spin'), 8000);
    await B.inv('cfg:studioSet', { patch: { 'git.confirmPushDefault': true } });
    // a custom protected branch is asked about too (isProtected reads git.protectedBranches)
    await B.inv('git:checkout', { cwd: W, name: 'hotfix/one' });
    await B.write(W + '\\hot.txt', 'x'); await B.inv('git:commit', { cwd: W, message: 'hot' });
    await T.sleep(800);
    const pb2 = await T.until(() => pushBtn() && !pushBtn().disabled ? pushBtn() : null, 8000);
    if (pb2) { pb2.click(); await T.sleep(400); }
    out.push(T.ok('a branch matching hotfix/* from the Settings list is asked about too', !!T.q('.modal') && /hotfix\/one/.test(T.q('.modal').textContent), T.q('.modal') ? T.q('.modal').textContent.slice(0, 80) : 'no dialog'));
    if (T.q('.modal')) { T.click(T.qa('.modal button').find(b => b.textContent.trim() === 'Cancel')); await T.sleep(300); }
  }
  T.click(T.qa('button').find(b => b.title === 'Git and GitHub')); await T.sleep(200);
  out.push(T.health('git safety'));
  return B.out(out);
})()
// ---
(async () => {
  // quality switches consumed by the window: the quality card under an answer and the new-chat promise
  const out = [];
  await B.inv('git:checkout', { cwd: window.__W, name: window.__def });
  await B.inv('cfg:studioSet', { patch: { 'quality.responsive': true, 'quality.seo': true, 'quality.a11y': true } });
  await T.sleep(400);
  T.key('n', { ctrlKey: true }, window); await T.sleep(500);
  const guard = () => (T.q('.nc-guard') || {}).textContent || '';
  out.push(T.ok('all on: the new-chat screen names the checks', /SEO/.test(guard()) && /Accessibility/.test(guard()), guard()));
  await B.send('a task for the quality card');
  await T.sleep(600);
  const card = () => T.q('.qcard, .quality-card, [data-quality-card]') || T.qa('.thread *').find(e => /SEO basics|Page check|layout/i.test(e.textContent || '') && e.children.length < 40 && /card/i.test(e.className || ''));
  const hadCard = !!card();
  out.push(T.ok('responsive or SEO on: the quality card is shown under the answer', hadCard));
  await B.inv('cfg:studioSet', { patch: { 'quality.responsive': false, 'quality.seo': false } });
  await T.sleep(700);
  out.push(T.ok('responsive and SEO off: the card is gone (App.jsx reads both)', !card()));
  await B.inv('cfg:studioSet', { patch: { 'quality.a11y': false } });
  await T.sleep(400);
  T.key('n', { ctrlKey: true }, window); await T.sleep(500);
  out.push(T.ok('all three off: the new-chat screen promises nothing', !T.q('.nc-guard'), guard()));
  await B.inv('cfg:studioSet', { patch: { 'quality.responsive': true, 'quality.seo': true, 'quality.a11y': true } });
  out.push(T.health('quality'));
  return B.out(out);
})()
// ---
(async () => {
  // dev.autoStart: off = opening a web project starts nothing; on = it starts once (localhost only)
  const out = [];
  const stopAll = async () => { const l = await B.inv('dev:list'); for (const s of (l.servers || [])) await B.inv('dev:stop', { id: s.id }); };
  await stopAll();
  await B.inv('cfg:studioSet', { patch: { 'dev.autoStart': false, 'dev.lan': false } });
  await B.write(window.__W + '\\site2\\index.html', '<!doctype html><title>auto</title><h1>auto</h1>');
  const p2 = await B.inv('projects:create', { mode: 'existing', path: window.__W + '\\site2', github: 'none', git: false });
  out.push(T.ok('dev.lan off: the new web project is saved with lan false', p2.ok && p2.project.dev && p2.project.dev.lan === false, B.J(p2.project && p2.project.dev)));
  await B.project(window.__W + '\\site2');
  await T.sleep(3500);
  let st = await B.inv('dev:status', { id: p2.project.id });
  out.push(T.ok('dev.autoStart OFF: opening the project starts no server', !st.running, B.J({ running: st.running })));
  await B.inv('cfg:studioSet', { patch: { 'dev.autoStart': true } });
  await B.write(window.__W + '\\site3\\index.html', '<!doctype html><title>auto3</title><h1>auto3</h1>');
  const p3 = await B.inv('projects:create', { mode: 'existing', path: window.__W + '\\site3', github: 'none', git: false });
  await B.project(window.__W + '\\site3');
  let ok3 = false;
  for (let i = 0; i < 30 && !ok3; i++) { st = await B.inv('dev:status', { id: p3.project.id }); ok3 = !!st.running; if (!ok3) await T.sleep(300); }
  out.push(T.ok('dev.autoStart ON: opening a web project starts its dev server once', ok3, B.J({ running: st.running, url: st.url })));
  out.push(T.ok('...bound to this computer only (dev.lan off)', !st.lanUrl || /127\.0\.0\.1|localhost/.test(st.url || ''), B.J({ url: st.url, lanUrl: st.lanUrl })));
  await stopAll();
  await B.inv('cfg:studioSet', { patch: { 'dev.autoStart': false, 'dev.lan': true } });
  return B.out(out);
})()
// ---
(async () => {
  // notifications and dead keys. Notifications are switched off by main.cjs in test mode (TESTING), so only the
  // reading of the keys can be shown here; the store and its readers are listed in the report.
  const out = [];
  const g = await B.inv('cfg:studioGet');
  for (const k of ['notify.finished', 'notify.failed', 'notify.onlyWhenUnfocused']) out.push(T.ok(`${k} is stored with its default`, g.settings[k] === true));
  await B.open('Notifications');
  await B.flip('A task finished');
  out.push(T.ok('the switch stores notify.finished', (await B.inv('cfg:studioGet')).settings['notify.finished'] === false));
  await B.flip('A task finished');
  // dead keys: accepted by the backend, no control, no reader anywhere in src/ or electron/
  const dead = ['quality.blockCommitOnFail', 'git.branchPattern', 'data.crashRecovery', 'data.autoBackupDays'];
  const r = await B.inv('cfg:studioSet', { patch: { 'quality.blockCommitOnFail': true } });
  out.push(T.ok('quality.blockCommitOnFail can be stored...', r.ok, B.J(r).slice(0, 100)));
  await B.write(window.__W + '\\bad.txt', 'x');
  const c = await B.inv('git:commit', { cwd: window.__W, message: 'with blockCommitOnFail on' });
  out.push('   DEAD SETTING quality.blockCommitOnFail=true: a commit still goes through (' + B.J({ ok: c.ok }) + '); nothing reads the key');
  out.push(T.ok('no Settings control promises any of the dead keys', !/block.*commit|branch name pattern|crash recovery|every \d+ days/i.test(T.q('.zs-win').textContent)));
  await B.inv('cfg:studioSet', { patch: { 'quality.blockCommitOnFail': false } });
  await B.close();
  out.push('   dead keys (stored, no control, no reader): ' + dead.join(', '));
  out.push(T.health('end'));
  return B.out([...out, T.sum()]);
})()
