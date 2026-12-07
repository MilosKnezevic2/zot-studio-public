// b3 G1: layout of the preview, the device board and the dev server popover: panel 340 px to full width, window
// 900x560 to 2560x1440, all 9 themes. No clipped controls, no sideways scroll, readable contrast of the key texts.
// Screenshots: tools\tests\out\b3-g1-*.png (reviewed by hand, see docs\test-reports\b3.md).
// Run: tools\tests\b3-bg.bat b3-g1-layout      Port 4874 (crafted).
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', true);
  return B.step('boot', async () => {
    localStorage.removeItem('zs.myDevices');
    const p = window.__craft = await B.project('craft', 4874, { path: '/d/' });
    await B.select(p);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4874 });
    B.ok('crafted server started', r.ok && !!(await B.waitReady(p.id, 20000)), r);
    await B.openPreview();
    await T.until(() => B.wv(), 8000);
    await T.until(() => T.qa('.problems .pb-row').length >= 7, 40000);
    window.__check = (label) => {
      const bad = B.unusable();
      B.ok(label + ': every preview control is on screen and clickable', bad.length === 0, bad);
      B.ok(label + ': no sideways scroll of the window', T.noHScroll(), T.over());
      return bad;
    };
  });
})()
// ---
(async () => B.step('panel width 340 to full', async () => {
  // the panel's resize handle, used with the keyboard: Home = 720, each arrow 16 px
  const handle = () => T.q('.side-panel > [role=separator]') || T.q('.side-panel .resizer');
  B.ok('the panel has a resize handle', !!handle(), T.q('.side-panel').firstElementChild && T.q('.side-panel').firstElementChild.className);
  const press = async (key, n) => { for (let i = 0; i < n; i++) { T.key(key, {}, handle()); await T.sleep(5); } await T.sleep(400); };
  await press('ArrowRight', 40); // as narrow as it goes
  const narrow = T.w('.side-panel');
  B.ok('narrowest panel: 340 px', narrow === 340, narrow);
  window.__check('panel 340');
  for (const steps of [10, 25, 60]) {
    await press('ArrowLeft', steps);
    const w = T.w('.side-panel');
    B.note(`panel ${w} px, chat ${T.w('.center')} px`);
    window.__check('panel ' + w);
    B.ok(`panel ${w}: the chat keeps at least 300 px`, T.w('.center') >= 299, [w, T.w('.center')]);
  }
  B.ok('the widest panel leaves exactly the chat minimum', T.w('.center') >= 299 && T.w('.center') <= 320, T.w('.center'));
  T.key('Home', {}, handle()); await T.sleep(400);
  B.ok('Home puts the panel back to 720', T.w('.side-panel') === 720, T.w('.side-panel'));
}))()
// ---
'size:900x560'
// ---
(async () => B.step('window 900x560', async () => { await T.sleep(600); window.__check('900x560'); B.ok('900x560: the page area of the preview is still at least 100 px high', T.h('.side-panel .frame-wrap') >= 100, T.h('.side-panel .frame-wrap')); }))()
// ---
'shot:tools/tests/out/b3-g1-900.png'
// ---
(async () => { await B.openPop(); await T.sleep(300); return B.step('dev popover at 900x560', async () => {
  const pop = T.q('.devp');
  const r = pop.getBoundingClientRect();
  B.ok('the dev server popover fits in the 900x560 window', r.top >= 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, [r.top, r.bottom, innerHeight]);
  const btns = [B.stopBtn(), B.restartBtn(), B.portIn(), T.q('.devp .devp-h .ibtn')];
  B.ok('its buttons and fields can be reached (scrolled into view inside the popover if needed)', btns.every(b => { if (!b) return false; b.scrollIntoView({ block: 'nearest' }); return B.usable(b); }), btns.map(b => !!b && B.usable(b)));
}); })()
// ---
'shot:tools/tests/out/b3-g1-pop-900.png'
// ---
(async () => { await B.closePop(); return 'size:2560x1440'; })()
// ---
(async () => B.step('window 2560x1440', async () => { await T.sleep(600); window.__check('2560x1440'); }))()
// ---
'size:1280x800'
// ---
(async () => B.step('window 1280x800', async () => { await T.sleep(600); window.__check('1280x800'); }))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'graphite'); return 'reload'; })()
// ---
(async () => B.themeStep('graphite'))()
// ---
'shot:tools/tests/out/b3-g1-graphite.png'
// ---
(async () => { localStorage.setItem('zs.themeId', 'midnight'); return 'reload'; })()
// ---
(async () => B.themeStep('midnight'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'ember'); return 'reload'; })()
// ---
(async () => B.themeStep('ember'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'aurora'); return 'reload'; })()
// ---
(async () => B.themeStep('aurora'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'deepsea'); return 'reload'; })()
// ---
(async () => B.themeStep('deepsea'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'mono'); return 'reload'; })()
// ---
(async () => B.themeStep('mono'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'paper'); return 'reload'; })()
// ---
(async () => B.themeStep('paper'))()
// ---
'shot:tools/tests/out/b3-g1-paper.png'
// ---
(async () => { await B.openPop(); await T.sleep(400); return 'shot:tools/tests/out/b3-g1-pop-paper.png'; })()
// ---
(async () => { await B.closePop(); T.click(T.tab('Devices')); await T.until(() => T.qa('.board webview').length === 6, 8000); const m = await T.until(() => (/devices (fit|overflow)/.test(T.q('.board-h').textContent) ? 1 : 0), 30000); window.__boardMeasured = !!m; return 'shot:tools/tests/out/b3-g1-board-paper.png'; })()
// ---
(async () => B.step('board, light theme', async () => { B.ok('the board measured all six devices (header says fit or overflow)', window.__boardMeasured, T.q('.board-h').textContent); }))()
// ---
(async () => { T.click(T.tab('Devices')); localStorage.setItem('zs.themeId', 'sky'); return 'reload'; })()
// ---
(async () => B.themeStep('sky'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'sand'); return 'reload'; })()
// ---
(async () => B.themeStep('sand'))()
// ---
(async () => { localStorage.setItem('zs.themeId', 'graphite'); return 'reload'; })()
// ---
(async () => B.themeStep('graphite'))()
// ---
(async () => { T.click(T.tab('Devices')); await T.until(() => T.qa('.board webview').length === 6, 8000); const m = await T.until(() => (/devices (fit|overflow)/.test(T.q('.board-h').textContent) ? 1 : 0), 30000); window.__boardMeasured = !!m; return 'shot:tools/tests/out/b3-g1-board-dark.png'; })()
// ---
(async () => B.step('board, dark theme', async () => { B.ok('the board measured all six devices (header says fit or overflow)', window.__boardMeasured, T.q('.board-h').textContent); }))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
