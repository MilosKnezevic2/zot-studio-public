// b4-j: Data & backup and the Activity log, in the real window. (2000 files, a 300 MB file, a running writer and
// 50 000 log entries are covered against the same backend functions in tools\tests\unit\zotcfg2.test.mjs.)
// Person: "signed" (auth.json and mcp-auth.json full of markers, so a leak into a backup would be found).
// ---
(async () => {
  await B.boot();
  const out = [];
  await B.project();
  // real chats, made the way a person makes them
  await B.send('first chat for the backup');
  T.key('n', { ctrlKey: true }, window); await T.sleep(400);
  await B.send('second chat for the backup');
  // plus 300 session files written directly, and credential files in places a careless copy would pick up
  await B.fs({ op: 'bulk', dir: B.home + '\\sessions\\bulkdir', count: 300, prefix: 'chat-', ext: '.jsonl', text: '{"type":"meta","meta":{"id":"bulk-{i}","cwd":"C:\\\\nowhere"}}\n{"type":"message","message":{"role":"user","content":[{"text":"bulk {i}"}]}}\n' });
  await B.multi([
    { op: 'write', path: B.home + '\\sessions\\auth.json', text: '{"k":"' + B.M + '-in-sessions"}' },
    { op: 'write', path: B.home + '\\sessions\\bulkdir\\mcp-auth.json', text: B.M },
    { op: 'write', path: B.profile + '\\auth.json', text: B.M },
    { op: 'write', path: B.profile + '\\other-state.json', text: '{"keep":true}' },
    { op: 'write', path: B.home + '\\sessions\\ünï 🚀 chat.jsonl', text: '{"type":"meta","meta":{"id":"u"}}\n' },
  ]);
  await T.sleep(600);
  await B.open('Data');
  const info = await B.inv('cfg:dataInfo');
  const tree = await B.fs({ op: 'tree', path: B.home + '\\sessions', hash: false });
  const jsonl = tree.files.filter(f => /\.jsonl$/i.test(f[0]));
  const bytes = tree.files.reduce((a, f) => a + f[1], 0);
  out.push(T.ok('the number of chat files shown equals the files on disk', info.sessionCount === jsonl.length && jsonl.length >= 303, `${info.sessionCount} / ${jsonl.length}`));
  out.push(T.ok('the size shown equals the bytes on disk', info.sessionBytes === bytes, `${info.sessionBytes} / ${bytes}`));
  const row = B.row('Chats are stored on this computer');
  out.push(T.ok('the row shows that folder, count and size', row.textContent.includes(B.home + '\\sessions') && row.textContent.includes(`${jsonl.length} chat files`), row.textContent.slice(0, 200)));
  out.push(T.ok('Studio\'s own data folder is shown', B.row("Studio's own data").textContent.includes(B.profile)));
  out.push(T.ok('no backups yet: explained', /No backups yet/.test(B.win().textContent)));
  T.click(row.querySelector('button[aria-label="Copy path"]')); await T.sleep(100);
  out.push(T.ok('Copy path confirms', /Path copied/.test(B.toast())));
  for (const name of ['Open folder', 'Open backups folder']) { T.click(T.text('.zs-win button', name)); await T.sleep(200); }
  out.push(T.ok('the Open folder buttons do nothing harmful in test mode', T.qa('.crash').length === 0 && !!B.win()));
  window.__tree = tree;
  out.push(T.health('data section'));
  return B.out(out);
})()
// ---
(async () => {
  // Back up now
  const out = [];
  const btn = () => T.qa('.zs-win button').find(b => /Back up now|Backing up/.test(b.textContent));
  btn().click(); btn().click(); btn().click();
  await T.until(() => /Backup created/.test(B.toast()), 20000);
  out.push(T.ok('Back up now reports what it copied', /Backup created: \d+ files, [\d.]+ (KB|MB)/.test(B.toast()), B.toast()));
  await T.until(() => T.qa('.zs-win .zs-item').some(i => /backups\\/.test(i.textContent)), 5000);
  const info = await B.inv('cfg:dataInfo');
  out.push(T.ok('three quick clicks made ONE backup', info.backups.length === 1, info.backups.length));
  const b = info.backups[0];
  out.push(T.ok('the backup is listed with date, size and path', T.qa('.zs-win .zs-item').some(i => i.textContent.includes(b.file)) && /^\d{4}-\d{2}-\d{2}T/.test(b.name)));
  const copy = await B.fs({ op: 'tree', path: b.file + '\\sessions' });
  const src = await B.fs({ op: 'tree', path: B.home + '\\sessions' });
  const want = src.files.filter(f => !/^(mcp-)?auth\.json/i.test(f[0].split('/').pop()));
  out.push(T.ok('the copy has the same list of session files (credential files left out)', B.eq(copy.files.map(f => f[0]).sort(), want.map(f => f[0]).sort()), `${copy.files.length} / ${want.length}`));
  const hs = new Map(want.map(f => [f[0], f[2]]));
  const diff = copy.files.filter(f => hs.get(f[0]) !== f[2]).map(f => f[0]);
  out.push(T.ok('every copied file has the same content (sha1)', diff.length === 0 && copy.files.length > 300, diff.slice(0, 3).join(',')));
  const st = await B.fs({ op: 'tree', path: b.file + '\\studio' });
  out.push(T.ok("Studio's state is in the backup (studio-state.json and other top-level json), auth.json is not", st.files.some(f => f[0] === 'studio-state.json') && st.files.some(f => f[0] === 'other-state.json') && !st.files.some(f => /auth/i.test(f[0])), st.files.map(f => f[0]).join(',')));
  const all = await B.fs({ op: 'tree', path: b.file, hash: false });
  out.push(T.ok('no auth.json or mcp-auth.json anywhere in the backup', !all.files.some(f => /auth\.json/i.test(f[0]))));
  const g = await B.grep(b.file);
  out.push(T.ok('MARKER SEARCH: no credential text in any file of the backup', g.ok && g.hits.length === 0 && g.scanned === all.files.length, B.J({ hits: g.hits, scanned: g.scanned })));
  const meta = await B.json(b.file + '\\backup.json');
  out.push(T.ok('backup.json describes it (files, bytes, skipped credentials)', meta && meta.files === copy.files.length + st.files.length && meta.skipped >= 2 && meta.failed === 0, B.J(meta)));
  out.push(T.ok('no half-finished folder is left', !(await B.fs({ op: 'ls', path: B.profile + '\\backups' })).items.some(f => /partial/.test(f))));
  return B.out(out);
})()
// ---
(async () => {
  // during a running chat; keeps 10
  const out = [];
  await B.close();
  const ta = T.q('.composer textarea');
  T.type(ta, 'a long task [slow]'); await T.sleep(80); T.key('Enter', {}, ta);
  await T.until(() => T.q('.send.stop'), 6000);
  await T.sleep(700);
  const r = await B.inv('cfg:backupNow');
  out.push(T.ok('a backup made while a chat is running succeeds', r.ok && r.failed === 0, B.J({ ok: r.ok, files: r.files, failed: r.failed, error: r.error })));
  out.push(T.ok('the chat keeps running during and after the backup', !!T.q('.send.stop')));
  const live = await B.fs({ op: 'grep', path: r.folder + '\\sessions', needle: 'a long task [slow]' });
  out.push(T.ok('the running chat\'s file is in the backup, with the message that is being answered', live.ok && live.hits.length === 1 && /named-studio/.test(live.hits[0]), B.J(live.hits)));
  T.click('.send.stop'); await T.until(() => !T.q('.send.stop'), 8000);
  // ten more: only the newest ten stay
  const names = [];
  for (let i = 0; i < 10; i++) { const x = await B.inv('cfg:backupNow'); if (x.ok) names.push(x.folder.split('\\').pop()); }
  const info = await B.inv('cfg:dataInfo');
  out.push(T.ok('after 12 backups exactly 10 are kept', info.backups.length === 10 && info.keep === 10, info.backups.length));
  out.push(T.ok('the ten kept are the newest ten', B.eq(info.backups.map(b => b.name), [...names].sort().reverse())));
  await B.fs({ op: 'write', path: B.profile + '\\backups\\my-own-notes.txt', text: 'mine' });
  await B.inv('cfg:backupNow');
  out.push(T.ok('a file of the person inside the backups folder is never deleted', await B.exists(B.profile + '\\backups\\my-own-notes.txt')));
  await B.open('Data');
  out.push(T.ok('the list shows the ten, newest first, and says how many are kept', T.qa('.zs-win .zs-item').filter(i => /backups\\/.test(i.textContent)).length === 10 && /keeps the newest 10 backups/.test(B.win().textContent)));
  out.push(T.ok('ten rows fit', B.fits() === '', B.fits()));
  out.push(T.health('backups'));
  return B.out(out);
})()
// ---
(async () => {
  // the target cannot be written: the backups folder is a file
  const out = [];
  await B.fs({ op: 'rename', from: B.profile + '\\backups', to: B.profile + '\\backups-moved' });
  await B.write(B.profile + '\\backups', 'a file in the way');
  T.click('.zs-win button[aria-label="Refresh"]');
  await B.go('Activity'); await B.go('Data');
  out.push(T.ok('the section still loads when the backups folder is unusable', /No backups yet/.test(B.win().textContent) && !!B.row('Chats are stored on this computer')));
  T.qa('.zs-win button').find(b => /Back up now/.test(b.textContent)).click();
  await T.until(() => /could not be written|not a folder/.test(B.toast()), 8000);
  out.push(T.ok('Back up now fails with a clear reason', /is a file, not a folder/.test(B.toast()), B.toast()));
  out.push(T.ok('the file in the way is untouched', (await B.read(B.profile + '\\backups')) === 'a file in the way'));
  out.push(T.ok('the button is usable again after the failure', !T.qa('.zs-win button').find(b => /Back up now/.test(b.textContent)).disabled));
  await B.fs({ op: 'rm', path: B.profile + '\\backups' });
  await B.fs({ op: 'rename', from: B.profile + '\\backups-moved', to: B.profile + '\\backups' });
  const r = await B.inv('cfg:backupNow');
  out.push(T.ok('once the folder is back, backups work again', r.ok, r.error));
  out.push(T.health('unusable target'));
  return B.out(out);
})()
// ---
(async () => {
  // Activity log: real entries from what was just done
  const out = [];
  await B.go('Accounts');
  T.click(T.text('button', 'Remove key', B.provIn('API keys', 'Google Gemini'))); await T.until(() => B.dlg()); B.submit(); await T.until(() => !B.dlg(), 5000);
  await B.go('MCP');
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg());
  T.type(T.qa('.zs-dlg input')[0], 'log-test'); T.type(T.qa('.zs-dlg input')[1], 'npx x'); await T.sleep(40); B.submit(); await T.until(() => !B.dlg(), 5000);
  await T.sleep(300);
  await B.go('Activity');
  const rows = () => T.qa('.zs-win .zs-tr:not(.head)');
  const acts = rows().map(r => r.querySelector('.c-act-name').textContent);
  out.push(T.ok('the log shows what was just done, newest first', acts[0] === 'mcp.add' && acts[1] === 'auth.signOut' && acts.includes('data.backup'), acts.slice(0, 6).join(',')));
  out.push(T.ok('every row carries the Windows user', rows().every(r => r.querySelector('.c-who').textContent === B.info.user) && B.win().textContent.includes(`for the Windows user ${B.info.user}`), rows()[0].querySelector('.c-who').textContent));
  out.push(T.ok('details say what, never a secret value', /log-test/.test(rows()[0].querySelector('.c-detail').textContent) && /google/.test(rows()[1].querySelector('.c-detail').textContent) && !B.win().textContent.includes('ZZSECRETZZ')));
  out.push(T.ok('failed backups are not listed as done', acts.filter(a => a === 'data.backup').length === 14, acts.filter(a => a === 'data.backup').length));
  // Copy: what goes to the clipboard is the same table as text
  let copied = null;
  const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
  try { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: (t) => { copied = t; return Promise.resolve(); } }); } catch { /* read-only in this build */ }
  T.click(T.text('.zs-win button', 'Copy')); await T.sleep(200);
  try { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: orig }); } catch { /* ignore */ }
  out.push(T.ok('Copy confirms', /Activity log copied/.test(B.toast()), B.toast()));
  if (copied !== null) {
    const lines = copied.split('\n');
    out.push(T.ok('the copied text has one tab-separated line per row: time, user, action, detail', lines.length === rows().length && lines[0].split('\t').length === 4 && lines[0].split('\t')[1] === B.info.user && lines[0].split('\t')[2] === 'mcp.add' && !copied.includes('ZZSECRETZZ'), lines[0].slice(0, 120)));
  } else out.push('   NOTE the clipboard could not be observed in this window; only the confirmation was checked');
  // garbage lines and markup in the log
  await B.fs({ op: 'append', path: B.profile + '\\audit.log', text: 'not json\n{ half\n\n[1,2]\n' + JSON.stringify({ time: new Date().toISOString(), user: '<img src=x onerror=window.__pwned=9>', action: '<script>window.__pwned=8</script>', detail: '<b>bold</b> ' + 'x'.repeat(3000) }) + '\n' });
  T.click('.zs-win button[aria-label="Refresh"]'); await T.until(() => /<script>/.test((rows()[0] || {}).textContent || ''), 5000);
  out.push(T.ok('garbage lines are skipped, the rest is shown', rows().length === acts.length + 1, `${rows().length} / ${acts.length + 1}`));
  out.push(T.ok('markup in a log line is text: no element created, nothing ran', rows()[0].querySelectorAll('img, script, b').length === 0 && window.__pwned === undefined, String(window.__pwned)));
  out.push(T.ok('a 3000-character detail is cut and does not widen the table', rows()[0].querySelector('.c-detail').textContent.length <= 600 && B.fits() === '', B.fits()));
  // 50 000 entries in the real window
  await B.fs({ op: 'bulk', dir: B.profile + '\\tmp-audit', count: 1, prefix: 'x', ext: '.txt', text: 'x' });
  const line = JSON.stringify({ time: '2027-01-01T00:00:00.000Z', user: 'someone', action: 'git.push', detail: { branch: 'main', pad: 'p'.repeat(60) } }) + '\n';
  await B.fs({ op: 'write', path: B.profile + '\\audit.log', text: line, repeat: 50000 });
  await B.fs({ op: 'append', path: B.profile + '\\audit.log', text: JSON.stringify({ time: '2027-06-01T00:00:00.000Z', user: 'last-user', action: 'the.newest', detail: {} }) + '\n' });
  const t0 = performance.now();
  T.click('.zs-win button[aria-label="Refresh"]');
  await T.until(() => (rows()[0] || {}).textContent && /the\.newest/.test(rows()[0].textContent), 8000);
  const ms = Math.round(performance.now() - t0);
  out.push(T.ok('a log with 50 001 entries: the newest 200 are shown', rows().length === 200 && /the\.newest/.test(rows()[0].textContent) && /last-user/.test(rows()[0].textContent), rows().length));
  out.push(T.ok('...within 2 seconds', ms < 2000, ms + ' ms'));
  out.push(T.ok('the table scrolls inside the window', B.fits() === '', B.fits()));
  // empty log
  await B.fs({ op: 'write', path: B.profile + '\\audit.log', text: '' });
  T.click('.zs-win button[aria-label="Refresh"]'); await T.until(() => /Nothing logged yet/.test(B.win().textContent), 5000);
  out.push(T.ok('an empty log: explained, and Copy is disabled', /Nothing logged yet/.test(B.win().textContent) && T.text('.zs-win button', 'Copy').disabled));
  await B.close();
  out.push(T.health('activity'));
  return B.out([...out, T.sum()]);
})()
