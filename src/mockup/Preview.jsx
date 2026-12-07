// Preview panel: the page at any width, page navigation, and a Problems list for the whole site
// ("/path -> what is wrong"), measured on every page at every saved device size.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, RotateCw, Lock, ExternalLink, Smartphone, Tablet, Laptop, Monitor, Plus, Check, TriangleAlert, GitBranch,
  AppWindow, ScanSearch, MonitorSmartphone, Play, ChevronDown, ChevronRight, CircleAlert, Copy, Sparkles, RefreshCw, CircleCheck, LoaderCircle, X,
} from 'lucide-react';
import { I, useSize, Tip, Pop, MenuItem, Resizer, notify, openUrl, copyText, useStoredNumber, store } from './ui.jsx';
import { PanelHead, WidthTrack, parseBreakpoints, measureOverflow } from './Panels.jsx';
import { fakeSiteHtml, SITE_PAGES, pagePath, isSiteRoute } from './fakeSite.js';
import { scanSite, widthsText, issuesAsText } from './audit.js';

const KIND_ICON = { phone: Smartphone, tablet: Tablet, laptop: Laptop, desktop: Monitor };
const MIN_W = 320, MAX_W = 2560;
const clampW = (n) => Math.max(MIN_W, Math.min(MAX_W, Math.round(+n) || MIN_W));
const FOCUS_CSS = '[data-zs-focus]{outline:3px solid #ff3b3b!important;outline-offset:2px!important;box-shadow:0 0 0 6px rgba(255,59,59,.22)!important;scroll-margin:90px}';

/* Runs the whole-site check and keeps the result fresh. Safe to unmount at any time. */
export function useSiteScan({ variant, devices, base, enabled = true }) {
  const [state, setState] = useState({ status: 'idle', progress: 0, result: null, error: null, at: 0 });
  const [nonce, setNonce] = useState(0);
  const widthKey = useMemo(() => [...new Set((devices || []).map(d => d && d.w).filter(Boolean))].sort((a, b) => a - b).join(','), [devices]);
  useEffect(() => {
    if (!enabled) { setState(s => ({ ...s, status: 'off' })); return undefined; }
    const widths = widthKey ? widthKey.split(',').map(Number) : [];
    if (!widths.length) { setState({ status: 'done', progress: 1, result: { issues: [], failed: [], pages: SITE_PAGES.length, widths: [] }, error: null, at: Date.now() }); return undefined; }
    const ctl = { cancelled: false };
    let alive = true;
    setState(s => ({ ...s, status: 'scanning', progress: 0, error: null }));
    const t = setTimeout(() => {
      scanSite({ variant, widths, base, ctl, onProgress: (p) => { if (alive) setState(s => (s.status === 'scanning' ? { ...s, progress: p } : s)); } })
        .then(result => { if (alive && !ctl.cancelled) setState({ status: 'done', progress: 1, result, error: null, at: Date.now() }); })
        .catch(e => { if (alive) setState(s => ({ ...s, status: 'error', error: String((e && e.message) || e) })); });
    }, 250);
    return () => { alive = false; ctl.cancelled = true; clearTimeout(t); };
  }, [variant, widthKey, base, enabled, nonce]);
  const rescan = useCallback(() => setNonce(n => n + 1), []);
  return { ...state, rescan };
}

