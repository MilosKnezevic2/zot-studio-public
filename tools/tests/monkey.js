(async () => {
  // Random user: clicks anything visible, types junk, presses keys, drags dividers. Seeded, so a failure can be replayed.
  const SEED = __SEED__, STEPS = __STEPS__;
  const rnd = T.rng(SEED);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const junk = ['', ' ', 'a', '0', '-1', '99999999999', 'ž€😀', '<b>x</b>', '../../etc', 'x'.repeat(300), 'DELETE', 'sk-' + 'k'.repeat(30), 'http://localhost:1', "'; drop table--", '\n\n\n'];
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== 'hidden'; };
  const trail = [];
  const fails = [];
  let acts = 0;
  const check = (i) => {
    const crash = T.qa('.crash').length, errs = window.__zsErrors || 0, root = T.q('#root').children.length;
    const hs = !T.noHScroll();
    if (crash || errs || !root || hs) { fails.push(`step ${i}: crash=${crash} errors=${errs} root=${root} hscroll=${hs ? T.over() : ''} :: last=${trail.slice(-8).join(' > ')}`); return false; }
    return true;
  };
  for (let i = 0; i < STEPS; i++) {
    const roll = rnd();
    try {
      // Prefer whatever is on top (dialog, menu), like a person would.
      const scope = T.q('.zs-dlg') || (rnd() < 0.7 ? (T.q('.pop') || T.q('.modal') || T.q('.palette') || T.q('.zs-win')) : null) || document.body;
      if (roll < 0.74) {
        const els = T.qa('button:not(:disabled), [role="button"], select', scope).filter(visible);
        if (els.length) { const e = pick(els); trail.push((e.getAttribute('title') || e.getAttribute('aria-label') || e.textContent || e.className || '').trim().slice(0, 26) || e.tagName); if (e.tagName === 'SELECT') { e.selectedIndex = Math.floor(rnd() * e.options.length); e.dispatchEvent(new Event('change', { bubbles: true })); } else e.click(); acts++; }
      } else if (roll < 0.86) {
        const els = T.qa('input:not(:disabled):not([type="hidden"]), textarea:not(:disabled)', scope).filter(visible);
        if (els.length) { const e = pick(els); const v = pick(junk); trail.push('type:' + v.slice(0, 10)); T.type(e, e.type === 'number' ? pick(['', '0', '-5', '1e9', '393', '9'.repeat(12)]) : v); if (rnd() < 0.4) e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); acts++; }
      } else if (roll < 0.93) {
        const k = pick(['Escape', 'Escape', 'Enter', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Tab', 'k', 'b', 'n']);
        const mod = ['k', 'b', 'n'].includes(k);
        trail.push('key:' + (mod ? 'Ctrl+' : '') + k);
        (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: mod, bubbles: true, cancelable: true })); acts++;
      } else {
        const hs = T.qa('.rz, .frame-handle, .wtrack').filter(visible);
        if (hs.length) { const h = pick(hs); trail.push('drag:' + h.className.slice(0, 14)); await T.drag(h, Math.round((rnd() - 0.5) * 900), Math.round((rnd() - 0.5) * 700), 3); acts++; }
      }
    } catch (e) { fails.push(`step ${i}: test threw ${e.message} :: last=${trail.slice(-5).join(' > ')}`); }
    await T.sleep(rnd() < 0.15 ? 90 : 14);
    if (i % 20 === 19 && !check(i)) { // contain and continue so one failure does not hide the next
      window.__zsErrors = 0;
      T.qa('.crash .btn').slice(0, 1).forEach(b => b.click());
      await T.sleep(60);
    }
    if (fails.length > 6) break;
  }
  await T.sleep(600);
  check('end');
  // The app must still be operable after the storm.
  for (let g = 0; g < 8 && (T.q('.zs-dlg') || T.q('.pop') || T.q('.modal') || T.q('.palette') || T.q('.zs-win') || T.q('.md-lightbox, [class*="lightbox"]')); g++) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); const x = T.q('.zs-dlg .ibtn, button[aria-label="Close settings"], .modal .btn'); if (x) x.click(); await T.sleep(120); }
  const alive = !!T.q('.main') && !!T.q('.sbar, .hdr');
  const stuck = document.body.classList.contains('resizing') || document.body.classList.contains('resizing-y');
  const leaked = T.qa('body > div[aria-hidden="true"] iframe').length;
  return [
    T.ok(`monkey seed ${SEED}: ${acts} random actions, no crash, no error, no overflow`, fails.length === 0, fails.slice(0, 4).join('\n      ')),
    T.ok(`monkey seed ${SEED}: app still operable afterwards`, alive && !stuck && leaked <= 1, `alive=${alive} stuckCursor=${stuck} hiddenFrames=${leaked}`),
    T.sum(),
  ].join('\n');
})()
// ---
'shot:tools/tests/out/s-monkey-__SEED__.png'
