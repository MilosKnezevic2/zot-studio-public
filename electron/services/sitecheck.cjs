'use strict';
// Site check: opens every page of a website (normally the project's dev server) in a hidden,
// locked-down window at a list of screen widths and returns the layout problems per page path.
// Channels: site:scan, site:cancel. Event: site:progress. Nothing in here throws to the caller.
const fs = require('fs');
const path = require('path');

const PARTITION = 'sitecheck'; // in-memory session (no persist: prefix): nothing is written to disk
const MAX_PARALLEL = 2;
let IDLE_MS = 60000;
const LOAD_MS = 15000;
const SETTLE_MS = 3000;
const AUDIT_MS = 5000;
const SITEMAP_MS = 2000;
const SITEMAP_MAX = 200;
const MAX_PAGES_HARD = 200;
const MAX_WIDTHS = 12;
const MAX_KNOWN = 2000;

const SKIP_PREFIX = /^\/(api|_next|assets|_nuxt|_astro|@vite|@fs|@id|__vite[\w-]*|node_modules)(\/|$)/i;
const FILE_EXT = /\.(pdf|zip|rar|7z|gz|tar|tgz|dmg|exe|msi|apk|jpe?g|png|gif|svg|webp|avif|ico|bmp|tiff?|mp4|webm|mov|avi|mkv|mp3|wav|ogg|m4a|flac|xml|json|txt|csv|rss|atom|js|mjs|css|map|woff2?|ttf|otf|eot|docx?|xlsx?|pptx?|ics|vcf|wasm)$/i;
const TYPE_ORDER = { overflow: 0, break: 1, toobig: 2, tap: 3, zoom: 4, small: 5, alt: 6 };

const noop = () => {};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function defer() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);

// ---------- plain helpers (no Electron needed) ----------

function emptyResult(error) {
  const r = { ok: !error, issues: [], pages: [], failed: [], widths: [], cancelled: false, pagesTruncated: false, ms: 0 };
  if (error) r.error = error;
  return r;
}

/** Only http and https may be checked. Returns { ok, origin, startUrl } or { ok: false, error }. */
function parseTarget(baseUrl, startPath) {
  let raw = typeof baseUrl === 'string' ? baseUrl.trim() : '';
  if (!raw) return { ok: false, error: 'No website address was given.' };
  if (raw.length > 2000) return { ok: false, error: 'The website address is too long.' };
  // "localhost:3000" is what people type: read it as http://localhost:3000
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && /^(localhost|[\w-]+(\.[\w-]+)+)(:\d{1,5})?(\/.*)?$/i.test(raw)) raw = 'http://' + raw;
  let u;
  try { u = new URL(raw); } catch { return { ok: false, error: 'This is not a valid website address: ' + raw.slice(0, 80) }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: `Only http and https addresses can be checked (this one starts with ${u.protocol.slice(0, 20)}).` };
  }
  if (!u.hostname) return { ok: false, error: 'This is not a valid website address: ' + raw.slice(0, 80) };
  const sp = typeof startPath === 'string' && startPath.trim() ? startPath.trim() : '/';
  if (!sp.startsWith('/') || sp.startsWith('//') || sp.includes('\\')) return { ok: false, error: 'The start page must be a path that begins with one slash, for example /team.' };
  let start;
  try { start = new URL(u.origin + u.pathname.replace(/\/+$/, '') + sp); } catch { return { ok: false, error: 'The start page is not a valid path.' }; }
  if (start.origin !== u.origin) return { ok: false, error: 'The start page must be on the same website.' };
  return { ok: true, origin: u.origin, startUrl: start.origin + start.pathname };
}

/** `/team/` and `/team` are one page. */
function normPath(pathname) {
  const p = String(pathname || '/').replace(/\/+$/, '');
  return p || '/';
}