/* One row per page + problem. Clicking a row opens that page at the width where it is worst. */
export function ProblemList({ scan, route, onPick, onAskFix, compact, activeId }) {
  const [only, setOnly] = useState('all'); // all | page | errors
  const res = scan.result;
  const all = res ? res.issues : [];
  const errors = all.filter(i => i.sev === 'error').length;
  const warns = all.length - errors;
  const list = all.filter(i => (only === 'page' ? i.route === route : only === 'errors' ? i.sev === 'error' : true));
  const here = all.filter(i => i.route === route).length;
  const scanning = scan.status === 'scanning';
  return (
    <div className={`pb ${compact ? 'compact' : ''}`}>
      <div className="pb-bar">
        <div className="seg xs">
          <button className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>All pages <span className="pb-n">{all.length}</span></button>
          <button className={only === 'page' ? 'on' : ''} onClick={() => setOnly('page')}>This page <span className="pb-n">{here}</span></button>
          <button className={only === 'errors' ? 'on' : ''} onClick={() => setOnly('errors')}>Breaks layout <span className="pb-n">{errors}</span></button>
        </div>
        <div className="grow" />
        <button className="ibtn sm" title="Copy the list as text" disabled={!list.length} onClick={() => copyText(issuesAsText(list), `Copied ${list.length} problem${list.length === 1 ? '' : 's'}`)}><I i={Copy} s={13} /></button>
        <button className="ibtn sm" title="Check every page again" disabled={scanning} onClick={scan.rescan}><I i={RefreshCw} s={13} className={scanning ? 'spin' : ''} /></button>
        <button className="btn sm primary" disabled={!list.length} onClick={() => onAskFix(list)}><I i={Sparkles} s={13} /> <span className="hide-narrow">Ask zot to fix</span><span className="show-narrow">Fix</span></button>
      </div>
      {scanning && <div className="pb-prog"><i style={{ width: `${Math.round(scan.progress * 100)}%` }} /></div>}
      <div className="pb-list">
        {scan.status === 'off' && <div className="pb-empty"><I i={Play} s={18} className="muted" /><span>Start the dev server to check the site.</span></div>}
        {scan.status === 'error' && <div className="pb-empty"><I i={TriangleAlert} s={18} className="bad-t" /><span>The check could not finish: {scan.error}</span><button className="btn sm" onClick={scan.rescan}>Try again</button></div>}
        {scan.status !== 'off' && scan.status !== 'error' && !res && <div className="pb-empty"><I i={LoaderCircle} s={18} className="spin accent-t" /><span>Checking every page at every device size…</span></div>}
        {res && res.failed.map(f => (
          <div key={'f' + f.route} className="pb-row error static">
            <span className="pb-ic"><I i={CircleAlert} s={13} /></span>
            <span className="pb-txt"><span className="pb-path mono">{f.path}</span><span className="pb-arrow">→</span>Page could not be loaded: {f.msg}</span>
          </div>
        ))}
        {res && scan.status !== 'off' && scan.status !== 'error' && list.length === 0 && res.failed.length === 0 && (
          <div className="pb-empty ok">
            <I i={CircleCheck} s={18} />
            <span>{all.length === 0
              ? `No problems on ${res.pages} pages at ${res.widths.length} device size${res.widths.length === 1 ? '' : 's'}.`
              : only === 'page' ? 'No problems on this page.' : 'Nothing breaks the layout.'}</span>
            {all.length > 0 && <button className="link" onClick={() => setOnly('all')}>Show all {all.length}</button>}
          </div>
        )}
        {list.map(it => (
          <button key={it.id} className={`pb-row ${it.sev} ${activeId === it.id ? 'on' : ''}`} onClick={() => onPick(it)}
            title={`Open ${it.path} at ${it.worstW}px and highlight it · ${it.sel}`}>
            <span className="pb-ic"><I i={it.sev === 'error' ? CircleAlert : TriangleAlert} s={13} /></span>
            <span className="pb-txt">
              <span className="pb-path mono">{it.path}</span><span className="pb-arrow">→</span>
              <b>{it.label}</b> {it.msg}{it.count > 1 ? ` (${it.count} of them)` : ''}
            </span>
            <span className="pb-w mono">{widthsText(it.widths, res.widths)}</span>
          </button>
        ))}
      </div>
      {res && (warns > 0 || errors > 0) && !compact && (
        <div className="pb-foot muted small">Checked {res.pages} pages at {res.widths.join(', ')} px · runs again after every change zot makes</div>
      )}
    </div>
  );
}

