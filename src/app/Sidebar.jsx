// Left column: projects with their chat trees, a by-date view, the archive, and the footer buttons.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight, Plus, Search, SquarePen, FolderPlus, Archive, ArchiveRestore, Trash2, MoreHorizontal, LoaderCircle, Images, Settings, Sun, Moon,
  PanelLeft, FolderOpen, Pencil, CornerDownRight, Layers, CalendarDays, Inbox, Pin, PinOff, TriangleAlert, Github, RefreshCw,
  Columns2,
} from 'lucide-react';
import { I, Pop, MenuItem, Kbd, Modal, ZMark } from '../ui/ui.jsx';
import { api } from './api.js';

const GROUPS = ['Today', 'Yesterday', 'This week', 'Older'];
export function whenGroup(iso) {
  const t = Date.parse(iso);
  if (!t) return 'Older';
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= start) return 'Today';
  if (t >= start - 86400000) return 'Yesterday';
  if (t >= start - 6 * 86400000) return 'This week';
  return 'Older';
}
export function shortWhen(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const d = new Date(t), g = whenGroup(iso);
  if (g === 'Today' || g === 'Yesterday') return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (g === 'This week') return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : '2-digit' });
}

function ChatNode({ c, depth, kids, chatKey, onChat, open, setOpen, onMenu, showProject, projects, running, paused, renaming, onRename }) {
  const list = kids[c.key] || [];
  const isOpen = open[c.key] !== false;
  const proj = showProject && c.projectId ? projects.find(p => p.id === c.projectId) : null;
  const busy = running.has(c.key);
  // Its unread dot lands once when the chat finished while this list was on screen (motion.css zc-land). The row is keyed
  // by the chat's cid, so a new chat keeps this state when its key changes at the end of its first run; after landing the
  // dot drops the class, so a row that moves (the list re-sorts) does not land again.
  const [seen, setSeen] = useState(busy);
  if (busy && !seen) setSeen(true);
  else if (seen && !busy && c.key === chatKey) setSeen(false);
  return (
    <>
      <div className={`node ${c.key === chatKey ? 'on' : ''} ${c.unread ? 'unread' : ''}`} style={{ '--d': Math.min(depth, 6) }} title={c.title}
        onClick={(e) => onChat(c.key, e)} onContextMenu={e => { e.preventDefault(); onMenu(e, c); }}>
        <span className="node-tw" onClick={e => { if (list.length) { e.stopPropagation(); setOpen(o => ({ ...o, [c.key]: !isOpen })); } }}>
          {list.length ? <I i={ChevronRight} s={12} className={`tw ${isOpen ? 'rot' : ''}`} /> : depth > 0 ? <span className="tw-line" /> : null}
        </span>
        {renaming === c.key
          ? <RenameInput initial={c.title} onDone={(v) => onRename(c, v)} />
          : <span className="node-t">{c.pinned && <I i={Pin} s={11} className="muted" style={{ marginRight: 5, verticalAlign: -1 }} />}{c.title}</span>}
        {proj && <span className="node-proj" style={{ '--h': proj.hue }}>{proj.name}</span>}
        <span className="node-st">{busy ? <ZMark s={13} still={c.key === chatKey} paused={!!paused && paused.has(c.key)} /> : c.unread ? <span className={`dot-unread${seen ? ' landed' : ''}`} onAnimationEnd={() => setSeen(false)} /> : null}</span>
        <span className="node-time">{shortWhen(c.updated)}</span>
        <button className="node-more" title="More" onClick={e => { e.stopPropagation(); onMenu(e, c); }}><I i={MoreHorizontal} s={14} /></button>
      </div>
      {isOpen && list.map(k => <ChatNode key={k.cid || k.key} c={k} depth={depth + 1} kids={kids} chatKey={chatKey} onChat={onChat} open={open} setOpen={setOpen} onMenu={onMenu} showProject={showProject} projects={projects} running={running} paused={paused} renaming={renaming} onRename={onRename} />)}
    </>
  );
}
function RenameInput({ initial, onDone }) {
  const [v, setV] = useState(initial);
  const ref = useRef(null);
  const done = useRef(false);
  useEffect(() => { if (ref.current) { ref.current.focus(); ref.current.select(); } }, []);
  const finish = (val) => { if (done.current) return; done.current = true; onDone(val); };
  return <input ref={ref} className="input" style={{ height: 24, flex: 1, minWidth: 0, fontSize: 13 }} value={v} maxLength={120} onClick={e => e.stopPropagation()} onChange={e => setV(e.target.value)}
    onBlur={() => finish(v)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') finish(v); if (e.key === 'Escape') finish(null); }} />;
}

export default function Sidebar({ projects, chats, loading, projectId, setProjectId, chatKey, onChat, onSplitChat, onSplitProject, onNew, onNewSub, onNewProject, onPalette, onCollapse, running, runs, onRunning, theme, onTheme, onMedia, mediaCount, mediaScope, onSettings, toast, refresh, onSetupRepo }) {
  // Runs that are paused (run:list): their marks turn amber and stand still. Both keys: a new chat is listed as new:... during its first run.
  const paused = useMemo(() => new Set((runs || []).filter(r => r.paused).flatMap(r => [r.sessionPath, r.chatKey].filter(Boolean))), [runs]);
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('zs.sideMode') === 'date' ? 'date' : 'project'; } catch { return 'project'; } });
  const [open, setOpen] = useState({});
  const [projOpen, setProjOpen] = useState({});
  const [menu, setMenu] = useState(null);
  const [showArchive, setShowArchive] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [renamingProj, setRenamingProj] = useState(null);
  const [busy, setBusy] = useState(false);
  const [trashChats, setTrashChats] = useState(false);
  const setM = (m) => { setMode(m); try { localStorage.setItem('zs.sideMode', m); } catch { /* storage blocked */ } };

  // A chat that was open in this window is also handed in from the window's own memory (no `started`: it did not come
  // from the list on disk). That is right for a chat whose first answer is still coming, but a chat that was deleted
  // (here, in the terminal, with its project) must not stay behind as a row that leads nowhere.
  const [gone, setGone] = useState(() => new Set());
  const missing = useRef(new Map());
  const [tickN, tick] = useState(0);
  const shownChats = useMemo(() => {
    const now = Date.now(), seen = new Set();
    const out = chats.filter(c => {
      if (gone.has(c.key)) return false;
      const ghost = c.started === undefined && !!c.path && !running.has(c.key);
      if (!ghost) return true;
      seen.add(c.key);
      if (!missing.current.has(c.key)) missing.current.set(c.key, now);
      return now - missing.current.get(c.key) < 2500;
    });
    for (const k of [...missing.current.keys()]) if (!seen.has(k)) missing.current.delete(k);
    return out;
  }, [chats, gone, running, tickN]);
  // Looks again once the grace time of the oldest waiting row is over.
  useEffect(() => {
    if (!missing.current.size) return undefined;
    const oldest = Math.min(...missing.current.values());
    const t = setTimeout(() => tick(n => n + 1), Math.max(50, oldest + 2550 - Date.now()));
    return () => clearTimeout(t);
  }, [shownChats]);
  useEffect(() => { if (gone.size && ![...gone].some(k => chats.some(c => c.key === k))) setGone(new Set()); }, [chats, gone]);

  const active = projects.filter(p => !p.archived);
  const archived = projects.filter(p => p.archived);
  const archivedIds = new Set(archived.map(p => p.id));
  const sorted = useMemo(() => [...shownChats].sort((a, b) => (b.pinned - a.pinned) || String(b.updated).localeCompare(String(a.updated))), [shownChats]);
  const kids = useMemo(() => { const m = {}; for (const c of sorted) if (c.parent) (m[c.parent] = m[c.parent] || []).push(c); return m; }, [sorted]);
  const roots = (list) => list.filter(c => !c.parent);
  const tree = (key) => (kids[key] || []).flatMap(k => [k.key, ...tree(k.key)]);
  // Deleting says exactly what goes: the names of the chats, not only how many.
  const titleOf = (k) => (chats.find(c => c.key === k) || {}).title || 'Chat';
  const nameList = (keys) => (
    <ul className="confirm-list" style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 150, overflowY: 'auto', overflowWrap: 'anywhere' }}>
      {keys.slice(0, 12).map(k => <li key={k}>{titleOf(k)}</li>)}
      {keys.length > 12 && <li className="muted">and {keys.length - 12} more</li>}
    </ul>
  );
  const runCount = running.size;

  const archive = async (p, v) => { const r = await api('projects:update', { id: p.id, patch: { archived: v } }); if (r.ok) { toast(v ? `${p.name} archived. It is under Archive.` : `${p.name} restored`); if (v && projectId === p.id) setProjectId((active.find(x => x.id !== p.id) || {}).id || null); refresh(); } else toast(r.error); };
  const renameChat = async (c, v) => { setRenaming(null); if (v === null || v.trim() === c.title) return; const r = await api('chats:setMeta', { key: c.key, patch: { title: v.trim() } }); if (!r.ok) toast(r.error); refresh(); };
  const renameProj = async (p, v) => { setRenamingProj(null); if (v === null || !v.trim() || v.trim() === p.name) return; const r = await api('projects:update', { id: p.id, patch: { name: v.trim() } }); if (!r.ok) toast(r.error); refresh(); };
  const doDelete = async () => {
    if (busy || !confirm) return;
    setBusy(true);
    let r, keys = [];
    if (confirm.kind === 'project') { if (trashChats) keys = chats.filter(c => c.projectId === confirm.item.id).map(c => c.key); r = await api('projects:remove', { id: confirm.item.id, trashChats }); }
    else if (!confirm.item.path) r = { ok: false, error: 'This chat is not saved yet. Wait for the first answer, or stop it.' };
    else { keys = [confirm.item.key, ...tree(confirm.item.key)]; r = await api('chats:remove', { keys }); }
    setBusy(false);
    if (!r.ok) { toast(r.error || 'Could not delete'); return; }
    if (keys.length && !r.failed) setGone(g => new Set([...g, ...keys]));
    toast(confirm.kind === 'project' ? (r.message ? `${confirm.item.name} removed. ${r.message}` : `${confirm.item.name} removed from Studio`) : r.message || 'Chat deleted');
    setConfirm(null); setTrashChats(false);
    refresh();
  };

  const node = (c, showProject) => <ChatNode key={c.cid || c.key} c={c} depth={0} kids={kids} chatKey={chatKey} onChat={onChat} open={open} setOpen={setOpen} onMenu={(e, x) => setMenu({ el: e.currentTarget, kind: 'chat', item: x })} showProject={showProject} projects={projects} running={running} paused={paused} renaming={renaming} onRename={renameChat} />;

  return (
    <aside className="side">
      <div className="side-top drag">
        <div className="brand nodrag"><span className="brand-mark">z</span><span className="brand-t">studio</span></div>
        <div className="grow" />
        <button className="ibtn sm nodrag" title="Hide sidebar (Ctrl B)" onClick={onCollapse}><I i={PanelLeft} s={16} /></button>
      </div>
      <div className="side-actions">
        <button className="cta" onClick={() => onNew(projectId)}><I i={SquarePen} s={15} /> New chat <Kbd>Ctrl N</Kbd></button>
        <div className="side-row2">
          <button className="side-btn" onClick={onPalette}><I i={Search} s={14} /> Search <Kbd>Ctrl K</Kbd></button>
          <button className="side-btn icon" onClick={onNewProject} title="New project"><I i={FolderPlus} s={15} /></button>
        </div>
      </div>
      <div className="side-mode">
        <div className="seg xs full">
          <button className={mode === 'project' ? 'on' : ''} onClick={() => setM('project')}><I i={Layers} s={12} /> Projects</button>
          <button className={mode === 'date' ? 'on' : ''} onClick={() => setM('date')}><I i={CalendarDays} s={12} /> Recent</button>
        </div>
      </div>

      <div className="side-list">
        {loading && !chats.length && !projects.length && <div className="pempty"><I i={LoaderCircle} s={12} className="spin" /> Loading your chats…</div>}
        {mode === 'project' ? (
          <>
            {active.map(p => {
              const mine = sorted.filter(c => c.projectId === p.id);
              const list = roots(mine);
              const isOpen = projOpen[p.id] ?? p.id === projectId;
              const anyRun = mine.some(c => running.has(c.key));
              return (
                <div key={p.id} className={`pgroup ${p.id === projectId ? 'cur' : ''}`}>
                  <div className="phead" onClick={() => { setProjOpen(o => ({ ...o, [p.id]: !isOpen })); setProjectId(p.id); }} title={p.path}>
                    <I i={ChevronRight} s={12} className={`tw ${isOpen ? 'rot' : ''}`} />
                    <span className="pmark" style={{ '--h': p.hue }}>{(p.name || '?')[0].toUpperCase()}</span>
                    {renamingProj === p.id ? <RenameInput initial={p.name} onDone={(v) => renameProj(p, v)} /> : <span className="pname">{p.name}</span>}
                    {p.missing && <I i={TriangleAlert} s={12} className="warn-t" />}
                    {anyRun && <ZMark s={12} still={isOpen} paused={mine.every(c => !running.has(c.key) || paused.has(c.key))} />}
                    <span className="pcount">{mine.length}</span>
                    <button className="node-more" onClick={(e) => { e.stopPropagation(); setProjectId(p.id); onNew(p.id); }} title="New chat in this project"><I i={Plus} s={14} /></button>
                    <button className="node-more" title="More" onClick={(e) => { e.stopPropagation(); setMenu({ el: e.currentTarget, kind: 'project', item: p }); }}><I i={MoreHorizontal} s={14} /></button>
                  </div>
                  {isOpen && (
                    <div className="pbody">
                      {p.missing && <div className="pempty" style={{ color: 'var(--warn)' }}>The folder was moved or deleted.</div>}
                      {list.length === 0 && !p.missing && <div className="pempty">No chats yet</div>}
                      {list.slice(0, 200).map(c => node(c, false))}
                      {list.length > 200 && <div className="pempty">{list.length - 200} older chats. Use search to find them.</div>}
                    </div>
                  )}
                </div>
              );
            })}
            {(() => {
              const loose = roots(sorted.filter(c => !c.projectId));
              const isOpen = projOpen.loose !== false;
              return (
                <div className="pgroup">
                  <div className="phead" onClick={() => setProjOpen(o => ({ ...o, loose: !isOpen }))}>
                    <I i={ChevronRight} s={12} className={`tw ${isOpen ? 'rot' : ''}`} />
                    <span className="pmark loose"><I i={Inbox} s={11} /></span>
                    <span className="pname">No project</span>
                    <span className="pcount">{loose.length}</span>
                    <button className="node-more" onClick={(e) => { e.stopPropagation(); onNew(null); }} title="Quick chat without a folder"><I i={Plus} s={14} /></button>
                  </div>
                  {isOpen && <div className="pbody">{loose.slice(0, 200).map(c => node(c, false))}{loose.length === 0 && <div className="pempty">Quick questions without a folder go here</div>}</div>}
                </div>
              );
            })()}
            {!loading && !active.length && <button className="side-btn" style={{ margin: '10px 6px', height: 34 }} onClick={onNewProject}><I i={FolderPlus} s={14} /> Add your first project</button>}
          </>
        ) : (
          GROUPS.map(g => {
            const list = sorted.filter(c => !c.parent && !archivedIds.has(c.projectId) && whenGroup(c.updated) === g);
            if (!list.length) return null;
            return <div key={g} className="dgroup"><div className="dhead">{g}</div>{list.slice(0, 300).map(c => node(c, true))}</div>;
          })
        )}

        <button className="archive-toggle" onClick={() => setShowArchive(v => !v)}>
          <I i={Archive} s={13} /> Archive <span className="pcount">{archived.length}</span>
          <I i={ChevronRight} s={12} className={`tw ${showArchive ? 'rot' : ''}`} />
        </button>
        {showArchive && (
          <div className="archive">
            {archived.length === 0 && <div className="pempty">Nothing archived</div>}
            {archived.map(p => (
              <div key={p.id} className="arow">
                <span className="pmark sm" style={{ '--h': p.hue }}>{(p.name || '?')[0].toUpperCase()}</span>
                <span className="arow-main"><span className="ellipsis">{p.name}</span><span className="muted small">{chats.filter(c => c.projectId === p.id).length} chats</span></span>
                <button className="ibtn xs" title="Restore" onClick={() => archive(p, false)}><I i={ArchiveRestore} s={14} /></button>
                <button className="ibtn xs danger" title="Delete" onClick={() => setConfirm({ kind: 'project', item: p })}><I i={Trash2} s={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="side-foot">
        <button className={`run-pill ${runCount ? '' : 'idle'}`} onClick={onRunning}>
          {runCount ? <ZMark s={13} still /> : <span className="dot-idle" />} {runCount ? `${runCount} running` : 'Idle'}
        </button>
        <div className="grow" />
        <button className="ibtn sm media-btn" title={`Media of ${mediaScope} · ${mediaCount} file${mediaCount === 1 ? '' : 's'}`} onClick={onMedia}><I i={Images} s={16} />{mediaCount > 0 && <span className="media-n">{mediaCount > 99 ? '99+' : mediaCount}</span>}</button>
        <button className="ibtn sm" title="Switch between dark and light" onClick={onTheme}><I i={theme === 'dark' ? Sun : Moon} s={16} /></button>
        <button className="ibtn sm" title="Settings" onClick={onSettings}><I i={Settings} s={16} /></button>
      </div>

      {menu && menu.kind === 'chat' && (
        <Pop anchor={menu.el} onClose={() => setMenu(null)} width={260}>
          <MenuItem icon={CornerDownRight} label="New sub-chat" sub="Starts with everything this chat knows" onClick={() => { setMenu(null); onNewSub(menu.item); }} />
          <MenuItem icon={Columns2} label="Open in split view" onClick={() => { const it = menu.item; setMenu(null); onSplitChat(it.key); }} />
          <MenuItem icon={Pencil} label="Rename" onClick={() => { setRenaming(menu.item.key); setMenu(null); }} />
          <MenuItem icon={menu.item.pinned ? PinOff : Pin} label={menu.item.pinned ? 'Unpin' : 'Pin to top'} onClick={async () => { const it = menu.item; setMenu(null); const r = await api('chats:setMeta', { key: it.key, patch: { pinned: !it.pinned } }); if (!r.ok) toast(r.error || 'Could not pin this chat'); refresh(); }} />
          <MenuItem icon={FolderOpen} label="Show the session file" onClick={() => { api('shell:showItem', { path: menu.item.path }); setMenu(null); }} />
          <div className="pop-sep" />
          <MenuItem icon={Trash2} label={tree(menu.item.key).length ? `Delete with ${tree(menu.item.key).length} sub-chat${tree(menu.item.key).length === 1 ? '' : 's'}` : 'Delete chat'} danger onClick={() => { setConfirm({ kind: 'chat', item: menu.item }); setMenu(null); }} />
        </Pop>
      )}
      {menu && menu.kind === 'project' && (
        <Pop anchor={menu.el} onClose={() => setMenu(null)} width={270}>
          <div className="pop-info"><div className="pop-info-l">Project</div><b>{menu.item.name}</b><span className="mono small muted" style={{ overflowWrap: 'anywhere' }}>{menu.item.path}</span></div>
          <div className="pop-sep" />
          <MenuItem icon={SquarePen} label="New chat" onClick={() => { const p = menu.item; setMenu(null); onNew(p.id); }} />
          <MenuItem icon={Columns2} label="Open in split view" sub="A new chat of this project next to this one" onClick={() => { const p = menu.item; setMenu(null); onSplitProject(p.id); }} />
          <MenuItem icon={Pencil} label="Rename project" onClick={() => { setRenamingProj(menu.item.id); setMenu(null); }} />
          <MenuItem icon={FolderOpen} label="Open the folder" onClick={() => { api('shell:openPath', { path: menu.item.path }); setMenu(null); }} />
          <MenuItem icon={Github} label="GitHub connection…" onClick={() => { const p = menu.item; setMenu(null); onSetupRepo(p); }} />
          <MenuItem icon={RefreshCw} label="Look for a dev server again" sub="After adding package.json or changing scripts" onClick={async () => { const p = menu.item; setMenu(null); const r = await api('projects:update', { id: p.id, patch: { redetect: true } }); toast(r.ok ? (r.project.dev ? `Found: ${r.project.dev.cmd}` : 'No dev server found in this folder') : r.error); refresh(); }} />
          <div className="pop-sep" />
          <MenuItem icon={Archive} label="Archive project" sub="Hides it, keeps everything" onClick={() => { const p = menu.item; setMenu(null); archive(p, true); }} />
          <MenuItem icon={Trash2} label="Remove from Studio…" danger onClick={() => { setConfirm({ kind: 'project', item: menu.item }); setMenu(null); }} />
        </Pop>
      )}

      {confirm && (
        <Modal title={confirm.kind === 'project' ? `Remove ${confirm.item.name}?` : 'Delete chat?'} onClose={() => { if (!busy) { setConfirm(null); setTrashChats(false); } }} width={470}
          actions={<>
            <button className="btn" disabled={busy} onClick={() => { setConfirm(null); setTrashChats(false); }}>Cancel</button>
            <button className="btn danger" disabled={busy} onClick={doDelete}>{busy ? <I i={LoaderCircle} s={14} className="spin" /> : <I i={Trash2} s={14} />} {confirm.kind === 'project' ? 'Remove' : 'Delete'}</button>
          </>}>
          {confirm.kind === 'project' ? (
            <div className="confirm-b">
              <p>The project disappears from Studio. Your folder <span className="mono">{confirm.item.path}</span> and the GitHub repository are <b>not</b> touched.</p>
              <label className="toggle-row" style={{ cursor: 'pointer' }} onClick={() => setTrashChats(v => !v)}>
                <span className="toggle-txt"><span>Also delete its {chats.filter(c => c.projectId === confirm.item.id).length} chats</span><span className="muted small">They go to the Recycle Bin. Leave this off to keep them under “No project”.</span></span>
                <span className={`toggle ${trashChats ? 'on' : ''}`} style={trashChats ? { background: 'var(--accent)' } : undefined}><span style={trashChats ? { transform: 'translateX(14px)' } : undefined} /></span>
              </label>
              {trashChats && chats.some(c => c.projectId === confirm.item.id) && <div className="confirm-what" style={{ marginTop: 6 }}><span className="muted small">These chats go to the Recycle Bin:</span>{nameList(chats.filter(c => c.projectId === confirm.item.id).map(c => c.key))}</div>}
              <p className="muted" style={{ marginTop: 8 }}>Prefer <b>Archive</b> if you might need it again.</p>
            </div>
          ) : (
            <div className="confirm-b">
              <p><b>{confirm.item.title}</b>{tree(confirm.item.key).length ? <> and its <b>{tree(confirm.item.key).length} sub-chat{tree(confirm.item.key).length === 1 ? '' : 's'}</b></> : null} will be moved to the Recycle Bin.</p>
              {tree(confirm.item.key).length > 0 && <div className="confirm-what">{nameList(tree(confirm.item.key))}</div>}
              <p className="muted">Files that zot changed in your project stay exactly as they are.</p>
            </div>
          )}
        </Modal>
      )}
    </aside>
  );
}
