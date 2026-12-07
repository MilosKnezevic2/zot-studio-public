// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000);
  // A project with a few chats to play with.
  T.click(T.q('.side-btn.icon')); await T.until(() => T.q('.modal'));
  T.click(T.text('.modal .btn', 'Choose')); await T.until(() => (T.q('.modal .path-row input') || {}).value);
  T.click(T.qa('.modal .opt')[0]); await T.sleep(150);
  T.click(T.text('.modal .btn.primary', 'Create project'));
  await T.until(() => !T.q('.modal') && T.q('.pgroup.cur'), 15000);
  const ta = T.q('.composer textarea'); T.type(ta, 'seed chat [tools]'); await T.sleep(80); T.key('Enter', {}, ta);
  await T.until(() => T.qa('.amsg').some(a => /Fake answer/.test(a.textContent)) && !T.q('.send.stop'), 15000);
  return T.health('monkey setup');
})()
// ---
(async () => {
  // Random but repeatable clicking, typing and key presses over the whole window. Dangerous buttons are allowed:
  // everything lives in a throwaway profile and folder.
  const out = [];
  for (const seed of [11, 29, 53]) {
    const rnd = T.rng(seed);
    let acts = 0, last = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 9000) {
      const els = T.qa('button, [role=button], input, textarea, select, .node, .phead, .fl-i, .mi').filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled; });
      if (!els.length) break;
      const el = els[Math.floor(rnd() * els.length)];
      const roll = rnd();
      last = (el.className && String(el.className).slice(0, 30)) + ':' + (el.textContent || '').trim().slice(0, 20);
      try {
        if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.type !== 'checkbox' && !el.readOnly) { T.type(el, ['', 'a', '   ', 'x'.repeat(300), '../..\\x', '<b>hi</b>', '--force', '99999', 'ünï çødé'][Math.floor(rnd() * 9)]); if (roll < 0.3) T.key('Enter', {}, el); }
        else if (roll < 0.08) T.key('Escape', {}, document.activeElement || document.body);
        else if (roll < 0.12) T.key(['k', 'b', 'n'][Math.floor(rnd() * 3)], { ctrlKey: true }, window);
        else el.click();
      } catch (e) { out.push('FAIL monkey threw ' + e.message + ' at ' + last); T.n++; T.fails++; }
      acts++;
      await T.sleep(25);
      if (T.q('.crash')) break;
    }
    out.push(T.ok(`monkey seed ${seed}: ${acts} actions, no crash`, !T.q('.crash') && (window.__zsErrors || 0) === 0, 'last=' + last + ' crash=' + ((T.q('.crash') || {}).textContent || '').slice(0, 200)));
    // back to a known state
    for (let i = 0; i < 6; i++) { T.key('Escape', {}, document.activeElement || document.body); await T.sleep(80); }
    const x = T.q('.scrim'); if (x) x.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await T.sleep(300);
  }
  await T.sleep(1500);
  const runs = await window.zot.invoke('run:list', {});
  for (const r of runs.runs || []) await window.zot.invoke('run:stop', { runId: r.runId });
  out.push(T.ok('app still answers after the monkeys', (await window.zot.invoke('app:info', {})).ok));
  out.push(T.ok('sidebar still there', !!T.q('.side') || !!T.q('.hdr')));
  return out.join('\n') + '\n' + T.sum();
})()
