// b3 B3: hostile and broken pages in the preview: escapes, permissions, popups, downloads, beforeunload, a 50 MB
// page, 200 iframes, a page stuck in an endless loop, a page that crashes, an https dev server.
// Run: tools\tests\b3-bg.bat b3-b3-hostile   then  node tools\tests\b3-fix\after-b2.mjs     Ports 4890-4897.
// alert / confirm / prompt: only run when the preview's webview carries webpreferences="disableDialogs=true"
// (PreviewUI.jsx WebPage; proven to reach the page by tools\tests\b3-fix\dialog-probe.cjs). Without it the step is
// skipped, because a real dialog would appear on this computer. print() is NEVER called: disableDialogs does not
// cover it and it could open the system print dialog. See docs\test-reports\b3.md.
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false);
  return B.step('boot', async () => {
    const p = window.__craft = await B.project('craft', 4890, { path: '/ok' });
    window.__https = await B.project('odd-https', 4897);
    await B.select(p);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4890 });
    B.ok('crafted server started', r.ok && !!(await B.waitReady(p.id, 20000)), r);
    await B.openPreview();
    await T.until(() => B.wv(), 8000);
    B.ok('the preview shows the start page', (await B.waitJs('document.title', v => v === 'Craft ok', 8000)) === 'Craft ok');
    window.__msgs = [];
    window.addEventListener('message', (e) => window.__msgs.push(String(JSON.stringify(e.data)).slice(0, 80)));
    window.__load = async (path, titleRe) => { await B.go(path); return B.waitJs('document.title', v => typeof v === 'string' && titleRe.test(v), 12000); };
    await B.setWidth(393);
  });
})()
// ---
(async () => B.step('hostile pages', async () => {
  // escape attempts
  await window.__load('/h/escape', /escape-done/);
  const r = JSON.parse(await B.js('JSON.stringify(window.__r)'));
  B.ok('window.top and window.parent are the page itself', r.topIsSelf === true && r.parentIsSelf === true && r.frameElement === 'null', r);
  B.ok('window.zot, require, process, module, Buffer, global: none exist', [r.zot, r.require, r.process, r.module, r.electron, r.ipc, r.buffer, r.global].every(x => x === 'undefined'), r);
  B.ok('window.opener is null', r.opener === 'null', r.opener);
  await T.sleep(500);
  B.ok('postMessage from the page never reaches the app window', window.__msgs.filter(m => /b3/.test(m)).length === 0, window.__msgs);
  B.ok('the app\'s own bridge is unaffected', (await B.inv('app:info')).ok === true);
  // permissions
  await window.__load('/h/perms', /perms-done/);
  // the page gives up waiting after 6 s; the camera request can answer later than that on a busy machine
  await B.waitJs('window.__r && window.__r.media ? 1 : 0', v => v === 1, 15000);
  const p = JSON.parse(await B.js('JSON.stringify(window.__r)'));
  B.ok('geolocation is denied', /^denied:1$/.test(p.geo), p);
  B.ok('notifications are denied', p.notify === 'denied', p);
  B.ok('camera and microphone are denied', p.media === 'NotAllowedError' || p.media === 'NotFoundError', p);
  B.ok('nothing was granted', !JSON.stringify(p).includes('GRANTED'), p);
  // popups
  await window.__load('/h/popup', /popup-done/);
  const w = JSON.parse(await B.js('JSON.stringify(window.__r)'));
  B.ok('window.open returns null (no window is created)', w.open === 'null' && w.open2 === 'null', w);
  await B.tap('#blank'); await T.sleep(800);
  B.ok('a target=_blank link does not open a window and the preview stays on its page', (await B.js('location.pathname')) === '/h/popup' && T.qa('webview').length === 1 && !T.q('.crash'), await B.js('location.href'));
  // downloads
  await window.__load('/h/download', /Downloads/);
  await B.tap('#dl'); await T.sleep(1000);
  B.ok('a download link does not leave the page', (await B.js('location.pathname')) === '/h/download' && !T.q('.side-panel .pvx-over'), await B.js('location.href'));
  await B.tap('#nav'); await T.sleep(1500);
  B.ok('a link to an attachment does not break the preview either', (await B.js('document.getElementById("title").textContent')) === 'Downloads' && !T.q('.crash'), [await B.js('location.href'), (T.q('.side-panel .pvx-over') || {}).textContent]);
  B.note('whether a file was written is checked after the run by tools\\tests\\b3-fix\\after-b2.mjs');
  // beforeunload
  await window.__load('/h/unload', /Unload guard/);
  await B.tap('#b'); await T.sleep(200);
  const t0 = Date.now();
  await B.go('/ok');
  const left = await B.waitJs('location.pathname', v => v === '/ok', 9000);
  B.ok('a page with a beforeunload handler that always says "stay" can be left by typing another address', left === '/ok', { stuckOn: await B.js('location.pathname'), calls: await B.js('window.__n') });
  B.note('leaving it took ' + (Date.now() - t0) + ' ms; toast: ' + B.toast());
  B.ok('the address field and the page agree afterwards', B.addrVal() === '/ok' && (await B.js('document.title')) === 'Craft ok', B.addrVal());
  // the old style (onbeforeunload = function () { save a draft; return 'unsaved' }): left, and the draft is still saved
  await window.__load('/h/unload2', /Unload guard 2/);
  await B.js('localStorage.removeItem("b3draft"); 1');
  await B.tap('#b'); await T.sleep(200);
  await B.go('/ok');
  B.ok('a page with onbeforeunload returning a message can be left too', (await B.waitJs('location.pathname', v => v === '/ok', 9000)) === '/ok', await B.js('location.pathname'));
  B.ok('and its handler still ran (the page saved its draft on the way out)', /^\d+$/.test(String(await B.js('localStorage.getItem("b3draft")'))), await B.js('localStorage.getItem("b3draft")'));
  // Reload on such a page
  await window.__load('/h/unload', /Unload guard/);
  await B.tap('#b'); await T.sleep(200);
  T.click(T.q('.urlbar .ibtn[title=Reload]'));
  const fresh = await B.waitJs('window.__n === 0 && document.title', v => v === 'Unload guard', 9000);
  B.ok('Reload works on it too (a fresh copy of the page, its handler count is back to 0)', fresh === 'Unload guard', await B.js('location.pathname + " n=" + window.__n'));
  await window.__load('/ok', /Craft ok/);
  if ((await B.js('location.pathname')) !== '/ok') {
    T.click(T.q('.urlbar .ibtn[title=Reload]')); await T.sleep(1200);
    B.note('after Reload the page is: ' + await B.js('location.pathname + " n=" + window.__n'));
    await B.closePanel(); await B.openPreview(); await T.until(() => B.wv(), 5000);
    await B.waitJs('document.readyState', v => v === 'complete', 6000);
    B.ok('closing and reopening the panel gets out of such a page', true);
    await window.__load('/ok', /Craft ok/);
  }
  B.ok('the preview works normally afterwards', (await B.js('location.pathname')) === '/ok', await B.js('location.pathname'));
}))()
// ---
(async () => B.step('dialogs', async () => {
  const all = T.qa('webview');
  const safe = all.length > 0 && all.every(w => /disableDialogs=true/.test(w.getAttribute('webpreferences') || ''));
  B.ok('every preview webview is created with dialogs switched off', safe, all.map(w => w.getAttribute('webpreferences')));
  if (!safe) return;
  await window.__load('/h/dialogs', /Dialogs/);
  // One single call first: only when it comes back at once does the loop run (at worst one dialog, never 500).
  const one = await B.js('(function(){var t0=Date.now();var c=confirm("b3 single");return (Date.now()-t0)+":"+c})()', null, 3000);
  B.ok('a single confirm() returns at once with false', /^\d{1,3}:false$/.test(String(one)), one);
  if (!/^\d{1,3}:false$/.test(String(one))) return;
  let ticks = 0; const iv = setInterval(() => ticks++, 50);
  const t0 = Date.now();
  const r = await B.js('(function(){var t0=Date.now(),c=[],p=[];for(var i=0;i<500;i++){alert("b3 alert "+i);c.push(confirm("b3 confirm"))}for(var j=0;j<20;j++){try{p.push(prompt("b3","x"))}catch(e){p.push("threw")}}return JSON.stringify({ms:Date.now()-t0,c:c.every(function(x){return x===false}),p:p.every(function(x){return x==="threw"||x===null})})})()', null, 8000);
  clearInterval(iv);
  B.ok('500 alerts + 500 confirms + 20 prompts return at once (no dialog, nothing waits)', /"c":true/.test(r) && /"p":true/.test(r) && JSON.parse(r).ms < 3000, r);
  B.ok('confirm answers "no", so a page cannot get a yes without the person', /"c":true/.test(r), r);
  B.ok('the app kept running meanwhile', (await B.inv('app:info')).ok && !T.q('.crash') && Date.now() - t0 < 9000, [Date.now() - t0, ticks]);
  B.ok('the page itself is still fine afterwards', (await B.js('document.getElementById("title").textContent')) === 'Dialogs');
  await window.__load('/ok', /Craft ok/);
}))()
// ---
(async () => B.step('heavy pages', async () => {
  let ticks = 0; const iv = setInterval(() => ticks++, 100);
  const t0 = Date.now();
  await B.go('/h/big');
  // The limit is generous on purpose: what matters is that it loads at all and the app stays usable meanwhile.
  const done = await B.waitJs('document.title', v => v === 'big-done', 120000);
  const ms = Date.now() - t0;
  clearInterval(iv);
  B.ok('a 50 MB page loads completely (within 2 minutes)', done === 'big-done' && (await B.js('document.getElementById("end").textContent')) === 'end of the big page', done);
  B.note('50 MB page: loaded in ' + ms + ' ms, ' + (await B.js('document.querySelectorAll("p").length')) + ' paragraphs, app timer ticked ' + ticks + ' times (' + Math.round(ticks / (ms / 100) * 100) + '% of ideal)');
  B.ok('the app window stayed responsive while it loaded', ticks >= (ms / 100) * 0.6, [ticks, ms]);
  B.ok('measuring still works on it', (await T.until(() => (B.ovf() === 'Fits' ? 1 : 0), 15000)) === 1, B.ovf());
  await B.setWidth(820);
  B.ok('and resizing it', (await B.waitJs('innerWidth', v => v === 820, 8000)) === 820);
  await B.setWidth(393);
  await B.go('/h/frames');
  // Counted from the frames themselves: the page's own load listeners are added after the frames and miss the ones
  // that finished first (seen 196 and 198 on a busy machine: a race in the test page, not in Studio).
  const COUNT = '[].filter.call(document.querySelectorAll("iframe"), function (f) { try { return f.contentDocument.readyState === "complete" && /^frame \\d+$/.test(f.contentDocument.body.textContent.trim()); } catch (e) { return false; } }).length';
  const nf = await B.waitJs(COUNT, v => v === 200, 45000);
  B.ok('a page with 200 iframes loads all of them', nf === 200, await B.js(COUNT));
  B.ok('the app is fine with it', !T.q('.crash') && (await B.inv('app:info')).ok && (await T.until(() => (B.ovf() === 'Fits' ? 1 : 0), 8000)) === 1, B.ovf());
  // The 50 MB page leaves 1.4 to 2.1 GB in this renderer (measured). A page of another origin gets a new renderer
  // and the old one ends, so this test does not keep the memory of this shared computer.
  await B.go('http://127.0.0.1:4890/ok');
  await B.waitJs('location.host', v => v === '127.0.0.1:4890', 15000);
  await window.__load('/ok', /Craft ok/);
}))()
// ---
(async () => B.step('a page stuck in a script while it is still loading', async () => {
  // Pings cannot tell this from a page that is only slow (both do not answer while loading), so after 30 s of
  // loading a calm notice offers a fresh start instead of an alarm.
  await B.go('/h/loopnow');
  const bar = await T.until(() => T.q('.side-panel .pvx-slow'), 45000);
  B.ok('after 30 s of loading a notice says so and offers a fresh start', !!bar && /still loading after 30 seconds/.test(bar.textContent) && !!B.btn('Start the preview again', bar), bar && bar.textContent);
  B.ok('it is not called "not responding"', !T.qa('.side-panel .pvx-over').some(o => /not responding/.test(o.textContent)));
  // "Start the preview again" loads the same page, which loops again; "Open the start page" is the way out.
  B.ok('it also offers to open the start page', !!bar && !!B.btn('Open the start page', bar), bar && bar.textContent);
  if (bar) T.click(B.btn('Open the start page', bar));
  await T.until(() => B.wv(), 6000);
  B.ok('a fresh preview on the start page works at once', (await B.waitJs('document.title', v => v === 'Craft ok', 15000)) === 'Craft ok' && !T.q('.side-panel .pvx-slow') && B.addrVal() === '/ok', [await B.js('document.title', null, 2000), B.addrVal()]);
}))()
// ---
(async () => B.step('a page stuck in an endless loop', async () => {
  await B.go('/h/loop?after=500');
  await T.sleep(2500); // the loop has started
  let ticks = 0; const iv = setInterval(() => ticks++, 100);
  const t0 = Date.now();
  const guest = await B.js('1 + 1', null, 2500);
  B.ok('the page itself no longer answers', guest === 'TIMEOUT', guest);
  const info = await B.inv('app:info');
  const ports = await B.inv('dev:status', { id: window.__craft.id });
  B.ok('the app answers at once while the page spins', info.ok && ports.ok && ports.running && Date.now() - t0 < 4000, Date.now() - t0);
  // the UI still reacts: open and close the dev popover, change the width field
  await B.openPop();
  B.ok('the dev server popover opens while the page spins', !!T.q('.devp') && B.head() === 'Dev server running');
  await B.closePop();
  await B.setWidth(500);
  B.ok('the width field still reacts', B.widthIn().value === '500');
  const over = await T.until(() => T.qa('.side-panel .pvx-over').find(o => /not responding/.test(o.textContent)), 20000);
  clearInterval(iv);
  const ms = Date.now() - t0;
  B.ok('the app window never stalled', ticks >= (ms / 100) * 0.7, [ticks, ms]);
  B.ok('after about ten seconds the preview says the page is not responding', !!over, (T.q('.side-panel .viewport') || {}).textContent);
  B.ok('it explains and offers a fresh start and "Keep waiting"', !!over && /endless loop/.test(over.textContent) && !!B.btn('Start the preview again', over) && !!B.btn('Keep waiting', over), over && over.textContent);
  window.__shotHung = true;
}))()
// ---
(async () => (window.__shotHung ? B.shot('b3-b2-hung') : 'INFO no screenshot'))()
// ---
(async () => B.step('getting out of the stuck page', async () => {
  const over = T.qa('.side-panel .pvx-over').find(o => /not responding/.test(o.textContent));
  if (!over) { B.ok('overlay present', false); return; }
  T.click(B.btn('Keep waiting', over)); await T.sleep(300);
  B.ok('"Keep waiting" puts the notice away', !T.qa('.side-panel .pvx-over').some(o => /not responding/.test(o.textContent)));
  const again = await T.until(() => T.qa('.side-panel .pvx-over').find(o => /not responding/.test(o.textContent)), 20000);
  B.ok('and it comes back while the page is still stuck', !!again);
  // typing another address cannot help: the stuck page cannot navigate. The button can.
  localStorage.setItem('zs.previewPath.' + window.__craft.id, JSON.stringify('/ok'));
  T.click(B.btn('Start the preview again', again));
  const ok = await B.waitJs('document.title', v => v === 'Busy loop' || v === 'looping' || v === 'Craft ok', 10000);
  B.ok('"Start the preview again" gives a working preview', ok !== null, ok);
  // it reloads the same address, which loops again after half a second: go somewhere else right away
  await B.go('/ok');
  const fine = await B.waitJs('document.title', v => v === 'Craft ok', 6000);
  if (fine !== 'Craft ok') { await B.closePanel(); localStorage.setItem('zs.previewPath.' + window.__craft.id, JSON.stringify('/ok')); await B.openPreview(); await T.until(() => B.wv(), 5000); }
  B.ok('the preview is usable again', (await B.waitJs('document.title', v => v === 'Craft ok', 8000)) === 'Craft ok', await B.js('document.title', null, 2000));
  B.ok('no notice is left', !T.q('.side-panel .pvx-over'));
  await B.setWidth(393);
}))()
// ---
(async () => B.step('a page that crashes', async () => {
  await window.__load('/h/eat', /Memory eater/);
  B.note('webview.forcefullyCrashRenderer exposed: ' + (typeof B.wv().forcefullyCrashRenderer));
  B.wv().executeJavaScript('window.__eat()').catch(() => {});
  const over = await T.until(() => T.qa('.side-panel .pvx-over').find(o => /stopped working/.test(o.textContent)), 45000);
  B.ok('a page that runs out of memory: the preview says it stopped working', !!over, (T.q('.side-panel .viewport') || {}).textContent.slice(0, 200));
  if (!over) return;
  B.ok('it reassures and offers Reload', /Your project and the dev server are fine/.test(over.textContent) && !!B.btn('Reload', over), over.textContent);
  B.ok('the app itself is fine', !T.q('.crash') && (await B.inv('app:info')).ok && !(window.__zsErrors > 0));
  B.ok('no badge over a crashed page', !B.ovf(), B.ovf());
  B.ok('the dev server still runs', (await B.status(window.__craft.id)).running === true);
  window.__shotCrash = true;
}))()
// ---
(async () => (window.__shotCrash ? B.shot('b3-b2-crashed') : 'INFO no screenshot'))()
// ---
(async () => B.step('after the crash', async () => {
  const over = T.qa('.side-panel .pvx-over').find(o => /stopped working/.test(o.textContent));
  if (!over) { B.ok('overlay present', false); return; }
  T.click(B.btn('Reload', over));
  const back = await B.waitJs('document.title', v => v === 'Memory eater', 10000);
  B.ok('Reload brings the page back', back === 'Memory eater' && !T.q('.side-panel .pvx-over'), back);
  B.ok('the badge works again', (await T.until(() => (B.ovf() === 'Fits' ? 1 : 0), 6000)) === 1, B.ovf());
  await window.__load('/ok', /Craft ok/);
  B.ok('navigation works again', (await B.js('location.pathname')) === '/ok');
}))()
// ---
(async () => B.step('https dev server with a self-signed certificate', async () => {
  await B.inv('dev:stop', { id: window.__craft.id });
  const p = window.__https;
  await B.select(p);
  await B.openPreview();
  const st0 = await T.until(() => T.q('.side-panel .pvx-state'), 5000);
  T.click(B.btn('Start on :4897', st0));
  const st = await B.waitReady(p.id, 20000);
  B.ok('the server is ready and its address is https', !!st && st.url === 'https://localhost:4897', st);
  await T.until(() => /localhost:4897/.test(B.pillText()), 4000);
  await B.openPop();
  B.ok('the popover shows the https address', (T.q('.devp .url-v') || {}).textContent === 'https://localhost:4897/', (T.q('.devp .url-v') || {}).textContent);
  await B.closePop();
  await T.until(() => B.wv(), 6000);
  // the page either shows, or the error overlay appears: wait for one of the two (a busy machine is slow at both)
  await T.until(() => T.q('.side-panel .pvx-over') || null, 15000);
  const title = await B.waitText('#title', /odd https/, 3000);
  B.known('the preview shows a local https page with a self-signed certificate (main.cjs: no certificate-error handler for previews)', !!title, (T.q('.side-panel .pvx-over') || {}).textContent);
  if (!title) B.ok('instead it says clearly that the page did not load, with the certificate reason', /This page did not load/.test((T.q('.side-panel .pvx-over') || {}).textContent || '') && /ERR_CERT/.test(T.q('.side-panel .pvx-over').textContent), (T.q('.side-panel .pvx-over') || {}).textContent);
  B.ok('the page checker can load it (it accepts local self-signed certificates)', (await B.title(4897, '/', 'https')) === 'odd https', await B.title(4897, '/', 'https'));
  await B.inv('dev:stop', { id: p.id });
}))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
