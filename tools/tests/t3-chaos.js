(async () => {
  // CRASH CONTAINMENT: a failing panel must not take the chat with it
  const out = [];
  T.type('.composer textarea', 'half written message that must survive'); await T.sleep(80);
  await T.openPanel('Preview', '.side-panel .pv-body');
  const errs0 = window.__zsErrors || 0;
  window.__zsCrash = 'panel';
  T.click(T.tab('Git')); await T.sleep(300);
  const crash = T.q('.side-panel .crash');
  out.push(T.ok('a broken panel shows a contained error card', !!crash && /hit a problem/.test(crash.textContent)));
  out.push(T.ok('the chat next to it is still alive', !!T.q('.center .thread') && !!T.q('.composer textarea') && T.qa('.center .crash').length === 0));
  out.push(T.ok('typed text survived the crash', T.q('.composer textarea').value === 'half written message that must survive'));
  out.push(T.ok('sidebar and status bar still alive', !!T.q('.side .node') && !!T.q('.sbar')));
  window.__zsCrash = null;
  T.click(T.text('.crash button', 'Try again')); await T.sleep(250);
  out.push(T.ok('"Try again" brings the panel back', !T.q('.crash') && !!T.q('.side-panel .panel')));
  window.__zsCrash = 'panel';
  T.click(T.tab('Changes')); await T.sleep(250);
  T.click(T.text('.crash button', 'Close it')); await T.sleep(200);
  window.__zsCrash = null;
  out.push(T.ok('"Close it" closes the broken panel', !T.q('.crash') && !T.q('.side-panel')));
  // chat crash: sidebar survives and switching chat recovers
  window.__zsCrash = 'chat';
  T.click(T.text('.node', 'SEO audit')); await T.sleep(250);
  out.push(T.ok('a broken chat view is contained', !!T.q('.center .crash') && !!T.q('.side .node')));
  window.__zsCrash = null;
  T.click(T.text('.node', 'Maple: headings')); await T.sleep(250);
  out.push(T.ok('switching chat recovers by itself', !T.q('.crash') && !!T.q('.composer textarea')));
  out.push(T.ok('draft is still there after recovery', T.q('.composer textarea').value === 'half written message that must survive', T.q('.composer textarea').value));
  window.__zsErrors = errs0; // the simulated failures above are expected
  out.push(T.health('after simulated failures'));
  return out.join('\n');
})()
// ---
(async () => {
  // DRAFTS: per chat, never mixed, cleared on send
  const out = [];
  T.click(T.text('.node', 'Harbor: ticket')); await T.sleep(200);
  out.push(T.ok('another chat starts with its own empty draft', T.q('.composer textarea').value === ''));
  T.type('.composer textarea', 'harbor draft'); await T.sleep(60);
  T.click(T.text('.node', 'Maple: headings')); await T.sleep(200);
  out.push(T.ok('first chat still has its draft', T.q('.composer textarea').value === 'half written message that must survive'));
  T.click(T.text('.node', 'Harbor: ticket')); await T.sleep(200);
  out.push(T.ok('second chat still has its draft', T.q('.composer textarea').value === 'harbor draft'));
  // Enter sends, Shift+Enter does not
  const ta = T.q('.composer textarea');
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })); await T.sleep(60);
  out.push(T.ok('Shift+Enter does not send', T.q('.composer textarea').value === 'harbor draft'));
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await T.sleep(100);
  out.push(T.ok('Enter sends and clears the draft', T.q('.composer textarea').value === '' && localStorage.getItem('zs.draft.harbor') === null));
  T.click(T.text('.node', 'Maple: headings')); await T.sleep(200);
  // huge + odd input
  const huge = 'ž€😀<script>alert(1)</script>\n'.repeat(4000);
  T.type('.composer textarea', huge); await T.sleep(150);
  out.push(T.ok('120k characters with emoji and HTML: composer stays bounded', T.h('.composer textarea') <= 262 && T.onScreen('.composer .send') && T.qa('script').every(s => !/alert\(1\)/.test(s.textContent))));
  T.type('.composer textarea', 'survives a restart'); await T.sleep(80);
  return out.join('\n');
})()
// ---
(async () => {
  // CORRUPT STORAGE on purpose, then reload: the app must start clean
  localStorage.setItem('zs.sideW', '{{{not json');
  localStorage.setItem('zs.panelW.preview', '"NaN"');
  localStorage.setItem('zs.panelW.other', '-99999');
  localStorage.setItem('zs.problemsH', '1e999');
  localStorage.setItem('zs.changesListH', 'null');
  localStorage.setItem('zs.myDevices', '[{"id":"x","w":"abc"},null,7,{"id":"ok","name":"Good","w":500,"h":700,"kind":"alien"},{"w":99999}]');
  localStorage.setItem('zs.themeId', 'no-such-theme');
  localStorage.setItem('zs.settings.v1', '{"accounts":[1,2,3],"ui":"oops","mcp":{"a":1}');
  localStorage.setItem('zs.sideMode', 'weird');
  localStorage.setItem('zs.demoFiles', '"many"');
  localStorage.setItem('zs.previewRoute.clinics', '"/does-not-exist"');
  localStorage.setItem('zs.problemsOpen', '"maybe"');
  return 'storage corrupted';
})()
// ---
'reload'
// ---
(async () => {
  const out = [];
  await T.until(() => T.q('.side .node'), 5000);
  out.push(T.ok('app starts with corrupt storage', !!T.q('.side .node') && T.qa('.crash').length === 0));
  out.push(T.ok('sidebar width falls back to default', T.w('.side-wrap') === 288, T.w('.side-wrap')));
  out.push(T.ok('unknown theme falls back to the default', getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase() === '#c6f24e', getComputedStyle(document.documentElement).getPropertyValue('--accent')));
  out.push(T.ok('draft survived the restart', T.q('.composer textarea').value === 'survives a restart', T.q('.composer textarea').value.slice(0, 40)));
  await T.openPanel('Preview', '.side-panel .pv-body'); await T.sleep(300);
  const chips = T.qa('.devchips .dchip:not(.add)');
  out.push(T.ok('broken device list: only the valid device is kept', chips.length === 1 && /Good/.test(chips[0].textContent) && /500/.test(chips[0].textContent), chips.map(c => c.textContent).join('|')));
  out.push(T.ok('preview panel width is sane', T.w('.side-panel') >= 340 && T.w('.center') >= 300, `${T.w('.side-panel')}/${T.w('.center')}`));
  out.push(T.ok('unknown saved page falls back to the home page', /\/en$/.test(T.q('.url-t').textContent), T.q('.url-t').textContent));
  out.push(T.ok('problems list height is sane', T.h('.problems') >= 34 && T.h('.viewport') >= 90, `${T.h('.problems')}/${T.h('.viewport')}`));
  T.click(T.tab('Changes')); await T.until(() => T.q('.chg-body')); await T.sleep(150);
  out.push(T.ok('changes panel opens with bad saved sizes', T.qa('.fl').length === 3 && T.w('.side-panel') === 340, `${T.qa('.fl').length}/${T.w('.side-panel')}`));
  T.click('button[title="Settings"]'); await T.until(() => T.q('.zs-win')); await T.sleep(150);
  let bad = 0;
  for (const b of T.qa('.zs-nav-i')) { b.click(); await T.sleep(40); if (T.qa('.crash').length || !T.q('.zs-win')) bad++; }
  out.push(T.ok('settings opens every section with corrupt saved settings', bad === 0 && T.qa('.zs-nav-i').length === 15));
  T.click('button[aria-label="Close settings"]'); await T.sleep(120);
  // devices manager: cannot save an empty set, bad custom sizes refused
  T.click(T.tab('Preview')); await T.until(() => T.q('.devchips')); T.click('.dchip.add'); await T.until(() => T.q('.devmgr'));
  T.qa('.devmine-row .ibtn').forEach(b => b.click()); await T.sleep(100);
  const save = T.text('.modal .btn', 'Save as my defaults');
  out.push(T.ok('cannot save an empty device set', save.disabled && /at least one/.test(T.q('.modal').textContent)));
  const ci = T.qa('.custom-dev input'); const addB = T.q('.custom-dev .btn');
  T.type(ci[1], '5'); await T.sleep(40);
  out.push(T.ok('custom width 5 is refused', T.q('.custom-dev .btn').disabled));
  T.type(ci[1], '99999'); await T.sleep(40);
  out.push(T.ok('custom width 99999 is refused', T.q('.custom-dev .btn').disabled));
  T.type(ci[1], 'abc'); await T.sleep(40);
  out.push(T.ok('letters cannot be typed as a width', T.qa('.custom-dev input')[1].value === ''));
  T.type(ci[0], '   '); T.type(ci[1], '1234'); T.type(ci[2], '800'); await T.sleep(40);
  T.q('.custom-dev .btn').click(); await T.sleep(80);
  out.push(T.ok('valid custom size is added with a fallback name', /Custom 1234/.test(T.q('.devmine-list').textContent)));
  T.click(T.text('.modal .btn', 'Recommended set')); await T.sleep(100);
  T.click(T.text('.modal .btn', 'Save as my defaults')); await T.sleep(250);
  out.push(T.ok('recommended set restored: 6 device buttons', T.qa('.devchips .dchip:not(.add)').length === 6));
  out.push(T.health('after corrupt storage'));
  return out.join('\n');
})()
// ---
(async () => {
  // 24 devices: the row must wrap, every button reachable at the narrowest panel
  const out = [];
  T.click('.dchip.add'); await T.until(() => T.q('.devmgr'));
  for (const r of T.qa('.devrow:not(.on)')) { r.click(); }
  await T.sleep(150);
  const n = T.qa('.devmine-row').length;
  T.click(T.text('.modal .btn', 'Save as my defaults')); await T.sleep(400);
  const chips = T.qa('.devchips .dchip');
  await T.drag('.side-panel > .rz', 5000); await T.sleep(150);
  const box = T.q('.side-panel .panel');
  const outside = T.qa('.devchips .dchip').filter(c => !T.inside(c, box));
  out.push(T.ok(`${chips.length - 1} devices saved (cap 24): all buttons reachable in the narrowest panel`, chips.length - 1 <= 24 && chips.length - 1 >= 20 && outside.length === 0, `picked=${n} shown=${chips.length - 1} outside=${outside.length} panel=${T.w('.side-panel')}`));
  out.push(T.ok('preview is still visible under many device rows', T.h('.viewport') >= 90 && T.onScreen('.viewport'), T.h('.viewport')));
  await T.until(() => T.q('.problems-h .pill') && !T.q('.problems-h .spin'), 15000);
  out.push(T.ok('site check finishes with 24 sizes', !!T.q('.problems-h .pill'), T.q('.problems-h').textContent));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-many-devices.png'
// ---
(async () => {
  const out = [];
  T.click('.dchip.add'); await T.until(() => T.q('.devmgr'));
  T.click(T.text('.modal .btn', 'Recommended set')); await T.sleep(80);
  T.click(T.text('.modal .btn', 'Save as my defaults')); await T.sleep(250);
  T.q('.side-panel > .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await T.sleep(120);
  // INTERRUPTIONS: close things while they are busy
  T.click(T.text('.side-panel .panel-h .seg button', 'main')); await T.sleep(30);
  T.click(T.text('.wctl-row .btn', 'Find breaks')); await T.sleep(120);
  T.click('.side-panel .panel-h .ibtn[title="Close panel"]'); await T.sleep(900);
  out.push(T.ok('closing the preview during a width scan and a site check is safe', !T.q('.side-panel') && T.qa('.crash').length === 0 && !document.body.classList.contains('resizing')));
  out.push(T.ok('no hidden scan frames are left behind', T.qa('body > div[aria-hidden="true"] iframe').length === 0, T.qa('body > div[aria-hidden="true"] iframe').length));
  // stop dev server -> preview shows the stopped state, problems says so
  await T.openPanel('Preview', '.side-panel .pv-body'); await T.sleep(200);
  T.click('.sb-dev'); await T.sleep(200);
  const stop = T.text('.pop button', 'Stop'); 
  if (stop) stop.click(); await T.sleep(250);
  T.key('Escape'); await T.sleep(120);
  const stopped = /Dev server is stopped/.test(T.q('.viewport').textContent);
  out.push(T.ok('stopping the dev server shows a clear stopped state', stopped, T.q('.viewport').textContent.slice(0, 60)));
  out.push(T.ok('problems list explains it needs the server', !stopped || /Start the dev server/.test(T.q('.problems').textContent) || !T.q('.pb')));
  const st = T.text('.viewport .btn', 'Start'); if (st) st.click(); await T.sleep(400);
  out.push(T.ok('starting it again brings the page back', !!(await T.until(() => T.q('.viewport iframe'), 4000))));
  T.click(T.text('.side-panel .panel-h .seg button', 'branch')); await T.sleep(100);
  // popover whose button disappears
  T.click('.url-btn'); await T.sleep(120);
  T.click('.side-panel .panel-h .ibtn[title="Close panel"]'); await T.sleep(250);
  out.push(T.ok('a menu closes when its panel goes away', T.qa('.pop').length === 0));
  // drag interrupted by the window losing focus
  await T.openPanel('Preview', '.side-panel .pv-body');
  const rz = T.q('.side-panel > .rz'); const r = rz.getBoundingClientRect();
  rz.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 200, button: 0 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left - 60, clientY: r.top + 200 }));
  window.dispatchEvent(new Event('blur')); await T.sleep(80);
  const wAfter = T.w('.side-panel');
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left - 300, clientY: r.top + 200 })); await T.sleep(80);
  out.push(T.ok('a drag ends cleanly when the window loses focus', T.w('.side-panel') === wAfter && !document.body.classList.contains('resizing')));
  // right mouse button does not start a drag
  const w1 = T.w('.side-panel');
  rz.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: r.left, clientY: r.top + 200, button: 2 }));
  window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left - 200, clientY: r.top + 200 })); await T.sleep(60);
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  out.push(T.ok('right click does not resize', T.w('.side-panel') === w1));
  T.click('.side-panel .panel-h .ibtn[title="Close panel"]'); await T.sleep(150);
  out.push(T.health('after interruptions'));
  return out.join('\n');
})()
// ---
(async () => {
  // DELETE / ARCHIVE while looking at things
  const out = [];
  T.click('.media-btn'); await T.until(() => T.q('.md-root'));
  // archive the open project from its menu
  const ph = T.text('.phead', 'next-clinics');
  const more = T.qa('.node-more', ph).pop(); more.click(); await T.sleep(150);
  T.click(T.text('.pop .mi', 'Archive project')); await T.sleep(300);
  out.push(T.ok('archiving the open project does not crash any view', T.qa('.crash').length === 0 && !!T.q('#root').children.length));
  out.push(T.ok('header no longer points at the archived project', !/next-clinics/.test(T.q('.hdr-crumbs').textContent) && (!!T.q('.newchat') || !!T.q('.md-root')), T.q('.hdr-crumbs').textContent));
  T.click(T.text('.archive-toggle', 'Archive')); await T.sleep(150);
  const row = T.qa('.arow').find(r => /next-clinics/.test(r.textContent));
  out.push(T.ok('archived project is listed under Archive', !!row));
  T.click(T.q('.ibtn[title="Restore"]', row)); await T.sleep(250);
  out.push(T.ok('restore brings it back', !!T.text('.phead', 'next-clinics')));
  // delete a chat tree that is open
  T.click(T.text('.phead', 'next-clinics')); await T.sleep(150);
  if (!T.text('.node', 'Maple: headings')) { T.click(T.text('.phead', 'next-clinics')); await T.sleep(150); }
  T.click(T.text('.node', 'hreflang')); await T.sleep(200);
  const nd = T.text('.node', 'Maple: headings'); T.qa('.node-more', nd).pop().click(); await T.sleep(150);
  T.click(T.text('.pop .mi', 'Delete')); await T.sleep(150);
  out.push(T.ok('deleting a chat with sub-chats asks first and says how many', /3 sub-chats/.test((T.q('.modal') || {}).textContent || ''), (T.q('.modal') || {}).textContent));
  T.click(T.text('.modal .btn', 'Delete forever')); await T.sleep(300);
  out.push(T.ok('deleting the open chat tree leaves a working app', T.qa('.crash').length === 0 && !T.text('.node', 'hreflang') && !!T.q('.side .node')));
  out.push(T.ok('no stale chat is shown', !/hreflang/.test(T.q('.hdr-crumbs').textContent), T.q('.hdr-crumbs').textContent));
  out.push(T.ok('after deleting the open chat you land on a new chat, not a blank page', !!T.q('.newchat') && /New chat/.test(T.q('.hdr-crumbs').textContent), T.q('.hdr-crumbs').textContent));
  out.push(T.health('after archive/delete'));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-after-delete.png'
// ---
(async () => { return [T.health('end'), T.sum()].join('\n'); })()
