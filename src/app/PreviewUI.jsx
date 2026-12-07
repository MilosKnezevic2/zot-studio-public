// The real dev server, live preview and responsive testing UI.
// Look and layout come from the approved mockup (src/mockup/Preview.jsx, Panels.jsx, StatusBar.jsx);
// the page is the person's own site from their dev server, shown in an Electron <webview>.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft, ArrowRight, RotateCw, Lock, ExternalLink, Smartphone, Tablet, Laptop, Monitor, Plus, Check, TriangleAlert,
  AppWindow, ScanSearch, MonitorSmartphone, Play, ChevronDown, ChevronRight, CircleAlert, Copy, Sparkles, RefreshCw,
  CircleCheck, LoaderCircle, X, Square, Wifi, ShieldAlert, Terminal, Search, Save, RotateCcw, Download, Package,
} from 'lucide-react';
import { I, useSize, Tip, Pop, MenuItem, Modal, Resizer, copyText, useStoredNumber, store } from '../mockup/ui.jsx';
import { deviceLibrary, saveMyDevices, defaultDevices, cleanDevices } from '../mockup/devices.js';
import { api, on } from './api.js';
import './preview-extra.css';

/* ================================================================ helpers */
export const MIN_W = 320, MAX_W = 2560;
export const KIND_ICON = { phone: Smartphone, tablet: Tablet, laptop: Laptop, desktop: Monitor };
export const clampW = (n) => Math.max(MIN_W, Math.min(MAX_W, Math.round(+n) || MIN_W));
export const arr = (v) => (Array.isArray(v) ? v : []);
export const str = (v) => (v == null ? '' : String(v));
const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
const validPort = (v) => { const n = Math.round(+v); return n >= 1 && n <= 65535 ? n : 0; };
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const subscribe = (channel, cb) => { const off = on(channel, cb); return typeof off === 'function' ? off : () => {}; };

export function originOf(url) {
  try { const u = new URL(String(url)); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; }
}
// What the person typed (or what was stored) as a path of the site, or a full http(s) address.
export function cleanPath(p) {
  let s = str(p).trim().slice(0, 2000);
  if (!s) return '/';
  if (isHttp(s)) return s;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (s[0] !== '/') s = '/' + s;
  return s;
}
export function joinUrl(origin, path) {
  const p = cleanPath(path);
  return isHttp(p) ? p : str(origin) + p;
}
// The part of an address shown in the address field: the path on the site, or everything when it left the site.
export function pathOfUrl(url, origin) {
  try {
    const u = new URL(String(url));
    if (u.origin !== origin) return u.href;
    return (u.pathname || '/') + u.search + u.hash;
  } catch { return '/'; }
}
// Two addresses are the same page when they differ only by query, hash or a trailing slash.
export function pageKey(p) {
  let s = str(p);
  try { if (isHttp(s)) s = new URL(s).pathname; } catch { /* keep as typed */ }
  s = s.split('#')[0].split('?')[0];
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s || '/';
}
export const onPage = (it, cur) => !!it && pageKey(it.path != null ? it.path : it.route) === pageKey(cur);

export function getSetting(settings, key) {
  if (!settings || typeof settings !== 'object') return undefined;
  if (key in settings) return settings[key];
  let v = settings;
  for (const part of key.split('.')) { if (!v || typeof v !== 'object') return undefined; v = v[part]; }
  return v;
}

export function useAlive() {
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return alive;
}

// One drag at a time. Ends on mouseup, when the window loses focus, and when the component goes away.
export function useDrag() {
  const live = useRef(null);
  useEffect(() => () => { if (live.current) live.current(); }, []);
  return useCallback((e, onMove, cls = 'resizing') => {
    if (!e || e.button !== 0) return;
    e.preventDefault();
    if (live.current) live.current();
    const sx = e.clientX, sy = e.clientY;
    document.body.classList.add(cls);
    const move = (ev) => { try { onMove(ev.clientX - sx, ev.clientY - sy, ev); } catch { /* a drag must never throw */ } };
    const up = () => {
      document.body.classList.remove(cls);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', up);
      live.current = null;
    };
    live.current = up;
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', up);
  }, []);
}

/* ------------------------------------------------- what the person is looking at (awareness:view)
   One object per window. Parts are merged in from wherever the state lives; the whole view is sent at most once
   every 700 ms and only when it changed. While a width or height drag is going on nothing is sent: the final
   size goes out once the drag ends. */
const VIEW_MS = 700;
const view = { source: 'main' };
let viewSent = '', viewAt = 0, viewTimer = null;
const dragging = () => { try { return /\bresizing/.test(document.body ? document.body.className : ''); } catch { return false; } };
function flushView() {
  viewTimer = null;
  if (dragging()) { viewTimer = setTimeout(flushView, 250); return; }
  if (typeof view.projectCwd !== 'string') return; // '' = no project open (a chat without a folder)
  if (!view.projectCwd && !viewSent) return;
  let s = '';
  try { s = JSON.stringify(view); } catch { return; }
  if (s === viewSent) return;
  viewSent = s; viewAt = Date.now();
  try { api('awareness:view', JSON.parse(s)).catch(() => {}); } catch { /* the view is a hint only */ }
}
export function reportView(part) {
  if (!part || typeof part !== 'object') return;
  Object.assign(view, part);
  if (viewTimer) return;
  viewTimer = setTimeout(flushView, Math.max(300, VIEW_MS - (Date.now() - viewAt)));
}
// The Problems list as zot gets it: at most 30, only the fields that exist.
export function problemsOf(issues) {
  return arr(issues).filter(i => i && typeof i === 'object').slice(0, 30).map(i => {
    const o = { path: str(i.path != null ? i.path : i.route), label: str(i.label), msg: str(i.msg).slice(0, 300) };
    const w = arr(i.widths).map(Number).filter(Number.isFinite).slice(0, 12);
    if (w.length) o.widths = w;
    if (i.sel) o.sel = str(i.sel).slice(0, 300);
    return o;
  });
}
// Errors and warnings of the previewed page (last 20), cleared when the page moves to another path.
const CONSOLE_LEVEL = { 2: 'warning', 3: 'error', warning: 'warning', error: 'error' };
export function useConsoleReport(el) {
  useEffect(() => {
    let buf = [], key = null;
    reportView({ console: [] });
    if (!el) return () => { reportView({ console: [] }); };
    const keyOf = (u) => { try { const x = new URL(String(u)); return x.origin + pageKey(x.pathname); } catch { return null; } };
    const moved = (u) => { const k = keyOf(u); if (k && k !== key) { const had = key !== null && buf.length > 0; key = k; buf = []; if (had) reportView({ console: [] }); } };
    const push = (item) => { buf = [...buf, item].slice(-20); reportView({ console: buf }); };
    const h = {
      'console-message': (e) => {
        const level = e && CONSOLE_LEVEL[e.level];
        if (!level) return;
        push({ level, text: str(e.message).slice(0, 300), url: str(e.sourceId).slice(0, 300), line: +e.line || +e.lineNumber || 0, at: new Date().toISOString() });
      },
      'did-navigate': (e) => { if (e) moved(e.url); },
      'did-navigate-in-page': (e) => { if (e && e.isMainFrame !== false) moved(e.url); },
      'did-fail-load': (e) => {
        if (!e || e.errorCode === -3 || e.isMainFrame === false) return;
        moved(e.validatedURL);
        push({ level: 'error', text: `The page did not load: ${str(e.errorDescription) || 'unknown error'} (${e.errorCode})`.slice(0, 300), url: str(e.validatedURL).slice(0, 300), line: 0, at: new Date().toISOString() });
      },
    };
    for (const k of Object.keys(h)) { try { el.addEventListener(k, h[k]); } catch { /* ignore */ } }
    return () => {
      for (const k of Object.keys(h)) { try { el.removeEventListener(k, h[k]); } catch { /* ignore */ } }
      reportView({ console: [] });
    };
  }, [el]);
}

/* ------------------------------------------------- code that runs inside the page
   Each script is a self-contained function source. Data only ever enters through JSON.stringify. */
export const inPage = (src, ...args) => `(${src})(${args.map(a => JSON.stringify(a === undefined ? null : a)).join(',')})`;

export const FOCUS_CSS = '[data-zs-focus]{outline:3px solid #ff3b3b!important;outline-offset:2px!important;box-shadow:0 0 0 6px rgba(255,59,59,.22)!important;scroll-margin:90px}';

// Waits until the page has the wanted viewport width (or `wait` ms), then reports the sideways overflow.
export const S_MEASURE = String.raw`function (target, wait) {
  return new Promise(function (done) {
    try {
      var t0 = Date.now();
      var read = function () {
        try {
          var d = document.documentElement;
          var ov = Math.max(0, d.scrollWidth - d.clientWidth);
          // overflow-x: hidden on the page itself (html, or body when html has none): nobody can scroll sideways.
          // The page checker counts that page as fitting too.
          var ox = getComputedStyle(d).overflowX;
          if (ox === 'visible' && document.body) ox = getComputedStyle(document.body).overflowX;
          if (ox === 'hidden' || ox === 'clip') ov = 0;
          // On a display scaled to 125 % or 150 % the viewport is often a fraction of a pixel wide, and scrollWidth
          // is then rounded either way (one pixel too many in about one case of eight). The true answer is how far
          // the page really scrolls: scroll to the end, read it, put it back at once. Done only when the layout
          // changed since the last reading, so a page that is being scrolled is not disturbed every few seconds.
          var vv = window.visualViewport;
          var vw = vv ? vv.width : d.clientWidth;
          var key = window.innerWidth + '|' + d.scrollWidth + '|' + d.clientWidth + '|' + vw;
          var memo = window.__zsOv;
          if (ov > 0 && memo && memo.key === key) ov = memo.ov;
          else if (ov > 0 && Math.abs(vw - Math.round(vw)) > 0.01) {
            try {
              var se = document.scrollingElement || d;
              var snap = getComputedStyle(d).scrollSnapType;
              if (!snap || snap === 'none') {
                var x0 = se.scrollLeft, y0 = se.scrollTop;
                se.scrollTo({ left: 1e7, top: y0, behavior: 'instant' });
                var a = se.scrollLeft;
                se.scrollTo({ left: -1e7, top: y0, behavior: 'instant' });
                var c = se.scrollLeft;
                se.scrollTo({ left: x0, top: y0, behavior: 'instant' });
                var range = Math.max(a, -c);
                if (range >= 0 && range <= ov + 1) ov = Math.round(range);
              }
            } catch (e2) { /* keep the rounded number */ }
            try { Object.defineProperty(window, '__zsOv', { value: { key: key, ov: ov }, configurable: true, writable: true, enumerable: false }); } catch (e3) { /* frozen window */ }
          }
          // stale: the page did not get the wanted width in time; the number belongs to another width.
          done({ ov: ov, iw: window.innerWidth, cw: d.clientWidth, stale: !!target && Math.abs(window.innerWidth - target) > 1 });
        } catch (e) { done(null); }
      };
      var poll = function () {
        try {
          if (!target) setTimeout(read, wait || 0);
          else if (Math.abs(window.innerWidth - target) <= 1 || Date.now() - t0 >= wait) setTimeout(read, 24);
          else setTimeout(poll, 10);
        } catch (e) { done(null); }
      };
      poll();
    } catch (e) { done(null); }
  });
}`;

// Collects the min-width / max-width values of every media rule the page can read (at most 40).
export const S_BREAKPOINTS = String.raw`function () {
  try {
    var out = {}, n = 0, seen = 0;
    var add = function (v, unit) {
      var px = Math.round(parseFloat(v) * (unit === 'px' ? 1 : 16));
      if (px >= 200 && px <= 4000 && !out[px] && n < 40) { out[px] = 1; n++; }
    };
    var text = function (t) {
      if (!t) return;
      var m;
      var a = /(?:min|max)-width\s*:\s*([\d.]+)(px|em|rem)/g;
      while ((m = a.exec(t))) add(m[1], m[2]);
      var b = /width\s*[<>]=?\s*([\d.]+)(px|em|rem)/g;
      while ((m = b.exec(t))) add(m[1], m[2]);
      var c = /([\d.]+)(px|em|rem)\s*[<>]=?\s*width/g;
      while ((m = c.exec(t))) add(m[1], m[2]);
    };
    var walk = function (rules, depth) {
      if (!rules || depth > 6) return;
      for (var i = 0; i < rules.length && seen < 30000 && n < 40; i++) {
        seen++;
        var r = rules[i];
        try {
          if (r.media && r.media.mediaText) text(r.media.mediaText);
          if (r.styleSheet) walk(r.styleSheet.cssRules, depth + 1);
          else if (r.cssRules && !r.selectorText) walk(r.cssRules, depth + 1);
        } catch (e) { /* rule cannot be read */ }
      }
    };
    var sheets = document.styleSheets;
    for (var s = 0; s < sheets.length && n < 40; s++) {
      try { if (sheets[s].media && sheets[s].media.mediaText) text(sheets[s].media.mediaText); } catch (e) { /* ignore */ }
      try { walk(sheets[s].cssRules, 0); } catch (e) { /* stylesheet from another origin */ }
    }
    return Object.keys(out).map(Number).sort(function (x, y) { return x - y; });
  } catch (e) { return []; }
}`;

// Outlines one element (found by its CSS path) and scrolls it into view. An empty path only clears.
export const S_FOCUS = String.raw`function (sel, css) {
  try {
    var old = document.querySelectorAll('[data-zs-focus]');
    for (var i = 0; i < old.length; i++) old[i].removeAttribute('data-zs-focus');
    if (!sel) return false;
    if (!document.getElementById('zs-focus-style')) {
      var st = document.createElement('style');
      st.id = 'zs-focus-style';
      st.textContent = css;
      (document.head || document.documentElement).appendChild(st);
    }
    var el = null;
    try { el = document.querySelector(sel); } catch (e) { el = null; }
    if (!el) return false;
    el.setAttribute('data-zs-focus', '');
    try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { /* ignore */ }
    return true;
  } catch (e) { return false; }
}`;

/* ------------------------------------------------- one <webview>, safely
   Nothing is called before dom-ready or after the element is gone; every call is wrapped. */