/** A link worth visiting: same origin, a page (not a file), not an internal path. Query and hash are dropped. */
function linkToPage(href, origin) {
  let u;
  try { u = new URL(href); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null; // mailto:, tel:, javascript: ...
  if (u.origin !== origin) return null;
  if (SKIP_PREFIX.test(u.pathname) || FILE_EXT.test(u.pathname)) return null;
  return { key: normPath(u.pathname), url: u.origin + u.pathname };
}

function cleanWidths(widths) {
  const list = Array.isArray(widths) ? widths : [];
  return [...new Set(list.map(w => Math.round(+w)).filter(w => w >= 200 && w <= 4000))].sort((a, b) => a - b).slice(0, MAX_WIDTHS);
}

function parseSitemap(xml, origin) {
  const out = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m;
  let guard = 0;
  while ((m = re.exec(String(xml || ''))) && guard++ < 5000 && out.length < SITEMAP_MAX) {
    const href = m[1].replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/');
    if (linkToPage(href, origin)) out.push(href);
  }
  return out;
}

/** One row per (page, type, label) with the widths where it happens: same rule as scanSite in the mockup. */
function mergeIssue(merged, page, it, w) {
  if (!it || typeof it.type !== 'string' || typeof it.label !== 'string') return;
  const key = page.path + '|' + it.type + '|' + it.label;
  const amount = Number(it.amount) || 0;
  const count = Number(it.count) || 1;
  const prev = merged.get(key);
  if (prev) {
    if (!prev.widths.includes(w)) prev.widths.push(w);
    if (amount > prev.amount) { prev.amount = amount; prev.msg = String(it.msg || ''); prev.worstW = w; }
    prev.count = Math.max(prev.count, count);
    return;
  }
  merged.set(key, {
    id: key, route: page.path, path: page.path, title: page.title,
    type: it.type, sev: it.sev === 'error' ? 'error' : 'warn', label: it.label, sel: String(it.sel || ''),
    sitePath: String(it.path || ''), msg: String(it.msg || ''), amount, count, widths: [w], worstW: w,
  });
}

function sortIssues(list, order) {
  const idx = new Map(order.map((p, i) => [p, i]));
  const at = (p) => (idx.has(p) ? idx.get(p) : 1e9);
  const ty = (t) => (t in TYPE_ORDER ? TYPE_ORDER[t] : 9);
  return list.sort((a, b) => (at(a.route) - at(b.route)) || ((a.sev === 'error' ? 0 : 1) - (b.sev === 'error' ? 0 : 1)) || (ty(a.type) - ty(b.type)));
}

function loadErrorText(e, origin) {
  const code = String((e && e.code) || '');
  if (code === 'ERR_CONNECTION_REFUSED') return `Nothing answers at ${origin} (connection refused). Is the dev server running?`;
  if (code === 'ERR_NAME_NOT_RESOLVED') return 'The address could not be found.';
  if (code === 'ERR_CONNECTION_TIMED_OUT' || code === 'ERR_TIMED_OUT') return 'The server did not answer in time.';
  if (code === 'ERR_INTERNET_DISCONNECTED' || code === 'ERR_ADDRESS_UNREACHABLE') return 'The server could not be reached.';
  if (code === 'ERR_CONNECTION_RESET' || code === 'ERR_EMPTY_RESPONSE' || code === 'ERR_CONNECTION_CLOSED') return 'The server closed the connection without an answer.';
  if (code.startsWith('ERR_CERT') || code.startsWith('ERR_SSL')) return 'The secure connection failed (certificate problem).';
  if (code === 'ERR_ABORTED') return 'The page stopped loading before it was ready.';
  if (code === 'ERR_TOO_MANY_REDIRECTS') return 'The page redirects in a circle.';
  return 'The page could not be loaded' + (code ? ` (${code}).` : ': ' + errText(e));
}

// ---------- scripts that run inside the checked page ----------

// Silences everything that could open a dialog or a window. Installed before any page script runs.
const QUIET_JS = '(function(){try{var n=function(){};window.alert=n;window.confirm=function(){return false};' +
  'window.prompt=function(){return null};window.print=n;window.open=function(){return null};}catch(e){}})()';

// Waits until the page is settled (fonts, two frames, 150 ms; never longer than 3 s), then returns its links.
// Every wait has its own timer because a hidden window is not guaranteed to get animation frames.
const SETTLE_JS = `new Promise(function (resolve) {
  var done = false;
  var collect = function () {
    var out = { url: '', title: '', type: '', links: [] };
    try {
      out.url = String(location.href);
      out.title = String(document.title || '').slice(0, 200);
      out.type = String(document.contentType || '');
      var list = document.querySelectorAll('a[href]');
      var seen = {};
      for (var i = 0; i < list.length && i < 5000 && out.links.length < 1500; i++) {
        var a = list[i];
        if (a.hasAttribute('download')) continue;
        var h = a.getAttribute('href');
        if (!h || h.charAt(0) === '#') continue;
        try { h = new URL(h, document.baseURI).href; } catch (e) { continue; }
        if (h.length > 2000 || seen[h]) continue;
        seen[h] = 1;
        out.links.push(h);
      }
    } catch (e) { out.error = String(e && e.message || e); }
    return out;
  };
  var fin = function () { if (!done) { done = true; resolve(collect()); } };
  var frame = function (cb) {
    var d = false;
    var go = function () { if (!d) { d = true; cb(); } };
    try { requestAnimationFrame(go); } catch (e) {}
    setTimeout(go, 50);
  };
  var afterFonts = function () { frame(function () { frame(function () { setTimeout(fin, 150); }); }); };
  var started = false;
  var next = function () { if (!started) { started = true; afterFonts(); } };
  setTimeout(fin, ${SETTLE_MS});
  setTimeout(next, 2000);
  try { document.fonts && document.fonts.ready ? document.fonts.ready.then(next, next) : next(); } catch (e) { next(); }
})`;

// Waits for the new viewport width to arrive (at least two frames, at most 600 ms).
function widthWaitJs(w, mobile) {
  return `new Promise(function (resolve) {
  var n = 0, t0 = Date.now();
  var frame = function (cb) {
    var d = false;
    var go = function () { if (!d) { d = true; cb(); } };
    try { requestAnimationFrame(go); } catch (e) {}
    setTimeout(go, 34);
  };
  var tick = function () {
    n++;
    if ((n >= 2 && window.innerWidth === ${w}) || (${mobile ? 'true' : 'false'} && n >= 4 && screen.width === ${w}) || Date.now() - t0 > 600) resolve(window.innerWidth);
    else frame(tick);
  };
  frame(tick);
})`;
}

let auditSource = null;
function getAuditSource() {
  if (auditSource == null) {
    const src = fs.readFileSync(path.join(__dirname, 'audit-inject.js'), 'utf8');
    if (!/function\s/.test(src)) throw new Error('audit-inject.js is empty');
    auditSource = src;
  }
  return auditSource;
}

// ---------- Electron: hidden windows ----------

let electronMod = null;
function electron() {
  if (!electronMod) {
    const e = require('electron');
    if (!e || typeof e === 'string' || !e.BrowserWindow) throw new Error('The site check only works inside the app.');
    electronMod = e;
  }
  return electronMod;
}

const slots = new Set(); // every hidden window that exists
const idle = [];         // windows waiting for the next scan
const ownWindows = new WeakSet(); // every window this service ever made, alive or not
let sessionReady = false;
let appHooked = false;

const slotOf = (wc) => { for (const s of slots) if (s.wc === wc) return s; return null; };
const sameOrigin = (url, origin) => { try { return !!origin && new URL(url).origin === origin; } catch { return false; } };
const isLocalHost = (url) => { try { return /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(new URL(url).hostname) || /\.localhost$/i.test(new URL(url).hostname); } catch { return false; } };

function abortSoon(nav) {
  // The load normally ends by itself right after a blocked redirect or download. If it does not, do not wait 15 s.
  if (nav && !nav.timer) nav.timer = setTimeout(() => nav.abort.resolve({ aborted: true }), 400);
}

function ensureSession() {
  const { session } = electron();
  const ses = session.fromPartition(PARTITION);
  if (sessionReady) return ses;
  sessionReady = true;
  ses.on('will-download', (e, item, wc) => {
    e.preventDefault();
    // This event can arrive after the load already failed, when the next page is loading: match it by address.
    const s = slotOf(wc);
    if (!s || !s.nav) return;
    let chain = [];
    try { chain = item.getURLChain().concat(item.getURL()); } catch { /* item gone */ }
    if (chain.length && !chain.includes(s.nav.url)) return;
    s.nav.download = true;
    s.nav.downloadSeen.resolve();
    abortSoon(s.nav);
  });
  // Camera, location, notifications, fullscreen, pointer lock, opening other programs: all refused.
  ses.setPermissionRequestHandler((_wc, _permission, cb) => { try { cb(false); } catch { /* answered twice */ } });
  ses.setPermissionCheckHandler(() => false);
  try { ses.setDevicePermissionHandler(() => false); } catch { /* older Electron */ }
  return ses;
}

function ensureAppHooks() {
  if (appHooked) return;
  appHooked = true;
  const { app, BrowserWindow } = electron();
  app.on('before-quit', dispose);
  app.on('will-quit', dispose);
  // A hidden check window must never keep the app alive: when the last real window closes, ours go too.
  const watch = (w) => {
    try {
      w.once('closed', () => {
        if (ownWindows.has(w)) return; // one of ours going away is not the app closing
        try { if (BrowserWindow.getAllWindows().every(x => ownWindows.has(x))) dispose(); } catch { /* quitting */ }
      });
    } catch { /* destroyed */ }
  };
  app.on('browser-window-created', (_e, w) => watch(w));
  for (const w of BrowserWindow.getAllWindows()) watch(w);
}

function createSlot() {
  const { BrowserWindow } = electron();
  ensureSession();
  ensureAppHooks();
  const win = new BrowserWindow({
    show: false, width: 1280, height: 900, focusable: false, skipTaskbar: true, title: 'Site check',
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true, images: true,
      partition: PARTITION, backgroundThrottling: false, webSecurity: true, disableDialogs: true,
      spellcheck: false, webviewTag: false, navigateOnDragDrop: false, devTools: false,
      autoplayPolicy: 'document-user-activation-required',
    },
  });
  ownWindows.add(win);
  const wc = win.webContents;
  const slot = { win, wc, origin: null, nav: null, dead: defer(), gone: false, ready: Promise.resolve(), idleTimer: null };
  slots.add(slot);
  const die = (why) => { slot.gone = true; slot.dead.resolve(why); };

  win.on('show', () => { try { win.hide(); } catch { /* destroyed */ } }); // belt and braces: it is never shown
  win.on('closed', () => {
    slots.delete(slot);
    const i = idle.indexOf(slot);
    if (i >= 0) idle.splice(i, 1);
    clearTimeout(slot.idleTimer);
    die('was closed');
  });
  win.on('unresponsive', () => die('stopped responding'));
  wc.on('render-process-gone', (_e, d) => die('crashed' + (d && d.reason ? ` (${d.reason})` : '')));

  try { wc.setAudioMuted(true); } catch { /* destroyed */ }
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, url) => { if (!sameOrigin(url, slot.origin)) e.preventDefault(); });
  wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => {
    if (isMainFrame === false || sameOrigin(url, slot.origin)) return;
    e.preventDefault();
    if (slot.nav) {
      try { slot.nav.blocked = new URL(url).origin; } catch { slot.nav.blocked = 'another address'; }
      abortSoon(slot.nav);
    }
  });
  // Frames inside the page may show other websites (videos, maps) but never other kinds of addresses.
  wc.on('will-frame-navigate', (e) => {
    try {
      if (e.isMainFrame) return;
      if (!/^(https?|about|blob|data):/i.test(String(e.url))) e.preventDefault();
    } catch { /* ignore */ }
  });
  wc.on('did-navigate', (_e, url, code) => {
    if (!slot.nav || /^about:/i.test(String(url))) return;
    slot.nav.committed = true;
    slot.nav.status = Number(code) || 0;
  });
  wc.on('will-prevent-unload', (e) => e.preventDefault()); // a "leave this page?" question never blocks us
  wc.on('login', (e, _details, _auth, cb) => { e.preventDefault(); try { cb(); } catch { /* ignore */ } });
  wc.on('select-bluetooth-device', (e, _list, cb) => { e.preventDefault(); try { cb(''); } catch { /* ignore */ } });
  // Local dev servers often use a self-signed certificate. Everything else must have a valid one.
  wc.on('certificate-error', (e, url, _error, _cert, cb) => {
    if (isLocalHost(url) && sameOrigin(url, slot.origin)) { e.preventDefault(); cb(true); } else cb(false);
  });
  wc.on('dom-ready', () => { wc.executeJavaScript(QUIET_JS, false).catch(noop); });
  // The same script, but installed before the page's own scripts run. Best effort: the app works without it.
  try {
    wc.debugger.attach('1.3');
    wc.debugger.on('message', (_e, method, params) => {
      if (method === 'Page.javascriptDialogOpening') {
        wc.debugger.sendCommand('Page.handleJavaScriptDialog', { accept: !!params && params.type === 'beforeunload' }).catch(noop);
      }
    });
    wc.debugger.sendCommand('Page.enable').catch(noop);
    wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: QUIET_JS }).catch(noop);
  } catch { /* no debugger: dialogs are still off (disableDialogs) and dom-ready installs the script */ }
  return slot;
}

