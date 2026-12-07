import React, { useMemo, useState } from 'react';
import {
  ChevronRight, Plus, Search, SquarePen, FolderPlus, Archive, ArchiveRestore, Trash2, MoreHorizontal, LoaderCircle,
  CircleCheck, GitPullRequest, GitMerge, Bot, Images, Settings, Sun, Moon, PanelLeft, FolderOpen, Pencil, CornerDownRight,
  MessageSquare, Layers, CalendarDays, Inbox, GitBranch, Github, Pin,
} from 'lucide-react';
import { I, Pop, MenuItem, Kbd, Modal } from './ui.jsx';

function StateIcon({ c }) {
  if (c.state === 'running') return <I i={LoaderCircle} s={13} className="spin accent-t" />;
  if (c.state === 'unread') return <span className="dot-unread" />;
  if (c.agent && c.state === 'done') return <I i={CircleCheck} s={13} className="ok" />;
  if (c.agent) return <I i={Bot} s={13} className="muted" />;
  return null;
}

function ChatNode({ c, depth, byParent, chatId, onChat, open, setOpen, onMenu, showProject, projects }) {
  const kids = byParent[c.id] || [];
  const isOpen = open[c.id] !== false;
  const proj = showProject && c.project ? projects.find(p => p.id === c.project) : null;
  return (
    <>
      <div className={`node ${c.id === chatId ? 'on' : ''} ${c.state === 'unread' ? 'unread' : ''} ${c.agent ? 'is-agent' : ''}`}
        style={{ '--d': depth }} onClick={() => onChat(c.id)} onContextMenu={e => { e.preventDefault(); onMenu(e, c); }}>
        <span className="node-tw" onClick={e => { if (kids.length) { e.stopPropagation(); setOpen(o => ({ ...o, [c.id]: !isOpen })); } }}>
          {kids.length ? <I i={ChevronRight} s={12} className={`tw ${isOpen ? 'rot' : ''}`} /> : depth > 0 ? <span className="tw-line" /> : null}
        </span>
        <span className="node-t">{c.title}</span>
        {proj && <span className="node-proj" style={{ '--h': proj.hue }}>{proj.name}</span>}
        <span className="node-st"><StateIcon c={c} /></span>
        {c.pr && <span className={`node-pr ${c.merged ? 'merged' : ''}`} title={`PR #${c.pr}`}><I i={c.merged ? GitMerge : GitPullRequest} s={12} /></span>}
        <span className="node-time">{c.time}</span>
        <button className="node-more" onClick={e => { e.stopPropagation(); onMenu(e, c); }}><I i={MoreHorizontal} s={14} /></button>
      </div>
      {isOpen && kids.map(k => <ChatNode key={k.id} c={k} depth={depth + 1} byParent={byParent} chatId={chatId} onChat={onChat} open={open} setOpen={setOpen} onMenu={onMenu} showProject={showProject} projects={projects} />)}
    </>
  );
}