export function PreviewPanel({ project, port, onClose, onBoard, devOn, setDevOn, width, setWidth, myDevices, onManageDevices, toast, variant, setVariant, onPopout }) {
  const base = project.dev.path || '/';
  const [route, setRouteRaw] = useState(() => { const r = store.get('zs.previewRoute.' + project.id, ''); return isSiteRoute(r) ? r : ''; });
  const [hist, setHist] = useState({ back: [], fwd: [] });
  const [pageMenu, setPageMenu] = useState(null);
  const html = useMemo(() => fakeSiteHtml({ variant, page: route }), [variant, route]);
  const breakpoints = useMemo(() => parseBreakpoints(html), [html]);
  const vpRef = useRef(null);
  const frameRef = useRef(null);
  const size = useSize(vpRef);
  const [overflow, setOverflow] = useState(0);
  const [zones, setZones] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [focus, setFocus] = useState(null); // issue picked in the Problems list
  const [pbOpen, setPbOpen] = useState(() => store.get('zs.problemsOpen', true) !== false);
  const [pbH, setPbH] = useStoredNumber('zs.problemsH', 210, 96, 1400);
  const bodyRef = useRef(null);
  const body = useSize(bodyRef);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const site = useSiteScan({ variant, devices: myDevices, base, enabled: devOn });
  const issues = site.result ? site.result.issues : [];
  const nErr = issues.filter(i => i.sev === 'error').length;
  const nWarn = issues.length - nErr;

  const go = useCallback((r, push = true) => {
    const next = isSiteRoute(r) ? r : '';
    setRouteRaw(cur => {
      if (cur === next) return cur;
      if (push) setHist(h => ({ back: [...h.back, cur].slice(-30), fwd: [] }));
      store.set('zs.previewRoute.' + project.id, next);
      return next;
    });
    setLoaded(false);
  }, [project.id]);
  // Both lists are computed from the current render; no state is changed inside another state updater.
  const back = () => {
    if (!hist.back.length) return;
    const prev = hist.back[hist.back.length - 1];
    setHist({ back: hist.back.slice(0, -1), fwd: [route, ...hist.fwd].slice(0, 30) });
    setRouteRaw(prev); store.set('zs.previewRoute.' + project.id, prev);
    setLoaded(false);
  };
  const forward = () => {
    if (!hist.fwd.length) return;
    const next = hist.fwd[0];
    setHist({ back: [...hist.back, route].slice(-30), fwd: hist.fwd.slice(1) });
    setRouteRaw(next); store.set('zs.previewRoute.' + project.id, next);
    setLoaded(false);
  };

  const maxPb = Math.max(96, (body.h || 700) - 200);
  const pbHeight = Math.min(pbH, maxPb);
  const avail = Math.max(120, size.w - 40);
  const scale = Math.min(1, avail / Math.max(1, width));
  const frameH = Math.max(300, (size.h - 34) / scale);

  useEffect(() => { setZones([]); setLoaded(false); }, [variant]);
  useEffect(() => {
    if (!loaded || scanning) return undefined;
    const id = requestAnimationFrame(() => { if (frameRef.current) setOverflow(measureOverflow(frameRef.current)); });
    return () => cancelAnimationFrame(id);
  }, [width, loaded, scanning, html]);

  // Links inside the page move between pages of the preview instead of leaving it.
  const onFrameLoad = useCallback(() => {
    const f = frameRef.current;
    if (!f) return;
    try {
      const doc = f.contentDocument;
      doc.addEventListener('click', (e) => {
        const a = e.target && e.target.closest ? e.target.closest('a') : null;
        if (!a) return;
        e.preventDefault();
        if (a.hasAttribute('data-route')) go(a.getAttribute('data-route'));
      });
      const st = doc.createElement('style');
      st.id = 'zs-focus';
      st.textContent = FOCUS_CSS;
      doc.head.appendChild(st);
    } catch { /* cross-origin or gone */ }
    setLoaded(true);
    setOverflow(measureOverflow(f));
  }, [go]);

  // Highlight the picked problem once its page is on screen at the right width.
  useEffect(() => {
    if (!loaded || !frameRef.current) return undefined;
    let doc;
    try { doc = frameRef.current.contentDocument; } catch { return undefined; }
    if (!doc) return undefined;
    doc.querySelectorAll('[data-zs-focus]').forEach(e => e.removeAttribute('data-zs-focus'));
    if (!focus || focus.route !== route) return undefined;
    const id = requestAnimationFrame(() => {
      try {
        const el = focus.sitePath ? doc.querySelector(focus.sitePath) : null;
        if (el) { el.setAttribute('data-zs-focus', ''); el.scrollIntoView({ block: 'center', inline: 'nearest' }); }
      } catch { /* selector no longer matches */ }
    });
    return () => cancelAnimationFrame(id);
  }, [focus, loaded, route, width, reloadKey]);

  const pick = (it) => {
    setFocus(it);
    if (it.route !== route) go(it.route);
    if (it.worstW && it.worstW !== width) setWidth(clampW(it.worstW));
  };

  const scan = useCallback(async () => {
    const f = frameRef.current;
    if (!f || scanning) return;
    setScanning(true);
    const prev = f.style.width;
    const found = [];
    let cur = null;
    try {
      for (let w = MIN_W, n = 0; w <= 1920; w += 6, n++) {
        if (!alive.current || !f.isConnected) return;
        f.style.width = w + 'px';
        void f.offsetWidth;
        const ov = measureOverflow(f);
        if (ov > 0) { if (!cur) cur = [w, w]; else cur[1] = w; } else if (cur) { found.push(cur); cur = null; }
        if (n % 12 === 0) { setProgress(((Math.log(w) - Math.log(MIN_W)) / (Math.log(MAX_W) - Math.log(MIN_W))) * 100); await new Promise(r => requestAnimationFrame(r)); }
      }
      if (cur) found.push(cur);
    } finally {
      if (f.isConnected) f.style.width = prev;
      if (alive.current) { setScanning(false); setProgress(0); }
    }
    if (!alive.current) return;
    setZones(found);
    toast(found.length ? `This page overflows at ${found.map(z => `${z[0]}–${z[1]}px`).join(', ')}` : 'This page fits at every width from 320 to 1920 px');
  }, [scanning, toast]);

  const activeDevice = myDevices.find(d => d.w === width);
  const path = pagePath(base, route);
  const url = `localhost:${port || project.dev.port}${path}`;
  const here = issues.filter(i => i.route === route).length;
  const togglePb = () => setPbOpen(o => { store.set('zs.problemsOpen', !o); return !o; });

  return (
    <div className="panel">
      <PanelHead title="Preview" onClose={onClose}>
        <div className="seg xs">
          <button className={variant === 'after' ? 'on' : ''} onClick={() => setVariant('after')} title="Your branch"><I i={GitBranch} s={12} /> branch</button>
          <button className={variant === 'before' ? 'on' : ''} onClick={() => setVariant('before')} title="Compare with main">main</button>
        </div>
        <Tip info={{ title: 'Open Preview Lab', risk: 'safe', what: 'Opens the preview in its own window for a second monitor. It has a side panel with the width slider, iOS / Android / macOS / Windows profiles, overflow and tap-target checks, and reloads live on every change.' }} place="bottom">
          <button className="btn sm" onClick={() => onPopout(width, variant, route)}><I i={AppWindow} s={14} /> <span className="hide-narrow">Open Lab</span></button>
        </Tip>
      </PanelHead>

      <div className="pv-body" ref={bodyRef}>
        <div className="urlbar">
          <button className="ibtn sm" title="Back" disabled={!hist.back.length} onClick={back}><I i={ArrowLeft} s={15} /></button>
          <button className="ibtn sm" title="Forward" disabled={!hist.fwd.length} onClick={forward}><I i={ArrowRight} s={15} /></button>
          <button className="ibtn sm" onClick={() => { setLoaded(false); setReloadKey(k => k + 1); notify('Preview reloaded'); }} title="Reload"><I i={RotateCw} s={14} /></button>
          <button className="url url-btn" onClick={(e) => { const el = e.currentTarget; setPageMenu(m => (m ? null : el)); }} title="Pick a page of the site">
            <I i={Lock} s={12} className="muted" /><span className="url-t">{url}</span>
            {here > 0 && <span className="url-bad" title={`${here} problem${here === 1 ? '' : 's'} on this page`}>{here}</span>}
            <I i={ChevronDown} s={13} className="muted" />
          </button>
          <button className="ibtn sm" title="Open in browser" onClick={() => { openUrl(`http://${url}`); notify(`Opening ${url} in your browser`); }}><I i={ExternalLink} s={14} /></button>
        </div>
        {pageMenu && (
          <Pop anchor={pageMenu} onClose={() => setPageMenu(null)} width={Math.max(300, Math.min(440, pageMenu.offsetWidth || 320))}>
            <div className="pop-h">Pages of this site</div>
            {SITE_PAGES.map(p => {
              const n = issues.filter(i => i.route === p.route).length;
              return <MenuItem key={p.route || 'home'} label={pagePath(base, p.route)} sub={p.title} checked={p.route === route} hint={n ? `${n} problem${n === 1 ? '' : 's'}` : undefined}
                onClick={() => { go(p.route); setPageMenu(null); }} />;
            })}
          </Pop>
        )}

        <div className="devchips">
          {myDevices.map(d => {
            const Ic = KIND_ICON[d.kind] || Monitor;
            return (
              <button key={d.id} className={`dchip ${width === d.w ? 'on' : ''}`} onClick={() => setWidth(clampW(d.w))} title={`${d.name} · ${d.w}×${d.h}`}>
                <I i={Ic} s={13} /> <span className="dchip-n">{d.name}</span> <span className="dchip-w">{d.w}</span>
              </button>
            );
          })}
          <button className="dchip add" onClick={onManageDevices} title="Add or remove devices"><I i={Plus} s={13} /> Devices</button>
        </div>

        <div className="wctl">
          <WidthTrack width={width} setWidth={setWidth} breakpoints={breakpoints} zones={zones} scanning={scanning} progress={progress} />
          <div className="wctl-row">
            <label className="wnum"><input type="number" min={MIN_W} max={MAX_W} value={width} aria-label="Width in pixels" onChange={e => setWidth(clampW(e.target.value))} /> px</label>
            <span className="muted small wctl-dev">{activeDevice ? activeDevice.name : 'Custom width'}{scale < 1 ? ` · shown at ${Math.round(scale * 100)}%` : ''}</span>
            <div className="grow" />
            <span className={`ovf ${overflow ? 'bad' : 'good'}`}>{overflow ? <><I i={TriangleAlert} s={13} /> Overflows by {overflow}px</> : <><I i={Check} s={13} /> Fits</>}</span>
            <Tip info={{ title: 'Find where this page breaks', risk: 'safe', what: 'Slides the width from 320 to 1920 px and marks every range where this page scrolls sideways in red on the bar above. CSS breakpoints are the small ticks.' }} place="bottom">
              <button className="btn sm" onClick={scan} disabled={scanning || !devOn}><I i={ScanSearch} s={14} /> {scanning ? 'Scanning…' : 'Find breaks'}</button>
            </Tip>
            <button className="btn sm" onClick={onBoard}><I i={MonitorSmartphone} s={14} /> All devices</button>
          </div>
        </div>

        <div className="viewport" ref={vpRef}>
          {!devOn ? (
            <div className="panel-empty">
              <I i={Play} s={26} className="muted" />
              <b>Dev server is stopped</b>
              <span className="muted mono small">{project.dev.cmd}</span>
              <button className="btn primary" onClick={() => setDevOn(true)}><I i={Play} s={14} /> Start on :{port || project.dev.port}</button>
            </div>
          ) : size.w > 0 && (
            <div className="frame-wrap" style={{ width: width * scale, height: frameH * scale }}>
              <iframe key={reloadKey + variant + route} ref={frameRef} title="preview" srcDoc={html} onLoad={onFrameLoad}
                style={{ width, height: frameH, transform: `scale(${scale})` }} />
              <div className="frame-handle" onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                const startX = e.clientX, startW = width;
                document.body.classList.add('resizing');
                const move = (ev) => setWidth(clampW(startW + ((ev.clientX - startX) * 2) / scale));
                const up = () => { document.body.classList.remove('resizing'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); window.removeEventListener('blur', up); };
                window.addEventListener('mousemove', move);
                window.addEventListener('mouseup', up);
                window.addEventListener('blur', up);
              }} title="Drag to change the page width"><span /></div>
              {scanning && <div className="frame-scan"><I i={ScanSearch} s={16} /> Scanning widths…</div>}
              {focus && focus.route === route && <button className="frame-focus" onClick={() => setFocus(null)} title="Remove the highlight"><I i={X} s={12} /> {focus.label}</button>}
            </div>
          )}
        </div>

        <div className={`problems ${pbOpen ? 'open' : ''}`} style={pbOpen ? { height: pbHeight } : undefined}>
          {pbOpen && <Resizer edge="top" value={pbHeight} onChange={setPbH} min={96} max={maxPb} reset={210} label="Resize the problems list" />}
          <div className="problems-h" onClick={togglePb} role="button" tabIndex={0} aria-expanded={pbOpen}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePb(); } }}>
            <I i={ChevronRight} s={13} className={`tw ${pbOpen ? 'rot' : ''}`} />
            <b>Problems</b>
            {site.status === 'scanning' && <span className="muted small"><I i={LoaderCircle} s={11} className="spin" /> checking {Math.round(site.progress * 100)}%</span>}
            {site.result && nErr > 0 && <span className="pill bad"><I i={CircleAlert} s={11} /> {nErr} layout break{nErr === 1 ? '' : 's'}</span>}
            {site.result && nWarn > 0 && <span className="pill warn"><I i={TriangleAlert} s={11} /> {nWarn} warning{nWarn === 1 ? '' : 's'}</span>}
            {site.result && site.status !== 'scanning' && !issues.length && devOn && <span className="pill ok"><I i={Check} s={11} /> all {site.result.pages} pages clean</span>}
            <div className="grow" />
            <span className="muted small hide-narrow">{site.result ? `${site.result.pages} pages × ${site.result.widths.length} sizes` : ''}</span>
          </div>
          {pbOpen && (
            <ProblemList scan={site} route={route} onPick={pick} activeId={focus && focus.id}
              onAskFix={(list) => toast(`Sent ${list.length} problem${list.length === 1 ? '' : 's'} to zot with page paths and sizes`)} />
          )}
        </div>
      </div>
    </div>
  );
}

export default PreviewPanel;