function destroySlot(slot) {
  if (!slot) return;
  clearTimeout(slot.idleTimer);
  slot.gone = true;
  slots.delete(slot);
  const i = idle.indexOf(slot);
  if (i >= 0) idle.splice(i, 1);
  try { if (!slot.win.isDestroyed()) slot.win.destroy(); } catch { /* already gone */ }
  slot.dead.resolve('was closed');
}

const alive = (slot) => { try { return !!slot && !slot.gone && !slot.win.isDestroyed() && !slot.wc.isDestroyed() && !slot.wc.isCrashed(); } catch { return false; } };

/** Parks a healthy window on a blank page for the next scan; it is destroyed after 60 s without work. */
function releaseSlot(slot) {
  if (!alive(slot)) return destroySlot(slot);
  try {
    slot.origin = null;
    slot.nav = null;
    try { slot.wc.disableDeviceEmulation(); } catch { /* ignore */ }
    slot.ready = Promise.race([slot.wc.loadURL('about:blank').then(noop, noop), sleep(1500)]);
    slot.idleTimer = setTimeout(() => destroySlot(slot), IDLE_MS);
    if (slot.idleTimer.unref) slot.idleTimer.unref();
    idle.push(slot);
  } catch { destroySlot(slot); }
}

// Waits for a promise, but never longer than `ms`, and stops at once when the scan is cancelled or the window dies.
function guard(job, slot, promise, ms) {
  return new Promise(resolve => {
    let fin = false;
    const done = (v) => { if (fin) return; fin = true; clearTimeout(t); resolve(v); };
    const t = setTimeout(() => done({ timeout: true }), ms);
    if (job.cancelled) return done({ cancelled: true });
    if (slot && slot.gone) { slot.dead.promise.then(why => done({ gone: why })); return; }
    Promise.resolve(promise).then(v => done({ ok: true, value: v }), e => done({ error: e }));
    job.abort.promise.then(() => done({ cancelled: true }));
    if (slot) slot.dead.promise.then(why => done({ gone: why }));
  });
}

