// b3 C1: the device board ("Devices" tab) and the device manager. One webview per device at its true size, badges
// that match the real overflow of each width, 0 / 1 / 6 / 24 devices, the cap of 8 loaded webviews with "Load", the
// shared address field and page picker, a click opens the device in the preview. Device manager: add, remove, custom
// sizes (every field), the 24 cap, cannot save empty, persists across a reload.
// Run: tools\tests\b3-bg.bat b3-c1-board     Port 4872 (craft variant 0 only; 4873-4878 are opened by craft but unused).
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false);
  return B.step('boot', async () => {
    localStorage.removeItem('zs.myDevices');
    const p = window.__craft = await B.project('craft', 4872, { path: '/bk' });
    await B.select(p);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4872 });
    B.ok('crafted server started', r.ok && !!(await B.waitReady(p.id, 20000)), r);
    window.__openBoard = async () => { if (!T.q('.board')) T.click(T.tab('Devices')); return T.until(() => T.q('.board'), 5000); };
    window.__frames = () => T.qa('.board .bframe');
    window.__wvs = () => T.qa('.board .bframe webview');
    window.__badge = (f) => { const h = T.q('.bframe-h', f); if (T.q('.ovf.bad', h)) return T.q('.ovf.bad', h).textContent.trim(); if (T.q('.ok', h)) return 'ok'; if (T.q('.bad-t', h)) return 'failed'; return ''; };
    window.__setDevices = (list) => { localStorage.setItem('zs.myDevices', JSON.stringify(list)); };
  });
})()
// ---
(async () => B.step('six default devices on /bk', async () => {
  const b = await window.__openBoard();
  B.ok('the board opens', !!b);
  await T.until(() => window.__wvs().length === 6, 8000);
  const fr = window.__frames();
  B.ok('six frames, one webview each (the default set)', fr.length === 6 && window.__wvs().length === 6, fr.length);
  B.ok('in the order and widths of the default set', fr.map(f => T.q('.bf-w', f).textContent).join() === '360,393,430,820,1366,1920', fr.map(f => T.q('.bf-w', f).textContent));
  // each webview really has its device width inside
  const widths = [];
  for (const w of window.__wvs()) widths.push(await B.waitJs('innerWidth', v => typeof v === 'number', 15000, w));
  B.ok('each page sees exactly its device width', widths.join() === '360,393,430,820,1366,1920', widths);
  const heights = [];
  for (const w of window.__wvs()) heights.push(await B.js('innerHeight', w));
  B.ok('and its device height', heights.join() === '780,852,932,1180,768,1080', heights);
  // /bk: overflows by 50 below 400 (calc(100% + 50px)), by 30 from 600 to 799, fits otherwise
  await T.until(() => window.__frames().every(f => window.__badge(f)), 15000);
  const got = window.__frames().map(window.__badge);
  B.ok('badges: +50px on 360 and 393, fits on 430, 820, 1366, 1920', got.join() === '+50px,+50px,ok,ok,ok,ok', got);
  B.ok('the frames that overflow are marked red', window.__frames().map(f => f.classList.contains('bad')).join() === 'true,true,false,false,false,false');
  const head = T.q('.board .board-h').textContent;
  B.ok('the header says 2 of 6 devices overflow and offers Ask zot to fix', /2 of 6 devices overflow/.test(head) && !!B.btn('Ask zot to fix', T.q('.board-h')), head);
  T.click(B.btn('Ask zot to fix', T.q('.board-h'))); await T.sleep(300);
  const ta = T.q('.composer textarea');
  B.ok('Ask zot to fix fills the message box with the devices and amounts, nothing is sent', !!ta && /On \/bk the page scrolls sideways on 2 devices/.test(ta.value) && /Galaxy S24 \(360 px wide\): 50 px too wide/.test(ta.value) && !T.q('.send.stop'), ta && ta.value.slice(0, 200));
  T.type(ta, '');
  await window.__openBoard();
  // all frames fit into the board horizontally (scaled), nothing sideways
  const row = T.q('.board-frames');
  B.ok('the frames are scaled to fit the board, no sideways scroll of the window', T.noHScroll(), T.over());
  window.__boardRow = row && row.scrollWidth <= row.clientWidth + 2;
}))()
// ---
'shot:tools/tests/out/b3-c1-board.png'
// ---
(async () => B.step('address field and page picker', async () => {
  await window.__openBoard();
  const inp = T.q('.board .pvx-path input');
  T.type(inp, '/ov/0'); T.key('Enter', {}, inp); await T.sleep(300);
  const titles = [];
  for (const w of window.__wvs()) titles.push(await B.waitJs('document.title', v => v === 'Overflow 0', 10000, w));
  B.ok('a typed path loads in every device', titles.every(t => t === 'Overflow 0'), titles);
  await T.until(() => window.__frames().every(f => window.__badge(f) === 'ok'), 12000);
  B.ok('all six fit on /ov/0, and the header says so', window.__frames().every(f => window.__badge(f) === 'ok') && /All 6 devices fit/.test(T.q('.board-h').textContent), [window.__frames().map(window.__badge), T.q('.board-h').textContent]);
  // a full address of another site is not followed
  T.type(inp, 'http://127.0.0.1:4872/ok'); T.key('Enter', {}, inp); await T.sleep(800);
  B.ok('an address of another origin is not taken', inp.value === '/ov/0' && (await B.js('location.pathname', window.__wvs()[0])) === '/ov/0', inp.value);
  // the same origin as a full address is reduced to its path
  T.type(inp, 'http://localhost:4872/ov/37'); T.key('Enter', {}, inp); await T.sleep(300);
  B.ok('a full address of this site becomes its path', inp.value === '/ov/37' && (await B.waitJs('location.pathname', v => v === '/ov/37', 8000, window.__wvs()[5])) === '/ov/37', inp.value);
  await T.until(() => window.__frames().every(f => /\+37px/.test(window.__badge(f))), 12000);
  B.ok('/ov/37 overflows by 37 on every device, wide ones too', window.__frames().every(f => window.__badge(f) === '+37px'), window.__frames().map(window.__badge));
  // Escape restores the field
  inp.focus(); T.type(inp, '/something'); await T.sleep(100); T.key('Escape', {}, inp); await T.sleep(300);
  B.ok('Escape in the address field only puts the field back; the board stays open', !!T.q('.board') && T.q('.board .pvx-path input').value === '/ov/37' && (await B.js('location.pathname', window.__wvs()[0])) === '/ov/37', T.q('.board') ? T.q('.board .pvx-path input').value : 'the board was closed');
  // the page is remembered for the preview of the project
  B.ok('the board path is the project\'s preview path too', JSON.parse(localStorage.getItem('zs.previewPath.' + window.__craft.id) || '""') === '/ov/37');
}))()
// ---
(async () => B.step('a click opens the device in the preview', async () => {
  await window.__openBoard();
  const f = window.__frames()[2]; // 430
  T.click(f);
  const pv = await T.until(() => T.q('.side-panel .pv-body'), 5000);
  B.ok('the preview opens', !!pv && !T.q('.board'));
  B.ok('at the width of that device', B.widthIn().value === '430' && (await B.waitJs('innerWidth', v => v === 430, 8000)) === 430, B.widthIn().value);
  B.ok('on the same page', (await B.waitJs('location.pathname', v => v === '/ov/37', 8000)) === '/ov/37' && B.addrVal() === '/ov/37', B.addrVal());
  // keyboard: Enter on a focused frame does the same
  await window.__openBoard();
  const f2 = window.__frames()[0];
  f2.focus(); T.key('Enter', {}, f2); await T.sleep(400);
  B.ok('Enter on a focused frame opens it too', !T.q('.board') && B.widthIn().value === '360', B.widthIn().value);
}))()
// ---
(async () => { window.__setDevices([{ id: 'iphone-15', name: 'iPhone 15 / 16', w: 393, h: 852, kind: 'phone' }]); return 'reload'; })()
// ---
(async () => B.step('one device', async () => {
  await B.boot();
  await B.select(window.__craft || (window.__craft = await B.project('craft', 4872)));
  window.__openBoard = async () => { if (!T.q('.board')) T.click(T.tab('Devices')); return T.until(() => T.q('.board'), 5000); };
  window.__frames = () => T.qa('.board .bframe');
  window.__wvs = () => T.qa('.board .bframe webview');
  await window.__openBoard();
  await T.until(() => window.__wvs().length === 1, 8000);
  B.ok('one device: one frame', window.__frames().length === 1 && window.__wvs().length === 1);
  B.ok('its page is 393 wide', (await B.waitJs('innerWidth', v => v === 393, 10000, window.__wvs()[0])) === 393);
  // 24 devices
  const lib = [360, 375, 390, 393, 412, 414, 430, 768, 1280, 1366, 1440, 1536, 1920, 344, 402, 440, 744, 800, 834, 1032, 640, 1024, 992, 1200];
  localStorage.setItem('zs.myDevices', JSON.stringify(lib.map((w, i) => ({ id: 'b3-' + i, name: 'B3 ' + w, w, h: 800, kind: w < 600 ? 'phone' : 'laptop' }))));
}))()
// ---
'reload'
// ---
(async () => B.step('24 devices', async () => {
  await B.boot();
  const p = window.__craft = await B.project('craft', 4872);
  await B.select(p);
  window.__openBoard = async () => { if (!T.q('.board')) T.click(T.tab('Devices')); return T.until(() => T.q('.board'), 5000); };
  window.__frames = () => T.qa('.board .bframe');
  window.__wvs = () => T.qa('.board .bframe webview');
  await window.__openBoard();
  await T.until(() => window.__frames().length === 24, 8000);
  await T.sleep(1500);
  B.ok('24 frames, but only 8 webviews (memory cap)', window.__frames().length === 24 && window.__wvs().length === 8, [window.__frames().length, window.__wvs().length]);
  const loadBtns = () => T.qa('.board .bframe .pvx-bload .btn').filter(b => /Load/.test(b.textContent));
  B.ok('the other 16 offer "Load"', loadBtns().length === 16, loadBtns().length);
  B.ok('the first 8 of the list are the loaded ones', window.__frames().slice(0, 8).every(f => !!T.q('webview', f)));
  // measuring of the 8
  await T.until(() => /loaded devices fit|loaded devices overflow|of 8 loaded/.test(T.q('.board-h').textContent), 30000);
  B.ok('the header speaks of the loaded devices only', /8 loaded devices|of 8 loaded devices/.test(T.q('.board-h').textContent), T.q('.board-h').textContent);
  // load the 20th: it gets a webview, the oldest loaded one gives its own up, still 8 in total
  const target = window.__frames()[19];
  T.click(T.q('.pvx-bload .btn', target)); await T.sleep(800);
  B.ok('Load gives that device a webview; still 8 in total', !!T.q('webview', target) && window.__wvs().length === 8, window.__wvs().length);
  B.ok('the first one gave its place up', !T.q('webview', window.__frames()[0]) && !!T.q('.pvx-bload .btn', window.__frames()[0]));
  B.ok('the loaded device (the 20th, 1032 px) shows its own width inside', (await B.waitJs('innerWidth', v => v === 1032, 10000, T.q('webview', target))) === 1032, await B.js('innerWidth', T.q('webview', target)));
  B.ok('clicking Load does not open the preview', !!T.q('.board'));
  // the window is not overloaded: app still answers quickly
  const t0 = Date.now(); await B.inv('app:info');
  B.ok('the app still answers at once with 8 pages open', Date.now() - t0 < 1500, Date.now() - t0);
  // zero devices: impossible through storage (falls back to the default set)
  localStorage.setItem('zs.myDevices', '[]');
}))()
// ---
'reload'
// ---
(async () => B.step('stored empty or broken device lists', async () => {
  await B.boot();
  const p = window.__craft = await B.project('craft', 4872);
  await B.select(p);
  window.__openBoard = async () => { if (!T.q('.board')) T.click(T.tab('Devices')); return T.until(() => T.q('.board'), 5000); };
  window.__frames = () => T.qa('.board .bframe');
  await window.__openBoard();
  await T.until(() => window.__frames().length > 0, 8000);
  B.ok('an empty stored list falls back to the six defaults', window.__frames().length === 6, window.__frames().length);
  localStorage.setItem('zs.myDevices', '{"broken": true');
}))()
// ---
'reload'
// ---
(async () => B.step('broken stored list', async () => {
  await B.boot();
  const p = window.__craft = await B.project('craft', 4872);
  await B.select(p);
  T.click(T.tab('Devices'));
  await T.until(() => T.qa('.board .bframe').length > 0, 8000);
  B.ok('a broken stored list falls back to the six defaults, no crash', T.qa('.board .bframe').length === 6 && !T.q('.crash'));
  localStorage.setItem('zs.myDevices', JSON.stringify([{ id: 'x', w: 'abc' }, { id: 'tiny', name: 'Tiny', w: 50, h: 50 }, { id: 'ok', name: 'OK one', w: 500, h: 99999 }, null, 7, { id: 'ok', name: 'dup', w: 600 }]));
}))()
// ---
'reload'
// ---
(async () => B.step('half-valid stored list', async () => {
  await B.boot();
  const p = window.__craft = await B.project('craft', 4872);
  await B.select(p);
  T.click(T.tab('Devices'));
  await T.until(() => T.qa('.board .bframe').length > 0, 8000);
  const fr = T.qa('.board .bframe');
  B.ok('only the valid device is kept (width 500, height repaired to 900), duplicates and junk dropped', fr.length === 1 && T.q('.bf-w', fr[0]).textContent === '500', fr.map(f => f.title));
  B.ok('its page is 500 x 900', (await B.waitJs('innerWidth + "x" + innerHeight', v => v === '500x900', 10000, T.q('.board webview'))) === '500x900');
  localStorage.removeItem('zs.myDevices');
}))()
// ---
'reload'
// ---
(async () => {
  await B.boot();
  const p = window.__craft = await B.project('craft', 4872);
  await B.select(p);
  T.click(T.tab('Devices'));
  await T.until(() => T.qa('.board .bframe').length === 6, 8000);
  return 'INFO back to the six defaults';
})()
// ---
(async () => B.step('device manager', async () => {
  // open it from the board
  T.click(B.btn('Devices', T.q('.board-h')));
  const m = await T.until(() => T.q('.modal .devmgr'), 4000);
  B.ok('the manager opens from the board', !!m);
  const mine = () => T.qa('.modal .devmine-row').map(r => T.q('.devrow-n', r).textContent + ':' + T.q('.devrow-s', r).textContent);
  B.ok('it lists the current (default) six', mine().length === 6 && mine()[0] === 'Galaxy S24:360', mine());
  // search
  const s = T.q('.modal .search-in input');
  T.type(s, '1366'); await T.sleep(150);
  B.ok('search by width', T.qa('.modal .devrow').every(r => /1366/.test(r.textContent)) && T.qa('.modal .devrow').length >= 2, T.qa('.modal .devrow').map(r => r.textContent.slice(0, 30)));
  T.type(s, 'pixel'); await T.sleep(150);
  B.ok('search by name, case-insensitive', T.qa('.modal .devrow').length === 1 && /Pixel 8/.test(T.qa('.modal .devrow')[0].textContent));
  T.click(T.qa('.modal .devrow')[0]); await T.sleep(100);
  B.ok('a click adds it to my devices', mine().includes('Pixel 8:412') && mine().length === 7, mine());
  T.click(T.qa('.modal .devrow')[0]); await T.sleep(100);
  B.ok('a second click removes it again', !mine().includes('Pixel 8:412') && mine().length === 6, mine());
  T.type(s, ''); await T.sleep(100);
  // remove from the right list
  T.click(T.q('.modal .devmine-row .ibtn')); await T.sleep(100);
  B.ok('the X on my list removes a device', mine().length === 5 && mine()[0] === 'iPhone 15 / 16:393', mine());
  // custom sizes: every field
  const ci = T.qa('.modal .custom-dev input');
  const add = T.q('.modal .custom-dev .btn');
  const setC = async (n, w, h) => { T.type(ci[0], n); T.type(ci[1], w); T.type(ci[2], h); await T.sleep(80); };
  await setC('', '', '');
  B.ok('custom: empty width cannot be added', add.disabled);
  await setC('x', '199', '');
  B.ok('custom: width 199 refused with a reason', add.disabled && /Width must be 200 to 4000 px/.test(T.q('.modal .pvx-hint').textContent), (T.q('.modal .pvx-hint') || {}).textContent);
  await setC('x', '4001', '');
  B.ok('custom: width 4001 refused', add.disabled);
  await setC('x', '12ab', '');
  B.ok('custom: letters are dropped while typing', ci[1].value === '12');
  await setC('x', '500', '150');
  B.ok('custom: height 150 refused with a reason', add.disabled && /Height must be 200 to 4000 px/.test(T.q('.modal .pvx-hint').textContent));
  await setC('', '777', '');
  B.ok('custom: width 777 without height is fine (height 900)', !add.disabled);
  T.click(add); await T.sleep(100);
  B.ok('added as "Custom 777", fields emptied', mine().includes('Custom 777:777') && ci[1].value === '' && ci[0].value === '', mine());
  await setC('<img src=x onerror=window.__pwn=1> ' + 'n'.repeat(60), '200', '4000');
  T.key('Enter', {}, ci[2]); await T.sleep(100);
  const last = T.qa('.modal .devmine-row').pop();
  B.ok('Enter adds too; a long name is cut to 40 characters and shown as text only', T.q('.devrow-n', last).textContent.length === 40 && !window.__pwn && !T.q('.modal .devmine-row img'), T.q('.devrow-n', last).textContent);
  // the cap of 24
  T.click(B.btn('Recommended set', T.q('.modal'))); await T.sleep(100);
  B.ok('"Recommended set" brings back the six', mine().length === 6, mine());
  const rows = T.qa('.modal .devrow').filter(r => !r.classList.contains('on'));
  for (const r of rows.slice(0, 18)) { T.click(r); await T.sleep(15); }
  await T.sleep(100);
  B.ok('24 devices: the list says full', mine().length === 24 && /\(full\)/.test(T.q('.modal .devmine .pop-h').textContent), mine().length);
  const off = T.qa('.modal .devrow').filter(r => !r.classList.contains('on'));
  B.ok('every other library row is disabled with a reason', off.length > 0 && off.every(r => r.disabled && /At most 24/.test(r.title)), off.length);
  await setC('one more', '900', '900');
  B.ok('a custom size cannot be added either', add.disabled && /At most 24 devices/.test(T.q('.modal .pvx-hint').textContent));
  // empty: cannot save
  for (let i = 0; i < 30 && T.q('.modal .devmine-row .ibtn'); i++) { T.click(T.q('.modal .devmine-row .ibtn')); await T.sleep(10); }
  const save = B.btn('Save as my defaults', T.q('.modal'));
  B.ok('with no device, Save is disabled and the reason is shown', mine().length === 0 && save.disabled && /Pick at least one device/.test(T.q('.modal').textContent));
  // Cancel keeps the old list
  T.click(B.btn('Cancel', T.q('.modal'))); await T.sleep(200);
  B.ok('Cancel closes without saving', !T.q('.modal') && T.qa('.board .bframe').length === 6);
  // a real save: three devices including a custom one
  T.click(B.btn('Devices', T.q('.board-h')));
  await T.until(() => T.q('.modal .devmgr'), 4000);
  for (let i = 0; i < 3; i++) { T.click(T.q('.modal .devmine-row .ibtn')); await T.sleep(20); }
  const ci2 = T.qa('.modal .custom-dev input');
  T.type(ci2[0], 'Kiosk'); T.type(ci2[1], '1080'); T.type(ci2[2], '1920'); await T.sleep(60);
  T.click(T.q('.modal .custom-dev .btn')); await T.sleep(80);
  T.click(B.btn('Save as my defaults', T.q('.modal'))); await T.sleep(300);
  B.ok('Save closes, says so, and the board follows at once', !T.q('.modal') && /Saved 4 devices/.test(B.toast()) && T.qa('.board .bframe').map(f => T.q('.bf-w', f).textContent).join() === '820,1366,1920,1080', [B.toast(), T.qa('.board .bframe').map(f => T.q('.bf-w', f).textContent)]);
  await B.openPreview();
  const chips0 = T.qa('.side-panel .devchips .dchip').map(c => c.textContent.replace(/\s+/g, ' ').trim());
  B.ok('the preview\'s device buttons follow at once too', /Kiosk/.test(chips0.join('|')) && !/Galaxy S24/.test(chips0.join('|')), chips0);
  B.ok('the stored list is exactly what was saved', JSON.parse(localStorage.getItem('zs.myDevices')).map(d => d.w + 'x' + d.h).join() === '820x1180,1366x768,1920x1080,1080x1920', localStorage.getItem('zs.myDevices'));
}))()
// ---
'reload'
// ---
(async () => B.step('saved devices survive a restart of the window', async () => {
  await B.boot();
  const p = window.__craft = await B.project('craft', 4872);
  await B.select(p);
  T.click(T.tab('Devices'));
  await T.until(() => T.qa('.board .bframe').length > 0, 8000);
  B.ok('after a reload the saved four are there, the custom one with its name and height', T.qa('.board .bframe').map(f => T.q('.bf-w', f).textContent).join() === '820,1366,1920,1080' && /Kiosk · 1080×1920/.test(T.qa('.board .bframe')[3].title), T.qa('.board .bframe').map(f => f.title));
  await B.openPreview();
  const chips = T.qa('.side-panel .devchips .dchip').map(c => c.textContent.replace(/\s+/g, ' ').trim());
  B.ok('the preview\'s device buttons are the same four', chips.length >= 4 && /Kiosk/.test(chips.join('|')) && !/Galaxy S24/.test(chips.join('|')), chips);
  localStorage.removeItem('zs.myDevices');
}))()
// ---
(async () => B.step('board when the server stops', async () => {
  T.click(T.tab('Devices'));
  await T.until(() => T.q('.board'), 4000);
  await B.inv('dev:stop', { id: window.__craft.id });
  const st = await T.until(() => T.q('.board .pvx-state'), 8000);
  B.ok('the board shows the stopped state with a Start button, no webviews left', !!st && /Dev server is stopped/.test(st.textContent) && T.qa('.board webview').length === 0, st && st.textContent.slice(0, 80));
}))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
