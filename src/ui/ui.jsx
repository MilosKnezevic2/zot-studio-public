import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { openExternal } from '../app/api.js';
import { Check, Info, ShieldCheck, TriangleAlert, OctagonAlert } from 'lucide-react';

export const I = ({ i: Icon, s = 15, w = 1.8, ...p }) => <Icon size={s} strokeWidth={w} {...p} />;

// The running mark (src/app/motion.css): the Z of the logo. A spark draws it once per 4 s pulse, and every finished
// step (beat) lights it once, in red when that step failed. still: no spark (the work is in view). paused: amber, still.
// The mark is drawn anew when it pauses, goes on or turns still, and takes its place in the pulse from the page clock,
// so every mark in the window fires together. The one that goes on after a pause lights up (relit).
const PULSE_MS = 4000; // --zc-cycle in motion.css
const pulseSync = () => {
  const t = document.timeline && document.timeline.currentTime;
  return `${-Math.round(Number(t == null ? performance.now() : t) % PULSE_MS)}ms`;
};
// A CSS animation starts over when its element is put back in the page (a sidebar row that moves, a pane shown again).
// It then takes its place in the pulse again: a new delay moves a running animation without starting it over.
const resync = (e) => { if (e.animationName === 'zc-spark' || e.animationName === 'zc-line') e.currentTarget.style.setProperty('--zc-sync', pulseSync()); };
// A run that started a moment ago. The one-shots of a run start (ignite, rise, launch line) play only then, not when a
// running chat is opened later.
export const justStarted = (t) => !!t && Date.now() - t < 2500;
export function ZMark({ paused = false, still = false, ...rest }) {
  const [prev, setPrev] = useState({ paused, still });
  const [relit, setRelit] = useState(false);
  if (prev.paused !== paused || prev.still !== still) { setPrev({ paused, still }); setRelit(prev.paused && !paused); }
  return <ZMarkBody key={`${paused ? 'p' : 'r'}${still ? 's' : ''}`} paused={paused} still={still} relit={relit && !still} {...rest} />;
}
function ZMarkBody({ s = 14, paused, still, relit, beat = 0, bad = false }) {
  const [sync] = useState(pulseSync);
  const [firstBeat] = useState(beat);
  const cls = `zm${paused ? ' paused' : ''}${still ? ' still' : ''}${relit ? ' relit' : ''}`;
  return (
    <span className={cls} style={{ '--zm': `${s}px`, '--zc-sync': sync }} aria-hidden="true" onAnimationStart={resync}>
      <i />{beat !== firstBeat && <b key={beat} className={bad ? 'bad' : undefined} />}
    </span>
  );
}
// The light that takes over from the spark and runs under the status text, in the same pulse (motion.css .zl).
export function ZLight() {
  const [sync] = useState(pulseSync);
  return <span className="zl" style={{ '--zc-sync': sync }} aria-hidden="true" onAnimationStart={resync} />;
}

// App-wide toast + external links, usable from any component without prop drilling.
let notifier = () => {};
export const setNotifier = (f) => { notifier = f; };
export const notify = (m) => notifier(m);
export const openUrl = (u) => { if (!openExternal(u)) window.open(u, '_blank'); };
export const copyText = (t, label = 'Copied') => { try { const p = navigator.clipboard.writeText(String(t)); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ } notifier(label); };

/* ------------------------------------------------------------ safe storage
   localStorage can be full, blocked or hold junk from an older version. Nothing here may ever throw. */
export const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
  del(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
};
const clampNum = (v, min, max, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);

// A number that survives restarts and is always inside [min, max], whatever was stored.
export function useStoredNumber(key, initial, min, max) {
  const [v, setV] = useState(() => clampNum(store.get(key, initial), min, max, initial));
  const set = useCallback((next) => {
    setV(prev => {
      const n = clampNum(typeof next === 'function' ? next(prev) : next, min, max, initial);
      store.set(key, n);
      return n;
    });
  }, [key, min, max, initial]);
  return [clampNum(v, min, max, initial), set];
}