async function acquireSlot(job) {
  while (idle.length) {
    const s = idle.pop();
    clearTimeout(s.idleTimer);
    if (!alive(s)) { destroySlot(s); continue; }
    const r = await guard(job, s, s.ready, 2000);
    if (r.cancelled) { destroySlot(s); return null; }
    if (r.gone || !alive(s)) { destroySlot(s); continue; }
    return s;
  }
  return job.cancelled ? null : createSlot();
}

async function loadPage(job, slot, url) {
  const nav = { url, committed: false, status: 0, blocked: '', download: false, downloadSeen: defer(), abort: defer(), timer: null };
  slot.nav = nav;
  let p;
  try { p = slot.wc.loadURL(url); } catch (e) { p = Promise.reject(e); }
  const settled = p.then(() => ({ loaded: true }), e => ({ err: e }));
  const r = await guard(job, slot, Promise.race([settled, nav.abort.promise]), LOAD_MS);
  clearTimeout(nav.timer);
  if (r.cancelled) return { cancelled: true };
  if (r.gone) return { ok: false, gone: true, msg: `The page ${r.gone} while it was loading.`, recycle: true };
  if (r.timeout) {
    try { slot.wc.stop(); } catch { /* destroyed */ }
    return { ok: false, msg: `The page did not finish loading within ${LOAD_MS / 1000} seconds.`, recycle: true };
  }
  const v = r.value || {};
  // The page sent the browser on to another page of the site with a script before it had finished loading
  // (a start page that forwards to /en/, a login check): that is a page move, not a failed load. Wait for the new page.
  if (v.err && nav.committed && !nav.blocked && !nav.download && /ERR_ABORTED/.test(String(v.err.code || v.err.message))) {
    const end = Date.now() + LOAD_MS;
    await sleep(60);
    while (!job.cancelled && alive(slot) && slot.wc.isLoading() && Date.now() < end) await sleep(50);
    if (job.cancelled) return { cancelled: true };
    if (!alive(slot)) return { ok: false, gone: true, msg: 'The page was closed while it was loading.', recycle: true };
    if (slot.wc.isLoading()) { try { slot.wc.stop(); } catch { /* destroyed */ } return { ok: false, msg: `The page did not finish loading within ${LOAD_MS / 1000} seconds.`, recycle: true }; }
    v.err = null;
  }
  // A download is refused first and announced a moment later: give that announcement a short time to arrive.
  if (v.err && !nav.committed && !nav.blocked && !nav.download && /ERR_FAILED|ERR_ABORTED/.test(String(v.err.code || v.err.message))) {
    const d = await guard(job, slot, nav.downloadSeen.promise, 300);
    if (d.cancelled) return { cancelled: true };
  }
  if (nav.blocked) return { ok: false, msg: `The page redirects to another website (${nav.blocked}). It was not followed.`, recycle: !!v.aborted };
  if (nav.download) return { ok: false, msg: 'This address is a file download, not a page.', recycle: !!v.aborted };
  if (nav.status >= 400) return { ok: false, status: nav.status, msg: `The page answered with error ${nav.status}.` };
  if (v.err && /ERR_HTTP_RESPONSE_CODE_FAILURE/.test(String(v.err.code || v.err.message))) return { ok: false, msg: 'The page answered with an error and no content.' };
  // A bare ERR_FAILED before anything arrived is what a window reports whose renderer is still going down
  // (seen on the page right after one that crashed): worth one more try in a fresh window.
  if (v.err) return { ok: false, msg: loadErrorText(v.err, job.origin), again: !nav.committed && /ERR_FAILED/.test(String(v.err.code || v.err.message)) };
  if (!nav.committed) return { ok: false, msg: 'This address did not open as a page.', recycle: true };
  if (nav.status >= 400) return { ok: false, status: nav.status, msg: `The page answered with error ${nav.status}.` };
  return { ok: true, status: nav.status || 200 };
}

