// b5: runs the REAL electron/main.cjs in plain node with a stand-in for the `electron` module, so the state file
// handling (load, save, exit) can be tortured quickly and without any window.
// Usage: node b5-host.cjs <profileName> <script.json>
//   script.json: { calls: [[channel, payload], ...], waitMs, crashAfter (exit hard without the final save), version }
// Prints one line per call: CALL <channel> <json result>, then NOTICES <json>, then EXIT <code>.
// Everything happens below %TEMP%\zot-studio-test\<profileName>.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { EventEmitter } = require('events');

const [profile, scriptFile] = process.argv.slice(2);
const script = scriptFile ? JSON.parse(fs.readFileSync(scriptFile, 'utf8')) : {};
const TEST_ROOT = path.join(os.tmpdir(), 'zot-studio-test');
const root = path.resolve(__dirname, '..', '..', '..');
const dist = path.join(TEST_ROOT, 'b5-unit-dist');
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html>');

// script.person: run main.cjs exactly as a person's copy would (no test mode). Its data and zot's folder still live in
// a throwaway folder below the test root, so nothing real is read or touched.
const PERSON = !!script.person;
// script.env: extra environment variables for this run (for example ZOT_STUDIO_ALLOW_LOCAL_GIT). Test-only names.
for (const [k, v] of Object.entries(script.env || {})) if (/^ZOT_STUDIO_/.test(k)) process.env[k] = String(v);
const personDir = path.join(TEST_ROOT, profile);
if (PERSON) {
  delete process.env.ZOT_STUDIO_SHOT;
  fs.mkdirSync(path.join(personDir, 'zot-home', 'sessions'), { recursive: true });
  process.env.ZOT_HOME = path.join(personDir, 'zot-home');
  // Never let a person-mode run find the real zot: "zot" is node.exe here, whose --version does not look like zot.
  const sf = path.join(personDir, 'studio-state.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch { /* new */ }
  s.zotPath = process.execPath;
  fs.writeFileSync(sf, JSON.stringify(s));
} else process.env.ZOT_STUDIO_SHOT = path.join(TEST_ROOT, profile + '.png');
process.env.ZOT_STUDIO_SHOT_JS = '';
process.env.ZOT_STUDIO_PROFILE = profile;
process.env.ZOT_STUDIO_DIST = dist;
process.env.ZOT_STUDIO_SHOT_WAIT = '0';
process.env.ZOT_STUDIO_SHOT_STEP = '0';
process.env.ZOT_STUDIO_TEST_HIDDEN = '1';
process.env.ZOT_STUDIO_FAKE_ZOT = path.join(root, 'tools', 'tests', 'fake-zot.cjs');
delete process.env.ZOT_STUDIO_REAL_HOME;
if (!PERSON) delete process.env.ZOT_HOME;

const paths = { temp: os.tmpdir(), userData: PERSON ? personDir : path.join(TEST_ROOT, 'default-unit'), home: os.homedir() };
const headerFilters = [];
const out = (...a) => process.stdout.write(a.join(' ') + '\n');
let ipcFn = null;
const events = [];
class WC extends EventEmitter {
  // A person's copy ignores ZOT_STUDIO_DIST and loads the repo's own dist (script.pageUrl may override, to test refusals).
  constructor(w) { super(); this.w = w; this.mainFrame = { url: script.pageUrl || require('url').pathToFileURL(PERSON ? path.join(root, 'dist', 'index.html') : path.join(dist, 'index.html')).href }; }
  isLoading() { return true; }
  send(_c, ch, p) { events.push([ch, p]); }
  setWindowOpenHandler() {}
  executeJavaScript() { return Promise.resolve(undefined); }
  capturePage() { return Promise.resolve({ toPNG: () => Buffer.alloc(0) }); }
  getURL() { return this.mainFrame.url; }
  reload() {}
  forcefullyCrashRenderer() {}
}
const allWins = [];
class BW extends EventEmitter {
  constructor() { super(); this.webContents = new WC(this); allWins.push(this); }
  static getAllWindows() { return allWins.filter(w => !w.destroyed); }
  static fromWebContents(wc) { return wc.w; }
  isDestroyed() { return !!this.destroyed; }
  loadFile() { return Promise.resolve(); }
  loadURL() { return Promise.resolve(); }
  show() {} showInactive() {} setMenuBarVisibility() {} setTitleBarOverlay() {} setMinimumSize() {} setContentSize() {}
  isFocused() { return false; } isMinimized() { return false; } focus() {} close() { this.destroyed = true; } destroy() { this.destroyed = true; }
}
const certProcs = [];
const ses = (name) => ({ name, webRequest: { onHeadersReceived(fn) { headerFilters.push({ name, fn }); }, onBeforeRequest() {} }, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setCertificateVerifyProc(fn) { certProcs.push({ name, fn }); }, on() {}, setUserAgent() {}, clearStorageData: () => Promise.resolve(), clearCache: () => Promise.resolve() });
let readyResolve;
const ready = new Promise(r => { readyResolve = r; });
const fake = {
  app: {
    getPath: (k) => paths[k] || path.join(TEST_ROOT, 'other-' + k),
    setPath: (k, v) => { paths[k] = v; },
    commandLine: { appendSwitch() {} },
    requestSingleInstanceLock: () => true,
    whenReady: () => ready,
    on() {}, once() {},
    // script.version: the Studio version this run pretends to be (per-version state snapshots).
    getVersion: () => (typeof script.version === 'string' ? script.version : '1.0.0-b5'),
    isPackaged: false,
    quit() {},
    exit: (c) => { finish(c); },
  },
  BrowserWindow: BW,
  ipcMain: { handle: (ch, fn) => { if (ch === 'zs:invoke') ipcFn = fn; } },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showMessageBox: async () => ({ response: 0 }) },
  shell: { openPath: async () => '', showItemInFolder() {}, openExternal() {}, trashItem: async () => {} },
  nativeTheme: { themeSource: 'dark' },
  session: { defaultSession: ses('default'), fromPartition: (n) => ses(n) },
  Notification: Object.assign(function () { return { on() {}, show() {} }; }, { isSupported: () => false }),
  webContents: { getAllWebContents: () => [] },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }) },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { if (req === 'electron') return 'b5-fake-electron'; return origResolve.call(this, req, ...rest); };
