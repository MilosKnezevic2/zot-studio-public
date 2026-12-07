// Preview Lab: the detached preview window (hash "#lab?id=..&name=..&cwd=..&origin=..&path=..&w=..").
// The person's real page in a <webview> inside a platform frame, with exact width control, platform
// profiles (frame, bars, user agent, zoom) and checks for the page at the current width.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanelRight, RotateCw, Monitor, Check, TriangleAlert, ScanSearch, RefreshCw, Minus, Apple, Bot, AppWindow,
  ExternalLink, Lock, Signal, Wifi, BatteryFull, ChevronLeft, ChevronRight, Share, BookOpen, Copy, X, Square,
  LoaderCircle, Info, CircleCheck, CircleAlert, Sparkles, Smartphone,
} from 'lucide-react';
import { I, useSize, Toggle, Resizer, ErrorBoundary, useStoredNumber, setNotifier, copyText } from '../mockup/ui.jsx';
import { deviceLibrary, loadMyDevices } from '../mockup/devices.js';
import { api } from './api.js';
import {
  MIN_W, MAX_W, KIND_ICON, clampW, arr, str, originOf, cleanPath, joinUrl, pathOfUrl, pageKey, onPage, inPage,
  S_MEASURE, MEASURE_WAIT, S_BREAKPOINTS, S_FOCUS, FOCUS_CSS, useAlive, useDrag, useWebview, WebPage, sweepWidths, widthPct,
  WidthTrack, NumField, QR, ServerState, useDev, useSiteScan, ProblemList, issuesAsText, askFixText,
  reportView, problemsOf, useConsoleReport,
} from './PreviewUI.jsx';
import './preview-extra.css';

const MIN_H = 320, MAX_H = 2000;
const clampH = (n) => Math.max(MIN_H, Math.min(MAX_H, Math.round(+n) || MIN_H));
const CHROME_V = '140.0.0.0'; // the Chromium that ships with Electron 38