const WV0 = { ready: false, loading: false, error: null, crashed: false, url: '', canBack: false, canFwd: false, tick: 0 };
// Run in the page right before a move Studio asked for: the page's beforeunload handlers can no longer cancel it
// ("Leave site?" is answered with yes, the person asked to leave). Links clicked inside the page are not touched.
// Without this a page with an unsaved-form guard can never be left (measured: loadURL and reload both refused).
export const S_LETGO = String.raw`(function () {
  try {
    var P = window.BeforeUnloadEvent && BeforeUnloadEvent.prototype;
    if (P) {
      try { Object.defineProperty(P, 'preventDefault', { value: function () {}, configurable: true }); } catch (e) { /* ignore */ }
      try { Object.defineProperty(P, 'returnValue', { get: function () { return ''; }, set: function () {}, configurable: true }); } catch (e) { /* ignore */ }
    }
    // An onbeforeunload handler still runs (it may save a draft), but what it returns no longer counts as "stay":
    // it is moved to a normal listener, whose return value the browser ignores.
    var keep = function (fn) { if (typeof fn === 'function') window.addEventListener('beforeunload', function (ev) { try { fn.call(window, ev); } catch (e2) { /* the page's own error */ } }); };
    try {
      var h = window.onbeforeunload;
      window.onbeforeunload = null;
      keep(h);
      Object.defineProperty(window, 'onbeforeunload', { get: function () { return null; }, set: keep, configurable: true });
    } catch (e) { /* ignore */ }
  } catch (e) { /* nothing to do */ }
  return 1;
})()`;
const LETGO_MS = 400; // a page stuck in a script does not answer: the move is tried anyway

export function useWebview() {
  const [el, setEl] = useState(null);
  const elRef = useRef(null);
  const readyRef = useRef(false);
  const pendRef = useRef(null);
  const wantRef = useRef('');
  const waiters = useRef(new Set());
  const errRef = useRef(false); // the element shows the browser's error page right now
  const [st, setSt] = useState(WV0);
  const attach = useCallback((node) => { elRef.current = node || null; readyRef.current = false; setEl(node || null); }, []);

  useEffect(() => () => { // unmount: let every pending call finish with "nothing"
    readyRef.current = false; elRef.current = null;
    for (const fin of [...waiters.current]) { try { fin(null); } catch { /* ignore */ } }
    waiters.current.clear();
  }, []);

  useEffect(() => {
    // A new element (first mount, or a fresh one after a crash) starts from nothing.
    setSt(s => ({ ...WV0, tick: s.tick + 1 }));
    if (!el) return undefined;
    let live = true;
    const set = (p) => { if (live) setSt(s => ({ ...s, ...(typeof p === 'function' ? p(s) : p) })); };
    const navs = () => {
      const o = {};
      try { const u = el.getURL(); if (isHttp(u)) o.url = u; o.canBack = !!el.canGoBack(); o.canFwd = !!el.canGoForward(); } catch { /* not ready */ }
      return o;
    };
    const gone = () => { readyRef.current = false; set({ ready: false, crashed: true, loading: false }); };
    const h = {
      'dom-ready': () => {
        readyRef.current = true;
        const p = pendRef.current; pendRef.current = null;
        set(s => ({ ready: true, crashed: false, ...navs(), tick: s.tick + 1 }));
        if (p) {
          let cur = '';
          try { cur = el.getURL(); } catch { /* ignore */ }
          if (cur !== p) { try { const r = el.loadURL(p); if (r && r.catch) r.catch(() => {}); } catch { /* ignore */ } }
        }
      },
      'did-start-loading': () => set({ loading: true }),
      'did-stop-loading': () => set(s => ({ loading: false, ...(readyRef.current ? navs() : {}), tick: s.tick + 1 })),
      'did-start-navigation': (e) => { if (e && e.isMainFrame && !e.isInPlace && isHttp(e.url)) { wantRef.current = e.url; set({ error: null }); } },
      'did-navigate': (e) => { errRef.current = false; if (e && isHttp(e.url)) set({ url: e.url, ...navs() }); },
      'did-navigate-in-page': (e) => { if (e && e.isMainFrame !== false && isHttp(e.url)) set(s => ({ ...navs(), url: e.url, tick: s.tick + 1 })); },
      'did-fail-load': (e) => {
        if (!e || e.errorCode === -3 || e.isMainFrame === false) return;
        errRef.current = true;
        set({ loading: false, error: { code: e.errorCode, text: str(e.errorDescription) || 'The page could not be loaded', url: str(e.validatedURL) || wantRef.current } });
      },
      crashed: gone,
      'render-process-gone': gone,
    };
    for (const k of Object.keys(h)) { try { el.addEventListener(k, h[k]); } catch { /* ignore */ } }
    return () => {
      live = false; readyRef.current = false;
      for (const k of Object.keys(h)) { try { el.removeEventListener(k, h[k]); } catch { /* ignore */ } }
    };
  }, [el]);

  const call = useCallback((method, ...args) => {
    const node = elRef.current;
    if (!node || !readyRef.current) return undefined;
    try { const r = node[method](...args); if (r && typeof r.catch === 'function') r.catch(() => {}); return r; } catch { return undefined; }
  }, []);
  const exec = useCallback((code, ms = 4000) => new Promise((resolve) => {
    const node = elRef.current;
    if (!node || !readyRef.current) { resolve(null); return; }
    let done = false, t = null;
    const fin = (v) => { if (done) return; done = true; clearTimeout(t); waiters.current.delete(fin); resolve(v === undefined ? null : v); };
    waiters.current.add(fin);
    t = setTimeout(() => fin(null), ms);
    try { Promise.resolve(node.executeJavaScript(code)).then(fin, () => fin(null)); } catch { fin(null); }
  }), []);
  // Lets the page go (S_LETGO, at most LETGO_MS), then does the move, on the same element only.
  // An error page has no handlers of the site: the move is done at once.
  const letGo = useCallback((move) => {
    const node = elRef.current;
    if (errRef.current) { move(node); return; }
    let done = false;
    const go = () => { if (done) return; done = true; if (elRef.current !== node || !readyRef.current) return; move(node); };
    setTimeout(go, LETGO_MS);
    try { Promise.resolve(node.executeJavaScript(S_LETGO)).then(go, go); } catch { go(); }
  }, []);
  const nav = useCallback((url) => {
    if (!elRef.current || !isHttp(url)) return;
    wantRef.current = url;
    setSt(s => (s.error ? { ...s, error: null } : s));
    if (!readyRef.current) { pendRef.current = url; return; }
    letGo((node) => { try { const r = node.loadURL(url); if (r && r.catch) r.catch(() => {}); } catch { /* ignore */ } });
  }, [letGo]);
  const reload = useCallback(() => {
    setSt(s => (s.error ? { ...s, error: null } : s));
    if (!readyRef.current) return;
    letGo((node) => { try { node.reload(); } catch { /* ignore */ } });
  }, [letGo]);
  const retry = useCallback(() => { if (wantRef.current) nav(wantRef.current); else reload(); }, [nav, reload]);
  const back = useCallback(() => { call('goBack'); }, [call]);
  const forward = useCallback(() => { call('goForward'); }, [call]);
  const node = useCallback(() => elRef.current, []);
  return useMemo(() => ({ ...st, el, attach, call, exec, nav, reload, retry, back, forward, node }), [st, el, attach, call, exec, nav, reload, retry, back, forward, node]);
}

// The element itself. `src` and the user agent are only used for the first load: later moves go through loadURL.
export function WebPage({ attach, src, w, h, scale, partition = 'preview', userAgent }) {
  const [first] = useState(() => ({ src, ua: userAgent || undefined }));
  // The page gets its real size in CSS pixels; the box around it is what gets scaled down to fit.
  return (
    <div className="pvx-wv" style={{ width: w, height: h, transform: `scale(${scale})` }}>
      {/* disableDialogs: alert / confirm / prompt of a client's page never open a real dialog over Studio
          (alert and confirm return at once, prompt throws). Checked in will-attach-webview of main.cjs too. */}
      <webview ref={attach} partition={partition} useragent={first.ua} src={first.src} webpreferences="disableDialogs=true" style={{ display: 'inline-flex', width: w, height: h, border: 0, background: '#fff' }} />
    </div>
  );
}

// How long a reading waits for the page to get its new width (see sweepWidths).
export const MEASURE_WAIT = 2500;
const SWEEP_WAIT = MEASURE_WAIT;
// Resizes the page from `from` to `to` and returns the ranges where it scrolls sideways.
export async function sweepWidths({ wv, from = MIN_W, to = 1920, step = 8, zoom = 1, ctl = {}, onProgress, restoreWidth }) {
  const node = wv && wv.node ? wv.node() : null;
  if (!node) return null;
  const zones = [];
  const widthsSeen = new Set();
  // Every reading waits until the page really has the new width. The size reaches the page with the next frame of
  // the window, which takes from a few ms to a second (busy machine, heavy page, window in the background).
  // A reading at the old width would put the breaks at the wrong place, so it is never used: a width that does
  // not arrive is skipped, and when three in a row do not arrive the sweep gives up (resized: false) instead of
  // reporting ranges it did not measure.
  let cur = null, miss = 0, off = 0, ok = true, stuck = false;
  try {
    for (let w = from; w <= to; w += step) {
      if (ctl.cancelled || !node.isConnected || wv.node() !== node) { ok = false; break; }
      node.style.width = w + 'px';
      const want = Math.round(w / (zoom || 1));
      const r = await wv.exec(inPage(S_MEASURE, want, SWEEP_WAIT), SWEEP_WAIT + 1500);
      if (ctl.cancelled) { ok = false; break; }
      if (!r) { if (++miss > 5) { ok = false; break; } continue; }
      miss = 0;
      if (Math.abs(r.iw - want) > 1) {
        if (++off >= 3) { stuck = true; break; }
        continue; // this width is not known: no guess
      }
      off = 0;
      widthsSeen.add(r.iw);
      if (r.ov > 0) { if (!cur) cur = [w, w]; else cur[1] = w; } else if (cur) { zones.push(cur); cur = null; }
      if (onProgress) onProgress(w);
    }
    if (cur) zones.push(cur);
  } catch { ok = false; } finally {
    try { if (node.isConnected) node.style.width = (restoreWidth ? restoreWidth() : from) + 'px'; } catch { /* gone */ }
  }
  return { ok, cancelled: !!ctl.cancelled, zones, resized: !stuck && widthsSeen.size > 3 };
}

/* ================================================================ small shared parts */
export function PanelHead({ title, meta, onClose, children }) {
  return (
    <div className="panel-h">
      <b>{title}</b>
      {meta && <span className="panel-meta">{meta}</span>}
      <div className="grow" />
      {children}
      {onClose && <button className="ibtn sm" onClick={onClose} title="Close panel"><I i={X} s={15} /></button>}
    </div>
  );
}

export function QR({ text }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (!text) return undefined;
    try {
      QRCode.toDataURL(String(text), { margin: 1, width: 168, color: { dark: '#111111', light: '#ffffff' } })
        .then(s => { if (live) setSrc(s); }).catch(() => {});
    } catch { /* text too long for a code */ }
    return () => { live = false; };
  }, [text]);
  return src ? <img className="qr" src={src} alt={`QR code for ${text}`} /> : <div className="qr" />;
}

// A number you can actually type: applies while it is in range, tidies up on Enter or when you leave the field.
export function NumField({ value, onCommit, min, max, className, label }) {
  const [draft, setDraft] = useState(null);
  const fit = (n) => Math.max(min, Math.min(max, Math.round(n)));
  const commit = () => { if (draft == null) return; const n = +draft; const had = draft !== ''; setDraft(null); if (had && Number.isFinite(n)) onCommit(fit(n)); };
  return (
    <input className={className} type="text" inputMode="numeric" aria-label={label} value={draft == null ? String(value) : draft}
      onChange={e => { const t = e.target.value.replace(/\D/g, '').slice(0, 4); setDraft(t); const n = +t; if (t && n >= min && n <= max) onCommit(n); }}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        // preventDefault: Escape here only puts the field back. It must not also close the view or count as
        // "press Esc again to stop zot" (App.jsx listens on the window and skips handled keys).
        else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); onCommit(fit(value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))); }
      }} />
  );
}

export function WidthTrack({ width, setWidth, breakpoints, zones, scanning, progress }) {
  const pct = (w) => ((Math.log(Math.max(MIN_W, Math.min(MAX_W, w))) - Math.log(MIN_W)) / (Math.log(MAX_W) - Math.log(MIN_W))) * 100;
  const fromPct = (p) => Math.round(Math.exp(Math.log(MIN_W) + (p / 100) * (Math.log(MAX_W) - Math.log(MIN_W))));
  const trackRef = useRef(null);
  const drag = useDrag();
  const onDown = (e) => {
    if (!trackRef.current) return;
    const r = trackRef.current.getBoundingClientRect();
    if (e.button !== 0 || !r.width) return;
    const set = (x) => setWidth(clampW(fromPct(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100)))));
    set(e.clientX);
    drag(e, (_dx, _dy, ev) => set(ev.clientX));
  };
  const labels = [320, 480, 768, 1024, 1440, 1920, 2560];
  return (
    <div className="wtrack-wrap">
      <div className="wtrack" ref={trackRef} onMouseDown={onDown}>
        <div className="wtrack-rail" />
        {arr(zones).map((z, i) => <div key={i} className="wzone" style={{ left: `${pct(z[0])}%`, width: `${Math.max(0.6, pct(z[1]) - pct(z[0]))}%` }} title={`Overflow between ${z[0]} and ${z[1]} px`} />)}
        {arr(breakpoints).filter(b => b >= MIN_W && b <= MAX_W).map(b => <div key={b} className="wbp" style={{ left: `${pct(b)}%` }} title={`CSS breakpoint ${b}px`}><span>{b}</span></div>)}
        {scanning && <div className="wscan" style={{ width: `${progress}%` }} />}
        <div className="wthumb" style={{ left: `${pct(width)}%` }}><span>{width}</span></div>
      </div>
      <div className="wlabels">{labels.map(l => <span key={l} style={{ left: `${pct(l)}%` }}>{l}</span>)}</div>
    </div>
  );
}
export const widthPct = (w) => ((Math.log(w) - Math.log(MIN_W)) / (Math.log(MAX_W) - Math.log(MIN_W))) * 100;

// The preview width is shared by the panel and the device board, and survives restarts.
const W_KEY = 'zs.previewW', W_EVT = 'zs:preview-width', P_EVT = 'zs:preview-path';
const pathKeyOf = (id) => 'zs.previewPath.' + id;
function showInPreview({ id, width, path }) {
  if (width) store.set(W_KEY, clampW(width));
  if (path && id != null && str(path)[0] === '/') store.set(pathKeyOf(id), path);
  try {
    if (width) window.dispatchEvent(new CustomEvent(W_EVT, { detail: clampW(width) }));
    if (path) window.dispatchEvent(new CustomEvent(P_EVT, { detail: { id, path } }));
  } catch { /* no window */ }
}

