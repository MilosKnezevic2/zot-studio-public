import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquarePlus, Search, Pin, PinOff, Pencil, Trash2, FolderOpen, SquareTerminal, Download, X, Folder, ChevronRight, RefreshCw,
  Bot, CircleDot, LayoutList, FolderTree,
} from 'lucide-react';
import { relTime, dateGroup, sessionTitle, baseName, money, modelLabel, hashHue, compact } from '../lib/format.js';
import { Popover, Menu, Spinner, IconButton, Badge } from './ui.jsx';

function SessionRow({ s, title, active, running, pinned, onOpen, onOpenPermanent, onMenu, hit }) {
  return (
    <div className={`srow ${active ? 'active' : ''}`} onClick={() => onOpen(s)} onDoubleClick={() => onOpenPermanent(s)}
      onContextMenu={e => { e.preventDefault(); onMenu(e, s); }} title={`${title}\n${s.cwd}`}>
      <div className="srow-dot" style={{ '--hue': hashHue(s.cwd) }}>{running ? <span className="pulse" /> : null}</div>
      <div className="srow-main">
        <div className="srow-title">{pinned && <Pin size={11} className="pin-ic" />}{title}</div>
        <div className="srow-meta">
          <span className="srow-project">{s.project || baseName(s.cwd)}</span>
          <span>·</span>
          <span>{relTime(s.updated)}</span>
          {s.cost > 0 && <><span>·</span><span>{money(s.cost)}</span></>}
        </div>
        {hit && <div className="srow-hit">{hit.snippet}</div>}
      </div>
      <button className="srow-more" onClick={e => { e.stopPropagation(); onMenu(e, s); }}>⋯</button>
    </div>
  );
}

