// b4-b: Accounts & sign-in for a fresh install: every card, the API key dialog end to end through the scripted zot,
// the key never leaks anywhere, sign out removes only that entry, subscription sign-in opens nothing in tests,
// the waiting state cancels / reacts to auth.json by itself, the GitHub card.
// Person: "fresh" (empty zot folder).
// ---
(async () => {
  await B.boot();
  const out = [];
  out.push(T.ok('fresh install: no auth.json', !(await B.exists(B.auth))));
  await B.open('Accounts');
  const p = await B.inv('cfg:providers');
  window.__envConnected = p.providers.filter(x => x.connected).map(x => `${x.kind}:${x.id}`);
  out.push(T.ok('fresh install: nothing is connected', window.__envConnected.length === 0, window.__envConnected.join(',')));
  out.push(T.ok('the summary line says 0 connected and names the auth file', /0 connected/.test(B.win().textContent) && B.win().textContent.includes(B.auth)));
  const subs = ['Claude', 'ChatGPT', 'GitHub Copilot', 'Kimi', 'xAI'];
  out.push(T.ok('five subscriptions offered, each "Not signed in" with a Sign in button', subs.every(n => { const c = B.provIn('Subscriptions', n); return c && /Not signed in/.test(c.textContent) && !!T.text('button', 'Sign in', c); }), subs.filter(n => !B.provIn('Subscriptions', n)).join(',')));
  const keys = ['Anthropic', 'OpenAI', 'Google Gemini', 'OpenRouter', 'DeepSeek', 'xAI', 'Mistral', 'Groq'];
  out.push(T.ok('eight main API-key cards, each "No key" with Add key', keys.every(n => { const c = B.provIn('API keys', n); return c && /No key/.test(c.textContent) && !!T.text('button', 'Add key', c); }), keys.filter(n => !B.provIn('API keys', n)).join(',')));
  out.push(T.ok('every key card names its environment variable', /ANTHROPIC_API_KEY/.test(B.provIn('API keys', 'Anthropic').textContent) && /GEMINI_API_KEY or GOOGLE_API_KEY/.test(B.provIn('API keys', 'Google Gemini').textContent)));
  out.push(T.ok('local servers: Ollama needs no sign-in, LM Studio and llama.cpp not registered', /Needs no sign-in/.test(B.provIn('Local servers', 'Ollama').textContent) && /No server registered/.test(B.provIn('Local servers', 'LM Studio').textContent) && /No server registered/.test(B.provIn('Local servers', 'llama.cpp').textContent)));
  const clouds = ['Amazon Bedrock', 'Google Vertex AI', 'Cloudflare Workers AI', 'Cloudflare AI Gateway', 'Azure OpenAI Responses'];
  out.push(T.ok('five cloud platforms, not set up', clouds.every(n => /Not set up on this computer/.test((B.provIn('Cloud platforms', n) || {}).textContent || '')), clouds.filter(n => !B.provIn('Cloud platforms', n)).join(',')));
  out.push(T.ok('custom providers: explained empty state', /No custom provider/.test(B.win().textContent) && !!T.text('.zs-win button', 'Open the zot folder')));
  out.push(T.ok('nothing in the section overflows', B.fits() === '', B.fits()));
  out.push(T.health('accounts fresh'));
  return B.out(out);
})()
// ---
(async () => {
  // "More providers": expand, search, every row has Add key
  const out = [];
  const more = T.qa('.zs-win .zs-item').find(i => /More providers/.test(i.textContent));
  const count = +more.querySelector('.zs-badge').textContent;
  out.push(T.ok('More providers shows how many (26)', count === 26, count));
  T.click(T.text('button', 'Show', more)); await T.sleep(150);
  const rows = () => T.qa('.zs-win .zs-scrollbox .zs-item');
  out.push(T.ok('expanding lists them all, each with Add key', rows().length === count && rows().every(r => !!T.text('button', 'Add key', r)), rows().length));
  const names = rows().map(r => r.querySelector('b').textContent);
  const want = ['OpenAI Responses', 'Kimi', 'Moonshot AI', 'Moonshot AI China', 'Cerebras', 'Together AI', 'Hugging Face', 'Gondola', 'Yolo-Auto', 'Cheaper Inference', 'Opper', 'Runcrate', 'CloudGPU', 'UberLLM', 'ZAI', 'Xiaomi MiMo', 'Xiaomi Token Plan Amsterdam', 'Xiaomi Token Plan China', 'Xiaomi Token Plan Singapore', 'MiniMax', 'MiniMax China', 'Fireworks', 'Vercel AI Gateway', 'OpenCode Zen', 'OpenCode Go', 'GitHub Copilot token'];
  out.push(T.ok('every API-key provider of providers.md is offered', want.every(n => names.includes(n)), want.filter(n => !names.includes(n)).join(',')));
  const sq = T.q('.zs-win input[aria-label="Search more providers"]');
  T.type(sq, 'xiaomi'); await T.sleep(120);
  out.push(T.ok('provider search narrows (xiaomi -> 4)', rows().length === 4, rows().length));
  T.type(sq, 'HF_TOKEN'); await T.sleep(120);
  out.push(T.ok('search also matches the variable name', rows().length === 1 && /Hugging Face/.test(rows()[0].textContent)));
  T.type(sq, 'zzzz-nothing'); await T.sleep(120);
  out.push(T.ok('no match: explained empty state', /No provider matches/.test(B.win().textContent)));
  T.type(sq, ''); await T.sleep(120);
  // setup steps dialogs for local and cloud
  T.click(T.text('button', 'Setup steps', B.provIn('Local servers', 'llama.cpp'))); await T.until(() => B.dlg());
  out.push(T.ok('llama.cpp setup steps dialog with copyable steps', /Set up llama.cpp/.test(B.dlg().textContent) && T.qa('.zs-dlg .zs-steplist li').length >= 5 && !!T.text('.zs-dlg button', 'Check again'), T.qa('.zs-dlg .zs-steplist li').length));
  out.push(T.ok('steps dialog fits', B.fits() === '', B.fits()));
  T.click(T.text('.zs-dlg button', 'Check again')); await T.until(() => /not set up yet/.test(B.toast()), 4000);
  out.push(T.ok('Check again answers honestly', /llama.cpp is not set up yet/.test(B.toast()), B.toast()));
  const cons0 = (await B.inv('shell:openTerminal', {})).ok;
  out.push(T.ok('Open a terminal does nothing in test mode', cons0 === false, String(cons0)));
  await B.esc();
  out.push(T.ok('Esc closes the steps dialog only', !B.dlg() && !!B.win()));
  T.click(T.text('button', 'Setup steps', B.provIn('Cloud platforms', 'Amazon Bedrock'))); await T.until(() => B.dlg());
  out.push(T.ok('Bedrock steps name the variables that are missing', /AWS_PROFILE/.test(B.dlg().textContent) && /Not found in the environment/.test(B.dlg().textContent)));
  T.click(T.text('.zs-dlg button', 'Close')); await T.sleep(150);
  out.push(T.health('more providers'));
  return B.out(out);
})()
// ---
(async () => {
  // API key dialog: every bad input, then a valid key through the scripted zot
  const out = [];
  const card = () => B.provIn('API keys', 'OpenRouter');
  T.click(T.text('button', 'Add key', card())); await T.until(() => B.dlg());
  const inp = () => T.q('.zs-dlg input[aria-label="API key"]');
  out.push(T.ok('dialog title and masked field', /Add OpenRouter key/.test(B.dlg().textContent) && inp().type === 'password' && inp().getAttribute('autocomplete') === 'off'));
  out.push(T.ok('dialog says where the key goes', B.dlg().textContent.includes(B.auth) && /keeps no copy/.test(B.dlg().textContent)));
  const tryKey = async (k) => { T.type(inp(), k); await T.sleep(30); B.submit(); await T.sleep(120); return B.dlgErr(); };
  out.push(T.ok('empty: rejected', /Paste your key first/.test(await tryKey(''))));
  out.push(T.ok('only spaces: rejected', /Paste your key first/.test(await tryKey('      '))));
  out.push(T.ok('too short: rejected', /too short/.test(await tryKey('abc1234'))));
  out.push(T.ok('space inside: rejected', /cannot contain spaces/.test(await tryKey('sk-or-v1 aaaaaaaaaaaaaaaa'))));
  out.push(T.ok('tab inside: rejected', /cannot contain spaces/.test(await tryKey('sk-or-v1\taaaaaaaaaaaaaaaa'))));
  out.push(T.ok('too long (4097): rejected', /too long/.test(await tryKey('k'.repeat(4097)))));
  out.push(T.ok('unicode (typographic dash, accents): rejected with a helpful reason', /plain letters, digits and symbols/.test(await tryKey('sk\u2013or\u2013v1\u2013k\u00e9y12345678'))));
  out.push(T.ok('invisible zero-width character: rejected', /plain letters/.test(await tryKey('sk-or-v1-\u200bkey12345678'))));
  out.push(T.ok('emoji: rejected', /plain letters/.test(await tryKey('sk-or-v1-key🔑12345678'))));
  out.push(T.ok('still nothing written', !(await B.exists(B.auth))));
  // zot itself refuses a key and echoes it: the message is shown masked
  const rej = await tryKey('sk-REJECTME-' + B.M);
  // each check starts the scripted zot (a node process); with several test apps running that can take > 6 s
  await T.until(() => /validation failed/.test(B.dlgErr()), 20000);
  out.push(T.ok('zot refusal is shown, with the key masked', /validation failed/.test(B.dlgErr()) && /\*\*\*/.test(B.dlgErr()) && !B.dlgErr().includes('REJECTME') && !!B.dlg(), B.dlgErr().split(B.M).join('<M>')));
  out.push(T.ok('a refused key writes nothing', !(await B.exists(B.auth))));
  // show / hide
  T.click('.zs-dlg button[aria-label="Show key"]'); await T.sleep(60);
  out.push(T.ok('Show reveals the field on request', inp().type === 'text'));
  T.click('.zs-dlg button[aria-label="Hide key"]'); await T.sleep(60);
  out.push(T.ok('Hide masks it again', inp().type === 'password'));
  // pasted with a trailing newline and surrounding spaces: accepted after trimming (what a paste from a text file gives)
  const KEY = 'sk-or-v1-' + B.M;
  T.type(inp(), '  ' + KEY + '  '); await T.sleep(30);
  B.submit(); B.submit(); B.submit();
  await T.until(() => !B.dlg(), 20000); await T.sleep(250);
  out.push(T.ok('valid key (with spaces around it) is saved, the dialog closes', !B.dlg(), B.dlg() ? B.dlgErr() : ''));
  out.push(T.ok('toast confirms', /OpenRouter key saved/.test(B.toast()), B.toast()));
  await T.until(() => /Key saved in your auth file/.test(card().textContent), 5000);
  out.push(T.ok('the card shows the key is stored, with Remove and Replace', /Key saved in your auth file/.test(card().textContent) && !!T.text('button', 'Remove key', card()) && !!T.text('button', 'Replace key', card())));
  const a = await B.read(B.auth);
  out.push(T.ok('auth.json holds exactly this key under additional_api_key_creds.openrouter (trimmed)', a === JSON.stringify({ additional_api_key_creds: { openrouter: { api_key: 'sk-or-v1-@@M@@' } } }, null, 2) + '\n', String(a).length));
  out.push(T.ok('1 connected now', /1 connected/.test(B.win().textContent)));
  window.__KEYTAIL = 'sk-or-v1-';
  return B.out(out);
})()
// ---
(async () => {
  // the key must be nowhere except auth.json
  const out = [];
  await T.sleep(700);
  out.push(T.ok('the key is not in the DOM', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  out.push(T.ok('the key is not in any input value', !T.qa('input, textarea').some(i => String(i.value).includes('ZZSECRETZZ'))));
  const ls = Object.keys(localStorage).map(k => k + '=' + localStorage.getItem(k)).join('|') + Object.keys(sessionStorage).map(k => sessionStorage.getItem(k)).join('|');
  out.push(T.ok('the key is not in local or session storage', !ls.includes('ZZSECRETZZ')));
  const results = [];
  for (const ch of ['cfg:providers', 'cfg:overview', 'cfg:getConfig', 'cfg:studioGet', 'cfg:dataInfo', 'cfg:audit', 'cfg:models', 'cfg:mcp', 'cfg:skills', 'cfg:instructions', 'app:info', 'chats:list', 'projects:list', 'run:list', 'procs:list']) { const r = await B.inv(ch, { limit: 500 }); if (JSON.stringify(r).includes('ZZSECRETZZ')) results.push(ch); }
  out.push(T.ok('no backend answer contains the key', results.length === 0, results.join(',')));
  const g = await B.grep(B.profile, ['zot-home/auth.json']);
  out.push(T.ok('the key is in no file of the whole profile except auth.json', g.ok && g.hits.length === 0 && g.scanned > 5, B.J({ hits: g.hits, scanned: g.scanned, unreadable: g.unreadable.length })));
  const g2 = await B.grep(B.profile);
  out.push(T.ok('...and it IS in auth.json (the search works)', g2.ok && B.eq(g2.hits, ['zot-home/auth.json']), B.J(g2.hits)));
  const au = await B.inv('cfg:audit', { limit: 50 });
  const row = au.entries.find(e => e.action === 'auth.setKey');
  out.push(T.ok('the activity log has the action, with provider and Windows user, without the key', !!row && /openrouter/.test(row.detail) && row.user === B.info.user, B.J(row)));
  out.push(T.ok('the failed attempt was not logged as a success', au.entries.filter(e => e.action === 'auth.setKey').length === 1, au.entries.map(e => e.action).join(',')));
  const log = await B.read(B.profile + '\\logs\\studio.log');
  // studio.log is only created once something is logged; the whole-profile search above covers it either way.
  out.push(T.ok('studio.log has no key', log === null || (!log.includes('@@M@@') && !log.includes('@@m@@')), log === null ? 'no log file yet' : log.length + ' characters'));
  // the scripted zot got the key on stdin only
  const sessions = await B.fs({ op: 'ls', path: B.home, deep: true });
  out.push(T.ok('zot wrote nothing but auth.json for the key', !sessions.items.some(f => /auth\.json\.(fake-tmp|studio-bak|tmp)/.test(f)), sessions.items.join(',').slice(0, 300)));
  return B.out(out);
})()
// ---
(async () => {
  // more keys (top-level and additional), replace, remove one: only that entry goes
  const out = [];
  const addKey = async (group, name, key) => {
    const c = group === 'more' ? T.qa('.zs-win .zs-scrollbox .zs-item').find(r => r.querySelector('b').textContent === name) : B.provIn(group, name);
    T.click(T.text('button', 'Add key', c) || T.text('button', 'Replace key', c)); await T.until(() => B.dlg());
    T.type('.zs-dlg input[aria-label="API key"]', key); await T.sleep(30); B.submit();
    await T.until(() => !B.dlg(), 20000); await T.sleep(200);
    return !B.dlg();
  };
  out.push(T.ok('Anthropic key saved', await addKey('API keys', 'Anthropic', 'sk-ant-' + B.M)));
  out.push(T.ok('Google key saved', await addKey('API keys', 'Google Gemini', 'AIza' + B.M)));
  out.push(T.ok('a provider from More providers saved (Cerebras)', await addKey('more', 'Cerebras', 'csk-' + B.M)));
  let a = await B.json(B.auth);
  out.push(T.ok('auth.json: top-level and additional entries as providers.md describes', B.eq(a, { additional_api_key_creds: { openrouter: { api_key: 'sk-or-v1-@@M@@' }, cerebras: { api_key: 'csk-@@M@@' } }, anthropic: { api_key: 'sk-ant-@@M@@' }, google: { api_key: 'AIza@@M@@' } }), B.J(Object.keys(a))));
  await T.until(() => !!B.provIn('API keys', 'Cerebras'), 5000);
  out.push(T.ok('a connected provider moves up into the main cards', !!B.provIn('API keys', 'Cerebras') && /Key saved/.test(B.provIn('API keys', 'Cerebras').textContent)));
  out.push(T.ok('4 connected', /4 connected/.test(B.win().textContent), (B.win().textContent.match(/\d+ connected/) || [])[0]));
  // an Anthropic API key must not make the Claude subscription look signed in
  out.push(T.ok('an API key does not light up the subscription card', /Not signed in/.test(B.provIn('Subscriptions', 'Claude').textContent)));
  // replace
  out.push(T.ok('Replace key works', await addKey('API keys', 'OpenRouter', 'sk-or-v2-' + B.M + '-second')));
  a = await B.json(B.auth);
  out.push(T.ok('the replaced key is the new one, others untouched', a.additional_api_key_creds.openrouter.api_key === 'sk-or-v2-@@M@@-second' && a.anthropic.api_key === 'sk-ant-@@M@@' && a.google.api_key === 'AIza@@M@@'));
  // remove with confirm: cancel first
  const before = await B.read(B.auth);
  T.click(T.text('button', 'Remove key', B.provIn('API keys', 'Google Gemini'))); await T.until(() => B.dlg());
  out.push(T.ok('Remove key asks first and says what happens', /Remove key: Google Gemini\?/.test(B.dlg().textContent) && /removed from your auth file/.test(B.dlg().textContent)));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(200);
  out.push(T.ok('Cancel keeps the file byte for byte', (await B.read(B.auth)) === before));
  T.click(T.text('button', 'Remove key', B.provIn('API keys', 'Google Gemini'))); await T.until(() => B.dlg());
  B.submit(); await T.until(() => !B.dlg(), 5000); await T.sleep(250);
  a = await B.json(B.auth);
  out.push(T.ok('confirm removes only google', B.eq(a, { additional_api_key_creds: { openrouter: { api_key: 'sk-or-v2-@@M@@-second' }, cerebras: { api_key: 'csk-@@M@@' } }, anthropic: { api_key: 'sk-ant-@@M@@' } }), B.J(a).length));
  await T.until(() => /No key/.test(B.provIn('API keys', 'Google Gemini').textContent), 5000);
  out.push(T.ok('the card is back to "No key"', /No key/.test(B.provIn('API keys', 'Google Gemini').textContent) && /Google Gemini removed/.test(B.toast()), B.toast()));
  out.push(T.ok('no backup copy of auth.json with the removed key is left behind', !(await B.exists(B.auth + '.studio-bak'))));
  T.click(T.text('button', 'Remove key', B.provIn('API keys', 'Cerebras'))); await T.until(() => B.dlg()); B.submit(); await T.until(() => !B.dlg(), 5000); await T.sleep(250);
  a = await B.json(B.auth);
  out.push(T.ok('removing an additional entry keeps its neighbour', B.eq(a.additional_api_key_creds, { openrouter: { api_key: 'sk-or-v2-@@M@@-second' } }) && !!a.anthropic));
  const au = await B.inv('cfg:audit', { limit: 50 });
  out.push(T.ok('sign-outs are in the activity log', au.entries.filter(e => e.action === 'auth.signOut').length === 2 && !JSON.stringify(au).includes('ZZSECRET'), au.entries.map(e => e.action).join(',')));
  out.push(T.ok('the key is still not in the DOM after all of this', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  out.push(T.health('keys'));
  return B.out(out);
})()
// ---
(async () => {
  // subscription sign-in in test mode: opens nothing, can be cancelled, only one at a time
  const out = [];
  const card = (n) => B.provIn('Subscriptions', n);
  const r0 = await B.inv('cfg:login', { provider: 'anthropic' });
  out.push(T.ok('cfg:login is blocked in test mode (no terminal can open)', r0.ok === false && r0.testBlocked === true, B.J(r0)));
  T.click(T.text('button', 'Sign in', card('Claude'))); await T.sleep(400);
  out.push(T.ok('clicking Sign in in test mode: a clear message, no waiting state', /Switched off in automated tests/.test(B.toast()) && !T.q('.zs-waitline') && /Not signed in/.test(card('Claude').textContent), B.toast()));
  const gh = await B.inv('gh:login', {});
  out.push(T.ok('gh:login is blocked in test mode', gh.ok === false && gh.testBlocked === true, B.J(gh)));
  out.push(T.ok('the terminal cannot be opened from a step either', (await B.inv('shell:openTerminal', {})).ok === false));
  out.push(T.health('sign-in blocked'));
  return B.out(out);
})()
// ---
(async () => {
  // GitHub card states
  const out = [];
  const g = await B.inv('gh:status', {});
  const card = T.qa('.zs-win .zs-item').find(i => !!i.querySelector('.zs-item-ic') && /GitHub/.test(i.closest('.zs-group').querySelector('.zs-group-ht b').textContent));
  out.push('   gh:status on this computer: installed=' + g.installed + ' loggedIn=' + g.loggedIn);
  if (!g.installed) out.push(T.ok('GitHub card: CLI not installed is explained, no Sign in button', /GitHub CLI not installed/.test(card.textContent) && !T.text('button', 'Sign in', card)));
  else if (g.loggedIn) out.push(T.ok('GitHub card: signed in with gh, shows the account, no Sign in button', /Signed in with gh/.test(card.textContent) && !T.text('button', 'Sign in', card) && /gh auth logout/.test(card.textContent)));
  else out.push(T.ok('GitHub card: not signed in, offers Sign in', /Not signed in/.test(card.textContent) && !!T.text('button', 'Sign in', card)));
  out.push(T.ok('gh:status carries no token', !/gh[opsu]_[A-Za-z0-9]{20,}/.test(JSON.stringify(g))));
  T.click('.zs-win button[aria-label="Check GitHub again"]'); await B.settled();
  out.push(T.ok('Check again keeps the card', !!T.q('.zs-win button[aria-label="Check GitHub again"]')));
  out.push(T.ok('GitHub card explains it is separate from Copilot', /Separate from GitHub Copilot/.test(B.win().textContent)));
  await B.close();
  out.push(T.health('end'));
  return B.out([...out, T.sum()]);
})()