/* ================================================================ 1. useDev */
const autoStarted = new Set(); // project ids that were given their one automatic start in this session
const normStatus = (r) => {
  const port = validPort(r.port) || null;
  return {
    running: !!r.running, ready: !!r.ready, port, requestedPort: validPort(r.requestedPort) || port, pid: r.pid == null ? null : r.pid, startedAt: r.startedAt || null,
    url: str(r.url) || (r.running && port ? `http://localhost:${port}` : ''), lanUrl: typeof r.lanUrl === 'string' ? r.lanUrl : '',
    lan: typeof r.lan === 'boolean' ? r.lan : !!r.lanUrl, cmd: str(r.cmd), framework: str(r.framework), kind: str(r.kind),
    stopping: !!r.stopping, needsInstall: !!r.needsInstall, exitCode: r.exitCode == null ? null : r.exitCode,
    log: arr(r.log).map(String).slice(-200), logSeq: Number.isInteger(r.logSeq) ? r.logSeq : null, error: r.error ? String(r.error) : null,
  };
};
const STOPPED = { running: false, ready: false, port: null, requestedPort: null, pid: null, startedAt: null, url: '', lanUrl: '', lan: false, cmd: '', framework: '', kind: '', stopping: false, needsInstall: false, exitCode: null, log: [], error: null };
const BUILTIN_CMD = 'Built-in static server'; // what dev:detect reports as the command of a plain index.html folder
const START_PORT_MIN = 1024; // dev:start refuses anything lower
const isStaticDev = (det, st) => !!((det && det.framework === 'static') || (st && st.kind === 'static'));
const FRAMEWORK_NAMES = { next: 'Next.js', vite: 'Vite', astro: 'Astro', nuxt: 'Nuxt', remix: 'Remix', sveltekit: 'SvelteKit', cra: 'Create React App', gatsby: 'Gatsby', eleventy: 'Eleventy', angular: 'Angular', 'vue-cli': 'Vue CLI', webpack: 'webpack', parcel: 'Parcel', static: 'Static site', unknown: '' };
const frameworkName = (f) => { const k = str(f); return k in FRAMEWORK_NAMES ? FRAMEWORK_NAMES[k] : k; };
// Dependencies are missing when there is a script to run, things to install, and no node_modules folder.
function installNeeded(det, st) {
  const d = det && typeof det === 'object' ? det : {};
  if (d.framework === 'static') return false;
  if (d.hasNodeModules === true) return false;
  if (d.needsInstall || (st && st.needsInstall)) return true;
  return !!(d.found && d.hasNodeModules === false && d.hasPackageJson !== false && (d.depCount == null || d.depCount > 0));
}
// Where the project really lives inside the folder (dev:detect may find it one level down).
function runFolder(project, det) {
  const base = str(project && project.path);
  const sub = str(det && det.subdir).replace(/^[\\/]+|[\\/]+$/g, '');
  if (!base || !sub || /(^|[\\/])\.\.([\\/]|$)/.test(sub)) return base;
  const sep = base.includes('\\') ? '\\' : '/';
  return base.replace(/[\\/]+$/, '') + sep + sub.replace(/[\\/]+/g, sep);
}

export function useDev(project, options) {
  const passive = !!(options && options.passive); // the Lab window: never starts anything on its own
  const force = !!(options && options.force); // the Lab window: the main window already decided this is a web project
  const id = project && project.id != null ? project.id : null;
  const cwd = project && project.path ? String(project.path) : '';
  const active = id != null && !!cwd;
  const savedCmd = active && project.dev && project.dev.cmd ? String(project.dev.cmd) : '';
  const [detect, setDetect] = useState(null);
  const [status, setStatus] = useState(null);
  const [startErr, setStartErr] = useState(null);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [ports, setPorts] = useState([]);
  const [portsLoaded, setPortsLoaded] = useState(false);
  const [lanIp, setLanIp] = useState('');
  const [settings, setSettings] = useState(null);
  const [slow, setSlow] = useState(false);
  const alive = useAlive();
  const gen = useRef(0);
  const busy = useRef(false);
  const stopBusy = useRef(false);
  const hasCmd = active && !!(force || savedCmd || (detect && detect.found));
  const live = useRef({});
  live.current = { project, id, cwd, hasCmd, detect, settings, active, passive };

  const loadDetect = useCallback(async () => {
    const c = live.current;
    if (!c.active) return null;
    const g = gen.current;
    const r = await api('dev:detect', { cwd: c.cwd });
    if (!alive.current || g !== gen.current) return null;
    const d = r && r.ok !== false ? { ...r, found: !!r.found } : { ok: false, found: false, error: r && r.error ? String(r.error) : null, missing: !!(r && r.missing) };
    setDetect(d);
    return d;
  }, [alive]);

  const loadStatus = useCallback(async () => {
    const c = live.current;
    if (!c.hasCmd) return null;
    const g = gen.current;
    const r = await api('dev:status', { id: c.id });
    if (!alive.current || g !== gen.current) return null;
    if (r && r.ok !== false) setStatus(normStatus(r));
    else setStatus(s => s || { ...STOPPED, unavailable: !!(r && r.missing), error: r && !r.missing && r.error ? String(r.error) : null });
    return r;
  }, [alive]);

  const loadPorts = useCallback(async (fresh) => {
    if (!live.current.hasCmd) return [];
    const r = await api('dev:ports', fresh === true ? { fresh: true } : undefined);
    const list = r && r.ok !== false ? arr(r.ports).filter(p => p && validPort(p.port)) : [];
    if (alive.current) { setPorts(list); if (r && r.ok !== false && !r.partial) setPortsLoaded(true); }
    return list;
  }, [alive]);

  // A different project: forget everything about the previous one, then look at this one.
  useEffect(() => {
    gen.current++;
    busy.current = false; stopBusy.current = false;
    setDetect(null); setStatus(null); setStartErr(null); setStarting(false); setStopping(false); setPorts([]); setPortsLoaded(false); setSlow(false);
    if (active) loadDetect();
  }, [id, cwd, active, loadDetect]);

  useEffect(() => {
    if (!hasCmd) return undefined;
    let on2 = true;
    loadStatus();
    api('dev:lanIp').then(r => { if (on2 && alive.current && r && r.ok !== false && r.ip) setLanIp(String(r.ip)); });
    const buf = [];
    let t = null;
    const flush = () => {
      t = null;
      if (!on2 || !buf.length) return;
      const lines = buf.splice(0);
      // A line that was already part of the last dev:status answer is not added a second time.
      setStatus(s => {
        if (!s) return s;
        let end = s.logSeq;
        const add = [];
        for (const l of lines) {
          if (l.seq != null && end != null && l.seq < end) continue;
          add.push(l.text);
          if (l.seq != null) end = l.seq + 1;
        }
        return add.length ? { ...s, log: [...s.log, ...add].slice(-200), logSeq: end } : s;
      });
    };
    // reason: start | ready | exit | error | stopping | port | slow. Whatever it is, the truth is in dev:status.
    const offC = subscribe('dev:changed', p => {
      if (!p || !sameId(p.id, id)) return;
      const why = str(p.reason);
      if (why === 'slow') setSlow(true); else if (why !== 'port') setSlow(false);
      loadStatus();
    });
    const offL = subscribe('dev:log', p => {
      if (!p || !sameId(p.id, id)) return;
      const got = Array.isArray(p.lines) ? p.lines : p.line != null ? String(p.line).split(/\r?\n/) : [];
      if (!got.length) return;
      const seq = Number.isInteger(p.seq) && Array.isArray(p.lines) ? p.seq : null;
      got.forEach((l, i) => buf.push({ text: String(l), seq: seq == null ? null : seq + i }));
      if (buf.length > 400) buf.splice(0, buf.length - 400);
      if (!t) t = setTimeout(flush, 250);
    });
    return () => { on2 = false; offC(); offL(); if (t) clearTimeout(t); };
  }, [hasCmd, id, loadStatus, alive]);

  useEffect(() => {
    if (!hasCmd || passive) return undefined;
    let on2 = true;
    const load = () => api('cfg:studioGet').then(r => { if (on2 && alive.current) setSettings(r && r.ok !== false && r.settings && typeof r.settings === 'object' ? r.settings : {}); });
    load();
    const off = subscribe('settings:changed', load);
    return () => { on2 = false; off(); };
  }, [hasCmd, passive, alive]);

  const isStarting = hasCmd && (starting || !!(status && status.running && !status.ready));
  useEffect(() => {
    if (!isStarting) return undefined;
    const t = setInterval(loadStatus, 4000);
    return () => clearInterval(t);
  }, [isStarting, loadStatus]);

  const start = useCallback(async (o) => {
    const c = live.current;
    if (!c.hasCmd || !c.project) return { ok: false, error: 'This project has no dev server.' };
    if (busy.current) return { ok: false, error: 'The dev server is already being started or stopped.' };
    const g = gen.current;
    const d = c.detect || {};
    const saved = c.project.dev || {};
    const port = validPort(o && o.port) || validPort(saved.port) || validPort(d.defaultPort) || 3000;
    const lan = o && o.lan != null ? !!o.lan : saved.lan != null ? !!saved.lan : !!getSetting(c.settings, 'dev.lan');
    // A plain index.html folder is served by the built-in server and takes no command.
    const typed = str((o && o.cmd) || (saved.cmd !== BUILTIN_CMD && saved.cmd) || d.cmd).trim();
    const cmd = d.framework === 'static' || typed === BUILTIN_CMD ? '' : typed;
    busy.current = true;
    setStarting(true); setStartErr(null); setSlow(false);
    const payload = { id: c.id, cwd: c.cwd, port, lan, label: str(c.project.name) };
    if (cmd) payload.cmd = cmd;
    let r = await api('dev:start', payload);
    // Right after a stop the old process can still hold the port for a moment: one quiet second try.
    if (o && o.retryBusy && r && r.ok === false && r.busyBy && alive.current && g === gen.current) {
      await new Promise(res => setTimeout(res, 900));
      if (alive.current && g === gen.current) r = await api('dev:start', payload);
    }
    if (g === gen.current) busy.current = false;
    if (!alive.current || g !== gen.current) return r;
    setStarting(false);
    if (!r || r.ok === false) {
      setStartErr((r && r.error) ? String(r.error) : 'The dev server could not be started.');
      if (r && r.needsInstall) setDetect(x => (x && typeof x === 'object' ? { ...x, needsInstall: true, hasNodeModules: false } : x));
      await loadStatus();
      // A start that was refused before anything ran has no server record: keep what it said.
      const tail = r ? arr(r.log).map(String).slice(-200) : [];
      if (tail.length && alive.current && g === gen.current) setStatus(s => (s && !s.log.length ? { ...s, log: tail } : s));
      return r || { ok: false, error: 'The dev server could not be started.' };
    }
    // `already`: this server was running all along, with its own port and settings. Nothing new to remember.
    // `ready: false` is normal: dev:changed and the 4 s poll follow it until it answers.
    if (!c.passive && !r.already) {
      // Remember the port that was asked for, not the one a server moved to by itself: otherwise the saved
      // port creeps up by one on every start of a server that always takes the next port.
      const patch = { port, path: saved.path || '/', lan };
      const keep = cmd || str(d.cmd || saved.cmd);
      if (keep) patch.cmd = keep;
      // A site in a subfolder of the project keeps its settings with the project, under that subfolder.
      const of = c.project.appOf;
      api('projects:update', of ? { id: of.pid, patch: { app: of.sub, dev: patch } } : { id: c.id, patch: { dev: patch } });
    }
    await loadStatus();
    return r;
  }, [alive, loadStatus]);

  const stop = useCallback(async () => {
    const c = live.current;
    if (!c.hasCmd) return { ok: false, error: 'This project has no dev server.' };
    // Stopping is always allowed, also while a start is still under way.
    if (stopBusy.current) return { ok: false, error: 'The dev server is already being stopped.' };
    const g = gen.current;
    stopBusy.current = true;
    setStopping(true); setStartErr(null);
    const r = await api('dev:stop', { id: c.id });
    if (g === gen.current) stopBusy.current = false;
    if (!alive.current || g !== gen.current) return r;
    setStopping(false);
    await loadStatus();
    return r;
  }, [alive, loadStatus]);

  const restart = useCallback(async (o) => {
    if (busy.current) return { ok: false, error: 'The dev server is already being started or stopped.' };
    const g = gen.current;
    const r = await stop();
    if (!alive.current || g !== gen.current) return r;
    // A second dev:start for a running server only hands back the running one, so a stop that failed ends the restart here.
    if (r && r.ok === false && !r.missing) return r;
    return start({ ...(o || {}), retryBusy: true });
  }, [alive, stop, start]);

  const refresh = useCallback(async () => { await loadDetect(); await loadStatus(); await loadPorts(); }, [loadDetect, loadStatus, loadPorts]);

  // dev.autoStart: one automatic start per project per session, only when it can work.
  useEffect(() => {
    if (passive || !hasCmd || !status || !detect || !settings || id == null) return;
    const key = String(id);
    if (autoStarted.has(key)) return;
    autoStarted.add(key);
    if (!getSetting(settings, 'dev.autoStart') || status.running || status.unavailable || installNeeded(detect, status)) return;
    start();
  }, [passive, hasCmd, status, detect, settings, id, start]);

  const outStatus = useMemo(() => (hasCmd && status ? { ...status, error: status.error || startErr || null } : null), [hasCmd, status, startErr]);
  return useMemo(() => ({
    status: outStatus, detect: active ? detect : null, starting: isStarting, stopping: hasCmd && (stopping || !!(status && status.stopping)),
    start, stop, restart, refresh, ports: hasCmd ? ports : [], portsLoaded: hasCmd && portsLoaded, loadPorts, lanIp: hasCmd ? lanIp : '',
    hasCmd, needsInstall: hasCmd && installNeeded(detect, status), slow: isStarting && slow, lanDefault: !!getSetting(settings, 'dev.lan'),
  }), [outStatus, active, detect, status, isStarting, hasCmd, stopping, start, stop, restart, refresh, ports, portsLoaded, loadPorts, lanIp, settings, slow]);
}

const devCapable = (project, dev) => !!(project && dev && (dev.hasCmd || (project.dev && project.dev.cmd) || (dev.detect && dev.detect.found)));
const hostOf = (url) => { try { return new URL(url).host; } catch { return ''; } };

