// b4-g: Rules & instructions. AGENTS.md list for global / ancestor / project, create, edit, save, the unsaved-close
// warning, a conflict when the file changed on disk meanwhile, the 400 KB limit, a read-only file, the path allow-list.
// Person: "rules" (project = work\outer\proj; a 380 KB global file, a read-only ancestor, a 600 KB project file).
// Only files below the test folders are ever opened: a real AGENTS.md above %TEMP% may be listed but is never touched.
// ---
(async () => {
  await B.boot();
  const out = [];
  B.P = B.work + '\\outer\\proj';
  B.G = B.home + '\\AGENTS.md';
  await B.project(B.P);
  await B.open('Rules');
  window.__frow = (p) => T.qa('.zs-win .zs-card .zs-item').find(x => ((x.querySelector('.zs-item-d.zs-mono') || {}).textContent || '').toLowerCase() === p.toLowerCase());
  const frow = window.__frow;
  const r = await B.inv('cfg:instructions', { cwd: B.P });
  const mine = r.files.filter(f => f.path.toLowerCase().startsWith(B.work.toLowerCase()) || f.path.toLowerCase().startsWith(B.home.toLowerCase()));
  const outside = r.files.length - mine.length;
  out.push('   AGENTS.md files above the test folder on this computer (listed, never opened by this test): ' + outside);
  out.push(T.ok('order: global first, then ancestors from the top down, the project last', B.eq(mine.map(f => f.scope), ['global', 'ancestor', 'ancestor', 'project']) && r.files[0].scope === 'global' && r.files[r.files.length - 1].scope === 'project', B.J(mine.map(f => f.scope))));
  out.push(T.ok('a file below the project folder (proj\\sub\\AGENTS.md) is not listed: zot does not load it', !r.files.some(f => /\\sub\\AGENTS\.md$/i.test(f.path))));
  const g = frow(B.G), a0 = frow(B.work + '\\AGENTS.md'), a1 = frow(B.work + '\\outer\\AGENTS.md'), p = frow(B.P + '\\AGENTS.md');
  out.push(T.ok('all four rows are shown with their paths', !!g && !!a0 && !!a1 && !!p));
  out.push(T.ok('the global row shows its size (about 380 KB) and when it changed', /Global AGENTS\.md/.test(g.textContent) && /3[78]\d KB/.test(g.textContent) && /Changed /.test(g.textContent), g.querySelector('.zs-item-n').textContent));
  out.push(T.ok('an empty file is marked Empty (zot skips it)', /Empty/.test(a0.textContent) && /Parent folder AGENTS\.md/.test(a0.textContent)));
  out.push(T.ok('a read-only file is marked Read-only', /Read-only/.test(a1.textContent)));
  out.push(T.ok('a file over 400 KB is marked as too large to edit here', /Too large to edit here/.test(p.textContent) && /600 KB|601 KB/.test(p.textContent), p.querySelector('.zs-item-n').textContent));
  out.push(T.ok('the project row carries the project name', p.querySelector('.zs-item-n b').textContent === 'proj AGENTS.md', p.querySelector('.zs-item-n b').textContent));
  out.push(T.ok('long paths do not push anything out of the window', B.fits() === '', B.fits()));
  T.click(g.querySelector('button[aria-label="Copy path"]')); await T.sleep(120);
  out.push(T.ok('Copy path confirms', /Path copied/.test(B.toast())));
  out.push(T.health('rules list'));
  return B.out(out);
})()
// ---
(async () => {
  // edit and save the 380 KB global file
  const out = [];
  const frow = window.__frow;
  const before = await B.read(B.G);
  const t0 = performance.now();
  T.click(T.text('button', 'Edit', frow(B.G)));
  const ta = await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  out.push(T.ok('the editor opens a 380 KB file', !!ta && ta.value === before, ta ? ta.value.length : 'no editor'));
  out.push(T.ok('...in under 2 seconds', performance.now() - t0 < 2000, Math.round(performance.now() - t0) + ' ms'));
  out.push(T.ok('markup and emoji in the file are plain text in the editor', ta.value.includes('<b>markup</b>') && ta.value.includes('🚀') && B.dlg().querySelectorAll('b b, .zs-editor b').length === 0));
  out.push(T.ok('the dialog names the file and fits the window', B.dlg().textContent.includes(B.G) && /Global AGENTS\.md/.test(B.dlg().textContent) && B.fits() === '', B.fits()));
  const save = () => T.q('.zs-dlg button[type=submit]');
  out.push(T.ok('Save is disabled until something changed', save().disabled && /3[78]\d KB/.test(T.q('.zs-dlg-a .zs-hint').textContent), T.q('.zs-dlg-a .zs-hint').textContent));
  const next = '# Global rules B4-EDITED ünï 🚀\n\n- one rule\n- <script>window.__pwned = 1</script>\n';
  T.type(ta, next); await T.sleep(80);
  out.push(T.ok('after typing: "not saved yet" and Save is enabled', /not saved yet/.test(T.q('.zs-dlg-a .zs-hint').textContent) && !save().disabled, T.q('.zs-dlg-a .zs-hint').textContent));
  save().click(); save() && save().click();
  await T.until(() => !B.dlg(), 6000);
  // The toast (3.2 s) and the Saved mark (1.6 s) are read right away: reading the 380 KB file below can take longer
  // than that on a busy machine, which made this check flaky.
  const seen = await T.until(() => (/AGENTS\.md saved/.test(B.toast()) && T.q('.zs-saved.on') ? B.toast() : null), 1500);
  const saved = await B.read(B.G);
  out.push(T.ok('Save writes the text exactly and closes the editor', !B.dlg() && saved === next, JSON.stringify(String(saved).slice(0, 60))));
  out.push(T.ok('toast and the Saved mark confirm', !!seen, String(seen)));
  await T.until(() => /1 KB/.test(frow(B.G).textContent), 4000);
  out.push(T.ok('the list shows the new size', /1 KB/.test(frow(B.G).textContent), frow(B.G).querySelector('.zs-item-n').textContent));
  out.push(T.ok('one backup of the previous text was kept (AGENTS.md.studio-bak)', (await B.read(B.G + '.studio-bak')) === before));
  out.push(T.ok('a script in the saved text did not run', window.__pwned === undefined));
  const au = await B.inv('cfg:audit', { limit: 20 });
  out.push(T.ok('the save is in the activity log with the path only', au.entries.some(e => e.action === 'rules.write' && e.detail.includes('AGENTS.md') && !e.detail.includes('B4-EDITED'))));
  window.__gtext = next;
  return B.out(out);
})()
// ---
(async () => {
  // unsaved changes: Esc, the close button, a click on another section and closing Settings all ask first
  const out = [];
  const frow = window.__frow;
  T.click(T.text('button', 'Edit', frow(B.G)));
  const ta = await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  await B.esc();
  out.push(T.ok('Esc with nothing changed just closes the editor', !B.dlg() && !!B.win()));
  T.click(T.text('button', 'Edit', frow(B.G)));
  await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  T.type('.zs-dlg textarea.zs-editor', window.__gtext + 'UNSAVED WORK\n'); await T.sleep(80);
  const asked = () => /You have unsaved changes/.test((B.dlg() || {}).textContent || '') && !!T.text('.zs-dlg button', 'Keep editing') && !!T.text('.zs-dlg button', 'Discard changes');
  await B.esc();
  out.push(T.ok('Esc with unsaved text asks instead of closing', !!B.dlg() && asked()));
  T.click(T.text('.zs-dlg button', 'Keep editing')); await T.sleep(100);
  out.push(T.ok('Keep editing returns to the text, still there', !asked() && T.q('.zs-dlg textarea.zs-editor').value.endsWith('UNSAVED WORK\n')));
  T.click(T.q('.zs-dlg .zs-dlg-h .ibtn')); await T.sleep(120);
  out.push(T.ok('the X of the dialog asks too', asked()));
  T.click(T.text('.zs-dlg button', 'Keep editing')); await T.sleep(80);
  T.click(T.text('.zs-dlg button', 'Close')); await T.sleep(120);
  out.push(T.ok('the Close button asks too', asked()));
  T.click(T.text('.zs-dlg button', 'Keep editing')); await T.sleep(80);
  T.click(T.qa('.zs-nav-i').find(b => /Skills/.test(b.textContent))); await T.sleep(150);
  out.push(T.ok('a click on another section asks and stays on Rules', asked() && T.q('.zs-head-t h2').textContent === 'Rules & instructions'));
  T.click(T.text('.zs-dlg button', 'Keep editing')); await T.sleep(80);
  T.click('button[aria-label="Close settings"]'); await T.sleep(150);
  out.push(T.ok('closing Settings asks and keeps the window open', asked() && !!B.win()));
  T.click(T.text('.zs-dlg button', 'Keep editing')); await T.sleep(80);
  const scrim = T.q('.zs-over');
  scrim.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await T.sleep(120);
  out.push(T.ok('a click beside the dialog asks too', asked()));
  out.push(T.ok('nothing was written while being asked', (await B.read(B.G)) === window.__gtext));
  T.click(T.text('.zs-dlg button', 'Discard changes')); await T.sleep(200);
  out.push(T.ok('Discard changes closes the editor and leaves the file as it was', !B.dlg() && !!B.win() && (await B.read(B.G)) === window.__gtext));
  // Save from the question
  T.click(T.text('button', 'Edit', frow(B.G)));
  await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  T.type('.zs-dlg textarea.zs-editor', window.__gtext + 'SAVED FROM THE QUESTION\n'); await T.sleep(80);
  await B.esc();
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => !B.dlg(), 6000); await T.sleep(150);
  window.__gtext += 'SAVED FROM THE QUESTION\n';
  out.push(T.ok('Save inside the question saves and closes', !B.dlg() && (await B.read(B.G)) === window.__gtext));
  out.push(T.health('unsaved warning'));
  return B.out(out);
})()
// ---
(async () => {
  // conflict: the file changed on disk while the editor was open
  const out = [];
  const frow = window.__frow;
  T.click(T.text('button', 'Edit', frow(B.G)));
  await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  T.type('.zs-dlg textarea.zs-editor', '# my version\n'); await T.sleep(80);
  await T.sleep(1100);
  await B.write(B.G, '# changed by another program meanwhile\n');
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => /changed outside Studio/.test(B.dlgErr()), 6000);
  out.push(T.ok('saving over a file that changed meanwhile is refused with a clear message', /changed outside Studio since you opened it/.test(B.dlgErr()) && !!B.dlg(), B.dlgErr()));
  out.push(T.ok('the other program\'s text is intact on disk', (await B.read(B.G)) === '# changed by another program meanwhile\n'));
  out.push(T.ok('my text is still in the editor', T.q('.zs-dlg textarea.zs-editor').value === '# my version\n'));
  const rep = T.text('.zs-dlg button', 'Replace the file with my text');
  out.push(T.ok('the person can decide: an explicit "Replace the file with my text"', !!rep && /Nothing was overwritten/.test(B.dlg().textContent)));
  rep.click();
  await T.until(() => !B.dlg(), 6000); await T.sleep(150);
  out.push(T.ok('Replace writes my text', (await B.read(B.G)) === '# my version\n'));
  // the file is deleted meanwhile: saving recreates it
  T.click(T.text('button', 'Edit', frow(B.G)));
  await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  T.type('.zs-dlg textarea.zs-editor', '# after delete\n'); await T.sleep(60);
  await B.fs({ op: 'rm', path: B.G });
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => !B.dlg(), 6000); await T.sleep(150);
  out.push(T.ok('a file deleted meanwhile is simply written again', (await B.read(B.G)) === '# after delete\n'));
  // Windows line endings survive an edit
  await B.write(B.G, '# crlf file\r\nline two\r\n');
  T.click('.zs-win button[aria-label="Refresh"]'); await T.sleep(400);
  T.click(T.text('button', 'Edit', frow(B.G)));
  const ta = await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  out.push(T.ok('a CRLF file opens without counting as changed', T.q('.zs-dlg button[type=submit]').disabled && ta.value === '# crlf file\nline two\n'));
  T.type(ta, '# crlf file\nline two\nline three\n'); await T.sleep(60);
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => !B.dlg(), 6000); await T.sleep(150);
  out.push(T.ok('and is saved with its CRLF line endings, only the new line added', (await B.read(B.G)) === '# crlf file\r\nline two\r\nline three\r\n', JSON.stringify(await B.read(B.G))));
  out.push(T.health('conflict'));
  return B.out(out);
})()
// ---
(async () => {
  // 400 KB limit, read-only file, a file that is not text
  const out = [];
  const frow = window.__frow;
  const P = B.P + '\\AGENTS.md';
  const tree0 = await B.fs({ op: 'tree', path: B.work + '\\outer' });
  T.click(T.text('button', 'Edit', frow(P)));
  await T.until(() => T.q('.zs-dlg .zs-fail') || T.q('.zs-dlg textarea'), 8000);
  out.push(T.ok('a 600 KB file is not loaded into the editor: clear message instead', !T.q('.zs-dlg textarea') && /larger than 400 KB/.test(B.dlg().textContent), B.dlg().textContent.slice(0, 200)));
  out.push(T.ok('there is nothing to save in that state', T.q('.zs-dlg button[type=submit]').disabled));
  await B.esc();
  // read-only ancestor
  const RO = B.work + '\\outer\\AGENTS.md';
  T.click(T.text('button', 'Edit', frow(RO)));
  const ta = await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  out.push(T.ok('a read-only file opens for reading and says so before any typing', !!ta && /B4-ANCESTOR/.test(ta.value) && /marked read-only on disk/.test(B.dlg().textContent)));
  T.type(ta, '# trying to change a read-only file\n'); await T.sleep(60);
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => B.dlgErr().length > 0, 6000);
  out.push(T.ok('saving it fails with a reason a person understands', /read-only/.test(B.dlgErr()) && !!B.dlg(), B.dlgErr()));
  out.push(T.ok('my text is still in the editor after the failure', T.q('.zs-dlg textarea.zs-editor').value === '# trying to change a read-only file\n'));
  await B.esc(); T.click(T.text('.zs-dlg button', 'Discard changes')); await T.sleep(200);
  const tree1 = await B.fs({ op: 'tree', path: B.work + '\\outer' });
  out.push(T.ok('the read-only file, the big file and everything next to them are byte-identical; no temp or backup file appeared', B.eq(tree0.files, tree1.files), `${tree0.files.length} -> ${tree1.files.length} files`));
  // not UTF-8
  await B.fs({ op: 'write', path: B.work + '\\AGENTS.md', b64: 'IyBjYWbpIGxhdGluLTEK' });
  T.click('.zs-win button[aria-label="Refresh"]'); await T.sleep(400);
  T.click(T.text('button', 'Edit', frow(B.work + '\\AGENTS.md')));
  await T.until(() => T.q('.zs-dlg .zs-fail') || T.q('.zs-dlg textarea'), 8000);
  out.push(T.ok('a file that is not UTF-8 is not opened for editing (saving would damage it)', !T.q('.zs-dlg textarea') && /not saved as UTF-8/.test(B.dlg().textContent), B.dlg().textContent.slice(0, 160)));
  await B.esc();
  out.push(T.health('limits'));
  return B.out(out);
})()
// ---
(async () => {
  // create a project AGENTS.md in a project that has none; the 400 KB limit while typing
  const out = [];
  await B.close();
  const NP = B.work + '\\newproj';
  await B.fs({ op: 'mkdir', path: NP });
  await B.project(NP);
  await B.open('Rules');
  const frow = window.__frow;
  const F = NP + '\\AGENTS.md';
  const row = frow(F);
  out.push(T.ok('a project without AGENTS.md: "Not created yet" and a Create button', !!row && /Not created yet/.test(row.textContent) && !!T.text('button', 'Create', row)));
  T.click(T.text('button', 'Create', row));
  const ta = await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  out.push(T.ok('the editor opens empty with a hint what to write', ta.value === '' && /Describe the result you want/.test(ta.placeholder) && /Create file/.test(T.q('.zs-dlg button[type=submit]').textContent)));
  out.push(T.ok('nothing exists on disk yet', !(await B.exists(F))));
  const bakDir = B.home + '\\studio-backups';
  const baks0 = JSON.stringify(((await B.fs({ op: 'ls', path: bakDir })).items || []).sort());
  // too much text
  T.type(ta, 'x'.repeat(400 * 1024 + 1)); await T.sleep(150);
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => B.dlgErr().length > 0, 6000);
  out.push(T.ok('400 KB + 1 byte is refused, nothing is created', /larger than 400 KB/.test(B.dlgErr()) && !(await B.exists(F)), B.dlgErr()));
  T.type(ta, 'é'.repeat(200 * 1024 + 1)); await T.sleep(150);
  T.q('.zs-dlg button[type=submit]').click(); await T.sleep(600);
  out.push(T.ok('the limit counts bytes, not characters (200 KB + 1 of two-byte letters)', /larger than 400 KB/.test(B.dlgErr()) && !(await B.exists(F)), B.dlgErr()));
  const text = '# Project rules\n\n- Result: the build passes.\n- Check: npm test\n';
  T.type(ta, text); await T.sleep(80);
  out.push(T.ok('typing clears the old error', B.dlgErr() === ''));
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => !B.dlg(), 6000); await T.sleep(200);
  out.push(T.ok('Create file writes exactly the text', (await B.read(F)) === text));
  await T.until(() => !!T.text('button', 'Edit', frow(F)), 4000);
  out.push(T.ok('the row turns into an existing file with Edit', /1 KB/.test(frow(F).textContent) && !!T.text('button', 'Edit', frow(F)) && !/Not created yet/.test(frow(F).textContent)));
  const baks1 = JSON.stringify(((await B.fs({ op: 'ls', path: bakDir })).items || []).sort());
  out.push(T.ok('no backup file for a file that did not exist before (neither next to it nor in studio-backups)', !(await B.exists(F + '.studio-bak')) && baks1 === baks0, `${baks0} -> ${baks1}`));
  // created by someone else while the empty editor is open
  await B.fs({ op: 'rm', path: F });
  T.click('.zs-win button[aria-label="Refresh"]'); await T.sleep(400);
  T.click(T.text('button', 'Create', frow(F)));
  await T.until(() => T.q('.zs-dlg textarea.zs-editor'), 8000);
  T.type('.zs-dlg textarea.zs-editor', '# mine\n'); await T.sleep(60);
  await B.write(F, '# zot wrote this first\n');
  T.q('.zs-dlg button[type=submit]').click();
  await T.until(() => B.dlgErr().length > 0, 6000);
  out.push(T.ok('a file created by another program meanwhile is not overwritten', /created outside Studio/.test(B.dlgErr()) && (await B.read(F)) === '# zot wrote this first\n', B.dlgErr()));
  await B.esc(); T.click(T.text('.zs-dlg button', 'Discard changes')); await T.sleep(200);
  return B.out(out);
})()
// ---
(async () => {
  // the path allow-list, through the real channel
  const out = [];
  const NP = B.work + '\\newproj';
  const auth0 = await B.read(B.auth);
  const bad = [
    B.auth, B.home + '\\AUTH.JSON', B.cfg, NP + '\\..\\..\\..\\app-b4-g-rules\\zot-home\\auth.json', NP + '\\AGENTS.md\\..\\..\\outer\\proj\\notes.md', B.P + '\\notes.md', B.P + '\\sub\\AGENTS.md',
    '\\\\127.0.0.1\\C$' + NP.slice(2) + '\\AGENTS.md', '\\\\?\\' + NP + '\\AGENTS.md', '\\\\.\\' + NP + '\\AGENTS.md', '\\\\?\\' + B.auth,
    'CON', 'NUL', NP + '\\CON', NP + '\\NUL', NP + '\\AUX.md', B.home + '\\CON',
    NP + '\\AGENTS.md:evil', NP + '\\AGENTS.md::$DATA', B.auth + '::$DATA', B.auth + '.', B.auth + ' ',
    NP + '\\AGENTS~1.MD', B.home + '\\AUTH~1.JSO', 'AGENTS.md', '..\\AGENTS.md', '', null, 7, {},
    B.work + '\\outer\\linkdir-AGENTS.md',
  ];
  const leaks = [];
  for (const p of bad) {
    const a = await B.inv('cfg:readText', { path: p, cwd: NP });
    const b = await B.inv('cfg:writeText', { path: p, cwd: NP, text: 'pwned' });
    if (a.ok || b.ok || 'text' in a) leaks.push(String(p));
  }
  out.push(T.ok(`all ${bad.length} paths outside the list are refused for reading and writing`, leaks.length === 0, leaks.join(' | ')));
  out.push(T.ok('auth.json is unchanged and no stream or device file appeared', (await B.read(B.auth)) === auth0 && !(await B.fs({ op: 'ls', path: NP })).items.some(f => /CON|NUL|AUX|evil/i.test(f)), (await B.fs({ op: 'ls', path: NP })).items.join(',')));
  const up = await B.inv('cfg:readText', { path: (NP + '\\agents.md').toUpperCase(), cwd: NP });
  out.push(T.ok('another case of the allowed path is the same allowed file, not a way around', up.ok === true && up.text === '# zot wrote this first\n'));
  out.push(T.ok('no secret in the page', !document.documentElement.innerHTML.includes('ZZSECRETZZ')));
  await B.close();
  // no project: only the global file, with a hint
  T.click(T.qa('.phead').find(h => /No project/.test(h.textContent)).querySelector('.node-more')); await T.sleep(500);
  await B.open('Rules');
  out.push(T.ok('without a project only the global file is offered, with a hint', T.qa('.zs-win .zs-card .zs-item').length === 1 && /Open a project to see and edit its own AGENTS\.md/.test(B.win().textContent)));
  await B.close();
  out.push(T.health('rules end'));
  return B.out([...out, T.sum()]);
})()
