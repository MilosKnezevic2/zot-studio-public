// b5 proof for preview item 3: WITHOUT the will-prevent-unload handler (ZOT_STUDIO_TEST_KEEP_UNLOAD_GUARD=1, test mode
// only, see b5-unload.env.bat) a page with a "leave this page?" guard traps the preview; a page without one does not.
// Run: tools\tests\app-bg.bat b5-unload - - site    (needs .tmp-b5). b5-preview.js checks the same with the handler on.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: (await window.zot.invoke('app:pickFolder', {})).path, git: false });
  await window.zot.invoke('dev:start', { id: add.project.id, cwd: add.project.path, port: 4963 }); // b5 ports 4900-4979
  for (let i = 0; i < 40; i++) { const s = await window.zot.invoke('dev:status', { id: add.project.id }); if (s.ready) break; await T.sleep(250); }
  const mk = (src) => { const w = document.createElement('webview'); w.setAttribute('partition', 'preview'); w.setAttribute('src', src); w.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:400px'; document.body.appendChild(w); return new Promise(r => w.addEventListener('dom-ready', () => r(w), { once: true })); };
  const res = {};
  const wait = async (w, re) => { for (let i = 0; i < 25; i++) { if (re.test(w.getURL())) return true; await T.sleep(200); } return false; };
  for (const guard of [false, true]) {
    for (const how of ['click', 'location', 'mouse']) {
      const w = await mk('http://127.0.0.1:4963/');
      await T.sleep(300);
      await w.executeJavaScript(`${guard ? "window.addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = 'stay'; }); window.onbeforeunload = () => 'stay';" : ''} document.body.insertAdjacentHTML('afterbegin', '<a id="b5go" href="/about.html?left=1" style="position:fixed;left:0;top:0;width:200px;height:120px;display:block;background:#ccc;z-index:99999">go</a>'); 1`);
      try { w.sendInputEvent({ type: 'mouseDown', x: 5, y: 5, button: 'left', clickCount: 1 }); w.sendInputEvent({ type: 'mouseUp', x: 5, y: 5, button: 'left', clickCount: 1 }); } catch { /* none */ }
      await T.sleep(200);
      if (how === 'mouse') { w.focus(); w.sendInputEvent({ type: 'mouseMove', x: 50, y: 50 }); w.sendInputEvent({ type: 'mouseDown', x: 50, y: 50, button: 'left', clickCount: 1 }); w.sendInputEvent({ type: 'mouseUp', x: 50, y: 50, button: 'left', clickCount: 1 }); }
      else await w.executeJavaScript(how === 'click' ? `document.getElementById('b5go').click(); 1` : `location.href = '/about.html?left=1'; 1`).catch(() => {});
      res[`${guard}-${how}`] = await wait(w, /left=1/);
      w.remove();
    }
  }
  return [
    T.ok('without a guard, all three ways of leaving the page work', res['false-click'] && res['false-location'] && res['false-mouse'], JSON.stringify(res)),
    T.ok('without the main.cjs handler, a guarded page traps all three (the bug the handler fixes)', !res['true-click'] && !res['true-location'] && !res['true-mouse'], JSON.stringify(res)),
    T.sum(),
  ].join('\n');
})()
