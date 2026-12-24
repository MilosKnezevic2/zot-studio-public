// a22: the motion while zot works (motion.css, light.css, Light.jsx, ink.js, ZMark in src/ui/ui.jsx). The light starts at
// Send, runs around the message box and rises behind the chat; the words zot writes arrive hot. Only transform and opacity
// move; every mark fires in one pulse, also marks that mounted at other times or were put back in the page; a paused
// run stands still, in the chat and in the sidebar; a clean finish draws the settle line, a stop or a failure does not;
// opening another chat replays nothing; an unread dot lands once; with reduced motion nothing loops. Read through
// document.getAnimations(). Throwaway profile and folders (app-bg.bat), the scripted stand-in for zot. Nothing real is
// touched, no tokens are spent.
// ---
'size:1280x800'
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  // The test machine may have Windows animation effects off. The motion block is switched on here through the CSSOM,
  // so the result does not depend on that setting; the last step switches to the reduced look the same way.
  const media = [];
  window.__nps = []; window.__rds = [];
  for (const s of document.styleSheets) {
    let list = [];
    try { list = [...s.cssRules]; } catch { /* another origin */ }
    for (const r of list) if (r instanceof CSSMediaRule && /prefers-reduced-motion/.test(r.conditionText)) media.push(r);
  }
  window.__nps = media.filter(r => /no-preference/.test(r.conditionText) && /\.zm|\.za/.test(r.cssText));
  window.__rds = media.filter(r => /reduce/.test(r.conditionText) && /\.spin/.test(r.cssText) && !/\.zm/.test(r.cssText));
  out.push(T.ok('setup: both motion blocks and the reduced block are found', window.__nps.length === 2 && window.__rds.length === 1, `${window.__nps.length} ${window.__rds.length}`));
  window.__motion = (on) => { for (const r of window.__nps) r.media.mediaText = on ? 'all' : 'not all'; for (const r of window.__rds) r.media.mediaText = on ? 'not all' : 'all'; };
  window.__motion(true);
  const SKIP = ['offset', 'computedOffset', 'easing', 'composite'];
  window.__props = (a) => (a instanceof CSSTransition ? [a.transitionProperty]
    : a.effect.getKeyframes().flatMap(k => Object.keys(k)).filter(p => !SKIP.includes(p)));
  window.__ours = () => document.getAnimations().filter(a => (a instanceof CSSAnimation && /^zc-/.test(a.animationName))
    || (a instanceof CSSTransition && a.effect && a.effect.target && a.effect.target.matches('.work-sum, .work-ic, .step-ic, .zm, .za-air, .za-edge, .za-spill')));
  // hot words: how many ranges are painted now, by colour
  window.__ink = () => [0, 1, 2, 3, 4, 5].map(i => { const h = CSS.highlights && CSS.highlights.get('zc-ink-' + i); return h ? h.size : 0; });
  window.__sumInk = () => window.__ink().reduce((x, y) => x + y, 0);
  window.__loops = () => window.__ours().filter(a => a instanceof CSSAnimation && a.effect.getComputedTiming().iterations === Infinity);
  window.__badProps = () => window.__ours().filter(a => window.__props(a).some(p => p !== 'transform' && p !== 'opacity'))
    .map(a => (a.animationName || a.transitionProperty) + ':' + window.__props(a).join('/'));
  window.__anim = (el, name) => (el ? el.getAnimations().find(a => a.animationName === name) : undefined);
  window.__named = (...names) => document.getAnimations().filter(a => names.includes(a.animationName)).map(a => a.animationName);
  // Where an animation is in its 3 s pulse (Chromium has no activeTime; progress is the share of the current cycle).
  window.__phase = (a) => { const t = a && a.effect.getComputedTiming(); return t && t.progress != null ? t.progress * 3000 : NaN; };
  window.__inStep = (a, b, tol) => { const d = Math.abs(window.__phase(a) - window.__phase(b)) % 3000; return Math.min(d, 3000 - d) <= tol; };
  // The delay a mark took from the page clock (--zc-sync) and how far apart two of them are on the 3 s circle.
  window.__sync = (el) => parseFloat(el.style.getPropertyValue('--zc-sync'));
  window.__gap = (a, b) => { const d = Math.abs(a - b) % 3000; return Math.min(d, 3000 - d); };
  // A hidden test window draws no frames, so new animations wait for the first one: a capture draws one. A window on
  // the screen draws them all the time, so this is only needed here.
  window.__frame = async () => { await window.zot.invoke('test:screenshot', { file: window.__folder + '\\frame.png' }); await T.sleep(120); };
  // Short moments (the beat of a finished step, the end of a turn, a landing dot) are caught when they happen.
  window.__seen = { beat: [], finish: [], land: [] };
  new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches('.zm > b, .zk > b')) window.__seen.beat.push((n.className || 'ok') + ':' + n.getAnimations().map(a => a.animationName + ':' + a.effect.getComputedTiming().iterations).join());
        if (n.matches('.dot-unread.landed')) window.__seen.land.push(n.getAnimations().map(a => a.animationName).join() || 'none');
      }
      if (m.type === 'attributes' && m.target.matches('.work') && m.oldValue && /\blive\b/.test(m.oldValue) && !m.target.classList.contains('live')) {
        const tr = document.getAnimations().filter(a => a instanceof CSSTransition && m.target.contains(a.effect.target));
        window.__seen.finish.push(tr.map(a => (a.effect.pseudoElement ? 'sum' + a.effect.pseudoElement : a.effect.target.className) + ':' + a.transitionProperty).sort().join());
      }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  window.__reset = () => { window.__seen.beat.length = 0; window.__seen.finish.length = 0; window.__seen.land.length = 0; };
  window.__settle = () => document.getAnimations().filter(a => a instanceof CSSTransition && a.effect.pseudoElement === '::after'
    && a.effect.target.classList.contains('work-sum'));
  window.__send = async (text) => { T.type(T.q('.composer textarea'), text); await T.sleep(200); T.key('Enter', {}, T.q('.composer textarea')); };
  window.__warn = () => { const p = document.createElement('span'); p.style.color = 'var(--warn)'; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  window.__folder = folder;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: a project', !!(add && add.project), JSON.stringify(add).slice(0, 160)));
  window.__newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a22-motion'));
  window.__phead = () => T.qa('.pgroup .phead').find(h => h.textContent.includes('work-a22-motion'));
  await T.until(window.__newIn, 8000); T.click(window.__newIn());
  await T.sleep(1200);
  out.push(T.ok('nothing moves while no prompt runs', window.__loops().length === 0, window.__loops().map(a => a.animationName).join()));
  out.push(T.health('setup'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Thinking, then writing, in the first row (before zot's first finished message).
  await window.__send('Think, then write [think:4000] [stream:5000:tick]');
  const mark = await T.until(() => T.q('.amsg[data-run="thinking"] > .thinking .zm'), 6000);
  out.push(T.ok('a new run lights its Z once (ignite)', !!window.__anim(mark, 'zc-ignite'), mark ? mark.getAnimations().map(a => a.animationName).join() : 'no mark'));
  out.push(T.ok('a new run: one wave of light leaves the Send button, and the message flies up hot', window.__named('zc-wave').length === 1 && window.__named('zc-fly').length === 1 && window.__named('zc-cool').length === 1, window.__named('zc-wave', 'zc-fly', 'zc-cool').join()));
  const laps = T.qa('.composer .za-lap > i').map(i => window.__anim(i, 'zc-lap'));
  out.push(T.ok('the light runs around the message box: tail, body and head on its edge, two glows behind it', laps.length === 5 && laps.every(a => a && a.playState === 'running'), String(laps.length)));
  out.push(T.ok('light rises behind the chat', T.qa('.center > .za-air.on > i').length === 3 && window.__named('zc-air1', 'zc-air2', 'zc-air3').length === 3));
  const cen = T.q('.center'), z = (s) => getComputedStyle(T.q(s)).pointerEvents;
  out.push(T.ok('the light never takes a click and never leaves the chat column', getComputedStyle(cen).overflowX === 'clip' && ['.za-air', '.za-edge', '.za-spill', '.za-wave'].every(s => z(s) === 'none') && T.qa('.za, .za-air').every(e => e.getAttribute('aria-hidden') === 'true')));
  await window.__frame();
  await T.sleep(700);
  const spark = window.__anim(T.q('.amsg > .thinking .zm > i'), 'zc-glint');
  const light = window.__anim(T.q('.amsg > .thinking .work-sum .zs-lit'), 'zc-pass');
  out.push(T.ok('thinking: the light crosses the Z and passes through the words', !!spark && !!light && spark.playState === 'running' && light.playState === 'running'));
  out.push(T.ok('the Z and the words are one pulse', !!spark && !!light && window.__inStep(spark, light, 150), `${window.__phase(spark)} / ${window.__phase(light)}`));
  const chipEl = T.q('.live-chip'), chip = window.__anim(T.q('.live-chip > .zm > i'), 'zc-spark');
  out.push(T.ok('the header chip is shown and fires in the same pulse', !!chipEl && getComputedStyle(chipEl).display !== 'none' && !!chip && window.__inStep(spark, chip, 150), chip ? `${window.__phase(spark)} / ${window.__phase(chip)}` : 'no chip spark'));
  const still = window.__anim(T.q('.amsg > .thinking .zs-lit > span'), 'zc-stay');
  out.push(T.ok('the lit letters stand still: window and copy move exactly against each other', !!light && !!still && Math.abs(window.__phase(light) - window.__phase(still)) < 1, light && still ? `${window.__phase(light)} / ${window.__phase(still)}` : ''));
  out.push(T.ok('the status is in the page once (the lit copy is drawn by CSS)', /^Thinking… · \d+s$/.test(T.q('.amsg > .thinking .work-sum').textContent.trim()), T.q('.amsg > .thinking .work-sum').textContent));
  // typing the next message: the light around the box steps back, and comes back when the box is empty
  const box = T.q('.composer textarea');
  T.type(box, 'next'); await window.__frame(); await T.sleep(700); await window.__frame();
  const dim = Number(getComputedStyle(T.q('.za-edge')).opacity);
  T.type(box, ''); await window.__frame(); await T.sleep(700); await window.__frame();
  out.push(T.ok('while the person types the next message the light steps back', Math.abs(dim - 0.3) < 0.02 && Number(getComputedStyle(T.q('.za-edge')).opacity) === 1, `${dim} / ${getComputedStyle(T.q('.za-edge')).opacity}`));
  const node = T.q('.node.on .node-st .zm');
  out.push(T.ok('the open chat in the sidebar shows a still Z', !!node && node.classList.contains('still') && node.querySelector('i').getAnimations().length === 0));
  out.push(T.ok('only transform and opacity move', window.__badProps().length === 0, window.__badProps().join()));
  await T.until(() => T.q('.amsg[data-run="writing"] .prose.live > p:last-child'), 8000);
  let most = [0, 0, 0, 0, 0, 0], colours = 0, clean = true;
  for (let i = 0; i < 12; i++) {
    await window.__frame();
    const k = window.__ink(); most = most.map((v, j) => Math.max(v, k[j])); colours = Math.max(colours, k.filter(Boolean).length);
    const pr = T.q('.amsg[data-run="writing"] .prose.live'); if (pr && pr.querySelector('span')) clean = false;
  }
  out.push(T.ok('writing: new words arrive hot and cool down through every colour', most.slice(1).every(v => v > 0) && colours >= 4, most.join() + ' at once ' + colours));
  out.push(T.ok('the hot words are only painted: the HTML of the answer has nothing added', clean));
  const para = T.q('.amsg[data-run="writing"] .prose.live > p:last-child');
  out.push(T.ok('writing: no caret next to the hot words', !!para && getComputedStyle(para, '::after').content === 'none'));
  await T.until(() => !T.q('.send.stop'), 15000);
  out.push(T.ok('a clean end: the edge flashes once and the light fades', !!T.q('.za.done > .za-done') && !!T.q('.za-air.done') && window.__named('zc-done').length === 1, T.qa('.za, .za-air').map(e => e.className).join('|')));
  let ticks = 0; const count = () => { ticks++; requestAnimationFrame(count); }; requestAnimationFrame(count);
  for (let i = 0; i < 8; i++) { await window.__frame(); await T.sleep(150); }
  out.push(T.ok('a second later every word has the colour of the text', window.__sumInk() === 0, window.__ink().join() + ' ticks ' + ticks));
  await T.sleep(600);
  out.push(T.ok('then the light is gone from the page', !T.q('.za, .za-air')));
  out.push(T.ok('after the run nothing loops', window.__loops().length === 0, window.__loops().map(a => a.animationName).join()));
  out.push(T.health('thinking and writing'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // A tool step after 1.8 s of thinking: the header chip mounted at the start, the work line's Z 1.8 s later. They
  // must still fire as one. Then the sidebar, a mark put back in the page, Pause, Resume, a beat and a clean finish.
  window.__reset();
  // the tool runs long enough for Pause and Resume; zot then stays a moment, so the finished step and the end are two moments
  await window.__send('Run a long tool [think:1800] [toolhang:12000] [linger:1500]');
  await T.until(() => T.q('.amsg > .thinking .zm'), 8000);
  await window.__frame();
  const lap0 = window.__anim(T.q('.za-edge .za-lap > i:last-child'), 'zc-lap');
  const ic = await T.until(() => T.q('.amsg[data-run="tool"] .work.live .work-ic .zm'), 8000);
  await window.__frame(); await T.sleep(300);
  const spark = window.__anim(ic && ic.querySelector('i'), 'zc-glint');
  const light = window.__anim(T.q('.work.live .work-sum .zs-lit'), 'zc-pass');
  const chipZ = T.q('.live-chip > .zm'), chip = window.__anim(chipZ && chipZ.querySelector('i'), 'zc-spark');
  out.push(T.ok('a tool step: the light crosses its Z and its words, in one pulse', !!spark && !!light && window.__inStep(spark, light, 150)));
  const gap = ic && chipZ ? window.__gap(window.__sync(ic), window.__sync(chipZ)) : NaN;
  out.push(T.ok('marks that mounted 1.8 s apart still fire as one', !!chip && !!spark && window.__inStep(spark, chip, 150) && gap >= 400, `gap ${gap} ms, ${window.__phase(spark)} / ${window.__phase(chip)}`));
  out.push(T.ok('the hand-over from the first row does not light the Z again', !!ic && !window.__anim(ic, 'zc-ignite')));
  // the sidebar: with its project folded, the project row's Z is the only sign of the run there, so it sparks in step
  T.click(window.__phead());
  const row = await T.until(() => T.q('.pgroup .phead .zm:not(.still)'), 4000);
  await window.__frame();
  const rs = window.__anim(row && row.querySelector('i'), 'zc-spark');
  out.push(T.ok('a folded project row sparks in the same pulse', !!rs && window.__inStep(rs, spark, 150), rs ? `${window.__phase(rs)} / ${window.__phase(spark)}` : 'no row spark'));
  // put the row's Z back in the page at the moment its old delay would be half a pulse off; it must find the pulse again
  const sync0 = row ? window.__sync(row) : 0;
  await T.until(() => { const d = (((performance.now() + sync0) % 3000) + 3000) % 3000; return d > 1200 && d < 1600; }, 5000);
  if (row) row.parentNode.insertBefore(row, row.nextSibling);
  await window.__frame();
  const rs2 = window.__anim(row && row.querySelector('i'), 'zc-spark'), ws2 = window.__anim(ic && ic.querySelector('i'), 'zc-glint');
  out.push(T.ok('a mark put back in the page takes its place in the pulse again', !!rs2 && !!ws2 && rs2 !== rs && window.__inStep(rs2, ws2, 150) && window.__sync(row) !== sync0, rs2 && ws2 ? `${window.__phase(rs2)} / ${window.__phase(ws2)}, sync ${sync0} -> ${window.__sync(row)}` : 'no spark'));
  T.click(T.q('.work.live .work-h'));
  const tile = await T.until(() => T.q('.step.running .step-ic > .zm.still'), 3000);
  const tf = tile ? getComputedStyle(tile.parentElement).transform : '';
  out.push(T.ok('a running step shows a still Z in a drawn-in tile', !!tile && tile.querySelector('i').getAnimations().length === 0 && /matrix\(0\.88/.test(tf), tf));
  T.click(T.q('.send.pause'));
  await T.until(() => T.q('.send.pause.on') && T.q('.amsg[data-run="paused"]') && T.q('.pgroup .phead .zm.paused'), 8000);
  await window.__frame(); await T.sleep(700); await window.__frame();
  const turn = T.q('.amsg[data-run="paused"]'), comp = T.q('.composer'), side = T.q('.side'), air = T.q('.za-air');
  const moving = document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.target && [turn, comp, side, air].some(x => x && x.contains(a.effect.target)));
  out.push(T.ok('paused: nothing of that chat moves, in the chat or the sidebar', moving.length === 0 && !!T.q('.pgroup .phead .zm.paused'), moving.map(a => (a.animationName || a.transitionProperty) + ' on ' + a.effect.target.className).join()));
  const lapEl = T.q('.za-edge .za-lap > i:last-child'), lap1 = window.__anim(lapEl, 'zc-lap'), at1 = lap1 ? lap1.currentTime : NaN;
  await T.sleep(400);
  out.push(T.ok('paused: the light stops where it is, in amber', !!lap1 && lap1 === lap0 && lap1.playState === 'paused' && lap1.currentTime === at1 && at1 > 1000 && !!T.q('.za.paused') && !!T.q('.za-air.paused') && getComputedStyle(lapEl).getPropertyValue('--zl-m') === getComputedStyle(document.documentElement).getPropertyValue('--warn'), `${at1} ${lap1 && lap1.playState} same=${lap1 === lap0}`));
  const warn = window.__warn();
  const pz = T.q('.amsg[data-run="paused"] .work-ic .zm.paused'), prow = T.q('.pgroup .phead .zm.paused');
  out.push(T.ok('paused: the Z turns amber, like the Paused chip, in the chat and on the project row', !!pz && !!prow && getComputedStyle(pz, '::before').backgroundColor === warn && getComputedStyle(prow, '::before').backgroundColor === warn, pz ? getComputedStyle(pz, '::before').backgroundColor + ' vs ' + warn : 'no paused mark'));
  out.push(T.ok('paused: no light passes through the words', !!turn && !turn.querySelector('.zs-lit')));
  T.click(T.q('.send.pause'));
  const re = await T.until(() => !T.q('.send.pause.on') && T.q('.work.live .work-ic .zm:not(.paused)'), 8000);
  out.push(T.ok('Resume: the Z lights up again', !!re && re.classList.contains('relit') && !!window.__anim(re, 'zc-ignite')));
  await T.until(() => T.q('.pgroup .phead .zm:not(.paused)'), 8000);
  await window.__frame(); await T.sleep(300);
  const lap2 = window.__anim(T.q('.za-edge .za-lap > i:last-child'), 'zc-lap');
  out.push(T.ok('Resume: the light goes on from where it stopped', !!lap2 && lap2 === lap1 && lap2.playState === 'running' && lap2.currentTime > at1 && lap2.currentTime < at1 + 2500, `${at1} -> ${lap2 && lap2.currentTime}`));
  const s2 = window.__anim(re && re.querySelector('i'), 'zc-glint'), l2 = window.__anim(T.q('.work.live .work-sum .zs-lit'), 'zc-pass');
  const c2 = window.__anim(T.q('.live-chip > .zm > i'), 'zc-spark'), r2 = window.__anim(T.q('.pgroup .phead .zm:not(.paused) > i'), 'zc-spark');
  out.push(T.ok('after Resume every mark is back in the one pulse', !!s2 && !!l2 && !!c2 && !!r2 && window.__inStep(s2, l2, 150) && window.__inStep(s2, c2, 150) && window.__inStep(s2, r2, 150)));
  out.push(T.ok('Resume: the header chip does not light up as if a new run started', !T.q('.live-chip.fresh') && !window.__anim(T.q('.live-chip > .zm'), 'zc-ignite')));
  T.click(window.__phead());
  await T.until(() => T.q('.pgroup .phead .zm.still'), 4000);
  await T.until(() => !T.q('.send.stop'), 20000);
  await T.sleep(300);
  out.push(T.ok('a finished step lights the Z once and sends out one ring', window.__seen.beat.filter(b => /^ok:zc-beat:1$/.test(b)).length === 1 && window.__seen.beat.filter(b => /^ok:zc-ring:1$/.test(b)).length === 1, JSON.stringify(window.__seen.beat)));
  const fin = window.__seen.finish.join(' | ');
  out.push(T.ok('a clean finish: the line under the summary draws across and fades', window.__seen.finish.length === 1 && /sum::after:opacity,sum::after:transform/.test(fin), fin));
  out.push(T.ok('a clean finish: the check lands with a small spring', /work-ic:transform/.test(fin), fin));
  out.push(T.ok('only transform and opacity move', window.__badProps().length === 0, window.__badProps().join()));
  await window.__frame(); await T.sleep(1600); await window.__frame();
  out.push(T.ok('1.6 s later all of it has settled', window.__settle().length === 0 && window.__loops().length === 0 && !T.q('.za, .za-air'), window.__settle().length + ' ' + window.__loops().map(a => a.animationName).join() + ' ' + T.qa('.za, .za-air').map(e => e.className).join('|')));
  out.push(T.health('tool, pause, finish'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Stop: the line does not draw. Failure: no line and no spring. Each end is seen once, so the checks are not empty.
  window.__reset();
  await window.__send('Stop me [toolhang:8000]');
  await T.until(() => T.q('.amsg[data-run="tool"] .work.live'), 8000);
  await T.sleep(500);
  T.click(T.q('.send.stop'));
  await T.until(() => !T.q('.send.stop'), 10000);
  const stopEnd = window.__seen.finish.slice();
  out.push(T.ok('a stop only fades the light: no flash', T.qa('.za.cut, .za-air.cut').length === 2 && !T.q('.za-done'), T.qa('.za, .za-air').map(e => e.className).join('|')));
  out.push(T.ok('a stop draws no settle line', stopEnd.length === 1 && !/sum::after:opacity/.test(stopEnd[0]), JSON.stringify(stopEnd)));
  await T.sleep(1600);
  window.__reset();
  await window.__send('Fail after a tool [toolhang:1500] [crash]');
  await T.until(() => T.q('.send.stop'), 6000);
  await T.until(() => !T.q('.send.stop'), 15000);
  const failed = !!T.q('.thread.failed');
  out.push(T.ok('a failure only fades the light: no flash', T.qa('.za.cut, .za-air.cut').length === 2 && !T.q('.za-done'), T.qa('.za, .za-air').map(e => e.className).join('|')));
  out.push(T.ok('a failed run settles quietly: no line, no spring', failed && window.__seen.finish.length === 1 && window.__seen.finish[0] === '', `failed=${failed} ${JSON.stringify(window.__seen.finish)}`));
  await T.sleep(1900);
  out.push(T.ok('nothing loops after a stop or a failure', window.__loops().length === 0));
  out.push(T.health('stop and failure'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // A step that fails: its beat is red, and the line under the summary is amber.
  window.__reset();
  await window.__send('Write a file and run a command [tools] [toolsgap:1500]');
  await T.until(() => T.q('.send.stop'), 6000);
  await T.until(() => !T.q('.send.stop'), 15000);
  await T.sleep(300);
  out.push(T.ok('a step that fails lights the Z in red, with a red ring', window.__seen.beat.some(b => /^bad:zc-beat:1$/.test(b)) && window.__seen.beat.some(b => /^bad:zc-ring:1$/.test(b)), JSON.stringify(window.__seen.beat)));
  const sum = T.qa('.work-sum').pop();
  const line = sum ? getComputedStyle(sum, '::after').backgroundColor : '';
  out.push(T.ok('after a step had a problem the settle line is amber', !!sum && /had a problem/.test(sum.textContent) && line === window.__warn() && window.__seen.finish.length === 1 && /sum::after:opacity/.test(window.__seen.finish[0]), `${line} vs ${window.__warn()} ${sum && sum.textContent}`));
  await window.__frame(); await T.sleep(1200);
  out.push(T.health('a failing step'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Another chat works in the background. Opening an older chat replays nothing of its end; opening the running chat
  // later does not light it up as if it had just started; when it finishes unseen, its unread dot lands once.
  window.__reset();
  const mainNode = T.q('.node.on');
  T.click(window.__newIn()); await T.sleep(1000);
  const t0 = Date.now();
  await window.__send('Work in the background [toolhang:7000] [linger:500]');
  await T.until(() => T.q('.work.live .work-ic .zm'), 8000);
  const bgNode = T.q('.node.on');
  T.click(mainNode);
  await T.until(() => T.q('.node.on') === mainNode, 4000);
  await window.__frame(); await T.sleep(400); await window.__frame();
  out.push(T.ok('opening an older chat replays no end and no beat', window.__seen.finish.length === 0 && window.__seen.beat.length === 0 && window.__named('zc-beat', 'zc-ring').length === 0, JSON.stringify(window.__seen)));
  out.push(T.ok('the light stays with the chat that works: none in the older chat, and no end of it', !T.q('.za, .za-air'), T.qa('.za, .za-air').map(e => e.className).join('|')));
  await T.until(() => Date.now() - t0 > 3200, 5000);
  T.click(bgNode);
  await T.until(() => T.q('.node.on') === bgNode && T.q('.work.live'), 4000);
  await window.__frame();
  out.push(T.ok('opening a chat that runs already does not light it up again', window.__named('zc-ignite', 'zc-wave', 'zc-rise', 'zc-fly', 'zc-cool', 'zc-roll').length === 0 && !T.q('.composer.fresh') && !!T.q('.za.on'), window.__named('zc-ignite', 'zc-wave', 'zc-rise', 'zc-fly', 'zc-cool', 'zc-roll').join()));
  T.click(mainNode);
  await T.until(() => T.q('.node.on') === mainNode, 4000);
  const dot = await T.until(() => T.q('.node-st > .dot-unread'), 20000);
  out.push(T.ok('the first answer of a new chat, finished unseen: its unread dot lands', !!dot && window.__seen.land.length === 1 && /zc-land/.test(window.__seen.land[0]), JSON.stringify(window.__seen.land)));
  await window.__frame(); await T.sleep(700); await window.__frame(); await T.sleep(200);
  out.push(T.ok('after landing the dot stays still (a row that moves does not land again)', !!T.q('.node-st > .dot-unread') && !T.q('.node-st > .dot-unread.landed')));
  out.push(T.health('background chat'));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Reduced motion: the look Windows shows with animation effects off (the motion block does not apply).
  window.__motion(false);
  await window.__send('Calm please [think:3000] [stream:2000:calm]');
  const mark = await T.until(() => T.q('.amsg > .thinking .zm'), 6000);
  await T.sleep(500);
  out.push(T.ok('reduced motion: nothing loops while zot works', window.__loops().length === 0, window.__loops().map(a => a.animationName).join()));
  out.push(T.ok('reduced motion: no zc animation at all, and the old spinners stand still', window.__ours().filter(a => a instanceof CSSAnimation).length === 0 && !document.getAnimations().some(a => a.animationName === 'spin')));
  const lights = T.qa('.za, .za-air, .zs-lit');
  out.push(T.ok('reduced motion: a still, solid Z and no light', !!mark && getComputedStyle(mark, '::before').opacity === '1' && lights.length === 3 && lights.every(e => getComputedStyle(e).display === 'none'), lights.map(e => getComputedStyle(e).display).join()));
  await T.until(() => T.q('.amsg[data-run="writing"] .prose.live > p:last-child'), 8000);
  await T.sleep(400);
  const p = T.q('.amsg[data-run="writing"] .prose.live > p:last-child');
  out.push(T.ok('reduced motion: no hot words, a still caret shows the place', window.__sumInk() === 0 && !!p && getComputedStyle(p, '::after').width === '2px', window.__ink().join()));
  await T.until(() => !T.q('.send.stop'), 10000);
  out.push(T.ok('reduced motion: the end draws nothing', window.__ours().length === 0));
  window.__motion(true);
  out.push(T.health('reduced motion'));
  return out.join('\n') + '\n' + T.sum();
})()
