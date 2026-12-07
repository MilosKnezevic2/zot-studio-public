// b4-c: Models & defaults. List from the scripted zot (500 models), search, default model written to config.json
// and used by a NEW chat in the main window, disabled providers, zot failing to list models -> clear state with Retry.
// Person: "fresh". b4-c-models.env.bat: FAKE_ZOT_MODELS=500, and zot-home\fake-models-fail.flag makes every listing
// fail until this test deletes it right before pressing Retry.
// ---
(async () => {
  await B.boot();
  const out = [];
  // The app asked zot for its models at start: that was failure 1. The banner must say so instead of a blank screen.
  await T.sleep(600);
  const banner = (T.q('.banner') || {}).textContent || '';
  out.push('   banner while the model list fails: ' + (banner ? banner.slice(0, 120) : '(none)'));
  await B.project();
  await B.open('Models');
  await B.settled();
  const fail = T.qa('.zs-win .zs-fail').find(f => /could not be loaded/.test(f.textContent));
  out.push(T.ok('zot failing to list models: a clear error card, with zot\'s own message', !!fail && /fake: the model catalog could not be loaded/.test(fail.textContent), fail ? fail.textContent.slice(0, 160) : T.q('.zs-body').textContent.slice(0, 200)));
  out.push(T.ok('the card has a Retry button', !!fail && !!T.text('button', 'Retry', fail)));
  const change = T.text('button', 'Change', B.row('Default model'));
  out.push(T.ok('Change is disabled and says why while there is no list', change.disabled && /not loaded/.test(change.getAttribute('title') || ''), change.getAttribute('title')));
  out.push(T.ok('the rest of the section still works without the list', B.swOn('Show reasoning') === false && !!B.seg('Auto-compact threshold') && /No model saved yet/.test(B.row('Default model').textContent)));
  out.push(T.ok('the error does not break the layout', B.fits() === '', B.fits()));
  // zot can list again (the flag goes), then Retry must recover without reopening anything
  out.push(T.ok('the failure flag was removed', (await B.fs({ op: 'rm', path: B.home + '\\fake-models-fail.flag' })).ok && !(await B.exists(B.home + '\\fake-models-fail.flag'))));
  T.click(T.text('button', 'Retry', T.qa('.zs-win .zs-fail').find(f => /could not be loaded/.test(f.textContent))));
  const okNow = await T.until(() => T.qa('.zs-win .zs-item').some(i => /models?$/.test((i.querySelector('.zs-badge') || {}).textContent || '')), 10000);
  out.push(T.ok('Retry loads the list', !!okNow, T.q('.zs-body').textContent.slice(0, 200)));
  out.push(T.ok('the error card is gone', !T.qa('.zs-win .zs-fail').some(f => /could not be loaded/.test(f.textContent))));
  const m = await B.inv('cfg:models');
  window.__models = m.models;
  out.push(T.ok('500 models from zot', m.ok && m.models.length === 500, m.ok ? m.models.length : m.error));
  const rows = T.qa('.zs-win .zs-group').find(g => /Available models/.test(g.textContent)).querySelectorAll('.zs-item');
  out.push(T.ok('available models are grouped by provider with counts (10 providers)', rows.length === 10 && [...rows].reduce((a, r) => a + parseInt(r.querySelector('.zs-badge').textContent, 10), 0) === 500, rows.length));
  out.push(T.health('models after retry'));
  return B.out(out);
})()
// ---
(async () => {
  // the picker with 500 entries
  const out = [];
  const t0 = performance.now();
  T.click(T.text('button', 'Change', B.row('Default model')));
  await T.until(() => B.dlg() && T.qa('.zs-dlg .zs-pick').length > 0, 6000);
  const openMs = Math.round(performance.now() - t0);
  out.push(T.ok('the picker opens with all 500 models', T.qa('.zs-dlg .zs-pick').length === 500, T.qa('.zs-dlg .zs-pick').length));
  out.push(T.ok('it opens fast enough to feel instant (under 1.5 s)', openMs < 1500, openMs + ' ms'));
  out.push(T.ok('the picker fits the window and scrolls inside itself', B.fits() === '' && T.q('.zs-models').scrollHeight > T.q('.zs-models').clientHeight + 100, B.fits()));
  out.push(T.ok('groups: one header per provider, "Not connected" marked', T.qa('.zs-dlg .zs-models-g').length === 10 && T.qa('.zs-dlg .zs-models-g .zs-badge').length >= 8, T.qa('.zs-dlg .zs-models-g').length));
  out.push(T.ok('Ollama (needs no sign-in) counts as usable', !T.qa('.zs-dlg .zs-models-g').find(g => /Ollama/i.test(g.textContent)).querySelector('.zs-badge')));
  const long = T.qa('.zs-dlg .zs-pick').find(p => /very long display name/.test(p.textContent));
  const lb = long.querySelector('b').getBoundingClientRect(), ls = long.querySelector('small').getBoundingClientRect(), lp = long.getBoundingClientRect();
  out.push(T.ok('a very long name and id are cut with an ellipsis, not pushed out', lb.right <= lp.right + 1 && ls.right <= lp.right + 1 && getComputedStyle(long.querySelector('b')).textOverflow === 'ellipsis' && long.querySelector('b').title.length > 60, `${Math.round(lb.width)}/${Math.round(lp.width)}`));
  out.push(T.ok('speculative models are marked', T.qa('.zs-dlg .zs-pick .zs-badge.warn').length > 20, T.qa('.zs-dlg .zs-pick .zs-badge.warn').length));
  const q = T.q('.zs-dlg input[aria-label="Search models"]');
  const search = async (s) => { const t = performance.now(); T.type(q, s); await T.sleep(60); await T.until(() => true, 10); return { n: T.qa('.zs-dlg .zs-pick').length, ms: Math.round(performance.now() - t) }; };
  let r = await search('model 123');
  out.push(T.ok('search by name finds exactly that model', r.n === 1 && /Model 123 of/.test(T.q('.zs-dlg .zs-pick').textContent), B.J(r)));
  r = await search('MISTRAL');
  out.push(T.ok('search by provider, any case (mistral -> 50)', r.n === 50 && r.ms < 600, B.J(r)));
  r = await search('deepseek-model-4');
  out.push(T.ok('search by id', r.n >= 1 && T.qa('.zs-dlg .zs-pick').every(p => /deepseek-model-4/.test(p.textContent)), B.J(r)));
  r = await search('   gemini   test  ');
  out.push(T.ok('spaces around and inside the search are forgiven', r.n === 1, B.J(r)));
  r = await search('<img src=x onerror=1>');
  out.push(T.ok('markup in the search box is just text: no match, explained', r.n === 0 && /No model matches/.test(B.dlg().textContent) && !B.dlg().querySelector('img')));
  T.click(T.text('.zs-dlg button', 'Clear the search')); await T.sleep(80);
  out.push(T.ok('Clear the search brings all back', T.qa('.zs-dlg .zs-pick').length === 500));
  // typing fast: each keystroke re-filters 500 rows
  const t1 = performance.now();
  for (const s of ['o', 'op', 'ope', 'open', 'openr', 'openro', 'openrou', 'openrout', 'openroute', 'openrouter']) { T.type(q, s); await T.sleep(0); }
  await T.sleep(80);
  out.push(T.ok('ten quick keystrokes stay responsive (under 1.5 s in total)', performance.now() - t1 < 1500 && T.qa('.zs-dlg .zs-pick').length === 50, Math.round(performance.now() - t1) + ' ms'));
  // Esc closes only the picker; nothing saved
  await B.esc();
  out.push(T.ok('Esc closes the picker only, nothing was saved', !B.dlg() && !!B.win() && !(await B.exists(B.cfg))));
  return B.out(out);
})()
// ---
(async () => {
  // pick a default model: config.json gets provider + model, nothing else
  const out = [];
  T.click(T.text('button', 'Change', B.row('Default model'))); await T.until(() => B.dlg());
  T.type('.zs-dlg input[aria-label="Search models"]', 'claude test'); await T.sleep(100);
  const pick = T.q('.zs-dlg .zs-pick');
  pick.click(); pick.click();
  await T.until(() => !B.dlg(), 5000); await T.sleep(200);
  out.push(T.ok('picking closes the dialog and confirms', !B.dlg() && /Default model: Claude Test 1/.test(B.toast()), B.toast()));
  const raw = await B.read(B.cfg);
  out.push(T.ok('config.json is exactly { provider, model } as settings.md shows', raw === '{\n  "provider": "anthropic",\n  "model": "claude-test-1"\n}\n', JSON.stringify(raw)));
  out.push(T.ok('the row shows the new default with its context size', /anthropic \/ claude-test-1/.test(B.row('Default model').textContent) && /200k context/.test(B.row('Default model').textContent) && /Claude Test 1/.test(B.row('Default model').textContent), B.row('Default model').textContent.slice(0, 140)));
  // the picker marks the current one
  T.click(T.text('button', 'Change', B.row('Default model'))); await T.until(() => B.dlg());
  out.push(T.ok('the picker marks the current default', T.qa('.zs-dlg .zs-pick.on').length === 1 && /Claude Test 1/.test(T.q('.zs-dlg .zs-pick.on').textContent)));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(150);
  // a second pick right away: both land, the last wins. The model chosen is NOT the first one of zot's list,
  // so a new chat that shows it can only have it from this setting.
  T.click(T.text('button', 'Change', B.row('Default model'))); await T.until(() => B.dlg());
  T.type('.zs-dlg input[aria-label="Search models"]', 'model 123'); await T.sleep(100);
  T.q('.zs-dlg .zs-pick').click(); await T.until(() => !B.dlg(), 5000); await T.sleep(200);
  const c = await B.json(B.cfg);
  window.__m123 = window.__models.find(x => x.name.startsWith('Model 123 of'));
  out.push(T.ok('a second pick replaces the first', B.eq(c, { provider: window.__m123.provider, model: window.__m123.id }), B.J(c)));
  window.__default = c;
  out.push(T.health('default model'));
  return B.out(out);
})()
// ---
(async () => {
  // close Settings: a NEW chat in the main window uses the default model
  const out = [];
  await B.close();
  await T.sleep(600);
  const chip = () => (T.q('.cchip-n') || {}).textContent || '';
  const m = window.__m123;
  out.push(T.ok('APP BUG (App.jsx) after closing Settings the composer of the new chat shows the new default', chip().startsWith('Model 123 of'), 'chip shows: ' + chip()));
  T.key('n', { ctrlKey: true }, window); await T.sleep(400);
  out.push(T.ok('APP BUG (App.jsx) Ctrl+N: the new chat shows the default model', chip().startsWith('Model 123 of'), 'chip shows: ' + chip()));
  const sent = await B.send('which model? [args]');
  const a = await B.argv();
  out.push(T.ok('APP BUG (App.jsx) the new chat starts zot with the default provider and model', sent && a && B.flagVal(a.args, '--provider') === m.provider && B.flagVal(a.args, '--model') === m.id, a ? `zot got --provider ${B.flagVal(a.args, '--provider')} --model ${B.flagVal(a.args, '--model')}, config.json says ${m.provider} / ${m.id}` : 'no argv recorded'));
  return B.out(out);
})()
// ---
(async () => {
  // set the default the disabled-provider checks below work with
  const out = [];
  await B.open('Models');
  T.click(T.text('button', 'Change', B.row('Default model'))); await T.until(() => B.dlg());
  T.type('.zs-dlg input[aria-label="Search models"]', 'gemini test'); await T.sleep(100);
  T.q('.zs-dlg .zs-pick').click(); await T.until(() => !B.dlg(), 5000); await T.sleep(200);
  out.push(T.ok('default changed to Gemini Test Flash on disk', B.eq(await B.json(B.cfg), { provider: 'google', model: 'gemini-test-flash' })));
  await B.close();
  out.push(T.health('default set'));
  return B.out(out);
})()
// ---
(async () => {
  // disabled providers: zot leaves them out, the list and the picker follow
  const out = [];
  await B.open('Models');
  const sel = () => T.q('.zs-win select[aria-label="Disable a provider"]');
  await T.until(() => sel() && !sel().disabled && sel().options.length > 10, 6000);
  B.pick(sel(), 'mistral'); await T.until(() => T.qa('.zs-win .zs-pill').length === 1 && !sel().disabled, 5000);
  out.push(T.ok('disabled_providers written', B.eq((await B.json(B.cfg)).disabled_providers, ['mistral'])));
  const group = () => T.qa('.zs-win .zs-group').find(g => /Available models/.test(g.textContent));
  T.click(T.text('button', 'Refresh', group()));
  await T.until(() => /\d+ models found/.test(B.toast()), 8000);
  out.push(T.ok('Refresh asks zot again and says how many it found (450)', /450 models found/.test(B.toast()), B.toast()));
  out.push(T.ok('the disabled provider is gone from the available list', !group().textContent.includes('mistral') && group().querySelectorAll('.zs-item').length === 9, group().querySelectorAll('.zs-item').length));
  T.click(T.text('button', 'Change', B.row('Default model'))); await T.until(() => B.dlg());
  out.push(T.ok('and from the picker', T.qa('.zs-dlg .zs-pick').length === 450 && !T.qa('.zs-dlg .zs-models-g').some(g => /mistral/i.test(g.textContent)), T.qa('.zs-dlg .zs-pick').length));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(150);
  // hide speculative: the switch refreshes the list by itself
  await B.flip('Hide speculative');
  await T.until(async () => false, 10);
  const n1 = await T.until(() => { const n = [...group().querySelectorAll('.zs-item .zs-badge')].reduce((a, b) => a + parseInt(b.textContent, 10), 0); return n < 450 ? n : null; }, 8000);
  out.push(T.ok('Hide speculative models refreshes the list by itself', !!n1 && n1 < 450, String(n1)));
  out.push(T.ok('both settings are on disk', B.eq(await B.json(B.cfg), { provider: 'google', model: 'gemini-test-flash', disabled_providers: ['mistral'], hide_speculative_models: true }), B.J(await B.json(B.cfg))));
  // disabling the provider of the default
  B.pick(sel(), 'google'); await T.until(() => T.qa('.zs-win .zs-pill').length === 2 && !sel().disabled, 5000);
  out.push(T.ok('disabling the default provider shows a warning row', !!(await T.until(() => B.row('default provider is disabled'), 3000))));
  T.click(T.text('button', 'Refresh', group())); await T.until(() => /models found/.test(B.toast()) && !/450/.test(B.toast()), 8000);
  await T.sleep(200);
  out.push(T.ok('the default model row says it is not in the list any more', /Not in the current model list/.test(B.row('Default model').textContent), B.row('Default model').textContent.slice(0, 160)));
  await B.close(); await T.sleep(700);
  T.key('n', { ctrlKey: true }, window); await T.sleep(500);
  const chip = (T.q('.cchip-n') || {}).textContent || '';
  const offered = (await B.inv('cfg:models')).models;
  out.push(T.ok('a new chat is not offered a model of a disabled provider', !offered.some(x => x.provider === 'google' || x.provider === 'mistral') && !/Gemini|mistral/i.test(chip), 'chip=' + chip));
  // leave a default that is not the first model of the list, for the restart check (b4-c2-restart)
  await B.inv('cfg:setConfig', { patch: { provider: 'deepseek', model: offered.find(x => x.provider === 'deepseek').id, disabled_providers: [], hide_speculative_models: false } });
  await B.write(B.work + '\\b4-default.json', JSON.stringify(offered.find(x => x.provider === 'deepseek')));
  out.push(T.health('disabled providers'));
  return B.out([...out, T.sum()]);
})()