/* ================================================================ 2. DevPill + dev server panel */
function fmtBusy(b) {
  if (!b) return '';
  if (typeof b === 'string' || typeof b === 'number') return String(b);
  const name = str(b.name || b.proc || b.program);
  return name ? `${name}${b.pid ? ` (pid ${b.pid})` : ''}` : (b.pid ? `pid ${b.pid}` : '');
}

// The sites or apps of one project folder, when there is more than one: the dev server runs the chosen one.
function AppPicker({ apps, app, onPick, onChoose, onRemove }) {
  const list = arr(apps);
  if (!onPick) return null;
  const label = (a) => `${a.sub ? a.sub : 'Project folder'}${a.framework && FRAMEWORK_NAMES[a.framework] ? ` (${FRAMEWORK_NAMES[a.framework]})` : a.builtin || a.framework === 'static' ? ' (static)' : ''}`;
  const cur = list.find(a => a.sub === str(app));
  const choose = onChoose ? <button className="link" data-testid="dev-choose-app" onClick={onChoose}>Choose folder…</button> : null;
  if (list.length < 2) {
    return choose ? <div className="pvx-hint" style={{ padding: '8px 14px 0' }}>Is the site in another folder of this project? {choose}</div> : null;
  }
  return (
    <div className="devp-row">
      <label className="devp-l" htmlFor="pvx-dev-app">Site</label>
      <div>
        <select id="pvx-dev-app" className="input mono" value={str(app)} onChange={e => onPick(e.target.value)}>
          {list.map(a => <option key={a.sub} value={a.sub}>{label(a)}</option>)}
        </select>
        <span className="pvx-hint">This folder holds {list.length} sites or apps. This chat uses the one chosen here.
          {choose && <> Missing one? {choose}</>}
          {cur && cur.chosen && onRemove && <> <button className="link" data-testid="dev-remove-app" onClick={() => onRemove(cur.sub)}>Remove from list</button></>}
        </span>
      </div>
    </div>
  );
}

export function DevServerPanel({ project, dev, toast, onClose, apps, app, onPickApp, onChooseApp, onRemoveApp }) {
  const st = dev.status || STOPPED;
  const det = dev.detect || {};
  const saved = project.dev || {};
  const alive = useAlive();
  const say = (m) => { try { if (toast) toast(m); } catch { /* ignore */ } };
  const isStatic = isStaticDev(det, st);
  const pm = str(det.packageManager) || 'npm';
  const folder = runFolder(project, det);
  const defCmd = (() => { const c = str(saved.cmd && saved.cmd !== BUILTIN_CMD ? saved.cmd : det.cmd); return c === BUILTIN_CMD ? '' : c; })();
  const [cmd, setCmd] = useState(defCmd);
  const touched = useRef(false);
  const [port, setPort] = useState(String((st.running && (st.requestedPort || st.port)) || validPort(saved.port) || validPort(det.defaultPort) || 3000));
  const runLan = st.lan != null ? !!st.lan : !!st.lanUrl;
  const [lan, setLan] = useState(st.running ? runLan : saved.lan != null ? !!saved.lan : !!dev.lanDefault);
  const [fail, setFail] = useState(null);
  const [seenErr, setSeenErr] = useState(null);
  const [busy, setBusy] = useState(null); // 'start' | 'restart' | 'stop' | null
  const act = useRef({ n: 0, kind: null, stop: false });
  const logRef = useRef(null);
  const stick = useRef(true);
  useEffect(() => { if (!touched.current && !cmd && defCmd) setCmd(defCmd); }, [defCmd, cmd]);

  const loadPorts = dev.loadPorts;
  useEffect(() => {
    if (!loadPorts) return undefined;
    loadPorts();
    const t = setInterval(() => loadPorts(), 4000);
    return () => clearInterval(t);
  }, [loadPorts]);
  // The list of busy ports is a few seconds old. Right after this project's own server stopped (or moved) it still
  // names that server: read it again at once, and until then do not call our own old port "used by another program".
  const [ownOld, setOwnOld] = useState(null);
  const wasRunning = useRef({ on: !!st.running, port: st.port });
  useEffect(() => {
    const prev = wasRunning.current;
    wasRunning.current = { on: !!st.running, port: st.port };
    if (prev.on === !!st.running && prev.port === st.port) return;
    if (prev.on && prev.port) setOwnOld(prev.port);
    if (!loadPorts) return undefined;
    // A listing that was already under way can still carry the old state: ask twice.
    loadPorts(true);
    const t1 = setTimeout(() => loadPorts(true), 1500);
    const t2 = setTimeout(() => { if (alive.current) setOwnOld(null); }, 8000); // if it is still taken by then, someone else has it
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [st.running, st.port, loadPorts, alive]);
  const listed = arr(dev.ports);
  useEffect(() => { if (ownOld != null && dev.portsLoaded && !listed.some(p => +p.port === +ownOld)) setOwnOld(null); }, [listed, ownOld, dev.portsLoaded]);

  const log = arr(st.log);
  const logText = log.join('\n');
  useEffect(() => { const el = logRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [logText]);

  const portNum = validPort(port);
  const ports = arr(dev.ports);
  const ownPort = (p) => st.running && (+st.port === +p.port || +st.requestedPort === +p.port) && (p.mine || (st.pid != null && p.pid === st.pid));
  const lowPort = !!portNum && portNum < START_PORT_MIN;
  const moved = st.running && st.requestedPort && st.port && st.requestedPort !== st.port;
  const clash = portNum ? ports.find(p => +p.port === portNum && !ownPort(p) && !(ownOld != null && +p.port === +ownOld)) : null;
  // Free ports to offer: when the typed port is taken, its next free neighbours come first, then the usual ones.
  // Nothing is offered until the list of busy ports has arrived, so a chip never claims a port is free by guessing.
  const near = clash ? [1, 2, 3, 4, 5, 6].map(n => portNum + n).filter(p => p <= 65535).slice(0, 6) : [];
  const suggestions = !dev.portsLoaded ? [] : [...new Set([...near, validPort(det.defaultPort), 3000, 3001, 3002, 3005, 4000, 5173, 5174, 8080, 8000].filter(p => p >= START_PORT_MIN))]
    .filter(p => p !== portNum && !ports.some(b => +b.port === p)).slice(0, 4);
  const running = !!st.running;
  const startingNow = !!dev.starting;
  const stoppingNow = !!(dev.stopping || st.stopping);
  const working = !!busy || startingNow || stoppingNow;
  const stopOff = busy === 'stop' || busy === 'restart' || stoppingNow; // stopping is possible while a start is under way
  const changed = running && (portNum !== (st.requestedPort || st.port) || lan !== runLan || (!isStatic && cmd.trim() !== defCmd.trim()));
  const needsInstall = !isStatic && !!(dev.needsInstall || (fail && fail.needsInstall));
  const suggestion = fail ? validPort(fail.suggestion) : 0;
  const sitePath = cleanPath(saved.path);
  const pagePath = isHttp(sitePath) ? '/' : sitePath;
  const localUrl = st.url ? joinUrl(originOf(st.url) || st.url, pagePath) : '';
  const lanUrl = st.lanUrl ? joinUrl(originOf(st.lanUrl) || st.lanUrl, pagePath) : '';
  // An error belongs to the settings it was reported for: once the person changes them, it is put away.
  const errText = (fail && fail.error) || (st.error && st.error !== seenErr ? st.error : null);
  const clearErr = () => { setFail(null); setSeenErr(st.error || null); };

  const run = async (kind) => {
    // The refs guard against a second click that arrives before the buttons were drawn again.
    const a = act.current;
    if (kind === 'stop') { if (a.stop || a.kind === 'restart' || stoppingNow) return; } else if (a.kind || a.stop || working) return;
    const mine = ++a.n;
    if (kind === 'stop') a.stop = true; else a.kind = kind;
    setFail(null); setSeenErr(null); setBusy(kind);
    const o = { port: portNum, lan, cmd: isStatic ? undefined : (cmd.trim() || undefined) };
    const r = kind === 'stop' ? await dev.stop() : kind === 'restart' ? await dev.restart(o) : await dev.start(o);
    if (kind === 'stop') a.stop = false; else a.kind = null;
    if (!alive.current) return;
    if (a.n !== mine) return; // Stop was pressed while this start was under way: the stop reports the outcome
    setBusy(null);
    if (r && r.ok === false) { setFail({ error: str(r.error) || 'That did not work.', busyBy: r.busyBy, needsInstall: !!r.needsInstall, suggestion: r.suggestion }); return; }
    if (kind === 'stop') { say(r && r.warning ? str(r.warning) : r && r.stopped === false ? 'The dev server was not running' : 'Dev server stopped'); return; }
    const onPort = validPort(r && r.port) || portNum;
    if (r && r.already) { setPort(String(onPort)); say(`The dev server is already running on :${onPort}`); return; }
    say(r && r.ready ? `Dev server running on :${onPort}` : `Dev server starting on :${onPort}`);
  };
  const open = (u) => { if (u) api('shell:openExternal', { url: u }); };
  // The port belongs to another of Studio's own dev servers (often the site of another chat): stop that one, then
  // start this one on the same port. Only servers Studio started can be stopped from here.
  const takeOver = async (otherId) => {
    if (working) return;
    setBusy('start'); setFail(null);
    const s = await api('dev:stop', { id: otherId });
    if (!alive.current) return;
    setBusy(null);
    if (s && s.ok === false) { setFail({ error: str(s.error) || 'The other dev server could not be stopped.' }); return; }
    if (loadPorts) await loadPorts(true);
    if (!alive.current) return;
    await run('start');
  };

  return (
    <div className="devp">
      <div className="devp-h">
        <span className={`devdot ${running && st.ready ? 'on' : ''}`} />
        <b>{running ? (st.ready ? 'Dev server running' : 'Dev server starting') : startingNow ? 'Dev server starting' : 'Dev server stopped'}</b>
        <span className="muted small">{frameworkName(det.framework || st.framework)}</span>
        <div className="grow" />
        <button className="ibtn sm" onClick={onClose} title="Close"><I i={X} s={14} /></button>
      </div>

      <AppPicker apps={apps} app={app} onPick={onPickApp} onChoose={onChooseApp} onRemove={onRemoveApp} />

      {needsInstall && (
        <div className="pvx-install">
          <span><b>Dependencies are not installed.</b> This project has no node_modules folder yet, so the dev server cannot start. Open a terminal in the project and run <code>{pm} install</code>.</span>
          <div className="row-gap">
            <button className="btn sm primary" onClick={() => { api('shell:openTerminal', { cwd: folder }).then(r => { if (r && r.ok === false && alive.current) setFail({ error: str(r.error) || 'The terminal could not be opened.' }); }); }}><I i={Terminal} s={13} /> Open a terminal here</button>
            {' '}
            <button className="btn sm" onClick={() => { setFail(null); dev.refresh(); }}><I i={RefreshCw} s={13} /> Check again</button>
          </div>
        </div>
      )}

      <div className="devp-row">
        <label className="devp-l" htmlFor={isStatic ? undefined : 'pvx-dev-cmd'}>Command</label>
        {isStatic ? (
          <>
            <code className="devp-cmd">Built-in static server</code>
            <span className="pvx-hint">This folder has an index.html and no package.json, so Studio serves the files itself. No command is needed.{det.subdir ? ` Folder: ${str(det.subdir)}.` : ''}</span>
          </>
        ) : (
          <>
            <input id="pvx-dev-cmd" className="input pvx-cmd" value={cmd} spellCheck={false} placeholder={str(det.cmd) || 'npm run dev'} maxLength={300}
              onChange={e => { touched.current = true; setCmd(e.target.value); clearErr(); }} />
            <span className="pvx-hint">
              {det.found
                ? <>Found in {det.subdir ? `${str(det.subdir)}/` : ''}package.json: <span className="mono">{str(det.cmd)}</span>{det.scriptText ? <> runs <span className="mono">{str(det.scriptText).slice(0, 120)}</span></> : det.script ? ` (script ${str(det.script)})` : ''}. </>
                : <>{str(det.reason) || 'No dev script was found in package.json.'} </>}
              Studio adds the port{lan ? ' and the network host' : ''} for you.
              {det.found && det.cmd && cmd.trim() !== str(det.cmd).trim() && <> <button className="link" onClick={() => { touched.current = true; setCmd(str(det.cmd)); clearErr(); }}>Use the detected command</button></>}
            </span>
          </>
        )}
      </div>

      <div className="devp-row">
        <label className="devp-l" htmlFor="pvx-dev-port">Port</label>
        <div className="portin">
          <input id="pvx-dev-port" className={`input mono ${clash || lowPort || (port && !portNum) ? 'bad' : ''}`} inputMode="numeric" value={port}
            onChange={e => { setPort(e.target.value.replace(/\D/g, '').slice(0, 5)); clearErr(); }} />
          {suggestions.map(s => <button key={s} className="chip-s" title={`Port ${s} is free`} onClick={() => { setPort(String(s)); clearErr(); }}>{s}</button>)}
        </div>
      </div>
      {clash && (clash.serverId != null && !sameId(clash.serverId, project.id) ? (
        <div className="devp-warn"><I i={ShieldAlert} s={14} />
          <span>Port {portNum} is used by the dev server of <b>{str(clash.label) || 'another project'}</b>, which Studio started.
            {' '}<button className="link" disabled={working} onClick={() => takeOver(clash.serverId)}>Stop it and start this one</button></span>
        </div>
      ) : <div className="devp-warn"><I i={ShieldAlert} s={14} /><span>Port {portNum} is used by <b>{str(clash.name) || 'another program'}</b>{clash.pid ? ` (pid ${clash.pid})` : ''}{clash.mine ? ', another Studio dev server' : ''}. Pick another port or stop that program.</span></div>)}
      {port && (!portNum || lowPort) && <div className="devp-warn"><I i={ShieldAlert} s={14} /><span>The port must be a number from 1024 to 65535.</span></div>}
      {moved && <div className="pvx-hint" style={{ padding: '8px 14px 0' }}>Port {st.requestedPort} was asked for, but the server is listening on {st.port}.</div>}
      {errText && (
        <div className="devp-warn"><I i={TriangleAlert} s={14} />
          <span>{errText}{fail && fail.busyBy && !/pid \d+/.test(errText) ? ` In use by ${fmtBusy(fail.busyBy)}.` : ''}
            {fail && fail.busyBy && fail.busyBy.studio && fail.busyBy.id != null && !sameId(fail.busyBy.id, project.id) && <> <button className="link" disabled={working} onClick={() => takeOver(fail.busyBy.id)}>Stop it and start this one</button></>}
            {suggestion > 0 && suggestion !== portNum && <> <button className="link" onClick={() => { setPort(String(suggestion)); clearErr(); }}>Use port {suggestion}</button></>}</span>
        </div>
      )}

      <button className={`devp-toggle ${lan ? 'on' : ''}`} onClick={() => setLan(v => !v)} aria-pressed={lan}>
        <I i={Wifi} s={15} />
        <span><b>Open on my phone</b><span className="muted small">Listens on your Wi-Fi so devices on the same network can open it{dev.lanIp ? ` at ${dev.lanIp}` : ''}</span></span>
        <span className="toggle"><span /></span>
      </button>

      <div className="devp-actions">
        {running || startingNow ? (
          <>
            <button className="btn danger-soft" disabled={stopOff} onClick={() => run('stop')}><I i={Square} s={12} fill="currentColor" /> {stoppingNow ? 'Stopping…' : 'Stop'}</button>
            <button className="btn" disabled={working || !portNum || lowPort || !!clash} onClick={() => run('restart')}><I i={RotateCw} s={14} className={working ? 'spin' : ''} /> Restart{changed ? ' with new settings' : ''}</button>
          </>
        ) : (
          <button className={`btn ${needsInstall ? '' : 'primary'}`} disabled={working || !!clash || !portNum || lowPort} onClick={() => run('start')}>
            {working ? <I i={LoaderCircle} s={14} className="spin" /> : <I i={Play} s={13} fill="currentColor" />} {needsInstall ? 'Start anyway' : 'Start'} on :{port || '…'}
          </button>
        )}
      </div>

      {running && st.ready && localUrl && (
        <div className="devp-urls">
          <div className="url-row">
            <I i={Laptop} s={14} className="muted" />
            <span className="url-l">This computer</span>
            <a className="mono url-v" href={localUrl} title={localUrl} onClick={e => { e.preventDefault(); open(localUrl); }}>{localUrl}</a>
            <button className="ibtn xs" title="Copy" onClick={() => copyText(localUrl, 'Link copied')}><I i={Copy} s={13} /></button>
            <button className="ibtn xs" title="Open in browser" onClick={() => open(localUrl)}><I i={ExternalLink} s={13} /></button>
          </div>
          {lanUrl ? (
            <div className="lan">
              <QR text={lanUrl} />
              <div className="lan-txt">
                <div className="url-row"><I i={Smartphone} s={14} className="muted" /><span className="url-l">Phone / tablet</span></div>
                <div className="mono lan-url">{lanUrl}</div>
                <span className="muted small">Scan with the phone camera. Phone and PC must be on the same Wi-Fi.</span>
                <div className="row-gap">
                  <button className="btn sm" onClick={() => copyText(lanUrl, 'Phone link copied')}><I i={Copy} s={13} /> Copy link</button>
                  {' '}
                  <button className="btn sm ghost" onClick={() => open(lanUrl)}><I i={ExternalLink} s={13} /> Open</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="url-row dim"><I i={Smartphone} s={14} /><span className="url-l">Phone</span><span className="muted small">{runLan ? 'No Wi-Fi or network address was found on this computer' : 'Turn on "Open on my phone" and restart'}</span></div>
          )}
        </div>
      )}

      <div className="devp-logs">
        <div className="pvx-loghead">
          <span className="devp-l">Output</span>
          <div className="grow" />
          <button className="ibtn xs" title="Copy the output" disabled={!log.length} onClick={() => copyText(logText, 'Output copied')}><I i={Copy} s={13} /></button>
        </div>
        <pre className="logs pvx-logs" ref={logRef} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 28; }}>{log.length ? logText : (running ? 'No output yet.' : 'Not running.')}</pre>
      </div>

      <details className="ports">
        <summary><span>Ports in use on this computer</span><span className="muted small">{ports.length}</span></summary>
        <div className="ports-list">
          {ports.length === 0 && <div className="pvx-more">No listening ports were found.</div>}
          {ports.slice(0, 80).map((p, i) => (
            <div key={`${p.port}-${p.pid}-${i}`} className="port-row" title={`${str(p.name) || 'Unknown program'} · pid ${p.pid == null ? '?' : p.pid}`}>
              <span className="mono port-n">:{p.port}</span>
              <span className="port-what">{str(p.name) || 'Unknown program'}</span>
              <span className="mono muted small">pid {p.pid == null ? '?' : p.pid}</span>
              {p.mine && <span className="tag">Studio</span>}
            </div>
          ))}
          {ports.length > 80 && <div className="pvx-more">and {ports.length - 80} more</div>}
        </div>
      </details>
    </div>
  );
}

