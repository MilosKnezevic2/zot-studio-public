import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileDiff, Monitor, GitBranch, PanelLeft, Search, SquarePen, CircleCheck, Images, MonitorSmartphone, Upload,
  GitPullRequest, Moon, LoaderCircle, Square, Play, CircleDot, Inbox, Check, FolderPlus, X, Terminal, Bot,
} from 'lucide-react';
import { I, Pop, MenuItem, Kbd, Elapsed, setNotifier, Resizer, ErrorBoundary, useStoredNumber, useSize, Probe } from '../ui/ui.jsx';
import { applyTheme, savedThemeId, getTheme } from '../ui/themes.js';
import SettingsModal from './Settings.jsx';
import { projects as seedProjects, chats as seedChats, changes as fileChanges, modelGroups } from './data.js';
import { loadMyDevices } from '../ui/devices.js';
import Sidebar from './Sidebar.jsx';
import StatusBar from './StatusBar.jsx';
import { GitPanel, DeviceManager, ResponsiveBoard } from './Panels.jsx';
import { ChangesPanel } from './Changes.jsx';
import { PreviewPanel } from './Preview.jsx';
import { MapleThread, HarborThread, LooseThread, GenericThread, ModelMenu, Composer, NewChat, NewProjectModal } from './Chat.jsx';
import MediaLibrary, { mediaCountFor } from './Media.jsx';
import { BranchPicker } from './StatusBar.jsx';