/* ------------------------------------------------------------ drag to resize
   edge: which side of the panel the handle sits on. Dragging away from the panel body grows it. */
export function Resizer({ edge = 'left', value, onChange, min = 200, max = 900, reset, label = 'Resize panel', step = 16 }) {
  const [drag, setDrag] = useState(false);
  const live = useRef(null);
  useEffect(() => () => { if (live.current) live.current(); }, []);
  const horizontal = edge === 'left' || edge === 'right';
  const sign = edge === 'left' || edge === 'top' ? -1 : 1;
  const clamp = (n) => Math.round(Math.max(min, Math.min(Math.max(min, max), n)));
  const down = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = horizontal ? e.clientX : e.clientY;
    const base = value;
    const cls = horizontal ? 'resizing' : 'resizing-y';
    document.body.classList.add(cls);
    setDrag(true);
    const move = (ev) => onChange(clamp(base + sign * ((horizontal ? ev.clientX : ev.clientY) - start)));
    const up = () => {
      document.body.classList.remove(cls);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', up);
      live.current = null;
      setDrag(false);
    };
    live.current = up;
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', up);
  };
  const key = (e) => {
    const grow = horizontal ? (edge === 'left' ? 'ArrowLeft' : 'ArrowRight') : (edge === 'top' ? 'ArrowUp' : 'ArrowDown');
    const shrink = horizontal ? (edge === 'left' ? 'ArrowRight' : 'ArrowLeft') : (edge === 'top' ? 'ArrowDown' : 'ArrowUp');
    if (e.key === grow) { e.preventDefault(); onChange(clamp(value + step)); }
    else if (e.key === shrink) { e.preventDefault(); onChange(clamp(value - step)); }
    else if (e.key === 'Home' && reset != null) { e.preventDefault(); onChange(clamp(reset)); }
  };
  return (
    <div className={`rz rz-${edge} ${drag ? 'drag' : ''}`} role="separator" tabIndex={0} aria-label={label}
      aria-orientation={horizontal ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(value)} aria-valuemin={min} aria-valuemax={Math.round(Math.max(min, max))}
      title={`${label} · drag, or double-click to reset`} onMouseDown={down} onKeyDown={key}
      onDoubleClick={() => { if (reset != null) onChange(clamp(reset)); }}><span /></div>
  );
}

/* ------------------------------------------------------------ error boundary
   One broken panel must never take the whole window (or the chat you are typing) with it. */
export class ErrorBoundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null, n: 0 }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) {
    try { console.error('[studio] ' + (this.props.name || 'view') + ' crashed: ' + (error && error.message), info && info.componentStack); } catch { /* ignore */ }
    try { window.__zsErrors = (window.__zsErrors || 0) + 1; } catch { /* ignore */ }
  }
  componentDidUpdate(prev) { if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return <React.Fragment key={this.state.n}>{this.props.children}</React.Fragment>;
    const msg = String((this.state.error && this.state.error.message) || this.state.error);
    return (
      <div className={`crash ${this.props.full ? 'full' : ''}`} role="alert">
        <TriangleAlert size={26} strokeWidth={1.8} />
        <b>{this.props.name || 'This view'} hit a problem</b>
        <span className="muted">Your chats and unsent text are safe. Only this part of the window stopped.</span>
        <code>{msg.slice(0, 240)}</code>
        <div className="crash-a">
          <button className="btn primary" onClick={() => this.setState(s => ({ error: null, n: s.n + 1 }))}>Try again</button>
          {this.props.onClose && <button className="btn" onClick={() => { this.props.onClose(); this.setState({ error: null }); }}>Close it</button>}
          <button className="btn ghost" onClick={() => { try { navigator.clipboard.writeText(msg + '\n' + ((this.state.error && this.state.error.stack) || '')); } catch { /* ignore */ } notifier('Error details copied'); }}>Copy details</button>
        </div>
      </div>
    );
  }
}

