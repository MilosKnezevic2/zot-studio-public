// Hidden Electron probe (never shown): does a <webview webpreferences="disableDialogs=true"> really reach
// will-attach-webview with disableDialogs on, and do alert / confirm / prompt then return at once?
// SAFETY: a webview whose prefs do NOT carry disableDialogs is refused (preventDefault) before it exists, so no dialog
// can ever appear on this computer. print() and beforeunload are not tried here.
// Run: node_modules\electron\dist\electron.exe tools\tests\b3-fix\dialog-probe.cjs  -> tools\tests\out\b3-dialog.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'out', 'b3-dialog.log');
const lines = [];
const log = (s) => { lines.push(s); fs.writeFileSync(out, lines.join('\n') + '\n'); };
app.setPath('userData', path.join(app.getPath('temp'), 'zot-studio-test', 'b3-dialog-probe'));
const GUEST = 'data:text/html,' + encodeURIComponent('<title>g</title><script>var t0=Date.now();var a=alert("x");var c=confirm("y");var p=prompt("z","d");document.title="done "+JSON.stringify([a===undefined,c,p,Date.now()-t0<2000]);</script>');
const HOST = 'data:text/html,' + encodeURIComponent('<!doctype html><body><webview id="w" webpreferences="disableDialogs=true" src="' + GUEST + '" style="width:300px;height:200px"></webview></body>');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 600, height: 400, webPreferences: { webviewTag: true, contextIsolation: true } });
  let attached = false;
  w.webContents.on('will-attach-webview', (e, prefs) => {
    log('will-attach-webview prefs.disableDialogs=' + prefs.disableDialogs);
    if (prefs.disableDialogs !== true) { e.preventDefault(); log('REFUSED: dialogs would not be off'); return; }
    attached = true;
  });
  w.webContents.on('did-attach-webview', (_e, wc) => {
    log('attached ' + wc.id);
    wc.on('did-finish-load', () => log('guest loaded ' + wc.getURL().slice(0, 40)));
    wc.on('did-fail-load', (_e2, c, d) => log('guest failed ' + c + ' ' + d));
    wc.on('page-title-updated', (_e2, t) => { log('title ' + t); if (/^done/.test(t)) { log('guest says ' + t); log('DONE'); app.quit(); } });
    wc.on('console-message', (ev) => log('console ' + String((ev && ev.message) || '').slice(0, 200)));
    setTimeout(() => { wc.executeJavaScript('(function(){var t0=Date.now();var a=alert("x");var c=confirm("y");var p;try{p=prompt("z","d")}catch(e){p="threw "+e.message}return JSON.stringify([a===undefined,c,p,Date.now()-t0])})()').then(t => log('dialogs by js: ' + t), e => log('js err ' + e.message)); }, 2500);
    setTimeout(() => { wc.executeJavaScript('document.title').then(t => log('title by js: ' + t), e => log('js err ' + e.message)); }, 4000);
  });
  await w.loadURL(HOST);
  setTimeout(() => { log('no answer after 15 s, attached=' + attached); app.quit(); }, 15000);
});
setTimeout(() => { log('watchdog'); app.exit(2); }, 30000).unref();
