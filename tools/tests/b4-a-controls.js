// b4-a: every switch / selector of the Settings window does the real thing on disk (A), tools and limits (F, part),
// quality / git / dev / notifications are stored (H, part), persistence across close, reload and restart.
// Person: "signed" (config.json formatted with tabs and full of keys Studio does not know).
// ---
(async () => {
  await B.boot();
  const out = [];
  window.__cfg0 = await B.json(B.cfg);
  window.__raw0 = await B.read(B.cfg);
  out.push(T.ok('person prepared: config.json has unknown keys and tab indentation', !!window.__cfg0 && window.__cfg0.future_flag === true && /\n\t"provider"/.test(window.__raw0), String(window.__raw0).slice(0, 60)));
  await B.project();
  await B.open('Models');
  out.push(T.ok('Models section shows the saved default', /google \/ gemini-test-flash/.test(B.row('Default model').textContent), B.row('Default model').textContent.slice(0, 120)));
  // unknown keys must be the same after every change: compared by this helper
  window.__same = (now, changed) => {
    const a = { ...window.__cfg0 }, b = { ...now };
    for (const k of changed) { delete a[k]; delete b[k]; }
    return B.eq(a, b) && B.eq(Object.keys(window.__cfg0), Object.keys(now).slice(0, Object.keys(window.__cfg0).length));
  };
  return B.out(out);
})()
// ---
(async () => {
  // Models section: three controls, each read back from disk
  const out = [];
  const changed = [];
  await B.flip('Show reasoning');
  let c = await B.json(B.cfg); changed.push('show_reasoning');
  out.push(T.ok('show reasoning ON is in config.json', c.show_reasoning === true && window.__same(c, changed), B.J(c).slice(0, 200)));
  let raw = await B.read(B.cfg);
  out.push(T.ok('tab indentation and single trailing newline kept', /\n\t"provider"/.test(raw) && raw.endsWith('}\n') && !raw.endsWith('\n\n') && !/\n {2}"/.test(raw), raw.slice(0, 80)));
  out.push(T.ok('nested unknown values untouched', B.eq(c.tui, { input_style: 'box', nested: [1, 2, { a: null }] }) && B.eq(c.codemode, { enabled: true, mode: 'only', inlineBudget: 3000 }) && B.eq(c.quick_model_shortcuts, [{ slot: 1, provider: 'anthropic', model: 'claude-test-1' }])));
  for (const [label, val] of [['Off', 0], ['70%', 70], ['80%', 80], ['90%', 90], ['85%', 85]]) {
    await B.segPick('Auto-compact threshold', label);
    c = await B.json(B.cfg);
    if (!changed.includes('auto_compact_threshold')) changed.push('auto_compact_threshold');
    out.push(T.ok(`auto-compact ${label} -> ${val} on disk`, c.auto_compact_threshold === val && window.__same(c, changed), c.auto_compact_threshold));
  }
  await B.flip('Hide speculative'); changed.push('hide_speculative_models');
  c = await B.json(B.cfg);
  out.push(T.ok('hide speculative models ON on disk', c.hide_speculative_models === true && window.__same(c, changed)));
  await B.flip('Hide speculative'); await B.flip('Show reasoning');
  c = await B.json(B.cfg);
  out.push(T.ok('both switched back OFF on disk', c.hide_speculative_models === false && c.show_reasoning === false));
  // disabled providers: add two through the select, remove one through its pill
  const sel = () => T.q('.zs-win select[aria-label="Disable a provider"]');
  await T.until(() => sel() && !sel().disabled && sel().options.length > 10, 6000);
  B.pick(sel(), 'google-vertex'); await T.until(() => T.qa('.zs-win .zs-pill').length === 1, 4000); await T.until(() => !sel().disabled, 4000);
  B.pick(sel(), 'groq'); await T.until(() => T.qa('.zs-win .zs-pill').length === 2, 4000); await T.until(() => !sel().disabled, 4000);
  c = await B.json(B.cfg); changed.push('disabled_providers');
  out.push(T.ok('two disabled providers on disk, in order', B.eq(c.disabled_providers, ['google-vertex', 'groq']) && window.__same(c, changed), B.J(c.disabled_providers)));
  out.push(T.ok('a disabled provider is no longer offered in the select', ![...sel().options].some(o => o.value === 'groq')));
  T.click('.zs-win button[aria-label="Enable google-vertex again"]'); await T.until(() => T.qa('.zs-win .zs-pill').length === 1, 4000); await T.sleep(150);
  c = await B.json(B.cfg);
  out.push(T.ok('removing one keeps the other', B.eq(c.disabled_providers, ['groq'])));
  // disabling the provider of the default model shows the warning row
  await T.until(() => !sel().disabled, 4000);
  B.pick(sel(), 'google'); await T.until(() => T.qa('.zs-win .zs-pill').length === 2, 4000);
  out.push(T.ok('warning when the default provider is disabled', !!(await T.until(() => B.row('default provider is disabled'), 3000))));
  // a pill button is disabled while the previous change is being saved: wait for it like a person has to
  const unpill = async (id) => { const b = await T.until(() => { const x = T.q(`.zs-win button[aria-label="Enable ${id} again"]`); return x && !x.disabled ? x : null; }, 4000); if (b) b.click(); };
  await unpill('google'); await T.until(() => !B.row('default provider is disabled'), 4000);
  await unpill('groq'); await T.until(() => T.qa('.zs-win .zs-pill').length === 0, 4000); await T.until(() => !sel().disabled, 4000); await T.sleep(150);
  c = await B.json(B.cfg);
  out.push(T.ok('list empty again on disk', B.eq(c.disabled_providers, []), B.J(c.disabled_providers)));
  window.__changed = changed;
  out.push(T.ok('a backup of the original file was made once (config.json.studio-bak)', (await B.read(B.cfg + '.studio-bak')) === window.__raw0));
  out.push(T.ok('no temp files left in the zot folder', !(await B.fs({ op: 'ls', path: B.home })).items.some(f => /\.tmp-/.test(f))));
  out.push(T.health('models controls'));
  return B.out(out);
})()
// ---
(async () => {
  // Tools & safety: limits
  const out = [];
  const changed = window.__changed;
  await B.go('Tools');
  await B.flip('Keep zot inside'); changed.push('jail_by_default');
  let c = await B.json(B.cfg);
  out.push(T.ok('jail ON -> jail_by_default true', c.jail_by_default === true && window.__same(c, changed)));
  await B.flip('PowerShell tool'); changed.push('powershell_enabled');
  c = await B.json(B.cfg);
  out.push(T.ok('PowerShell ON -> powershell_enabled true', c.powershell_enabled === true && window.__same(c, changed)));
  out.push(T.ok('the powershell row explains that jail refuses it', /Refused while jailed/.test((T.qa('.zs-perm').find(p => /powershell/.test(p.textContent)) || {}).textContent || '')));
  await B.flip('Keep zot inside');
  c = await B.json(B.cfg);
  out.push(T.ok('jail OFF again', c.jail_by_default === false));
  // shell timeout: every odd input
  const inp = () => T.q('.zs-win input[aria-label="Shell timeout in seconds"]');
  // The test window is hidden and never has the keyboard focus, so leaving the field is sent as the event React listens to.
  const setT = async (text, how) => { inp().focus(); T.type(inp(), text); await T.sleep(40); if (how === 'enter') T.key('Enter', {}, inp()); else inp().dispatchEvent(new FocusEvent('focusout', { bubbles: true })); await T.sleep(60); await T.until(() => inp() && !inp().disabled, 4000); await T.sleep(120); return (await B.json(B.cfg)).shell_timeout_seconds; };
  changed.push('shell_timeout_seconds');
  out.push(T.ok('timeout 120 + Enter -> 120 on disk', (await setT('120', 'enter')) === 120));
  out.push(T.ok('120 is a number in the file, not a string', /"shell_timeout_seconds": 120[,\n]/.test(await B.read(B.cfg))));
  await B.toastGone();
  let v = await setT('-1', 'blur');
  out.push(T.ok('-1 is refused: value stays 120 (never silently "no limit")', v === 120 && inp().value === '120' && /whole number/.test(B.toast()), `disk=${v} field=${inp().value} toast=${B.toast()}`));
  v = await setT('1e9', 'enter');
  out.push(T.ok('1e9 is accepted as 1000000000', v === 1000000000 && inp().value === '1000000000', `disk=${v} field=${inp().value}`));
  v = await setT('abc', 'blur');
  out.push(T.ok('text is refused, value unchanged', v === 1000000000 && inp().value === '1000000000', `disk=${v} field=${inp().value}`));
  v = await setT('1.5', 'blur');
  out.push(T.ok('a fraction is refused, value unchanged', v === 1000000000 && inp().value === '1000000000', `disk=${v} field=${inp().value}`));
  v = await setT('9223372037', 'blur');
  out.push(T.ok('above the documented maximum is refused', v === 1000000000, `disk=${v} field=${inp().value}`));
  v = await setT('9223372036', 'enter');
  out.push(T.ok('the documented maximum 9223372036 is accepted', v === 9223372036, v));
  v = await setT('  45  ', 'blur');
  out.push(T.ok('spaces around a number are fine', v === 45, v));
  v = await setT('', 'blur');
  out.push(T.ok('an empty field keeps the value', v === 45 && inp().value === '45', `disk=${v} field=${inp().value}`));
  v = await setT('0', 'enter');
  out.push(T.ok('0 (no limit) is accepted when typed on purpose', v === 0, v));
  c = await B.json(B.cfg);
  out.push(T.ok('still nothing else changed in config.json', window.__same(c, changed), B.J(Object.keys(c))));
  // backend validation as a second wall
  const bad = [];
  for (const x of [-1, 1.5, '120', 9223372037, null, NaN, Infinity, [1], {}]) { const r = await B.inv('cfg:setConfig', { patch: { shell_timeout_seconds: x } }); if (r.ok) bad.push(String(x)); }
  out.push(T.ok('backend refuses every bad timeout', bad.length === 0, bad.join(',')));
  out.push(T.health('tools limits'));
  return B.out(out);
})()
// ---
(async () => {
  // Tools: every tool switch ends up in tools.blocked (Studio state file), and run.noMcp
  const out = [];
  const st = async () => { await T.sleep(450); const s = await B.json(B.state); return (s && s.settings) || {}; };
  const perm = (id) => T.qa('.zs-win .zs-perm').find(p => (p.querySelector('code') || {}).firstChild.textContent.trim() === id);
  const setTool = async (id, what) => { const b = [...perm(id).querySelectorAll('.seg button')].find(x => x.textContent.trim() === what); b.click(); await T.until(() => { const x = [...perm(id).querySelectorAll('.seg button')].find(y => y.textContent.trim() === what); return x.classList.contains('on') && !x.disabled; }, 4000); await T.sleep(40); };
  out.push(T.ok('six built-in tools listed', ['read', 'write', 'edit', 'glob', 'bash', 'powershell'].every(id => !!perm(id)), T.qa('.zs-perm code').map(c => c.textContent).join(',')));
  const order = ['bash', 'write', 'edit', 'read', 'glob', 'powershell'];
  const blocked = [];
  for (const id of order) {
    await setTool(id, 'Block'); blocked.push(id);
    const s = await st();
    out.push(T.ok(`block ${id} -> tools.blocked on disk`, B.eq(s['tools.blocked'], blocked), B.J(s['tools.blocked'])));
  }
  out.push(T.ok('warning when every tool is blocked', /Every tool is blocked/.test(B.win().textContent)));
  for (const id of ['read', 'glob', 'write', 'edit', 'powershell']) await setTool(id, 'Allow');
  let s = await st();
  out.push(T.ok('allowing five again leaves only bash blocked', B.eq(s['tools.blocked'], ['bash']), B.J(s['tools.blocked'])));
  out.push(T.ok('the warning is gone', !/Every tool is blocked/.test(B.win().textContent)));
  await B.flip('Start chats without MCP');
  s = await st();
  out.push(T.ok('run.noMcp true on disk', s['run.noMcp'] === true, B.J(s)));
  // two changes in a row as fast as a hand can click (120 ms apart): both land
  const blockBtn = (id) => [...perm(id).querySelectorAll('.seg button')].find(x => x.textContent.trim() === 'Block');
  const t0 = performance.now();
  blockBtn('write').click();
  await T.sleep(16);
  const lockedFor = await (async () => { while (blockBtn('edit').disabled && performance.now() - t0 < 3000) await T.sleep(4); return Math.round(performance.now() - t0); })();
  await T.sleep(Math.max(0, 120 - (performance.now() - t0)));
  blockBtn('edit').click();
  await T.until(() => perm('edit').querySelector('.seg button.on').textContent.trim() === 'Block' && !blockBtn('edit').disabled, 3000);
  s = await st();
  out.push(T.ok('two quick changes in a row (120 ms apart) both land', B.eq(s['tools.blocked'], ['bash', 'write', 'edit']), B.J(s['tools.blocked'])));
  out.push(T.ok('a control is locked for well under 100 ms while its change is saved', lockedFor < 100, lockedFor + ' ms'));
  // the same for two different zot settings (two real file writes)
  const tz = performance.now();
  B.sw('Keep zot inside').click(); await T.sleep(120); B.sw('PowerShell tool').click();
  await T.until(() => !B.sw('Keep zot inside').disabled && !B.sw('PowerShell tool').disabled, 4000); await T.sleep(150);
  let cz = await B.json(B.cfg);
  out.push(T.ok('two quick zot changes in a row both land in config.json', cz.jail_by_default === true && cz.powershell_enabled === false, `${cz.jail_by_default}/${cz.powershell_enabled} in ${Math.round(performance.now() - tz)} ms`));
  B.sw('Keep zot inside').click(); await T.sleep(120); B.sw('PowerShell tool').click();
  await T.until(() => !B.sw('Keep zot inside').disabled && !B.sw('PowerShell tool').disabled, 4000); await T.sleep(150);
  cz = await B.json(B.cfg);
  out.push(T.ok('and back again', cz.jail_by_default === false && cz.powershell_enabled === true, `${cz.jail_by_default}/${cz.powershell_enabled}`));
  out.push(T.ok('Studio state file is valid JSON with only known setting keys', Object.keys(s).every(k => /^(tools\.blocked|run\.noMcp)$/.test(k)), Object.keys(s).join(',')));
  out.push(T.health('tool switches'));
  return B.out(out);
})()
// ---
(async () => {
  // Quality, Git, Dev server, Notifications: each switch is stored under its documented key
  const out = [];
  const st = async () => { await T.sleep(450); const s = await B.json(B.state); return (s && s.settings) || {}; };
  const table = [
    ['Quality', 'Responsive', 'quality.responsive', true], ['Quality', 'SEO', 'quality.seo', true], ['Quality', 'Accessibility', 'quality.a11y', true],
    ['Git', 'Ask before pushing', 'git.confirmPushDefault', true], ['Git', 'Confirm before merging', 'git.confirmMerge', true],
    ['Dev server', 'Start when a project opens', 'dev.autoStart', false], ['Dev server', 'Reachable from your network', 'dev.lan', true],
    ['Notifications', 'A task finished', 'notify.finished', true], ['Notifications', 'A task stopped', 'notify.failed', true], ['Notifications', 'Only when the window', 'notify.onlyWhenUnfocused', true],
  ];
  let sec = '';
  for (const [section, label, key, def] of table) {
    if (section !== sec) { await B.go(section); sec = section; }
    out.push(T.ok(`${key}: shows its default (${def})`, B.swOn(label) === def, String(B.swOn(label))));
    await B.flip(label);
    const s = await st();
    out.push(T.ok(`${key}: stored as ${!def}`, s[key] === !def && B.swOn(label) === !def, B.J(s[key])));
  }
  window.__table = table;
  // Quality -> Open rules jumps to the rules section
  await B.go('Quality');
  T.click(T.text('.zs-win .zs-row button', 'Open rules')); await T.sleep(200);
  out.push(T.ok('Open rules jumps to Rules & instructions', (T.q('.zs-head-t h2') || {}).textContent === 'Rules & instructions'));
  out.push(T.ok('the Saved mark appeared after a change', !!T.q('.zs-saved')));
  out.push(T.health('studio switches'));
  return B.out(out);
})()
// ---
(async () => {
  // Protected branches editor
  const out = [];
  await B.go('Git');
  const st = async () => { await T.sleep(450); const s = await B.json(B.state); return (s && s.settings) || {}; };
  const input = () => T.q('.zs-win input[aria-label="Add branch"]');
  const pills = () => T.qa('.zs-win .zs-pill').map(p => p.textContent.trim());
  const err = () => (T.q('.zs-win .zs-list .zs-err') || {}).textContent || '';
  const add = async (v) => { T.type(input(), v); await T.sleep(30); input().form.requestSubmit(); await T.sleep(120); await T.until(() => input() && !T.q('.zs-win .zs-list button[type=submit]').disabled, 3000); };
  out.push(T.ok('defaults main and master shown', B.eq(pills(), ['main', 'master']), pills().join(',')));
  await add('production');
  out.push(T.ok('add production', B.eq(pills(), ['main', 'master', 'production']) && input().value === ''));
  let s = await st();
  out.push(T.ok('stored on disk', B.eq(s['git.protectedBranches'], ['main', 'master', 'production']), B.J(s['git.protectedBranches'])));
  await add('production');
  out.push(T.ok('exact duplicate refused with a reason', /already in the list/.test(err()) && pills().length === 3, err()));
  await add('MAIN');
  out.push(T.ok('duplicate in another case refused', /already in the list/.test(err()) && pills().length === 3, err()));
  await add('');
  out.push(T.ok('empty refused', /Type something/.test(err()), err()));
  await add('has space');
  out.push(T.ok('a name with a space refused', /Spaces are not allowed/.test(err()) && pills().length === 3, err()));
  await add('x'.repeat(101));
  out.push(T.ok('a name over 100 characters refused', /Too long/.test(err()) && pills().length === 3, err()));
  await add('release/*');
  await add('hotfix/ünï');
  out.push(T.ok('wildcard and unicode names accepted', pills().includes('release/*') && pills().includes('hotfix/ünï'), pills().join(',')));
  // names git itself would never accept
  const before = pills().length;
  for (const bad of ['..', 'a..b', 'bad~name', 'bad^name', 'bad:name', 'ends.lock', '-starts-with-dash', 'a\\b', 'end/', '@{']) await add(bad);
  const accepted = pills().slice(before);
  out.push(T.ok('names Git itself would reject are refused with a reason', accepted.length === 0 && err().length > 10, `accepted: ${accepted.join(' ')} | last message: ${err()}`));
  await add('rel*ease');
  out.push(T.ok('a wildcard in the middle is refused (only a trailing * is matched)', /only works at the end/.test(err()) && !pills().includes('rel*ease'), err()));
  for (const b of accepted) { T.click(`.zs-win button[aria-label="Remove ${b.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`); await T.sleep(160); await T.until(() => !pills().includes(b), 3000); }
  T.click('.zs-win button[aria-label="Remove master"]'); await T.until(() => !pills().includes('master'), 3000);
  s = await st();
  out.push(T.ok('remove master -> gone on disk, rest in order', B.eq(s['git.protectedBranches'], ['main', 'production', 'release/*', 'hotfix/ünï']), B.J(s['git.protectedBranches'])));
  // the backend refuses what the UI refuses
  const r = [await B.inv('cfg:studioSet', { patch: { 'git.protectedBranches': ['a b'] } }), await B.inv('cfg:studioSet', { patch: { 'git.protectedBranches': 'main' } }), await B.inv('cfg:studioSet', { patch: { 'git.protectedBranches': Array.from({ length: 51 }, (_, i) => 'b' + i) } })];
  out.push(T.ok('backend refuses a space, a string and 51 entries', r.every(x => x.ok === false), B.J(r.map(x => x.ok))));
  out.push(T.health('protected branches'));
  return B.out(out);
})()
// ---
(async () => {
  // 30 rapid toggles end in the right final state (UI clicks without waiting, then the disk)
  const out = [];
  await B.go('Notifications');
  const start = B.swOn('A task finished');
  let clicks = 0, ignored = 0;
  for (let i = 0; i < 30; i++) { const s = B.sw('A task finished'); if (s.disabled) ignored++; else { s.click(); clicks++; } await T.sleep(i % 3 === 0 ? 0 : 12); }
  await T.until(() => !B.sw('A task finished').disabled, 5000); await T.sleep(600);
  const shown = B.swOn('A task finished');
  const disk = ((await B.json(B.state)).settings || {})['notify.finished'];
  out.push(T.ok('30 rapid clicks: what the switch shows is what is on disk', shown === disk, `shown=${shown} disk=${disk} accepted=${clicks} ignoredWhileSaving=${ignored}`));
  out.push(T.ok('30 rapid clicks: the state matches the number of accepted clicks', shown === (clicks % 2 === 0 ? start : !start), `start=${start} accepted=${clicks}`));
  // the same against config.json (slower writes: a real file rewrite each time)
  await B.go('Models');
  const s0 = B.swOn('Show reasoning');
  let c2 = 0;
  for (let i = 0; i < 30; i++) { const s = B.sw('Show reasoning'); if (!s.disabled) { s.click(); c2++; } await T.sleep(i % 4 === 0 ? 0 : 9); }
  await T.until(() => !B.sw('Show reasoning').disabled, 5000); await T.sleep(400);
  const cfg = await B.json(B.cfg);
  out.push(T.ok('30 rapid clicks on a zot setting: switch, disk and click count agree', B.swOn('Show reasoning') === cfg.show_reasoning && cfg.show_reasoning === (c2 % 2 === 0 ? s0 : !s0), `shown=${B.swOn('Show reasoning')} disk=${cfg.show_reasoning} accepted=${c2}`));
  // 30 backend calls fired at once: the last one wins and the file stays valid
  const calls = []; for (let i = 0; i < 30; i++) calls.push(B.inv('cfg:setConfig', { patch: { show_reasoning: i % 2 === 0, shell_timeout_seconds: i } }));
  const rs = await Promise.all(calls);
  const c3 = await B.json(B.cfg);
  out.push(T.ok('30 parallel backend writes: all succeed, last one wins, JSON valid', rs.every(r => r.ok) && c3 && c3.show_reasoning === false && c3.shell_timeout_seconds === 29, c3 ? `${c3.show_reasoning}/${c3.shell_timeout_seconds}` : 'invalid file'));
  await B.inv('cfg:setConfig', { patch: { shell_timeout_seconds: 300, show_reasoning: true } });
  out.push(T.ok('unknown keys survived all of it', window.__same(await B.json(B.cfg), window.__changed)));
  out.push(T.health('rapid toggles'));
  return B.out(out);
})()
// ---
(async () => {
  // close Settings and reopen: everything is as it was left
  const out = [];
  await B.close();
  out.push(T.ok('Settings closes', !B.win()));
  await B.open('Tools');
  const perm = (id) => T.qa('.zs-win .zs-perm').find(p => (p.querySelector('code') || {}).firstChild.textContent.trim() === id);
  const state = () => ['read', 'write', 'edit', 'glob', 'bash', 'powershell'].map(id => perm(id).querySelector('.seg button.on').textContent.trim()[0]).join('');
  window.__toolState = state();
  out.push(T.ok('after reopen: tool switches as left (bash, write, edit blocked)', window.__toolState === 'ABBABA', window.__toolState));
  out.push(T.ok('after reopen: limits as left', B.swOn('PowerShell tool') === true && B.swOn('Keep zot inside') === false && T.q('.zs-win input[aria-label="Shell timeout in seconds"]').value === '300' && B.swOn('Start chats without MCP') === true));
  await B.go('Git');
  out.push(T.ok('after reopen: protected branches as left', B.eq(T.qa('.zs-win .zs-pill').map(p => p.textContent.trim()), ['main', 'production', 'release/*', 'hotfix/ünï'])));
  await B.close();
  return B.out(out);
})()
// ---
'reload'
// ---
(async () => {
  await B.boot();
  const out = [T.health('after reload')];
  await B.open('Tools');
  const perm = (id) => T.qa('.zs-win .zs-perm').find(p => (p.querySelector('code') || {}).firstChild.textContent.trim() === id);
  const state = ['read', 'write', 'edit', 'glob', 'bash', 'powershell'].map(id => perm(id).querySelector('.seg button.on').textContent.trim()[0]).join('');
  out.push(T.ok('after page reload: tool switches survive', state === 'ABBABA', state));
  out.push(T.ok('after page reload: zot limits survive', B.swOn('PowerShell tool') === true && T.q('.zs-win input[aria-label="Shell timeout in seconds"]').value === '300'));
  await B.go('Notifications');
  out.push(T.ok('after page reload: notification switches survive', B.swOn('A task stopped') === false && B.swOn('Only when the window') === false));
  await B.go('Quality');
  out.push(T.ok('after page reload: quality switches survive (all off)', B.swOn('Responsive') === false && B.swOn('SEO') === false && B.swOn('Accessibility') === false));
  await B.go('Dev server');
  out.push(T.ok('after page reload: dev switches survive', B.swOn('Start when a project opens') === true && B.swOn('Reachable from your network') === false));
  await B.close();
  // what the restart test compares against
  await T.sleep(500);
  const s = (await B.json(B.state)).settings;
  await B.write(B.work + '\\b4-expect.json', JSON.stringify({ settings: s, config: await B.json(B.cfg) }));
  out.push(T.ok('expected state written for the restart check', Object.keys(s).length >= 12, Object.keys(s).length));
  out.push(T.health('end'));
  return B.out([...out, T.sum()]);
})()
