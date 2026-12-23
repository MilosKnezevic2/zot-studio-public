// The command palette (Ctrl K): chats, text inside chats, projects and actions.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileDiff, Monitor, GitBranch, Search, SquarePen, Images, MonitorSmartphone, LoaderCircle, FolderPlus,
  Terminal, Settings as SettingsIcon, KeyRound, Moon, MessageSquare, Play, AppWindow,
} from 'lucide-react';
import { I, Kbd } from '../ui/ui.jsx';
import { api } from './api.js';

export default function Palette({ chats, projects, onClose, run, hasWeb, hasProject }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [hits, setHits] = useState([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 3) { setHits([]); setSearching(false); return undefined; }
    let on2 = true;
    setSearching(true);
    const t = setTimeout(async () => { const r = await api('chats:search', { query: s }); if (on2) { setHits(r.ok ? r.hits || [] : []); setSearching(false); } }, 350);
    return () => { on2 = false; clearTimeout(t); };
  }, [q]);
  const items = useMemo(() => {
    const n = q.trim().toLowerCase();
    const acts = [
      { g: 'Actions', i: SquarePen, l: 'New chat', h: 'Ctrl N', a: 'new' },
      { g: 'Actions', i: FolderPlus, l: 'New project', a: 'newproject' },
      ...(hasProject ? [{ g: 'Actions', i: FileDiff, l: 'Show changes', a: 'changes' }, { g: 'Actions', i: GitBranch, l: 'Git and GitHub', a: 'git' }] : []),
      ...(hasWeb ? [{ g: 'Actions', i: Monitor, l: 'Open preview', a: 'preview' }, { g: 'Actions', i: MonitorSmartphone, l: 'All device sizes', a: 'board' }, { g: 'Actions', i: AppWindow, l: 'Open Preview Lab window', a: 'lab' }] : []),
      { g: 'Actions', i: MonitorSmartphone, l: 'Choose my devices', a: 'devices' },
      { g: 'Actions', i: Images, l: 'Media of this project', a: 'media' },
      { g: 'Actions', i: Terminal, l: 'Open a terminal here', a: 'terminal' },
      { g: 'Actions', i: KeyRound, l: 'Sign in to Claude, ChatGPT or another provider', a: 'login' },
      { g: 'Actions', i: Moon, l: 'Change theme', a: 'theme' },
      { g: 'Actions', i: SettingsIcon, l: 'Settings: skills, MCP, tools, safety', a: 'settings' },
    ].filter(x => !n || x.l.toLowerCase().includes(n));
    const projs = projects.filter(p => !p.archived && (!n || p.name.toLowerCase().includes(n))).slice(0, 8).map(p => ({ g: 'Projects', i: Play, l: `New chat in ${p.name}`, a: 'proj:' + p.id }));
    const nameOf = (id) => (projects.find(p => p.id === id) || {}).name || 'No project';
    const byTitle = chats.filter(c => !n || c.title.toLowerCase().includes(n)).slice(0, n ? 30 : 12).map(c => ({ g: 'Chats', i: MessageSquare, l: c.title, sub: nameOf(c.projectId), a: 'chat:' + c.key }));
    const seen = new Set(byTitle.map(x => x.a));
    const inText = hits.filter(h => !seen.has('chat:' + h.key)).map(h => { const c = chats.find(x => x.key === h.key); return c ? { g: 'Found inside chats', i: Search, l: c.title, sub: h.snippet, a: 'chat:' + c.key } : null; }).filter(Boolean);
    return [...acts, ...projs, ...byTitle, ...inText];
  }, [q, chats, projects, hits, hasWeb, hasProject]);
  useEffect(() => setHi(0), [q]);
  const box = useRef(null);
  // Tab stays inside the palette while it is open.
  const trap = (e) => {
    if (e.key !== 'Tab' || !box.current) return;
    const f = [...box.current.querySelectorAll('input, button:not([disabled])')];
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    const next = e.shiftKey ? (i <= 0 ? f[f.length - 1] : f[i - 1]) : (i < 0 || i === f.length - 1 ? f[0] : f[i + 1]);
    e.preventDefault();
    next.focus();
  };
  let last = null;
  return createPortal(
    <div className="scrim" onMouseDown={onClose}>
      <div ref={box} className="palette" role="dialog" aria-modal="true" aria-label="Search chats, projects and actions" onMouseDown={e => e.stopPropagation()}
        onKeyDown={(e) => { trap(e); if (e.key === 'Escape' && e.target.tagName !== 'INPUT') { e.stopPropagation(); onClose(); } }}>
        <div className="pal-in"><I i={searching ? LoaderCircle : Search} s={17} className={`muted ${searching ? 'spin' : ''}`} />
          <input autoFocus aria-label="Search chats, their text, projects and actions" placeholder="Search chats, their text, projects and actions…" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(items.length - 1, h + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
              if (e.key === 'Enter' && items[hi]) { run(items[hi].a); onClose(); }
            }} />
          <Kbd>Esc</Kbd>
        </div>
        <div className="pal-list">
          {items.length === 0 && <div className="pal-empty">{searching ? 'Searching inside chats…' : 'No results'}</div>}
          {items.map((x, i) => {
            const head = x.g !== last ? <div className="pal-g">{x.g}</div> : null;
            last = x.g;
            return (
              <React.Fragment key={x.a + x.g}>
                {head}
                <button className={`pal-i ${i === hi ? 'hi' : ''}`} onMouseEnter={() => setHi(i)} onClick={() => { run(x.a); onClose(); }}>
                  <I i={x.i} s={15} /><span className="pal-l">{x.l}</span>{x.sub && <span className="pal-sub">{x.sub}</span>}{x.h && <Kbd>{x.h}</Kbd>}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