async function fetchSitemap(origin) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), SITEMAP_MS);
  try {
    const ses = ensureSession();
    const doFetch = typeof ses.fetch === 'function' ? ses.fetch.bind(ses) : electron().net.fetch;
    const res = await doFetch(origin + '/sitemap.xml', { signal: ctl.signal, credentials: 'omit', cache: 'no-store' });
    if (!res || !res.ok) return [];
    if (res.url && !sameOrigin(res.url, origin)) return [];
    if (Number(res.headers.get('content-length')) > 3e6) return [];
    const text = await res.text();
    return parseSitemap(text.slice(0, 3e6), origin);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    try { ctl.abort(); } catch { /* ignore */ }
  }
}

// ---------- one scan ----------

async function runJob(job) {
  const t0 = Date.now();
  const res = job.result;
  const { origin, widths: ws, maxPages, touchMaxWidth } = job;
  const merged = new Map();
  const order = [];           // page paths in the order they were visited
  const known = new Set();    // every path that is queued or visited
  const checked = new Set();  // paths that were measured
  const queue = [];
  let slot = null;
  let visited = 0;
  let step = 0;
  const add = (href) => {
    const l = linkToPage(href, origin);
    if (!l || known.has(l.key) || known.size >= MAX_KNOWN) return;
    known.add(l.key);
    queue.push(l);
  };
  const progress = (p) => {
    try {
      const total = Math.max(1, Math.min(maxPages, visited + queue.length)) * ws.length;
      job.onProgress({ id: job.id, done: Math.min(step, total), total, path: p });
    } catch { /* a broken listener must not stop the scan */ }
  };
  const drop = () => { destroySlot(slot); slot = null; };

  try {
    const source = getAuditSource();
    const start = new URL(job.startUrl);
    known.add(normPath(start.pathname));
    queue.push({ key: normPath(start.pathname), url: job.startUrl });
    let sitemap = fetchSitemap(origin);

    while (!job.cancelled) {
      if (!queue.length && sitemap) {
        // Pages that only the sitemap knows come after the crawled ones.
        const sm = await guard(job, null, sitemap, SITEMAP_MS + 500);
        sitemap = null;
        if (sm.ok && Array.isArray(sm.value)) sm.value.forEach(add);
      }
      if (!queue.length || job.cancelled) break;
      if (visited >= maxPages) { res.pagesTruncated = true; break; }

      const pg = queue.shift();
      visited++;
      order.push(pg.key);
      progress(pg.key);
      const fail = (msg, status) => { res.failed.push(status ? { path: pg.key, msg, status } : { path: pg.key, msg }); };
      const skipSteps = (from) => { step += Math.max(0, ws.length - from); };

      if (!alive(slot)) { drop(); slot = await acquireSlot(job); }
      if (!slot) break;
      slot.origin = origin;

      let L = await loadPage(job, slot, pg.url);
      if ((L.gone || L.again) && !job.cancelled) {
        // The window died before the page was even there. Seen right after another page crashed: the fresh
        // window can be handed the renderer that is still going down. Try this page once more in a new window.
        drop();
        await guard(job, null, sleep(200), 500);
        slot = await acquireSlot(job);
        if (!slot) break;
        slot.origin = origin;
        L = await loadPage(job, slot, pg.url);
      }
      if (L.cancelled) break;
      if (!L.ok) {
        fail(L.msg, L.status);
        skipSteps(0);
        if (L.recycle) drop();
        if (visited === 1) { res.ok = false; res.error = `Could not open ${pg.url}. ${L.msg}`; break; }
        continue;
      }

      // Let the page settle and read its links. One retry: pages that redirect with a script right away.
      let S = await guard(job, slot, slot.wc.executeJavaScript(SETTLE_JS, true), SETTLE_MS + 1500);
      if (S.error && !job.cancelled && alive(slot)) {
        for (let i = 0; i < 40 && !job.cancelled && alive(slot) && slot.wc.isLoading(); i++) await sleep(50);
        S = await guard(job, slot, slot.wc.executeJavaScript(SETTLE_JS, true), SETTLE_MS + 1500);
      }
      if (S.cancelled) break;
      if (!S.ok) {
        fail(S.gone ? `The page ${S.gone}.` : S.timeout ? 'The page stopped responding after it loaded.' : 'The page could not be read: ' + errText(S.error));
        skipSteps(0);
        drop();
        continue;
      }
      const info = S.value && typeof S.value === 'object' ? S.value : {};
      if (!sameOrigin(info.url, origin)) { fail('The page moved to another website. It was not checked.'); skipSteps(0); drop(); continue; }
      if (info.type && !/html/i.test(String(info.type))) { skipSteps(0); continue; } // an image or a text file: not a page
      const page = { path: pg.key, title: String(info.title || '').slice(0, 200), status: L.status };
      const finalKey = normPath(new URL(info.url).pathname);
      if (finalKey !== pg.key) {
        // The server sent us to another page of the same site: report it under its real path, once.
        if (checked.has(finalKey)) { order.pop(); skipSteps(0); continue; }
        page.path = finalKey;
        order[order.length - 1] = finalKey;
        known.add(finalKey);
        const qi = queue.findIndex(q => q.key === finalKey);
        if (qi >= 0) queue.splice(qi, 1);
      }
      checked.add(page.path);
      if (Array.isArray(info.links)) info.links.forEach(add);

      let broken = '';
      let auditError = '';
      let measured = 0;
      let wi = 0;
      for (; wi < ws.length && !job.cancelled; wi++) {
        const w = ws[wi];
        const touch = w <= touchMaxWidth;
        const size = { width: w, height: w < 600 ? 800 : 900 };
        try {
          slot.wc.enableDeviceEmulation({ screenPosition: touch ? 'mobile' : 'desktop', screenSize: size, viewSize: size, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 1, scale: 1 });
        } catch (e) { auditError = errText(e); }
        const W = await guard(job, slot, slot.wc.executeJavaScript(widthWaitJs(w, touch), true), 1500);
        if (W.cancelled) break;
        if (W.gone || W.timeout) { broken = W.gone ? `The page ${W.gone}.` : `The page stopped responding at ${w} px.`; break; }
        const A = await guard(job, slot, slot.wc.executeJavaScript('(' + source + ')(' + JSON.stringify({ touch }) + ')', true), AUDIT_MS);
        if (A.cancelled) break;
        if (A.gone || A.timeout) { broken = A.gone ? `The page ${A.gone}.` : `The check took longer than ${AUDIT_MS / 1000} seconds at ${w} px.`; break; }
        const out = A.ok && A.value && typeof A.value === 'object' ? A.value : null;
        if (!out || out.failed) auditError = out ? String(out.failed) : errText(A.error);
        else {
          measured++;
          if (out.partial) page.partial = true;
          if (out.ms > (page.auditMs || 0)) page.auditMs = out.ms;
          if (Array.isArray(out.issues)) for (const it of out.issues.slice(0, 500)) mergeIssue(merged, page, it, w);
        }
        step++;
        progress(page.path);
      }
      if (job.cancelled) break;
      if (broken) { fail(broken); skipSteps(wi); drop(); continue; }
      try { slot.wc.disableDeviceEmulation(); } catch { /* destroyed */ }
      if (!measured) { fail('The checks could not run on this page: ' + (auditError || 'no result')); continue; }
      res.pages.push(page);
    }
  } catch (e) {
    res.ok = false;
    res.error = 'The site check failed: ' + errText(e);
  } finally {
    // A cancelled or broken scan never hands its window on: it may still be busy with the old page.
    if (slot) { if (job.cancelled || !res.ok) destroySlot(slot); else releaseSlot(slot); }
  }
  res.issues = sortIssues([...merged.values()], order);
  res.cancelled = !!job.cancelled;
  res.ms = Date.now() - t0;
  return res;
}

