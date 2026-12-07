import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  MessagesSquare, Bot, Activity, Settings as SettingsIcon, Home as HomeIcon, X, MessageSquare, PanelLeft, PanelRight,
  MessageSquarePlus, Search, Sun, Moon, SquareTerminal, RefreshCw, Circle, Cpu, Coins, FolderOpen, Trash2, Download, Pencil,
} from 'lucide-react';
import { reducer, initialState, makeChat, uid } from './store.js';
import Sidebar from './components/Sidebar.jsx';
import ChatView from './components/ChatView.jsx';
import Inspector from './components/Inspector.jsx';
import Palette from './components/Palette.jsx';
import Home from './components/Home.jsx';
import Settings from './components/Settings.jsx';
import { ProcessesView, AgentsView, AgentDetail } from './components/Activity.jsx';
import { Toasts, toast, Modal, Resizer, Spinner, useInterval, Badge } from './components/ui.jsx';
import { sessionTitle, money, modelLabel, baseName, relTime } from './lib/format.js';

const VIEW_META = {
  home: { label: 'Home', icon: HomeIcon },
  processes: { label: 'Activity', icon: Activity },
  agents: { label: 'Agents', icon: Bot },
  settings: { label: 'Settings', icon: SettingsIcon },
};

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const [info, setInfo] = useState(null);
  const [studio, setStudio] = useState({ titles: {}, pinned: {}, settings: { theme: 'dark' }, recentCwds: [] });
  const [models, setModels] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [agents, setAgents] = useState([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarView, setSidebarView] = useState('chats');
  const [showSidebar, setShowSidebar] = useState(true);
  const [showInspector, setShowInspector] = useState(() => localStorage.getItem('inspector') !== '0');
  const [sidebarW, setSidebarW] = useState(() => +localStorage.getItem('sidebarW') || 300);
  const [inspectorW, setInspectorW] = useState(() => +localStorage.getItem('inspectorW') || 300);
  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [dragTab, setDragTab] = useState(null);
  const restoredRef = useRef(false);

  const theme = studio.settings.theme || 'dark';
  useEffect(() => { document.documentElement.dataset.theme = theme; window.zot.setTheme(theme); }, [theme]);

  // ---------- data loading ----------
  const refreshSessions = useCallback(async () => {
    setSessionsLoading(true);
    try { setSessions(await window.zot.listSessions()); } finally { setSessionsLoading(false); }
  }, []);
  const refreshAgents = useCallback(async () => {
    setAgentsLoading(true);
    try { setAgents(await window.zot.listAgents()); } finally { setAgentsLoading(false); }
  }, []);

  useEffect(() => {
    (async () => {
      const i = await window.zot.info();
      setInfo(i);
      setStudio(i.state);
      refreshSessions();
      refreshAgents();
      window.zot.models().then(setModels);
    })();
  }, [refreshSessions, refreshAgents]);

  useInterval(() => { if (!document.hidden) refreshSessions(); }, 15000);
  useInterval(() => { if (!document.hidden) refreshAgents(); }, 5000);

  const updateStudio = useCallback(async (patch) => {
    setStudio(s => ({ ...s, ...patch, settings: { ...s.settings, ...(patch.settings || {}) } }));
    await window.zot.setState(patch);
  }, []);

  // ---------- event stream (batched per animation frame) ----------
  useEffect(() => {
    let queue = [];
    let raf = 0;
    const flush = () => { raf = 0; const items = queue; queue = []; if (items.length) dispatch({ type: 'chat/events', items }); };
    const offEv = window.zot.onEvent((p) => { queue.push(p); if (!raf) raf = requestAnimationFrame(flush); });
    const offExit = window.zot.onExit((p) => {
      flush();
      dispatch({ type: 'chat/exit', payload: p });
      setTimeout(() => { refreshSessions(); afterRun(p.chatKey); }, 50);
    });
    return () => { offEv(); offExit(); if (raf) cancelAnimationFrame(raf); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- chat helpers ----------
  const defaultsForNew = useCallback((cwd) => {
    const cfg = (info && info.config) || {};
    const st = studio.settings || {};
    const lastCwd = (studio.recentCwds && studio.recentCwds[0]) || (sessions[0] && sessions[0].cwd);
    return {
      cwd: cwd || st.defaultCwd || lastCwd || (info && info.defaultCwd) || '',
      provider: st.provider || cfg.provider || '',
      model: st.model || cfg.model || '',
      reasoning: cfg.reasoning || '',
    };
  }, [info, studio, sessions]);

  const newChat = useCallback((cwd) => {
    const chat = makeChat(defaultsForNew(cwd));
    dispatch({ type: 'chat/upsert', chat });
    dispatch({ type: 'tab/open', tab: { id: chat.key, type: 'chat', key: chat.key } });
  }, [defaultsForNew]);

  const loadChat = useCallback(async (key, opts = {}) => {
    const ch = stateRef.current.chats[key];
    if (!ch || !ch.sessionPath) return;
    dispatch({ type: 'chat/patch', key, patch: { loading: true } });
    try {
      const data = await window.zot.loadSession(ch.sessionPath, opts);
      const meta = data.lastMeta || data.meta || {};
      dispatch({
        type: 'chat/patch', key, patch: (c) => (c.run ? { loading: false } : {
          messages: data.messages, hiddenBefore: data.hiddenBefore, total: data.total, usage: data.usage, lastUsage: data.lastUsage,
          loaded: true, loading: false,
          cwd: c.cwd || meta.cwd || '', model: c.model || meta.model || '', provider: c.provider || meta.provider || '', alias: c.alias || meta.alias || '',
        }),
      });
    } catch (e) {
      dispatch({ type: 'chat/patch', key, patch: { loading: false, loaded: true, error: 'Could not load session: ' + e.message } });
    }
  }, []);

  const openSession = useCallback((s, { permanent = false } = {}) => {
    const st = stateRef.current;
    const existing = Object.values(st.chats).find(c => c.sessionPath === s.path);
    const key = existing ? existing.key : s.path;
    if (!existing) {
      dispatch({ type: 'chat/upsert', chat: makeChat({ key, sessionPath: s.path, cwd: s.cwd, model: s.model, provider: s.provider, alias: s.alias }) });
    }
    const tabOpen = st.tabs.find(t => t.id === key);
    if (tabOpen) {
      dispatch({ type: 'tab/activate', id: key });
      if (permanent) dispatch({ type: 'tab/pin', id: key });
    } else {
      dispatch({ type: 'tab/open', tab: { id: key, type: 'chat', key, preview: !permanent }, replacePreview: !permanent });
    }
  }, []);

  // Lazy-load chats when their tab becomes active.
  useEffect(() => {
    const tab = state.tabs.find(t => t.id === state.activeTab);
    if (tab && tab.type === 'chat') {
      const ch = state.chats[tab.key];
      if (ch && !ch.loaded && !ch.loading) loadChat(ch.key);
    }
  }, [state.activeTab, state.tabs, state.chats, loadChat]);

  const sendPrompt = useCallback(async (key, text) => {
    const ch = stateRef.current.chats[key];
    if (!ch) return;
    if (ch.run) {
      dispatch({ type: 'chat/patch', key, patch: c => ({ queue: [...c.queue, text] }) });
      return;
    }
    const runId = uid();
    dispatch({ type: 'tab/pin', id: key });
    dispatch({
      type: 'chat/patch', key, patch: c => ({
        error: null, stderr: '', stopped: false,
        messages: [...c.messages, { role: 'user', time: new Date().toISOString(), blocks: [{ type: 'text', text }], pending: true }],
        run: { runId, started: Date.now(), status: 'starting', step: 0, prompt: text.slice(0, 200) },
        live: null,
      }),
    });
    const res = await window.zot.startRun({
      runId, chatKey: key, prompt: text, cwd: ch.cwd, provider: ch.provider || undefined, model: ch.model || undefined,
      reasoning: ch.reasoning || undefined, sessionPath: ch.sessionPath || undefined, alias: ch.sessionPath ? undefined : ch.alias || undefined,
    });
    if (!res.ok) {
      dispatch({ type: 'chat/patch', key, patch: c => ({ run: null, error: res.error || 'Failed to start zot', messages: c.messages.map(m => (m.pending ? { ...m, pending: false, failed: true } : m)) }) });
    } else if (res.alias) {
      dispatch({ type: 'chat/patch', key, patch: { alias: res.alias } });
    }
  }, []);

  const afterRun = useCallback((key) => {
    const ch = stateRef.current.chats[key];
    if (!ch || ch.run || !ch.queue.length || ch.error) return;
    const [next, ...rest] = ch.queue;
    dispatch({ type: 'chat/patch', key, patch: { queue: rest } });
    setTimeout(() => sendPrompt(key, next), 30);
  }, [sendPrompt]);

  const stopRun = useCallback((key) => {
    const ch = stateRef.current.chats[key];
    if (!ch || !ch.run) return;
    dispatch({ type: 'chat/patch', key, patch: { stopped: true, queue: [] } });
    window.zot.stopRun(ch.run.runId);
  }, []);

  const patchChat = useCallback((key, patch) => dispatch({ type: 'chat/patch', key, patch }), []);

  const closeTab = useCallback((id) => {
    const tab = stateRef.current.tabs.find(t => t.id === id);
    dispatch({ type: 'tab/close', id });
    if (tab && tab.type === 'chat') {
      const ch = stateRef.current.chats[tab.key];
      if (ch && !ch.run && !ch.sessionPath) dispatch({ type: 'chat/remove', key: ch.key });
      else if (ch && !ch.run && ch.loaded) dispatch({ type: 'chat/patch', key: ch.key, patch: { loaded: false, messages: [] } });
    }
  }, []);

  const openView = useCallback((view) => dispatch({ type: 'tab/open', tab: { id: 'view:' + view, type: view } }), []);
  const openAgent = useCallback((a) => dispatch({ type: 'tab/open', tab: { id: 'agent:' + a.id, type: 'agent', agentId: a.id } }), []);

  const openTerminal = useCallback((target) => {
    window.zot.openTerminal({ cwd: target.cwd, sessionPath: target.sessionPath || target.path });
    toast('Opening zot in a terminal…');
  }, []);

  const exportChat = useCallback(async (path, title) => {
    const r = await window.zot.exportMarkdown(path, title);
    if (r.ok) toast('Exported to ' + baseName(r.path));
  }, []);

  // ---------- persist & restore open tabs ----------
  useEffect(() => {
    if (!info || restoredRef.current) return;
    restoredRef.current = true;
    const saved = (info.state && info.state.openTabs) || [];
    let first = null;
    for (const t of saved) {
      if (t.type === 'chat' && t.sessionPath) {
        dispatch({ type: 'chat/upsert', chat: makeChat({ key: t.sessionPath, sessionPath: t.sessionPath }) });
        dispatch({ type: 'tab/open', tab: { id: t.sessionPath, type: 'chat', key: t.sessionPath } });
        first = first || t.sessionPath;
      } else if (VIEW_META[t.type]) {
        dispatch({ type: 'tab/open', tab: { id: 'view:' + t.type, type: t.type } });
      }
    }
    if (!saved.length) openView('home');
    else if (info.state.activeTab) dispatch({ type: 'tab/activate', id: info.state.activeTab });
  }, [info, openView]);

  useEffect(() => {
    if (!restoredRef.current) return undefined;
    const t = setTimeout(() => {
      const openTabs = state.tabs.map(tab => {
        if (tab.type === 'chat') { const ch = state.chats[tab.key]; return ch && ch.sessionPath ? { type: 'chat', sessionPath: ch.sessionPath } : null; }
        if (VIEW_META[tab.type]) return { type: tab.type };
        return null;
      }).filter(Boolean);
      const at = state.tabs.find(x => x.id === state.activeTab);
      const activeTab = at && at.type === 'chat' ? (state.chats[at.key] && state.chats[at.key].sessionPath) : state.activeTab;
      window.zot.setState({ openTabs, activeTab });
    }, 800);
    return () => clearTimeout(t);
  }, [state.tabs, state.activeTab, state.chats]);

  // ---------- derived ----------
  const activeTab = state.tabs.find(t => t.id === state.activeTab) || null;
  const activeChat = activeTab && activeTab.type === 'chat' ? state.chats[activeTab.key] : null;
  const sessionByPath = useMemo(() => new Map(sessions.map(s => [s.path, s])), [sessions]);
  const runningPaths = useMemo(() => new Set(Object.values(state.chats).filter(c => c.run && c.sessionPath).map(c => c.sessionPath)), [state.chats]);
  const runningCount = Object.values(state.chats).filter(c => c.run).length;
  const runningAgents = agents.filter(a => a.status === 'running').length;

  const chatTitle = useCallback((ch) => {
    if (!ch) return '';
    if (ch.sessionPath) {
      const s = sessionByPath.get(ch.sessionPath);
      if (studio.titles[ch.sessionPath]) return studio.titles[ch.sessionPath];
      if (s) return sessionTitle(s, studio.titles);
    }
    const firstUser = ch.messages.find(m => m.role === 'user');
    const t = firstUser && firstUser.blocks.find(b => b.type === 'text');
    if (t) return t.text.replace(/\s+/g, ' ').slice(0, 80);
    return ch.sessionPath ? (ch.alias || 'Chat') : 'New chat';
  }, [sessionByPath, studio.titles]);

  const tabLabel = (tab) => {
    if (tab.type === 'chat') return chatTitle(state.chats[tab.key]);
    if (tab.type === 'agent') return tab.agentId;
    return VIEW_META[tab.type] ? VIEW_META[tab.type].label : tab.type;
  };

  // ---------- rename / delete ----------
  const startRename = (path) => setRenaming({ path, value: studio.titles[path] || chatTitle(Object.values(state.chats).find(c => c.sessionPath === path)) || sessionTitle(sessionByPath.get(path), studio.titles) });
  const commitRename = () => {
    const titles = { ...studio.titles };
    const v = renaming.value.trim();
    if (v) titles[renaming.path] = v; else delete titles[renaming.path];
    updateStudio({ titles });
    setRenaming(null);
  };
  const confirmDelete = async () => {
    const path = deleting.path;
    setDeleting(null);
    const r = await window.zot.trashSession(path);
    if (!r.ok) { toast(r.error || 'Delete failed', 'danger'); return; }
    for (const ch of Object.values(stateRef.current.chats)) if (ch.sessionPath === path) closeTab(ch.key);
    toast('Chat moved to trash');
    refreshSessions();
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      const st = stateRef.current;
      if (k === 'k' || (e.shiftKey && k === 'p')) { e.preventDefault(); setPaletteOpen(o => !o); }
      else if (k === 'n') { e.preventDefault(); newChat(); }
      else if (k === 'w') { e.preventDefault(); if (st.activeTab) closeTab(st.activeTab); }
      else if (k === 'b') { e.preventDefault(); setShowSidebar(s => !s); }
      else if (k === 'i') { e.preventDefault(); setShowInspector(s => { localStorage.setItem('inspector', s ? '0' : '1'); return !s; }); }
      else if (k === ',') { e.preventDefault(); openView('settings'); }
      else if (e.shiftKey && k === 'f') { e.preventDefault(); setShowSidebar(true); setSidebarView('chats'); setTimeout(() => window.dispatchEvent(new Event('zot:focus-search')), 30); }
      else if (k === 'tab' && st.tabs.length > 1) {
        e.preventDefault();
        const i = st.tabs.findIndex(t => t.id === st.activeTab);
        const n = (i + (e.shiftKey ? -1 : 1) + st.tabs.length) % st.tabs.length;
        dispatch({ type: 'tab/activate', id: st.tabs[n].id });
      } else if (/^[1-9]$/.test(k)) {
        const t = st.tabs[+k - 1];
        if (t) { e.preventDefault(); dispatch({ type: 'tab/activate', id: t.id }); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newChat, closeTab, openView]);

  // ---------- palette commands ----------
  const commands = useMemo(() => {
    const list = [
      { id: 'new', label: 'New chat', icon: MessageSquarePlus, hint: 'Ctrl N', run: () => newChat() },
      { id: 'home', label: 'Go to Home', icon: HomeIcon, run: () => openView('home') },
      { id: 'activity', label: 'Show background activity / processes', icon: Activity, keywords: 'running tasks', run: () => openView('processes') },
      { id: 'agents', label: 'Show swarm agents', icon: Bot, keywords: 'subagents', run: () => openView('agents') },
      { id: 'settings', label: 'Open settings', icon: SettingsIcon, hint: 'Ctrl ,', run: () => openView('settings') },
      { id: 'theme', label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`, icon: theme === 'dark' ? Sun : Moon, run: () => updateStudio({ settings: { theme: theme === 'dark' ? 'light' : 'dark' } }) },
      { id: 'sidebar', label: 'Toggle sidebar', icon: PanelLeft, hint: 'Ctrl B', run: () => setShowSidebar(s => !s) },
      { id: 'inspector', label: 'Toggle inspector', icon: PanelRight, hint: 'Ctrl I', run: () => setShowInspector(s => !s) },
      { id: 'refresh', label: 'Refresh chat history', icon: RefreshCw, run: () => refreshSessions() },
      { id: 'search', label: 'Search inside all chats', icon: Search, hint: 'Ctrl Shift F', run: () => { setShowSidebar(true); setSidebarView('chats'); setTimeout(() => window.dispatchEvent(new Event('zot:focus-search')), 30); } },
    ];
    for (const c of (studio.recentCwds || []).slice(0, 6)) {
      list.push({ id: 'new-in-' + c, label: `New chat in ${baseName(c)}`, sub: c, icon: FolderOpen, keywords: c, run: () => newChat(c) });
    }
    if (activeChat) {
      if (activeChat.sessionPath) {
        list.push({ id: 'term', label: 'Continue this chat in terminal', icon: SquareTerminal, run: () => openTerminal(activeChat) });
        list.push({ id: 'rename', label: 'Rename this chat', icon: Pencil, run: () => startRename(activeChat.sessionPath) });
        list.push({ id: 'export', label: 'Export this chat as Markdown', icon: Download, run: () => exportChat(activeChat.sessionPath, chatTitle(activeChat)) });
        list.push({ id: 'del', label: 'Delete this chat', icon: Trash2, run: () => setDeleting({ path: activeChat.sessionPath }) });
      }
      if (activeChat.run) list.push({ id: 'stop', label: 'Stop generating', icon: X, hint: 'Esc', run: () => stopRun(activeChat.key) });
    }
    return list;
  }, [newChat, openView, theme, updateStudio, refreshSessions, studio.recentCwds, activeChat, openTerminal, exportChat, chatTitle, stopRun]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- render ----------
  const renderMain = () => {
    if (!activeTab) {
      return (
        <div className="page center">
          <div className="empty">
            <div className="welcome-logo">z</div>
            <div className="empty-title">No open tabs</div>
            <button className="btn primary" onClick={() => newChat()}><MessageSquarePlus size={15} /> New chat</button>
          </div>
        </div>
      );
    }
    if (activeTab.type === 'home') {
      return <Home info={info} sessions={sessions} titles={studio.titles} agents={agents} chats={state.chats}
        onNew={() => newChat()} onNewIn={c => newChat(c)} onOpenSession={s => openSession(s, { permanent: true })} onOpenView={openView} />;
    }
    if (activeTab.type === 'processes') {
      return <ProcessesView chats={state.chats} agents={agents} onOpenChat={key => dispatch({ type: 'tab/open', tab: { id: key, type: 'chat', key } })}
        onStopRun={stopRun} onOpenAgent={openAgent} refreshAgents={refreshAgents} />;
    }
    if (activeTab.type === 'agents') return <AgentsView agents={agents} loading={agentsLoading} onRefresh={refreshAgents} onOpenAgent={openAgent} />;
    if (activeTab.type === 'settings') {
      return <Settings info={info} settings={studio.settings} models={models} onChange={(s) => updateStudio({ settings: s })} />;
    }
    if (activeTab.type === 'agent') {
      const a = agents.find(x => x.id === activeTab.agentId);
      if (!a) return <div className="page center"><Spinner /></div>;
      return <AgentDetail agent={a} onRemoved={() => { closeTab(activeTab.id); refreshAgents(); }}
        onOpenTerminal={(ag) => window.zot.openTerminal({ cwd: ag.cwd, sessionPath: ag.sessionPath })} />;
    }
    if (activeTab.type === 'chat' && activeChat) {
      return (
        <div className="chat-split">
          <ChatView
            key={activeChat.key}
            chat={activeChat}
            title={chatTitle(activeChat)}
            models={models}
            recentCwds={studio.recentCwds}
            active
            onSend={t => sendPrompt(activeChat.key, t)}
            onStop={() => stopRun(activeChat.key)}
            onPatch={p => patchChat(activeChat.key, p)}
            onRename={() => startRename(activeChat.sessionPath)}
            onDelete={() => setDeleting({ path: activeChat.sessionPath })}
            onLoadAll={() => loadChat(activeChat.key, { limit: 100000 })}
            onOpenTerminal={() => openTerminal(activeChat)}
            onExport={() => exportChat(activeChat.sessionPath, chatTitle(activeChat))}
          />
          {showInspector && (
            <>
              <Resizer side="left" onResize={(d, done) => {
                const w = Math.max(240, Math.min(520, inspectorW + d));
                if (done) { setInspectorW(w); localStorage.setItem('inspectorW', w); } else document.documentElement.style.setProperty('--inspector-w', w + 'px');
              }} />
              <Inspector chat={activeChat} models={models} session={activeChat.sessionPath ? sessionByPath.get(activeChat.sessionPath) : null} />
            </>
          )}
        </div>
      );
    }
    return null;
  };

  const activePath = activeChat && activeChat.sessionPath;

  return (
    <div className="app" style={{ '--sidebar-w': sidebarW + 'px', '--inspector-w': inspectorW + 'px' }}>
      <div className="titlebar">
        <div className="tb-brand"><span className="tb-logo">z</span> Zot Studio</div>
        <button className="command-center" onClick={() => setPaletteOpen(true)}>
          <Search size={13} /> <span>Search chats, commands…</span> <span className="kbd-hint">Ctrl K</span>
        </button>
        <div className="tb-right">
          {runningCount > 0 && <span className="tb-running"><span className="pulse" /> {runningCount} running</span>}
        </div>
      </div>

      <div className="body">
        <nav className="activitybar">
          <button className={`ab-btn ${showSidebar && sidebarView === 'chats' ? 'on' : ''}`} title="Chats" onClick={() => { if (sidebarView === 'chats') setShowSidebar(s => !s); else { setSidebarView('chats'); setShowSidebar(true); } }}>
            <MessagesSquare size={20} strokeWidth={1.6} />
          </button>
          <button className={`ab-btn ${showSidebar && sidebarView === 'agents' ? 'on' : ''}`} title="Swarm agents" onClick={() => { if (sidebarView === 'agents') setShowSidebar(s => !s); else { setSidebarView('agents'); setShowSidebar(true); } }}>
            <Bot size={20} strokeWidth={1.6} />{runningAgents > 0 && <span className="ab-badge">{runningAgents}</span>}
          </button>
          <button className={`ab-btn ${activeTab && activeTab.type === 'processes' ? 'on' : ''}`} title="Activity & processes" onClick={() => openView('processes')}>
            <Activity size={20} strokeWidth={1.6} />{runningCount > 0 && <span className="ab-badge accent">{runningCount}</span>}
          </button>
          <div className="grow" />
          <button className="ab-btn" title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={() => updateStudio({ settings: { theme: theme === 'dark' ? 'light' : 'dark' } })}>
            {theme === 'dark' ? <Sun size={19} strokeWidth={1.6} /> : <Moon size={19} strokeWidth={1.6} />}
          </button>
          <button className={`ab-btn ${activeTab && activeTab.type === 'home' ? 'on' : ''}`} title="Home" onClick={() => openView('home')}><HomeIcon size={19} strokeWidth={1.6} /></button>
          <button className={`ab-btn ${activeTab && activeTab.type === 'settings' ? 'on' : ''}`} title="Settings (Ctrl ,)" onClick={() => openView('settings')}><SettingsIcon size={19} strokeWidth={1.6} /></button>
        </nav>

        {showSidebar && (
          <>
            {sidebarView === 'chats'
              ? (
                <Sidebar sessions={sessions} loading={sessionsLoading} titles={studio.titles} pinned={studio.pinned || {}} activePath={activePath}
                  runningPaths={runningPaths}
                  onOpen={s => openSession(s)} onOpenPermanent={s => openSession(s, { permanent: true })} onNew={() => newChat()}
                  onRename={s => startRename(s.path)} onDelete={s => setDeleting({ path: s.path })}
                  onTogglePin={s => { const pinned = { ...(studio.pinned || {}) }; if (pinned[s.path]) delete pinned[s.path]; else pinned[s.path] = true; updateStudio({ pinned }); }}
                  onRefresh={refreshSessions} onTerminal={s => openTerminal(s)} onExport={s => exportChat(s.path, sessionTitle(s, studio.titles))}
                  agentsCount={agents.length} runningAgents={runningAgents} />
              )
              : (
                <aside className="sidebar">
                  <div className="sidebar-top">
                    <div className="side-title"><Bot size={15} /> Swarm agents <Badge>{agents.length}</Badge></div>
                    <button className="btn sm full" onClick={() => openView('agents')}>Open agents dashboard</button>
                  </div>
                  <div className="sidebar-list">
                    {agents.length === 0 && <div className="sidebar-empty">No agents yet</div>}
                    {agents.map(a => (
                      <div key={a.id} className={`srow ${activeTab && activeTab.agentId === a.id ? 'active' : ''}`} onClick={() => openAgent(a)} title={a.task}>
                        <div className={`agent-dot st-${a.status}`}>{a.status === 'running' && <span className="pulse" />}</div>
                        <div className="srow-main">
                          <div className="srow-title">{a.task.replace(/\s+/g, ' ').slice(0, 90)}</div>
                          <div className="srow-meta"><span>{baseName(a.cwd)}</span><span>·</span><span>{a.status}</span><span>·</span><span>{relTime(a.updated)}</span></div>
                        </div>
                      </div>
                    ))}
                  </div>
                </aside>
              )}
            <Resizer onResize={(d, done) => {
              const w = Math.max(220, Math.min(520, sidebarW + d));
              if (done) { setSidebarW(w); localStorage.setItem('sidebarW', w); } else document.querySelector('.app').style.setProperty('--sidebar-w', w + 'px');
            }} />
          </>
        )}

        <main className="main">
          <div className="tabs" onDoubleClick={e => { if (e.target.classList.contains('tabs')) newChat(); }}>
            {state.tabs.map(tab => {
              const ch = tab.type === 'chat' ? state.chats[tab.key] : null;
              const Icon = tab.type === 'chat' ? MessageSquare : tab.type === 'agent' ? Bot : (VIEW_META[tab.type] || {}).icon || MessageSquare;
              return (
                <div key={tab.id} className={`tab ${tab.id === state.activeTab ? 'on' : ''} ${tab.preview ? 'preview' : ''} ${dragTab === tab.id ? 'dragging' : ''}`}
                  draggable onDragStart={() => setDragTab(tab.id)} onDragEnd={() => setDragTab(null)}
                  onDragOver={e => { e.preventDefault(); if (dragTab && dragTab !== tab.id) dispatch({ type: 'tab/move', id: dragTab, before: tab.id }); }}
                  onClick={() => dispatch({ type: 'tab/activate', id: tab.id })}
                  onDoubleClick={() => dispatch({ type: 'tab/pin', id: tab.id })}
                  onAuxClick={e => { if (e.button === 1) closeTab(tab.id); }}
                  title={tabLabel(tab)}>
                  {ch && ch.run ? <Spinner size={12} /> : <Icon size={13} className="tab-icon" />}
                  <span className="tab-label">{tabLabel(tab)}</span>
                  {ch && ch.error && !ch.run && <Circle size={7} className="tab-err" fill="currentColor" />}
                  <button className="tab-close" onClick={e => { e.stopPropagation(); closeTab(tab.id); }}><X size={13} /></button>
                </div>
              );
            })}
            <button className="tab-new" title="New chat (Ctrl N)" onClick={() => newChat()}><MessageSquarePlus size={15} /></button>
            <div className="grow" />
            {activeChat && (
              <button className={`icon-btn tabs-right ${showInspector ? 'active' : ''}`} title="Toggle inspector (Ctrl I)"
                onClick={() => setShowInspector(s => { localStorage.setItem('inspector', s ? '0' : '1'); return !s; })}><PanelRight size={15} /></button>
            )}
          </div>
          <div className="content">{renderMain()}</div>
        </main>
      </div>

      <footer className="statusbar">
        <span className="sb-item"><span className={`sb-dot ${info && !/not found/.test(info.version) ? 'ok' : 'bad'}`} /> {info ? info.version.split(' (')[0] : 'zot'}</span>
        <button className="sb-item btnlike" onClick={() => openView('processes')}>{runningCount > 0 ? <Spinner size={10} /> : <Activity size={11} />} {runningCount} running</button>
        <button className="sb-item btnlike" onClick={() => openView('agents')}><Bot size={11} /> {runningAgents} active agents</button>
        <div className="grow" />
        {activeChat && activeChat.cwd && <span className="sb-item" title={activeChat.cwd}><FolderOpen size={11} /> {baseName(activeChat.cwd)}</span>}
        {activeChat && activeChat.model && <span className="sb-item"><Cpu size={11} /> {modelLabel(activeChat.model)}</span>}
        {activeChat && activeChat.usage && <span className="sb-item"><Coins size={11} /> {money(activeChat.usage.cost)}</span>}
      </footer>

      {paletteOpen && <Palette commands={commands} sessions={sessions} titles={studio.titles} onOpenSession={s => openSession(s, { permanent: true })} onClose={() => setPaletteOpen(false)} />}

      {renaming && (
        <Modal title="Rename chat" onClose={() => setRenaming(null)} actions={<>
          <button className="btn" onClick={() => setRenaming(null)}>Cancel</button>
          <button className="btn primary" onClick={commitRename}>Save</button>
        </>}>
          <input className="input full" autoFocus value={renaming.value} onChange={e => setRenaming(r => ({ ...r, value: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') commitRename(); }} />
          <div className="hint">The title is stored by Studio. Leave it empty to use the first prompt.</div>
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete chat?" onClose={() => setDeleting(null)} actions={<>
          <button className="btn" onClick={() => setDeleting(null)}>Cancel</button>
          <button className="btn danger" onClick={confirmDelete}><Trash2 size={14} /> Move to trash</button>
        </>}>
          <b>{sessionTitle(sessionByPath.get(deleting.path), studio.titles)}</b>
          <div className="hint">The session file is moved to the recycle bin, so you can still restore it.</div>
        </Modal>
      )}
      <Toasts />
    </div>
  );
}
