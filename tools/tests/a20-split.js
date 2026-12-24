// a20: split view. One pane looks as before; the header button, the project menu and Ctrl+click open panes up to 3 and
// a 4th is refused; two runs stream at once in two projects and each pane shows only its own; a press focuses a pane and
// the header and panels follow it, with one Preview at most; a narrow window folds panes into tabs and a wide one shows
// them again; closing a pane leaves its run working and the chat is marked unread at the end; awareness lists the panes;
// a removed project closes its pane; a reload starts with one pane. Throwaway profile and folder, the scripted zot.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const I = (ch, p) => window.zot.invoke(ch, p);
  const folder = (await I('app:pickFolder', {})).path;
  const add = await I('projects:create', { mode: 'existing', path: folder, git: false });
  const mk = async (name) => { const r = await I('projects:create', { mode: 'new', parentDir: folder, name, git: false }); return r && r.ok ? r.project : null; };
  const B = await mk('beta'), C = await mk('gamma');
  out.push(T.ok('setup: projects A (site), beta and gamma', !!(add && add.ok && B && C), JSON.stringify(add).slice(0, 160)));
  Object.assign(window, { __I: I, __A: add.project, __B: B, __C: C, __folder: folder });
  // Helpers used by every later step.
  window.__press = (el) => { if (!el) return false; el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); el.click(); return true; };
  window.__panes = () => T.qa('section.pane');
  window.__pane = (id) => T.q(`section.pane[data-pane="${id}"]`);
  window.__focused = () => (T.q('section.pane[data-focused="true"]') || {}).dataset ? T.q('section.pane[data-focused="true"]').dataset.pane : '';
  window.__count = () => +(T.q('.panes') || { dataset: {} }).dataset.count || 0;
  window.__group = (name) => T.qa('.pgroup').find(g => { const n = g.querySelector('.phead .pname'); return n && n.textContent.trim() === name; });
  window.__newIn = async (name) => {
    const b = await T.until(() => { const g = window.__group(name); return g && [...g.querySelectorAll('.node-more')].find(x => x.title === 'New chat in this project'); }, 8000);
    T.click(b);
    await T.until(() => new RegExp(name).test((T.q('.newchat') || {}).textContent || ''), 5000);
    return T.until(() => T.q('section.pane[data-focused="true"] .composer textarea') && !T.q('section.pane[data-focused="true"] .composer textarea').disabled, 8000);
  };
  window.__send = async (text) => {
    const ta = T.q('section.pane[data-focused="true"] .composer textarea');
    T.type(ta, text); await T.sleep(150);
    T.key('Enter', {}, ta);
  };
  window.__node = (title) => T.qa('.side .node').find(n => n.getAttribute('title') === title);
  window.__menu = async (el, label) => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const item = await T.until(() => T.qa('.pop button, .pop [role=menuitem]').find(b => b.textContent.includes(label)), 3000);
    if (item) T.click(item);
    return !!item;
  };
  window.__runs = async () => ((await I('run:list', {})).runs || []);
  // T.until does not wait for a promise: this one does.
  window.__untilA = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v; } catch { /* keep waiting */ } await T.sleep(150); } return null; };
  // The panes that fit, worked out the way the window does: room next to the side panel, 480 px each, 1 to 3.
  window.__fit = () => { const c = T.q('.content').getBoundingClientRect().width; const sp = T.q('.content > .side-panel'); const w = c - (sp ? sp.getBoundingClientRect().width : 0); return Math.max(1, Math.min(3, Math.floor(w / 480))); };
  // A short chat in gamma first: the chat that Ctrl+click opens later.
  await window.__newIn('gamma');
  await window.__send('hello gamma');
  out.push(T.ok('setup: the gamma chat answered', !!(await T.until(() => window.__node('hello gamma') && !T.q('.send.stop'), 20000))));
  // Project groups in the sidebar fold when another project is current: keep all three open, so their chats can be clicked.
  for (const name of ['beta', 'work-a20-split', 'gamma']) { const g = window.__group(name); const tw = g && g.querySelector('.phead .tw'); if (tw && !tw.classList.contains('rot')) { T.click(g.querySelector('.phead')); await T.sleep(250); } }
  out.push(T.ok('setup: the three project groups are open', ['beta', 'work-a20-split', 'gamma'].every(n => { const g = window.__group(n); return g && g.querySelector('.phead .tw.rot'); })));
  out.push(T.ok('one pane: no pane header, no close button', window.__count() === 1 && !T.q('.pane-head') && !T.q('[data-testid=pane-close]'), String(window.__count())));
  out.push(T.ok('one pane: the split button is in the header', !!T.q('[data-testid=split-button]') && !T.q('[data-testid=split-button]').disabled));
  out.push(T.health('setup'));
  return out.join('\n');
})()
// ---
'size:1900x1000'
// ---
(async () => {
  const out = [];
  // Pane 1: a long run in project A.
  await window.__newIn('work-a20-split');
  // The pane already is the new chat of project A: the split button says so instead of doing nothing.
  T.click('[data-testid=split-button]');
  out.push(T.ok('split button on a new chat of that project explains itself', !!(await T.until(() => T.qa('.toast').some(t => /new chat of this project is already open/.test(t.textContent)), 3000)) && window.__count() === 1, String(window.__count())));
  await window.__send('[stream:45000:alpha] alpha one');
  await T.until(() => T.q('section.pane[data-focused="true"] .send.stop'), 8000);
  // The header button opens pane 2: a new chat of the focused project.
  T.click('[data-testid=split-button]');
  out.push(T.ok('the split button opens a second pane', !!(await T.until(() => window.__count() === 2, 3000)), String(window.__count())));
  out.push(T.ok('the new pane is focused and is a new chat of project A', window.__focused() !== 'main' && /work-a20-split/.test((T.q('section.pane[data-focused="true"] .newchat') || {}).textContent || '')));
  out.push(T.ok('two panes: each has a header with a close button', T.qa('.pane-head').length === 2 && T.qa('[data-testid=pane-close]').length === 2));
  // The project menu opens pane 3: a new chat of beta.
  const g = window.__group('beta');
  const more = g && [...g.querySelectorAll('.node-more')].find(x => x.title === 'More');
  T.click(more);
  const item = await T.until(() => T.qa('.pop button').find(b => /Open in split view/.test(b.textContent)), 3000);
  T.click(item);
  out.push(T.ok('the project menu opens a third pane', !!(await T.until(() => window.__count() === 3, 3000)), String(window.__count())));
  out.push(T.ok('three panes: the split button is disabled', T.q('[data-testid=split-button]').disabled && /holds 3 chats/.test(T.q('[data-testid=split-button]').title)));
  window.__pB = window.__focused();
  await T.until(() => T.q('section.pane[data-focused="true"] .composer textarea') && !T.q('section.pane[data-focused="true"] .composer textarea').disabled, 8000);
  await window.__send('[stream:25000:beta] beta two');
  window.__betaAt = Date.now();
  // A 4th: Ctrl+click on the gamma chat is refused with a message.
  const gn = window.__node('hello gamma');
  gn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
  out.push(T.ok('a fourth pane is refused with a message', !!(await T.until(() => T.qa('.toast').some(t => /Split view holds 3 chats/.test(t.textContent)), 3000)) && window.__count() === 3));
  out.push(T.health('open three panes'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Two runs at once, in project A (pane main) and beta (pane B).
  const both = await window.__untilA(async () => (await window.__runs()).length === 2, 10000);
  out.push(T.ok('two runs work at the same time', !!both, JSON.stringify((await window.__runs()).map(r => r.prompt))));
  await T.until(() => /alpha-2/.test(window.__pane('main').textContent) && /beta-2/.test(window.__pane(window.__pB).textContent), 15000);
  const a = window.__pane('main').querySelector('.center').textContent, b = window.__pane(window.__pB).querySelector('.center').textContent;
  out.push(T.ok('both panes stream at once', /alpha-2/.test(a) && /beta-2/.test(b)));
  out.push(T.ok('pane A shows only its own run', /alpha one/.test(a) && !/beta/.test(a), a.slice(-160)));
  out.push(T.ok('pane beta shows only its own run', /beta two/.test(b) && !/alpha/.test(b), b.slice(-160)));
  out.push(T.ok('both pane headers show that zot works', window.__pane('main').querySelector('.pane-head .zm') && window.__pane(window.__pB).querySelector('.pane-head .zm')));
  // Motion (motion.css, light.css): the focused pane has the light; the other one shows one spark, in its head.
  // The motion block is switched on through the CSSOM, so this also runs where Windows animation effects are off.
  const np = document.styleSheets && [...document.styleSheets].flatMap(x => { try { return [...x.cssRules]; } catch { return []; } })
    .filter(r => r instanceof CSSMediaRule && /no-preference/.test(r.conditionText) && /\.zm|\.za/.test(r.cssText));
  for (const r of np || []) r.media.mediaText = 'all';
  {
    const f = T.q('section.pane.focused'), u = T.qa('section.pane').find(s => s !== f && !s.hidden && s.querySelector('.pane-head .zm'));
    const hi = u && u.querySelector('.pane-head .zm > i'), ti = u && u.querySelector('.thread .zk > .zm > i');
    // where the light of a pane is shown, and how many of its loops run
    window.__light = (p) => ['.za-air', '.za-edge', '.za-spill', '.zs-lit'].map(s => { const e = p && p.querySelector(s); return e ? getComputedStyle(e).display : 'none yet'; }).join();
    window.__lightLoops = (p) => document.getAnimations().filter(x => /^zc-(lap|air\d|pass|stay|halo)$/.test(x.animationName) && p.contains(x.effect.target)).length;
    out.push(T.ok('split motion: one spark in the unfocused pane head, a still head for the focused pane, a hidden thread spark and light',
      np.length === 2 && !!hi && hi.getAnimations().length === 1 && !!(f && f.querySelector('.pane-head .zm.still')) && !!ti && getComputedStyle(ti).visibility === 'hidden',
      `np=${np.length} hi=${!!hi} ti=${!!ti}`));
    out.push(T.ok('split motion: a pane without focus has no light and runs none of its loops', !!u && window.__light(u) === 'none,none,none,none' && window.__lightLoops(u) === 0, u && window.__light(u) + ' loops ' + window.__lightLoops(u)));
  }
  // A press in pane 2 (the draft of A) focuses it; typed text stays in that pane's message box.
  const p2 = window.__panes().find(p => p.dataset.pane !== 'main' && p.dataset.pane !== window.__pB);
  window.__p2 = p2.dataset.pane;
  window.__press(p2.querySelector('.center'));
  out.push(T.ok('a press focuses the pane', !!(await T.until(() => window.__focused() === window.__p2, 2000)), window.__focused()));
  T.type(p2.querySelector('.composer textarea'), 'draft text only for A'); await T.sleep(200);
  out.push(T.ok('a draft stays in its own pane', !window.__pane(window.__pB).querySelector('.composer textarea').value.includes('draft text only') && !window.__pane('main').querySelector('.composer textarea').value.includes('draft text only')));
  // A press in pane beta: the header follows. Its run is older than the 2.5 s in which a start may still light up.
  await T.until(() => Date.now() - window.__betaAt > 2700, 5000);
  window.__press(window.__pane(window.__pB).querySelector('.thread, .center'));
  await T.until(() => window.__focused() === window.__pB, 2000);
  out.push(T.ok('the header follows the focused pane', /beta/.test(T.q('.hdr-crumbs').textContent), T.q('.hdr-crumbs').textContent));
  await T.sleep(300);
  const again = document.getAnimations().filter(x => ['zc-wave', 'zc-fly', 'zc-cool', 'zc-beat', 'zc-ring', 'zc-ignite', 'zc-rise', 'zc-roll', 'zc-done'].includes(x.animationName)).map(x => x.animationName);
  out.push(T.ok('focusing a running pane plays nothing of its start again', again.length === 0, again.join()));
  {
    const f = window.__pane(window.__pB), m = window.__pane('main');
    out.push(T.ok('split motion: the light moves to the pane that got the focus', !/none/.test(window.__light(f)) && window.__lightLoops(f) >= 10 && window.__lightLoops(m) === 0, `${window.__light(f)} loops ${window.__lightLoops(f)} / main ${window.__lightLoops(m)}`));
  }
  // Project A has a site: its Preview opens once; focusing beta (no site) closes it.
  window.__press(window.__pane('main').querySelector('.center'));
  await T.until(() => window.__focused() === 'main', 2000);
  const prev = await T.until(() => T.tab('Preview'), 8000);
  if (prev) T.click(prev);
  await T.sleep(1500);
  out.push(T.ok('Preview of the focused project opens once', !!prev && T.qa('webview').length <= 1 && !!T.q('.side-panel'), `tab=${!!prev} webviews=${T.qa('webview').length}`));
  window.__press(window.__pane(window.__pB).querySelector('.center'));
  await T.sleep(800);
  out.push(T.ok('focusing a project without a site closes Preview', T.qa('webview').length === 0, String(T.qa('webview').length)));
  out.push(T.health('two runs and focus'));
  return out.join('\n');
})()
// ---
'size:900x700'
// ---
(async () => {
  const out = [];
  await T.sleep(500);
  const vis = () => window.__panes().filter(p => !p.hidden);
  out.push(T.ok('narrow: panes fold into tabs', T.qa('.pane-tabs [data-testid=pane-tab]').length === 3 && vis().length < 3 && vis().length === window.__fit(), `tabs=${T.qa('[data-testid=pane-tab]').length} visible=${vis().length} fit=${window.__fit()} inner=${innerWidth}`));
  out.push(T.ok('narrow: the focused pane stays visible', vis().some(p => p.dataset.focused === 'true')));
  const tab = T.qa('[data-testid=pane-tab]').find(t => t.dataset.pane === 'main');
  T.click(tab);
  await T.sleep(300);
  out.push(T.ok('a tab focuses and shows its pane', window.__focused() === 'main' && !window.__pane('main').hidden));
  out.push(T.ok('narrow: nothing was closed', window.__count() === 3));
  // A run that ends in a folded pane marks its chat unread; showing that pane by its tab clears the mark.
  const tabOf = (id) => T.qa('[data-testid=pane-tab]').find(t => t.dataset.pane === id);
  T.click(tabOf(window.__pB));
  // A new chat's first run ends in this pane: the pane stays (the chat is not taken for deleted before the list has it).
  const ended2 = await T.until(() => { const p = window.__pane(window.__pB); return !p || (window.__focused() === window.__pB && !p.querySelector('.send.stop')); }, 30000);
  out.push(T.ok('a new chat keeps its pane when its first run ends', !!ended2 && !!window.__pane(window.__pB), `panes=${window.__count()}`));
  if (!window.__pane(window.__pB)) return out.join('\n');
  await window.__send('[stream:6000:gam] beta three');
  const started = await T.until(() => window.__pane(window.__pB).querySelector('.send.stop'), 6000);
  T.click(tabOf('main'));
  await T.sleep(300);
  out.push(T.ok('narrow: the beta pane is folded while its run works', window.__pane(window.__pB).hidden));
  const bTitle = '[stream:25000:beta] beta two';
  const marked = await T.until(() => { const n = window.__node(bTitle); return n && n.classList.contains('unread'); }, 15000);
  out.push(T.ok('a run that ends in a folded pane marks its chat unread', !!marked, `started=${!!started} node=${!!window.__node(bTitle)} cls=${(window.__node(bTitle) || {}).className} runs=${(await window.__runs()).length}`));
  T.click(tabOf(window.__pB));
  const cleared = await T.until(() => { const n = window.__node(bTitle); return n && !n.classList.contains('unread'); }, 4000);
  out.push(T.ok('showing the pane by its tab clears the unread mark', !!cleared));
  T.click(tabOf('main'));
  await T.until(() => window.__focused() === 'main', 2000);
  out.push(T.health('narrow'));
  return out.join('\n');
})()
// ---
'size:1900x1000'
// ---
(async () => {
  const out = [];
  await T.sleep(500);
  const fit = window.__fit(), seen = window.__panes().filter(p => !p.hidden).length;
  out.push(T.ok('wide again: as many panes as fit, tabs only when some are folded', seen === fit && !!T.q('.pane-tabs') === (fit < 3) && fit >= 2, `fit=${fit} seen=${seen} inner=${innerWidth}`));
  // Awareness: the block zot gets lists every pane.
  await T.sleep(1500);
  const blk = await window.__I('awareness:preview', { cwd: window.__folder });
  const txt = (blk && blk.text) || '';
  out.push(T.ok('awareness lists the panes', /Main window, pane 1 of 3/.test(txt) && /\(focused\)/.test(txt) && /beta/.test(txt), txt.split('\n').filter(l => /pane/.test(l)).join(' | ').slice(0, 400)));
  // Close pane A while its run still works: the run goes on, the chat is marked unread when it ends.
  const runsBefore = (await window.__runs()).length;
  T.click(window.__pane('main').querySelector('[data-testid=pane-close]'));
  await T.sleep(400);
  const runsAfter = await window.__runs();
  out.push(T.ok('closing a pane keeps its run working', window.__count() === 2 && runsBefore >= 1 && runsAfter.some(r => /alpha one/.test(r.prompt || '')), `count=${window.__count()} runs=${runsAfter.length}`));
  const ended = await window.__untilA(async () => !(await window.__runs()).some(r => /alpha one/.test(r.prompt || '')), 50000);
  out.push(T.ok('the closed pane run finishes', !!ended));
  const unread = await T.until(() => { const n = window.__node('[stream:45000:alpha] alpha one'); return n && n.classList.contains('unread'); }, 5000);
  out.push(T.ok('its chat is marked unread', !!unread));
  await window.__untilA(async () => (await window.__runs()).length === 0, 30000);
  await T.sleep(800);
  const bn = window.__node('[stream:25000:beta] beta two');
  out.push(T.ok('the visible beta chat is not marked unread', !!bn && !bn.classList.contains('unread')));
  // Ctrl+click now opens the gamma chat in a third pane.
  window.__node('hello gamma').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
  out.push(T.ok('Ctrl+click opens a chat in a new pane', !!(await T.until(() => window.__count() === 3 && /hello gamma/.test(T.q('section.pane[data-focused="true"]').textContent), 4000))));
  // The context menu on a chat that is already open focuses its pane.
  await window.__menu(window.__node('[stream:25000:beta] beta two'), 'Open in split view');
  out.push(T.ok('opening a chat that is already open focuses its pane', !!(await T.until(() => window.__focused() === window.__pB, 2000)) && window.__count() === 3));
  out.push(T.health('close and reopen'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // A removed project closes its pane; the others stay.
  const rm = await window.__I('projects:remove', { id: window.__C.id });
  out.push(T.ok('setup: gamma removed', !!(rm && rm.ok), JSON.stringify(rm)));
  const closed = await T.until(() => window.__count() === 2 && !window.__panes().some(p => /hello gamma/.test(p.textContent)), 5000);
  out.push(T.ok('the pane of a removed project closes', !!closed, String(window.__count())));
  out.push(T.ok('the other panes stay', !!window.__pane(window.__pB)));
  out.push(T.health('removed project'));
  localStorage.setItem('a20.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  const out = [];
  try { const c = JSON.parse(localStorage.getItem('a20.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* counted from here */ }
  await T.until(() => T.q('.side') && T.q('.panes'), 15000);
  await T.sleep(500);
  out.push(T.ok('after a reload Studio starts with one pane', +(T.q('.panes').dataset.count) === 1, (T.q('.panes') || { dataset: {} }).dataset.count));
  out.push(T.ok('after a reload: no pane header', !T.q('.pane-head')));
  out.push(T.health('reload'));
  return out.join('\n') + '\n' + T.sum();
})()
