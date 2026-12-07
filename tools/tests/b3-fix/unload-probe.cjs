// Hidden Electron probe (never shown): what happens when a webview page with a beforeunload handler that always says
// "stay" is sent elsewhere with loadURL / reload, with disableDialogs on? Records events and timings.
// SAFETY: refuses to attach a webview without disableDialogs, so no dialog can ever appear. Own server on port 4888.
// Run: node_modules\electron\dist\electron.exe tools\tests\b3-fix\unload-probe.cjs  -> tools\tests\out\b3-unload.log
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'out', 'b3-unload.log');
const lines = [];
const T0 = Date.now();
const log = (s) => { lines.push(((Date.now() - T0) / 1000).toFixed(2) + ' ' + s); fs.writeFileSync(out, lines.join('\n') + '\n'); };
app.setPath('userData', path.join(app.getPath('temp'), 'zot-studio-test', 'b3-unload-probe'));
const srv = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html');
  if (req.url.startsWith('/guard')) return res.end('<title>guard</title><button id=b>b</button><script>window.__n=0;addEventListener("beforeunload",function(e){window.__n++;e.preventDefault();e.returnValue="stay";return "stay"})</script>');
  res.end('<title>other ' + req.url + '</title>');
}).listen(4888, '127.0.0.1');
const HOST = 'data:text/html,' + encodeURIComponent('<!doctype html><body><webview id="w" webpreferences="disableDialogs=true" src="http://127.0.0.1:4888/guard" style="width:300px;height:200px"></webview></body>');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const NEUTER = `(function () {
  var P = window.BeforeUnloadEvent && BeforeUnloadEvent.prototype;
  if (P) {
    try { Object.defineProperty(P, 'preventDefault', { value: function () {}, configurable: true }); } catch (e) {}
    try { Object.defineProperty(P, 'returnValue', { get: function () { return ''; }, set: function () {}, configurable: true }); } catch (e) {}
  }
  try { window.onbeforeunload = null; Object.defineProperty(window, 'onbeforeunload', { get: function () { return null; }, set: function () {}, configurable: true }); } catch (e) {}
  return 1;
})()`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 600, height: 400, webPreferences: { webviewTag: true, contextIsolation: true } });
  let guest = null;
  w.webContents.on('will-attach-webview', (e, prefs) => { if (prefs.disableDialogs !== true) { e.preventDefault(); log('REFUSED'); } });
  w.webContents.on('did-attach-webview', (_e, wc) => {
    guest = wc;
    for (const ev of ['did-start-navigation', 'did-navigate', 'did-fail-load', 'did-stop-loading', 'will-prevent-unload', 'unresponsive', 'responsive']) {
      wc.on(ev, (...a) => { const x = a[0] && typeof a[0] === 'object' && a[0].url ? a[0].url : (typeof a[1] === 'string' ? a[1] : (a[1] != null && typeof a[1] !== 'object' ? a[1] : '')); log('guest ' + ev + ' ' + String(x).slice(0, 60) + (ev === 'did-fail-load' ? ' code=' + a[1] : '')); });
    }
  });
  await w.loadURL(HOST);
  for (let i = 0; i < 50 && !guest; i++) await sleep(100);
  await sleep(1500);
  const host = (js) => w.webContents.executeJavaScript(js, true);
  const title = () => host('document.getElementById("w").executeJavaScript("document.title + \' n=\' + window.__n")').catch(e => 'ERR ' + e.message);
  log('title ' + await title());
  log('gesture ' + await host('document.getElementById("w").executeJavaScript("document.getElementById(\'b\').click(); 1", true)').catch(e => 'ERR ' + e.message));
  await sleep(300);
  log('-- host webview.loadURL(/other1)');
  host('document.getElementById("w").loadURL("http://127.0.0.1:4888/other1").then(function(){return "resolved"},function(e){return "rejected " + e.message})').then(r => log('loadURL promise: ' + r));
  for (let i = 0; i < 12; i++) { await sleep(1000); log('title ' + await title()); }
  log('-- host webview.reload()');
  await host('document.getElementById("w").loadURL("http://127.0.0.1:4888/guard2")').catch(e => log('load guard2 ' + e.message));
  await sleep(800);
  await host('document.getElementById("w").executeJavaScript("document.getElementById(\'b\').click(); 1", true)').catch(() => {});
  await sleep(300);
  host('document.getElementById("w").reload(); "ok"').then(r => log('reload called ' + r));
  for (let i = 0; i < 3; i++) { await sleep(1000); log('title ' + await title()); }
  log('-- neuter BeforeUnloadEvent (preventDefault, returnValue, onbeforeunload), then loadURL(/other2)');
  await host('document.getElementById("w").executeJavaScript(' + JSON.stringify(NEUTER) + ')');
  const t2 = Date.now();
  const r2 = await host('document.getElementById("w").loadURL("http://127.0.0.1:4888/other2").then(function(){return "resolved"},function(e){return "rejected " + e.message})');
  log('loadURL after the stopper: ' + r2 + ' in ' + (Date.now() - t2) + ' ms; title ' + await title());
  await host('document.getElementById("w").loadURL("http://127.0.0.1:4888/guard3")').catch(e => log('load guard3 ' + e.message));
  await sleep(800);
  await host('document.getElementById("w").executeJavaScript("document.getElementById(\'b\').click(); 1", true)').catch(() => {});
  log('title ' + await title());
  log('-- replace the element by a fresh one in ANOTHER partition at /after');
  const t1 = Date.now();
  await host('(function(){var o=document.getElementById("w");o.remove();var n=document.createElement("webview");n.id="w";n.setAttribute("partition","other");n.setAttribute("webpreferences","disableDialogs=true");n.style.cssText="width:300px;height:200px";n.src="http://127.0.0.1:4888/after";n.addEventListener("dom-ready",function(){window.__fresh=Date.now()});document.body.appendChild(n);return 1})()');
  for (let i = 0; i < 40; i++) { await sleep(250); const f = await host('window.__fresh || 0'); if (f) { log('fresh element dom-ready after ' + (f - t1) + ' ms'); break; } }
  log('title ' + await title());
  log('DONE');
  srv.close();
  app.quit();
});
setTimeout(() => { log('watchdog'); try { srv.close(); } catch {} app.exit(2); }, 50000).unref();
