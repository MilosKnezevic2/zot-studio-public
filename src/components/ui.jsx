import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export function useInterval(fn, ms, deps = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!ms) return undefined;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps]);
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useInterval(() => setNow(Date.now()), ms);
  return now;
}

export function IconButton({ icon: Icon, title, onClick, active, size = 16, className = '', danger, ...rest }) {
  return (
    <button className={`icon-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''} ${className}`} title={title} aria-label={title} onClick={onClick} {...rest}>
      <Icon size={size} strokeWidth={1.8} />
    </button>
  );
}

export function Spinner({ size = 14 }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

export function Badge({ children, tone = 'default', title }) {
  return <span className={`badge tone-${tone}`} title={title}>{children}</span>;
}

export function Kbd({ children }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      {Icon && <div className="empty-icon"><Icon size={26} strokeWidth={1.5} /></div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
      {action}
    </div>
  );
}

// Floating popover anchored to an element.
export function Popover({ anchor, open, onClose, children, align = 'start', placement = 'bottom', width }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const el = ref.current;
    const w = el ? el.offsetWidth : 240;
    const h = el ? el.offsetHeight : 200;
    let left = align === 'end' ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = placement === 'top' ? r.top - h - 6 : r.bottom + 6;
    if (placement === 'bottom' && top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    if (placement === 'top' && top < 8) top = r.bottom + 6;
    setPos({ left, top });
  }, [open, anchor, align, placement, children]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target) && !(anchor && anchor.contains(e.target))) onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('mousedown', onDown, true); window.removeEventListener('keydown', onKey, true); };
  }, [open, anchor, onClose]);
  if (!open) return null;
  return createPortal(
    <div ref={ref} className="popover" style={{ left: pos ? pos.left : -9999, top: pos ? pos.top : -9999, width }}>
      {children}
    </div>,
    document.body,
  );
}

export function Menu({ items, onClose }) {
  return (
    <div className="menu" role="menu">
      {items.filter(Boolean).map((it, i) => it === '-' ? <div key={i} className="menu-sep" /> : (
        <button key={i} role="menuitem" className={`menu-item ${it.danger ? 'danger' : ''}`} disabled={it.disabled}
          onClick={() => { onClose && onClose(); it.onClick && it.onClick(); }}>
          {it.icon ? <it.icon size={14} strokeWidth={1.8} /> : <span style={{ width: 14 }} />}
          <span className="menu-label">{it.label}</span>
          {it.checked && <Check size={14} />}
          {it.hint && <span className="menu-hint">{it.hint}</span>}
        </button>
      ))}
    </div>
  );
}

export function MenuButton({ items, children, className = '', title, align = 'start', placement = 'bottom' }) {
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={setAnchor} className={className} title={title} onClick={(e) => { e.stopPropagation(); setOpen(o => !o); }}>{children}</button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align={align} placement={placement}>
        <Menu items={typeof items === 'function' ? items() : items} onClose={() => setOpen(false)} />
      </Popover>
    </>
  );
}

// Searchable select used for models / folders.
export function Picker({ value, label, icon: Icon, groups, onPick, placeholder = 'Search…', placement = 'top', width = 320, footer, className = '' }) {
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const inputRef = useRef(null);
  useEffect(() => { if (open) { setQ(''); setHi(0); setTimeout(() => inputRef.current && inputRef.current.focus(), 10); } }, [open]);
  const ql = q.toLowerCase();
  const filtered = groups.map(g => ({ ...g, items: g.items.filter(it => !ql || (it.label + ' ' + (it.sub || '') + ' ' + (it.value || '')).toLowerCase().includes(ql)) })).filter(g => g.items.length);
  const flat = filtered.flatMap(g => g.items);
  const pick = (it) => { setOpen(false); onPick(it); };
  return (
    <>
      <button ref={setAnchor} className={`chip ${className}`} onClick={() => setOpen(o => !o)} title={typeof label === 'string' ? label : undefined}>
        {Icon && <Icon size={13} strokeWidth={1.9} />}
        <span className="chip-label">{label}</span>
        <ChevronDown size={12} className="chip-caret" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} placement={placement} width={width}>
        <div className="picker">
          <input ref={inputRef} className="picker-input" placeholder={placeholder} value={q}
            onChange={e => { setQ(e.target.value); setHi(0); }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(flat.length - 1, h + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
              else if (e.key === 'Enter' && flat[hi]) { e.preventDefault(); pick(flat[hi]); }
            }} />
          <div className="picker-list">
            {filtered.length === 0 && <div className="picker-empty">No matches</div>}
            {filtered.map(g => (
              <div key={g.label}>
                {g.label && <div className="picker-group">{g.label}</div>}
                {g.items.map(it => {
                  const idx = flat.indexOf(it);
                  return (
                    <button key={g.label + it.value} className={`picker-item ${idx === hi ? 'hi' : ''} ${it.value === value ? 'selected' : ''}`}
                      onMouseEnter={() => setHi(idx)} onClick={() => pick(it)}>
                      <span className="picker-item-main">
                        <span className="picker-item-label">{it.label}</span>
                        {it.sub && <span className="picker-item-sub">{it.sub}</span>}
                      </span>
                      {it.badge && <span className="picker-item-badge">{it.badge}</span>}
                      {it.value === value && <Check size={14} />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {footer && <div className="picker-footer" onClick={() => setOpen(false)}>{footer}</div>}
        </div>
      </Popover>
    </>
  );
}

export function Modal({ title, children, onClose, actions, width = 440 }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" style={{ width }} onMouseDown={e => e.stopPropagation()}>
        {title && <div className="modal-title">{title}</div>}
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}

// Lightweight toast system
let toastSink = null;
export function toast(msg, tone = 'default') { if (toastSink) toastSink({ id: Math.random(), msg, tone }); }
export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    toastSink = (t) => {
      setItems(xs => [...xs, t]);
      setTimeout(() => setItems(xs => xs.filter(x => x.id !== t.id)), 3200);
    };
    return () => { toastSink = null; };
  }, []);
  return createPortal(
    <div className="toasts">{items.map(t => <div key={t.id} className={`toast tone-${t.tone}`}>{t.msg}</div>)}</div>,
    document.body,
  );
}

export function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast('Copied to clipboard'), () => toast('Copy failed', 'danger'));
}

export function Resizer({ onResize, side = 'right' }) {
  const onDown = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const move = (ev) => onResize(side === 'right' ? ev.clientX - startX : startX - ev.clientX, false);
    const up = (ev) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing');
      onResize(side === 'right' ? ev.clientX - startX : startX - ev.clientX, true);
    };
    document.body.classList.add('resizing');
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return <div className={`resizer resizer-${side}`} onMouseDown={onDown} />;
}
