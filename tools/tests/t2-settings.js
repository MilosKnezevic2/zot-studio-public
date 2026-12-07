(async () => {
  T.click('button[title="Settings"]');
  const win = await T.until(() => T.q('.zs-win'));
  const out = [T.ok('settings opens', !!win)];
  out.push(T.ok('settings window fits the screen', T.onScreen(win), JSON.stringify(win.getBoundingClientRect().toJSON())));
  const nav = T.qa('.zs-nav-i');
  out.push(T.ok('15 sections in the navigation', nav.length === 15, nav.map(n => n.textContent.trim()).join(' | ')));
  window.__sec = nav.map(n => n.textContent.trim());
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-set-accounts.png'
// ---
(async () => {
  // Every section renders, fits, and has no dead layout
  const out = [];
  const win = T.q('.zs-win');
  for (let i = 0; i < 15; i++) {
    const b = T.qa('.zs-nav-i')[i];
    b.click(); await T.sleep(90);
    const body = T.q('.zs-win');
    const wide = T.qa('.zs-win *').filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > win.getBoundingClientRect().right + 1; });
    const ctl = T.qa('.zs-win button, .zs-win input, .zs-win select').length;
    out.push(T.ok(`section "${window.__sec[i]}" renders inside the window`, !!body && wide.length === 0 && ctl > 5 && T.qa('.crash').length === 0, `controls=${ctl} overflow=${wide.slice(0, 3).map(e => String(e.className).split(' ')[0]).join(',')}`));
  }
  out.push(T.health('all sections'));
  return out.join('\n');
})()
// ---
(async () => {
  // ONE-CLICK SIGN IN: subscription (browser flow)
  const out = [];
  T.qa('.zs-nav-i')[0].click(); await T.sleep(120);
  const cards = T.qa('.zs-prov');
  const names = cards.map(c => c.textContent);
  out.push(T.ok('Claude, ChatGPT, Copilot, Kimi, xAI offered', ['Claude', 'ChatGPT', 'Copilot', 'Kimi', 'xAI'].every(n => names.some(t => t.includes(n))), cards.length));
  const card = () => T.qa('.zs-prov').find(c => /ChatGPT/.test(c.textContent));
  const before = card().textContent;
  const btn = T.text('button', 'Sign in', card()) || T.text('button', 'Reconnect', card());
  out.push(T.ok('ChatGPT has a one-click sign-in button', !!btn, before.slice(0, 80)));
  btn.click();
  const dlg = await T.until(() => T.q('.zs-dlg'));
  out.push(T.ok('sign-in dialog opens on one click', !!dlg && /Sign in to ChatGPT/.test(dlg.textContent)));
  out.push(T.ok('shows the browser step', /Opening your browser|Waiting for approval/.test(dlg.textContent)));
  const done = await T.until(() => /Signed in as/.test((T.q('.zs-dlg') || {}).textContent || ''), 6000);
  out.push(T.ok('flow finishes by itself', !!done));
  T.click(T.text('.zs-dlg button', 'Done')); await T.sleep(150);
  out.push(T.ok('card now shows signed in', /Signed in as/.test(card().textContent) && !!T.text('button', 'Sign out', card()), card().textContent.slice(0, 90)));
  // sign out with confirmation
  T.click(T.text('button', 'Sign out', card()));
  const c2 = await T.until(() => T.q('.zs-dlg'));
  out.push(T.ok('sign out asks for confirmation', !!c2));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(120);
  out.push(T.ok('cancel keeps the account', /Signed in as/.test(card().textContent)));
  T.click(T.text('button', 'Sign out', card())); await T.until(() => T.q('.zs-dlg'));
  T.q('.zs-dlg button[type="submit"]').click(); await T.sleep(200);
  out.push(T.ok('confirm signs out', !/Signed in as/.test(card().textContent), card().textContent.slice(0, 80)));
  return out.join('\n');
})()
// ---
(async () => {
  // cancel mid-flow + double click + device code + paste code
  const out = [];
  const card = (n) => T.qa('.zs-prov').find(c => c.textContent.includes(n));
  const sign = (n) => T.text('button', 'Sign in', card(n)) || T.text('button', 'Reconnect', card(n));
  let b = sign('ChatGPT'); b.click(); b.click();
  await T.until(() => T.q('.zs-dlg'));
  out.push(T.ok('double click opens only one dialog', T.qa('.zs-dlg').length === 1));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(2800);
  out.push(T.ok('cancel mid-flow: no late sign-in, no error', !/Signed in as/.test(card('ChatGPT').textContent) && (window.__zsErrors || 0) === 0));
  // paste code path with validation
  sign('ChatGPT').click(); await T.until(() => T.q('.zs-dlg'));
  T.click(T.text('.zs-dlg button', 'Paste code')); await T.sleep(100);
  T.click(T.text('.zs-dlg button', 'Continue')); await T.sleep(80);
  out.push(T.ok('empty code is rejected with a message', /Paste the code/.test(T.q('.zs-dlg').textContent) && !/Signed in as/.test(T.q('.zs-dlg').textContent)));
  T.type('.zs-dlg input', 'abc'); await T.sleep(40);
  T.click(T.text('.zs-dlg button', 'Continue')); await T.sleep(80);
  out.push(T.ok('too short code is rejected', /too short/.test(T.q('.zs-dlg').textContent)));
  T.type('.zs-dlg input', 'CODE-1234-5678'); await T.sleep(40);
  T.click(T.text('.zs-dlg button', 'Continue'));
  out.push(T.ok('valid code signs in', !!(await T.until(() => /Signed in as/.test((T.q('.zs-dlg') || {}).textContent || ''), 4000))));
  T.click(T.text('.zs-dlg button', 'Done')); await T.sleep(120);
  // device code provider
  const dv = T.qa('.zs-prov').find(c => /Copilot/.test(c.textContent));
  T.click(T.text('button', 'Sign in', dv)); await T.until(() => T.q('.zs-dlg'));
  out.push(T.ok('device-code provider shows a code with Copy', /WDJB-MJHT/.test(T.q('.zs-dlg').textContent) && !!T.text('.zs-dlg button', 'Copy')));
  // Esc closes only the dialog
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await T.sleep(150);
  out.push(T.ok('Esc closes the dialog but not Settings', !T.q('.zs-dlg') && !!T.q('.zs-win')));
  return out.join('\n');
})()
// ---
(async () => {
  // API key: validation, masking, never stored
  const out = [];
  const card = () => T.qa('.zs-prov').find(c => /OpenRouter/.test(c.textContent));
  out.push(T.ok('API-key providers are listed', !!card()));
  T.click(T.text('button', 'Add key', card())); await T.until(() => T.q('.zs-dlg'));
  const inp = () => T.q('.zs-dlg input');
  out.push(T.ok('key field is masked', inp().type === 'password'));
  const submit = () => T.q('.zs-dlg button[type="submit"]').click();
  submit(); await T.sleep(60);
  out.push(T.ok('empty key rejected', /Paste your key/.test(T.q('.zs-dlg').textContent)));
  T.type(inp(), 'short'); submit(); await T.sleep(60);
  out.push(T.ok('short key rejected', /too short/.test(T.q('.zs-dlg').textContent)));
  T.type(inp(), 'sk-or-v1 aaaaaaaaaaaaaaaaaaaaaaaa'); submit(); await T.sleep(60);
  out.push(T.ok('key with a space rejected', /cannot contain spaces/.test(T.q('.zs-dlg').textContent)));
  const SECRET = 'sk-or-v1-SECRETSECRETSECRETSECRET9876';
  T.type(inp(), SECRET); submit(); submit(); submit();
  await T.until(() => !T.q('.zs-dlg'), 4000); await T.sleep(150);
  out.push(T.ok('valid key saves, card shows last 4 only', /9876/.test(card().textContent) && !card().textContent.includes('SECRETSECRET'), card().textContent.slice(0, 100)));
  await T.sleep(400);
  const dump = Object.keys(localStorage).map(k => localStorage.getItem(k)).join('|');
  out.push(T.ok('the key is NOT written to storage', !dump.includes('SECRETSECRET') && dump.includes('9876')));
  out.push(T.ok('the key is not left in the page', !document.body.innerHTML.includes('SECRETSECRET')));
  out.push(T.health('after accounts'));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-set-accounts2.png'
// ---
(async () => {
  // Skills / MCP / Tools exist and react
  const out = [];
  const go = async (name) => { T.click(T.text('.zs-nav-i', name)); await T.sleep(140); return T.q('.zs-win').textContent; };
  let t = await go('Skills');
  out.push(T.ok('Skills lists the installed skills', ['arsenal', 'project-bootstrap', 'write-zot-extension', 'write-zot-themes'].every(s => t.includes(s))));
  const sw = T.qa('.zs-win [role="switch"]:not(:disabled)');
  out.push('   skills switches=' + sw.length + ' buttons=' + T.qa('.zs-win button').map(b => b.textContent.trim()).filter(Boolean).slice(0, 40).join('|'));
  if (!sw.length) return out.join('\n') + '\nFAIL no switches in Skills';
  const s0 = sw[0].getAttribute('aria-checked'); sw[0].click(); await T.sleep(80);
  out.push(T.ok('a skill can be switched off/on', T.qa('.zs-win [role="switch"]:not(:disabled)')[0].getAttribute('aria-checked') !== s0));
  T.qa('.zs-win [role="switch"]:not(:disabled)')[0].click(); await T.sleep(60);
  t = await go('MCP');
  out.push(T.ok('MCP lists servers with status', ['github', 'playwright', 'context7', 'figma', 'postgres'].every(s => t.includes(s)) && /expired|error/i.test(t)));
  const add = T.text('.zs-win button', 'Add server') || T.text('.zs-win button', 'Add');
  if (!add) return out.join('\n') + '\nFAIL no Add server button: ' + T.qa('.zs-win button').map(b => b.textContent.trim()).filter(Boolean).join('|');
  add.click(); await T.until(() => T.q('.zs-dlg'));
  T.q('.zs-dlg button[type="submit"]').click(); await T.sleep(80);
  out.push(T.ok('Add server: empty form is rejected', !!T.q('.zs-dlg') && /required|Give|name/i.test(T.q('.zs-dlg').textContent)));
  const ins = T.qa('.zs-dlg input');
  T.type(ins[0], 'github'); await T.sleep(30);
  if (ins[1]) T.type(ins[1], 'npx some-server');
  T.q('.zs-dlg button[type="submit"]').click(); await T.sleep(100);
  out.push(T.ok('Add server: duplicate name is rejected', !!T.q('.zs-dlg') && /already|exists|unique|taken/i.test(T.q('.zs-dlg').textContent), T.q('.zs-dlg') ? T.q('.zs-dlg').textContent.slice(0, 160) : 'closed'));
  T.type(T.qa('.zs-dlg input')[0], 'my-new-server-' + 'x'.repeat(60)); await T.sleep(30);
  T.q('.zs-dlg button[type="submit"]').click(); await T.sleep(200);
  out.push(T.ok('Add server: over-long name is rejected with a reason', !!T.q('.zs-dlg') && /40 at most/.test(T.q('.zs-dlg').textContent)));
  T.type(T.qa('.zs-dlg input')[0], 'my-new-server-' + 'x'.repeat(26)); await T.sleep(30);
  T.q('.zs-dlg button[type="submit"]').click(); await T.sleep(1500);
  const closed = !T.q('.zs-dlg');
  if (!closed) T.click(T.text('.zs-dlg button', 'Cancel'));
  await T.sleep(100);
  const win = T.q('.zs-win');
  out.push(T.ok('Add server: valid form adds it, a 40-character name does not break layout', closed && /my-new-server/.test(win.textContent) && T.qa('.zs-win *').every(e => { const r = e.getBoundingClientRect(); return !(r.width > 0 && r.height > 0 && r.right > win.getBoundingClientRect().right + 1); })));
  t = await go('Tools');
  out.push(T.ok('Tools lists built-in tools with permission modes', ['read', 'write', 'edit', 'bash'].every(s => t.includes(s)) && /Ask first/.test(t) && /Block/.test(t)));
  out.push(T.ok('Tools has safety controls', /jail/i.test(t) && /Protected paths/i.test(t) && /\.env/.test(t)));
  t = await go('Team');
  out.push(T.ok('Team & security section has redaction and audit log', /redact/i.test(t) && /audit/i.test(t)));
  t = await go('Data');
  out.push(T.ok('Data & backup explains nothing is lost on a crash', /crash/i.test(t) && /backup/i.test(t)));
  const del = T.text('.zs-win button', 'Delete all') || T.text('.zs-win button', 'Delete');
  if (!del) return out.join('\n') + '\nFAIL no Delete all button: ' + T.qa('.zs-win button').map(b => b.textContent.trim()).filter(Boolean).join('|');
  del.click(); await T.until(() => T.q('.zs-dlg'));
  const sb = T.q('.zs-dlg button[type="submit"]');
  out.push(T.ok('Delete all data is locked until DELETE is typed', sb.disabled));
  T.type('.zs-dlg input', 'delete'); await T.sleep(50);
  out.push(T.ok('lower-case "delete" is not enough', T.q('.zs-dlg button[type="submit"]').disabled));
  T.click(T.text('.zs-dlg button', 'Cancel')); await T.sleep(100);
  out.push(T.health('after agent sections'));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-set-data.png'
// ---
(async () => {
  // search + rapid section switching + close/reopen persistence
  const out = [];
  const s = T.q('.zs-nav input') || T.q('.zs-win .search-in input');
  T.type(s, 'force'); await T.sleep(200);
  const vis = T.qa('.zs-nav-i').filter(b => b.getBoundingClientRect().height > 0);
  out.push(T.ok('search narrows the sections', vis.length > 0 && vis.length < 15, vis.map(v => v.textContent.trim()).join(',')));
  T.type(s, 'qqqqzzzz'); await T.sleep(200);
  out.push(T.ok('search with no hit does not crash', T.qa('.crash').length === 0 && !!T.q('.zs-win')));
  T.type(s, ''); await T.sleep(150);
  for (let r = 0; r < 4; r++) for (const b of T.qa('.zs-nav-i')) { b.click(); }
  await T.sleep(300);
  out.push(T.ok('60 rapid section switches survive', !!T.q('.zs-win') && T.qa('.crash').length === 0));
  // every enabled switch in every section toggled twice
  let n = 0;
  for (let i = 0; i < 15; i++) {
    T.qa('.zs-nav-i')[i].click(); await T.sleep(50);
    const k = T.qa('.zs-win [role="switch"]:not(:disabled)').length;
    for (let j = 0; j < k; j++) { const el = T.qa('.zs-win [role="switch"]:not(:disabled)')[j]; if (!el) break; el.click(); n++; if (T.q('.zs-dlg')) { T.click(T.text('.zs-dlg button', 'Cancel') || T.q('.zs-dlg .ibtn')); await T.sleep(40); } }
    for (let j = 0; j < k; j++) { const el = T.qa('.zs-win [role="switch"]:not(:disabled)')[j]; if (!el) break; el.click(); n++; if (T.q('.zs-dlg')) { T.click(T.text('.zs-dlg button', 'Cancel') || T.q('.zs-dlg .ibtn')); await T.sleep(40); } }
  }
  out.push(T.ok(`toggled ${n} switches across all sections without a crash`, n > 40 && T.qa('.crash').length === 0 && !!T.q('.zs-win')));
  T.click(T.text('.zs-nav-i', 'Appearance')); await T.sleep(100);
  T.click(T.text('.theme', 'Deep Sea')); await T.sleep(150);
  out.push(T.ok('theme applies', getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#3de0c8'));
  T.click('button[aria-label="Close settings"]'); await T.sleep(150);
  out.push(T.ok('settings closes', !T.q('.zs-win')));
  T.click('button[title="Settings"]'); await T.until(() => T.q('.zs-win'));
  const card = T.qa('.zs-prov').find(c => /OpenRouter/.test(c.textContent));
  out.push(T.ok('sign-ins are remembered after closing', /9876/.test(card.textContent)));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await T.sleep(150);
  out.push(T.ok('Esc closes settings', !T.q('.zs-win')));
  out.push(T.health('settings end'));
  return out.join('\n');
})()
// ---
'size:900x600'
// ---
(async () => {
  const out = [];
  T.click('button[title="Settings"]'); const win = await T.until(() => T.q('.zs-win')); await T.sleep(150);
  let bad = [];
  for (let i = 0; i < 15; i++) {
    T.qa('.zs-nav-i')[i].click(); await T.sleep(60);
    if (!T.onScreen(win)) bad.push('win');
    const w = T.qa('.zs-win *').filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > win.getBoundingClientRect().right + 1; });
    if (w.length) bad.push(window.__sec[i] + ':' + String(w[0].className).split(' ')[0]);
  }
  out.push(T.ok('900x600: every section fits the small window', bad.length === 0, bad.join(' ')));
  out.push(T.ok('900x600: close button reachable', T.onScreen('button[aria-label="Close settings"]')));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-set-900.png'
// ---
(async () => { T.click('button[aria-label="Close settings"]'); await T.sleep(100); return [T.health('end'), T.sum()].join('\n'); })()
