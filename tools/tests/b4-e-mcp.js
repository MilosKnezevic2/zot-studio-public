// b4-e: MCP servers. 28 servers of every transport with project overrides and broken entries, the add form,
// enable/disable, exposure, remove with confirm, project vs user file, secret values never shown anywhere.
// Person: "mcp".
// ---
(async () => {
  await B.boot();
  const out = [];
  B.pmcp = B.work + '\\.zot\\mcp.json';
  window.__u0 = await B.json(B.mcpFile); window.__p0 = await B.json(B.pmcp);
  await B.project();
  await B.open('MCP');
  const want = +(await B.read(B.work + '\\b4-mcp-count.txt'));
  const m = await B.inv('cfg:mcp', { cwd: B.work });
  window.__row = (name) => T.qa('.zs-win .zs-card > .zs-item').find(x => x.querySelector('.zs-item-n b').textContent === name);
  const row = window.__row;
  out.push(T.ok(`all ${want} configured servers are listed`, m.ok && m.servers.length === want && T.qa('.zs-win .zs-card > .zs-item').length === want && want >= 25, `${m.servers.length}/${T.qa('.zs-win .zs-card > .zs-item').length}`));
  const head = T.qa('.zs-win .zs-group-ht span').map(s => s.textContent).find(t => /configured/.test(t));
  out.push(T.ok('the header counts on and configured', head === `${m.servers.filter(s => s.enabled).length} on, ${want} configured`, head));
  const tr = (n) => row(n).querySelector('.zs-item-n .zs-badge').textContent;
  out.push(T.ok('every transport is recognised (stdio, http, sse; type/transport aliases)', tr('stdio-0') === 'stdio' && tr('http-0') === 'http' && tr('sse-old') === 'sse' && tr('typed-http') === 'http' && tr('streamable') === 'http' && tr('proj-stdio') === 'stdio'));
  out.push(T.ok('a project entry with its own command replaces mine', /Project/.test(row('shared').textContent) && /Replaces mine/.test(row('shared').textContent) && /project-version p/.test(row('shared').textContent)));
  out.push(T.ok('a project entry without a definition only adjusts mine (off here, although on for me)', /Mine/.test(row('partial').textContent) && /Adjusted by project/.test(row('partial').textContent) && row('partial').querySelector('[role=switch]').getAttribute('aria-checked') === 'false' && row('partial').querySelector('select').value === 'direct'));
  out.push(T.ok('disabled and hidden servers show their state', row('off-server').querySelector('[role=switch]').getAttribute('aria-checked') === 'false' && row('off-server').querySelector('select').value === 'direct' && row('hidden-one').querySelector('select').value === 'hidden'));
  const prob = (n) => /Problem/.test(row(n).textContent) ? row(n).querySelector('.zs-item-d').textContent : '';
  out.push(T.ok('broken entries are flagged with a reason instead of hidden', /collides with my-server/.test(prob('my_server')) && /neither a command nor a URL/.test(prob('no-def')) && /may only contain/.test(prob('bad name!')) && /neither/.test(prob('not-an-object')), [prob('my_server'), prob('no-def'), prob('bad name!')].join(' | ')));
  out.push(T.ok('a command with a space in an argument is shown', /npx -y @example\/server-0 --root C:\\Program Files\\Some Dir/.test(row('stdio-0').textContent)));
  // secrets
  out.push(T.ok('NO secret value in the list (DOM)', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  out.push(T.ok('NO secret value in what the backend returns', !JSON.stringify(m).includes('ZZSECRETZZ')));
  out.push(T.ok('a token passed as an argument is masked', /--api-key=\*\*\* --token \*\*\* API_KEY=\*\*\* --port 8080 --auth-header \$\{REF_OK\} https:\/\/h\.example\.com\/x\?sig=\*\*\*/.test(row('arg-secret').textContent), row('arg-secret').querySelector('.zs-item-d').textContent.split('ZZSECRETZZ').join('<M>')));
  out.push(T.ok('user, password and query values in a URL are masked', /https:\/\/typed\.example\.com\/mcp\?key=\*\*\*&plain=\*\*\*/.test(row('typed-http').textContent), row('typed-http').querySelector('.zs-item-d').textContent.split('ZZSECRETZZ').join('<M>')));
  // details
  const open = async (n) => { T.click(`.zs-win button[aria-label="Details of ${n}"]`); await T.sleep(120); return T.q('.zs-win .zs-sub'); };
  let d = await open('http-0');
  out.push(T.ok('details of a URL server: header NAMES only', /Authorization, X-Api-Key \(values are not shown\)/.test(d.textContent) && d.textContent.includes(B.mcpFile) && !d.textContent.includes('ZZSECRETZZ'), d.textContent.split('ZZSECRETZZ').join('<M>').slice(0, 200)));
  d = await open('stdio-3');
  out.push(T.ok('details of a command server: variable NAMES only; only one details panel open at a time', /TOKEN_3, PLAIN \(values are not shown\)/.test(d.textContent) && T.qa('.zs-win .zs-sub').length === 1));
  d = await open('streamable');
  out.push(T.ok('an OAuth server says how to sign in, without its client secret', /Uses OAuth/.test(d.textContent) && !d.textContent.includes('ZZSECRETZZ')));
  d = await open('partial');
  out.push(T.ok('an adjusted server names both files and offers to drop the project setting', d.textContent.includes(B.mcpFile) && d.textContent.includes(B.pmcp) && !!T.text('button', 'Remove the project setting', d)));
  T.click(T.text('button', 'Copy file path', d)); await T.sleep(120);
  out.push(T.ok('Copy file path confirms', /Path copied/.test(B.toast())));
  T.click('.zs-win button[aria-label="Details of partial"]'); await T.sleep(100);
  out.push(T.ok('the details panel closes again', T.qa('.zs-win .zs-sub').length === 0));
  out.push(T.ok('28 rows with long commands: nothing sticks out, no sideways scroll', B.fits() === '', B.fits()));
  out.push(T.health('mcp list'));
  return B.out(out);
})()
// ---
(async () => {
  // the add form: every field
  const out = [];
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg());
  const ins = () => T.qa('.zs-dlg input');
  const err = () => B.dlgErr();
  const fill = async (name, target, token) => { T.type(ins()[0], name); if (target !== undefined) T.type(ins()[1], target); if (token !== undefined && ins()[2]) T.type(ins()[2], token); await T.sleep(40); B.submit(); await T.sleep(160); };
  out.push(T.ok('the form offers both scopes when a project is open, three types and three tool settings', B.seg('Scope').querySelectorAll('button').length === 2 && B.seg('Transport').querySelectorAll('button').length === 3 && T.q('.zs-dlg select').options.length === 3));
  await fill('', '');
  out.push(T.ok('empty form: both fields explained', /Give the server a name/.test(err()) && /Enter the command/.test(err()), err()));
  for (const [bad, why] of [['has space', /letters, digits/], ['dot.name', /letters, digits/], ['ünï', /letters, digits/], ['a/b', /letters, digits/], ['<b>x</b>', /letters, digits/]]) { await fill(bad, 'npx x'); out.push(T.ok(`name "${bad}" refused`, why.test(err()) && !!B.dlg(), err())); }
  out.push(T.ok('the name field cannot take more than 40 characters', ins()[0].maxLength === 40));
  await fill('stdio-0', 'npx x');
  out.push(T.ok('duplicate name refused', /already exists/.test(err()), err()));
  await fill('http_0', 'npx x');
  out.push(T.ok('a name that only differs by dash/underscore is refused (zot would skip it)', /already exists \(dashes and underscores count as the same\)/.test(err()), err()));
  await fill('STDIO-0', 'npx "unclosed quote');
  out.push(T.ok('an unclosed quote in the command is refused by the backend, the dialog stays', /quote in the command is never closed/.test(err()) && !!B.dlg(), err()));
  // URL type
  await B.segPick('Transport', 'Remote URL');
  out.push(T.ok('switching the type clears old errors and shows the token field', err() === '' && ins().length === 3));
  for (const bad of ['example.com/mcp', 'ftp://example.com/x', 'javascript:alert(1)', 'file:///C:/Windows/win.ini', 'http://', 'https://exa mple.com']) { await fill('new-url', bad); out.push(T.ok(`URL "${bad}" refused`, /full address that starts with http/.test(err()) && !!B.dlg(), err())); }
  await fill('new-url', 'https://user:pw@example.com/mcp');
  out.push(T.ok('a URL with a user name and password is refused', /user name or password/.test(err()) && !!B.dlg(), err()));
  await fill('new-url', 'https://example.com/mcp', 'Bearer ' + B.M);
  out.push(T.ok('a pasted token instead of a variable name is refused', /NAME of an environment variable/.test(err()) && !!B.dlg(), err().split(B.M).join('<M>')));
  await fill('new-url', 'https://example.com/mcp', 'sk-' + B.M);
  out.push(T.ok('...in every shape', /NAME of an environment variable/.test(err()) && !!B.dlg()));
  out.push(T.ok('nothing was written by all these attempts', B.eq(await B.json(B.mcpFile), window.__u0) && B.eq(await B.json(B.pmcp), window.__p0)));
  // valid URL server, for me
  B.pick('.zs-dlg select', 'direct');
  await fill('new-url', '  https://example.com/mcp?x=1  ', 'DOCS_TOKEN');
  await T.until(() => !B.dlg(), 6000); await T.sleep(250);
  let u = await B.json(B.mcpFile);
  out.push(T.ok('valid URL server saved to MY file with the token as a ${NAME} reference', !B.dlg() && B.eq(u.mcpServers['new-url'], { url: 'https://example.com/mcp?x=1', headers: { Authorization: 'Bearer ${DOCS_TOKEN}' }, exposure: 'direct' }), B.J(u.mcpServers['new-url'])));
  const rest = { ...u.mcpServers }; delete rest['new-url'];
  out.push(T.ok('nothing else in the file changed', B.eq(rest, window.__u0.mcpServers) && B.eq(u.someOtherTopLevel, [1, 2]) && B.eq(await B.json(B.pmcp), window.__p0)));
  out.push(T.ok('the new server shows up in the list and a toast confirms', !!window.__row('new-url') && /MCP server new-url added/.test(B.toast()), B.toast()));
  // command with quotes and spaces, for the project
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg());
  await B.segPick('Scope', 'This project only');
  await fill('quoted-cmd', '"C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\server.js" --name "two words" \'single quoted\' plain');
  await T.until(() => !B.dlg(), 6000); await T.sleep(250);
  const p = await B.json(B.pmcp);
  out.push(T.ok('a command with quotes and spaces becomes one program plus arguments, in the PROJECT file', B.eq(p.mcpServers['quoted-cmd'], { command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\my tools\\server.js', '--name', 'two words', 'single quoted', 'plain'] }), B.J(p.mcpServers['quoted-cmd'])));
  u = await B.json(B.mcpFile);
  out.push(T.ok('the project server is not in my file, and the project note is kept', !('quoted-cmd' in u.mcpServers) && p.projectNote === 'keep'));
  out.push(T.ok('it is listed as a Project server', /Project/.test(window.__row('quoted-cmd').textContent)));
  // SSE
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg());
  await B.segPick('Transport', 'Remote URL (older SSE)');
  B.pick('.zs-dlg select', 'hidden');
  await fill('new-sse', 'http://127.0.0.1:9/sse');
  await T.until(() => !B.dlg(), 6000); await T.sleep(250);
  out.push(T.ok('an SSE server is written with transport: sse', B.eq((await B.json(B.mcpFile)).mcpServers['new-sse'], { url: 'http://127.0.0.1:9/sse', transport: 'sse', exposure: 'hidden' })));
  // cancel and Esc write nothing
  const before = await B.read(B.mcpFile);
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg());
  T.type(ins()[0], 'never-saved'); T.type(ins()[1], 'npx x'); await B.esc();
  out.push(T.ok('Esc closes the form without saving', !B.dlg() && (await B.read(B.mcpFile)) === before));
  out.push(T.ok('the pasted token is nowhere in the page', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  out.push(T.health('mcp add'));
  return B.out(out);
})()
// ---
(async () => {
  // enable / disable / exposure: the right file, only the one field
  const out = [];
  const row = window.__row;
  const flip = async (n) => { const s = row(n).querySelector('[role=switch]'); const b = s.getAttribute('aria-checked'); s.click(); await T.until(() => { const x = row(n).querySelector('[role=switch]'); return !x.disabled && x.getAttribute('aria-checked') !== b; }, 6000); await T.sleep(100); };
  const expo = async (n, v) => { B.pick(row(n).querySelector('select'), v); await T.until(() => { const x = row(n).querySelector('select'); return !x.disabled && x.value === v; }, 6000); await T.sleep(100); };
  let u1 = await B.json(B.mcpFile); let p1 = await B.json(B.pmcp);
  await flip('stdio-1');
  let u = await B.json(B.mcpFile);
  out.push(T.ok('disable a server of mine: enabled false in MY file, every secret value still there', u.mcpServers['stdio-1'].enabled === false && u.mcpServers['stdio-1'].env.TOKEN_1 === '@@M@@-env-1' && B.eq({ ...u.mcpServers, 'stdio-1': 0 }, { ...u1.mcpServers, 'stdio-1': 0 }) && B.eq(await B.json(B.pmcp), p1)));
  await expo('stdio-1', 'direct');
  u = await B.json(B.mcpFile);
  out.push(T.ok('exposure Always listed -> exposure: direct', u.mcpServers['stdio-1'].exposure === 'direct' && u.mcpServers['stdio-1'].enabled === false));
  await expo('stdio-1', 'hidden'); await expo('stdio-1', 'deferred'); await flip('stdio-1');
  u = await B.json(B.mcpFile);
  out.push(T.ok('hidden, on demand and enabled again are written explicitly', u.mcpServers['stdio-1'].exposure === 'deferred' && u.mcpServers['stdio-1'].enabled === true));
  out.push(T.ok('unknown fields of a server survive a change (off-server)', B.eq(u.mcpServers['off-server'], window.__u0.mcpServers['off-server'])));
  // the adjusted server: changes go to the project file
  u1 = await B.read(B.mcpFile);
  await flip('partial');
  let p = await B.json(B.pmcp);
  out.push(T.ok('enabling an adjusted server writes enabled: true into the PROJECT file, my file is untouched', B.eq(p.mcpServers.partial, { enabled: true }) && (await B.read(B.mcpFile)) === u1, B.J(p.mcpServers.partial)));
  await expo('partial', 'deferred');
  p = await B.json(B.pmcp);
  out.push(T.ok('its exposure is written explicitly too, so my "direct" is not inherited', B.eq(p.mcpServers.partial, { enabled: true, exposure: 'deferred' }) && (await B.read(B.mcpFile)) === u1));
  // a project server
  await flip('proj-only');
  p = await B.json(B.pmcp);
  out.push(T.ok('disabling a project server changes the project file only', p.mcpServers['proj-only'].enabled === false && p.mcpServers['proj-only'].headers['X-Token'] === '@@M@@-proj' && (await B.read(B.mcpFile)) === u1));
  // the replacing project server
  await flip('shared');
  p = await B.json(B.pmcp);
  out.push(T.ok('disabling the project replacement leaves my own "shared" entry alone', p.mcpServers.shared.enabled === false && (await B.read(B.mcpFile)) === u1));
  // three changes in quick succession on different servers
  for (const n of ['http-1', 'http-2', 'http-3']) { row(n).querySelector('[role=switch]').click(); await T.sleep(20); }
  await T.until(() => ['http-1', 'http-2', 'http-3'].every(n => { const s = row(n).querySelector('[role=switch]'); return !s.disabled && s.getAttribute('aria-checked') === 'false'; }), 8000); await T.sleep(150);
  u = await B.json(B.mcpFile);
  out.push(T.ok('three quick switches on different servers all land', ['http-1', 'http-2', 'http-3'].every(n => u.mcpServers[n].enabled === false) && u.mcpServers['http-4'].enabled === undefined));
  out.push(T.ok('the file kept its 2-space look and one trailing newline', /\n  "mcpServers": \{\n    "stdio-0": \{/.test(await B.read(B.mcpFile)) && (await B.read(B.mcpFile)).endsWith('}\n')));
  out.push(T.health('mcp switches'));
  return B.out(out);
})()
// ---
(async () => {
  // remove with confirm
  const out = [];
  const row = window.__row;
  const before = await B.read(B.mcpFile);
  T.click('.zs-win button[aria-label="Remove http-4"]'); await T.until(() => B.dlg());
  out.push(T.ok('Remove asks first and says which file', /Remove server: http-4\?/.test(B.dlg().textContent) && /removed from your file/.test(B.dlg().textContent)));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(200);
  out.push(T.ok('Cancel removes nothing', (await B.read(B.mcpFile)) === before && !!row('http-4')));
  T.click('.zs-win button[aria-label="Remove http-4"]'); await T.until(() => B.dlg()); B.submit(); B.submit();
  await T.until(() => !B.dlg() && !row('http-4'), 6000); await T.sleep(200);
  let u = await B.json(B.mcpFile);
  const was = JSON.parse(before).mcpServers; delete was['http-4'];
  out.push(T.ok('confirm removes exactly that server from my file', !('http-4' in u.mcpServers) && B.eq(u.mcpServers, was), Object.keys(u.mcpServers).length));
  // a project server
  const pb = await B.json(B.pmcp);
  T.click('.zs-win button[aria-label="Remove proj-stdio"]'); await T.until(() => B.dlg());
  out.push(T.ok('removing a project server names the project file', /removed from the project file/.test(B.dlg().textContent)));
  B.submit(); await T.until(() => !B.dlg() && !row('proj-stdio'), 6000); await T.sleep(200);
  const p = await B.json(B.pmcp);
  const pw = { ...pb.mcpServers }; delete pw['proj-stdio'];
  out.push(T.ok('only that entry left the project file', B.eq(p.mcpServers, pw) && p.projectNote === 'keep'));
  // the replacing project entry goes: my own server is back
  T.click('.zs-win button[aria-label="Remove shared"]'); await T.until(() => B.dlg()); B.submit();
  await T.until(() => !B.dlg() && row('shared') && /user-version u/.test(row('shared').textContent), 6000);
  out.push(T.ok('removing the project replacement brings my own server back, with my settings', /Mine/.test(row('shared').textContent) && !/Replaces mine/.test(row('shared').textContent) && row('shared').querySelector('select').value === 'direct'));
  // drop the project adjustment
  T.click('.zs-win button[aria-label="Details of partial"]'); await T.sleep(120);
  T.click(T.text('.zs-win .zs-sub button', 'Remove the project setting')); await T.until(() => B.dlg());
  out.push(T.ok('dropping the project setting is explained', /uses your own setting again/.test(B.dlg().textContent)));
  B.submit(); await T.until(() => !B.dlg() && !/Adjusted by project/.test(row('partial').textContent), 6000);
  out.push(T.ok('the server follows my own file again (on, always listed)', row('partial').querySelector('[role=switch]').getAttribute('aria-checked') === 'true' && row('partial').querySelector('select').value === 'direct' && !('partial' in (await B.json(B.pmcp)).mcpServers)));
  // a broken entry can be removed too
  T.click('.zs-win button[aria-label="Remove not-an-object"]'); await T.until(() => B.dlg()); B.submit(); await T.until(() => !B.dlg() && !row('not-an-object'), 6000);
  out.push(T.ok('a broken entry can be removed from here', !('not-an-object' in (await B.json(B.mcpFile)).mcpServers)));
  const au = await B.inv('cfg:audit', { limit: 50 });
  out.push(T.ok('adds and removes are in the activity log, without any value', au.entries.filter(e => e.action === 'mcp.add').length === 3 && au.entries.filter(e => e.action === 'mcp.remove').length === 5 && !JSON.stringify(au).includes('ZZSECRETZZ'), au.entries.map(e => e.action).join(',')));
  return B.out(out);
})()
// ---
(async () => {
  // marker search and persistence
  const out = [];
  out.push(T.ok('after all of it: no secret value in the DOM', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  // The one backup of the PROJECT mcp.json lives in zot-home\studio-backups (never inside the project, see bug B2).
  const bk = ((await B.fs({ op: 'ls', path: B.home + '\\studio-backups' })).items || []);
  const projBak = bk.filter(f => /^[0-9a-f]{12}-mcp\.json\.studio-bak$/.test(f)).map(f => 'zot-home/studio-backups/' + f);
  out.push(T.ok('the project mcp.json has exactly one backup, in zot-home\\studio-backups', projBak.length === 1, B.J(bk)));
  const g = await B.grep(B.profile, ['zot-home/mcp.json', 'zot-home/mcp-auth.json', 'zot-home/mcp.json.studio-bak', ...projBak]);
  out.push(T.ok('secret values are in no other file of the profile (state, logs, activity log, storage)', g.ok && g.hits.length === 0 && g.scanned > 5, B.J({ hits: g.hits, scanned: g.scanned })));
  const inProj = ((await B.fs({ op: 'ls', path: B.work, deep: true })).items || []).filter(f => /studio-bak/.test(f));
  out.push(T.ok('no backup copy was left inside the project folder (Commit would stage it)', inProj.length === 0, B.J(inProj)));
  out.push(T.ok('the one backup next to mcp.json is the original file', B.eq(await B.json(B.mcpFile + '.studio-bak'), window.__u0)));
  await B.close(); await B.open('MCP');
  const row = window.__row;
  out.push(T.ok('after closing and reopening: the list is as left', !!row('new-url') && !!row('quoted-cmd') && !row('http-4') && row('http-1').querySelector('[role=switch]').getAttribute('aria-checked') === 'false'));
  // without a project only my file counts and the project choice is not offered
  await B.close();
  T.click(T.qa('.phead').find(h => /No project/.test(h.textContent)).querySelector('.node-more')); await T.sleep(500);
  await B.open('MCP');
  out.push(T.ok('with no project open only my servers are listed', !row('quoted-cmd') && !row('proj-only') && !!row('new-url') && !/Project:/.test(T.q('.zs-foot').textContent), T.q('.zs-foot').textContent));
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg());
  out.push(T.ok('and the add form offers no project scope', B.seg('Scope').querySelectorAll('button').length === 1));
  await B.esc(); await B.close();
  out.push(T.health('mcp end'));
  return B.out([...out, T.sum()]);
})()
