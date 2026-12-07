// b4-k: every one of the 15 sections in a hostile state. tools\tests\b4-k.bat copies this file to one step file
// per "person" and starts them (the run name says which person it is):
//   b4-k-broken  (every JSON file broken, each with the marker; zot installed)
//   b4-k-nozot   (zot not installed, empty zot folder)
//   b4-k-nozotb  (zot not installed AND every file broken)
//   b4-k-skills / b4-k-mcp / b4-k-rules / b4-k-signed (the other people)
// For each section: no crash screen, no uncaught error, no sideways scroll, the close button reachable, some content,
// no secret marker anywhere in the DOM; broken files are reported with their path and never rewritten.
// ---
(async () => {
  await B.boot();
  const out = [];
  window.__label = (B.info.userData.match(/app-(b4-[\w-]+)/) || [])[1] || 'b4-k';
  const nozot = B.info.zotFound === false;
  // The file helper runs through the scripted zot, so it cannot work when zot is "not installed". Those checks are then
  // reported as NOT RUN instead of passing on empty data.
  window.__fsOk = !nozot && !!(await B.fs({ op: 'stat', path: B.work })).ok;
  const sum = async (p) => { const r = await B.fs({ op: 'tree', path: p }); return r.ok ? r.files.map(f => f.join(':')).sort().join('|') : null; };
  // fingerprints of everything zot owns, before Settings is opened
  window.__before = window.__fsOk ? { home: await sum(B.home) } : null;
  if (window.__fsOk) out.push(T.ok('the zot folder could be fingerprinted', window.__before.home !== null));
  await B.project();
  window.__nozot = nozot;
  out.push(`   ${window.__label}: zot ${nozot ? 'NOT installed' : 'installed (scripted)'}`);
  // long names: a project with a very long name, opened in Settings (footer must ellipsise)
  await B.open();
  const names = T.qa('.zs-nav-i').map(b => b.textContent.trim());
  out.push(T.ok('15 sections are listed', names.length === 15, names.join(' | ')));
  const bad = [];
  for (let i = 0; i < names.length; i++) {
    T.qa('.zs-nav-i')[i].click();
    await T.sleep(120);
    await B.settled(15000);
    const f = B.fits();
    const body = T.q('.zs-body');
    const crash = T.qa('.crash, .zs-crash, [data-crash]').length;
    if (f) bad.push(`${names[i]}: ${f}`);
    if (crash) bad.push(`${names[i]}: crash screen`);
    if (!body || body.textContent.trim().length < 20) bad.push(`${names[i]}: empty`);
    if (T.q('.zs-win .zs-skel')) bad.push(`${names[i]}: still loading after 15 s`);
    if (!T.onScreen('button[aria-label="Close settings"]')) bad.push(`${names[i]}: close button off screen`);
    if (document.documentElement.innerHTML.includes('ZZSECRETZZ')) bad.push(`${names[i]}: SECRET MARKER IN THE DOM`);
  }
  out.push(T.ok('every section opens, shows something, fits and has no secret', bad.length === 0, bad.join(' || ')));
  out.push(T.health('all sections'));
  return B.out(out);
})()
// ---
(async () => {
  // the states that have to be explained, not just survived
  const out = [];
  const text = () => T.q('.zs-win').textContent;
  if (window.__nozot) {
    // Accounts reads auth.json itself and needs no zot to LIST sign-ins; saving a key needs zot and must say so.
    await B.go('Accounts');
    out.push(T.ok('nozot: Accounts still lists the providers (it reads auth.json, not zot)', T.qa('.zs-win .zs-prov').length > 10 && !T.q('.zs-win .zs-skel')));
    T.click(T.text('button', 'Add key', B.provIn('API keys', 'OpenRouter'))); await T.until(() => B.dlg(), 4000);
    T.type(T.q('.zs-dlg input[aria-label="API key"]'), 'sk-or-v1-nozot-test-key-123'); await T.sleep(40); B.submit();
    await T.until(() => B.dlgErr().length > 0, 8000);
    out.push(T.ok('nozot: saving a key says zot was not found, the dialog stays open', /zot was not found/i.test(B.dlgErr()) && !!B.dlg(), B.dlgErr()));
    await B.esc();
    await B.go('Models');
    out.push(T.ok('nozot: Models says zot is missing and offers Retry', /zot was not found/i.test(text()) && !!T.text('.zs-win button', 'Retry')));
    await B.go('About');
    out.push(T.ok('nozot: About says zot is missing', /zot was not found/i.test(text())));
  }
  if (/-k-(broken|nozotb)$/.test(window.__label)) {
    await B.go('Models');
    out.push(T.ok('broken config.json: Models names the file and does not offer to save over it', text().includes(B.cfg) && /left untouched|not valid JSON/i.test(text()), text().slice(0, 200)));
    await B.go('MCP');
    out.push(T.ok('broken mcp.json: MCP names both files as invalid', text().includes(B.mcpFile) && /not valid JSON|must be an object|does not contain/i.test(text())));
    await B.go('Accounts');
    out.push(T.ok('broken auth.json: Accounts warns and still lists the providers', /auth/i.test(text()) && /not valid|could not be read|left untouched|broken/i.test(text()) && T.qa('.zs-win .zs-prov').length > 10));
    await B.go('Activity');
    out.push(T.ok('a garbage audit.log: the Activity log opens (garbage lines skipped)', !T.q('.zs-win .zs-skel') && !T.qa('.crash').length));
    // try to change things: every writer refuses, nothing is rewritten
    const r = [await B.inv('cfg:setConfig', { patch: { show_reasoning: true } }), await B.inv('cfg:mcpAdd', { scope: 'user', name: 'k', transport: 'stdio', command: 'node x' }), await B.inv('cfg:signOut', { provider: 'anthropic' }), await B.inv('cfg:setSkillEnabled', { path: B.home + '\\skills\\x\\SKILL.md', enabled: false })];
    out.push(T.ok('every writer refuses a broken file', r.every(x => x.ok === false), B.J(r.map(x => x.ok))));
    out.push(T.ok('...and no answer quotes the content of a broken file (marker)', !JSON.stringify(r).includes('ZZSECRETZZ')));
  }
  out.push(T.health('states'));
  return B.out(out);
})()
// ---
(async () => {
  // long names and keyboard: a very long project name is cut, Tab never leaves the window
  const out = [];
  if (!window.__fsOk) { out.push('   NOT RUN (zot not installed, no file helper): long project name'); return B.out(out); }
  const long = B.work + '\\' + 'a-project-with-a-really-long-folder-name-that-goes-on-and-on-ünï-🚀-'.repeat(2).slice(0, 120);
  await B.fs({ op: 'mkdir', path: long });
  await B.close();
  out.push(T.ok('the long-named project was added', !!(await B.project(long))));
  await B.open('Rules');
  const foot = T.q('.zs-foot');
  const fr = foot.getBoundingClientRect(), wr = B.win().getBoundingClientRect();
  out.push(T.ok('a 120-character project name stays inside the footer and the window', fr.right <= wr.right + 1 && B.fits() === '', `${Math.round(fr.right)} <= ${Math.round(wr.right)} ${B.fits()}`));
  const items = T.qa('.zs-win .zs-item-d.one');
  out.push(T.ok('long paths in the Rules list are cut with an ellipsis', items.length > 0 && items.every(e => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis')));
  // 40 Tabs: focus is always inside Settings
  let outside = 0;
  for (let i = 0; i < 40; i++) { T.key('Tab', {}, document.activeElement || window); await T.sleep(10); if (!B.win().contains(document.activeElement)) outside++; }
  out.push(T.ok('40 presses of Tab: focus never leaves Settings', outside === 0, outside + ' times outside'));
  await B.close();
  out.push(T.health('long names'));
  return B.out(out);
})()
// ---
(async () => {
  // nothing zot owns was changed by just looking (opening every section, reading, refreshing)
  const out = [];
  if (!window.__fsOk) {
    out.push('   NOT RUN (zot not installed, no file helper): zot folder unchanged, marker search of the profile');
    out.push(T.health('end'));
    return B.out([...out, T.sum()]);
  }
  const sum = async (p) => { const r = await B.fs({ op: 'tree', path: p }); return r.ok ? r.files.map(f => f.join(':')).sort().join('|') : null; };
  const home = await sum(B.home);
  out.push(T.ok('the zot folder could be read again', home !== null));
  const changed = home === window.__before.home ? [] : home.split('|').filter(x => !window.__before.home.split('|').includes(x)).map(x => x.split(':')[0]);
  // fake-argv.jsonl / fake-models-calls.txt are written by the scripted zot itself and are not zot's files
  const real = changed.filter(f => !/^(fake-argv\.jsonl|fake-models-calls\.txt|sessions\/)/.test(f));
  out.push(T.ok('no file of the zot folder was created or changed by opening and reading every section', real.length === 0, real.join(', ')));
  const g = await B.grep(B.profile, ['zot-home/auth.json', 'zot-home/mcp-auth.json', 'zot-home/config.json', 'zot-home/mcp.json', 'zot-home/models.json', 'zot-home/mcp.json.studio-bak']);
  out.push(T.ok('the secret marker is in no other file of the profile (state, logs, storage, audit)', g.ok && g.hits.length === 0, B.J({ hits: g.hits, scanned: g.scanned })));
  out.push(T.health('end'));
  return B.out([...out, T.sum()]);
})()
