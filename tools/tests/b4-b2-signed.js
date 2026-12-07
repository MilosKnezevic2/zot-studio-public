// b4-b2: Accounts for a person who is signed in to two subscriptions and has three API keys (plus a command-backed
// key, a custom provider and things Studio does not know). Connected state for every credential shape, no secret
// anywhere, sign out removes only the chosen half, the waiting state reacts to auth.json by itself.
// Person: "signed" (auth.json formatted with 4 spaces and CRLF).
// ---
(async () => {
  await B.boot();
  const out = [];
  window.__auth0 = await B.json(B.auth);
  window.__authRaw0 = await B.read(B.auth);
  out.push(T.ok('person prepared (auth.json with 4 spaces and CRLF)', !!window.__auth0 && /\r\n {4}"anthropic"/.test(window.__authRaw0)));
  await B.open('Accounts');
  const st = (group, name) => ((B.provIn(group, name) || {}).querySelector ? B.provIn(group, name).querySelector('.zs-prov-st').textContent.trim() : 'missing');
  out.push(T.ok('Claude subscription: Signed in (oauth object)', st('Subscriptions', 'Claude') === 'Signed in' && !!T.text('button', 'Sign out', B.provIn('Subscriptions', 'Claude')), st('Subscriptions', 'Claude')));
  out.push(T.ok('ChatGPT subscription: Signed in (oauth inside the shared openai entry)', st('Subscriptions', 'ChatGPT') === 'Signed in', st('Subscriptions', 'ChatGPT')));
  out.push(T.ok('Copilot, Kimi, xAI subscriptions: Not signed in', ['GitHub Copilot', 'Kimi', 'xAI'].every(n => st('Subscriptions', n) === 'Not signed in')));
  out.push(T.ok('OpenAI key: saved (api_key next to the ChatGPT sign-in)', /Key saved/.test(st('API keys', 'OpenAI')), st('API keys', 'OpenAI')));
  out.push(T.ok('Google key: saved', /Key saved/.test(st('API keys', 'Google Gemini'))));
  out.push(T.ok('OpenRouter key: saved (additional_api_key_creds)', /Key saved/.test(st('API keys', 'OpenRouter'))));
  out.push(T.ok('Mistral: key comes from a command', /comes from a command/.test(st('API keys', 'Mistral')), st('API keys', 'Mistral')));
  out.push(T.ok('Anthropic API key: No key (the Claude sign-in is not an API key)', st('API keys', 'Anthropic') === 'No key', st('API keys', 'Anthropic')));
  out.push(T.ok('custom provider with a stored key', /Key saved/.test(st('Custom providers', 'my-company')) && /Custom, openai format/.test(B.provIn('Custom providers', 'my-company').textContent)));
  out.push(T.ok('custom provider without auth says so', /without a key/.test(B.provIn('Custom providers', 'keyless').textContent)));
  out.push(T.ok('the custom base URL is shown with user, password and query value masked', /https:\/\/llm\.example\.com\/v1\?token=\*\*\*/.test(B.provIn('Custom providers', 'my-company').textContent), B.provIn('Custom providers', 'my-company').textContent.split('ZZSECRETZZ').join('<M>').slice(0, 160)));
  // OpenAI Responses has its own stored key (providers.md): the OpenAI key must not make it look connected
  const p = await B.inv('cfg:providers');
  const orow = p.providers.find(x => x.kind === 'key' && x.id === 'openai-responses');
  out.push(T.ok('OpenAI Responses is not shown as connected through the OpenAI entry', orow && orow.connected === false, B.J(orow && { c: orow.connected, via: orow.via })));
  out.push(T.ok('the count is right: 2 sign-ins + 4 keys + 2 custom = 8 connected', /8 connected/.test(B.win().textContent), (B.win().textContent.match(/\d+ connected/) || [])[0]));
  out.push(T.ok('NO secret in the DOM', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  out.push(T.ok('NO secret in cfg:providers', !JSON.stringify(p).includes('ZZSECRETZZ')));
  out.push(T.ok('every provider row is booleans and names only', p.providers.every(x => typeof x.connected === 'boolean' && !('api_key' in x) && !('oauth' in x) && !('token' in x))));
  out.push(T.ok('nothing overflows with long content', B.fits() === '', B.fits()));
  out.push(T.health('signed accounts'));
  return B.out(out);
})()
// ---
(async () => {
  // sign out of ChatGPT: the OpenAI key in the same entry stays. Then remove the OpenAI key: nothing else changes.
  const out = [];
  const before = window.__auth0;
  T.click(T.text('button', 'Sign out', B.provIn('Subscriptions', 'ChatGPT'))); await T.until(() => B.dlg());
  out.push(T.ok('Sign out asks first', /Sign out: ChatGPT\?/.test(B.dlg().textContent) && /Your chats stay on this computer/.test(B.dlg().textContent)));
  await B.esc();
  out.push(T.ok('Esc cancels the question, nothing changed', !B.dlg() && (await B.read(B.auth)) === window.__authRaw0));
  T.click(T.text('button', 'Sign out', B.provIn('Subscriptions', 'ChatGPT'))); await T.until(() => B.dlg());
  // dialog waits end as soon as the save is done; 20 s only matters on a busy machine
  B.submit(); B.submit(); await T.until(() => !B.dlg(), 20000); await T.sleep(250);
  let a = await B.json(B.auth);
  const want1 = JSON.parse(JSON.stringify(before)); delete want1.openai.oauth;
  out.push(T.ok('ChatGPT sign-out removed only openai.oauth', B.eq(a, want1), B.J(Object.keys(a.openai || {}))));
  const raw = await B.read(B.auth);
  out.push(T.ok('the file kept its 4-space indentation and CRLF line endings', /\r\n {4}"anthropic"/.test(raw) && !/[^\r]\n/.test(raw) && raw.endsWith('}\r\n'), JSON.stringify(raw.slice(0, 40))));
  out.push(T.ok('unknown top-level data survived', B.eq(a.some_future_field, { keep: ['me', 1, true] })));
  await T.until(() => /Not signed in/.test(B.provIn('Subscriptions', 'ChatGPT').textContent), 5000);
  out.push(T.ok('cards: ChatGPT signed out, OpenAI key still saved', /Not signed in/.test(B.provIn('Subscriptions', 'ChatGPT').textContent) && /Key saved/.test(B.provIn('API keys', 'OpenAI').textContent)));
  // Claude sign out: whole anthropic entry goes (it held only the sign-in)
  T.click(T.text('button', 'Sign out', B.provIn('Subscriptions', 'Claude'))); await T.until(() => B.dlg()); B.submit(); await T.until(() => !B.dlg(), 20000); await T.sleep(250);
  a = await B.json(B.auth);
  const want2 = JSON.parse(JSON.stringify(want1)); delete want2.anthropic;
  out.push(T.ok('Claude sign-out removed only the anthropic entry', B.eq(a, want2), B.J(Object.keys(a))));
  // custom provider key
  T.click(T.text('button', 'Remove key', B.provIn('Custom providers', 'my-company'))); await T.until(() => B.dlg()); B.submit(); await T.until(() => !B.dlg(), 20000); await T.sleep(250);
  a = await B.json(B.auth);
  const want3 = JSON.parse(JSON.stringify(want2)); delete want3.additional_api_key_creds['my-company'];
  out.push(T.ok('custom provider key removed, the command-backed neighbour untouched', B.eq(a, want3), B.J(Object.keys(a.additional_api_key_creds))));
  // a command-backed key can be removed too
  T.click(T.text('button', 'Remove key', B.provIn('API keys', 'Mistral'))); await T.until(() => B.dlg()); B.submit(); await T.until(() => !B.dlg(), 20000); await T.sleep(250);
  a = await B.json(B.auth);
  out.push(T.ok('command-backed key removed', !('mistral' in a.additional_api_key_creds) && 'openrouter' in a.additional_api_key_creds));
  out.push(T.ok('mcp-auth.json was never touched', B.eq(await B.json(B.home + '\\mcp-auth.json'), { docs: { access_token: '@@M@@-mcp-oauth' } })));
  out.push(T.ok('no backup or temp copy of auth.json anywhere', !(await B.fs({ op: 'ls', path: B.home })).items.some(f => /^auth\.json\./.test(f)), (await B.fs({ op: 'ls', path: B.home })).items.join(',')));
  const g = await B.grep(B.profile, ['zot-home/auth.json', 'zot-home/mcp-auth.json', 'zot-home/models.json']);
  out.push(T.ok('secrets are in no file except the three credential/config files the person wrote', g.ok && g.hits.length === 0, B.J(g.hits)));
  out.push(T.ok('still no secret in the DOM', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  window.__authNow = a;
  return B.out(out);
})()
// ---
(async () => {
  // A sign-in that appears in auth.json from outside (zot in a terminal). The waiting state itself cannot be entered
  // in an app run: main.cjs answers cfg:login with testBlocked before the Settings backend is reached. The watcher
  // behind it (event on change, cancel, time-out) is covered by tools\tests\unit\zotcfg2.test.mjs.
  const out = [];
  const info = await B.inv('app:info');
  out.push(T.ok('test mode confirmed (sign-in cannot open a window)', info.testing === true));
  const card = () => B.provIn('Subscriptions', 'Kimi');
  out.push(T.ok('Kimi starts signed out', /Not signed in/.test(card().textContent)));
  const a = JSON.parse(JSON.stringify(window.__authNow).split('@@M@@').join(B.M));
  a.kimi = { oauth: { access_token: B.M + '-kimi', refresh_token: B.M + '-kimi-r' } };
  await B.write(B.auth, JSON.stringify(a, null, 2) + '\n');
  await B.go('Models'); await B.go('Accounts');
  out.push(T.ok('after reopening the section the new sign-in is shown', /Signed in/.test(card().querySelector('.zs-prov-st').textContent), card().querySelector('.zs-prov-st').textContent));
  out.push(T.ok('the token written by "zot" never reaches the DOM', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  return B.out(out);
})()
// ---
(async () => { await B.close(); return B.out([T.health('end'), T.sum()]); })()