// ---------- queue: one scan per id, two at a time ----------

const jobs = new Map(); // id -> newest job with that id
const waiting = [];
let running = 0;
let autoId = 0;

function finish(job, res) {
  if (job.done) return;
  job.done = true;
  if (jobs.get(job.id) === job) jobs.delete(job.id);
  res.ms = Date.now() - job.t0;
  // After a cancel nothing stays behind: parked windows go too when no other scan needs them.
  if (job.cancelled && running === 0 && waiting.length === 0) for (const s of [...idle]) destroySlot(s);
  job.resolve(res);
}

function pump() {
  while (running < MAX_PARALLEL && waiting.length) {
    const job = waiting.shift();
    if (job.done || job.cancelled) continue;
    job.started = true;
    running++;
    runJob(job).then(res => res, e => Object.assign(job.result, { ok: false, error: 'The site check failed: ' + errText(e) }))
      .then(res => { running--; finish(job, res); pump(); });
  }
}

function cancelJob(job) {
  if (!job || job.done || job.cancelled) return false;
  job.cancelled = true;
  job.abort.resolve();
  if (!job.started) {
    const i = waiting.indexOf(job);
    if (i >= 0) waiting.splice(i, 1);
    job.result.cancelled = true;
    finish(job, job.result);
  }
  return true;
}

