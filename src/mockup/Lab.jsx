// Preview Lab: the detached preview window. Toggleable side panel with precise width control,
// platform profiles (iOS / Android / macOS / Windows) and checks computed from the live page.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanelRight, RotateCw, Smartphone, Tablet, Laptop, Monitor, Check, TriangleAlert, ScanSearch, RefreshCw, Columns2,
  Minus, Apple, Bot, AppWindow, Globe, Hand, Type, Grid3x3, ShieldAlert, Play, CircleCheck, ExternalLink, Lock,
  Signal, Wifi, BatteryFull, ChevronLeft, ChevronRight, Share, BookOpen, Copy as Tabs, X, Square, LoaderCircle, Info,
} from 'lucide-react';
import { I, useSize, Toggle, Resizer, ErrorBoundary, useStoredNumber, setNotifier } from '../ui/ui.jsx';
import { WidthTrack, parseBreakpoints } from './Panels.jsx';
import { deviceLibrary, loadMyDevices } from '../ui/devices.js';
import { fakeSiteHtml, SITE_PAGES, pagePath, isSiteRoute } from './fakeSite.js';
import { audit as auditDoc } from './audit.js';
import { useSiteScan, ProblemList } from './Preview.jsx';

const MIN_W = 320, MAX_W = 2560;
const KIND_ICON = { phone: Smartphone, tablet: Tablet, laptop: Laptop, desktop: Monitor };

// What each platform changes. "real" lists what a Chromium preview cannot show and needs the real engine for.
const PLATFORMS = [
  { id: 'ios', os: 'iOS', browser: 'Safari', engine: 'WebKit', icon: Apple, touch: true, top: 47, barOpen: 83, barClosed: 34,
    notes: ['Bottom toolbar hides on scroll, so 100vh is taller than the visible area', 'Inputs under 16px zoom the page on focus', 'Notch and home indicator need safe-area padding'] },
  { id: 'android', os: 'Android', browser: 'Chrome', engine: 'Blink', icon: Bot, touch: true, top: 80, barOpen: 24, barClosed: 24, topClosed: 24,
    notes: ['Address bar hides on scroll and changes the viewport height', 'Many widths between 360 and 412 px', 'Font is Roboto, slightly wider than San Francisco'] },
  { id: 'macos-safari', os: 'macOS', browser: 'Safari', engine: 'WebKit', icon: Apple, touch: false, top: 52, barOpen: 0, barClosed: 0,
    notes: ['Same engine as iOS: flexbox gap, hyphenation and date inputs can differ from Chrome', 'Overlay scrollbars take no width'] },
  { id: 'macos-chrome', os: 'macOS', browser: 'Chrome', engine: 'Blink', icon: Apple, touch: false, top: 87, barOpen: 0, barClosed: 0,
    notes: ['Overlay scrollbars take no width', 'Font is San Francisco'] },
  { id: 'windows', os: 'Windows', browser: 'Chrome / Edge', engine: 'Blink', icon: AppWindow, touch: false, top: 84, barOpen: 0, barClosed: 0, scrollbar: 15,
    notes: ['Classic scrollbar takes about 15px of the width', 'Font is Segoe UI, text is rendered with ClearType', '125% and 150% display scaling are common'] },
  { id: 'windows-firefox', os: 'Windows', browser: 'Firefox', engine: 'Gecko', icon: AppWindow, touch: false, top: 84, barOpen: 0, barClosed: 0, scrollbar: 15,
    notes: ['Different engine: subgrid, scrollbars and form controls render differently'] },
];

function platformFor(d) {
  const n = (d.name || '').toLowerCase();
  if (/iphone|ipad/.test(n)) return 'ios';
  if (/galaxy|pixel|android/.test(n)) return 'android';
  if (/macbook/.test(n)) return 'macos-safari';
  if (d.kind === 'phone') return 'android';
  if (d.kind === 'tablet') return 'ios';
  return 'windows';
}