export function DevPill({ project, dev, toast, apps, app, onPickApp, onOpen, onChooseApp, onRemoveApp }) {
  const [anchor, setAnchor] = useState(null);
  const close = useCallback(() => setAnchor(null), []);
  // Switching between the sites of one project keeps the panel open; another project closes it.
  const pid = project ? (project.appOf ? project.appOf.pid : project.id) : null;
  useEffect(() => { setAnchor(null); }, [pid]);
  if (!devCapable(project, dev)) return null;
  const st = dev.status || STOPPED;
  const up = st.running && st.ready;
  const host = hostOf(st.url) || (st.port ? `localhost:${st.port}` : 'localhost');
  const lanHost = st.lanUrl ? hostOf(st.lanUrl).replace(/:\d+$/, '') : '';
  return (
    <>
      <button className={`sb sb-dev ${up ? 'on' : ''} ${anchor ? 'on' : ''}`} title={up ? `Dev server on ${host}` : 'Dev server'}
        onClick={(e) => { const el = e.currentTarget; if (!anchor && onOpen) onOpen(); setAnchor(a => (a ? null : el)); }}>
        {dev.starting || (st.running && !st.ready) ? <I i={LoaderCircle} s={12} className="spin" /> : <span className={`devdot ${up ? 'on' : ''}`} />}
        {up ? (
          <><span className="mono pvx-pill-t">{host}</span>{lanHost && <span className="sb-lan"><span className="sb-sep2">·</span><I i={Smartphone} s={12} /><span className="mono">{lanHost}</span></span>}</>
        ) : dev.starting || st.running ? 'Starting…' : dev.needsInstall ? 'Install dependencies' : 'Start dev server'}
      </button>
      {anchor && (
        <Pop anchor={anchor} onClose={close} place="top" align="end" width={440} className="pop-flush">
          <DevServerPanel key={String(project.id)} project={project} dev={dev} toast={toast} onClose={close} apps={apps} app={app} onPickApp={onPickApp} onChooseApp={onChooseApp} onRemoveApp={onRemoveApp} />
        </Pop>
      )}
    </>
  );
}

/* ================================================================ 3. useSiteScan */
const normScan = (r) => ({
  issues: arr(r.issues).filter(i => i && typeof i === 'object').map((i, n) => ({
    ...i, id: i.id != null ? i.id : `i${n}`, path: str(i.path != null ? i.path : i.route) || '/', label: str(i.label) || 'Element', msg: str(i.msg),
    sel: str(i.sel), sev: i.sev === 'error' ? 'error' : 'warn', widths: arr(i.widths).map(Number).filter(Boolean), count: +i.count || 1,
  })),
  pages: arr(r.pages).filter(p => p && p.path != null).map(p => ({ ...p, path: str(p.path), title: str(p.title) })),
  failed: arr(r.failed).filter(Boolean).map(f => ({ path: str(f.path != null ? f.path : f.route) || '/', msg: str(f.msg) || 'no answer' })),
  widths: arr(r.widths).map(Number).filter(Boolean), cancelled: !!r.cancelled, pagesTruncated: !!r.pagesTruncated, ms: +r.ms || 0,
});
const EMPTY_RESULT = { issues: [], pages: [], failed: [], widths: [], cancelled: false, pagesTruncated: false, ms: 0 };
const SCAN0 = { status: 'idle', progress: 0, result: null, error: null };

export function useSiteScan({ project, dev, devices, enabled = true, scanId } = {}) {
  const id = project && project.id != null ? (scanId != null ? scanId : project.id) : null;
  const st = dev && dev.status ? dev.status : null;
  const origin = st && st.running && st.ready ? originOf(st.url) : '';
  const startRaw = cleanPath(project && project.dev && project.dev.path);
  const startPath = isHttp(startRaw) ? '/' : startRaw;
  const widthKey = useMemo(() => [...new Set(arr(devices).map(d => d && Math.round(+d.w)).filter(w => w >= 200 && w <= 4000))].sort((a, b) => a - b).join(','), [devices]);
  const [state, setState] = useState(SCAN0);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const flying = useRef(null); // id of the scan that is running in the main process
  const alive = useAlive();
  const usable = !!(enabled && id != null && origin);

  useEffect(() => { setState(SCAN0); }, [id]);

  useEffect(() => {
    if (!usable) { seq.current++; setState(s => ({ ...s, status: 'off', progress: 0, result: null, error: null })); return undefined; }
    const widths = widthKey ? widthKey.split(',').map(Number) : [];
    if (!widths.length) { seq.current++; setState({ status: 'done', progress: 1, result: EMPTY_RESULT, error: null }); return undefined; }
    const my = ++seq.current;
    setState(s => ({ ...s, status: 'scanning', progress: 0, error: null }));
    const offP = subscribe('site:progress', p => {
      if (!p || !sameId(p.id, id) || my !== seq.current) return;
      const total = +p.total || 0;
      if (total > 0) setState(s => (s.status === 'scanning' ? { ...s, progress: Math.max(0, Math.min(1, (+p.done || 0) / total)) } : s));
    });
    const t = setTimeout(async () => {
      flying.current = id;
      const r = await api('site:scan', { id, baseUrl: origin, widths, startPath });
      if (flying.current === id && my === seq.current) flying.current = null;
      if (!alive.current || my !== seq.current) return;
      if (!r || r.ok === false) { setState(s => ({ ...s, status: 'error', progress: 0, error: (r && r.error) ? String(r.error) : 'The site check did not answer.' })); return; }
      if (r.cancelled) { setState(s => ({ ...s, status: 'idle', progress: 0 })); return; }
      setState({ status: 'done', progress: 1, result: normScan(r), error: null });
    }, 600);
    return () => {
      clearTimeout(t); offP();
      if (my === seq.current) seq.current++;
      if (flying.current === id) { flying.current = null; api('site:cancel', { id }); }
    };
  }, [usable, id, origin, widthKey, startPath, nonce, alive]);

  const rescan = useCallback(() => setNonce(n => n + 1), []);
  const cancel = useCallback(() => {
    seq.current++;
    if (flying.current != null) { api('site:cancel', { id: flying.current }); flying.current = null; }
    setState(s => (s.status === 'scanning' ? { ...s, status: 'idle', progress: 0 } : s));
  }, []);
  return useMemo(() => ({ ...state, status: usable ? state.status : 'off', rescan, cancel }), [state, usable, rescan, cancel]);
}

/* ================================================================ 4. ProblemList */
// "360, 393 px" or "360 to 430 px" when it is a run of many tested widths.
export function widthsText(list, all) {
  const ws = [...arr(list)].sort((a, b) => a - b);
  if (!ws.length) return '';
  if (arr(all).length > 2 && ws.length === all.length) return 'every size';
  if (ws.length > 3) return `${ws[0]} to ${ws[ws.length - 1]} px · ${ws.length} sizes`;
  return ws.join(', ') + ' px';
}
export function issuesAsText(issues) {
  return arr(issues).map(i => `${i.path} -> ${i.label} ${i.msg}${arr(i.widths).length ? ` (at ${i.widths.join(', ')} px)` : ''}${i.sel ? ` [${i.sel}]` : ''}`).join('\n');
}
export function askFixText(issues) {
  const n = arr(issues).length;
  return `The responsive check of the running site found ${plural(n, 'problem')}. Each line is: page -> what is wrong (widths where it happens) [CSS selector]. Please fix ${n === 1 ? 'it' : 'them'} without changing how the pages look at other sizes.\n\n${issuesAsText(issues)}`;
}
const OFF_SCAN = { status: 'off', progress: 0, result: null, error: null, rescan() {}, cancel() {} };
const ROW_CAP = 300;

