// a13: Settings additions. This project (effort, a check, saved through projects:update), Prompt library (saved in
// cfg:studioGet), Costs (a table or a clear message while the costs service is not wired), the new rows in
// Tools & safety and Git. Throwaway profile and folder (app-bg.bat). Run: tools\tests\app-bg.bat a13-settings
// ---
(async () => {
  await T.until(() => T.q('.side'), 15000);
  await T.sleep(800);
  const out = [];
  window.A = {
    win: () => T.q('.zs-win'),
    head: () => (T.q('.zs-head-t h2') || {}).textContent || '',
    async go(title) {
      const b = T.qa('.zs-nav-i').find(x => x.textContent.trim() === title);
      if (!b) return false;
      b.click();
      await T.until(() => A.head() === title, 3000);
      await T.until(() => !T.q('.zs-win .zs-skel'), 6000);
      await T.sleep(250);
      return true;
    },
    row: (label) => T.qa('.zs-win .zs-row').find(r => ((r.querySelector('.zs-row-l') || {}).textContent || '').trim() === label),
    fits: () => { const w = T.q('.zs-win .zs-body'); if (!w) return 'no body'; const b = w.getBoundingClientRect(); return T.qa('.zs-win .zs-body *').filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > b.right + 1 && !e.closest('.zs-costs-wrap'); }).slice(0, 4).map(e => e.className || e.tagName).join(','); },
  };
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), JSON.stringify(add).slice(0, 160)));
  window.__pid = add && add.project && add.project.id;
  const row = await T.until(() => T.qa('.phead').find(h => (h.getAttribute('title') || '').toLowerCase() === folder.toLowerCase()), 8000);
  if (row && !row.closest('.pgroup').classList.contains('cur')) row.click();
  await T.until(() => T.q('.pgroup.cur'), 4000);
  await T.sleep(400);
  T.click('.side-foot .ibtn[title=Settings]');
  out.push(T.ok('Settings opens', !!(await T.until(() => A.win(), 6000)), ''));
  const names = T.qa('.zs-nav-i').map(b => b.textContent.trim());
  out.push(T.ok('the new sections are in the list', ['This project', 'Costs', 'Prompt library'].every(n => names.includes(n)), names.join(' | ')));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  await A.go('This project');
  out.push(T.ok('This project opens for the open project', A.head() === 'This project' && /work-a13-settings/.test(T.q('.zs-win .zs-body').textContent), T.q('.zs-win .zs-body').textContent.slice(0, 160)));
  const eff = T.q('.zs-win select[aria-label="Effort for this project"]');
  out.push(T.ok('effort select is there', !!eff, ''));
  if (eff) { eff.value = 'high'; eff.dispatchEvent(new Event('change', { bubbles: true })); }
  await T.sleep(600);
  T.type(T.q('.zs-win input[aria-label="Check name"]'), 'Tests');
  T.type(T.q('.zs-win input[aria-label="Check command"]'), 'npm test');
  await T.sleep(50);
  T.q('.zs-win .zs-check-add button[type=submit]').click();
  await T.until(() => T.qa('.zs-win .zs-check').length === 1, 3000);
  await T.sleep(500);
  out.push(T.ok('the check shows in the list', T.qa('.zs-win .zs-check').length === 1 && /npm test/.test(T.q('.zs-win .zs-check').textContent), ''));
  // A bad value never reaches the backend.
  const steps = T.q('.zs-win input[aria-label="Maximum steps for this project"]');
  // The window is hidden, so focus and blur do not fire: commit with Enter, which the field also accepts.
  T.type(steps, 'abc'); T.key('Enter', {}, steps);
  await T.sleep(400);
  out.push(T.ok('a typed word in Max steps is refused and the field is empty again', steps.value === '', steps.value));
  T.type(steps, '40'); T.key('Enter', {}, steps);
  await T.sleep(600);
  const auto = A.row('Run them after every task');
  const sw = auto && auto.querySelector('.zs-sw');
  out.push(T.ok('"Run them after every task" can be switched once a check exists', !!sw && !sw.disabled, ''));
  if (sw) sw.click();
  await T.sleep(500);
  const chip = T.qa('.zs-win .zs-chip').find(c => c.textContent.trim() === 'Security');
  if (chip) chip.click();
  await T.sleep(600);
  const list = await window.zot.invoke('projects:list', {});
  const p = (list.projects || []).find(x => x.id === window.__pid) || {};
  const s = p.settings || {};
  out.push(T.ok('projects:list has effort high', s.reasoning === 'high', JSON.stringify(s)));
  out.push(T.ok('projects:list has the check', Array.isArray(s.checks) && s.checks.length === 1 && s.checks[0].cmd === 'npm test' && s.checks[0].name === 'Tests', JSON.stringify(s.checks)));
  out.push(T.ok('projects:list has max steps 40, checksAuto and the focus', s.maxSteps === 40 && s.checksAuto === true && JSON.stringify(s.reviewFocus) === '["security"]', JSON.stringify(s)));
  out.push(T.ok('nothing else was saved for the project', Object.keys(s).sort().join(',') === 'checks,checksAuto,maxSteps,reasoning,reviewFocus', Object.keys(s).join(',')));
  // Back to global: effort to the empty choice removes the key.
  eff.value = ''; eff.dispatchEvent(new Event('change', { bubbles: true }));
  await T.sleep(600);
  const p2 = ((await window.zot.invoke('projects:list', {})).projects || []).find(x => x.id === window.__pid) || {};
  out.push(T.ok('"Chosen per chat" removes the effort key', !('reasoning' in (p2.settings || {})), JSON.stringify(p2.settings)));
  eff.value = 'high'; eff.dispatchEvent(new Event('change', { bubbles: true }));
  await T.sleep(500);
  out.push(T.ok('nothing sticks out of the page', A.fits() === '', A.fits()));
  out.push(T.ok('the no-match block stays hidden', !(T.q('.zs-win .zs-nomatch') || {}).offsetParent, ''));
  out.push(T.health('this project'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  await A.go('Prompt library');
  out.push(T.ok('Prompt library opens with an empty state', /No prompts yet/.test(T.q('.zs-win .zs-body').textContent), ''));
  T.click(T.qa('.zs-win .btn').find(b => /New prompt/.test(b.textContent)));
  await T.until(() => T.q('.zs-win input[aria-label="Prompt name"]'), 3000);
  T.type(T.q('.zs-win input[aria-label="Prompt name"]'), 'Client site');
  T.type(T.q('.zs-win textarea[aria-label="Prompt message"]'), 'Build a one-page site for {client} in {city}.\nAdd a contact form.');
  await T.sleep(100);
  out.push(T.ok('the editor lists the blanks', /client, city/.test(T.q('.zs-prompt-ed').textContent), ''));
  T.q('.zs-prompt-ed button[type=submit]').click();
  await T.until(() => !T.q('.zs-prompt-ed'), 3000);
  await T.sleep(400);
  const r = await window.zot.invoke('cfg:studioGet', {});
  const pr = (r.settings && r.settings.prompts) || [];
  out.push(T.ok('cfg:studioGet has the prompt with an id', pr.length === 1 && pr[0].name === 'Client site' && /\{city\}/.test(pr[0].text) && typeof pr[0].id === 'string' && pr[0].id.length >= 4, JSON.stringify(pr).slice(0, 200)));
  out.push(T.ok('the list shows it with 2 blanks', T.qa('.zs-prompts .zs-item').length === 1 && /2 blanks/.test(T.q('.zs-prompts').textContent), ''));
  out.push(T.ok('nothing sticks out of the page', A.fits() === '', A.fits()));
  out.push(T.ok('the no-match block stays hidden', !(T.q('.zs-win .zs-nomatch') || {}).offsetParent, ''));
  out.push(T.health('prompts'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  await A.go('Tools & safety');
  const cm = A.row('Codemode'); const ms = A.row('Stop after this many steps');
  out.push(T.ok('Tools & safety has Codemode and the step limit', !!cm && !!ms, ''));
  if (cm) cm.querySelector('.zs-sw').click();
  await T.sleep(500);
  await A.go('Git & GitHub safety');
  const sg = A.row('Stop commits that contain passwords or keys');
  out.push(T.ok('Git has the secret guard, on by default', !!sg && sg.querySelector('.zs-sw').classList.contains('on'), ''));
  const r = await window.zot.invoke('cfg:studioGet', {});
  out.push(T.ok('codemode was saved', r.settings && r.settings['run.codemode'] === true, JSON.stringify(r.settings && r.settings['run.codemode'])));
  await A.go('Costs');
  await T.until(() => T.q('.zs-win .zs-costs, .zs-win .zs-fail, .zs-win .zs-empty:not(.zs-nomatch)'), 8000);
  await T.sleep(300);
  const table = T.q('.zs-win .zs-costs');
  const fail = T.q('.zs-win .zs-fail');
  const empty = T.qa('.zs-win .zs-empty').find(e => !e.classList.contains('zs-nomatch') && e.offsetParent);
  const msg = table ? 'table' : fail ? fail.textContent : empty ? empty.textContent : '';
  out.push(T.ok('Costs shows a table, an empty state or a clear message with Retry', !!table || (!!fail && /Retry/.test(fail.textContent)) || !!empty, msg.slice(0, 200)));
  out.push('   costs shows: ' + msg.slice(0, 200));
  out.push(T.ok('Costs has the range select, Copy and Export CSV', !!T.q('.zs-win select[aria-label="Months to show"]') && T.qa('.zs-win .btn').some(b => /Export CSV/.test(b.textContent)) && T.qa('.zs-win .btn').some(b => /^\s*Copy/.test(b.textContent)), ''));
  out.push(T.ok('Costs has the task warning field', !!T.q('.zs-win input[aria-label^="Warn when one task costs more"]'), ''));
  const w = T.q('.zs-win input[aria-label^="Warn when one task costs more"]');
  T.type(w, '2.5'); T.key('Enter', {}, w);
  await T.sleep(600);
  const r2 = await window.zot.invoke('cfg:studioGet', {});
  out.push(T.ok('budget.task saved as 2.5', r2.settings && r2.settings['budget.task'] === 2.5, JSON.stringify(r2.settings && r2.settings['budget.task'])));
  out.push(T.ok('nothing sticks out of the page', A.fits() === '', A.fits()));
  out.push(T.ok('the no-match block stays hidden', !(T.q('.zs-win .zs-nomatch') || {}).offsetParent, ''));
  out.push(T.health('costs'));
  out.push(T.sum());
  return out.join('\n');
})()

// ---
// Data & backup: choose a backup folder (the test dialog returns the work folder), back up, remove the project,
// restore the backup: the project comes back and nothing is replaced.
(async () => {
  const out = [];
  await A.go('Data & backup');
  const btn = (re) => T.qa('.zs-win button').find(b => re.test(b.textContent.trim()));
  const folderRow = () => A.row('Backup folder');
  out.push(T.ok('Backup folder row with Choose', !!folderRow() && !!btn(/^Choose/), ''));
  out.push(T.ok("Studio's own folder warns about the same disk", /same disk/.test((folderRow() || {}).textContent || ''), ''));
  out.push(T.ok('Back up every day is on', ((A.row('Back up every day') || document).querySelector('[role=switch]') || {}).getAttribute?.('aria-checked') === 'true', ''));
  btn(/^Choose/).click();
  await T.until(() => /Zot Studio backups/.test((folderRow() || {}).textContent || ''), 6000);
  const work = (await window.zot.invoke('app:pickFolder', {})).path;
  out.push(T.ok('the chosen folder shows with a subfolder for this computer', /Zot Studio backups/.test((folderRow() || {}).textContent || ''), ((folderRow() || {}).textContent || '').slice(0, 200)));
  const g = await window.zot.invoke('cfg:studioGet', {});
  out.push(T.ok('data.backupFolder saved', g.settings && g.settings['data.backupFolder'] && g.settings['data.backupFolder'].toLowerCase() === work.toLowerCase(), JSON.stringify(g.settings && g.settings['data.backupFolder'])));
  btn(/Back up now/).click();
  await T.until(() => T.qa('.zs-win .zs-item').some(i => /Restore/.test(i.textContent)), 15000);
  const items = T.qa('.zs-win .zs-item').filter(i => /Restore/.test(i.textContent));
  out.push(T.ok('the backup is listed with Restore', items.length === 1 && /Zot Studio backups/.test(items[0].textContent), String(items.length)));
  const pid = window.__pid;
  const rm = await window.zot.invoke('projects:remove', { id: pid });
  const before = await window.zot.invoke('projects:list', {});
  const has = (l) => !!((l && l.projects) || []).find(p => p.id === pid);
  out.push(T.ok('project removed for the test', rm.ok && !has(before), JSON.stringify(rm).slice(0, 120)));
  items[0].querySelector('button.btn').click();
  const dlg = await T.until(() => T.q('.zs-dlg'), 3000);
  out.push(T.ok('Restore asks first and says nothing is replaced', !!dlg && /Nothing that is here is replaced/.test(dlg.textContent), dlg ? dlg.textContent.slice(0, 160) : ''));
  T.qa('.zs-dlg button').find(b => b.textContent.trim() === 'Restore').click();
  const note = await T.until(() => T.qa('.zs-win .zs-hint').find(h => /^Restored:/.test(h.textContent)), 15000);
  out.push(T.ok('the result is shown with Reload Studio', !!note && /1 project added/.test(note.textContent) && !!btn(/Reload Studio/), note ? note.textContent : ''));
  const after = await window.zot.invoke('projects:list', {});
  out.push(T.ok('the project is back', has(after), ''));
  const sideBack = await T.until(() => T.qa('.phead').find(h => (h.getAttribute('title') || '').toLowerCase() === work.toLowerCase()), 5000);
  out.push(T.ok('the sidebar shows it without a reload', !!sideBack, ''));
  const list = T.qa('.zs-win .zs-item').filter(i => /Restore/.test(i.textContent));
  out.push(T.ok('a safety backup was made first (2 backups now)', list.length === 2, String(list.length)));
  const again = await window.zot.invoke('cfg:restoreBackup', { file: 'C:\Windows' });
  out.push(T.ok('a path that is not a listed backup is refused', again.ok === false, JSON.stringify(again).slice(0, 120)));
  out.push(T.ok('nothing sticks out of the page', A.fits() === '', A.fits()));
  out.push(T.health('data'));
  out.push(T.sum());
  return out.join('\n');
})()
// ---
(async () => { await A.go('Data & backup'); await T.sleep(1200); return 'shot:tools/tests/out/a13-data.png'; })()
// ---
(async () => { await A.go('This project'); await T.sleep(1500); return 'shot:tools/tests/out/a13-project.png'; })()
// ---
(async () => { await A.go('Costs'); await A.go('This project'); const g = T.qa('.zs-win .zs-group-ht b').find(b => b.textContent === 'Limits'); if (g) g.scrollIntoView(); await T.sleep(1500); return 'shot:tools/tests/out/a13-project2.png'; })()
// ---
(async () => { await A.go('Costs'); await A.go('This project'); const b = T.q('.zs-win .zs-body'); b.scrollTop = b.scrollHeight; await T.sleep(1500); return 'shot:tools/tests/out/a13-project3.png'; })()
// ---
(async () => { await A.go('Prompt library'); await T.sleep(1500); return 'shot:tools/tests/out/a13-prompts.png'; })()
// ---
(async () => { await A.go('Tools & safety'); const b = T.q('.zs-win .zs-body'); b.scrollTop = b.scrollHeight; await T.sleep(1500); return 'shot:tools/tests/out/a13-tools.png'; })()
// ---
(async () => { await A.go('Costs'); await T.sleep(600); return T.ok('Costs: the no-match block stays hidden at the end', !(T.q('.zs-win .zs-nomatch') || {}).offsetParent, ''); })()