const CSS_RISKS = [
  { re: /\b100vh\b/, who: 'iOS Safari, Android Chrome', msg: '100vh is taller than the visible area while browser bars are shown. Prefer 100svh or 100dvh.' },
  { re: /(^|[;{\s])hyphens\s*:/, not: /-webkit-hyphens\s*:/, who: 'Safari before 17', msg: 'hyphens needs -webkit-hyphens on older Safari, otherwise long words do not break.' },
  { re: /(^|[;{\s])backdrop-filter\s*:/, not: /-webkit-backdrop-filter\s*:/, who: 'Safari before 18', msg: 'backdrop-filter needs -webkit-backdrop-filter, otherwise the blur is missing.' },
  { re: /word-break\s*:\s*break-all/, who: 'All browsers', msg: 'word-break: break-all cuts words in the middle. Use overflow-wrap: break-word.' },
  { re: /:has\(/, who: 'Firefox before 121', msg: ':has() is not supported on older Firefox.' },
  { re: /position\s*:\s*fixed/, who: 'iOS Safari', msg: 'Fixed elements can jump when the on-screen keyboard opens.' },
];

const audit = (doc, touch) => auditDoc(doc, { touch, mark: true });

function overlayCss(o, zoom) {
  let css = '';
  if (o.overflow) css += '[data-zs="overflow"]{outline:2px solid #ff3b3b!important;outline-offset:-2px;background:rgba(255,59,59,.12)!important}';
  if (o.taps) css += '[data-zs="tap"]{outline:2px dashed #f5a623!important;outline-offset:1px}';
  if (o.boxes) css += '*{outline:1px solid rgba(80,140,255,.35)!important}';
  if (zoom !== 100) css += `html{font-size:${zoom}%!important}`;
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
          <div className="lc-tools"><ChevronLeft size={18 * scale} /><ChevronRight size={18 * scale} /><Share size={16 * scale} /><BookOpen size={16 * scale} /><Tabs size={16 * scale} /></div></>}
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

function Frame({ html, w, h, scale, platform, collapsed, url, onDoc, frameRef, label, overlay, zoom, safe, onNav }) {
  const top = collapsed && platform.topClosed ? platform.topClosed : platform.top;
  const bot = collapsed ? platform.barClosed : platform.barOpen;
  const viewH = Math.max(120, h - top - bot);
  const local = useRef(null);
  const ref = frameRef || local;
  const apply = useCallback(() => {
    try {
      const doc = ref.current.contentDocument;
      let st = doc.getElementById('zs-lab');
      if (!st) { st = doc.createElement('style'); st.id = 'zs-lab'; doc.head.appendChild(st); }
      st.textContent = overlayCss(overlay, zoom);
    } catch { /* not ready */ }
  }, [overlay, zoom, ref]);
  useEffect(() => { apply(); }, [apply]);
  const phone = platform.touch;
  return (
    <div className="lab-dev">
      {label && <div className="lab-dev-l">{label}</div>}
      <div className={`lab-shell ${phone ? 'phone' : 'desk'}`} style={{ width: w * scale, height: h * scale, borderRadius: phone ? 34 * scale : 10 }}>
        <Chrome p={platform} where="top" collapsed={collapsed} url={url} scale={scale} />
        <div className="lab-view" style={{ height: viewH * scale }}>
          <iframe ref={ref} title={label || 'preview'} srcDoc={html} onLoad={() => {
            apply();
            try {
              ref.current.contentDocument.addEventListener('click', (e) => {
                const a = e.target && e.target.closest ? e.target.closest('a') : null;
                if (!a) return;
                e.preventDefault();
                if (onNav && a.hasAttribute('data-route')) onNav(a.getAttribute('data-route'));
              });
            } catch { /* not ready */ }
            onDoc && onDoc();
          }} style={{ width: w, height: viewH, transform: `scale(${scale})` }} />
          {safe && phone && <><i className="lab-safe t" style={{ height: 12 * scale }} /><i className="lab-safe b" style={{ height: 21 * scale }} /></>}
        </div>
        <Chrome p={platform} where="bottom" collapsed={collapsed} url={url} scale={scale} />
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

const FALLBACK_DEVICE = { id: 'fallback', name: 'Phone', w: 393, h: 852, kind: 'phone' };
const clampW = (n) => Math.max(MIN_W, Math.min(MAX_W, Math.round(+n) || MIN_W));

export default function Lab() {
  return <ErrorBoundary name="Preview Lab" full><LabInner /></ErrorBoundary>;
}

function LabInner() {
  const q = useMemo(() => { try { return new URLSearchParams(location.hash.replace(/^#lab\??/, '')); } catch { return new URLSearchParams(''); } }, []);
  const myDevices = useMemo(loadMyDevices, []);
  const qw = +q.get('w');
  const first = myDevices.find(d => d.w === qw) || myDevices.find(d => d.kind === 'phone') || myDevices[0] || FALLBACK_DEVICE;
  const [w, setW] = useState(qw >= MIN_W && qw <= MAX_W ? Math.round(qw) : first.w);
  const [h, setH] = useState(first.h);
  const [pid, setPid] = useState(platformFor(first));
  const [variant, setVariant] = useState(q.get('variant') === 'before' ? 'before' : 'after');
  const [page, setPage] = useState(isSiteRoute(q.get('page') || '') ? q.get('page') || '' : '');
  const [sideW, setSideW] = useStoredNumber('zs.labSideW', 360, 280, 720);
  const [note, setNote] = useState(null);
  useEffect(() => {
    let t;
    setNotifier((m) => { setNote(m); clearTimeout(t); t = setTimeout(() => setNote(null), 2600); });
    return () => { clearTimeout(t); setNotifier(() => {}); };
  }, []);
  const [side, setSide] = useState(true);
  const [tab, setTab] = useState('size');
  const [zoomMode, setZoomMode] = useState('fit');
  const [collapsed, setCollapsed] = useState(false);
  const [compare, setCompare] = useState(false);
  const [overlay, setOverlay] = useState({ overflow: true, taps: false, boxes: false });
  const [safe, setSafe] = useState(false);
  const [textZoom, setTextZoom] = useState(100);
  const [res, setRes] = useState(null);
  const [zones, setZones] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reload, setReload] = useState(0);
  const [matrix, setMatrix] = useState(null);
  const [libQ, setLibQ] = useState('');
  const [sent, setSent] = useState(false);
  const stageRef = useRef(null);
  const frameRef = useRef(null);
  const stage = useSize(stageRef);
  const platform = PLATFORMS.find(p => p.id === pid) || PLATFORMS[0];
  const html = useMemo(() => fakeSiteHtml({ variant, page }), [variant, page]);
  const otherHtml = useMemo(() => fakeSiteHtml({ variant: variant === 'after' ? 'before' : 'after', page }), [variant, page]);
  const breakpoints = useMemo(() => parseBreakpoints(html), [html]);
  const risks = useMemo(() => CSS_RISKS.filter(r => r.re.test(html) && !(r.not && r.not.test(html))), [html]);
  const base = q.get('base') || '/maple-dental/en';
  const url = (q.get('host') || 'localhost:3000') + pagePath(base, page);
  const name = q.get('name') || 'next-clinics';
  const site = useSiteScan({ variant, devices: myDevices, base });
  const siteCount = site.result ? site.result.issues.length : 0;
  const matrixTimer = useRef(null);
  useEffect(() => () => clearTimeout(matrixTimer.current), []);

  const n = compare ? 2 : 1;
  const fit = Math.max(0.05, Math.min(1, (stage.w - 64 - (n - 1) * 28) / (w * n), (stage.h - 76) / h)) || 0.05;
  const scale = zoomMode === 'fit' ? Math.max(0.1, fit) : zoomMode / 100;

  const runAudit = useCallback(() => {
    try { setRes(audit(frameRef.current.contentDocument, platform.touch)); } catch { /* not ready */ }
  }, [platform.touch]);
  useEffect(() => { const t = setTimeout(runAudit, 80); return () => clearTimeout(t); }, [w, h, pid, collapsed, variant, page, textZoom, reload, runAudit]);
  useEffect(() => { setZones([]); setSent(false); }, [variant, page]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const k = (e) => {
      if (e.target.closest && e.target.closest('input, textarea')) return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowRight') { e.preventDefault(); setW(x => Math.min(MAX_W, x + step)); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); setW(x => Math.max(MIN_W, x - step)); }
      if (e.key.toLowerCase() === 'p' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setSide(s => !s); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const scan = useCallback(async () => {
    const f = frameRef.current;
    if (!f || scanning) return;
    setScanning(true);
    const prev = f.style.width;
    const found = [];
    let cur = null;
    try {
      for (let x = MIN_W, i = 0; x <= 1920; x += 4, i++) {
        if (!alive.current || !f.isConnected || !f.contentDocument) return;
        f.style.width = x + 'px';
        void f.offsetWidth;
        const d = f.contentDocument.documentElement;
        const ov = d.scrollWidth - d.clientWidth;
        if (ov > 0) { if (!cur) cur = [x, x]; else cur[1] = x; } else if (cur) { found.push(cur); cur = null; }
        if (i % 16 === 0) { setProgress(((Math.log(x) - Math.log(MIN_W)) / (Math.log(MAX_W) - Math.log(MIN_W))) * 100); await new Promise(r => requestAnimationFrame(r)); }
      }
      if (cur) found.push(cur);
    } catch { /* page went away mid-scan */ } finally {
      if (f.isConnected) f.style.width = prev;
      if (alive.current) { setScanning(false); setProgress(0); }
    }
    if (!alive.current) return;
    setZones(found); runAudit();
  }, [scanning, runAudit]);

  const pickDevice = (d) => { setW(d.w); setH(d.h); setPid(platformFor(d)); };
  const dragW = (e) => {
    e.preventDefault();
    const sx = e.clientX, sw = w;
    document.body.classList.add('resizing');
    const mv = (ev) => setW(Math.max(MIN_W, Math.min(MAX_W, Math.round(sw + ((ev.clientX - sx) * (compare ? 1 : 2)) / scale))));
    const up = () => { document.body.classList.remove('resizing'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  };
  const dragH = (e) => {
    e.preventDefault();
    const sy = e.clientY, sh = h;
    document.body.classList.add('resizing');
    const mv = (ev) => setH(Math.max(320, Math.min(2000, Math.round(sh + (ev.clientY - sy) / scale))));
    const up = () => { document.body.classList.remove('resizing'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  };

  const issues = res ? (res.overflow ? 1 : 0) + (res.taps.length ? 1 : 0) + (res.smallText ? 1 : 0) + (res.zoomInputs && pid === 'ios' ? 1 : 0) + (res.noAlt ? 1 : 0) : 0;
  const visibleH = h - (collapsed && platform.topClosed ? platform.topClosed : platform.top) - (collapsed ? platform.barClosed : platform.barOpen);
  const fullH = h - (platform.topClosed || platform.top) - platform.barClosed;
  const activeBp = [...breakpoints].reverse().find(b => w >= b);
  const nextBp = breakpoints.find(b => b > w);

  const runMatrix = () => {
    setMatrix('running');
    clearTimeout(matrixTimer.current);
    matrixTimer.current = setTimeout(() => setMatrix(PLATFORMS.map(p => ({
      p,
      ok: !(variant === 'before' && p.touch) && !(p.engine === 'WebKit' && risks.some(r => /Safari/.test(r.who))),
      note: variant === 'before' && p.touch ? 'Page scrolls sideways on phones'
        : p.engine === 'WebKit' && risks.some(r => /Safari/.test(r.who)) ? risks.find(r => /Safari/.test(r.who)).msg : 'Looks the same as the reference',
    }))), 1400);
  };

  return (
    <div className="lab">
      <header className="lab-top">
        <span className="brand-mark">z</span>
        <b className="lab-title">Preview Lab</b>
        <span className="muted small">{name}</span>
        <div className="url lab-url" title={url}><I i={Lock} s={12} className="muted" /><span>{url}</span></div>
        <select className="lab-page" aria-label="Page" value={page} onChange={e => setPage(isSiteRoute(e.target.value) ? e.target.value : '')}>
          {SITE_PAGES.map(p => <option key={p.route || 'home'} value={p.route}>{pagePath(base, p.route)}</option>)}
        </select>
        <button className="ibtn sm" title="Reload" onClick={() => setReload(r => r + 1)}><I i={RotateCw} s={14} /></button>
        <button className="ibtn sm" title="Open in your default browser" onClick={() => window.zot && window.zot.openExternal && window.zot.openExternal('http://' + url)}><I i={ExternalLink} s={14} /></button>
        <div className="seg xs">
          <button className={variant === 'after' ? 'on' : ''} onClick={() => setVariant('after')}>This branch</button>
          <button className={variant === 'before' ? 'on' : ''} onClick={() => setVariant('before')}>main</button>
        </div>
        <button className={`btn sm ${compare ? 'primary' : ''}`} onClick={() => setCompare(c => !c)} title="Show this branch and main side by side at the same width"><I i={Columns2} s={14} /> Compare</button>
        <div className="grow" />
        <span className="lab-dim mono">{w} × {h}</span>
        <div className="seg xs">
          {['fit', 50, 75, 100].map(z => <button key={z} className={zoomMode === z ? 'on' : ''} onClick={() => setZoomMode(z)}>{z === 'fit' ? `Fit ${Math.round(fit * 100)}%` : z + '%'}</button>)}
        </div>
        <span className={`ovf ${issues ? 'bad' : 'good'}`}>{issues ? <><I i={TriangleAlert} s={13} /> {issues} issue{issues > 1 ? 's' : ''}</> : <><I i={Check} s={13} /> No issues</>}</span>
        <button className={`ibtn sm ${side ? 'on' : ''}`} title="Toggle panel (Ctrl P)" onClick={() => setSide(s => !s)}><I i={PanelRight} s={16} /></button>
      </header>

      <div className="lab-body">
        <div className="lab-stage" ref={stageRef}>
          <div className="lab-ruler">
            <WidthTrack width={w} setWidth={setW} breakpoints={breakpoints} zones={zones} scanning={scanning} progress={progress} />
          </div>
          <div className="lab-canvas">
            {stage.w > 0 && (
              <div className="lab-frames">
                <div className="lab-main-frame">
                  <Frame key={'a' + reload} frameRef={frameRef} html={html} w={w} h={h} scale={scale} platform={platform} collapsed={collapsed} url={url}
                    onNav={(r) => setPage(isSiteRoute(r) ? r : '')} onDoc={runAudit} overlay={overlay} zoom={textZoom} safe={safe} label={compare ? (variant === 'after' ? 'This branch' : 'main') : null} />
                  <div className="lab-hx" onMouseDown={dragW} title="Drag to change width"><span /></div>
                  <div className="lab-hy" onMouseDown={dragH} title="Drag to change height"><span /></div>
                </div>
                {compare && <Frame key={'b' + reload} html={otherHtml} w={w} h={h} scale={scale} platform={platform} collapsed={collapsed} url={url}
                  overlay={{}} zoom={textZoom} safe={safe} label={variant === 'after' ? 'main' : 'This branch'} />}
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
              <button className={tab === 'checks' ? 'on' : ''} onClick={() => setTab('checks')}>Checks{issues > 0 && <span className="cnt bad">{issues}</span>}</button>
              <button className={tab === 'site' ? 'on' : ''} onClick={() => setTab('site')} title="Problems on every page of the site">Site{siteCount > 0 && <span className="cnt bad">{siteCount}</span>}</button>
            </div>
            {tab === 'site' && (
              <div className="lab-site">
                <ProblemList compact scan={site} route={page} onAskFix={(list) => setNote(`Sent ${list.length} problem${list.length === 1 ? '' : 's'} to zot (mockup)`)}
                  onPick={(it) => { setPage(it.route); if (it.worstW) setW(clampW(it.worstW)); }} />
              </div>
            )}

            {tab === 'size' && (
              <div className="lab-sec">
                <div className="lab-h">Width</div>
                <div className="lab-step">
                  <button onClick={() => setW(x => Math.max(MIN_W, x - 10))}>−10</button>
                  <button onClick={() => setW(x => Math.max(MIN_W, x - 1))}>−1</button>
                  <input className="input mono" type="number" aria-label="Width in pixels" value={w} onChange={e => setW(clampW(e.target.value))} />
                  <button onClick={() => setW(x => Math.min(MAX_W, x + 1))}>+1</button>
                  <button onClick={() => setW(x => Math.min(MAX_W, x + 10))}>+10</button>
                </div>
                <div className="lab-hint">Drag the bar above or the handle beside the page. ← → moves 1 px, Shift moves 10.</div>
                <div className="lab-h">Height</div>
                <div className="lab-step">
                  <input className="input mono" type="number" value={h} onChange={e => setH(Math.max(320, Math.min(2000, +e.target.value || 320)))} />
                  <button onClick={() => { setW(clampW(h)); setH(Math.max(320, Math.min(2000, w))); }} title="Rotate"><I i={RefreshCw} s={13} /> Rotate</button>
                </div>
                <div className="lab-h">Breakpoints in this page</div>
                <div className="lab-bps">
                  {breakpoints.map(b => (
                    <React.Fragment key={b}>
                      <button className={activeBp === b ? 'on' : ''} onClick={() => setW(b - 1)} title={`Just below ${b}px`}>{b - 1}</button>
                      <button className="bp-main" onClick={() => setW(b)}>{b}</button>
                      <button onClick={() => setW(b + 1)} title={`Just above ${b}px`}>{b + 1}</button>
                    </React.Fragment>
                  ))}
                </div>
                <div className="lab-hint">{activeBp ? `Above the ${activeBp}px breakpoint` : 'Below every breakpoint'}{nextBp ? ` · ${nextBp - w}px until ${nextBp}px` : ''}. Layout bugs hide 1 px either side of a breakpoint, so both neighbours are one click away.</div>
                <button className="btn full" onClick={scan} disabled={scanning}><I i={ScanSearch} s={14} /> {scanning ? 'Scanning every width…' : 'Find every width that breaks'}</button>
                {zones.length > 0 && <div className="lab-zones">{zones.map((z, i) => <button key={i} onClick={() => setW(z[0])}><I i={TriangleAlert} s={12} /> {z[0]} – {z[1]} px</button>)}</div>}
                {zones.length === 0 && !scanning && progress === 0 && res && res.overflow === 0 && <div className="lab-hint ok"><I i={Check} s={12} /> Current width fits.</div>}

                <div className="lab-h">Devices</div>
                <input className="input" placeholder="Search devices…" value={libQ} onChange={e => setLibQ(e.target.value)} />
                <div className="lab-devs">
                  {!libQ && <div className="lab-g">My devices</div>}
                  {!libQ && myDevices.map(d => { const Ic = KIND_ICON[d.kind] || Monitor; return <button key={'m' + d.id} className={w === d.w && h === d.h ? 'on' : ''} onClick={() => pickDevice(d)}><I i={Ic} s={13} /><span>{d.name}</span><span className="mono">{d.w}×{d.h}</span></button>; })}
                  {deviceLibrary.slice(0, 4).map(g => {
                    const items = g.items.filter(d => !libQ || `${d.name} ${d.w}`.toLowerCase().includes(libQ.toLowerCase()));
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
                    <button key={p.id} className={p.id === pid ? 'on' : ''} onClick={() => setPid(p.id)}>
                      <I i={p.icon} s={15} />
                      <span><b>{p.os}</b><span>{p.browser}</span></span>
                      <span className={`eng e-${p.engine}`}>{p.engine}</span>
                    </button>
                  ))}
                </div>
                <div className="lab-h">What is different on {platform.os} {platform.browser}</div>
                <ul className="lab-notes">{platform.notes.map(x => <li key={x}>{x}</li>)}</ul>
                {platform.touch && (
                  <>
                    <Toggle on={collapsed} onChange={setCollapsed} label="Browser bars hidden" sub="What the page looks like after the user scrolls down." />
                    <div className="lab-vh">
                      <div><span>Visible now</span><b className="mono">{visibleH}px</b></div>
                      <div><span>100vh</span><b className="mono">{fullH}px</b></div>
                      <div className={fullH - visibleH > 0 ? 'warn' : ''}><span>Hidden below</span><b className="mono">{Math.max(0, fullH - visibleH)}px</b></div>
                    </div>
                    <Toggle on={safe} onChange={setSafe} label="Show safe areas" sub="Marks where the notch and home indicator can cover content." />
                  </>
                )}
                <div className="lab-h">Text size</div>
                <div className="seg full">{[100, 115, 130, 150, 200].map(z => <button key={z} className={textZoom === z ? 'on' : ''} onClick={() => setTextZoom(z)}>{z}%</button>)}</div>
                <div className="lab-hint">Phones let people enlarge text. 130% is common on iOS and Android.</div>

                <div className="lab-h">Real browser engines</div>
                <div className="lab-engine-note"><I i={Info} s={14} /><span>This window renders with Chromium, so it shows the layout and the bars, but not Safari's or Firefox's own rendering. For that, Studio runs the page in the real engines in the background.</span></div>
                <button className="btn full primary" onClick={runMatrix} disabled={matrix === 'running'}>{matrix === 'running' ? <><I i={LoaderCircle} s={14} className="spin" /> Running in WebKit, Blink and Gecko…</> : <><I i={Play} s={13} fill="currentColor" /> Test in all 6 browsers at {w}px</>}</button>
                {Array.isArray(matrix) && (
                  <div className="lab-matrix">
                    {matrix.map(m => (
                      <button key={m.p.id} className={m.ok ? 'ok' : 'bad'} onClick={() => setPid(m.p.id)}>
                        {m.ok ? <I i={CircleCheck} s={14} /> : <I i={TriangleAlert} s={14} />}
                        <span><b>{m.p.os} · {m.p.browser}</b><span>{m.note}</span></span>
                        <span className={`eng e-${m.p.engine}`}>{m.p.engine}</span>
                      </button>
                    ))}
                    <div className="lab-hint">Demo result in this mockup. For a real iPhone, scan the QR code in the dev server menu.</div>
                  </div>
                )}
              </div>
            )}

            {tab === 'checks' && res && (
              <div className="lab-sec">
                <div className="lab-h">Measured on this page at {w}px</div>
                <Row ok={!res.overflow} icon={TriangleAlert} title={res.overflow ? `Scrolls sideways by ${res.overflow}px` : 'No sideways scrolling'} detail={`Layout width ${res.layoutW}px`}>
                  {res.culprits.length > 0 && <div className="lab-culprits">{res.culprits.map((c, i) => <code key={i}>{c.label} <em>+{c.by}px</em></code>)}</div>}
                </Row>
                {platform.touch
                  ? <Row ok={!res.taps.length} warn icon={Hand} title={res.taps.length ? `${res.taps.length} tap targets smaller than 44 px` : 'All tap targets are at least 44 px'} detail="Apple and Google both recommend 44 to 48 px.">
                    {res.taps.length > 0 && <div className="lab-culprits">{res.taps.slice(0, 5).map((c, i) => <code key={i}>{c.label} <em>{c.size}</em></code>)}</div>}
                  </Row>
                  : <Row ok title="Tap targets" detail="Only checked on touch platforms." />}
                <Row ok={!res.smallText} warn icon={Type} title={res.smallText ? `${res.smallText} texts smaller than 12 px` : 'No text smaller than 12 px'} />
                <Row ok={!(res.zoomInputs && pid === 'ios')} warn icon={Type} title={res.zoomInputs ? `${res.zoomInputs} inputs under 16 px` : 'No inputs under 16 px'} detail="iOS Safari zooms the whole page when such an input is focused." />
                <Row ok={!res.noAlt} warn icon={ShieldAlert} title={res.noAlt ? `${res.noAlt} images without alt text` : 'Every image has alt text'} />

                <div className="lab-h">Highlight on the page</div>
                <Toggle on={overlay.overflow} onChange={v => setOverlay(o => ({ ...o, overflow: v }))} label="Elements that cause overflow" sub="Red outline" />
                <Toggle on={overlay.taps} onChange={v => setOverlay(o => ({ ...o, taps: v }))} label="Small tap targets" sub="Orange dashed outline" />
                <Toggle on={overlay.boxes} onChange={v => setOverlay(o => ({ ...o, boxes: v }))} label="Every box" sub="Shows the layout grid of the whole page" />

                <div className="lab-h">Code that behaves differently per browser</div>
                {risks.length === 0 && <Row ok title="Nothing risky found in the CSS" />}
                {risks.map((r, i) => <Row key={i} warn icon={Globe} title={r.who} detail={r.msg} />)}
                <button className="btn full primary" onClick={() => setSent(true)} disabled={sent}><I i={sent ? Check : Grid3x3} s={14} /> {sent ? 'Sent to the chat (mockup)' : 'Send all findings to zot'}</button>
              </div>
            )}
          </aside>
        )}
      </div>
      {note && <div className="toast"><I i={CircleCheck} s={15} className="ok" /> {note}</div>}
    </div>
  );
}
