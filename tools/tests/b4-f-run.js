// b4-f: settings are CONSUMED. A chat started after a change really passes the right flags to zot
// (--tools / --no-tools / --no-mcp / --append-system-prompt), recorded by the scripted zot in fake-argv.jsonl.
// Also: quality switches and the page check, protected branches in the Git UI, notifications.
// Person: "fresh". Fourth argument "site" is not available in b4-bg, so the web project is written by the test.
// ---
(async () => {
  await B.boot();
  const out = [];
  // a small static site: Studio detects it as a web project (built-in static server), so quality goals apply
  await B.write(B.work + '\\index.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>B4 fixture home page</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Fixture</h1><p>Hello.</p></body></html>');
  const p = await B.project();
  out.push(T.ok('the folder is detected as a web project', !!p && !!p.dev, B.J(p && p.dev)));
  window.__flags = async (text) => { const ok = await B.send(text + ' [args]'); const a = await B.argv(); return ok && a ? a.args : null; };
  window.__set = (patch) => B.inv('cfg:studioSet', { patch });
  const a = await window.__flags('defaults');
  window.__a0 = a;
  out.push(T.ok('defaults: no --tools, no --no-tools, no --no-mcp', !!a && !a.includes('--tools') && !a.includes('--no-tools') && !a.includes('--no-mcp'), B.J(a).slice(0, 300)));
  const sp = B.flagVal(a, '--append-system-prompt') || '';
  out.push(T.ok('defaults: all three quality goals are appended to the system prompt', /- Responsive:/.test(sp) && /- SEO at a senior level/.test(sp) && /- Accessibility: WCAG 2.2 AA/.test(sp), sp.slice(0, 120)));
  out.push(T.ok('the responsive goal names the device widths Studio will measure', /measures every page at [\d, ]+ px/.test(sp), (sp.match(/measures every page at [^.]*/) || [''])[0]));
  out.push(T.ok('zot always runs in json mode in the project folder', a[0] === '--json' && B.flagVal(a, '--cwd').toLowerCase() === B.work.toLowerCase()));
  return B.out(out);
})()
// ---
(async () => {
  // tools: driven through the real switches, then a chat
  const out = [];
  await B.open('Tools');
  const perm = (id) => T.qa('.zs-win .zs-perm').find(x => (x.querySelector('code') || {}).firstChild.textContent.trim() === id);
  const setTool = async (id, what) => { const b = [...perm(id).querySelectorAll('.seg button')].find(x => x.textContent.trim() === what); if (b.classList.contains('on')) return; b.click(); await T.until(() => { const x = [...perm(id).querySelectorAll('.seg button')].find(y => y.textContent.trim() === what); return x.classList.contains('on') && !x.disabled; }, 4000); await T.sleep(40); };
  window.__setTool = setTool; window.__perm = perm;
  await setTool('bash', 'Block');
  await B.close(); await T.sleep(500);
  let a = await window.__flags('bash blocked');
  out.push(T.ok('bash blocked -> --tools read,write,edit,glob', !!a && B.flagVal(a, '--tools') === 'read,write,edit,glob' && !a.includes('--no-tools'), a ? String(B.flagVal(a, '--tools')) : 'no run'));
  await B.open('Tools');
  await setTool('write', 'Block'); await setTool('edit', 'Block');
  await B.close(); await T.sleep(500);
  a = await window.__flags('three blocked');
  out.push(T.ok('bash, write, edit blocked -> --tools read,glob', !!a && B.flagVal(a, '--tools') === 'read,glob', a ? String(B.flagVal(a, '--tools')) : 'no run'));
  // powershell: only part of the list when it is enabled in zot
  await B.open('Tools');
  await setTool('bash', 'Allow'); await setTool('write', 'Allow'); await setTool('edit', 'Allow'); await setTool('glob', 'Block');
  await B.close(); await T.sleep(500);
  a = await window.__flags('glob blocked, powershell off');
  out.push(T.ok('PowerShell off in zot: it is not in the allow-list', !!a && B.flagVal(a, '--tools') === 'read,write,edit,bash', a ? String(B.flagVal(a, '--tools')) : 'no run'));
  await B.open('Tools');
  await B.flip('PowerShell tool');
  await B.close(); await T.sleep(500);
  a = await window.__flags('glob blocked, powershell on');
  out.push(T.ok('PowerShell on in zot: the allow-list includes powershell (otherwise --tools would switch it off)', !!a && B.flagVal(a, '--tools') === 'read,write,edit,bash,powershell', a ? String(B.flagVal(a, '--tools')) : 'no run'));
  await B.open('Tools');
  await setTool('powershell', 'Block');
  await B.close(); await T.sleep(500);
  a = await window.__flags('glob and powershell blocked');
  out.push(T.ok('PowerShell blocked in Studio: left out again', !!a && B.flagVal(a, '--tools') === 'read,write,edit,bash', a ? String(B.flagVal(a, '--tools')) : 'no run'));
  // everything blocked
  await B.open('Tools');
  for (const id of ['read', 'write', 'edit', 'bash']) await setTool(id, 'Block');
  await B.close(); await T.sleep(500);
  a = await window.__flags('all blocked');
  out.push(T.ok('every tool blocked -> --no-tools (and no --tools)', !!a && a.includes('--no-tools') && !a.includes('--tools'), B.J(a).slice(0, 200)));
  // nothing blocked again: the flag disappears completely
  await B.open('Tools');
  for (const id of ['read', 'write', 'edit', 'glob', 'bash', 'powershell']) await setTool(id, 'Allow');
  await B.close(); await T.sleep(500);
  a = await window.__flags('all allowed');
  out.push(T.ok('all allowed again -> neither flag (zot decides, PowerShell preference included)', !!a && !a.includes('--tools') && !a.includes('--no-tools'), B.J(a).slice(0, 200)));
  out.push(T.health('tool flags'));
  return B.out(out);
})()
// ---
(async () => {
  // MCP switch, and the zot limits that zot reads itself
  const out = [];
  await B.open('Tools');
  await B.flip('Start chats without MCP');
  await B.flip('Keep zot inside');
  await B.close(); await T.sleep(500);
  let a = await window.__flags('no mcp');
  out.push(T.ok('Start chats without MCP -> --no-mcp', !!a && a.includes('--no-mcp'), B.J(a).slice(0, 200)));
  const c = await B.json(B.cfg);
  out.push(T.ok('jail and PowerShell are in config.json, where zot reads them itself (Studio passes no flag for them)', c.jail_by_default === true && c.powershell_enabled === true && !a.some(x => /jail/.test(x)), B.J(c)));
  await B.open('Tools');
  await B.flip('Start chats without MCP'); await B.flip('Keep zot inside');
  await B.close(); await T.sleep(500);
  a = await window.__flags('mcp back');
  out.push(T.ok('switched back -> no --no-mcp', !!a && !a.includes('--no-mcp')));
  return B.out(out);
})()
// ---
(async () => {
  // quality switches change the system prompt text
  const out = [];
  const sp = (a) => (a ? B.flagVal(a, '--append-system-prompt') || '' : 'NO RUN');
  const has = (t) => [/- Responsive:/.test(t), /- SEO at a senior level/.test(t), /- Accessibility:/.test(t)].map(x => (x ? 1 : 0)).join('');
  await B.open('Quality');
  await B.flip('SEO');
  await B.close(); await T.sleep(500);
  let a = await window.__flags('seo off');
  out.push(T.ok('SEO off -> the SEO goal is gone, the other two stay', has(sp(a)) === '101', has(sp(a))));
  await B.open('Quality'); await B.flip('Accessibility'); await B.close(); await T.sleep(500);
  a = await window.__flags('seo and a11y off');
  out.push(T.ok('Accessibility off too -> only the responsive goal', has(sp(a)) === '100', has(sp(a))));
  await B.open('Quality'); await B.flip('Responsive'); await B.close(); await T.sleep(500);
  a = await window.__flags('all quality off');
  out.push(T.ok('all three off -> no --append-system-prompt at all', !!a && !a.includes('--append-system-prompt'), B.J(a).slice(0, 200)));
  T.key('n', { ctrlKey: true }, window); await T.sleep(500);
  out.push(T.ok('with every check off the new-chat screen no longer promises checks after every task', !T.q('.nc-guard'), (T.q('.nc-guard') || {}).textContent));
  await B.open('Quality'); await B.flip('SEO'); await B.close(); await T.sleep(500);
  T.key('n', { ctrlKey: true }, window); await T.sleep(500);
  out.push(T.ok('with only SEO on the new-chat screen names SEO and not the responsive check', !!T.q('.nc-guard') && /SEO/.test(T.q('.nc-guard').textContent) && !/Responsive/.test(T.q('.nc-guard').textContent), (T.q('.nc-guard') || {}).textContent));
  a = await window.__flags('only seo');
  out.push(T.ok('only SEO on -> only the SEO goal, and no device widths sentence', has(sp(a)) === '010' && !/measures every page/.test(sp(a)), has(sp(a))));
  await B.open('Quality'); await B.flip('Responsive'); await B.flip('Accessibility'); await B.close(); await T.sleep(500);
  a = await window.__flags('all on again');
  out.push(T.ok('all on again -> all three goals', has(sp(a)) === '111', has(sp(a))));
  out.push(T.ok('the appended text is identical to the one at the start (nothing accumulates)', sp(a) === (B.flagVal(window.__a0, '--append-system-prompt') || '')));
  // a chat WITHOUT a web project gets no quality text
  T.click(T.qa('.phead').find(h => /No project/.test(h.textContent)).querySelector('.node-more')); await T.sleep(500);
  a = await window.__flags('no project');
  out.push(T.ok('a chat without a project gets no quality goals', !!a && !a.includes('--append-system-prompt'), B.J(a).slice(0, 160)));
  out.push(T.health('quality flags'));
  return B.out(out);
})()
// ---
(async () => {
  // quality.responsive and the page check: with the switch off the check must not run
  const out = [];
  const row = T.qa('.phead').find(h => (h.getAttribute('title') || '').toLowerCase() === B.proj.path.toLowerCase());
  if (!row.closest('.pgroup').classList.contains('cur')) row.click();
  await T.sleep(400);
  let scans = 0;
  const off = window.zot.on('site:progress', () => { scans++; });
  const r = await B.inv('dev:start', { id: B.proj.id, cwd: B.proj.path, port: 4797 });
  out.push(T.ok('the built-in static server starts (localhost only)', r.ok, B.J(r).slice(0, 200)));
  let st = null;
  for (let i = 0; i < 40 && !(st && st.ready); i++) { st = await B.inv('dev:status', { id: B.proj.id }); await T.sleep(250); }
  out.push(T.ok('the dev server is ready', !!(st && st.ready && /127\.0\.0\.1|localhost/.test(st.url)), B.J(st && { ready: st.ready, url: st.url })));
  await T.sleep(6000);
  window.__scansOn = scans;
  out.push(T.ok('quality.responsive ON: the page check runs by itself once the server is up', scans > 0, 'progress events: ' + scans));
  await window.__set({ 'quality.responsive': false });
  await T.sleep(800);
  scans = 0;
  // a finished task normally triggers a re-check
  await B.send('small task');
  await T.sleep(5000);
  out.push(T.ok('quality.responsive OFF: no page check runs, also not after a finished task', scans === 0, 'progress events: ' + scans));
  await window.__set({ 'quality.responsive': true });
  await T.sleep(5000);
  out.push(T.ok('switching it back ON starts the check again', scans > 0, 'progress events: ' + scans));
  off();
  await B.inv('dev:stop', { id: B.proj.id });
  await T.sleep(600);
  const s2 = await B.inv('dev:status', { id: B.proj.id });
  out.push(T.ok('the dev server is stopped again', !s2.running, B.J({ running: s2.running })));
  out.push(T.health('page check'));
  return B.out(out);
})()
// ---
(async () => {
  // everything else: what reads each key. Checked through the consumers' own inputs.
  const out = [];
  // dev.lan: the default for a NEW project's dev settings
  await window.__set({ 'dev.lan': false });
  await B.write(B.work + '\\sub-site\\index.html', '<!doctype html><title>second site</title><h1>x</h1>');
  const p2 = await B.inv('projects:create', { mode: 'existing', path: B.work + '\\sub-site', github: 'none', git: false });
  out.push(T.ok('dev.lan off -> a new web project starts with lan: false', p2.ok && p2.project.dev && p2.project.dev.lan === false, B.J(p2.project && p2.project.dev)));
  await window.__set({ 'dev.lan': true });
  await B.write(B.work + '\\sub-site2\\index.html', '<!doctype html><title>third site</title><h1>x</h1>');
  const p3 = await B.inv('projects:create', { mode: 'existing', path: B.work + '\\sub-site2', github: 'none', git: false });
  out.push(T.ok('dev.lan on -> a new web project starts with lan: true', p3.ok && p3.project.dev && p3.project.dev.lan === true, B.J(p3.project && p3.project.dev)));
  // settings:changed reaches the window for every key
  const seen = [];
  const off = window.zot.on('settings:changed', (e) => seen.push(e && e.key));
  await window.__set({ 'notify.finished': false, 'git.confirmMerge': false });
  await T.sleep(200);
  off();
  out.push(T.ok('every stored key announces itself (settings:changed)', seen.includes('notify.finished') && seen.includes('git.confirmMerge'), seen.join(',')));
  await window.__set({ 'notify.finished': true, 'git.confirmMerge': true });
  // keys the backend accepts but no control shows and nothing reads
  const g = await B.inv('cfg:studioGet');
  const hiddenKeys = ['quality.blockCommitOnFail', 'git.branchPattern', 'data.crashRecovery'];
  out.push(T.ok('cfg:studioGet still returns three keys that have no control and no reader (dead settings, see report)', hiddenKeys.every(k => k in g.settings), hiddenKeys.filter(k => k in g.settings).join(', ')));
  await B.open('Data');
  // The daily backup is real since the backup folder feature (zotcfg autoBackupTick, unit tested); no interval is offered.
  out.push(T.ok('the window does not promise a backup interval it does not have', !/every \d+ days/i.test(B.win().textContent)));
  await B.close();
  out.push(T.health('consumers'));
  return B.out([...out, T.sum()]);
})()