require.cache['b5-fake-electron'] = { id: 'b5-fake-electron', filename: 'b5-fake-electron', loaded: true, exports: fake };

let finished = false;
async function finish(code) {
  if (finished) return;
  finished = true;
  out('EXIT', code);
  process.exit(0);
}
// JSON cannot carry a BigInt, so the script marks one as { $bigint: '10' } (IPC can carry one, which is the point).
const revive = (v) => { if (v && typeof v === 'object') { if (typeof v.$bigint === 'string') return BigInt(v.$bigint); for (const k of Object.keys(v)) v[k] = revive(v[k]); } return v; };
async function invoke(channel, payload) {
  payload = revive(payload);
  const w = allWins[0];
  const e = { sender: w.webContents, senderFrame: w.webContents.mainFrame };
  return ipcFn(e, channel, payload);
}
(async () => {
  try { require(path.join(root, 'electron', 'main.cjs')); } catch (e) { out('LOADFAIL', e.stack); process.exit(1); }
  readyResolve();
  await new Promise(r => setTimeout(r, 50));
  for (const [ch, p] of script.calls || []) {
    let r;
    try { r = await invoke(ch, p); } catch (e) { r = { THREW: String(e && e.message) }; }
    let txt = '';
    try { txt = JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? String(v) : v)); } catch (e) { txt = JSON.stringify({ UNPRINTABLE: String(e.message) }); }
    out('CALL', ch, script.maxOut ? txt.slice(0, script.maxOut) : txt);
    if (script.betweenMs) await new Promise(res => setTimeout(res, script.betweenMs));
  }
  // script.headers: [url, resourceType] pairs run through every header filter that main installed.
  for (const [url, type] of script.headers || []) {
    for (const { name, fn } of headerFilters) {
      const r = await new Promise(res => fn({ url, resourceType: type, responseHeaders: { 'X-Frame-Options': ['DENY'], 'Content-Security-Policy': ['frame-ancestors none'], 'X-Other': ['1'] } }, res));
      out('HEADERS', JSON.stringify({ session: name, url, type, stripped: !!(r && r.responseHeaders && !r.responseHeaders['X-Frame-Options']) }));
    }
  }
  // script.certs: [hostname, errorCode] pairs run through every certificate rule that main installed.
  for (const [hostname, errorCode] of script.certs || []) {
    for (const { name, fn } of certProcs) {
      const v = await new Promise(res => fn({ hostname, errorCode, verificationResult: errorCode ? 'net::ERR_CERT_AUTHORITY_INVALID' : 'OK' }, res));
      out('CERT', JSON.stringify({ session: name, hostname, errorCode, result: v }));
    }
  }
  out('CERTSESSIONS', JSON.stringify(certProcs.map(c => c.name)));
  await new Promise(r => setTimeout(r, script.waitMs || 400));
  const n = await invoke('app:notices', {});
  out('NOTICES', JSON.stringify(n.notices || []));
  out('EVENTS', JSON.stringify(events.filter(e => e[0] === 'app:notice').length));
  if (script.crashAfter || PERSON) { out('EXIT', PERSON ? 'person' : 'crash'); process.exit(0); }
  // A normal end: the steps finish, the app quits through quitCleanly (final save).
  allWins[0].webContents.emit('did-finish-load');
  setTimeout(() => { out('EXIT', 'timeout'); process.exit(0); }, 15000).unref();
})();
