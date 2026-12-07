// b5: preview guests (findings of the preview tester b3): no listener pile-up on the shared session, print() replaced,
// "leave this page?" never traps, self-signed https accepted ONLY for local hosts, memory watchdog.
// Needs: a self-signed https server on 127.0.0.1:4961 (b5-preview.bat starts it), a plain http page server (the built-in
// static server of the fixture site, port 4962), and ZOT_STUDIO_TEST_HOST_RULES mapping b5-public.example.com to it.
// Nothing here prints, downloads or shows a dialog: print is only checked to be replaced.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: (await window.zot.invoke('app:pickFolder', {})).path, git: false });
  await window.zot.invoke('dev:start', { id: add.project.id, cwd: add.project.path, port: 4962 }); // b5 ports 4900-4979
  let s = null;
  for (let i = 0; i < 40; i++) { s = await window.zot.invoke('dev:status', { id: add.project.id }); if (s.ready) break; await T.sleep(250); }
  out.push(T.ok('setup: a local http page server', !!(s && s.ready), JSON.stringify(s).slice(0, 100)));
  window.__http = 'http://127.0.0.1:4962';
  // A webview exactly as PreviewUI makes one (partition preview), loaded and removed 20 times.
  window.__mk = (src, part = 'preview') => { const w = document.createElement('webview'); w.setAttribute('partition', part); w.setAttribute('src', src); w.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:400px'; document.body.appendChild(w); return w; };
  window.__ready = (w, ms = 12000) => new Promise(res => { let done = false; const fin = (v) => { if (!done) { done = true; res(v); } }; w.addEventListener('dom-ready', () => fin('ready')); w.addEventListener('did-fail-load', (e) => { if (e.isMainFrame !== false) fin('fail ' + e.errorCode + ' ' + e.errorDescription); }); setTimeout(() => fin('timeout'), ms); });
  const before = await window.zot.invoke('test:probe', {});
  for (let i = 0; i < 20; i++) { const w = window.__mk(window.__http + '/?n=' + i, i % 2 ? 'preview' : 'preview-lab'); await window.__ready(w); w.remove(); }
  await T.sleep(500);
  const after = await window.zot.invoke('test:probe', {});
  out.push(T.ok('1: 20 previews opened and closed add no download listener to the shared session', after.previewDownloadListeners === before.previewDownloadListeners && after.previewDownloadListeners <= 2, `${before.previewDownloadListeners} -> ${after.previewDownloadListeners}`));
  out.push(T.ok('1: no MaxListenersExceededWarning', !after.warnings.some(w => /MaxListeners/.test(w)), JSON.stringify(after.warnings)));
  out.push(T.ok('1: closed previews are not watched any more (no leak in the memory watchdog)', after.guestsWatched === 0, after.guestsWatched));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // 2: print() is replaced in the page and in a frame of the page (checked only, never called).
  const w = window.__mk(window.__http + '/');
  out.push(T.ok('2 setup: preview page loaded', (await window.__ready(w)) === 'ready', ''));
  await T.sleep(600);
  const top = await w.executeJavaScript('String(window.print).includes("[native code]") ? "native" : "replaced"');
  out.push(T.ok('2: window.print is replaced in a preview (not called)', top === 'replaced', top));
  await w.executeJavaScript(`(() => { const f = document.createElement('iframe'); f.src = location.origin + '/about.html'; document.body.appendChild(f); return 1; })()`);
  await T.sleep(1500);
  const inFrame = await w.executeJavaScript(`(() => { try { const p = document.querySelector('iframe').contentWindow.print; return String(p).includes('[native code]') ? 'native' : 'replaced'; } catch (e) { return 'err ' + e.message; } })()`);
  out.push(T.ok('2: print is replaced in a frame of the page too', inFrame === 'replaced', inFrame));
  const afterNav = await (async () => { await w.executeJavaScript(`location.href = location.origin + '/about.html'; 1`); await T.sleep(1500); return w.executeJavaScript('String(window.print).includes("[native code]") ? "native" : "replaced"'); })();
  out.push(T.ok('2: and again after the page navigates', afterNav === 'replaced', afterNav));
  // 3: a "leave this page?" guard does not trap the preview: a link in the page and a navigation both go through.
  w.remove();
  // The guard needs a user gesture to count: a real mouse click into the page first. (Without the main.cjs handler
  // all three ways below stay trapped: tools\tests\b5-unload.js with ZOT_STUDIO_TEST_KEEP_UNLOAD_GUARD=1 shows it.)
  for (const how of ['link clicked with the mouse', 'link clicked by the page', 'location changed by the page']) {
    const g = window.__mk(window.__http + '/');
    await window.__ready(g); await T.sleep(300);
    await g.executeJavaScript(`window.addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = 'stay'; }); window.onbeforeunload = () => 'stay'; document.body.insertAdjacentHTML('afterbegin', '<a id="b5go" href="/about.html?left=1" style="position:fixed;left:0;top:0;width:200px;height:120px;display:block;background:#ccc;z-index:99999">go</a>'); 1`);
    try { g.sendInputEvent({ type: 'mouseDown', x: 5, y: 5, button: 'left', clickCount: 1 }); g.sendInputEvent({ type: 'mouseUp', x: 5, y: 5, button: 'left', clickCount: 1 }); } catch { /* no input */ }
    await T.sleep(200);
    if (/mouse/.test(how)) { g.focus(); g.sendInputEvent({ type: 'mouseMove', x: 50, y: 50 }); g.sendInputEvent({ type: 'mouseDown', x: 50, y: 50, button: 'left', clickCount: 1 }); g.sendInputEvent({ type: 'mouseUp', x: 50, y: 50, button: 'left', clickCount: 1 }); }
    else await g.executeJavaScript(/by the page/.test(how) && /link/.test(how) ? `document.getElementById('b5go').click(); 1` : `location.href = '/about.html?left=1'; 1`).catch(() => {});
    let left = false;
    for (let i = 0; i < 25 && !left; i++) { left = /left=1/.test(g.getURL()); if (!left) await T.sleep(200); }
    out.push(T.ok(`3: a page with a "leave this page?" guard does not trap the preview (${how})`, left, g.getURL()));
    g.remove();
  }
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // 4: self-signed https. Local host: accepted. The same server under a public-looking name: refused.
  const a = window.__mk('https://127.0.0.1:4961/');
  const ra = await window.__ready(a);
  const ta = ra === 'ready' ? await a.executeJavaScript('document.getElementById("b5https") ? "page" : "other"') : ra;
  out.push(T.ok('4: a local https dev server with a self-signed certificate can be previewed (127.0.0.1)', ta === 'page', ta));
  a.remove();
  const b = window.__mk('https://localhost:4961/');
  const rb = await window.__ready(b);
  out.push(T.ok('4: also as https://localhost', rb === 'ready', rb));
  b.remove();
  const c = window.__mk('https://b5-public.example.com:4961/');
  const rc = await window.__ready(c);
  out.push(T.ok('4: the same self-signed certificate on a public host name is still refused (CERT error)', /^fail -2\d\d /.test(rc) && /CERT/i.test(rc), rc));
  c.remove();
  // The app's own window never accepts a bad certificate: fetch from the page (not a preview) must fail.
  const own = await fetch('https://127.0.0.1:4961/').then(() => 'loaded', (e) => 'refused ' + e.message);
  out.push(T.ok('4: the app window itself (not a preview) does not accept the self-signed certificate', /^refused/.test(own), own));
  // A preview session never accepts it for a public host even with the IP mapped to this computer (checked above);
  // and a LAN address is local (same list as the frame-header rule): checked in b5-main.test.mjs (isLocalHost).
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // 5: memory watchdog, with a low limit for this test (ZOT_STUDIO_GUEST_MEM_MB=300): a page that grows past it is
  // stopped; the preview element reports a crash and can be reloaded; the app and other previews are fine.
  const probe = await window.zot.invoke('test:probe', {});
  out.push(T.ok('5 setup: the test limit is in force', probe.guestLimitMb === 300, probe.guestLimitMb));
  const small = window.__mk(window.__http + '/');
  await window.__ready(small);
  const hog = window.__mk(window.__http + '/about.html');
  await window.__ready(hog);
  let gone = false;
  hog.addEventListener('render-process-gone', () => { gone = true; });
  hog.addEventListener('crashed', () => { gone = true; });
  const stopped = new Promise(res => { const off = window.zot.on('preview:memoryStopped', (p) => { off(); res(p); }); setTimeout(() => { off(); res(null); }, 40000); });
  // Grow by about 40 MB per step until it is stopped (the page itself is the "runaway"; nothing leaves the guest).
  hog.executeJavaScript(`(async () => { window.__hold = []; for (let i = 0; i < 60; i++) { window.__hold.push(new Array(5e6).fill(i)); await new Promise(r => setTimeout(r, 250)); } return 'grew'; })()`).catch(() => {});
  const ev = await stopped;
  out.push(T.ok('5: a preview page that grows past the limit is stopped', !!ev, JSON.stringify(ev)));
  await T.sleep(800);
  out.push(T.ok('5: the preview element sees its page stopped (PreviewUI shows "crashed" with Reload)', gone, ''));
  let smallOk = 'err';
  try { smallOk = await small.executeJavaScript('document.title || "ok"'); } catch (e) { smallOk = 'err ' + e.message; }
  out.push(T.ok('5: another preview in the same window is not affected', !/^err/.test(smallOk), smallOk));
  hog.reload();
  out.push(T.ok('5: the stopped preview can be loaded again', (await window.__ready(hog)) === 'ready', ''));
  hog.remove(); small.remove();
  out.push(T.health('end'));
  return out.join('\n') + '\n' + T.sum();
})()