// What each platform changes. The frame, the bars and the user agent are real; the rendering engine is always Chromium.
const PLATFORMS = [
  { id: 'ios', os: 'iOS', browser: 'Safari', engine: 'WebKit', icon: Apple, touch: true, top: 47, barOpen: 83, barClosed: 34, overlayBars: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    notes: ['Bottom toolbar hides on scroll, so 100vh is taller than the visible area', 'Inputs under 16px zoom the page on focus', 'Notch and home indicator need safe-area padding'] },
  { id: 'android', os: 'Android', browser: 'Chrome', engine: 'Blink', icon: Bot, touch: true, top: 80, barOpen: 24, barClosed: 24, topClosed: 24, overlayBars: true,
    ua: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_V} Mobile Safari/537.36`,
    notes: ['Address bar hides on scroll and changes the viewport height', 'Many widths between 360 and 412 px', 'Font is Roboto, slightly wider than San Francisco'] },
  { id: 'macos-safari', os: 'macOS', browser: 'Safari', engine: 'WebKit', icon: Apple, touch: false, top: 52, barOpen: 0, barClosed: 0, overlayBars: true,
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
    notes: ['Same engine as iOS: flexbox gap, hyphenation and date inputs can differ from Chrome', 'Overlay scrollbars take no width'] },
  { id: 'macos-chrome', os: 'macOS', browser: 'Chrome', engine: 'Blink', icon: Apple, touch: false, top: 87, barOpen: 0, barClosed: 0, overlayBars: true,
    ua: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_V} Safari/537.36`,
    notes: ['Overlay scrollbars take no width', 'Font is San Francisco'] },
  { id: 'windows', os: 'Windows', browser: 'Chrome / Edge', engine: 'Blink', icon: AppWindow, touch: false, top: 84, barOpen: 0, barClosed: 0,
    ua: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_V} Safari/537.36`,
    notes: ['Classic scrollbar takes about 15px of the width', 'Font is Segoe UI, text is rendered with ClearType', '125% and 150% display scaling are common'] },
  { id: 'windows-firefox', os: 'Windows', browser: 'Firefox', engine: 'Gecko', icon: AppWindow, touch: false, top: 84, barOpen: 0, barClosed: 0,
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0',
    notes: ['Different engine: subgrid, scrollbars and form controls render differently'] },
];

function platformFor(d) {
  const n = str(d && d.name).toLowerCase();
  if (/iphone|ipad/.test(n)) return 'ios';
  if (/galaxy|pixel|android/.test(n)) return 'android';
  if (/macbook/.test(n)) return 'macos-safari';
  if (d && d.kind === 'phone') return 'android';
  if (d && d.kind === 'tablet') return 'ios';
  return 'windows';
}

// Marks what the overlay toggles outline. Runs inside the page.
const S_MARK = String.raw`function (wantOverflow, wantTaps) {
  try {
    var old = document.querySelectorAll('[data-zs]');
    for (var i = 0; i < old.length; i++) old[i].removeAttribute('data-zs');
    var root = document.documentElement, cw = root.clientWidth, no = 0, nt = 0;
    if (!cw || !document.body) return { o: 0, t: 0 };
    if (wantOverflow && root.scrollWidth - cw > 0) {
      var all = document.body.querySelectorAll('*'), out = new Set();
      for (var a = 0; a < all.length && a < 8000; a++) {
        var r = all[a].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right > cw + 1) out.add(all[a]);
      }
      out.forEach(function (e) { if (!out.has(e.parentElement) && no < 80) { e.setAttribute('data-zs', 'overflow'); no++; } });
    }
    if (wantTaps) {
      var els = document.querySelectorAll('a,button,input,select,textarea,[role=button]');
      for (var b = 0; b < els.length && nt < 400; b++) {
        var e2 = els[b];
        if (e2.getAttribute('type') === 'hidden' || e2.hasAttribute('data-zs')) continue;
        var q = e2.getBoundingClientRect();
        if (q.width <= 0 || q.height <= 0 || (q.width >= 44 && q.height >= 44)) continue;
        e2.setAttribute('data-zs', 'tap'); nt++;
      }
    }
    return { o: no, t: nt };
  } catch (e) { return null; }
}`;

function overlayCss(o, hideBars) {
  let css = '';
  if (o.overflow) css += '[data-zs="overflow"]{outline:2px solid #ff3b3b!important;outline-offset:-2px!important;background-color:rgba(255,59,59,.12)!important}';
  if (o.taps) css += '[data-zs="tap"]{outline:2px dashed #f5a623!important;outline-offset:1px!important}';
  if (o.boxes) css += '*{outline:1px solid rgba(80,140,255,.35)!important}';
  if (hideBars) css += '::-webkit-scrollbar{width:0!important;height:0!important}';
  return css;
}

function Chrome({ p, where, collapsed, url, scale }) {
  const h = where === 'top' ? (collapsed && p.topClosed ? p.topClosed : p.top) : (collapsed ? p.barClosed : p.barOpen);
  if (!h) return null;
  const st = { height: h * scale, fontSize: 12 * scale };
  if (p.id === 'ios') {
    return where === 'top'
      ? <div className="lc lc-ios-top" style={st}><span>9:41</span><i className="lc-island" style={{ width: 96 * scale, height: 26 * scale }} /><span className="lc-ic"><Signal size={13 * scale} /><Wifi size={13 * scale} /><BatteryFull size={16 * scale} /></span></div>
      : <div className="lc lc-ios-bot" style={st}>
        {!collapsed && <><div className="lc-pill" style={{ height: 36 * scale }}><Lock size={10 * scale} /> {url}</div>
          <div className="lc-tools"><ChevronLeft size={18 * scale} /><ChevronRight size={18 * scale} /><Share size={16 * scale} /><BookOpen size={16 * scale} /><Copy size={16 * scale} /></div></>}
        <i className="lc-home" style={{ width: 120 * scale, height: 4 * scale }} />
      </div>;
  }
  if (p.id === 'android') {
    return where === 'top'
      ? <div className="lc lc-and-top" style={st}><div className="lc-and-status" style={{ height: 24 * scale }}><span>9:41</span><span className="lc-ic"><Signal size={12 * scale} /><Wifi size={12 * scale} /><BatteryFull size={14 * scale} /></span></div>
        {!collapsed && <div className="lc-and-bar"><div className="lc-pill" style={{ height: 34 * scale }}><Lock size={10 * scale} /> {url}</div></div>}</div>
      : <div className="lc lc-and-bot" style={st}><i className="lc-home" style={{ width: 96 * scale, height: 4 * scale }} /></div>;
  }
  if (where !== 'top') return null;
  const mac = p.os === 'macOS';
  return (
    <div className={`lc lc-desk ${mac ? 'mac' : 'win'}`} style={st}>
      <div className="lc-desk-row">
        {mac && <span className="lc-lights"><i /><i /><i /></span>}
        <div className="lc-pill" style={{ height: 26 * scale }}><Lock size={10 * scale} /> {url}</div>
        <span className="lc-br">{p.browser}</span>
        {!mac && <span className="lc-winbtns"><Minus size={12 * scale} /><Square size={10 * scale} /><X size={12 * scale} /></span>}
      </div>
    </div>
  );
}

function Row({ ok, warn, icon, title, detail, children }) {
  return (
    <div className={`lab-row ${ok ? 'ok' : warn ? 'warn' : 'bad'}`}>
      <span className="lab-row-ic">{ok ? <I i={Check} s={13} w={2.4} /> : <I i={icon || TriangleAlert} s={13} />}</span>
      <div className="lab-row-main"><b>{title}</b>{detail && <span>{detail}</span>}{children}</div>
    </div>
  );
}

// CSS that stays applied to whatever document the webview is showing.
function useInsertedCss(wv, css) {
  const { call, ready, loading, tick } = wv;
  useEffect(() => {
    if (!ready || loading || !css) return undefined;
    let live = true, key = null;
    const p = call('insertCSS', css);
    if (p && typeof p.then === 'function') p.then(k => { if (live) key = k; else call('removeInsertedCSS', k); }, () => {});
    return () => { live = false; if (key) call('removeInsertedCSS', key); };
  }, [css, ready, loading, tick, call]);
}

// The backend's own audit for one page at one width.
function usePageAudit({ id, origin, path, w, enabled, nonce }) {
  const [state, setState] = useState({ status: 'idle', issues: [], failed: null, error: null, w: 0 });
  const alive = useAlive();
  const seq = useRef(0);
  useEffect(() => {
    if (!enabled || id == null || !origin) { seq.current++; setState({ status: 'off', issues: [], failed: null, error: null, w: 0 }); return undefined; }
    const my = ++seq.current;
    const scanId = 'lab-' + id;
    let sent = false;
    setState(s => ({ ...s, status: 'checking', error: null }));
    const t = setTimeout(async () => {
      sent = true;
      const r = await api('site:scan', { id: scanId, baseUrl: origin, widths: [w], maxPages: 1, startPath: path });
      sent = false;
      if (!alive.current || my !== seq.current) return;
      if (!r || r.ok === false) { setState({ status: 'error', issues: [], failed: null, error: (r && r.error) ? String(r.error) : 'The check did not answer.', missing: !!(r && r.missing), w }); return; }
      if (r.cancelled) { setState(s => ({ ...s, status: 'idle' })); return; }
      const issues = arr(r.issues).filter(i => i && typeof i === 'object').map((i, n) => ({
        ...i, id: i.id != null ? i.id : `c${n}`, path: str(i.path != null ? i.path : path), label: str(i.label) || 'Element', msg: str(i.msg), sel: str(i.sel),
        sev: i.sev === 'error' ? 'error' : 'warn', count: +i.count || 1, widths: arr(i.widths).length ? arr(i.widths) : [w],
      }));
      const f = arr(r.failed)[0];
      setState({ status: 'done', issues, failed: f ? str(f.msg) || 'The page could not be loaded' : null, error: null, w });
    }, 500);
    return () => { clearTimeout(t); if (my === seq.current) seq.current++; if (sent) api('site:cancel', { id: scanId }); };
  }, [enabled, id, origin, path, w, nonce, alive]);
  return state;
}

const FALLBACK_DEVICE = { id: 'fallback', name: 'Phone', w: 393, h: 852, kind: 'phone' };

export default function Lab() {
  return <ErrorBoundary name="Preview Lab" full><LabInner /></ErrorBoundary>;
}

function readParams() {
  try { return new URLSearchParams(String(window.location.hash || '').replace(/^#lab\??/, '')); } catch { return new URLSearchParams(''); }
}

function LabInner() {
  const q = useMemo(readParams, []);
  const myDevices = useMemo(() => { try { return arr(loadMyDevices()); } catch { return []; } }, []);
  const alive = useAlive();
  const drag = useDrag();

  /* ---- who we are previewing */
  const pid = q.get('id') || null;
  const name = q.get('name') || 'Project';
  const cwd = q.get('cwd') || '';
  const paramOrigin = originOf(q.get('origin') || '');
  const startPath = (() => { const p = cleanPath(q.get('start') || '/'); return /^https?:/i.test(p) ? '/' : p; })();
  const project = useMemo(() => {
    if (!pid) return null;
    let port;
    try { port = +new URL(paramOrigin).port || undefined; } catch { port = undefined; }
    return { id: pid, name, path: cwd, dev: { path: startPath, port } };
  }, [pid, name, cwd, startPath, paramOrigin]);
  const dev = useDev(project, { passive: true, force: true });
  const st = dev.status;
  // Until the main process has answered, trust the address this window was opened with.
  const known = !!(st && !st.unavailable);
  const origin = known ? (st.running && st.ready ? originOf(st.url) : '') : paramOrigin;
  const ready = !!origin;

  /* ---- size, platform, view */
  const qw = +q.get('w');
  const first = myDevices.find(d => d.w === qw) || myDevices.find(d => d.kind === 'phone') || myDevices[0] || FALLBACK_DEVICE;
  const [w, setW] = useState(qw >= MIN_W && qw <= MAX_W ? Math.round(qw) : clampW(first.w));
  const [h, setH] = useState(clampH(first.h));
  const [platId, setPlatId] = useState(platformFor(first));
  const platform = PLATFORMS.find(p => p.id === platId) || PLATFORMS[0];
  const [sideW, setSideW] = useStoredNumber('zs.labSideW', 360, 280, 720);
  const [side, setSide] = useState(true);
  const [tab, setTab] = useState('size');
  const [zoomMode, setZoomMode] = useState('fit');
  const [collapsed, setCollapsed] = useState(false);
  const [overlay, setOverlay] = useState({ overflow: true, taps: false, boxes: false });
  const [safe, setSafe] = useState(false);
  const [textZoom, setTextZoom] = useState(100);
  const [libQ, setLibQ] = useState('');
  const [path, setPath] = useState(() => { const p = cleanPath(q.get('path') || startPath); return /^https?:/i.test(p) ? startPath : p; });
  const [draft, setDraft] = useState(null);
  const [remount, setRemount] = useState(0);
  const [overflow, setOverflow] = useState(null);
  const [breakpoints, setBreakpoints] = useState([]);
  const [zones, setZones] = useState(null);
  const [sweeping, setSweeping] = useState(false);
  const [progress, setProgress] = useState(0);
  const [focus, setFocus] = useState(null);
  const [auditNonce, setAuditNonce] = useState(0);
  const sweepCtl = useRef(null);
  const wRef = useRef(w);
  wRef.current = w;

  /* ---- own toast (this window has no toast host) */
  const [note, setNote] = useState(null);
  const noteT = useRef(null);
  const say = useCallback((m) => {
    if (!alive.current) return;
    setNote(String(m)); clearTimeout(noteT.current);
    noteT.current = setTimeout(() => { if (alive.current) setNote(null); }, 2800);
  }, [alive]);
  useEffect(() => { setNotifier(say); return () => { clearTimeout(noteT.current); setNotifier(() => {}); }; }, [say]);
  useEffect(() => () => { if (sweepCtl.current) sweepCtl.current.cancelled = true; }, []);
  useEffect(() => { try { document.title = `Preview Lab · ${name}`; } catch { /* ignore */ } }, [name]);

  /* ---- the page */
  const wv = useWebview();
  const { exec, call, nav, url: wvUrl, tick, ready: wvReady, loading } = wv;
  const hasError = !!wv.error;
  const zoom = textZoom / 100;
  const cssW = Math.max(1, Math.round(w / zoom)); // the width the page itself sees

  // The profile's user agent: the element is created with it; later changes are applied and the page reloaded.
  const uaRef = useRef(platform.ua);
  uaRef.current = platform.ua;
  const uaOf = useRef(typeof WeakMap === 'function' ? new WeakMap() : null);
  const wvAttach = wv.attach;
  const attach = useCallback((node) => { if (node && uaOf.current) uaOf.current.set(node, uaRef.current); wvAttach(node); }, [wvAttach]);
  useEffect(() => {
    const node = wv.node();
    if (!node || !wvReady || !uaOf.current) return;
    if (uaOf.current.get(node) === platform.ua) return;
    uaOf.current.set(node, platform.ua);
    call('setUserAgent', platform.ua);
    call('reload');
  }, [platform.ua, wvReady, call, wv]);

  // Zoom is forgotten by a fresh page, so it is set again after every load.
  useEffect(() => { if (wvReady) call('setZoomFactor', zoom); }, [zoom, wvReady, tick, call]);

  useEffect(() => {
    if (!wvUrl || !origin) return;
    setPath(pathOfUrl(wvUrl, origin));
  }, [wvUrl, origin]);
  const go = useCallback((p) => {
    const next = cleanPath(p);
    setDraft(null); setPath(next);
    if (origin) nav(joinUrl(origin, next));
  }, [origin, nav]);

  const page = pageKey(path);
  useEffect(() => { setZones(null); setOverflow(null); }, [page]);
  useEffect(() => { if (!ready) { setOverflow(null); setBreakpoints([]); setZones(null); } }, [ready]);

  useEffect(() => {
    if (!wvReady || loading || sweeping || hasError) return undefined;
    let live = true;
    const read = (target, wait) => exec(inPage(S_MEASURE, target, wait), wait + 1500).then(r => { if (live && alive.current && r && typeof r.ov === 'number' && !r.stale) setOverflow(Math.round(r.ov * zoom)); });
    const t = setTimeout(() => read(cssW, MEASURE_WAIT), 160);
    const iv = setInterval(() => { try { if (document.hidden) return; } catch { /* ignore */ } read(0, 0); }, 3000);
    return () => { live = false; clearTimeout(t); clearInterval(iv); };
  }, [cssW, zoom, h, collapsed, wvReady, loading, tick, sweeping, hasError, exec, alive]);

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

  // Overlays: the outlines are plain CSS; which elements get them is worked out inside the page.
  const css = useMemo(() => overlayCss(overlay, !!platform.overlayBars), [overlay, platform.overlayBars]);
  useInsertedCss(wv, css);
  const wantMarks = overlay.overflow || overlay.taps;
  useEffect(() => {
    if (!wvReady || loading || sweeping || hasError) return undefined;
    let live = true;
    const t = setTimeout(() => { if (live) exec(inPage(S_MARK, !!overlay.overflow, !!(overlay.taps && platform.touch))); }, wantMarks ? 380 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [overlay.overflow, overlay.taps, wantMarks, platform.touch, cssW, wvReady, loading, tick, sweeping, hasError, exec]);

  const focusSel = focus && onPage(focus, path) ? str(focus.sitePath) : '';
  const focusId = focus ? focus.id : null;
  useEffect(() => {
    if (!wvReady || loading) return undefined;
    let live = true;
    const t = setTimeout(() => { if (live) exec(inPage(S_FOCUS, focusSel, FOCUS_CSS)); }, focusSel ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [focusSel, focusId, cssW, wvReady, loading, tick, exec]);

  /* ---- checks */
  const site = useSiteScan({ project, dev, devices: myDevices, scanId: pid ? 'labsite-' + pid : undefined });
  const siteIssues = site.status !== 'off' && site.result ? arr(site.result.issues) : [];
  const sitePages = site.status !== 'off' && site.result ? arr(site.result.pages) : [];
  const auditPath = /^https?:/i.test(path) ? '' : path.split('#')[0];
  const audit = usePageAudit({ id: pid, origin: ready && auditPath ? origin : '', path: auditPath, w: cssW, enabled: ready && !hasError, nonce: auditNonce });
  const issues = audit.status === 'off' || audit.status === 'error' ? [] : audit.issues;
  const stale = audit.status === 'checking';
  const issueCount = issues.length || (overflow ? 1 : 0);

  /* ---- what zot sees in this window (see reportView: debounced, a drag sends only its final size) */
  useConsoleReport(wv.el);
  const viewFullUrl = joinUrl(origin || paramOrigin, path);
  const viewDevice = (() => { const d = myDevices.find(x => x && x.w === w && x.h === h); return `${d ? str(d.name) : 'Custom size'} (${platform.os} ${platform.browser})`; })();
  useEffect(() => { reportView({ source: 'lab', projectCwd: str(cwd), chatKey: null, changes: null }); }, [cwd]);
  useEffect(() => {
    reportView({ preview: { open: true, url: ready ? viewFullUrl : '', path: str(path), width: w, height: h, device: viewDevice } });
  }, [ready, viewFullUrl, path, w, h, viewDevice]);
  useEffect(() => { reportView({ problems: problemsOf([...arr(issues), ...siteIssues]) }); }, [issues, siteIssues]);

  /* ---- keys */
  useEffect(() => {
    const k = (e) => {
      const key = str(e.key);
      if (key.toLowerCase() === 'p' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setSide(s => !s); return; }
      if (e.target && e.target.closest && e.target.closest('input, textarea, select, [role=separator]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = e.shiftKey ? 10 : 1;
      if (key === 'ArrowRight') { e.preventDefault(); setW(x => clampW(x + step)); }
      if (key === 'ArrowLeft') { e.preventDefault(); setW(x => clampW(x - step)); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const findBreaks = useCallback(async () => {
    if (sweepCtl.current) { sweepCtl.current.cancelled = true; return; }
    if (!wv.ready) return;
    const ctl = { cancelled: false };
    sweepCtl.current = ctl;
    setSweeping(true); setProgress(0);
    const r = await sweepWidths({ wv, from: MIN_W, to: 1920, step: 8, zoom, ctl, restoreWidth: () => wRef.current, onProgress: (x) => { if (alive.current) setProgress(widthPct(x)); } });
    if (sweepCtl.current === ctl) sweepCtl.current = null;
    if (!alive.current) return;
    setSweeping(false); setProgress(0);
    if (!r) return;
    if (r.cancelled) { say('Stopped looking for breaks'); return; }
    if (!r.ok) { say('The page changed while it was being measured. Try again.'); return; }
    if (!r.resized) { say('The page could not be resized for measuring.'); return; }
    setZones(r.zones);
    say(r.zones.length ? `Found ${r.zones.length} width range${r.zones.length === 1 ? '' : 's'} where this page scrolls sideways` : 'This page fits at every width from 320 to 1920 px');
  }, [wv, zoom, alive, say]);

  /* ---- geometry */
  const canvasRef = useRef(null);
  const canvas = useSize(canvasRef);
  const top = collapsed && platform.topClosed ? platform.topClosed : platform.top;
  const bot = collapsed ? platform.barClosed : platform.barOpen;
  const viewH = Math.max(120, h - top - bot);
  const fit = Math.max(0.1, Math.min(1, (canvas.w - 100) / w, (canvas.h - 70) / h)) || 0.1;
  const scale = zoomMode === 'fit' ? fit : zoomMode / 100;
  const fullH = Math.max(120, h - (platform.topClosed || platform.top) - platform.barClosed);
  const activeBp = [...breakpoints].reverse().find(b => w >= b);
  const nextBp = breakpoints.find(b => b > w);
  const fullUrl = joinUrl(origin || paramOrigin, path);
  const shortUrl = fullUrl.replace(/^https?:\/\//i, '');
  const pickDevice = (d) => { setW(clampW(d.w)); setH(clampH(d.h)); setPlatId(platformFor(d)); };
  const reloadPage = () => { if (wv.crashed) setRemount(k => k + 1); else if (wv.error) wv.retry(); else wv.reload(); setAuditNonce(n => n + 1); };
  const lanUrl = st && st.lanUrl ? joinUrl(originOf(st.lanUrl) || st.lanUrl, /^https?:/i.test(path) ? startPath : path) : '';
  const copyForZot = (list) => copyText(askFixText(list), `Copied ${list.length} problem${list.length === 1 ? '' : 's'}. Paste it into the chat with zot.`);
  const ql = libQ.trim().toLowerCase();

  if (!pid) {
    return (
      <div className="lab">
        <div className="panel-empty pvx-labstate">
          <I i={Monitor} s={28} className="muted" />
          <b>Nothing to preview</b>
          <span className="muted">Open the Lab from the Preview panel of a project.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="lab">
      <header className="lab-top">
        <span className="brand-mark">z</span>
        <b className="lab-title">Preview Lab</b>
        <span className="muted small" title={name}>{name}</span>
        <span className="pvx-path" title={fullUrl}>
          <input className="input" aria-label="Page address" spellCheck={false} value={draft == null ? path : draft} onChange={e => setDraft(e.target.value)}
            onBlur={() => setDraft(null)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (draft != null && draft.trim()) { setFocus(null); go(draft); } e.currentTarget.blur(); } else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); e.currentTarget.blur(); } }} />
          {sitePages.length > 0 && (
            <select className="lab-page" aria-label="Pages of this site" value={sitePages.some(p => p.path === path) ? path : ''} onChange={e => { if (e.target.value) { setFocus(null); go(e.target.value); } }}>
              <option value="">Pick a page…</option>
              {sitePages.slice(0, 300).map(p => {
                const n = siteIssues.filter(i => onPage(i, p.path)).length;
                return <option key={p.path} value={p.path}>{p.path}{n ? ` (${n})` : ''}</option>;
              })}
            </select>
          )}
        </span>
        <button className="ibtn sm" title="Reload" disabled={!ready} onClick={reloadPage}><I i={RotateCw} s={14} className={ready && wv.loading ? 'spin' : ''} /></button>
        <button className="ibtn sm" title="Open in your default browser" onClick={() => api('shell:openExternal', { url: fullUrl })}><I i={ExternalLink} s={14} /></button>
        <div className="grow" />
        <span className="lab-dim mono">{w} × {h}</span>
        <div className="seg xs">
          {['fit', 50, 75, 100].map(z => <button key={z} className={zoomMode === z ? 'on' : ''} onClick={() => setZoomMode(z)}>{z === 'fit' ? `Fit ${Math.round(fit * 100)}%` : z + '%'}</button>)}
        </div>
        <span className={`ovf ${issueCount ? 'bad' : 'good'}`}>{issueCount ? <><I i={TriangleAlert} s={13} /> {issueCount} issue{issueCount > 1 ? 's' : ''}</> : <><I i={Check} s={13} /> No issues</>}</span>
        <button className={`ibtn sm ${side ? 'on' : ''}`} title="Toggle panel (Ctrl P)" onClick={() => setSide(s => !s)}><I i={PanelRight} s={16} /></button>
      </header>

      <div className="lab-body">
        <div className="lab-stage">
          <div className="lab-ruler">
            <WidthTrack width={w} setWidth={setW} breakpoints={breakpoints} zones={zones || []} scanning={sweeping} progress={progress} />
          </div>
          <div className="lab-canvas" ref={canvasRef}>
            {!ready ? <ServerState project={project} dev={dev} toast={say} className="pvx-labstate" /> : canvas.w > 0 && (
              <div className="lab-frames">
                <div className="lab-main-frame">
                  <div className="lab-dev">
                    <div className={`lab-shell ${platform.touch ? 'phone' : 'desk'}`} style={{ width: w * scale, height: h * scale, borderRadius: platform.touch ? 34 * scale : 10 }}>
                      <Chrome p={platform} where="top" collapsed={collapsed} url={shortUrl} scale={scale} />
                      <div className="lab-view" style={{ height: viewH * scale }}>
                        <WebPage key={`${origin}|${remount}`} attach={attach} src={joinUrl(origin, path)} w={w} h={viewH} scale={scale} partition="preview-lab" userAgent={platform.ua} />
                        {wv.loading && !hasError && !wv.crashed && <div className="pvx-loadbar"><i /></div>}
                        {safe && platform.touch && <><i className="lab-safe t" style={{ height: 12 * scale }} /><i className="lab-safe b" style={{ height: 21 * scale }} /></>}
                        {sweeping && <div className="frame-scan"><I i={ScanSearch} s={16} /> Measuring every width…</div>}
                        {focus && onPage(focus, path) && !hasError && !wv.crashed && <button className="frame-focus" onClick={() => setFocus(null)} title="Remove the highlight"><I i={X} s={12} /> {focus.label}</button>}
                        {hasError && !wv.crashed && (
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
                            <span className="muted">The preview of this page crashed. Your project and the dev server are fine.</span>
                            <button className="btn primary" onClick={() => setRemount(k => k + 1)}><I i={RotateCw} s={14} /> Reload</button>
                          </div>
                        )}
                      </div>
                      <Chrome p={platform} where="bottom" collapsed={collapsed} url={shortUrl} scale={scale} />
                    </div>
                  </div>
                  <div className="lab-hx" title="Drag to change width" onMouseDown={(e) => { const sw = w, k = scale; drag(e, (dx) => setW(clampW(sw + (dx * 2) / k))); }}><span /></div>
                  <div className="lab-hy" title="Drag to change height" onMouseDown={(e) => { const sh = h, k = scale; drag(e, (_dx, dy) => setH(clampH(sh + dy / k)), 'resizing-y'); }}><span /></div>
                </div>
              </div>
            )}
          </div>
        </div>

        {side && (
          <aside className="lab-side" style={{ width: sideW }}>
            <Resizer edge="left" value={sideW} onChange={setSideW} min={280} max={720} reset={360} label="Resize the panel" />
            <div className="seg full lab-tabs">
              <button className={tab === 'size' ? 'on' : ''} onClick={() => setTab('size')}>Size</button>
              <button className={tab === 'platform' ? 'on' : ''} onClick={() => setTab('platform')}>Platform</button>
              <button className={tab === 'checks' ? 'on' : ''} onClick={() => setTab('checks')}>Checks{issueCount > 0 && <span className="cnt bad">{issueCount}</span>}</button>
              <button className={tab === 'site' ? 'on' : ''} onClick={() => setTab('site')} title="Problems on every page of the site">Site{siteIssues.length > 0 && <span className="cnt bad">{siteIssues.length}</span>}</button>
            </div>

            {tab === 'site' && (
              <div className="lab-site">
                <ProblemList compact scan={site} route={path} activeId={focusId} onAskFix={(list) => copyForZot(list)}
                  onPick={(it) => { setFocus(it); if (it.worstW) setW(clampW(it.worstW)); if (!onPage(it, path)) go(it.path); }} />
              </div>
            )}

            {tab === 'size' && (
              <div className="lab-sec">
                <div className="lab-h">Width</div>
                <div className="lab-step">
                  <button onClick={() => setW(x => clampW(x - 10))}>−10</button>
                  <button onClick={() => setW(x => clampW(x - 1))}>−1</button>
                  <NumField className="input mono" label="Width in pixels" value={w} min={MIN_W} max={MAX_W} onCommit={(n) => setW(clampW(n))} />
                  <button onClick={() => setW(x => clampW(x + 1))}>+1</button>
                  <button onClick={() => setW(x => clampW(x + 10))}>+10</button>
                </div>
                <div className="lab-hint">Drag the bar above or the handle beside the page. ← → moves 1 px, Shift moves 10.</div>
                <div className="lab-h">Height</div>
                <div className="lab-step">
                  <NumField className="input mono" label="Height in pixels" value={h} min={MIN_H} max={MAX_H} onCommit={(n) => setH(clampH(n))} />
                  <button onClick={() => { setW(clampW(h)); setH(clampH(w)); }} title="Swap width and height"><I i={RefreshCw} s={13} /> Rotate</button>
                </div>
                <div className="lab-h">Breakpoints in this page</div>
                {breakpoints.length === 0 && <div className="lab-hint">{wvReady ? 'No width breakpoints were found in the CSS of this page.' : 'Shown once the page has loaded.'}</div>}
                <div className="lab-bps">
                  {breakpoints.filter(b => b > MIN_W && b < MAX_W).map(b => (
                    <React.Fragment key={b}>
                      <button className={w === b - 1 ? 'on' : ''} onClick={() => setW(clampW(b - 1))} title={`Just below ${b}px`}>{b - 1}</button>
                      <button className={`bp-main ${w === b ? 'on' : ''}`} onClick={() => setW(clampW(b))}>{b}</button>
                      <button className={w === b + 1 ? 'on' : ''} onClick={() => setW(clampW(b + 1))} title={`Just above ${b}px`}>{b + 1}</button>
                    </React.Fragment>
                  ))}
                </div>
                {breakpoints.length > 0 && <div className="lab-hint">{activeBp ? `At or above the ${activeBp}px breakpoint` : 'Below every breakpoint'}{nextBp ? ` · ${nextBp - w}px until ${nextBp}px` : ''}. Layout bugs hide 1 px either side of a breakpoint, so both neighbours are one click away.</div>}
                <button className="btn full" onClick={findBreaks} disabled={!sweeping && (!wvReady || hasError || wv.crashed)}>
                  <I i={sweeping ? X : ScanSearch} s={14} /> {sweeping ? 'Stop measuring' : 'Find every width that breaks'}
                </button>
                {zones && zones.length > 0 && <div className="lab-zones">{zones.map((z, i) => <button key={i} onClick={() => setW(clampW(z[0]))}><I i={TriangleAlert} s={12} /> {z[0] === z[1] ? `${z[0]} px` : `${z[0]} to ${z[1]} px`}</button>)}</div>}
                {zones && zones.length === 0 && <div className="lab-hint ok"><I i={Check} s={12} /> Fits at every width from 320 to 1920 px.</div>}
                {!zones && !sweeping && overflow === 0 && <div className="lab-hint ok"><I i={Check} s={12} /> Current width fits.</div>}
                {!sweeping && overflow > 0 && <div className="lab-hint" style={{ color: 'var(--bad)' }}>At {w}px this page scrolls sideways by {overflow}px.</div>}

                <div className="lab-h">Devices</div>
                <input className="input" placeholder="Search devices…" value={libQ} onChange={e => setLibQ(e.target.value)} />
                <div className="lab-devs">
                  {!ql && myDevices.length > 0 && <div className="lab-g">My devices</div>}
                  {!ql && myDevices.map(d => { const Ic = KIND_ICON[d.kind] || Monitor; return <button key={'m' + d.id} className={w === d.w && h === d.h ? 'on' : ''} onClick={() => pickDevice(d)}><I i={Ic} s={13} /><span>{d.name}</span><span className="mono">{d.w}×{d.h}</span></button>; })}
                  {deviceLibrary.slice(0, 4).map(g => {
                    const items = g.items.filter(d => !ql || `${d.name} ${d.w}`.toLowerCase().includes(ql));
                    if (!items.length) return null;
                    return (
                      <React.Fragment key={g.group}>
                        <div className="lab-g">{g.group}</div>
                        {items.map(d => { const Ic = KIND_ICON[d.kind] || Monitor; return <button key={d.id} className={w === d.w && h === d.h ? 'on' : ''} onClick={() => pickDevice(d)}><I i={Ic} s={13} /><span>{d.name}</span><span className="mono">{d.w}×{d.h}</span></button>; })}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'platform' && (
              <div className="lab-sec">
                <div className="lab-h">System and browser</div>
                <div className="lab-plats">
                  {PLATFORMS.map(p => (
                    <button key={p.id} className={p.id === platId ? 'on' : ''} onClick={() => setPlatId(p.id)}>
                      <I i={p.icon} s={15} />
                      <span><b>{p.os}</b><span>{p.browser}</span></span>
                      <span className={`eng e-${p.engine}`}>{p.engine}</span>
                    </button>
                  ))}
                </div>
                <div className="lab-h">What is different on {platform.os} {platform.browser}</div>
                <ul className="lab-notes">{platform.notes.map(x => <li key={x}>{x}</li>)}</ul>
                <div className="lab-h">The page is told it runs on</div>
                <code className="pvx-ua">{platform.ua}</code>
                <div className="lab-hint">Sent as the user agent, so a site that serves different markup per device shows that version. The page reloads when you switch.{platform.overlayBars ? ' Scrollbars are hidden like on this system.' : ''}</div>
                {platform.touch && (
                  <>
                    <Toggle on={collapsed} onChange={setCollapsed} label="Browser bars hidden" sub="What the page looks like after the user scrolls down." />
                    <div className="lab-vh">
                      <div><span>Visible now</span><b className="mono">{viewH}px</b></div>
                      <div><span>100vh</span><b className="mono">{fullH}px</b></div>
                      <div className={fullH - viewH > 0 ? 'warn' : ''}><span>Hidden below</span><b className="mono">{Math.max(0, fullH - viewH)}px</b></div>
                    </div>
                    <div className="lab-hint">On a real phone 100vh keeps the tall value while the bars are showing. Here the page always gets the visible height, so compare both states with the switch.</div>
                    <Toggle on={safe} onChange={setSafe} label="Show safe areas" sub="Marks where the notch and home indicator can cover content." />
                  </>
                )}
                <div className="lab-h">Zoom</div>
                <div className="seg full">{[100, 115, 130, 150, 200].map(z => <button key={z} className={textZoom === z ? 'on' : ''} onClick={() => setTextZoom(z)}>{z}%</button>)}</div>
                <div className="lab-hint">Works like zooming in a browser: text and everything else grows{textZoom !== 100 ? `, and the page lays itself out as if it were ${cssW}px wide` : ''}. People with weaker eyesight browse at 150% or more.</div>

                <div className="lab-h">Real Safari and Firefox</div>
                <div className="lab-engine-note"><I i={Info} s={14} /><span>This window renders with Chromium. It shows the layout, the browser bars and what the site serves to each device, but not how Safari or Firefox themselves draw the page. For a real iPhone check, open the address below on the phone.</span></div>
                {lanUrl ? (
                  <div className="pvx-phone">
                    <QR text={lanUrl} />
                    <div className="lan-txt">
                      <div className="url-row"><I i={Smartphone} s={14} className="muted" /><span className="url-l">Phone / tablet</span></div>
                      <div className="mono lan-url">{lanUrl}</div>
                      <span className="muted small">Scan with the phone camera. Phone and PC must be on the same Wi-Fi.</span>
                      <button className="btn sm" onClick={() => copyText(lanUrl, 'Phone link copied')}><I i={Copy} s={13} /> Copy link</button>
                    </div>
                  </div>
                ) : (
                  <div className="lab-hint"><I i={Smartphone} s={12} /> {st && st.running && st.lan ? 'No Wi-Fi or network address was found on this computer. Once it is connected:' : 'The dev server is not open to your network yet.'} In the main window, open the dev server menu, turn on "Open on my phone" and restart{dev.lanIp ? `. The phone address will then start with http://${dev.lanIp}` : ''}.</div>
                )}
              </div>
            )}

            {tab === 'checks' && (
              <div className="lab-sec">
                <div className="lab-h">Measured on this page at {w}px{textZoom !== 100 ? ` (${textZoom}% zoom)` : ''}</div>
                {overflow == null
                  ? <Row ok title="Sideways scrolling" detail={ready ? 'Measured once the page has loaded.' : 'Start the dev server to measure.'} />
                  : <Row ok={!overflow} icon={TriangleAlert} title={overflow ? `Scrolls sideways by ${overflow}px` : 'No sideways scrolling'} detail={`Measured live in the page at ${cssW}px.`} />}

                <div className="lab-h">
                  Problems found by the site check
                  {stale && <> <I i={LoaderCircle} s={11} className="spin" /></>}
                </div>
                {audit.status === 'off' && <div className="lab-hint">{auditPath ? 'Start the dev server to check this page.' : 'This address is outside your site, so it is not checked.'}</div>}
                {audit.status === 'error' && (
                  <Row warn icon={CircleAlert} title="The check could not run" detail={str(audit.error)}>
                    <button className="btn sm" onClick={() => setAuditNonce(n => n + 1)}>Try again</button>
                  </Row>
                )}
                {audit.status === 'checking' && !issues.length && <div className="lab-hint">Checking this page at {cssW}px…</div>}
                {audit.status === 'done' && audit.failed && <Row icon={CircleAlert} title="The checker could not load this page" detail={audit.failed} />}
                {audit.status === 'done' && !audit.failed && issues.length === 0 && <Row ok title={`No problems at ${audit.w}px`} detail="Overflow, broken headings, tap targets, small text, inputs that zoom on iPhone, missing alt text." />}
                {issues.slice(0, 80).map(it => (
                  <Row key={it.id} warn={it.sev !== 'error'} icon={it.sev === 'error' ? CircleAlert : TriangleAlert} title={it.label} detail={`${it.msg}${it.count > 1 ? ` (${it.count} of them)` : ''}`}>
                    {it.sitePath && (
                      <div className="lab-culprits">
                        <button className="pvx-culprit" title="Show it on the page" onClick={() => setFocus({ ...it, path })}><span>{it.sel || 'Show on the page'}</span><em>show</em></button>
                      </div>
                    )}
                  </Row>
                ))}
                {issues.length > 80 && <div className="lab-hint">and {issues.length - 80} more.</div>}
                <div className="lab-hint">The site check loads the page itself in the background, without this window's platform profile.</div>

                <div className="lab-h">Highlight on the page</div>
                <Toggle on={overlay.overflow} onChange={v => setOverlay(o => ({ ...o, overflow: v }))} label="Elements that cause overflow" sub="Red outline" />
                <Toggle on={overlay.taps} onChange={v => setOverlay(o => ({ ...o, taps: v }))} label="Small tap targets" sub={platform.touch ? 'Orange dashed outline, smaller than 44 px' : 'Only on touch platforms (iOS, Android)'} />
                <Toggle on={overlay.boxes} onChange={v => setOverlay(o => ({ ...o, boxes: v }))} label="Every box" sub="Shows the layout grid of the whole page" />

                <button className="btn full" disabled={!issues.length} onClick={() => copyText(issuesAsText(issues), `Copied ${issues.length} problem${issues.length === 1 ? '' : 's'}`)}><I i={Copy} s={14} /> Copy the list</button>
                <button className="btn full primary" disabled={!issues.length} onClick={() => copyForZot(issues)}><I i={Sparkles} s={14} /> Copy as a request for zot</button>
              </div>
            )}
          </aside>
        )}
      </div>
      {note && <div className="toast" role="status"><I i={CircleCheck} s={15} className="ok" /> {note}</div>}
    </div>
  );
}