/**
 * scan({ id, baseUrl, widths, maxPages = 25, startPath = '/', touchMaxWidth = 1023 }, { onProgress })
 * Always resolves, never rejects:
 * { ok, error?, issues, pages: [{ path, title, status, partial?, auditMs? }], failed: [{ path, msg, status? }],
 *   widths, cancelled, pagesTruncated, ms }
 */
function scan(opts, hooks) {
  const t0 = Date.now();
  return new Promise(resolve => {
    const bad = (msg) => { const r = emptyResult(msg); r.ms = Date.now() - t0; resolve(r); };
    try {
      const o = opts && typeof opts === 'object' ? opts : {};
      const target = parseTarget(o.baseUrl, o.startPath);
      if (!target.ok) return bad(target.error);
      const widths = cleanWidths(o.widths);
      if (!widths.length) return bad('Choose at least one screen width between 200 and 4000 px.');
      electron(); // fails here with a clear message when there is no Electron
      const maxPages = Math.min(MAX_PAGES_HARD, Math.max(1, Math.round(+o.maxPages) || 25));
      const touchMaxWidth = Number.isFinite(+o.touchMaxWidth) && o.touchMaxWidth != null ? +o.touchMaxWidth : 1023;
      const id = o.id != null && String(o.id) ? String(o.id).slice(0, 200) : 'scan-' + (++autoId);
      const onProgress = hooks && typeof hooks.onProgress === 'function' ? hooks.onProgress : noop;
      const result = emptyResult();
      result.widths = widths;
      const job = { id, t0, origin: target.origin, startUrl: target.startUrl, widths, maxPages, touchMaxWidth, onProgress, result, resolve, abort: defer(), cancelled: false, started: false, done: false };
      cancelJob(jobs.get(id)); // a new scan with the same id replaces the old one
      jobs.set(id, job);
      waiting.push(job);
      pump();
    } catch (e) {
      bad('The site check could not start: ' + errText(e));
    }
  });
}

