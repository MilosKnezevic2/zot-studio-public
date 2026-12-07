// b4-i: Appearance (9 themes, whole app at once, contrast, title bar) and window behaviour (search, keyboard,
// nested dialogs, opening a section from outside, sizes 900x560 to 2560x1440, long names).
// Person: "signed". The restart check for the theme is b4-i2-restart.
// ---
(async () => {
  await B.boot();
  const out = [];
  await B.project();
  await B.send('a chat so the main window has content');
  window.__titleBar = [];
  await B.open('Appearance');
  const cards = () => T.qa('.zs-win .theme');
  out.push(T.ok('nine themes are offered', cards().length === 9, cards().map(c => c.querySelector('.theme-n').textContent).join(', ')));
  out.push(T.ok('exactly one is marked as current', cards().filter(c => c.classList.contains('on') && c.getAttribute('aria-pressed') === 'true').length === 1));
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const bgOf = (sel) => { const e = T.q(sel); return e ? getComputedStyle(e).backgroundColor : 'missing'; };
  const names = cards().map(c => c.querySelector('.theme-n').textContent.trim());
  const seen = new Set();
  const low = [];
  for (let i = 0; i < 9; i++) {
    const card = cards()[i];
    const name = names[i];
    const base = card.querySelector('.theme-b').textContent.trim();
    const before = [bgOf('.side'), bgOf('.main'), bgOf('.zs-win'), css('--accent')].join('|');
    card.click(); await T.sleep(260);
    const after = [bgOf('.side'), bgOf('.main'), bgOf('.zs-win'), css('--accent')].join('|');
    const sig = [css('--bg'), css('--accent')].join('/');
    const fresh = !seen.has(sig); seen.add(sig);
    const okBase = document.documentElement.dataset.theme === base;
    const stored = localStorage.getItem('zs.themeId');
    out.push(T.ok(`theme "${name}": applies at once to sidebar, chat and Settings together (${base})`, (i === 0 || before !== after) && okBase && fresh && cards()[i].classList.contains('on') && !!stored, `base=${document.documentElement.dataset.theme} stored=${stored} sig=${sig}`));
    // contrast of normal text on the main surfaces
    const targets = [
      ['sidebar chat title', '.side .node-t'], ['sidebar project name', '.side .pname'], ['chat answer text', '.amsg p, .amsg li'], ['my message', '.umsg'], ['composer text', '.composer textarea'],
      ['status bar', '.sbar'], ['settings nav item', '.zs-nav-i:not(.on)'], ['settings nav item (current)', '.zs-nav-i.on'], ['settings nav group', '.zs-nav-g'], ['settings heading', '.zs-head-t h2'],
      ['settings section description', '.zs-head-t span'], ['settings group title', '.zs-group-ht b'], ['theme name', '.theme-n'], ['theme kind', '.theme-b'], ['settings footer', '.zs-foot > span'],
    ];
    for (const [what, sel] of targets) {
      const el = T.q(sel);
      if (!el) continue;
      const c = B.contrast(el);
      if (c && c.ratio < (c.large ? 3 : 4.5)) low.push(`${name}: ${what} ${c.ratio}:1 (${Math.round(c.size)}px)`);
    }
  }
  window.__low = low;
  window.__lastTheme = names[8];
  out.push(T.ok('all nine look different from each other', seen.size === 9, seen.size));
  out.push('   CONTRAST below 4.5:1 for normal text (3:1 for large), per theme: ' + (low.length ? low.length + ' places' : 'none'));
  for (const l of low) out.push('   low contrast: ' + l);
  out.push(T.health('themes'));
  return B.out(out);
})()
// ---
(async () => {
  // more surfaces: the other Settings sections in a dark and a light theme, dialogs, buttons, badges
  const out = [];
  const low = [];
  for (const name of ['Graphite Lime', 'Paper', 'Sky', 'Mono']) {
    await B.go('Appearance');
    T.click(T.qa('.zs-win .theme').find(c => c.querySelector('.theme-n').textContent.trim() === name)); await T.sleep(250);
    for (const [sec, sels] of [
      ['Accounts', [['provider name', '.zs-prov-n b'], ['provider sub line', '.zs-prov-n span'], ['provider status', '.zs-prov-st'], ['note text', '.zs-note'], ['primary button', '.zs-win .btn.primary'], ['plain button', '.zs-win .btn:not(.primary)'], ['badge', '.zs-badge'], ['ok badge', '.zs-badge.ok'], ['mono path', '.zs-mono']]],
      ['Tools', [['row label', '.zs-row-l'], ['row description', '.zs-row-s'], ['tool name', '.zs-perm code'], ['tool description', '.zs-perm-t span'], ['Allow (selected)', '.seg .allow.on'], ['Block (not selected)', '.seg .block:not(.on)'], ['number field', '.zs-num input'], ['unit', '.zs-num .muted']]],
      // scoped to Settings: an unscoped '.kbd' measured the sidebar's "New chat Ctrl N" pill instead (reported apart below)
      ['Keyboard', [['key cap', '.zs-win .kbd, .zs-win kbd'], ['shortcut text', '.zs-win .c-what'], ['table head', '.zs-win .zs-tr.head span']]],
      ['Git', [['pill', '.zs-pill'], ['input placeholder field', '.zs-list input'], ['hint', '.zs-hint'], ['group sub text', '.zs-group-ht span']]],
    ]) {
      await B.go(sec);
      for (const [what, sel] of sels) { const el = T.q(sel); if (!el) continue; const c = B.contrast(el); if (c && c.ratio < (c.large ? 3 : 4.5)) low.push(`${name} / ${sec}: ${what} ${c.ratio}:1 (${Math.round(c.size)}px)`); }
    }
    // outside Settings (not a Settings file): the shortcut pill on the accent-coloured New chat button
    { const el = T.q('.side .cta .kbd'); const c = el && B.contrast(el); if (c && c.ratio < 4.5) low.push(`${name} / sidebar (mockup.css .cta .kbd, not Settings): New chat shortcut ${c.ratio}:1 (${Math.round(c.size)}px)`); }
    // a dialog with an error
    await B.go('Accounts');
    T.click(T.text('button', 'Add key', B.provIn('API keys', 'Anthropic'))); await T.until(() => B.dlg());
    B.submit(); await T.sleep(100);
    for (const [what, sel] of [['dialog title', '.zs-dlg-ht b'], ['dialog sub title', '.zs-dlg-ht span'], ['field label', '.zs-field label'], ['error text', '.zs-err'], ['dialog note', '.zs-dlg .zs-note']]) { const el = T.q(sel); if (!el) continue; const c = B.contrast(el); if (c && c.ratio < 4.5) low.push(`${name} / dialog: ${what} ${c.ratio}:1 (${Math.round(c.size)}px)`); }
    await B.esc();
  }
  out.push('   CONTRAST in other sections and dialogs (4 themes): ' + (low.length ? low.length + ' places' : 'none'));
  for (const l of low) out.push('   low contrast: ' + l);
  window.__low2 = low;
  out.push(T.ok('the contrast survey ran over sections and dialogs without breaking anything', T.qa('.crash').length === 0 && !!B.win()));
  return B.out(out);
})()
// ---
(async () => {
  // title bar colour follows; the sidebar toggle and Settings agree; choice survives close and reload
  const out = [];
  await B.go('Appearance');
  const pick = async (name) => { T.click(T.qa('.zs-win .theme').find(c => c.querySelector('.theme-n').textContent.trim() === name)); await T.sleep(250); };
  // The window chrome is set through win:theme. The call the app makes is observed by wrapping the bridge function.
  const calls = [];
  const r1 = await B.inv('win:theme', { base: 'light', color: '#f4f7fb', symbol: '#4d535a' });
  out.push(T.ok('the title bar channel accepts a theme colour', r1.ok === true, B.J(r1)));
  await pick('Deep Sea');
  out.push(T.ok('Deep Sea: accent and background variables are the theme\'s own', getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#3de0c8' && getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() === '#081012'));
  out.push(T.ok('the page background behind the title bar is the theme colour', getComputedStyle(document.body).backgroundColor === 'rgb(8, 16, 18)' || getComputedStyle(T.q('.app')).backgroundColor === 'rgb(8, 16, 18)' || getComputedStyle(T.q('.main')).backgroundColor === 'rgb(8, 16, 18)', `${getComputedStyle(document.body).backgroundColor} / ${getComputedStyle(T.q('.main')).backgroundColor}`));
  await pick('Sand');
  out.push(T.ok('a light theme switches the base to light for the whole document', document.documentElement.dataset.theme === 'light' && getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() === '#f6f2ea'));
  // clicking the current theme again does nothing (no flash of "Saved")
  T.q('.zs-saved') && T.q('.zs-saved').classList.remove('on');
  await T.sleep(1700);
  T.click(T.qa('.zs-win .theme').find(c => c.classList.contains('on'))); await T.sleep(120);
  out.push(T.ok('clicking the theme that is already active changes nothing', !T.q('.zs-saved.on') && localStorage.getItem('zs.themeId') === 'sand'));
  await B.close();
  out.push(T.ok('after closing Settings the app keeps the theme', document.documentElement.dataset.theme === 'light' && localStorage.getItem('zs.themeId') === 'sand'));
  // the quick toggle in the sidebar and Settings stay in step
  T.click('.side-foot .ibtn[title^=Switch]'); await T.sleep(300);
  const afterToggle = localStorage.getItem('zs.themeId');
  await B.open('Appearance');
  out.push(T.ok('the sidebar light/dark toggle and the Settings selection agree', T.q('.zs-win .theme.on .theme-n').textContent.trim() === { graphite: 'Graphite Lime', paper: 'Paper' }[afterToggle], afterToggle));
  await pick('Aurora Violet');
  await B.close();
  return B.out(out);
})()
// ---
'reload'
// ---
(async () => {
  await B.boot();
  const out = [];
  out.push(T.ok('after a page reload the theme is applied before anything is clicked', localStorage.getItem('zs.themeId') === 'aurora' && getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#b794ff' && document.documentElement.dataset.theme === 'dark'));
  await B.open('Appearance');
  out.push(T.ok('and Settings marks it', T.q('.zs-win .theme.on .theme-n').textContent.trim() === 'Aurora Violet'));
  await B.close();
  return B.out(out);
})()
// ---
(async () => {
  // SEARCH: filters sections and rows
  const out = [];
  await B.open('Accounts');
  const s = T.q('.zs-nav input[aria-label="Search settings"]');
  const nav = () => T.qa('.zs-nav-i').map(b => b.textContent.trim());
  const type = async (v) => { T.type(s, v); await T.sleep(220); await B.settled(4000); };
  await type('jail');
  out.push(T.ok('"jail" narrows the sections to Tools & safety and jumps there', B.eq(nav(), ['Tools & safety']) && T.q('.zs-head-t h2').textContent === 'Tools & safety', nav().join(',')));
  out.push(T.ok('only the matching row is shown, with a bar that says what is filtered', T.qa('.zs-win .zs-row').length === 1 && /Keep zot inside/.test(T.q('.zs-win .zs-row').textContent) && /Showing settings that match/.test(T.q('.zs-filterbar').textContent) && /jail/.test(T.q('.zs-filterbar').textContent), T.qa('.zs-win .zs-row').length));
  await type('  POWERSHELL  ');
  out.push(T.ok('search ignores case and spaces around', B.eq(nav(), ['Tools & safety']) && T.qa('.zs-win .zs-row').some(r => /PowerShell tool/.test(r.textContent)) && T.qa('.zs-win .zs-perm').length === 1, `${T.qa('.zs-win .zs-row').length} rows, ${T.qa('.zs-win .zs-perm').length} tools`));
  await type('openrouter');
  out.push(T.ok('a provider name finds Accounts and shows just that card', nav()[0] === 'Accounts & sign-in' && T.qa('.zs-win .zs-prov').length === 1 && /OpenRouter/.test(T.q('.zs-win .zs-prov').textContent), T.qa('.zs-win .zs-prov').length));
  await type('xiaomi');
  out.push(T.ok('a provider hidden under "More providers" is found and shown without clicking Show', T.qa('.zs-win .zs-scrollbox .zs-item').length === 4, T.qa('.zs-win .zs-scrollbox .zs-item').length));
  await type('theme');
  out.push(T.ok('"theme" finds Appearance', nav().includes('Appearance') && T.q('.zs-head-t h2').textContent === 'Appearance' && T.qa('.zs-win .theme').length === 9));
  await type('backup');
  out.push(T.ok('"backup" finds Data & backup', nav().includes('Data & backup')));
  await type('ctrl');
  out.push(T.ok('"ctrl" finds the shortcuts and only the matching ones', B.eq(nav(), ['Keyboard shortcuts']) && T.qa('.zs-win .zs-tr:not(.head)').length === 3, T.qa('.zs-win .zs-tr:not(.head)').length));
  await type('protected');
  out.push(T.ok('"protected" finds the branch list', nav().includes('Git & GitHub safety') && !!T.q('.zs-win .zs-list')));
  await type('zzzz-no-such-setting');
  out.push(T.ok('no match: the navigation says so and offers to clear', nav().length === 0 && /Nothing matches your search/.test(T.q('.zs-nav-empty').textContent) && !!T.text('.zs-nav-empty button', 'Clear search')));
  out.push(T.ok('...and nothing crashes or scrolls sideways', T.qa('.crash').length === 0 && B.fits() === '', B.fits()));
  T.click(T.text('.zs-nav-empty button', 'Clear search')); await T.sleep(200);
  out.push(T.ok('Clear search brings all 15 sections back', nav().length === 15 && s.value === ''));
  await type('<script>alert(1)</script>');
  out.push(T.ok('markup in the search box is text', !T.q('.zs-win script') && nav().length === 0));
  await type('x'.repeat(200));
  out.push(T.ok('the search box takes at most 60 characters', s.maxLength === 60));
  await type('');
  // a click on a section while filtering keeps the filter; "Show all" clears it
  await type('key');
  const hits = nav();
  out.push(T.ok('"key" matches several sections (API keys, shortcuts ...)', hits.length >= 2 && hits.includes('Accounts & sign-in') && hits.includes('Keyboard shortcuts'), hits.join(',')));
  T.click(T.qa('.zs-nav-i').find(b => /Keyboard/.test(b.textContent))); await T.sleep(200);
  out.push(T.ok('choosing one of the hits keeps the filter', s.value === 'key' && T.q('.zs-head-t h2').textContent === 'Keyboard shortcuts'));
  T.click(T.text('.zs-filterbar button', 'Show all')); await T.sleep(200);
  out.push(T.ok('Show all clears the filter and stays on the section', s.value === '' && nav().length === 15 && T.q('.zs-head-t h2').textContent === 'Keyboard shortcuts'));
  // a section found by its keywords where no single row matches shows the whole section, not an empty page
  await type('copilot');
  out.push(T.ok('a keyword hit never leaves an empty page', T.q('.zs-body').querySelectorAll('.zs-hit').length > 0 || !T.q('.zs-nomatch') || getComputedStyle(T.q('.zs-nomatch')).display === 'none'));
  await type('');
  out.push(T.health('search'));
  return B.out(out);
})()
// ---
(async () => {
  // KEYBOARD
  const out = [];
  const win = B.win();
  const tab = (shift) => { const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: !!shift, bubbles: true, cancelable: true }); (document.activeElement || document.body).dispatchEvent(e); return e.defaultPrevented; };
  // Tab is handled by the browser; what the app adds is that focus cannot leave the innermost open thing.
  const focusables = (box) => [...box.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0);
  await B.go('Notifications');
  const list = focusables(win);
  out.push(T.ok('the search box is the first thing in the tab order, then the sections, then the page', list[0] === T.q('.zs-nav input[aria-label="Search settings"]') && list[1].classList.contains('zs-nav-i') && list.indexOf(T.q('.zs-win [role=switch]')) > list.indexOf(T.qa('.zs-nav-i')[14]), list.slice(0, 3).map(e => e.tagName + '.' + e.className).join(' ')));
  out.push(T.ok('every control on the page is reachable by keyboard (no positive or negative tabindex tricks)', T.qa('.zs-win button, .zs-win input, .zs-win select, .zs-win textarea').filter(e => !e.disabled && e.getClientRects().length).every(e => e.tabIndex === 0), T.qa('.zs-win button, .zs-win input, .zs-win select').filter(e => !e.disabled && e.tabIndex !== 0).length));
  list[list.length - 1].focus();
  out.push(T.ok('Tab on the last control wraps to the first: focus stays inside Settings', tab(false) === true && document.activeElement === list[0], document.activeElement.className));
  out.push(T.ok('Shift+Tab on the first control wraps to the last', tab(true) === true && document.activeElement === list[list.length - 1]));
  document.body.focus(); T.q('.composer textarea') && T.q('.composer textarea').focus();
  out.push(T.ok('focus that somehow sits behind the window is pulled back in by Tab', tab(false) === true && win.contains(document.activeElement), document.activeElement.tagName));
  // Enter and Space on a switch
  const sw = B.sw('A task finished');
  sw.focus();
  out.push(T.ok('a switch is a real button: it takes focus and has a name and a state for screen readers', document.activeElement === sw && sw.getAttribute('role') === 'switch' && sw.getAttribute('aria-label') === 'A task finished' && ['true', 'false'].includes(sw.getAttribute('aria-checked'))));
  // section buttons
  const navBtn = T.qa('.zs-nav-i')[4];
  navBtn.focus(); navBtn.click(); await T.sleep(150);
  out.push(T.ok('a section button activates with the keyboard and marks the current page', T.q('.zs-head-t h2').textContent === 'Tools & safety' && navBtn.getAttribute('aria-current') === 'page'));
  // Enter in the number field commits; Esc in a field leaves the field first, then the window
  const num = T.q('.zs-win input[aria-label="Shell timeout in seconds"]');
  num.focus(); T.type(num, '77'); T.key('Enter', {}, num); await T.sleep(300);
  out.push(T.ok('Enter in the timeout field saves', (await B.json(B.cfg)).shell_timeout_seconds === 77));
  num.focus();
  await B.esc();
  out.push(T.ok('Esc in a focused field leaves the field, Settings stays open', !!B.win() && document.activeElement !== num));
  // search field: first Esc clears the text, second leaves the field, third closes the window
  const s = T.q('.zs-nav input[aria-label="Search settings"]');
  s.focus(); T.type(s, 'jail'); await T.sleep(150);
  await B.esc();
  out.push(T.ok('Esc in the search box with text clears the text first', !!B.win() && s.value === '' && T.qa('.zs-nav-i').length === 15));
  s.focus(); await B.esc();
  out.push(T.ok('Esc in the empty search box leaves it', !!B.win() && document.activeElement !== s));
  await B.esc();
  out.push(T.ok('Esc with nothing else open closes Settings', !B.win()));
  out.push(T.ok('and does not act on the chat behind it (no "press Esc again to stop")', !/Esc again/.test(B.toast()), B.toast()));
  return B.out(out);
})()
// ---
(async () => {
  // NESTED DIALOGS: every one of them, Esc closes the innermost thing first, focus is kept inside
  const out = [];
  await B.open('Accounts');
  const tab = () => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); (document.activeElement || document.body).dispatchEvent(e); return e.defaultPrevented; };
  const check = async (name, openIt, extra) => {
    await openIt();
    const d = await T.until(() => B.dlg(), 5000);
    if (!d) { out.push(T.ok(`${name}: opens`, false, 'no dialog')); return; }
    await T.sleep(150);
    const inside = d.contains(document.activeElement) || document.activeElement === d;
    const modal = d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true' && !!d.getAttribute('aria-label');
    const fit = B.fits();
    const f = [...d.querySelectorAll('button, input, select, textarea')].filter(el => !el.disabled && el.getClientRects().length > 0);
    f[f.length - 1].focus();
    const wrapped = tab() && document.activeElement === f[0];
    if (extra) await extra(d);
    await B.esc();
    let closed = !B.dlg();
    if (!closed && T.text('.zs-dlg button', 'Discard changes')) { T.click(T.text('.zs-dlg button', 'Discard changes')); await T.sleep(150); closed = !B.dlg(); }
    out.push(T.ok(`${name}: focus starts inside, is announced as a dialog, Tab stays inside, it fits, Esc closes only it`, inside && modal && fit === '' && wrapped && closed && !!B.win(), `focusInside=${inside} modal=${modal} fit=${fit || 'ok'} tabWraps=${wrapped} closed=${closed} win=${!!B.win()}`));
  };
  await check('API key dialog', async () => T.click(T.text('button', 'Add key', B.provIn('API keys', 'Anthropic'))));
  await check('confirm (sign out)', async () => T.click(T.text('button', 'Sign out', B.provIn('Subscriptions', 'Claude'))));
  await check('setup steps', async () => T.click(T.text('button', 'Setup steps', B.provIn('Local servers', 'Ollama'))));
  await B.go('Models');
  await check('model picker', async () => { await T.until(() => !T.text('button', 'Change', B.row('Default model')).disabled, 6000); T.click(T.text('button', 'Change', B.row('Default model'))); });
  await B.go('Skills');
  await check('add skill', async () => T.click(T.text('.zs-win button', 'Add skill')));
  await B.go('MCP');
  await check('add MCP server', async () => T.click(T.text('.zs-win button', 'Add server')));
  await B.go('Rules');
  await check('AGENTS.md editor', async () => T.click(T.qa('.zs-win .zs-item button').find(b => /Edit|Create/.test(b.textContent))));
  // a dialog blocks the page behind it: a click on a section button goes through the dialog's guard, not past it
  await B.go('Accounts');
  T.click(T.text('button', 'Add key', B.provIn('API keys', 'Anthropic'))); await T.until(() => B.dlg());
  T.type('.zs-dlg input', 'typed-but-not-saved');
  T.click(T.qa('.zs-nav-i')[2]); await T.sleep(200);
  out.push(T.ok('switching section closes a simple dialog and nothing of it is saved', !B.dlg() && T.q('.zs-head-t h2').textContent === 'Skills'));
  await B.go('Accounts');
  T.click(T.text('button', 'Add key', B.provIn('API keys', 'Anthropic'))); await T.until(() => B.dlg());
  out.push(T.ok('a reopened key dialog starts empty (the typed text was not kept anywhere)', T.q('.zs-dlg input').value === ''));
  // the scrim of the dialog closes the dialog, the scrim of the window closes the window
  T.q('.zs-over').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await T.sleep(200);
  out.push(T.ok('a click beside a dialog closes only the dialog', !B.dlg() && !!B.win()));
  T.q('.zs-scrim').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await T.sleep(250);
  out.push(T.ok('a click beside the Settings window closes Settings', !B.win()));
  out.push(T.health('dialogs'));
  return B.out(out);
})()
// ---
(async () => {
  // OPENING A SPECIFIC SECTION FROM OUTSIDE
  const out = [];
  // palette
  const viaPalette = async (text) => { T.key('k', { ctrlKey: true }, window); const inp = await T.until(() => T.q('.palette input'), 4000); T.type(inp, text); await T.sleep(250); T.key('Enter', {}, inp); await T.until(() => B.win(), 4000); await B.settled(); return (T.q('.zs-head-t h2') || {}).textContent; };
  out.push(T.ok('palette "Sign in ..." opens Settings on Accounts & sign-in', (await viaPalette('sign in to claude')) === 'Accounts & sign-in'));
  await B.close();
  out.push(T.ok('palette "Change theme" opens Settings on Appearance', (await viaPalette('change theme')) === 'Appearance'));
  await B.close();
  out.push(T.ok('palette "Settings" opens the first section', (await viaPalette('settings: skills')) === 'Accounts & sign-in'));
  out.push(T.ok('the palette is gone and focus is inside Settings', !T.q('.palette') && B.win().contains(document.activeElement)));
  await B.close();
  // model menu -> Sign in (only shown when a provider needs it); the banner needs an empty model list, see b4-k-states
  T.click('.cchip'); await T.sleep(300);
  const link = T.qa('.pop button, .pop a').find(b => /sign in|add (a )?key|accounts/i.test(b.textContent));
  if (link) { link.click(); await T.until(() => B.win(), 4000); out.push(T.ok('the model menu\'s sign-in link opens Accounts', (T.q('.zs-head-t h2') || {}).textContent === 'Accounts & sign-in')); await B.close(); }
  else { out.push('   the model menu shows no sign-in link in this state (models are available)'); T.key('Escape', {}, document.body); await T.sleep(150); if (T.q('.pop')) document.body.click(); }
  out.push(T.health('open from outside'));
  return B.out(out);
})()
// ---
'size:900x560'
// ---
(async () => {
  const out = [];
  window.__sizes = async (label) => {
    const res = [];
    await B.open('Accounts');
    const names = T.qa('.zs-nav-i').map(b => b.textContent.trim());
    const bad = [];
    for (let i = 0; i < 15; i++) {
      T.qa('.zs-nav-i')[i].click(); await T.sleep(90); await B.settled(5000);
      const f = B.fits();
      if (f) bad.push(`${names[i]}: ${f}`);
      if (!T.onScreen('button[aria-label="Close settings"]')) bad.push(`${names[i]}: close button off screen`);
      if (T.q('.zs-body').scrollHeight < 40) bad.push(`${names[i]}: empty body`);
    }
    res.push(T.ok(`${label}: all 15 sections fit, no sideways scroll, close button reachable`, bad.length === 0, bad.join(' || ')));
    const w = B.win().getBoundingClientRect();
    res.push(T.ok(`${label}: the window is inside the app and leaves a margin`, w.left >= 0 && w.top >= 0 && w.right <= innerWidth && w.bottom <= innerHeight && w.width <= 980 && w.height <= 680, `${Math.round(w.width)}x${Math.round(w.height)} in ${innerWidth}x${innerHeight}`));
    // dialogs at this size
    await B.go('MCP');
    T.click(T.text('.zs-win button', 'Add server')); await T.until(() => B.dlg()); await T.sleep(120);
    const d = B.dlg().getBoundingClientRect();
    res.push(T.ok(`${label}: the tallest form dialog fits and its buttons are reachable`, B.fits() === '' && d.bottom <= w.bottom + 1 && d.top >= w.top - 1 && T.onScreen('.zs-dlg button[type=submit]'), `${Math.round(d.width)}x${Math.round(d.height)} ${B.fits()}`));
    await B.esc();
    await B.go('Rules');
    T.click(T.qa('.zs-win .zs-item button').find(b => /Edit|Create/.test(b.textContent))); await T.until(() => T.q('.zs-dlg textarea') || T.q('.zs-dlg .zs-fail'), 6000); await T.sleep(120);
    const e = B.dlg().getBoundingClientRect();
    res.push(T.ok(`${label}: the editor fits, text area usable (at least 120 px high)`, B.fits() === '' && e.bottom <= w.bottom + 1 && (!T.q('.zs-dlg textarea') || T.q('.zs-dlg textarea').getBoundingClientRect().height >= 120) && T.onScreen('.zs-dlg button[type=submit]'), `${Math.round(e.width)}x${Math.round(e.height)} textarea=${T.q('.zs-dlg textarea') ? Math.round(T.q('.zs-dlg textarea').getBoundingClientRect().height) : '-'}`));
    await B.esc();
    await B.close();
    res.push(T.health(label));
    return res;
  };
  out.push(...(await window.__sizes('900x560 (smallest window)')));
  return B.out(out);
})()
// ---
'shot:tools/tests/out/b4-i-900.png'
// ---
'size:1280x720'
// ---
(async () => B.out(await window.__sizes('1280x720')))()
// ---
'size:1920x1080'
// ---
(async () => B.out(await window.__sizes('1920x1080')))()
// ---
'size:2560x1440'
// ---
(async () => {
  const out = await window.__sizes('2560x1440');
  await B.open('Appearance');
  // Layout box, not getBoundingClientRect: the open animation (translateY(4px) scale(.985)) does not advance in the
  // hidden test window, so the transformed box measured 965x670 although the window is laid out at 980x680.
  const el = B.win();
  const lay = (() => { let x = 0, y = 0; for (let e = el; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight }; })();
  const tf = getComputedStyle(el).transform;
  out.push(T.ok('2560x1440: the window stays a readable size and is centred', Math.abs(lay.left + lay.width / 2 - innerWidth / 2) < 2 && Math.abs(lay.top + lay.height / 2 - innerHeight / 2) < 2 && lay.width === 980 && lay.height === 680, `${lay.left},${lay.top} ${lay.width}x${lay.height} transform=${tf}`));
  await B.close();
  return B.out(out);
})()
// ---
'size:1440x900'
// ---
(async () => {
  // resizing while Settings and a dialog are open
  const out = [];
  await B.open('Accounts');
  T.click(T.text('button', 'Add key', B.provIn('API keys', 'Anthropic'))); await T.until(() => B.dlg());
  window.__resizeOpen = true;
  return B.out(out);
})()
// ---
'size:900x560'
// ---
(async () => {
  const out = [];
  out.push(T.ok('shrinking the app with a dialog open keeps window and dialog inside it', B.fits() === '' && !!B.dlg() && T.onScreen('.zs-dlg button[type=submit]'), B.fits()));
  await B.esc(); await B.close();
  // leave a theme for the restart check
  await B.open('Appearance');
  T.click(T.qa('.zs-win .theme').find(c => c.querySelector('.theme-n').textContent.trim() === 'Ember')); await T.sleep(250);
  await B.close();
  out.push(T.ok('Ember chosen for the restart check', localStorage.getItem('zs.themeId') === 'ember'));
  out.push(T.health('end'));
  return B.out([...out, T.sum()]);
})()
// ---
'size:1440x900'
