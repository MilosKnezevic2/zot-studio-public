// Media library of ONE project (or of the chats without a project): everything sent to zot or produced by it.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ImageOff, Copy, MessageSquare, FolderOpen, FileText, ChevronLeft, ChevronRight, Trash2, LoaderCircle } from 'lucide-react';
import '../mockup/media.css';
import { I, copyText } from '../mockup/ui.jsx';
import { bytes, fullTime } from '../lib/format.js';
import { api } from './api.js';
import { whenGroup } from './Sidebar.jsx';

const GROUPS = ['Today', 'Yesterday', 'This week', 'Older'];
// The same picture can be sent by the person and made by zot (same id, two files), and be in two chats.
const uidOf = (m) => `${m.file || m.id}|${m.chatKey || ''}`;
const FILTERS = [{ id: 'all', label: 'All' }, { id: 'image', label: 'Images' }, { id: 'file', label: 'Files' }];

export default function MediaLibrary({ project, chats, onOpenChat, onClose, toast }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [sort, setSort] = useState('new');
  const [openId, setOpenId] = useState(null);
  const alive = useRef(true);
  const pid = project ? project.id : null;
  const load = async () => {
    const r = await api('media:list', { projectId: pid });
    if (!alive.current) return;
    if (r.ok) { setItems(r.items || []); setError(''); } else { setItems([]); setError(r.error || 'Could not load media.'); }
  };
  useEffect(() => { alive.current = true; setItems(null); load(); return () => { alive.current = false; }; }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps

  const titleOf = useMemo(() => Object.fromEntries((chats || []).map(c => [c.key, c.title])), [chats]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (items || []).filter(m => (kind === 'all' || (kind === 'image' ? m.kind === 'image' : m.kind !== 'image')) && (!n || `${m.name} ${titleOf[m.chatKey] || ''}`.toLowerCase().includes(n)));
  }, [items, q, kind, titleOf]);
  const sections = useMemo(() => {
    if (sort === 'size') return list.length ? [{ title: 'Largest first', items: [...list].sort((a, b) => b.bytes - a.bytes) }] : [];
    return GROUPS.map(g => ({ title: g, items: list.filter(m => whenGroup(m.time) === g).sort((a, b) => String(b.time).localeCompare(String(a.time))) })).filter(s => s.items.length);
  }, [list, sort]);
  const flat = useMemo(() => sections.flatMap(s => s.items), [sections]);
  // The same picture can be in two chats of one project: an item is identified by its file and its chat together.
  const idx = openId ? flat.findIndex(m => uidOf(m) === openId) : -1;
  const cur = idx >= 0 ? flat[idx] : null;

  useEffect(() => {
    if (!cur) return undefined;
    const k = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpenId(null); }
      if (e.key === 'ArrowRight' && idx < flat.length - 1) setOpenId(uidOf(flat[idx + 1]));
      if (e.key === 'ArrowLeft' && idx > 0) setOpenId(uidOf(flat[idx - 1]));
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [cur, idx, flat]);

  const show = (m) => { if (m.chatKey && titleOf[m.chatKey] !== undefined) { setOpenId(null); onOpenChat(m.chatKey); onClose(); } else toast('The chat this came from no longer exists'); };
  const remove = async (m) => { const r = await api('media:remove', { id: m.id, file: m.file, chatKey: m.chatKey || null, projectId: pid }); setOpenId(null); toast(r.ok ? 'Removed from the library' : (r.error || 'Could not remove it')); load(); };
  const filtering = q || kind !== 'all';

  return (
    <div className="md-root">
      <header className="md-head">
        <div className="md-title">Media
          <span className="md-scope" title="Only files from chats of this project are shown">{project ? <><i style={{ background: `hsl(${project.hue ?? 200} 60% 52%)` }} />{project.name}</> : 'No project'}</span>
          <span className="md-count">{items === null ? '' : filtering ? `${list.length} of ${items.length}` : items.length}</span>
        </div>
        <label className="md-search"><Search size={14} aria-hidden="true" /><input className="md-input" type="search" placeholder="Search files or chats" aria-label="Search media" value={q} onChange={e => setQ(e.target.value)} /></label>
        <div className="md-seg" role="group" aria-label="Media type">{FILTERS.map(f => <button key={f.id} type="button" aria-pressed={kind === f.id} onClick={() => setKind(f.id)}>{f.label}</button>)}</div>
        <select className="md-select" aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}><option value="new">Newest</option><option value="size">Largest</option></select>
        <div className="md-spacer" />
        <button type="button" className="ibtn sm md-close" aria-label="Close media library" title="Close" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="md-body">
        {items === null ? <div className="md-empty"><I i={LoaderCircle} s={20} className="spin" /></div>
          : sections.length === 0 ? (
            <div className="md-empty">
              <div className="md-empty-ico"><ImageOff size={22} /></div>
              <div className="md-empty-title">{error || (items.length ? 'No media matches' : 'No media here yet')}</div>
              <div className="md-empty-sub">{items.length ? 'Try another search term or type.' : `Images and files you send in chats of ${project ? project.name : 'chats without a project'}, and screenshots zot makes, show up here.`}</div>
              {filtering && <button type="button" className="btn sm" onClick={() => { setQ(''); setKind('all'); }}>Clear filters</button>}
            </div>
          ) : sections.map(s => (
            <section className="md-group" key={s.title}>
              <h3 className="md-group-title">{s.title}<span>{s.items.length}</span></h3>
              <div className="md-grid">
                {s.items.map(m => (
                  <div key={uidOf(m)} className="md-card" role="button" tabIndex={0} onClick={() => setOpenId(uidOf(m))} onKeyDown={e => { if (e.key === 'Enter') setOpenId(uidOf(m)); }}>
                    <div className="md-thumb">
                      {m.kind === 'image' ? <img src={m.url} alt={m.name} loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} /> : <div className="md-file"><FileText size={34} strokeWidth={1.4} /></div>}
                      {m.from === 'zot' && <span className="md-badge">zot</span>}
                    </div>
                    <div className="md-name" title={m.name}>{m.name}</div>
                    <div className="md-meta">{titleOf[m.chatKey] || 'Chat'} · {bytes(m.bytes)}</div>
                  </div>
                ))}
              </div>
            </section>
          ))}
      </div>
      {cur && (
        <div className="md-lb" role="dialog" aria-modal="true" aria-label={cur.name}>
          <div className="md-stage" onClick={e => { if (e.target === e.currentTarget) setOpenId(null); }}>
            <div className="md-lb-top"><span>{idx + 1} / {flat.length}</span><span className="md-lb-hint">← → to browse · Esc to close</span></div>
            {cur.kind === 'image' ? <img className="md-lb-pic" src={cur.url} alt={cur.name} /> : <div className="md-lb-img doc"><FileText size={64} strokeWidth={1.2} /></div>}
            <button type="button" className="md-nav prev" aria-label="Previous" disabled={idx <= 0} onClick={() => setOpenId(uidOf(flat[idx - 1]))}><ChevronLeft size={20} /></button>
            <button type="button" className="md-nav next" aria-label="Next" disabled={idx >= flat.length - 1} onClick={() => setOpenId(uidOf(flat[idx + 1]))}><ChevronRight size={20} /></button>
          </div>
          <aside className="md-side">
            <div className="md-side-head"><div className="md-side-name">{cur.name}</div><button type="button" className="ibtn sm" aria-label="Close preview" title="Close (Esc)" onClick={() => setOpenId(null)}><X size={16} /></button></div>
            <dl className="md-info">
              <dt>Size</dt><dd className="md-num">{bytes(cur.bytes)}</dd>
              <dt>Added</dt><dd>{fullTime(cur.time)}</dd>
              <dt>From</dt><dd>{cur.from === 'zot' ? <><span className="md-badge inline">zot</span> made by zot</> : 'Sent by you'}</dd>
              <dt>Chat</dt><dd>{titleOf[cur.chatKey] !== undefined ? <button type="button" className="md-link" onClick={() => show(cur)}>{titleOf[cur.chatKey]}</button> : <span className="md-muted">deleted chat</span>}</dd>
            </dl>
            <div className="md-side-actions">
              <button type="button" className="btn primary" onClick={() => show(cur)}><MessageSquare size={14} /> Show in chat</button>
              <button type="button" className="btn" onClick={() => copyText(cur.file, 'File path copied')}><Copy size={14} /> Copy path</button>
              <button type="button" className="btn" onClick={() => api('shell:showItem', { path: cur.file })}><FolderOpen size={14} /> Show in folder</button>
              <button type="button" className="btn ghost" onClick={() => remove(cur)}><Trash2 size={14} /> Remove</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