export default function Mockup() {
  const [themeId, setThemeId] = useState(savedThemeId);
  const [settings, setSettings] = useState(false);
  const theme = getTheme(themeId).base;
  const setTheme = () => setThemeId(id => (getTheme(id).base === 'dark' ? 'paper' : 'graphite'));
  const [projects, setProjects] = useState(seedProjects);
  const [chats, setChats] = useState(seedChats);
  const [projectId, setProjectId] = useState('clinics');
  const [chatId, setChatId] = useState('maple');
  const [draft, setDraft] = useState(null); // { project, parent }
  const [panel, setPanel] = useState(null);
  const [panelFile, setPanelFile] = useState(null);
  const [sideW, setSideW] = useStoredNumber('zs.sideW', 288, 220, 520);
  const [previewW, setPreviewW] = useStoredNumber('zs.panelW.preview', 720, 340, 3000);
  const [otherW, setOtherW] = useStoredNumber('zs.panelW.other', 560, 340, 3000);
  const [mediaPid, setMediaPid] = useState(null); // which project's media is shown while the library is open
  const contentRef = useRef(null);
  const contentSize = useSize(contentRef);
  const appRef = useRef(null);
  const appSize = useSize(appRef);
  // The sidebar may be as wide as you like, as long as the work area keeps 600px.
  const sideMax = Math.max(220, Math.min(520, (appSize.w || 1440) - 600));
  const sideShown = Math.min(sideW, sideMax);
  const [view, setView] = useState('chat'); // chat | board | media
  const [sidebar, setSidebar] = useState(true);
  const [pop, setPop] = useState(null);
  const [palette, setPalette] = useState(false);
  const [git, setGit] = useState('dirty');
  const [branchName, setBranchName] = useState('DC-Maple-Dental');
  const [dev, setDev] = useState({ on: true, port: 3000, lan: true });
  const [model, setModel] = useState({ ...modelGroups[0].models[0], group: 'claude' });
  const [effort, setEffort] = useState('high');
  const [workMode, setWorkMode] = useState('New branch from main');
  const [toastMsg, setToastMsg] = useState(null);
  const [harborStopped, setHarborStopped] = useState(false);
  const [myDevices, setMyDevices] = useState(loadMyDevices);
  const [devMgr, setDevMgr] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const [width, setWidth] = useState(393);
  const [variant, setVariant] = useState('after');

  const chat = draft ? null : chats.find(c => c.id === chatId) || null;
  const pid = draft ? draft.project : chat ? chat.project : projectId;
  const project = pid ? projects.find(p => p.id === pid) : null;
  const running = chat && chat.state === 'running' && !(chat.id === 'harbor' && harborStopped);
  const runningCount = chats.filter(c => c.state === 'running' && !(harborStopped && c.id.startsWith('harbor'))).length;
  const branch = project && project.id === 'clinics' ? (chat && chat.branch && chat.id !== 'maple' && !chat.id.startsWith('maple') ? chat.branch : branchName) : project?.branch;
  const changesCount = git === 'dirty' && project?.id === 'clinics' ? fileChanges.length : 0;
  const hasWeb = !!(project && project.dev);

  useEffect(() => { applyTheme(themeId); }, [themeId]);
  // The open chat can disappear under you (deleted, or its project archived or deleted): never leave a dead view.
  useEffect(() => {
    if (draft) {
      if (draft.project && !projects.some(p => p.id === draft.project && !p.archived)) setDraft({ project: null, parent: null });
      else if (draft.parent && !chats.some(c => c.id === draft.parent.id)) setDraft(d => ({ ...d, parent: null }));
      return;
    }
    const gone = !chat || (chat.project && !projects.some(p => p.id === chat.project && !p.archived));
    if (!gone) return;
    const home = projects.find(p => p.id === projectId && !p.archived) || projects.find(p => !p.archived) || null;
    if (home && home.id !== projectId) setProjectId(home.id);
    setDraft({ project: home ? home.id : null, parent: null });
    setPanel(null);
    if (view === 'board') setView('chat');
  }, [chat, draft, projects, chats, projectId, view]);
  useEffect(() => { if (!hasWeb && (panel === 'preview')) setPanel(null); if (!project?.branch && panel === 'git') setPanel(null); }, [hasWeb, panel, project]);

  const toast = useCallback((m) => { setToastMsg(m); clearTimeout(window.__zt); window.__zt = setTimeout(() => setToastMsg(null), 2800); }, []);
  useEffect(() => { setNotifier(toast); }, [toast]);
  const openLab = (w, v, page) => {
    const params = { w, variant: v, name: project ? project.name : '', host: `localhost:${dev.port}`, base: project && project.dev ? project.dev.path : '/', page: page || '' };
    if (window.zot && window.zot.openLab) window.zot.openLab(params);
    else window.open(`${location.pathname}#lab?${new URLSearchParams(params)}`, '_blank');
    toast('Preview Lab opened in its own window');
  };
  const openPanel = (p, file) => { setView('chat'); setPanel(p); if (file) setPanelFile(file); };
  const openPop = (id) => (e) => { const el = e.currentTarget; setPop(p => (p && p.id === id ? null : { id, el })); };
  const closePop = useCallback(() => setPop(null), []);

  const goChat = (id) => {
    const c = chats.find(x => x.id === id);
    setDraft(null); setChatId(id); setView('chat');
    if (c && c.project) setProjectId(c.project);
    if (c && c.state === 'unread') setChats(cs => cs.map(x => (x.id === id ? { ...x, state: 'idle' } : x)));
  };
  const newChat = (proj) => { setDraft({ project: proj === undefined ? projectId : proj, parent: null }); setView('chat'); setPanel(null); };
  const newSub = (parent) => { setDraft({ project: parent.project, parent }); setView('chat'); setPanel(null); };

  useEffect(() => {
    const k = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') { e.preventDefault(); setPalette(p => !p); }
      else if (mod && key === 'b') { e.preventDefault(); setSidebar(s => !s); }
      else if (mod && key === 'n') { e.preventDefault(); newChat(); }
      else if (e.key === 'Escape' && view !== 'chat' && !devMgr) setView('chat');
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const thread = () => {
    if (draft) {
      const p = draft.project ? projects.find(x => x.id === draft.project) : null;
      return <NewChat project={p} projects={projects} openPop={openPop} workMode={workMode} model={model} effort={effort} myDevices={myDevices} parent={draft.parent} />;
    }
    if (!chat) return null;
    if (chat.id === 'maple') return <MapleThread git={git} setGit={setGit} openPanel={openPanel} openBoard={() => setView('board')} toast={toast} branch={branch} myDevices={myDevices} onSub={() => newSub(chat)} />;
    if (chat.id === 'harbor' && !harborStopped) return <HarborThread />;
    if (!chat.project) return <LooseThread />;
    return <GenericThread chat={chat} />;
  };

  const breadcrumb = () => {
    if (draft) return draft.parent ? ['New sub-chat'] : ['New chat'];
    if (!chat) return [];
    const trail = [];
    let c = chat;
    while (c) { trail.unshift(c.title); c = c.parent ? chats.find(x => x.id === c.parent) : null; }
    return trail;
  };
  // While the media library is open the header names the project whose media is shown.
  const inMedia = view === 'media';
  const headProject = inMedia ? (projects.find(p => p.id === mediaPid) || null) : project;
  const crumbs = inMedia ? (headProject ? ['Media'] : ['No project', 'Media']) : breadcrumb();

  const renderPop = () => {
    if (!pop) return null;
    // Plain element factory (not an inline component), so the popover never remounts on re-render.
    const P = ({ children, ...props }) => <Pop key={pop.id} anchor={pop.el} onClose={closePop} {...props}>{children}</Pop>;
    const Pel = (props, children) => P({ ...props, children });
    switch (pop.id) {
      case 'model':
        return Pel({ width: 400, place: 'top', className: 'pop-flush' }, <ModelMenu model={model} setModel={setModel} effort={effort} setEffort={setEffort} onClose={closePop} />);
      case 'ncProject':
        return Pel({ width: 320 }, (
          <>
            <div className="pop-h">Project</div>
            {projects.filter(p => !p.archived).map(p => (
              <MenuItem key={p.id} label={p.name} sub={p.repo ? `${p.repo.owner}/${p.repo.name}` : p.gitLocal ? 'local Git' : 'no Git'} checked={draft?.project === p.id}
                onClick={() => { setDraft(d => ({ ...d, project: p.id })); setProjectId(p.id); closePop(); }} />
            ))}
            <MenuItem icon={Inbox} label="No project" sub="Quick task, no folder, no Git" checked={draft && !draft.project} onClick={() => { setDraft(d => ({ ...d, project: null })); closePop(); }} />
            <div className="pop-sep" />
            <MenuItem icon={FolderPlus} label="New project…" onClick={() => { closePop(); setNewProject(true); }} />
          </>
        ));
      case 'ncBranch':
        return Pel({ width: 360 }, (
          <>
            <div className="pop-h">Where should zot work?</div>
            {[
              ['New branch from main', 'zot names it from the task, e.g. DC-Maple-Dental-contact'],
              [`Current branch · ${branch}`, 'Continue on the open feature'],
              ['Isolated copy (worktree)', 'Own folder, safe to run in parallel with other chats'],
            ].map(([l, s]) => <MenuItem key={l} icon={GitBranch} label={l} sub={s} checked={workMode === l} onClick={() => { setWorkMode(l); closePop(); }} />)}
          </>
        ));
      case 'running':
        return Pel({ width: 360, place: 'top' }, (
          <>
            <div className="pop-h">Running now</div>
            {!harborStopped && (
              <div className="runrow">
                <I i={LoaderCircle} s={14} className="spin accent-t" />
                <div className="runrow-main"><b>Harbor: ticket #231 contact form</b><span className="muted small">npm test · 1 agent working</span></div>
                <button className="btn sm" onClick={() => { closePop(); goChat('harbor'); }}>Open</button>
                <button className="ibtn sm danger" title="Stop" onClick={() => { setHarborStopped(true); closePop(); toast('Stopped'); }}><I i={Square} s={11} fill="currentColor" /></button>
              </div>
            )}
            <div className="runrow">
              <span className={`devdot ${dev.on ? 'on' : ''}`} />
              <div className="runrow-main"><b>Dev server · next-clinics</b><span className="muted small">{dev.on ? `:${dev.port} · 1h 12m` : 'stopped'}</span></div>
              <button className="ibtn sm" onClick={() => setDev(d => ({ ...d, on: !d.on }))}><I i={dev.on ? Square : Play} s={11} fill="currentColor" /></button>
            </div>
            <div className="pop-sep" />
            <MenuItem icon={Terminal} label="All zot processes" hint="3" onClick={() => { closePop(); toast('3 zot processes: 2 terminals, 1 agent'); }} />
          </>
        ));
      case 'branches':
        return Pel({ width: 620, className: 'pop-flush' }, <BranchPicker current={branch} onPick={(b) => { setBranchName(b); toast(`Switched to ${b}`); }} onClose={closePop} toast={toast} />);
      default:
        return null;
    }
  };

  return (
    <div ref={appRef} className={`app ${sidebar ? '' : 'noside'}`}>
      {sidebar && (
        <div className="side-wrap" style={{ width: sideShown }}>
        <ErrorBoundary name="The sidebar">
        <Sidebar projects={projects} setProjects={setProjects} chats={chats} setChats={setChats} projectId={projectId} setProjectId={(id) => { setProjectId(id); if (view === 'media') setMediaPid(id); }}
          chatId={draft ? null : chatId} onChat={goChat} onNew={newChat} onNewSub={newSub} onNewProject={() => setNewProject(true)}
          onPalette={() => setPalette(true)} onCollapse={() => setSidebar(false)} runningCount={runningCount} onRunning={openPop('running')}
          theme={theme} onTheme={setTheme} onMedia={() => { setMediaPid(pid || null); setView(v => (v === 'media' ? 'chat' : 'media')); }} mediaCount={mediaCountFor(pid, chats)} mediaScope={project ? project.name : 'No project'}
          onSettings={() => setSettings(true)} toast={toast} />
        </ErrorBoundary>
        <Resizer edge="right" value={sideShown} onChange={setSideW} min={220} max={sideMax} reset={288} label="Resize the sidebar" />
        </div>
      )}
      <main className="main">
        <header className="hdr drag">
          {!sidebar && <button className="ibtn sm nodrag" onClick={() => setSidebar(true)} title="Show sidebar"><I i={PanelLeft} s={16} /></button>}
          <div className="hdr-crumbs">
            {headProject && <span className="hc-proj"><span className="pmark sm" style={{ '--h': headProject.hue }}>{(headProject.name || '?')[0].toUpperCase()}</span>{headProject.name}</span>}
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                {(headProject || i > 0) && <span className="hc-sep">/</span>}
                <span className={i === crumbs.length - 1 ? 'hc-cur' : 'hc-mid'}>{c}</span>
              </React.Fragment>
            ))}
          </div>
          <div className="hdr-tools nodrag">
            {running && <span className="live-chip"><I i={LoaderCircle} s={12} className="spin" /> Working · <Elapsed base={34} /></span>}
            {project && (
              <div className="tabs3">
                {project.branch && <button className={panel === 'changes' && view === 'chat' ? 'on' : ''} onClick={() => setPanel(p => (p === 'changes' && view === 'chat' ? null : 'changes')) || setView('chat')}><I i={FileDiff} s={14} /> Changes{changesCount > 0 && <span className="cnt">{changesCount}</span>}</button>}
                {hasWeb && <button className={panel === 'preview' && view === 'chat' ? 'on' : ''} onClick={() => { setView('chat'); setPanel(p => (p === 'preview' ? null : 'preview')); }}><I i={Monitor} s={14} /> Preview</button>}
                {hasWeb && <button className={view === 'board' ? 'on' : ''} onClick={() => setView(v => (v === 'board' ? 'chat' : 'board'))}><I i={MonitorSmartphone} s={14} /> Devices</button>}
                {project.branch && <button className={panel === 'git' && view === 'chat' ? 'on' : ''} onClick={() => { setView('chat'); setPanel(p => (p === 'git' ? null : 'git')); }}><I i={GitBranch} s={14} /> Git</button>}
              </div>
            )}
          </div>
        </header>

        <div className="content" ref={contentRef}>
          {view === 'media' ? (
            <div className="media-host">
              <ErrorBoundary name="The media library" onClose={() => setView('chat')} resetKey={mediaPid}>
                <MediaLibrary key={mediaPid || 'none'} project={projects.find(p => p.id === mediaPid) || null} projects={projects} chats={chats} onOpenChat={goChat} onClose={() => setView('chat')} toast={toast} />
              </ErrorBoundary>
            </div>
          ) : view === 'board' && hasWeb ? (
            <ErrorBoundary name="The device board" onClose={() => setView('chat')}>
            <ResponsiveBoard project={{ ...project, branch }} myDevices={myDevices} variant={variant} setVariant={setVariant}
              onClose={() => setView('chat')} onManage={() => setDevMgr(true)}
              onAskFix={() => { setView('chat'); toast('Sent to zot: fix overflow on phones'); }}
              onPick={(w) => { setWidth(w); setView('chat'); setPanel('preview'); }} />
            </ErrorBoundary>
          ) : (
            <>
              <div className="center">
                <ErrorBoundary name="This chat" resetKey={draft ? 'draft' : chatId}>
                  <Probe id="chat" />
                  <div className="scroll"><div className={`thread ${draft ? 'is-new' : ''}`}>{thread()}</div></div>
                  {!draft && <Composer key={chatId} draftKey={chatId} running={running} model={model} effort={effort} openPop={openPop} onStop={() => { setHarborStopped(true); toast('Stopped'); }} />}
                </ErrorBoundary>
              </div>
              {panel && (panel === 'preview' ? hasWeb : !!(project && project.branch)) && (() => {
                // The chat always keeps at least 300px; the panel takes what you give it, up to that limit.
                const maxW = Math.max(340, (contentSize.w || 1200) - 300);
                const isPrev = panel === 'preview';
                const w = Math.min(isPrev ? previewW : otherW, maxW);
                return (
                  <div className="side-panel" style={{ width: w }}>
                    <Resizer edge="left" value={w} onChange={isPrev ? setPreviewW : setOtherW} min={340} max={maxW} reset={isPrev ? 720 : 560} label="Resize the panel" />
                    <ErrorBoundary name={`The ${panel} panel`} onClose={() => setPanel(null)} resetKey={panel + pid}>
                      <Probe id="panel" />
                      {panel === 'changes' && <ChangesPanel file={panelFile} setFile={setPanelFile} git={git} setGit={setGit} toast={toast} onClose={() => setPanel(null)} branch={branch} />}
                      {panel === 'preview' && hasWeb && <PreviewPanel key={project.id} project={project} port={dev.port} onClose={() => setPanel(null)} onBoard={() => setView('board')} devOn={dev.on} setDevOn={(v) => setDev(d => ({ ...d, on: v }))}
                        width={width} setWidth={setWidth} myDevices={myDevices} onManageDevices={() => setDevMgr(true)} toast={toast} variant={variant} setVariant={setVariant} onPopout={openLab} />}
                      {panel === 'git' && <GitPanel project={project} branch={branch} git={git} setGit={setGit} toast={toast} onClose={() => setPanel(null)} onBranches={(e) => openPop('branches')(e)} />}
                    </ErrorBoundary>
                  </div>
                );
              })()}
            </>
          )}
        </div>

        <StatusBar project={project} branch={branch} setBranch={setBranchName} git={git} setGit={setGit} dev={dev} setDev={setDev} toast={toast}
          onOpenGitPanel={() => { setView('chat'); setPanel('git'); }} onOpenChanges={() => setPanel('changes')} />
      </main>

      {renderPop()}
      {palette && <Palette chats={chats} projects={projects} onClose={() => setPalette(false)} run={(a) => {
        if (a === 'new') newChat();
        else if (a === 'board') setView('board');
        else if (a === 'preview') openPanel('preview');
        else if (a === 'media') { setMediaPid(pid || null); setView('media'); }
        else if (a === 'commitpush') { setGit('pushed'); toast('Committed and pushed'); }
        else if (a === 'pr') { setGit('pr'); toast('Pull request #412 opened'); }
        else if (a === 'git') openPanel('git');
        else if (a === 'theme') setSettings('appearance');
        else if (a === 'settings') setSettings(true);
        else if (a === 'login') setSettings('accounts');
        else if (a === 'lab') openLab(width, variant);
        else if (a === 'devices') setDevMgr(true);
        else if (a === 'newproject') setNewProject(true);
        else if (a.startsWith('chat:')) goChat(a.slice(5));
      }} />}
      {settings && <ErrorBoundary name="Settings" onClose={() => setSettings(false)}><SettingsModal themeId={themeId} setThemeId={setThemeId} onClose={() => setSettings(false)} toast={toast} initialSection={typeof settings === 'string' ? settings : undefined} /></ErrorBoundary>}
      {devMgr && <DeviceManager myDevices={myDevices} setMyDevices={setMyDevices} onClose={() => setDevMgr(false)} toast={toast} />}
      {newProject && <NewProjectModal onClose={() => setNewProject(false)} onCreate={({ name }) => {
        const id = 'p-' + Date.now();
        setProjects(ps => [...ps, { id, name, hue: Math.floor(Math.random() * 360), path: 'C:\\Workspace\\01-Development\\Active\\' + name, repo: null, gitLocal: true, branch: 'main', dev: { cmd: 'npm run dev', port: 3002, path: '/', framework: 'Next.js 15' } }]);
        setProjectId(id); setDraft({ project: id, parent: null }); toast(`Project ${name} created`);
      }} />}
      {toastMsg && <div className="toast"><I i={CircleCheck} s={15} className="ok" /> {toastMsg}</div>}

      <Tour go={(s) => {
        setView('chat'); setPop(null);
        if (s === 'chat') { goChat('maple'); setPanel(null); }
        if (s === 'running') { setHarborStopped(false); goChat('harbor'); setPanel(null); }
        if (s === 'changes') { goChat('maple'); setGit('dirty'); setPanel('changes'); }
        if (s === 'preview') { goChat('maple'); setDev(d => ({ ...d, on: true })); setPanel('preview'); }
        if (s === 'devices') { goChat('maple'); setView('board'); }
        if (s === 'git') { goChat('maple'); setPanel('git'); }
        if (s === 'tree') { setSidebar(true); goChat('maple-hreflang'); setPanel(null); }
        if (s === 'loose') { goChat('loose-1'); setPanel(null); }
        if (s === 'media') { setMediaPid('clinics'); setView('media'); }
        if (s === 'new') { newChat('clinics'); }
      }} />
    </div>
  );
}

