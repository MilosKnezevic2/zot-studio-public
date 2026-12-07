// Hidden Electron probe (never shown): how many frames per second does a window that is never shown paint,
// with and without backgroundThrottling, and how long does a <webview> resize take to reach the page?
// Run: node_modules\electron\dist\electron.exe tools\tests\b3-fix\fps-probe.cjs  -> tools\tests\out\b3-fps.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'out', 'b3-fps.log');
const lines = [];
const log = (s) => { lines.push(s); fs.writeFileSync(out, lines.join('\n') + '\n'); };
app.setPath('userData', path.join(app.getPath('temp'), 'zot-studio-test', 'b3-fps-probe'));
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
const PAGE = 'data:text/html,' + encodeURIComponent('<!doctype html><body style="margin:0"><webview id="w" src="data:text/html,<p>guest</p>" style="display:inline-flex;width:400px;height:300px"></webview></body>');
const JS = `new Promise(function (res) {
  var n = 0, t0 = performance.now();
  var f = function () { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / 2); };
  requestAnimationFrame(f);
}).then(function (fps) {
  var w = document.getElementById('w');
  return new Promise(function (r) { if (w.getWebContentsId) { try { w.getURL(); return r(fps); } catch (e) {} } w.addEventListener('dom-ready', function () { r(fps); }); setTimeout(function () { r(fps); }, 5000); });
}).then(async function (fps) {
  var w = document.getElementById('w'), lat = [];
  for (var x of [420, 440, 460, 480]) {
    var t0 = performance.now(); w.style.width = x + 'px';
    for (;;) { var iw = await w.executeJavaScript('innerWidth'); if (iw === x || performance.now() - t0 > 4000) break; await new Promise(function (r) { setTimeout(r, 10); }); }
    lat.push(Math.round(performance.now() - t0));
  }
  return 'fps ' + fps + ' resize ms ' + lat.join(',');
})`;
async function one(label, webPreferences) {
  const w = new BrowserWindow({ show: false, width: 900, height: 600, webPreferences: Object.assign({ webviewTag: true, contextIsolation: true }, webPreferences) });
  await w.loadURL(PAGE);
  const r = await Promise.race([w.webContents.executeJavaScript(JS, true), new Promise(r => setTimeout(() => r('timeout'), 30000))]);
  log(label + ': ' + r);
  w.destroy();
}
app.whenReady().then(async () => {
  try {
    await one('default (never shown)', {});
    await one('backgroundThrottling:false (never shown)', { backgroundThrottling: false });
  } catch (e) { log('ERR ' + (e && e.stack || e)); }
  log('DONE');
  app.quit();
});
setTimeout(() => { log('watchdog'); app.exit(2); }, 55000).unref();