/** Stops the scan with this id. Its scan() promise resolves with cancelled: true. */
function cancel(id) {
  try {
    const job = id != null ? jobs.get(String(id)) : null;
    return { ok: true, cancelled: cancelJob(job) };
  } catch (e) {
    return { ok: false, error: errText(e) };
  }
}

/** Cancels everything and destroys every hidden window (app quit, tests). */
function dispose() {
  try {
    for (const job of [...jobs.values(), ...waiting]) cancelJob(job);
    for (const s of [...slots]) destroySlot(s);
  } catch { /* quitting */ }
  return { ok: true };
}

function register(handle, ctx) {
  const emit = (payload) => { try { ctx.emit('site:progress', payload); } catch { /* window gone */ } };
  handle('site:scan', async (payload) => scan(payload, { onProgress: emit }));
  handle('site:cancel', async (payload) => cancel(payload && payload.id));
  try { ensureAppHooks(); } catch { /* not in Electron: plain functions still work */ }
}

module.exports = {
  register, scan, cancel, dispose,
  // plain helpers, testable with node alone
  parseTarget, normPath, linkToPage, cleanWidths, parseSitemap, mergeIssue, sortIssues, emptyResult,
  windowCount: () => slots.size,
  setIdleMs: (ms) => { IDLE_MS = Math.max(50, +ms || 60000); }, // tests only
};
