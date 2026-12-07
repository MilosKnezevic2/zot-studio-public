import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, MessageSquare, CornerDownLeft } from 'lucide-react';
import { sessionTitle, relTime, baseName } from '../lib/format.js';

function score(text, q) {
  const t = text.toLowerCase();
  if (!q) return 1;
  const i = t.indexOf(q);
  if (i >= 0) return 100 - Math.min(i, 50) + (i === 0 ? 20 : 0);
  // subsequence match
  let j = 0;
  for (let k = 0; k < t.length && j < q.length; k++) if (t[k] === q[j]) j++;
  return j === q.length ? 10 : 0;
}

export default function Palette({ commands, sessions, titles, onOpenSession, onClose }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  useEffect(() => { inputRef.current && inputRef.current.focus(); }, []);

  const items = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const cmd = commands.map(c => ({ ...c, kind: 'command', s: score(c.label + ' ' + (c.keywords || ''), ql) })).filter(c => c.s > 0);
    const ses = sessions.filter(s => !s.empty).slice(0, ql ? 2000 : 8).map(s => {
      const title = sessionTitle(s, titles);
      return { id: s.path, kind: 'session', label: title, sub: `${baseName(s.cwd)} · ${relTime(s.updated)}`, s: score(`${title} ${s.cwd} ${s.alias}`, ql) * 0.9, session: s };
    }).filter(x => x.s > 0);
    cmd.sort((a, b) => b.s - a.s);
    ses.sort((a, b) => b.s - a.s);
    return [
      ...(cmd.length ? [{ header: 'Commands' }, ...cmd.slice(0, 12)] : []),
      ...(ses.length ? [{ header: ql ? 'Chats' : 'Recent chats' }, ...ses.slice(0, 30)] : []),
    ];
  }, [q, commands, sessions, titles]);
  const selectable = items.filter(i => !i.header);

  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => {
    const el = listRef.current && listRef.current.querySelector('.pal-item.hi');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  const run = (it) => {
    onClose();
    if (it.kind === 'session') onOpenSession(it.session);
    else it.run();
  };

  return createPortal(
    <div className="modal-backdrop pal-backdrop" onMouseDown={onClose}>
      <div className="palette" onMouseDown={e => e.stopPropagation()}>
        <div className="pal-input">
          <Search size={16} />
          <input ref={inputRef} value={q} placeholder="Type a command or search chats…" onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(selectable.length - 1, h + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
              else if (e.key === 'Enter' && selectable[hi]) { e.preventDefault(); run(selectable[hi]); }
            }} />
        </div>
        <div className="pal-list" ref={listRef}>
          {selectable.length === 0 && <div className="pal-empty">Nothing found</div>}
          {items.map((it, i) => {
            if (it.header) return <div key={'h' + i} className="pal-header">{it.header}</div>;
            const idx = selectable.indexOf(it);
            const Icon = it.icon || MessageSquare;
            return (
              <button key={it.kind + it.id} className={`pal-item ${idx === hi ? 'hi' : ''}`} onMouseEnter={() => setHi(idx)} onClick={() => run(it)}>
                <Icon size={15} />
                <span className="pal-label">{it.label}</span>
                {it.sub && <span className="pal-sub">{it.sub}</span>}
                {it.hint && <span className="pal-hint">{it.hint}</span>}
                {idx === hi && <CornerDownLeft size={13} className="pal-enter" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