export function ProblemList({ scan: scanIn, route, onPick, onAskFix, compact, activeId }) {
  const scan = scanIn || OFF_SCAN;
  const [only, setOnly] = useState('all'); // all | page | errors
  const off = scan.status === 'off';
  const res = off ? null : scan.result;
  const all = res ? arr(res.issues) : [];
  const failed = res ? arr(res.failed) : [];
  const nPages = res ? (typeof res.pages === 'number' ? res.pages : arr(res.pages).length) : 0;
  const nSizes = res ? arr(res.widths).length : 0;
  const errors = all.filter(i => i.sev === 'error').length;
  const list = all.filter(i => (only === 'page' ? onPage(i, route) : only === 'errors' ? i.sev === 'error' : true));
  const failedShown = only === 'page' ? failed.filter(f => onPage(f, route)) : failed;
  const here = all.filter(i => onPage(i, route)).length;
  const scanning = scan.status === 'scanning';
  const rescan = () => { if (scan.rescan) scan.rescan(); };
  return (
    <div className={`pb ${compact ? 'compact' : ''}`}>
      <div className="pb-bar">
        <div className="seg xs">
          <button className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>All pages <span className="pb-n">{all.length}</span></button>
          <button className={only === 'page' ? 'on' : ''} onClick={() => setOnly('page')}>This page <span className="pb-n">{here}</span></button>
          <button className={only === 'errors' ? 'on' : ''} onClick={() => setOnly('errors')}>Breaks layout <span className="pb-n">{errors}</span></button>
        </div>
        <div className="grow" />
        <button className="ibtn sm" title="Copy the list as text" disabled={!list.length} onClick={() => copyText(issuesAsText(list), `Copied ${plural(list.length, 'problem')}`)}><I i={Copy} s={13} /></button>
        {scanning && scan.cancel
          ? <button className="ibtn sm" title="Stop checking" onClick={scan.cancel}><I i={X} s={13} /></button>
          : <button className="ibtn sm" title="Check every page again" disabled={off} onClick={rescan}><I i={RefreshCw} s={13} /></button>}
        <button className="btn sm primary" disabled={!list.length || !onAskFix} onClick={() => onAskFix && onAskFix(list, askFixText(list))}><I i={Sparkles} s={13} /> <span className="hide-narrow">Ask zot to fix</span><span className="show-narrow">Fix</span></button>
      </div>
      {scanning && <div className="pb-prog"><i style={{ width: `${Math.round((+scan.progress || 0) * 100)}%` }} /></div>}
      <div className="pb-list">
        {off && <div className="pb-empty"><I i={Play} s={18} className="muted" /><span>Start the dev server to check the site.</span></div>}
        {scan.status === 'error' && <div className="pb-empty"><I i={TriangleAlert} s={18} className="bad-t" /><span>The check could not finish: {str(scan.error) || 'unknown reason'}</span><button className="btn sm" onClick={rescan}>Try again</button></div>}
        {!off && scan.status !== 'error' && !res && (scanning
          ? <div className="pb-empty"><I i={LoaderCircle} s={18} className="spin accent-t" /><span>Checking every page at every device size…</span></div>
          : <div className="pb-empty"><I i={ScanSearch} s={18} className="muted" /><span>The site has not been checked yet.</span><button className="btn sm" onClick={rescan}>Check now</button></div>)}
        {failedShown.slice(0, 50).map((f, i) => (
          <div key={'f' + i} className="pb-row error static">
            <span className="pb-ic"><I i={CircleAlert} s={13} /></span>
            <span className="pb-txt"><span className="pb-path mono">{f.path}</span><span className="pb-arrow">→</span>Page could not be loaded: {f.msg}</span>
          </div>
        ))}
        {res && scan.status !== 'error' && list.length === 0 && failedShown.length === 0 && (
          <div className="pb-empty ok">
            <I i={CircleCheck} s={18} />
            <span>{all.length === 0
              ? (nSizes === 0 ? 'Pick at least one device to check the site.' : `No problems on ${plural(nPages, 'page')} at ${plural(nSizes, 'device size')}.`)
              : only === 'page' ? 'No problems on this page.' : 'Nothing breaks the layout.'}</span>
            {all.length > 0 && <button className="link" onClick={() => setOnly('all')}>Show all {all.length}</button>}
          </div>
        )}
        {list.slice(0, ROW_CAP).map((it, n) => (
          <button key={it.id != null ? it.id : 'n' + n} className={`pb-row ${it.sev} ${activeId === it.id ? 'on' : ''}`} onClick={() => onPick && onPick(it)}
            title={`Open ${it.path}${it.worstW ? ` at ${it.worstW}px` : ''} and highlight it${it.sel ? ` · ${it.sel}` : ''}`}>
            <span className="pb-ic"><I i={it.sev === 'error' ? CircleAlert : TriangleAlert} s={13} /></span>
            <span className="pb-txt">
              <span className="pb-path mono">{str(it.path != null ? it.path : it.route) || '/'}</span><span className="pb-arrow">→</span>
              <b>{str(it.label) || 'Element'}</b> {str(it.msg)}{it.count > 1 ? ` (${it.count} of them)` : ''}
            </span>
            <span className="pb-w mono">{widthsText(it.widths, res ? res.widths : [])}</span>
          </button>
        ))}
        {list.length > ROW_CAP && <div className="pvx-more">and {list.length - ROW_CAP} more. Copy the list to see all of them.</div>}
      </div>
      {res && !compact && (
        <div className="pb-foot muted small">
          Checked {plural(nPages, 'page')}{res.pagesTruncated ? ' (the site has more)' : ''} at {arr(res.widths).join(', ') || 'no'} px
        </div>
      )}
    </div>
  );
}

/* ================================================================ 5. PreviewPanel */
function AddressField({ origin, path, onGo, pages, issues, startPath, disabled }) {
  const [draft, setDraft] = useState(null);
  const [menu, setMenu] = useState(null);
  const boxRef = useRef(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const here = arr(issues).filter(i => onPage(i, path)).length;
  const list = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const p of [{ path: startPath || '/', title: 'Start page' }, ...arr(pages)]) {
      if (!p || !p.path) continue;
      const k = pageKey(p.path);
      if (seen.has(k)) { if (p.title && out.length && pageKey(out[0].path) === k && out[0].title === 'Start page') out[0] = { ...out[0], title: p.title }; continue; }
      seen.add(k);
      out.push(p);
    }
    return out;
  }, [pages, startPath]);
  const submit = () => { const v = draft; setDraft(null); if (v != null && v.trim()) onGo(v); };
  return (
    <>
      <div className="url pvx-url" ref={boxRef} title={joinUrl(origin, path)}>
        <I i={Lock} s={12} className="muted" />
        <span className="pvx-host">{hostOf(origin) || 'localhost'}</span>
        <input aria-label="Page address" spellCheck={false} disabled={disabled} value={draft == null ? path : draft}
          onChange={e => setDraft(e.target.value)} onFocus={e => { try { e.target.select(); } catch { /* ignore */ } }}
          onBlur={() => setDraft(null)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); e.currentTarget.blur(); } else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); e.currentTarget.blur(); } }} />
        {here > 0 && <span className="url-bad" title={`${plural(here, 'problem')} on this page`}>{here}</span>}
        <button className="ibtn xs" title="Pick a page of the site" onMouseDown={e => e.preventDefault()} onClick={() => setMenu(m => (m ? null : boxRef.current))}><I i={ChevronDown} s={13} /></button>
      </div>
      {menu && (
        <Pop anchor={menu} onClose={closeMenu} width={Math.max(300, Math.min(460, menu.offsetWidth || 320))}>
          <div className="pop-h">Pages of this site</div>
          <div className="pvx-pages">
            {list.slice(0, 200).map(p => {
              const n = arr(issues).filter(i => onPage(i, p.path)).length;
              return <MenuItem key={p.path} label={p.path} sub={p.title || undefined} checked={onPage(p, path)} hint={n ? plural(n, 'problem') : undefined}
                onClick={() => { setMenu(null); onGo(p.path); }} />;
            })}
            {arr(pages).length === 0 && <div className="pvx-more">More pages show up here after the site check has run.</div>}
          </div>
        </Pop>
      )}
    </>
  );
}

// What the viewport shows when there is no page to show.
export function ServerState({ project, dev, toast, className = '' }) {
  const st = (dev && dev.status) || STOPPED;
  const det = (dev && dev.detect) || {};
  const saved = (project && project.dev) || {};
  const alive = useAlive();
  const [busy, setBusy] = useState(false);
  const cmd = str(saved.cmd || det.cmd || st.cmd);
  const pm = str(det.packageManager) || 'npm';
  const port = validPort(saved.port) || validPort(det.defaultPort) || 3000;
  const starting = !!(dev && (dev.starting || (st.running && !st.ready)));
  if (starting) {
    const tail = arr(st.log).slice(-6).join('\n');
    return (
      <div className={`pvx-state ${className}`}>
        <I i={LoaderCircle} s={26} className="spin accent-t" />
        <b>Starting the dev server…</b>
        <span className="muted mono small">{cmd}</span>
        {dev.slow && <span className="muted small">This is taking longer than usual. The output below shows what it is doing.</span>}
        {tail && <pre className="pvx-tail">{tail}</pre>}
        <button className="btn sm" disabled={!!dev.stopping} onClick={() => dev.stop()}><I i={Square} s={11} fill="currentColor" /> Stop</button>
      </div>
    );
  }
  const needsInstall = !!(dev && dev.needsInstall);
  const go = async () => {
    if (!dev || busy) return;
    setBusy(true);
    const r = await dev.start();
    if (!alive.current) return;
    setBusy(false);
    if (r && r.ok === false) {
      const free = validPort(r.suggestion);
      try { if (toast) toast((str(r.error) || 'The dev server could not be started.') + (free ? ` Port ${free} is free: pick it in the dev server menu.` : '')); } catch { /* ignore */ }
    }
  };
  const errTail = !needsInstall && st.error ? arr(st.log).slice(-4).join('\n') : '';
  return (
    <div className={`pvx-state ${className}`}>
      <I i={needsInstall ? Package : Play} s={26} className="muted" />
      <b>{needsInstall ? 'Dependencies are not installed' : 'Dev server is stopped'}</b>
      {needsInstall
        ? <span className="muted small">Run {pm} install in the project folder, then start the dev server.</span>
        : <span className="muted mono small">{cmd}</span>}
      {st.error && !needsInstall && <span className="pvx-err">{st.error}</span>}
      {errTail && <pre className="pvx-tail">{errTail}</pre>}
      {needsInstall && project && <button className="btn primary" onClick={() => api('shell:openTerminal', { cwd: runFolder(project, det) })}><I i={Terminal} s={14} /> Open a terminal here</button>}
      {needsInstall && <button className="link" onClick={() => dev.refresh && dev.refresh()}>I have installed them: check again</button>}
      <button className={`btn ${needsInstall ? 'sm' : 'primary'}`} disabled={busy || !dev} onClick={go}>{busy ? <I i={LoaderCircle} s={14} className="spin" /> : <I i={Play} s={14} />} {needsInstall ? 'Start anyway' : 'Start'} on :{port}</button>
    </div>
  );
}

export function PreviewPanel(props) {
  const { project, dev, onClose } = props;
  if (!devCapable(project, dev)) {
    const looking = !!(project && project.path && dev && dev.detect == null);
    return (
      <div className="panel">
        <PanelHead title="Preview" onClose={onClose} />
        <div className="panel-empty">
          <I i={looking ? LoaderCircle : MonitorSmartphone} s={26} className={looking ? 'spin muted' : 'muted'} />
          <b>{!project ? 'No project open' : looking ? 'Looking for a dev server…' : 'Nothing to preview here'}</b>
          <span className="muted">{!project ? 'Open a project folder to preview its website.'
            : looking ? 'Reading package.json.'
              : `${str(dev && dev.detect && dev.detect.reason) || 'No package.json or index.html was found in this folder.'} So there is no website to show.`}</span>
        </div>
      </div>
    );
  }
  return <PreviewInner key={String(project.id)} {...props} />;
}