export default function Sidebar({ sessions, loading, titles, pinned, activePath, runningPaths, onOpen, onOpenPermanent, onNew, onRename, onDelete, onTogglePin, onRefresh, onTerminal, onExport, agentsCount, runningAgents }) {
  const [q, setQ] = useState('');
  const [deep, setDeep] = useState(null); // { q, hits: Map }
  const [searching, setSearching] = useState(false);
  const [mode, setMode] = useState(() => localStorage.getItem('sidebarMode') || 'date');
  const [project, setProject] = useState('');
  const [menu, setMenu] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const searchRef = useRef(null);

  useEffect(() => { localStorage.setItem('sidebarMode', mode); }, [mode]);
  useEffect(() => {
    const f = () => { searchRef.current && searchRef.current.focus(); };
    window.addEventListener('zot:focus-search', f);
    return () => window.removeEventListener('zot:focus-search', f);
  }, []);

  // Full-text search across session files (debounced)
  useEffect(() => {
    const query = q.trim();
    if (query.length < 3) { setDeep(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearching(true);
      const hits = await window.zot.searchSessions(query);
      if (!cancelled) { setDeep({ q: query, hits: new Map(hits.map(h => [h.path, h])) }); setSearching(false); }
    }, 450);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q]);

  const projects = useMemo(() => {
    const m = new Map();
    for (const s of sessions) {
      const k = s.cwd || '';
      const p = m.get(k) || { cwd: k, count: 0, updated: s.updated };
      p.count++;
      m.set(k, p);
    }
    return [...m.values()].sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  }, [sessions]);

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return sessions.filter(s => {
      if (s.empty && !runningPaths.has(s.path)) return false;
      if (project && s.cwd !== project) return false;
      if (!ql) return true;
      const meta = `${sessionTitle(s, titles)} ${s.cwd} ${s.alias} ${s.model}`.toLowerCase();
      if (meta.includes(ql)) return true;
      return deep && deep.hits.has(s.path);
    });
  }, [sessions, q, deep, project, titles, runningPaths]);

  const groups = useMemo(() => {
    const pins = filtered.filter(s => pinned[s.path]);
    const rest = filtered.filter(s => !pinned[s.path]);
    const out = [];
    if (pins.length) out.push({ key: 'Pinned', items: pins });
    const by = new Map();
    for (const s of rest) {
      const k = mode === 'project' ? (s.cwd || 'Unknown folder') : dateGroup(s.updated);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(s);
    }
    for (const [k, items] of by) out.push({ key: k, items, isProject: mode === 'project' });
    return out;
  }, [filtered, pinned, mode]);

  const openMenu = (e, s) => setMenu({ anchor: e.currentTarget, s, x: e.clientX, y: e.clientY });

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <button className="new-chat" onClick={onNew}><MessageSquarePlus size={16} /> New chat <span className="kbd-hint">Ctrl N</span></button>
        <div className="search">
          <Search size={14} />
          <input ref={searchRef} placeholder="Search chats…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Escape' && setQ('')} />
          {searching ? <Spinner size={12} /> : q && <button className="mini-btn" onClick={() => setQ('')}><X size={12} /></button>}
        </div>
        <div className="sidebar-filters">
          <select className="select-mini" value={project} onChange={e => setProject(e.target.value)} title="Filter by folder">
            <option value="">All folders</option>
            {projects.map(p => <option key={p.cwd} value={p.cwd}>{baseName(p.cwd) || p.cwd} ({p.count})</option>)}
          </select>
          <div className="seg">
            <button className={mode === 'date' ? 'on' : ''} title="Group by date" onClick={() => setMode('date')}><LayoutList size={13} /></button>
            <button className={mode === 'project' ? 'on' : ''} title="Group by folder" onClick={() => setMode('project')}><FolderTree size={13} /></button>
          </div>
          <IconButton icon={RefreshCw} title="Refresh" size={13} onClick={onRefresh} className={loading ? 'spin' : ''} />
        </div>
      </div>

      <div className="sidebar-list">
        {loading && sessions.length === 0 && <div className="sidebar-empty"><Spinner /> Indexing sessions…</div>}
        {!loading && filtered.length === 0 && <div className="sidebar-empty">{q ? 'No chats match your search' : 'No chats yet'}</div>}
        {groups.map(g => {
          const isCol = collapsed[g.key];
          return (
            <div key={g.key} className="sgroup">
              <button className="sgroup-head" onClick={() => setCollapsed(c => ({ ...c, [g.key]: !c[g.key] }))} title={g.key}>
                <ChevronRight size={12} className={`caret ${isCol ? '' : 'rot'}`} />
                {g.isProject && <Folder size={12} />}
                <span className="sgroup-label">{g.isProject ? baseName(g.key) : g.key}</span>
                <span className="sgroup-count">{g.items.length}</span>
              </button>
              {!isCol && g.items.map(s => (
                <SessionRow key={s.path} s={s} title={sessionTitle(s, titles)} active={s.path === activePath}
                  running={runningPaths.has(s.path)} pinned={!!pinned[s.path]} onOpen={onOpen} onOpenPermanent={onOpenPermanent}
                  onMenu={openMenu} hit={deep && deep.hits.get(s.path)} />
              ))}
            </div>
          );
        })}
      </div>

      <div className="sidebar-foot">
        <div className="foot-stat"><CircleDot size={12} className={runningPaths.size ? 'live' : ''} /> {runningPaths.size} running</div>
        <div className="foot-stat"><Bot size={12} /> {runningAgents}/{agentsCount} agents</div>
        <div className="foot-stat">{compact(sessions.length)} chats</div>
      </div>

      {menu && (
        <Popover anchor={menu.anchor} open onClose={() => setMenu(null)}>
          <Menu onClose={() => setMenu(null)} items={[
            { label: 'Open in new tab', icon: MessageSquarePlus, onClick: () => onOpenPermanent(menu.s) },
            { label: pinned[menu.s.path] ? 'Unpin' : 'Pin to top', icon: pinned[menu.s.path] ? PinOff : Pin, onClick: () => onTogglePin(menu.s) },
            { label: 'Rename', icon: Pencil, onClick: () => onRename(menu.s) },
            '-',
            { label: 'Continue in terminal', icon: SquareTerminal, onClick: () => onTerminal(menu.s) },
            { label: 'Export as Markdown', icon: Download, onClick: () => onExport(menu.s) },
            { label: 'Open folder', icon: Folder, onClick: () => window.zot.openPath(menu.s.cwd) },
            { label: 'Reveal session file', icon: FolderOpen, onClick: () => window.zot.showItem(menu.s.path) },
            '-',
            { label: 'Move to trash', icon: Trash2, danger: true, onClick: () => onDelete(menu.s), disabled: runningPaths.has(menu.s.path) },
          ]} />
        </Popover>
      )}
    </aside>
  );
}

export function SessionInfoLine({ s }) {
  return (
    <span className="muted">
      {modelLabel(s.model)} · {relTime(s.updated)} {s.cost ? `· ${money(s.cost)}` : ''}
    </span>
  );
}

export { Badge };
