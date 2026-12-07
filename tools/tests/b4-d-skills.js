// b4-d: Skills. 60 skills across all six discovery folders with duplicates, a project with its own .zot folder,
// html in a SKILL.md, broken frontmatter, non-UTF-8 files, a skills folder that is a file, link loops.
// Person: "skills".
// ---
(async () => {
  await B.boot();
  const out = [];
  window.__cfg0 = await B.json(B.cfg);
  await B.project();
  await B.open('Skills');
  const r = await B.inv('cfg:skills', { cwd: B.work });
  window.__sk = r.skills;
  const want = +(await B.read(B.work + '\\b4-skill-count.txt'));
  out.push(T.ok(`all ${want} skills are found (60)`, r.ok && r.skills.length === want && want === 60, r.skills.length));
  const rows = () => T.qa('.zs-win .zs-card .zs-item');
  out.push(T.ok('the list shows one row per skill', rows().length === 60, rows().length));
  const sub = T.qa('.zs-win .zs-group-ht span').map(s => s.textContent).find(t => /found/.test(t)) || '';
  const inUse = r.skills.filter(k => k.enabled && !k.shadowedBy).length;
  out.push(T.ok('the header counts what is in use and what was found', sub === `${inUse} in use, 60 found`, sub));
  // duplicates in the documented order
  const d = r.skills.filter(k => k.name === 'dupe-all');
  out.push(T.ok('the duplicate in five folders: project .zot wins, then global zot, project claude, global claude, global agents', B.eq(d.map(k => `${k.scope}/${k.flavour}/${k.shadowedBy ? 'shadowed' : 'wins'}`), ['project/zot/wins', 'global/zot/shadowed', 'project/claude/shadowed', 'global/claude/shadowed', 'global/agents/shadowed']), B.J(d.map(k => `${k.scope}/${k.flavour}`))));
  const dupRows = rows().filter(x => x.querySelector('.zs-item-n b').textContent === 'dupe-all');
  out.push(T.ok('the list marks the four losers as Overridden and dims them', dupRows.length === 5 && dupRows.filter(x => /Overridden/.test(x.textContent)).length === 4 && dupRows.filter(x => x.classList.contains('off')).length === 4));
  out.push(T.ok('badges tell project from global and name the foreign folders', /Project/.test(dupRows[0].textContent) && dupRows.some(x => /Claude folder/.test(x.textContent)) && dupRows.some(x => /Agents folder/.test(x.textContent))));
  // awkward entries
  const by = (n) => r.skills.find(k => k.name === n);
  out.push(T.ok('a skills folder that is a file is skipped without an error (project .agents)', !r.skills.some(k => k.scope === 'project' && k.flavour === 'agents')));
  out.push(T.ok('hidden folders are not searched', !by('hidden-skill')));
  out.push(T.ok('the link loops are survived and the linked skill is found once', r.skills.filter(k => k.name === 'linked-skill').length === 1 && r.skills.filter(k => k.name === 'bulk-01').length === 1));
  out.push(T.ok('name from the folder path when the header has none', !!by('nested-path-deep-skill'), r.skills.filter(k => /nested/.test(k.name)).map(k => k.name).join(',')));
  out.push(T.ok('folded description is joined into one line', by('block-desc').description === 'First line of a folded description that goes on.', by('block-desc').description));
  out.push(T.ok('broken headers are listed and marked "No description"', ['no-front', 'unclosed-front', 'empty-file', 'no-desc'].every(n => by(n) && by(n).valid === false) && rows().filter(x => /No description/.test(x.textContent)).length >= 4, rows().filter(x => /No description/.test(x.textContent)).length));
  out.push(T.ok('non-UTF-8 files are listed, not fatal', !!by('latin1') && r.skills.some(k => /utf16/.test(k.path))));
  out.push(T.ok('a skill that only runs on request is marked Manual', /Manual/.test(rows().find(x => x.querySelector('b').textContent === 'manual-only').textContent)));
  out.push(T.ok('the entry excluded in config.json (~/.claude/skills/bulk-02) shows as off', by('bulk-02').enabled === false && by('bulk-02').excludedBy === '~/.claude/skills/bulk-02'));
  // html in name / description is text
  const htmlRow = rows().find(x => x.querySelector('b').textContent === 'html-skill');
  out.push(T.ok('markup in a description is shown as text and nothing ran', htmlRow && htmlRow.querySelectorAll('img, script, iframe, b b').length === 0 && htmlRow.textContent.includes('<img src=x onerror=window.__pwned=1>') && window.__pwned === undefined, String(window.__pwned)));
  // long name
  const longRow = rows().find(x => /^very-long-skill-name/.test(x.querySelector('b').textContent));
  const lb = longRow.querySelector('.zs-item-n b');
  out.push(T.ok('a 170-character name is cut with an ellipsis and keeps its controls on screen', lb.scrollWidth > lb.clientWidth && T.onScreen(longRow.querySelector('[role=switch]')) === true || longRow.querySelector('[role=switch]').getBoundingClientRect().right <= B.win().getBoundingClientRect().right, `${lb.clientWidth}/${lb.scrollWidth}`));
  out.push(T.ok('60 rows fit the window: no sideways scroll, nothing sticks out', B.fits() === '', B.fits()));
  out.push(T.health('skills list'));
  return B.out(out);
})()
// ---
(async () => {
  // search and scope filter
  const out = [];
  const rows = () => T.qa('.zs-win .zs-card .zs-item');
  const sq = T.q('.zs-win input[aria-label="Search skills"]');
  const search = async (s) => { T.type(sq, s); await T.sleep(120); return rows().length; };
  out.push(T.ok('search "needle7x" finds exactly one', (await search('needle7x')) === 1 && /bulk-07/.test(rows()[0].textContent), rows().length));
  out.push(T.ok('search is case-insensitive and matches descriptions (BULK SKILL)', (await search('BULK SKILL')) === window.__sk.filter(k => /^bulk-/.test(k.name)).length, rows().length));
  out.push(T.ok('search "dupe" finds the duplicates', (await search('dupe')) === 7, rows().length));
  out.push(T.ok('no match: explained, with a way back', (await search('zzzz-nothing')) === 0 && /No skills match/.test(B.win().textContent) && !!T.text('.zs-win button', 'Clear the filter')));
  T.click(T.text('.zs-win button', 'Clear the filter')); await T.sleep(120);
  out.push(T.ok('Clear the filter shows all 60 again', rows().length === 60 && sq.value === ''));
  await B.segPick('Filter by scope', 'Project');
  out.push(T.ok('Project filter', rows().length === window.__sk.filter(k => k.scope === 'project').length && rows().every(x => /Project/.test(x.querySelector('.zs-item-n').textContent)), rows().length));
  await B.segPick('Filter by scope', 'Global');
  out.push(T.ok('Global filter', rows().length === window.__sk.filter(k => k.scope === 'global').length, rows().length));
  out.push(T.ok('search and scope combine', (await search('dupe-all')) === 3, rows().length));
  await search(''); await B.segPick('Filter by scope', 'All');
  // Add skill dialog
  T.click(T.text('.zs-win button', 'Add skill')); await T.until(() => B.dlg());
  out.push(T.ok('Add skill explains both folders with the real paths', B.dlg().textContent.includes(B.home + '\\skills') && B.dlg().textContent.includes(B.work + '\\.zot\\skills') && /Only add skills from people you trust/.test(B.dlg().textContent)));
  T.click(T.text('.zs-dlg button', 'Open my skills folder')); await T.sleep(300);
  out.push(T.ok('Open my skills folder opens nothing in test mode and does not fail', !!B.dlg() && T.qa('.crash').length === 0));
  T.click(T.text('.zs-dlg button', 'Done, refresh the list')); await T.sleep(300);
  out.push(T.ok('Done refreshes and closes', !B.dlg() && rows().length === 60));
  return B.out(out);
})()
// ---
(async () => {
  // enable / disable round trip through skill_exclude
  const out = [];
  const row = (name, n = 0) => T.qa('.zs-win .zs-card .zs-item').filter(x => x.querySelector('.zs-item-n b').textContent === name)[n];
  const flip = async (name, n = 0) => { const s = row(name, n).querySelector('[role=switch]'); const b = s.getAttribute('aria-checked'); s.click(); await T.until(() => { const x = row(name, n).querySelector('[role=switch]'); return !x.disabled && x.getAttribute('aria-checked') !== b; }, 6000); await T.sleep(80); };
  const base = window.__cfg0.skill_exclude;
  const sk = (name, n = 0) => window.__sk.filter(k => k.name === name)[n];
  await flip('bulk-01');
  let c = await B.json(B.cfg);
  out.push(T.ok('switching a skill off appends its folder to skill_exclude', B.eq(c.skill_exclude, [...base, sk('bulk-01').dir]), B.J(c.skill_exclude).slice(-120)));
  out.push(T.ok('other keys and the odd existing entries are untouched', B.eq({ ...c, skill_exclude: 0 }, { ...window.__cfg0, skill_exclude: 0 }) && c.skill_exclude[1] === 'relative/thing' && c.skill_exclude[2] === ''));
  out.push(T.ok('the row is dimmed and the count goes down by one', row('bulk-01').classList.contains('off') && /in use/.test(T.qa('.zs-win .zs-group-ht span').map(s => s.textContent).find(t => /found/.test(t)))));
  await flip('bulk-01');
  c = await B.json(B.cfg);
  out.push(T.ok('switching it on again removes exactly that entry', B.eq(c.skill_exclude, base), B.J(c.skill_exclude)));
  // the hand-written ~ entry is recognised and removed by the switch
  await flip('bulk-02');
  c = await B.json(B.cfg);
  out.push(T.ok('a hand-written ~/ entry is removed when the skill is switched on', B.eq(c.skill_exclude, ['relative/thing', '']), B.J(c.skill_exclude)));
  // switching the winner of a duplicate off lets the next copy win
  await flip('dupe-all', 0);
  await T.until(() => !/Overridden/.test(row('dupe-all', 1).textContent), 4000);
  out.push(T.ok('winner off: the next copy in discovery order takes over', !row('dupe-all', 0).querySelector('[role=switch]').getAttribute('aria-checked').includes('true') && !/Overridden/.test(row('dupe-all', 1).textContent) && /Overridden/.test(row('dupe-all', 2).textContent)));
  await flip('dupe-all', 0);
  // five quick switches
  for (const n of ['bulk-03', 'bulk-04', 'bulk-05', 'bulk-06', 'bulk-07']) { row(n).querySelector('[role=switch]').click(); await T.sleep(15); }
  await T.until(() => ['bulk-03', 'bulk-04', 'bulk-05', 'bulk-06', 'bulk-07'].every(n => { const s = row(n).querySelector('[role=switch]'); return !s.disabled && s.getAttribute('aria-checked') === 'false'; }), 10000);
  c = await B.json(B.cfg);
  out.push(T.ok('five skills switched off in quick succession all land', c.skill_exclude.length === 7 && ['bulk-03', 'bulk-04', 'bulk-05', 'bulk-06', 'bulk-07'].every(n => c.skill_exclude.includes(sk(n).dir)), c.skill_exclude.length));
  for (const n of ['bulk-03', 'bulk-04', 'bulk-05', 'bulk-06', 'bulk-07']) await flip(n);
  c = await B.json(B.cfg);
  out.push(T.ok('and back on: skill_exclude is as before', B.eq(c.skill_exclude, ['relative/thing', '']), B.J(c.skill_exclude)));
  // survives closing and reopening
  await flip('claude-proj');
  await B.close(); await B.open('Skills');
  out.push(T.ok('a switched-off skill is still off after closing and reopening Settings', row('claude-proj').querySelector('[role=switch]').getAttribute('aria-checked') === 'false'));
  await flip('claude-proj');
  out.push(T.health('skill switches'));
  return B.out(out);
})()
// ---
(async () => {
  // details sheet: the file text is shown safely
  const out = [];
  const row = (name, n = 0) => T.qa('.zs-win .zs-card .zs-item').filter(x => x.querySelector('.zs-item-n b').textContent === name)[n];
  const openSheet = async (name, n = 0) => { T.click(row(name, n).querySelector(`button[aria-label="Details for ${name}"]`)); await T.until(() => B.dlg()); await T.until(() => T.q('.zs-dlg .zs-pre') || T.q('.zs-dlg .zs-fail'), 6000); await T.sleep(80); };
  await openSheet('html-skill');
  const pre = T.q('.zs-dlg .zs-pre');
  out.push(T.ok('the sheet shows the file text', !!pre && pre.textContent.includes('B4-HTML-BODY') && pre.textContent.includes('<script>window.__pwned = 1</script>')));
  out.push(T.ok('html and script in SKILL.md are rendered as TEXT: no element was created, nothing ran', B.dlg().querySelectorAll('script, img, iframe').length === 0 && pre.children.length === 0 && window.__pwned === undefined, `elements=${B.dlg().querySelectorAll('script, img, iframe').length} pwned=${window.__pwned}`));
  out.push(T.ok('the sheet lists status, folder kind, how it is used and the file path', /Status/.test(B.dlg().textContent) && /zot skills folder/.test(B.dlg().textContent) && /When zot decides/.test(B.dlg().textContent) && B.dlg().textContent.includes('html-skill\\SKILL.md')));
  out.push(T.ok('the sheet fits and scrolls inside itself', B.fits() === '', B.fits()));
  T.click(T.text('.zs-dlg button', 'Copy path')); await T.sleep(150);
  out.push(T.ok('Copy path confirms', /Path copied/.test(B.toast()), B.toast()));
  T.click(T.text('.zs-dlg button', 'Open folder')); await T.sleep(200);
  out.push(T.ok('Open folder is harmless in test mode', !!B.dlg() && T.qa('.crash').length === 0));
  await B.esc();
  out.push(T.ok('Esc closes the sheet, Settings stays', !B.dlg() && !!B.win()));
  await T.sleep(600);
  out.push(T.ok('still nothing ran after the sheet closed', window.__pwned === undefined, String(window.__pwned)));
  // a loser of a duplicate: the sheet names the winner
  await openSheet('dupe-all', 2);
  out.push(T.ok('the sheet of an overridden skill names the winning file', /another skill with the same name wins/.test(B.dlg().textContent) && B.dlg().textContent.includes('.zot\\skills\\dupe-all\\SKILL.md')));
  await B.esc();
  // broken ones open without breaking anything
  for (const n of ['no-front', 'empty-file', 'latin1', 'unclosed-front']) {
    await openSheet(n);
    out.push(T.ok(`the sheet of "${n}" opens and explains`, !!B.dlg() && T.qa('.crash').length === 0 && (n === 'latin1' ? true : /no description/i.test(B.dlg().textContent)), B.dlg() ? B.dlg().textContent.slice(0, 80) : 'no dialog'));
    await B.esc();
  }
  const utf = window.__sk.find(k => /utf16/.test(k.path));
  const rr = await B.inv('cfg:readSkill', { path: utf.path, cwd: B.work });
  out.push(T.ok('a UTF-16 file is returned as text and cannot break the window', rr.ok && typeof rr.text === 'string'));
  // only discovered skill files can be read
  const bad = [];
  for (const p of [B.auth, B.cfg, B.home + '\\skills\\..\\config.json', B.home + '\\skills\\not-a-skill\\skill.txt', B.home + '\\skills\\.hidden\\secret-skill\\SKILL.md', 'C:\\Windows\\win.ini', '', null]) { const x = await B.inv('cfg:readSkill', { path: p, cwd: B.work }); if (x.ok) bad.push(String(p)); }
  out.push(T.ok('readSkill refuses everything that is not a listed SKILL.md (config, hidden skill, other files)', bad.length === 0, bad.join(' | ')));
  await B.close();
  out.push(T.health('skill sheet'));
  return B.out([...out, T.sum()]);
})()
