(async () => { await new Promise(r => setTimeout(r, 300)); return T.health('start'); })()
// ---
(async () => {
  // EFFORT LOCKED TO THE BOTTOM of the model menu
  T.click('.cchip');
  const menu = await T.until(() => T.q('.mmenu'));
  const out = [T.ok('model menu opens', !!menu)];
  const eff = T.q('.mmenu-eff'), list = T.q('.mmenu-list'), pop = T.q('.pop');
  out.push(T.ok('effort bar exists and is last child', eff && menu.lastElementChild === eff));
  out.push(T.ok('effort bar fully on screen', T.onScreen(eff)));
  out.push(T.ok('effort bar touches the bottom of the popover', Math.abs(eff.getBoundingClientRect().bottom - pop.getBoundingClientRect().bottom) <= 2, Math.round(eff.getBoundingClientRect().bottom - pop.getBoundingClientRect().bottom)));
  const y0 = eff.getBoundingClientRect().top;
  T.click(T.text('.older', 'older'));
  await T.sleep(150);
  list.scrollTop = 99999; await T.sleep(80);
  const y1 = eff.getBoundingClientRect().bottom, pb = T.q('.pop').getBoundingClientRect().bottom;
  out.push(T.ok('effort stays put while the list scrolls', Math.abs(y1 - pb) <= 2 && T.onScreen(eff), `listScroll=${list.scrollTop} canScroll=${list.scrollHeight > list.clientHeight}`));
  out.push(T.ok('only the list scrolls (popover itself does not)', pop.scrollHeight <= pop.clientHeight + 1));
  // every model: effort buttons match the provider, never crash
  const rows = T.qa('.mrow');
  let bad = 0; const seen = [];
  for (const r of rows) {
    r.click(); await T.sleep(30);
    const e2 = T.q('.mmenu-eff');
    if (!e2 || !T.onScreen(e2) || !T.q('.mmenu')) bad++;
    const btns = T.qa('.mmenu-eff .eff button').map(b => b.textContent).join('/');
    const on = T.qa('.mmenu-eff .eff button.on').length;
    if (btns && on !== 1) bad++;
    seen.push(btns || 'none');
  }
  out.push(T.ok(`picked all ${rows.length} models, effort valid each time`, bad === 0 && rows.length >= 8, [...new Set(seen)].join(' | ')));
  rows[0].click(); await T.sleep(30);
  const eb = T.qa('.mmenu-eff .eff button');
  eb[eb.length - 1].click(); await T.sleep(40);
  out.push(T.ok('effort click changes selection', T.q('.mmenu-eff .eff button.on') === T.qa('.mmenu-eff .eff button').pop()));
  window.__y0 = y0;
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-model.png'
// ---
(async () => {
  T.click(T.text('.mmenu-eff .btn', 'Done')); await T.sleep(120);
  const out = [T.ok('Done closes the menu', !T.q('.mmenu'))];
  out.push(T.ok('chip shows chosen effort', /Max/.test(T.q('.cchip').textContent), T.q('.cchip').textContent));
  out.push(T.health('after model menu'));
  return out.join('\n');
})()
// ---
'size:1000x620'
// ---
(async () => {
  // Small window: effort must still be reachable
  T.click('.cchip'); await T.until(() => T.q('.mmenu'));
  await T.sleep(120);
  const out = [T.ok('small window: effort bar on screen', T.onScreen('.mmenu-eff'), JSON.stringify(T.q('.mmenu-eff').getBoundingClientRect().toJSON()))];
  out.push(T.ok('small window: popover on screen', T.onScreen('.pop')));
  T.key('Escape'); await T.sleep(100);
  out.push(T.ok('Esc closes the menu', !T.q('.mmenu')));
  return out.join('\n');
})()
// ---
'size:1440x900'
// ---
(async () => {
  // SIDEBAR RESIZE
  const out = [];
  const w0 = T.w('.side-wrap');
  await T.drag('.side-wrap > .rz', 120);
  const w1 = T.w('.side-wrap');
  out.push(T.ok('sidebar grows by dragging', w1 === w0 + 120, `${w0}->${w1}`));
  await T.drag('.side-wrap > .rz', -2000);
  out.push(T.ok('sidebar stops at its minimum', T.w('.side-wrap') === 220, T.w('.side-wrap')));
  await T.drag('.side-wrap > .rz', 3000);
  out.push(T.ok('sidebar stops at its maximum', T.w('.side-wrap') === 520, T.w('.side-wrap')));
  out.push(T.ok('sidebar content still fits', T.qa('.side .node, .side .phead').every(e => e.getBoundingClientRect().right <= T.q('.side').getBoundingClientRect().right + 1)));
  T.q('.side-wrap > .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await T.sleep(80);
  out.push(T.ok('double-click resets the sidebar', T.w('.side-wrap') === 288, T.w('.side-wrap')));
  await T.drag('.side-wrap > .rz', 52);
  out.push(T.ok('cursor state is cleaned up after a drag', !document.body.classList.contains('resizing')));
  out.push(T.health('after sidebar resize'));
  return out.join('\n');
})()
// ---
(async () => {
  // PREVIEW PANEL: resize + every device button reachable
  const out = [];
  const p = await T.openPanel('Preview', '.side-panel .pv-body');
  out.push(T.ok('preview panel opens', !!p));
  await T.until(() => T.q('.viewport iframe'));
  const panel = T.q('.side-panel');
  const check = (label) => {
    const chips = T.qa('.devchips .dchip');
    const box = T.q('.side-panel .panel');
    const outside = chips.filter(c => !T.inside(c, box));
    const fullhd = chips.find(c => /1920/.test(c.textContent));
    return T.ok(`${label}: all ${chips.length} device buttons visible (Full HD included)`, chips.length >= 7 && outside.length === 0 && !!fullhd && T.onScreen(fullhd), `panelW=${T.w(panel)} outside=${outside.map(c => c.textContent.trim()).join(',')}`);
  };
  out.push(check('default width'));
  const w0 = T.w(panel);
  await T.drag('.side-panel > .rz', -50);
  out.push(T.ok('preview panel grows by dragging left', T.w(panel) === w0 + 50, `${w0}->${T.w(panel)}`));
  out.push(check('wider'));
  await T.drag('.side-panel > .rz', 5000);
  out.push(T.ok('preview panel stops at minimum 340', T.w(panel) === 340, T.w(panel)));
  out.push(check('narrowest'));
  out.push(T.ok('narrowest: nothing sticks out of the panel', T.qa('.side-panel .panel-h > *, .side-panel .urlbar > *, .side-panel .wctl-row > *, .side-panel .pb-bar > *').filter(e => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0 && !T.inside(e, T.q('.side-panel'), 2)).length === 0,
    T.qa('.side-panel .panel-h > *, .side-panel .urlbar > *, .side-panel .wctl-row > *, .side-panel .pb-bar > *').filter(e => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0 && !T.inside(e, T.q('.side-panel'), 2)).map(e => e.className || e.tagName).join(',')));
  window.__shotNarrow = true;
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-preview-narrow.png'
// ---
(async () => {
  const out = [];
  const panel = T.q('.side-panel');
  await T.drag('.side-panel > .rz', -5000);
  const cw = T.w('.center');
  out.push(T.ok('preview panel stops so the chat keeps 300px', cw >= 298 && cw <= 302, `chat=${cw} panel=${T.w(panel)}`));
  out.push(T.ok('composer still usable at the limit', T.onScreen('.composer textarea') && T.onScreen('.composer .send')));
  // every chip sets its width
  let wrong = 0;
  for (const c of T.qa('.devchips .dchip:not(.add)')) {
    c.click(); await T.sleep(40);
    const want = +c.querySelector('.dchip-w').textContent;
    if (+T.q('.wnum input').value !== want || !c.classList.contains('on')) wrong++;
  }
  out.push(T.ok('each device button sets its width', wrong === 0));
  T.q('.side-panel > .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await T.sleep(100);
  out.push(T.ok('double-click resets the panel width', T.w(panel) === 720, T.w(panel)));
  // keyboard resize
  T.q('.side-panel > .rz').focus(); T.key('ArrowLeft', {}, T.q('.side-panel > .rz')); await T.sleep(60);
  out.push(T.ok('arrow key resizes the panel', T.w(panel) === 736, T.w(panel)));
  out.push(T.health('after preview resize'));
  return out.join('\n');
})()
// ---
(async () => {
  // PROBLEMS LIST: branch is clean, main has problems on several pages
  const out = [];
  await T.until(() => T.q('.problems-h .pill') && !T.q('.problems-h .spin'), 9000);
  out.push(T.ok('branch: all pages clean', !!T.q('.problems-h .pill.ok') && T.qa('.pb-row').length === 0, T.q('.problems-h').textContent));
  T.click(T.text('.side-panel .panel-h .seg button', 'main'));
  await T.sleep(400);
  await T.until(() => T.qa('.pb-row').length > 0 && !T.q('.problems-h .spin'), 9000);
  const rows = T.qa('.pb-row');
  const texts = rows.map(r => r.querySelector('.pb-txt').textContent);
  const paths = [...new Set(rows.map(r => r.querySelector('.pb-path').textContent))];
  out.push(T.ok('main: problems are listed', rows.length >= 4, rows.length));
  out.push(T.ok('every row starts with the page path then an arrow', rows.every(r => /^\/maple-dental\/en(\/[a-z]+)?$/.test(r.querySelector('.pb-path').textContent) && r.querySelector('.pb-arrow')), paths.join(' ')));
  out.push(T.ok('problems come from several pages', paths.length >= 3, paths.join(' ')));
  out.push(T.ok('names the element and what is wrong (overflow)', texts.some(t => /wider than the screen|sticks out|wide on a/.test(t))));
  out.push(T.ok('finds a team-page button that overflows', texts.some(t => /\/team/.test(t) && /Button/.test(t)), texts.filter(t => /\/team/.test(t)).join(' ## ')));
  out.push(T.ok('finds too-small tap targets', texts.some(t => /too small to tap/.test(t))));
  out.push(T.ok('finds too-small text', texts.some(t => /too small to read/.test(t))));
  out.push(T.ok('finds headings that break mid-word', texts.some(t => /middle of words/.test(t))));
  out.push(T.ok('finds iPhone zoom on a form field', texts.some(t => /contact/.test(t) && /zooms/.test(t))));
  out.push(T.ok('rows fit inside the panel', rows.every(r => r.getBoundingClientRect().right <= T.q('.side-panel').getBoundingClientRect().right + 1)));
  window.__rows = texts;
  return out.join('\n') + '\n   ' + texts.slice(0, 14).join('\n   ');
})()
// ---
'shot:tools/tests/out/s-problems.png'
// ---
(async () => {
  const out = [];
  // click a problem on another page: preview navigates there, sets width, highlights it
  const row = T.qa('.pb-row').find(r => /\/team/.test(r.textContent) && /Button/.test(r.textContent)) || T.qa('.pb-row').find(r => /\/contact/.test(r.textContent));
  const path = row.querySelector('.pb-path').textContent;
  row.click();
  await T.until(() => T.q('.url-t').textContent.endsWith(path), 4000);
  out.push(T.ok('clicking a problem opens that page', T.q('.url-t').textContent.endsWith(path), T.q('.url-t').textContent));
  const hl = await T.until(() => { try { return T.q('.viewport iframe').contentDocument.querySelector('[data-zs-focus]'); } catch { return null; } }, 4000);
  out.push(T.ok('the element is highlighted in the page', !!hl, hl && hl.tagName));
  out.push(T.ok('highlight chip is shown', !!T.q('.frame-focus')));
  out.push(T.ok('width switched to a width where it happens', +T.q('.wnum input').value <= 430, T.q('.wnum input').value));
  // filters
  T.click(T.text('.pb-bar .seg button', 'This page')); await T.sleep(80);
  out.push(T.ok('"This page" filter only shows this path', T.qa('.pb-row').length > 0 && T.qa('.pb-row').every(r => r.querySelector('.pb-path').textContent === path)));
  T.click(T.text('.pb-bar .seg button', 'Breaks layout')); await T.sleep(80);
  out.push(T.ok('"Breaks layout" filter only shows errors', T.qa('.pb-row').length > 0 && T.qa('.pb-row').every(r => r.classList.contains('error'))));
  T.click(T.text('.pb-bar .seg button', 'All pages')); await T.sleep(80);
  // page menu + back/forward
  T.click('.url-btn'); await T.sleep(120);
  const items = T.qa('.pop .mi');
  out.push(T.ok('page menu lists 5 pages with problem counts', items.length === 5 && items.some(i => /problem/.test(i.textContent)), items.map(i => i.textContent).join(' | ')));
  items[0].click(); await T.sleep(250);
  out.push(T.ok('page menu navigates', /\/en$/.test(T.q('.url-t').textContent), T.q('.url-t').textContent));
  T.click('.urlbar .ibtn[title="Back"]'); await T.sleep(250);
  out.push(T.ok('Back returns to the previous page', T.q('.url-t').textContent.endsWith(path), T.q('.url-t').textContent));
  T.click('.urlbar .ibtn[title="Forward"]'); await T.sleep(250);
  out.push(T.ok('Forward works', /\/en$/.test(T.q('.url-t').textContent)));
  // link inside the page navigates the preview
  const f = await T.until(() => { const fr = T.q('.viewport iframe'); try { return fr.contentDocument.querySelector('a[data-route="/contact"]') ? fr : null; } catch { return null; } });
  await T.sleep(200);
  f.contentDocument.querySelector('a[data-route="/contact"]').click(); await T.sleep(300);
  out.push(T.ok('a link inside the page moves the preview', /\/contact$/.test(T.q('.url-t').textContent), T.q('.url-t').textContent));
  // problems list resize + collapse
  const h0 = T.h('.problems');
  await T.drag('.problems > .rz', 0, -120);
  out.push(T.ok('problems list grows by dragging up', T.h('.problems') === h0 + 120, `${h0}->${T.h('.problems')}`));
  await T.drag('.problems > .rz', 0, -3000);
  out.push(T.ok('problems list cannot swallow the preview', T.h('.viewport') >= 90 && T.onScreen('.devchips'), `viewport=${T.h('.viewport')}`));
  await T.drag('.problems > .rz', 0, 3000);
  out.push(T.ok('problems list has a minimum height', T.h('.problems') === 96, T.h('.problems')));
  T.click('.problems-h'); await T.sleep(80);
  out.push(T.ok('problems list collapses', T.h('.problems') <= 36 && !T.q('.pb')));
  T.click('.problems-h'); await T.sleep(80);
  out.push(T.ok('problems list expands again', !!T.q('.pb')));
  T.click(T.text('.pb-bar .btn', 'zot') || T.text('.pb-bar .btn', 'Fix')); await T.sleep(80);
  out.push(T.ok('Ask zot to fix gives feedback', /Sent \d+ problem/.test((T.q('.toast') || {}).textContent || ''), (T.q('.toast') || {}).textContent));
  T.click(T.text('.side-panel .panel-h .seg button', 'branch')); await T.sleep(300);
  await T.until(() => T.q('.problems-h .pill.ok'), 9000);
  out.push(T.ok('back on the branch everything is clean again', !!T.q('.problems-h .pill.ok')));
  out.push(T.health('after problems'));
  return out.join('\n');
})()
// ---
(async () => {
  // CHANGES with many files
  const out = [];
  T.click(T.tab('Changes'));
  await T.until(() => T.q('.chg-body'));
  const panel = T.q('.side-panel');
  const w0 = T.w(panel);
  await T.drag('.side-panel > .rz', -100);
  out.push(T.ok('changes panel resizes too', T.w(panel) === w0 + 100, `${w0}->${T.w(panel)}`));
  const lay = (label, n) => {
    const diff = T.q('.diff-wrap'), commit = T.q('.commit'), list = T.q('.flist'), box = T.q('.side-panel .panel');
    const okDiff = diff && T.h(diff) >= 80 && T.inside(diff, box);
    const okCommit = commit && T.inside(commit, box) && T.onScreen(T.text('.commit .gbtn', 'push') || T.q('.commit .gbtn.primary'));
    const okList = list && T.inside(list, box);
    return T.ok(`${label}: list, diff and commit all visible`, okDiff && okCommit && okList && T.qa('.fl').length >= Math.min(n, 3), `files=${T.qa('.fl').length} list=${T.h(list)} diff=${T.h(diff)} commit=${T.h(commit)} panel=${T.h(box)}`);
  };
  out.push(lay('3 files', 3));
  T.click(T.text('.demo-seg button', '40')); await T.sleep(200);
  out.push(T.ok('40 files rendered', T.qa('.fl').length === 40 && /40 files/.test(T.q('.panel-meta').textContent), T.qa('.fl').length));
  out.push(lay('40 files', 40));
  T.click(T.text('.demo-seg button', '250')); await T.sleep(300);
  out.push(T.ok('250 files rendered', T.qa('.fl').length === 250, T.qa('.fl').length));
  out.push(lay('250 files', 250));
  const list = T.q('.flist');
  out.push(T.ok('file list scrolls on its own', list.scrollHeight > list.clientHeight + 100 && getComputedStyle(list).overflowY === 'auto'));
  out.push(T.ok('no row is wider than the list (long names are cut)', T.qa('.fl, .fl-dir').every(e => e.getBoundingClientRect().right <= list.getBoundingClientRect().right + 1) && list.scrollWidth <= list.clientWidth + 1));
  // filter
  T.type('.chg-tools input', 'contact'); await T.sleep(150);
  const n = T.qa('.fl').length;
  out.push(T.ok('filter narrows the list', n > 0 && n < 250 && T.qa('.fl').every(f => /contact/i.test(f.title)), n));
  T.type('.chg-tools input', 'zzzz-nothing'); await T.sleep(120);
  out.push(T.ok('filter with no match shows an empty state, diff stays', !!T.q('.flist-empty') && !!T.q('.diff-wrap')));
  T.type('.chg-tools input', ''); await T.sleep(120);
  // collapse all
  T.click('.chg-tools .ibtn[title^="Collapse"]'); await T.sleep(120);
  out.push(T.ok('collapse all folders hides the files', T.qa('.fl').length === 0 && T.qa('.fl-dir').length > 5, T.qa('.fl-dir').length));
  T.click('.chg-tools .ibtn[title^="Expand"]'); await T.sleep(150);
  out.push(T.ok('expand all brings them back', T.qa('.fl').length === 250));
  // pick a far file
  const far = T.qa('.fl')[200]; far.click(); await T.sleep(120);
  out.push(T.ok('picking a file shows its diff', T.q('.diff-path').textContent.endsWith(far.querySelector('.fl-n').textContent), T.q('.diff-path').textContent));
  const dw = T.q('.diff-wrap');
  out.push(T.ok('long diff lines scroll inside the diff, panel keeps its width', dw.scrollWidth > dw.clientWidth && T.q('.side-panel .panel').scrollWidth <= T.q('.side-panel .panel').clientWidth + 1));
  // divider
  const h0 = T.h(list);
  await T.drag('.chg-body > .rz', 0, 100);
  out.push(T.ok('divider under the list resizes it', T.h(list) === h0 + 100, `${h0}->${T.h(list)}`));
  await T.drag('.chg-body > .rz', 0, 4000);
  out.push(lay('list dragged to the max', 250));
  await T.drag('.chg-body > .rz', 0, -4000);
  out.push(T.ok('list has a minimum height', T.h(list) === 72, T.h(list)));
  T.q('.chg-body > .rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await T.sleep(80);
  window.__lay = lay;
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-changes-250.png'
// ---
'size:1000x600'
// ---
(async () => {
  const out = [window.__lay('250 files in a small window', 250)];
  T.click('.commit-tg'); await T.sleep(80);
  out.push(T.ok('commit message collapses to give room', !T.q('.commit textarea') && T.onScreen('.commit .gbtn')));
  T.click('.commit-tg'); await T.sleep(80);
  T.type('.commit textarea', '   '); await T.sleep(80);
  out.push(T.ok('empty commit message disables Commit', T.qa('.commit .gbtn').filter(b => /Commit/.test(b.textContent)).every(b => b.disabled)));
  T.type('.commit textarea', 'x'.repeat(5000)); await T.sleep(80);
  out.push(window.__lay('with a 5000-char commit message', 250));
  out.push(T.health('changes small window'));
  return out.join('\n');
})()
// ---
'size:1440x900'
// ---
(async () => {
  const out = [];
  T.click(T.text('.demo-seg button', '3')); await T.sleep(150);
  out.push(T.ok('back to 3 files', T.qa('.fl').length === 3));
  // MEDIA: only the open project
  const btn = T.q('.media-btn');
  out.push(T.ok('media button counts this project only', /next-clinics/.test(btn.title) && /12 files/.test(btn.title), btn.title));
  btn.click(); await T.until(() => T.q('.md-root'));
  await T.sleep(150);
  const names = () => T.qa('.md-root [class*="md-card"] [class*="name"], .md-root .md-name').map(e => e.textContent);
  const txt = T.q('.md-root').textContent;
  out.push(T.ok('media shows the project name', /next-clinics/.test(T.q('.md-scope').textContent)));
  out.push(T.ok('media has no project switcher', !T.qa('.md-select').some(s => /All projects/.test(s.textContent))));
  out.push(T.ok('media lists clinics files', /maple-mobile-390\.png/.test(txt) && /birch-original-home\.png/.test(txt)));
  out.push(T.ok('media hides other projects', !/steel-product-grid|responsive-board|studio-icon-dark|wifi-error-dialog/.test(txt)));
  out.push(T.ok('count is 12', /12/.test(T.q('.md-count').textContent), T.q('.md-count').textContent));
  // switch project while media is open
  T.click(T.text('.phead', 'steelworks-shop')); await T.sleep(300);
  const t2 = T.q('.md-root') ? T.q('.md-root').textContent : '';
  out.push(T.ok('switching project switches the media', /steel-product-grid/.test(t2) && !/maple-mobile/.test(t2) && /steelworks-shop/.test(T.q('.md-scope').textContent), T.q('.md-count') && T.q('.md-count').textContent));
  T.click(T.text('.phead', 'zot-studio')); await T.sleep(300);
  const t3 = T.q('.md-root').textContent;
  out.push(T.ok('zot-studio shows its 3 files only', /design-tokens\.json/.test(t3) && !/steel-product|maple-mobile/.test(t3) && /3/.test(T.q('.md-count').textContent)));
  out.push(T.ok('header names the project whose media is shown', /zot-studio/.test(T.q('.hdr-crumbs').textContent) && /Media/.test(T.q('.hdr-crumbs').textContent) && !/Maple/.test(T.q('.hdr-crumbs').textContent), T.q('.hdr-crumbs').textContent));
  out.push(T.health('after media'));
  return out.join('\n');
})()
// ---
'shot:tools/tests/out/s-media.png'
// ---
(async () => {
  const out = [];
  // loose chat -> "No project" media
  T.click(T.text('.node', 'Wi-Fi')); await T.sleep(250);
  out.push(T.ok('no-project chat: media button says No project, 1 file', /No project/.test(T.q('.media-btn').title) && /1 file\b/.test(T.q('.media-btn').title), T.q('.media-btn').title));
  T.click('.media-btn'); await T.until(() => T.q('.md-root')); await T.sleep(150);
  const t = T.q('.md-root').textContent;
  out.push(T.ok('no-project media shows only the loose file', /wifi-error-dialog/.test(t) && !/maple|steel|studio-icon/.test(t)));
  T.click('.md-close'); await T.sleep(150);
  T.click(T.text('.node', 'Maple: headings')); await T.sleep(250);
  out.push(T.health('end'));
  out.push(T.sum());
  return out.join('\n');
})()