// Test hook: lets the automated suite prove that a failing part is contained by its ErrorBoundary.
export function Probe({ id }) {
  if (typeof window !== 'undefined' && window.__zsCrash === id) throw new Error('Simulated failure in ' + id);
  return null;
}

// The element can mount after the first render (App shows a loading screen first): it is picked up on every render, and
// observed from the render where it exists. Before, it was looked for once and a late element was never measured.
export function useSize(ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [el, setEl] = useState(null);
  useLayoutEffect(() => { if (ref.current !== el) setEl(ref.current); });
  useLayoutEffect(() => {
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => { if (e) setSize(s => (s.w === e.contentRect.width && s.h === e.contentRect.height ? s : { w: e.contentRect.width, h: e.contentRect.height })); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return size;
}

export function useTicker(ms = 1000) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN(x => x + 1), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

// Self-contained ticking label, so a timer never re-renders the whole app.
export function Elapsed({ base = 0, suffix = 's' }) {
  const t = useTicker(1000);
  return <>{base + t}{suffix}</>;
}

export function Pop({ anchor, onClose, children, align = 'start', width = 300, place = 'bottom', className = '' }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  useLayoutEffect(() => {
    const place2 = () => {
      const el = ref.current;
      if (!el || !anchor || !anchor.isConnected) return;
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      let left = align === 'end' ? r.right - w : align === 'center' ? r.left + r.width / 2 - w / 2 : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      let top = place === 'top' ? r.top - h - 8 : r.bottom + 8;
      if (place === 'bottom' && top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
      if (place === 'top' && top < 8) top = Math.min(window.innerHeight - h - 8, r.bottom + 8);
      setPos({ left, top });
    };
    place2();
    const ro = new ResizeObserver(place2);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', place2);
    return () => { ro.disconnect(); window.removeEventListener('resize', place2); };
  }, [anchor, align, place]);
  // The button that opened this menu can disappear (panel closed, chat switched): close instead of floating.
  useEffect(() => { if (!anchor || !anchor.isConnected) onClose(); });
  useEffect(() => {
    const down = (e) => { if (ref.current && !ref.current.contains(e.target) && !(anchor && anchor.contains(e.target)) && !(e.target.closest && e.target.closest('.tip'))) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [anchor, onClose]);
  return createPortal(<div ref={ref} className={`pop ${className}`} style={{ ...pos, width }}>{children}</div>, document.body);
}

export function MenuItem({ icon, label, hint, onClick, danger, checked, sub, disabled }) {
  return (
    <button className={`mi ${danger ? 'danger' : ''}`} onClick={onClick} disabled={disabled}>
      {icon ? <I i={icon} s={15} /> : <span className="mi-sp" />}
      <span className="mi-main"><span className="mi-label">{label}</span>{sub && <span className="mi-sub">{sub}</span>}</span>
      {checked && <I i={Check} s={14} className="mi-check" />}
      {hint && <span className="mi-hint">{hint}</span>}
    </button>
  );
}

export const Kbd = ({ children }) => <kbd className="kbd">{children}</kbd>;

export function DiffStat({ add, del }) {
  return <span className="dstat"><span className="add">+{add}</span><span className="del">−{del}</span></span>;
}

/* ------------------------------------------------------------ hover info tooltip */
const RISK = {
  safe: { icon: ShieldCheck, label: 'Safe', cls: 'safe' },
  care: { icon: TriangleAlert, label: 'Be careful', cls: 'care' },
  danger: { icon: OctagonAlert, label: 'Can lose work', cls: 'danger' },
};

// info = { title, what, when?, watch?, risk: 'safe'|'care'|'danger', cmd? }
export function Tip({ info, children, place = 'top', delay = 350, block }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const t = useRef(null);
  const show = () => { clearTimeout(t.current); t.current = setTimeout(() => setOpen(true), delay); };
  const hide = () => { clearTimeout(t.current); t.current = setTimeout(() => setOpen(false), 120); };
  useEffect(() => () => clearTimeout(t.current), []);
  const Tag = block ? 'div' : 'span';
  return (
    <>
      <Tag ref={setAnchor} className="tip-anchor" onMouseEnter={show} onMouseLeave={hide} onMouseDown={() => { clearTimeout(t.current); setOpen(false); }}>{children}</Tag>
      {open && anchor && <TipCard anchor={anchor} info={info} place={place} onEnter={() => clearTimeout(t.current)} onLeave={hide} />}
    </>
  );
}

function TipCard({ anchor, info, place, onEnter, onLeave }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor || !anchor.isConnected) return;
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = place === 'top' ? r.top - h - 10 : r.bottom + 10;
    if (top < 8) top = r.bottom + 10;
    if (top + h > window.innerHeight - 8) top = r.top - h - 10;
    setPos({ left, top });
  }, [anchor, place]);
  const risk = RISK[info.risk] || RISK.safe;
  return createPortal(
    <div ref={ref} className="tip" style={pos} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="tip-h">
        <b>{info.title}</b>
        <span className={`risk ${risk.cls}`}><I i={risk.icon} s={12} w={2} /> {risk.label}</span>
      </div>
      <p className="tip-what">{info.what}</p>
      {info.when && <p className="tip-row"><span>When</span>{info.when}</p>}
      {info.watch && <p className={`tip-row watch ${risk.cls}`}><span>Watch out</span>{info.watch}</p>}
      {info.cmd && <code className="tip-cmd">{info.cmd}</code>}
    </div>,
    document.body,
  );
}

export function InfoDot() {
  return <span className="infodot"><Info size={9} strokeWidth={2.6} /></span>;
}

/* ------------------------------------------------------------------ modal */
// Open modals, newest last: Esc and Tab belong to the top one only, so one Esc never closes two dialogs.
const modalStack = [];
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function Modal({ title, sub, children, actions, onClose, width = 520 }) {
  const boxRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useRef('mt-' + Math.random().toString(36).slice(2)).current;
  useEffect(() => {
    const me = {};
    modalStack.push(me);
    const opener = document.activeElement;
    // Focus moves into the dialog (first form field, otherwise the dialog itself), unless something inside already took it.
    const t = setTimeout(() => {
      const box = boxRef.current;
      if (!box || box.contains(document.activeElement)) return;
      const first = box.querySelector('input:not([disabled]):not([type=hidden]), textarea:not([disabled]), select:not([disabled])');
      (first || box).focus();
    }, 0);
    const k = (e) => {
      if (modalStack[modalStack.length - 1] !== me) return;
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeRef.current(); return; }
      if (e.key === 'Tab') {
        const box = boxRef.current;
        if (!box) return;
        const items = [...box.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null || el === document.activeElement);
        if (!items.length) { e.preventDefault(); box.focus(); return; }
        const first = items[0], last = items[items.length - 1];
        if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    // Bubble phase on purpose: a menu, popover or field inside the dialog handles Esc first and closes only itself.
    window.addEventListener('keydown', k);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', k);
      const i = modalStack.indexOf(me);
      if (i >= 0) modalStack.splice(i, 1);
      // Give focus back to whatever opened the dialog, if it is still on screen.
      try { if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus(); } catch { /* gone */ }
    };
  }, []);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current(); }}>
      <div ref={boxRef} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={{ width }} onMouseDown={e => e.stopPropagation()}>
        <div className="modal-h"><b id={titleId}>{title}</b>{sub && <span className="muted">{sub}</span>}</div>
        <div className="modal-b">{children}</div>
        {actions && <div className="modal-a">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Toggle({ on, onChange, label, sub }) {
  return (
    <button className={`toggle-row ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
      <span className="toggle-txt"><span>{label}</span>{sub && <span className="muted small">{sub}</span>}</span>
      <span className="toggle"><span /></span>
    </button>
  );
}