export default function Sidebar({
  projects, setProjects, chats, setChats, projectId, setProjectId, chatId, onChat, onNew, onNewSub, onNewProject,
  onPalette, onCollapse, runningCount, onRunning, theme, onTheme, onMedia, mediaCount, mediaScope, onSettings, toast,
}) {
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('zs.sideMode') === 'date' ? 'date' : 'project'; } catch { return 'project'; } });
  const [open, setOpen] = useState({});
  const [projOpen, setProjOpen] = useState({ clinics: true, loose: true });
  const [menu, setMenu] = useState(null);
  const [showArchive, setShowArchive] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const setM = (m) => { setMode(m); try { localStorage.setItem('zs.sideMode', m); } catch { /* storage blocked */ } };

  const active = projects.filter(p => !p.archived);
  const archived = projects.filter(p => p.archived);
  const liveChats = chats.filter(c => !c.project || !projects.find(p => p.id === c.project)?.archived);

  const byParent = useMemo(() => {
    const m = {};
    for (const c of chats) if (c.parent) (m[c.parent] = m[c.parent] || []).push(c);
    return m;
  }, [chats]);
  const roots = (list) => list.filter(c => !c.parent);
  const countTree = (id) => (byParent[id] || []).reduce((n, k) => n + 1 + countTree(k.id), 0);
  const descendants = (id) => (byParent[id] || []).flatMap(k => [k.id, ...descendants(k.id)]);

  const onMenu = (e, c) => setMenu({ el: e.currentTarget, kind: 'chat', item: c });
  const onProjMenu = (e, p) => { e.stopPropagation(); setMenu({ el: e.currentTarget, kind: 'project', item: p }); };

  const archive = (p, v) => {
    setProjects(ps => ps.map(x => (x.id === p.id ? { ...x, archived: v, archivedAt: v ? 'Today' : undefined } : x)));
    toast(v ? `${p.name} archived · find it under Archive` : `${p.name} restored`);
    if (v && projectId === p.id) setProjectId(active.find(x => x.id !== p.id)?.id || null);
  };

  const DATE_GROUPS = ['Today', 'Yesterday', 'This week', 'Older'];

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
        {mode === 'project' ? (
          <>
            {active.map(p => {
              const list = roots(chats.filter(c => c.project === p.id));
              const isOpen = projOpen[p.id] ?? p.id === projectId;
              const running = chats.some(c => c.project === p.id && c.state === 'running');
              return (
                <div key={p.id} className={`pgroup ${p.id === projectId ? 'cur' : ''}`}>
                  <div className="phead" onClick={() => { setProjOpen(o => ({ ...o, [p.id]: !isOpen })); setProjectId(p.id); }}>
                    <I i={ChevronRight} s={12} className={`tw ${isOpen ? 'rot' : ''}`} />
                    <span className="pmark" style={{ '--h': p.hue }}>{(p.name || '?')[0].toUpperCase()}</span>
                    <span className="pname" title={p.name}>{p.name}</span>
                    {running && <I i={LoaderCircle} s={12} className="spin accent-t" />}
                    <span className="pcount">{chats.filter(c => c.project === p.id).length}</span>
                    <button className="node-more" onClick={(e) => { e.stopPropagation(); setProjectId(p.id); onNew(p.id); }} title="New chat in project"><I i={Plus} s={14} /></button>
                    <button className="node-more" onClick={(e) => onProjMenu(e, p)}><I i={MoreHorizontal} s={14} /></button>
                  </div>
                  {isOpen && (
                    <div className="pbody">
                      {list.length === 0 && <div className="pempty">No chats yet</div>}
                      {list.map(c => <ChatNode key={c.id} c={c} depth={0} byParent={byParent} chatId={chatId} onChat={onChat} open={open} setOpen={setOpen} onMenu={onMenu} projects={projects} />)}
                    </div>
                  )}
                </div>
              );
            })}
            {(() => {
              const loose = roots(chats.filter(c => !c.project));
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
                  {isOpen && <div className="pbody">{loose.map(c => <ChatNode key={c.id} c={c} depth={0} byParent={byParent} chatId={chatId} onChat={onChat} open={open} setOpen={setOpen} onMenu={onMenu} projects={projects} />)}</div>}
                </div>
              );
            })()}
          </>
        ) : (
          DATE_GROUPS.map(g => {
            const list = roots(liveChats.filter(c => c.when === g));
            if (!list.length) return null;
            return (
              <div key={g} className="dgroup">
                <div className="dhead">{g}</div>
                {list.map(c => <ChatNode key={c.id} c={c} depth={0} byParent={byParent} chatId={chatId} onChat={onChat} open={open} setOpen={setOpen} onMenu={onMenu} showProject projects={projects} />)}
              </div>
            );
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
                <span className="pmark sm" style={{ '--h': p.hue }}>{p.name[0].toUpperCase()}</span>
                <span className="arow-main"><span>{p.name}</span><span className="muted small">archived {p.archivedAt} · {chats.filter(c => c.project === p.id).length} chats</span></span>
                <button className="ibtn xs" title="Restore" onClick={() => archive(p, false)}><I i={ArchiveRestore} s={14} /></button>
                <button className="ibtn xs danger" title="Delete forever" onClick={() => setConfirm({ kind: 'project', item: p })}><I i={Trash2} s={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="side-foot">
        <button className={`run-pill ${runningCount ? '' : 'idle'}`} onClick={onRunning}>
          {runningCount ? <I i={LoaderCircle} s={13} className="spin" /> : <span className="dot-idle" />} {runningCount ? `${runningCount} running` : 'Idle'}
        </button>
        <div className="grow" />
        <button className="ibtn sm media-btn" title={`Media of ${mediaScope || 'this project'} · ${mediaCount} file${mediaCount === 1 ? '' : 's'}`} onClick={onMedia}><I i={Images} s={16} />{mediaCount > 0 && <span className="media-n">{mediaCount > 99 ? '99+' : mediaCount}</span>}</button>
        <button className="ibtn sm" title="Toggle theme" onClick={onTheme}><I i={theme === 'dark' ? Sun : Moon} s={16} /></button>
        <button className="ibtn sm" title="Settings" onClick={onSettings}><I i={Settings} s={16} /></button>
      </div>

      {menu && menu.kind === 'chat' && (
        <Pop anchor={menu.el} onClose={() => setMenu(null)} width={250}>
          <MenuItem icon={CornerDownRight} label="New sub-chat" sub="Branches off with this chat's context" onClick={() => { setMenu(null); onNewSub(menu.item); }} />
          <MenuItem icon={Pencil} label="Rename" onClick={() => setMenu(null)} />
          <MenuItem icon={Pin} label="Pin to top" onClick={() => setMenu(null)} />
          <MenuItem icon={FolderOpen} label="Move to project…" onClick={() => setMenu(null)} />
          <div className="pop-sep" />
          <MenuItem icon={Trash2} label={countTree(menu.item.id) ? `Delete with ${countTree(menu.item.id)} sub-chats` : 'Delete chat'} danger onClick={() => { setConfirm({ kind: 'chat', item: menu.item }); setMenu(null); }} />
        </Pop>
      )}
      {menu && menu.kind === 'project' && (
        <Pop anchor={menu.el} onClose={() => setMenu(null)} width={260}>
          <div className="pop-info"><div className="pop-info-l">Project</div><b>{menu.item.name}</b><span className="mono small muted">{menu.item.path}</span></div>
          <div className="pop-sep" />
          <MenuItem icon={SquarePen} label="New chat" onClick={() => { setMenu(null); onNew(menu.item.id); }} />
          <MenuItem icon={Pencil} label="Rename project" onClick={() => setMenu(null)} />
          <MenuItem icon={FolderOpen} label="Change folder…" onClick={() => setMenu(null)} />
          <MenuItem icon={menu.item.repo ? Github : GitBranch} label={menu.item.repo ? 'Repository settings' : 'Connect GitHub…'} onClick={() => setMenu(null)} />
          <div className="pop-sep" />
          <MenuItem icon={Archive} label="Archive project" sub="Hides it, keeps everything" onClick={() => { archive(menu.item, true); setMenu(null); }} />
          <MenuItem icon={Trash2} label="Delete project…" danger onClick={() => { setConfirm({ kind: 'project', item: menu.item }); setMenu(null); }} />
        </Pop>
      )}

      {confirm && (
        <Modal title={confirm.kind === 'project' ? `Delete ${confirm.item.name}?` : 'Delete chat?'} onClose={() => setConfirm(null)} width={460}
          actions={<>
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn danger" onClick={() => {
              if (confirm.kind === 'project') {
                setProjects(ps => ps.filter(p => p.id !== confirm.item.id));
                setChats(cs => cs.filter(c => c.project !== confirm.item.id));
                toast(`${confirm.item.name} deleted`);
              } else {
                const ids = new Set([confirm.item.id, ...descendants(confirm.item.id)]);
                setChats(cs => cs.filter(c => !ids.has(c.id)));
                toast(ids.size > 1 ? `Deleted chat and ${ids.size - 1} sub-chats` : 'Chat deleted');
              }
              setConfirm(null);
            }}><I i={Trash2} s={14} /> Delete forever</button>
          </>}>
          {confirm.kind === 'project' ? (
            <div className="confirm-b">
              <p>All <b>{chats.filter(c => c.project === confirm.item.id).length} chats</b> and their history are removed from Studio.</p>
              <p className="muted">Your project folder <span className="mono">{confirm.item.path}</span> and the GitHub repository are <b>not</b> touched.</p>
              <p className="muted">Prefer <b>Archive</b> if you might need it again.</p>
            </div>
          ) : (
            <div className="confirm-b">
              <p><b>{confirm.item.title}</b>{countTree(confirm.item.id) ? <> and its <b>{countTree(confirm.item.id)} sub-chats</b></> : null} will be removed. Files zot changed stay as they are.</p>
            </div>
          )}
        </Modal>
      )}
    </aside>
  );
}

export { MessageSquare };