function Palette({ chats, projects, onClose, run }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const items = useMemo(() => [
    { g: 'Actions', i: SquarePen, l: 'New chat', h: 'Ctrl N', a: 'new' },
    { g: 'Actions', i: FolderPlus, l: 'New project', a: 'newproject' },
    { g: 'Actions', i: Upload, l: 'Commit & push', a: 'commitpush' },
    { g: 'Actions', i: GitPullRequest, l: 'Create pull request', a: 'pr' },
    { g: 'Actions', i: GitBranch, l: 'Git panel', a: 'git' },
    { g: 'Actions', i: Monitor, l: 'Open preview', a: 'preview' },
    { g: 'Actions', i: MonitorSmartphone, l: 'Test all devices', a: 'board' },
    { g: 'Actions', i: MonitorSmartphone, l: 'Manage devices', a: 'devices' },
    { g: 'Actions', i: Images, l: 'Media library', a: 'media' },
    { g: 'Actions', i: Monitor, l: 'Open Preview Lab window', a: 'lab' },
    { g: 'Actions', i: Moon, l: 'Change theme…', a: 'theme' },
    { g: 'Actions', i: CircleDot, l: 'Sign in to Claude, ChatGPT or another provider', a: 'login' },
    { g: 'Actions', i: CircleDot, l: 'Settings: skills, MCP, tools, security', a: 'settings' },
    ...chats.map(c => ({ g: 'Chats', i: c.state === 'running' ? LoaderCircle : c.agent ? Bot : CircleDot, l: c.title, sub: c.project ? projects.find(p => p.id === c.project)?.name : 'No project', a: 'chat:' + c.id })),
  ].filter(x => !q || (x.l + ' ' + (x.sub || '')).toLowerCase().includes(q.toLowerCase())), [q, chats, projects]);
  useEffect(() => setHi(0), [q]);
  let lastG = null;
  return createPortal(
    <div className="scrim" onMouseDown={onClose}>
      <div className="palette" onMouseDown={e => e.stopPropagation()}>
        <div className="pal-in"><I i={Search} s={17} className="muted" />
          <input autoFocus placeholder="Search chats, projects and actions…" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(items.length - 1, h + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
              if (e.key === 'Enter' && items[hi]) { run(items[hi].a); onClose(); }
            }} />
          <Kbd>Esc</Kbd>
        </div>
        <div className="pal-list">
          {items.length === 0 && <div className="pal-empty">No results</div>}
          {items.map((x, i) => {
            const head = x.g !== lastG ? <div className="pal-g">{x.g}</div> : null;
            lastG = x.g;
            return (
              <React.Fragment key={x.a}>
                {head}
                <button className={`pal-i ${i === hi ? 'hi' : ''}`} onMouseEnter={() => setHi(i)} onClick={() => { run(x.a); onClose(); }}>
                  <I i={x.i} s={15} className={x.i === LoaderCircle ? 'spin accent-t' : ''} />
                  <span className="pal-l">{x.l}</span>
                  {x.sub && <span className="pal-sub">{x.sub}</span>}
                  {x.h && <Kbd>{x.h}</Kbd>}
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

const TOUR = [
  ['chat', 'Finished task'], ['running', 'Task running live'], ['tree', 'Chat tree'], ['changes', 'Diff & commit'],
  ['preview', 'Preview + width slider'], ['devices', 'All devices'], ['git', 'Git & GitHub'], ['media', 'Media library'],
  ['loose', 'Chat without a project'], ['new', 'New chat'],
];

function Tour({ go }) {
  const [open, setOpen] = useState(true);
  const [i, setI] = useState(0);
  const to = (n) => { const k = (n + TOUR.length) % TOUR.length; setI(k); go(TOUR[k][0]); };
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest && e.target.closest('input, textarea')) return;
      if (e.altKey && e.key === 'ArrowRight') to(i + 1);
      if (e.altKey && e.key === 'ArrowLeft') to(i - 1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  if (!open) return <button className="tour-min" onClick={() => setOpen(true)}>Tour</button>;
  return (
    <div className="tour-bar">
      <span className="tb-l">Tour</span>
      <button onClick={() => to(i - 1)} title="Previous (Alt ←)">‹</button>
      <span className="tb-cur">{i + 1}/{TOUR.length} · {TOUR[i][1]}</span>
      <button onClick={() => to(i + 1)} title="Next (Alt →)">›</button>
      <span className="tb-dots">{TOUR.map((t, n) => <button key={t[0]} className={`tb-dot ${n === i ? 'on' : ''}`} title={t[1]} onClick={() => to(n)} />)}</span>
      <button onClick={() => setOpen(false)} title="Hide"><X size={13} /></button>
    </div>
  );
}

export { Check };