function PreviewInner({ project, dev, scan: scanIn, devices, onManageDevices, toast, onClose, onOpenLab, onOpenBoard, onAskZot }) {
  const scan = scanIn || OFF_SCAN;
  const myDevices = arr(devices);
  const say = useCallback((m) => { try { if (toast) toast(m); } catch { /* ignore */ } }, [toast]);
  const alive = useAlive();
  const drag = useDrag();
  const st = dev.status || STOPPED;
  const origin = originOf(st.url);
  const ready = !!(st.running && st.ready && origin);
  const saved = project.dev || {};
  const startPath = (() => { const p = cleanPath(saved.path); return isHttp(p) ? '/' : p; })();
  const pathKey = pathKeyOf(project.id);
  const [path, setPath] = useState(() => cleanPath(store.get(pathKey, startPath)));
  const [width, setWidth] = useStoredNumber(W_KEY, 393, MIN_W, MAX_W);
  const widthRef = useRef(width);
  widthRef.current = width;
  const wv = useWebview();
  const [remount, setRemount] = useState(0);
  // The main process stops a preview whose page uses too much memory; say so instead of a plain "crashed".
  const [memStop, setMemStop] = useState(null);
  useEffect(() => on('preview:memoryStopped', (p) => { if (p && typeof p.mb === 'number') setMemStop({ mb: p.mb, at: Date.now() }); }), []);
  useEffect(() => { setMemStop(null); }, [remount]);
  const [overflow, setOverflow] = useState(null);
  const [breakpoints, setBreakpoints] = useState([]);
  const [zones, setZones] = useState([]);
  const [sweeping, setSweeping] = useState(false);
  const [progress, setProgress] = useState(0);
  const sweepCtl = useRef(null);
  const [focus, setFocus] = useState(null);
  const [pbOpen, setPbOpen] = useState(() => store.get('zs.problemsOpen', true) !== false);
  const [pbH, setPbH] = useStoredNumber('zs.problemsH', 210, 96, 1400);
  const vpRef = useRef(null);
  const bodyRef = useRef(null);
  const size = useSize(vpRef);
  const body = useSize(bodyRef);
  const { exec, nav, url: wvUrl, tick, ready: wvReady, loading } = wv;

  useEffect(() => () => { if (sweepCtl.current) sweepCtl.current.cancelled = true; }, []);

  // The device board (or anything else) can ask the panel to show a width or a page.
  useEffect(() => {
    const onW = (e) => { const n = +(e && e.detail); if (n) setWidth(clampW(n)); };
    const onP = (e) => { const d = e && e.detail; if (d && sameId(d.id, project.id) && d.path) goRef.current(d.path); };
    window.addEventListener(W_EVT, onW);
    window.addEventListener(P_EVT, onP);
    return () => { window.removeEventListener(W_EVT, onW); window.removeEventListener(P_EVT, onP); };
  }, [setWidth, project.id]);

  // The page moved (a link was clicked inside it, back, forward): follow it.
  useEffect(() => {
    if (!wvUrl || !origin) return;
    const p = pathOfUrl(wvUrl, origin);
    setPath(p);
    if (p[0] === '/') store.set(pathKey, p);
  }, [wvUrl, origin, pathKey]);

  const go = useCallback((p) => {
    const next = cleanPath(p);
    setPath(next);
    if (next[0] === '/') store.set(pathKey, next);
    if (origin) nav(joinUrl(origin, next));
  }, [origin, nav, pathKey]);
  const goRef = useRef(go);
  goRef.current = go;

  const page = pageKey(path);
  useEffect(() => { setZones([]); setOverflow(null); }, [page]);
  useEffect(() => { if (!ready) { setOverflow(null); setBreakpoints([]); setZones([]); } }, [ready]);


  // A page that is stuck in a script (endless loop) answers nothing and cannot even be navigated away from.
  // Three unanswered pings in a row (about 10 s) and the person is offered a fresh start of the preview.
  const [hung, setHung] = useState(false);
  const crashedNow = wv.crashed;
  useEffect(() => {
    setHung(false);
    // Not while a page is still loading: scripts sent to a loading page wait for the load, that is not a stuck page.
    if (!wvReady || crashedNow || sweeping || loading) return undefined;
    let live = true, misses = 0;
    const iv = setInterval(() => {
      try { if (document.hidden) return; } catch { /* ignore */ }
      exec('1', 2600).then(v => { if (!live || !alive.current) return; misses = v === 1 ? 0 : misses + 1; setHung(misses >= 3); });
    }, 3200);
    return () => { live = false; clearInterval(iv); };
  }, [wvReady, crashedNow, sweeping, loading, remount, exec, alive]);

  // While a page loads, a script that never ends looks exactly like a slow page (neither answers). After 30 s of
  // loading the person gets a calm notice with a way out, instead of an endless loading bar.
  const [slowLoad, setSlowLoad] = useState(false);
  // A stuck page cannot be navigated away from, and starting it again loops again: a fresh preview on the
  // project's start page is the way out.
  const openStart = () => { setSlowLoad(false); setHung(false); setPath(startPath); store.set(pathKey, startPath); setRemount(k => k + 1); };
  useEffect(() => {
    setSlowLoad(false);
    if (!loading || crashedNow) return undefined;
    const t = setTimeout(() => { if (alive.current) setSlowLoad(true); }, 30000);
    return () => clearTimeout(t);
  }, [loading, crashedNow, remount, alive]);

  // Fits / overflows: after every load, navigation and width change, and now and then for hot reloads.
  const hasError = !!wv.error;
  useEffect(() => {
    if (!wvReady || loading || sweeping || hasError) return undefined;
    let live = true;
    const read = (target, wait) => exec(inPage(S_MEASURE, target, wait), wait + 1500).then(r => { if (live && alive.current && r && typeof r.ov === 'number' && !r.stale) setOverflow(Math.round(r.ov)); });
    const t = setTimeout(() => read(width, MEASURE_WAIT), 140);
    const iv = setInterval(() => { try { if (document.hidden) return; } catch { /* ignore */ } read(0, 0); }, 3000);
    return () => { live = false; clearTimeout(t); clearInterval(iv); };
  }, [width, wvReady, loading, tick, sweeping, hasError, exec, alive]);

  useEffect(() => {
    if (!wvReady || loading || hasError) return undefined;
    let live = true;
    const t = setTimeout(() => {
      exec(inPage(S_BREAKPOINTS)).then(r => {
        if (!live || !alive.current || !Array.isArray(r)) return;
        const next = r.map(Number).filter(n => n >= 200 && n <= 4000).slice(0, 40);
        setBreakpoints(prev => (prev.join() === next.join() ? prev : next));
      });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [wvReady, loading, tick, hasError, exec, alive]);

  // Outline the picked problem once its page is showing at the right width.
  const focusSel = focus && onPage(focus, path) ? str(focus.sitePath) : '';
  const focusId = focus ? focus.id : null;
  useEffect(() => {
    if (!wvReady || loading) return undefined;
    let live = true;
    const t = setTimeout(() => { if (live) exec(inPage(S_FOCUS, focusSel, FOCUS_CSS)); }, focusSel ? 280 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [focusSel, focusId, width, wvReady, loading, tick, exec]);

  const pick = (it) => {
    if (!it) return;
    setFocus(it);
    if (it.worstW) setWidth(clampW(it.worstW));
    if (!onPage(it, path)) go(it.path);
  };

  const findBreaks = useCallback(async () => {
    if (sweepCtl.current) { sweepCtl.current.cancelled = true; return; }
    if (!wv.ready) return;
    const ctl = { cancelled: false };
    sweepCtl.current = ctl;
    setSweeping(true); setProgress(0);
    const r = await sweepWidths({ wv, from: MIN_W, to: 1920, step: 8, ctl, restoreWidth: () => widthRef.current, onProgress: (w) => { if (alive.current) setProgress(widthPct(w)); } });
    if (sweepCtl.current === ctl) sweepCtl.current = null;
    if (!alive.current) return;
    setSweeping(false); setProgress(0);
    if (!r) return;
    if (r.cancelled) { say('Stopped looking for breaks'); return; }
    if (!r.ok) { say('The page changed while it was being measured. Try again.'); return; }
    if (!r.resized) { say('The page could not be resized for measuring.'); return; }
    setZones(r.zones);
    say(r.zones.length ? `This page overflows at ${r.zones.map(z => (z[0] === z[1] ? `${z[0]}px` : `${z[0]} to ${z[1]}px`)).join(', ')}` : 'This page fits at every width from 320 to 1920 px');
  }, [wv, alive, say]);

  const issues = scan.status !== 'off' && scan.result ? arr(scan.result.issues) : [];
  const pages = scan.status !== 'off' && scan.result ? arr(scan.result.pages) : [];
  const nErr = issues.filter(i => i.sev === 'error').length;
  const nWarn = issues.length - nErr;
  // In a low window the page itself must stay visible: the device buttons go on one row and the list gives way.
  const short = body.h > 0 && body.h < 520;
  const maxPb = Math.max(96, (body.h || 700) - (short ? 320 : 200));
  const pbHeight = Math.min(pbH, maxPb);
  const avail = Math.max(120, size.w - 40);
  const scale = Math.min(1, avail / Math.max(1, width));
  const frameH = Math.max(300, Math.round((size.h - 34) / scale));
  const activeDevice = myDevices.find(d => d && d.w === width);
  const fullUrl = joinUrl(origin || `http://localhost:${validPort(saved.port) || 3000}`, path);
  const togglePb = () => setPbOpen(o => { store.set('zs.problemsOpen', !o); return !o; });
  const openLab = () => {
    const o = origin || `http://localhost:${validPort(saved.port) || validPort((dev.detect || {}).defaultPort) || 3000}`;
    const params = { id: project.id, name: project.name, cwd: project.path, origin: o, path: isHttp(path) ? startPath : path, w: width, start: startPath };
    if (onOpenLab) onOpenLab(params); else api('preview:lab', params);
  };
  // What zot sees: this page, at this size (a drag sends only its final width, see reportView).
  useConsoleReport(wv.el);
  const viewDevice = activeDevice ? str(activeDevice.name) : 'Custom width';
  useEffect(() => {
    reportView({ preview: { open: true, url: ready ? fullUrl : '', path: str(path), width, height: frameH, device: viewDevice } });
  }, [ready, fullUrl, path, width, frameH, viewDevice]);
  useEffect(() => () => reportView({ preview: null }), []);
  const askFix = (list, text) => {
    if (onAskZot) onAskZot(text);
    else copyText(text, `Copied ${plural(list.length, 'problem')} for zot`);
  };

  return (
    <div className="panel">
      <PanelHead title="Preview" onClose={onClose}>
        <Tip info={{ title: 'Open Preview Lab', risk: 'safe', what: 'Opens the preview in its own window for a second monitor. It has a side panel with exact width steps, iOS / Android / macOS / Windows profiles and checks for the page you are looking at.' }} place="bottom">
          <button className="btn sm" onClick={openLab}><I i={AppWindow} s={14} /> <span className="hide-narrow">Open Lab</span></button>
        </Tip>
      </PanelHead>

      <div className={`pv-body ${short ? 'pvx-short' : ''}`} ref={bodyRef}>
        <div className="urlbar">
          <button className="ibtn sm" title="Back" disabled={!ready || !wv.canBack} onClick={wv.back}><I i={ArrowLeft} s={15} /></button>
          <button className="ibtn sm" title="Forward" disabled={!ready || !wv.canFwd} onClick={wv.forward}><I i={ArrowRight} s={15} /></button>
          <button className="ibtn sm" title="Reload" disabled={!ready} onClick={() => { if (wv.crashed) setRemount(k => k + 1); else if (wv.error) wv.retry(); else wv.reload(); }}><I i={RotateCw} s={14} className={ready && wv.loading ? 'spin' : ''} /></button>
          <AddressField origin={origin || `http://localhost:${validPort(saved.port) || 3000}`} path={path} onGo={(p) => { setFocus(null); go(p); }} pages={pages} issues={issues} startPath={startPath} />
          <button className="ibtn sm" title="Open in your browser" onClick={() => api('shell:openExternal', { url: fullUrl })}><I i={ExternalLink} s={14} /></button>
        </div>

        <div className="devchips">
          {myDevices.filter(Boolean).map(d => {
            const Ic = KIND_ICON[d.kind] || Monitor;
            return (
              <button key={d.id} className={`dchip ${width === d.w ? 'on' : ''}`} onClick={() => setWidth(clampW(d.w))} title={`${d.name} · ${d.w}×${d.h}`}>
                <I i={Ic} s={13} /> <span className="dchip-n">{d.name}</span> <span className="dchip-w">{d.w}</span>
              </button>
            );
          })}
          <button className="dchip add" onClick={() => onManageDevices && onManageDevices()} title="Add or remove devices"><I i={Plus} s={13} /> Devices</button>
        </div>

        <div className="wctl">
          <WidthTrack width={width} setWidth={setWidth} breakpoints={breakpoints} zones={zones} scanning={sweeping} progress={progress} />
          <div className="wctl-row">
            <label className="wnum"><NumField value={width} onCommit={(n) => setWidth(clampW(n))} min={MIN_W} max={MAX_W} label="Width in pixels" /> px</label>
            <span className="muted small wctl-dev">{activeDevice ? activeDevice.name : 'Custom width'}{scale < 1 ? ` · shown at ${Math.round(scale * 100)}%` : ''}</span>
            <div className="grow" />
            {ready && !wv.error && !wv.crashed && overflow != null && (
              <span className={`ovf ${overflow ? 'bad' : 'good'}`}>{overflow ? <><I i={TriangleAlert} s={13} /> Overflows by {overflow}px</> : <><I i={Check} s={13} /> Fits</>}</span>
            )}
            <Tip info={{ title: 'Find where this page breaks', risk: 'safe', what: 'Slides the width from 320 to 1920 px and marks every range where this page scrolls sideways in red on the bar above. CSS breakpoints are the small ticks.' }} place="bottom">
              <button className="btn sm" onClick={findBreaks} disabled={!sweeping && (!ready || !wv.ready || !!wv.error || wv.crashed)}>
                <I i={sweeping ? X : ScanSearch} s={14} /> {sweeping ? 'Stop' : 'Find breaks'}
              </button>
            </Tip>
            <button className="btn sm" onClick={() => onOpenBoard && onOpenBoard()}><I i={MonitorSmartphone} s={14} /> All devices</button>
          </div>
        </div>

        <div className="viewport" ref={vpRef}>
          {!ready ? <ServerState project={project} dev={dev} toast={toast} /> : size.w > 0 && (
            <div className="frame-wrap" style={{ width: width * scale, height: frameH * scale }}>
              <div className="pvx-clip">
                <WebPage key={`${origin}|${remount}`} attach={wv.attach} src={joinUrl(origin, path)} w={width} h={frameH} scale={scale} />
              </div>
              {wv.loading && !wv.error && !wv.crashed && <div className="pvx-loadbar"><i /></div>}
              <div className="frame-handle" title="Drag to change the page width" onMouseDown={(e) => {
                const startW = width, k = scale;
                drag(e, (dx) => setWidth(clampW(startW + (dx * 2) / k)));
              }}><span /></div>
              {sweeping && <div className="frame-scan"><I i={ScanSearch} s={16} /> Measuring every width…</div>}
              {focus && onPage(focus, path) && !wv.error && !wv.crashed && <button className="frame-focus" onClick={() => setFocus(null)} title="Remove the highlight"><I i={X} s={12} /> {focus.label}</button>}
              {wv.error && !wv.crashed && (
                <div className="pvx-over" role="alert">
                  <I i={TriangleAlert} s={24} className="bad-t" />
                  <b>This page did not load</b>
                  <span className="muted">{wv.error.text}{wv.error.code ? ` (${wv.error.code})` : ''}</span>
                  <span className="muted mono small">{wv.error.url}</span>
                  <button className="btn primary" onClick={wv.retry}><I i={RotateCw} s={14} /> Retry</button>
                </div>
              )}
              {wv.crashed && (
                <div className="pvx-over" role="alert">
                  <I i={TriangleAlert} s={24} className="bad-t" />
                  <b>The page stopped working</b>
                  <span className="muted">{memStop && Date.now() - memStop.at < 15000
                    ? `The page used ${memStop.mb >= 1024 ? (memStop.mb / 1024).toFixed(1) + ' GB' : memStop.mb + ' MB'} of memory, so Studio stopped it to keep the computer responsive. Your project and the dev server are fine.`
                    : 'The preview of this page crashed. Your project and the dev server are fine.'}</span>
                  <button className="btn primary" onClick={() => setRemount(k => k + 1)}><I i={RotateCw} s={14} /> Reload</button>
                </div>
              )}
              {slowLoad && loading && !hung && !wv.crashed && !wv.error && (
                <div className="pvx-slow" role="status">
                  <I i={LoaderCircle} s={14} className="spin muted" />
                  <span>This page is still loading after 30 seconds.</span>
                  <button className="btn sm" onClick={() => { setSlowLoad(false); setRemount(k => k + 1); }}><I i={RotateCw} s={13} /> Start the preview again</button>
                  {pageKey(path) !== pageKey(startPath) && <button className="btn sm" onClick={openStart}>Open the start page</button>}
                </div>
              )}
              {hung && !wv.crashed && !wv.error && (
                <div className="pvx-over" role="alert">
                  <I i={TriangleAlert} s={24} className="bad-t" />
                  <b>The page is not responding</b>
                  <span className="muted">A script on this page is keeping it busy (often an endless loop). The rest of Studio and the dev server are fine.</span>
                  <button className="btn primary" onClick={() => { setHung(false); setRemount(k => k + 1); }}><I i={RotateCw} s={14} /> Start the preview again</button>
                  {pageKey(path) !== pageKey(startPath) && <button className="btn" onClick={openStart}>Open the start page</button>}
                  <button className="link" onClick={() => setHung(false)}>Keep waiting</button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className={`problems ${pbOpen ? 'open' : ''}`} style={pbOpen ? { height: pbHeight } : undefined}>
          {pbOpen && <Resizer edge="top" value={pbHeight} onChange={setPbH} min={96} max={maxPb} reset={210} label="Resize the problems list" />}
          <div className="problems-h" onClick={togglePb} role="button" tabIndex={0} aria-expanded={pbOpen}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePb(); } }}>
            <I i={ChevronRight} s={13} className={`tw ${pbOpen ? 'rot' : ''}`} />
            <b>Problems</b>
            {scan.status === 'scanning' && <span className="muted small"><I i={LoaderCircle} s={11} className="spin" /> checking {Math.round((+scan.progress || 0) * 100)}%</span>}
            {nErr > 0 && <span className="pill bad"><I i={CircleAlert} s={11} /> {plural(nErr, 'layout break')}</span>}
            {nWarn > 0 && <span className="pill warn"><I i={TriangleAlert} s={11} /> {plural(nWarn, 'warning')}</span>}
            {scan.status === 'done' && scan.result && !issues.length && !arr(scan.result.failed).length && pages.length > 0 && <span className="pill ok"><I i={Check} s={11} /> all {pages.length} pages clean</span>}
            <div className="grow" />
            <span className="muted small hide-narrow">{scan.status !== 'off' && scan.result ? `${plural(pages.length, 'page')} × ${plural(arr(scan.result.widths).length, 'size')}` : ''}</span>
          </div>
          {pbOpen && <ProblemList scan={scan} route={path} onPick={pick} activeId={focusId} onAskFix={askFix} />}
        </div>
      </div>
    </div>
  );
}

/* ================================================================ 6. ResponsiveBoard */
const BOARD_MAX = 8;

function BoardFrame({ d, url, scale, onStatus }) {
  const wv = useWebview();
  const { exec, nav, tick, ready, loading } = wv;
  const first = useRef(url);
  useEffect(() => { if (first.current === url) return; first.current = url; nav(url); }, [url, nav]);
  const failed = !!wv.error || wv.crashed;
  useEffect(() => {
    if (failed) { onStatus(d.id, -1); return undefined; }
    if (!ready || loading) return undefined;
    let live = true;
    const t = setTimeout(() => { exec(inPage(S_MEASURE, d.w, MEASURE_WAIT), MEASURE_WAIT + 1500).then(r => { if (live && r && typeof r.ov === 'number' && !r.stale) onStatus(d.id, Math.round(r.ov)); }); }, 220);
    return () => { live = false; clearTimeout(t); };
  }, [ready, loading, tick, failed, exec, d.id, d.w, onStatus]);
  return (
    <>
      <div className="pvx-clip"><WebPage attach={wv.attach} src={url} w={d.w} h={d.h} scale={scale} /></div>
      {wv.loading && !failed && <div className="pvx-loadbar"><i /></div>}
      {failed && <div className="pvx-bload"><I i={TriangleAlert} s={16} className="bad-t" /><span>{wv.crashed ? 'Stopped working' : 'Did not load'}</span></div>}
    </>
  );
}

export function ResponsiveBoard({ project, dev, devices, scan: scanIn, onClose, onManage, onPick, onAskZot, toast }) {
  const scan = scanIn || OFF_SCAN;
  const myDevices = useMemo(() => arr(devices).filter(d => d && d.id != null && d.w > 0 && d.h > 0), [devices]);
  const st = (dev && dev.status) || STOPPED;
  const origin = originOf(st.url);
  const ready = !!(project && st.running && st.ready && origin);
  const pid = project ? project.id : null;
  const startPath = (() => { const p = cleanPath(project && project.dev && project.dev.path); return isHttp(p) ? '/' : p; })();
  const [path, setPath] = useState(() => { const p = cleanPath(pid != null ? store.get(pathKeyOf(pid), startPath) : startPath); return isHttp(p) ? startPath : p; });
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState({});
  const idsKey = myDevices.map(d => d.id).join('|');
  const [loaded, setLoaded] = useState(() => myDevices.slice(0, BOARD_MAX).map(d => d.id));
  const ref = useRef(null);
  const size = useSize(ref);

  useEffect(() => { const p = cleanPath(pid != null ? store.get(pathKeyOf(pid), startPath) : startPath); setPath(isHttp(p) ? startPath : p); /* eslint-disable-next-line */ }, [pid]);
  useEffect(() => {
    setLoaded(prev => {
      const have = new Set(myDevices.map(d => d.id));
      const keep = prev.filter(id => have.has(id));
      for (const d of myDevices) { if (keep.length >= BOARD_MAX) break; if (!keep.includes(d.id)) keep.push(d.id); }
      return keep;
    });
    setStatus({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);
  useEffect(() => { setStatus({}); }, [path, origin, ready]);

  const onStatus = useCallback((id, v) => setStatus(s => (s[id] === v ? s : { ...s, [id]: v })), []);
  const load = (id) => {
    const next = loaded.includes(id) ? loaded : [...loaded, id].slice(-BOARD_MAX);
    setLoaded(next);
    // A device that was unloaded to make room has no measurement any more.
    setStatus(s => { const keep = {}; for (const d of myDevices) { if (next.includes(d.id) && s[d.id] !== undefined) keep[d.id] = s[d.id]; } return keep; });
  };
  const loadedSet = new Set(loaded);
  const shown = myDevices.filter(d => loadedSet.has(d.id));
  const measured = shown.filter(d => status[d.id] !== undefined);
  const bad = shown.filter(d => status[d.id] > 0);
  const n = myDevices.length;
  const gaps = 18 * Math.max(0, n - 1) + 48;
  const totalW = Math.max(1, myDevices.reduce((s, d) => s + d.w, 0));
  const maxH = Math.max(1, ...myDevices.map(d => d.h));
  const scale = Math.max(0.12, Math.min(1, (size.w - gaps - n * 8) / totalW, (size.h - 80) / maxH)) || 0.12;
  const url = joinUrl(origin, path);
  const pages = scan.status !== 'off' && scan.result ? arr(scan.result.pages) : [];
  const setPage = (p) => { const next = cleanPath(p); const ok = isHttp(next) ? (originOf(next) === origin ? pathOfUrl(next, origin) : path) : next; setDraft(null); setPath(ok); if (pid != null && ok[0] === '/') store.set(pathKeyOf(pid), ok); };
  const pickDevice = (d) => { showInPreview({ id: pid, width: d.w, path }); if (onPick) onPick(d.w); };
  const ask = () => {
    const text = `On ${path} the page scrolls sideways on ${plural(bad.length, 'device')}:\n${bad.map(d => `${d.name} (${d.w} px wide): ${status[d.id]} px too wide`).join('\n')}\n\nPlease fix the layout so the page fits at these widths without changing how it looks at other sizes.`;
    if (onAskZot) onAskZot(text); else copyText(text, 'Copied for zot');
  };

  return (
    <div className="board">
      <div className="board-h">
        <I i={MonitorSmartphone} s={18} />
        <b>All devices</b>
        <span className="pvx-path" title={url}>
          <input className="input" aria-label="Page address" spellCheck={false} value={draft == null ? path : draft} onChange={e => setDraft(e.target.value)}
            onBlur={() => setDraft(null)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (draft != null && draft.trim()) setPage(draft); e.currentTarget.blur(); } else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); e.currentTarget.blur(); } }} />
          {pages.length > 0 && (
            <select className="lab-page" aria-label="Pages of this site" value={pages.some(p => p.path === path) ? path : ''} onChange={e => { if (e.target.value) setPage(e.target.value); }}>
              <option value="">Pick a page…</option>
              {pages.slice(0, 300).map(p => <option key={p.path} value={p.path}>{p.path}</option>)}
            </select>
          )}
        </span>
        <div className="grow" />
        {ready && shown.length > 0 && measured.length === shown.length && (bad.length
          ? <span className="ovf bad big"><I i={TriangleAlert} s={14} /> {bad.length} of {shown.length} {shown.length < n ? 'loaded ' : ''}devices overflow</span>
          : <span className="ovf good big"><I i={CircleCheck} s={14} /> {shown.length < n ? `The ${shown.length} loaded devices fit` : `All ${plural(n, 'device')} fit`}</span>)}
        {ready && shown.length > 0 && measured.length < shown.length && <span className="muted small"><I i={LoaderCircle} s={12} className="spin" /> measuring {measured.length} of {shown.length}</span>}
        {bad.length > 0 && <button className="btn primary" onClick={ask}><I i={Sparkles} s={14} /> Ask zot to fix</button>}
        <button className="btn sm ghost" onClick={() => onManage && onManage()}><I i={Plus} s={13} /> Devices</button>
        <button className="ibtn" onClick={() => onClose && onClose()} title="Close"><I i={X} s={18} /></button>
      </div>
      <div className="board-frames" ref={ref}>
        {!ready ? (project && devCapable(project, dev)
          ? <ServerState project={project} dev={dev} toast={toast} />
          : <div className="panel-empty"><I i={MonitorSmartphone} s={26} className="muted" /><b>Nothing to show</b><span className="muted">Open a project with a dev server to see it on every device.</span></div>
        ) : (
          <div className="board-row">
            {n === 0 && <div className="panel-empty"><I i={MonitorSmartphone} s={26} className="muted" /><b>No devices picked</b><button className="btn primary" onClick={() => onManage && onManage()}><I i={Plus} s={14} /> Choose devices</button></div>}
            {size.h > 0 && myDevices.map(d => {
              const isLoaded = loadedSet.has(d.id);
              const ov = isLoaded ? status[d.id] : undefined;
              const Ic = KIND_ICON[d.kind] || Monitor;
              return (
                <div key={d.id} className={`bframe ${ov > 0 ? 'bad' : ''}`} style={{ width: d.w * scale }} role="button" tabIndex={0}
                  title={`${d.name} · ${d.w}×${d.h} · open in Preview`} onClick={() => pickDevice(d)}
                  onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickDevice(d); } }}>
                  <div className="bframe-h">
                    <I i={Ic} s={13} /> <span className="mono bf-w">{d.w}</span>
                    <div className="grow" />
                    {ov === undefined ? null : ov < 0 ? <I i={TriangleAlert} s={13} className="bad-t" /> : ov > 0 ? <span className="ovf bad">+{ov}px</span> : <I i={Check} s={13} className="ok" />}
                  </div>
                  <div className="frame-wrap" style={{ width: d.w * scale, height: d.h * scale }}>
                    {isLoaded
                      ? <BoardFrame d={d} url={url} scale={scale} onStatus={onStatus} />
                      : (
                        <div className="pvx-bload">
                          <button className="btn sm" title={`Load ${d.name}. Only ${BOARD_MAX} devices are loaded at once to save memory.`} onClick={e => { e.stopPropagation(); load(d.id); }}><I i={Download} s={13} /> Load</button>
                        </div>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ================================================================ 7. DeviceManager */
export function DeviceManager({ myDevices, setMyDevices, onClose, toast }) {
  const [list, setList] = useState(() => cleanDevices(arr(myDevices)));
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState({ name: '', w: '', h: '' });
  const has = (d) => list.some(x => x.id === d.id);
  const full = list.length >= 24;
  const toggle = (d) => setList(l => (l.some(x => x.id === d.id) ? l.filter(x => x.id !== d.id) : l.length >= 24 ? l : [...l, d]));
  const ql = q.trim().toLowerCase();
  const close = () => { if (onClose) onClose(); };
  const save = () => {
    const clean = cleanDevices(list);
    if (!clean.length) return;
    if (setMyDevices) setMyDevices(clean);
    saveMyDevices(clean);
    try { if (toast) toast(`Saved ${plural(clean.length, 'device')} as your defaults`); } catch { /* ignore */ }
    close();
  };
  const w = Math.round(+custom.w), h = Math.round(+custom.h) || 900;
  const okW = w >= 200 && w <= 4000, okH = h >= 200 && h <= 4000;
  const customHint = full ? 'At most 24 devices' : !custom.w ? 'Enter a width' : !okW ? 'Width must be 200 to 4000 px' : !okH ? 'Height must be 200 to 4000 px' : 'Add this size';
  const addCustom = () => {
    if (!okW || !okH || full) return;
    setList(l => (l.length >= 24 ? l : [...l, { id: `custom-${w}-${h}-${Date.now()}`, name: (custom.name.trim() || `Custom ${w}`).slice(0, 40), w, h, kind: w < 600 ? 'phone' : w < 1100 ? 'tablet' : w < 1700 ? 'laptop' : 'desktop' }]));
    setCustom({ name: '', w: '', h: '' });
  };
  return (
    <Modal title="Devices" sub="Pick the sizes you test on. They show up as quick buttons in Preview and in every automatic responsive check." onClose={close} width={860}
      actions={<>
        <button className="btn ghost" onClick={() => setList(defaultDevices())}><I i={RotateCcw} s={14} /> Recommended set</button>
        <div className="grow" />
        <button className="btn" onClick={close}>Cancel</button>
        {list.length === 0 && <span className="muted small">Pick at least one device</span>}
        <button className="btn primary" disabled={list.length === 0} onClick={save}><I i={Save} s={14} /> Save as my defaults</button>
      </>}>
      <div className="devmgr">
        <div className="devlib">
          <div className="search-in"><I i={Search} s={14} className="muted" /><input placeholder="Search devices or widths…" value={q} onChange={e => setQ(e.target.value)} autoFocus /></div>
          <div className="devlib-list">
            {deviceLibrary.map(g => {
              const items = g.items.filter(d => !ql || `${d.name} ${d.w}`.toLowerCase().includes(ql));
              if (!items.length) return null;
              return (
                <div key={g.group}>
                  <div className="pop-h">{g.group}</div>
                  {items.map(d => {
                    const Ic = KIND_ICON[d.kind] || Monitor;
                    const on2 = has(d);
                    return (
                      <button key={d.id} className={`devrow ${on2 ? 'on' : ''}`} disabled={full && !on2} title={full && !on2 ? 'At most 24 devices. Remove one first.' : undefined} onClick={() => toggle(d)}>
                        <span className="cbox">{on2 && <I i={Check} s={12} w={3} />}</span>
                        <I i={Ic} s={14} className="muted" />
                        <span className="devrow-n">{d.name}</span>
                        {d.note && <span className="devrow-note">{d.note}</span>}
                        <span className="devrow-s mono">{d.w}{d.widthOnly ? '' : ` × ${d.h}`}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
        <div className="devmine">
          <div className="pop-h">My devices · {list.length}{full ? ' (full)' : ''}</div>
          <div className="devmine-list">
            {list.map((d, i) => {
              const Ic = KIND_ICON[d.kind] || Monitor;
              return (
                <div key={d.id} className="devmine-row">
                  <span className="devmine-i">{i + 1}</span>
                  <I i={Ic} s={14} />
                  <span className="devrow-n" title={d.name}>{d.name}</span>
                  <span className="devrow-s mono">{d.w}</span>
                  <button className="ibtn xs" onClick={() => toggle(d)} title="Remove"><I i={X} s={13} /></button>
                </div>
              );
            })}
          </div>
          <div className="pop-h">Add custom size</div>
          <div className="custom-dev">
            <input className="input" placeholder="Name" maxLength={40} value={custom.name} onChange={e => setCustom(c => ({ ...c, name: e.target.value }))} />
            <input className={`input num ${custom.w && !okW ? 'bad' : ''}`} placeholder="W" inputMode="numeric" maxLength={4} value={custom.w} onChange={e => setCustom(c => ({ ...c, w: e.target.value.replace(/\D/g, '') }))}
              onKeyDown={e => { if (e.key === 'Enter') addCustom(); }} />
            <input className={`input num ${custom.h && !okH ? 'bad' : ''}`} placeholder="H" inputMode="numeric" maxLength={4} value={custom.h} onChange={e => setCustom(c => ({ ...c, h: e.target.value.replace(/\D/g, '') }))}
              onKeyDown={e => { if (e.key === 'Enter') addCustom(); }} />
            <button className="btn" disabled={!okW || !okH || full} title={customHint} onClick={addCustom}><I i={Plus} s={14} /></button>
          </div>
          {(custom.w || custom.h || full) && (!okW || !okH || full) && <div className="pvx-hint">{customHint}</div>}
        </div>
      </div>
    </Modal>
  );
}

export default PreviewPanel;
