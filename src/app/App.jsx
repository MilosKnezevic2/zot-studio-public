// Zot Studio: the real application shell. Design comes from the approved mockup; every action here is real.
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileDiff, Monitor, GitBranch, PanelLeft, Search, SquarePen, CircleCheck, Images, MonitorSmartphone, LoaderCircle, Square, Inbox, FolderPlus,
  Terminal, Settings as SettingsIcon, KeyRound, TriangleAlert, Download, FolderOpen, RefreshCw, Moon, MessageSquare, Play, AppWindow, Pause, ListTodo,
} from 'lucide-react';
import { I, Pop, MenuItem, Kbd, setNotifier, Resizer, ErrorBoundary, useStoredNumber, useSize, store, Probe } from '../ui/ui.jsx';
import { applyTheme, savedThemeId, getTheme } from '../ui/themes.js';
import { loadMyDevices } from '../ui/devices.js';
import { reducer as baseReducer, initialState, makeChat, uid } from '../store.js';
import { api, on } from './api.js';
import { defaultEffort, effortsFor, findModel } from './models.js';
import Sidebar from './Sidebar.jsx';
import { Thread, Composer, ModelMenu, NewChat, QualityCard, AfterTask, Since, stripStudioContext } from './Chat.jsx';
import NewProjectModal from './NewProject.jsx';
import MediaLibrary from './Media.jsx';
import SettingsModal from './Settings.jsx';
import { useGit, StatusBar, ChangesPanel, GitPanel, BranchPicker } from './GitUI.jsx';
import { useTasks, TasksPanel, TaskStrip, openCount } from './Tasks.jsx';
import { useDev, DevPill, useSiteScan, PreviewPanel, ResponsiveBoard, DeviceManager, reportView, problemsOf } from './PreviewUI.jsx';

function reducer(state, action) {
  if (action.type === 'chat/rekey') {
    const ch = state.chats[action.from];
    if (!ch) return state;
    const chats = { ...state.chats };
    delete chats[action.from];
    chats[action.to] = { ...ch, key: action.to, sessionPath: action.to };
    return { ...state, chats };
  }
  return baseReducer(state, action);
}
const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };
// When a dialog or menu closes, the keyboard focus goes back to what had it before (the button that opened it), so a
// keyboard or screen reader user is not dropped at the top of the page.
// The dialog's own autofocus runs before this effect, so the opener is remembered when it is pressed: the last control
// outside an overlay that got the focus or a click. (focusin alone is not enough: a window without the operating
// system's focus gets no focus events.)
let lastOpener = null;
const inOverlay = (el) => !!(el && el.closest && el.closest('.scrim, .pop, [role=dialog], .modal'));
const remember = (e) => { const t = e.target && e.target.closest ? e.target.closest('button, a[href], input, textarea, [tabindex]') : null; if (t && !inOverlay(t)) lastOpener = t; };
if (typeof window !== 'undefined') { window.addEventListener('focusin', remember, true); window.addEventListener('pointerdown', remember, true); window.addEventListener('click', remember, true); window.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || ((e.ctrlKey || e.metaKey) && /^[kn,]$/i.test(e.key))) remember({ target: document.activeElement }); }, true); }
function opener() {
  const a = document.activeElement;
  if (a && a !== document.body && !inOverlay(a)) return a;
  return lastOpener && lastOpener.isConnected ? lastOpener : null;
}
function useRestoreFocus(open) {
  const before = useRef(null);
  useEffect(() => {
    if (open) { before.current = opener(); return undefined; }
    const el = before.current;
    before.current = null;
    if (el && el.isConnected && typeof el.focus === 'function') {
      // After the closing render: only when nothing else took the focus meanwhile.
      const t = setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) { try { el.focus({ preventScroll: true }); } catch { /* gone */ } } }, 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open]);
}
const issuesText = (issues) => issues.map(i => `${i.path} -> ${i.label} ${i.msg} (at ${(i.widths || []).join(', ')} px) [${i.sel}]`).join('\n');

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [info, setInfo] = useState(null);
  const [projects, setProjects] = useState([]);
  const [chatList, setChatList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [models, setModels] = useState(null);
  const [settings, setSettings] = useState({});
  const [, setProjectIdRaw] = useState(null);
  const [chatKey, setChatKey] = useState(null);
  const [draft, setDraft] = useState({ projectId: null, parent: null });
  const [draftModel, setDraftModel] = useState(() => store.get('zs.model', null));
  const [panel, setPanel] = useState(null);
  const [panelFile, setPanelFile] = useState(null);
  const [view, setView] = useState('chat');
  const [mediaPid, setMediaPid] = useState(null);
  const [mediaCount, setMediaCount] = useState(0);
  const [sidebar, setSidebar] = useState(true);
  const [pop, setPop] = useState(null);
  const [palette, setPalette] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newProject, setNewProject] = useState(null); // true | { attach: project }
  const [devMgr, setDevMgr] = useState(false);
  const [myDevices, setMyDevices] = useState(loadMyDevices);
  const [themeId, setThemeId] = useState(savedThemeId);
  const [toasts, setToasts] = useState([]); // [{ id, text }], newest last, at most 3 on screen
  const [notices, setNotices] = useState([]);
  // Tests trip one region's error boundary (window.__zsCrash = 'sidebar' and so on) and ask for a render with this event.
  const [, setProbeTick] = useState(0);
  useEffect(() => { const f = () => setProbeTick(n => n + 1); window.addEventListener('zs-probe', f); return () => window.removeEventListener('zs-probe', f); }, []);
  const [seed, setSeed] = useState(null);
  const [seo, setSeo] = useState({ loading: false, result: null, error: '' });
  const [runs, setRuns] = useState([]);
  const [sideW, setSideW] = useStoredNumber('zs.sideW', 288, 220, 520);
  const [previewW, setPreviewW] = useStoredNumber('zs.panelW.preview', 720, 340, 3000);
  const [otherW, setOtherW] = useStoredNumber('zs.panelW.other', 560, 340, 3000);
  const contentRef = useRef(null), appRef = useRef(null);
  const contentSize = useSize(contentRef), appSize = useSize(appRef);
  const toastTimers = useRef(new Map()), escAt = useRef(0);
  useRestoreFocus(!!pop);
  useRestoreFocus(!!palette);
  useRestoreFocus(!!settingsOpen);
  useRestoreFocus(!!newProject);
  useRestoreFocus(!!devMgr);

  // Messages stack instead of replacing each other, so a second action never hides what the first one said.
  const toast = useCallback((m, ms) => {
    if (!m) return;
    const text = String(m).slice(0, 400);
    const id = Math.random().toString(36).slice(2);
    setToasts(list => [...list.filter(t => t.text !== text), { id, text }].slice(-3));
    const life = typeof ms === 'number' && ms >= 1000 && ms <= 30000 ? ms : 4200;
    toastTimers.current.set(id, setTimeout(() => { toastTimers.current.delete(id); setToasts(list => list.filter(t => t.id !== id)); }, life));
  }, []);
  // Something Studio noticed for the person (awareness:alert). The same text is shown at most once a minute.
  const alertSeen = useRef(new Map());
  useEffect(() => on('awareness:alert', (p) => {
    if (!p || typeof p.text !== 'string' || !p.text.trim()) return;
    const text = p.text.trim(), now = Date.now(), seen = alertSeen.current;
    for (const [t, at] of seen) if (now - at >= 60000) seen.delete(t);
    if (seen.has(text)) return;
    seen.set(text, now);
    toast(text, p.level === 'warn' ? 9000 : undefined);
  }), [toast]);
  // Tests only: lets a step file show messages directly.
  useEffect(() => { if (info && info.testing) window.__zsToast = toast; }, [info, toast]);
  useEffect(() => { setNotifier(toast); const timers = toastTimers.current; return () => { for (const t of timers.values()) clearTimeout(t); timers.clear(); }; }, [toast]);
  useEffect(() => { applyTheme(themeId); }, [themeId]);

  /* ------------------------------------------------------------- loading */
  const refreshProjects = useCallback(async () => { const r = await api('projects:list', {}); if (r.ok) setProjects(r.projects || []); return r; }, []);
  const refreshChats = useCallback(async () => {
    const r = await api('chats:list', {});
    if (r.ok) {
      setChatList(r.chats || []);
      // A chat renamed on disk (sidebar, another window) gets the new name in the window's own copy too.
      for (const it of r.chats || []) { const c = stateRef.current.chats[it.key]; if (c && it.title && c.title !== it.title) dispatch({ type: 'chat/patch', key: it.key, patch: { title: it.title } }); }
    }
    return r;
  }, []);
  const refreshAll = useCallback(async () => { await refreshProjects(); await refreshChats(); }, [refreshProjects, refreshChats]);
  const loadModels = useCallback(async (refresh) => { const r = await api('cfg:models', { refresh: !!refresh }); setModels(r.ok ? (r.models || []) : []); return r; }, []);
  const loadSettings = useCallback(async () => { const r = await api('cfg:studioGet', {}); if (r.ok && r.settings) setSettings(r.settings); }, []);
  const loadInfo = useCallback(async (recheck) => { if (recheck) await api('app:recheck', {}); const r = await api('app:info', {}); if (r.ok) setInfo(r); return r; }, []);
  // The default model chosen in Settings (zot's config.json) is followed by the NEXT new chat, unless the person picked
  // a model for the draft by hand in this session. A chat that already exists keeps its own model (it uses chat.*).
  const draftPicked = useRef(false);
  const modelsRef = useRef(null);
  const applyDefaultModel = useCallback(async (fresh) => {
    if (draftPicked.current) return;
    const cfg = await api('cfg:getConfig', {});
    const c = (cfg && cfg.ok !== false && (cfg.config || cfg)) || {};
    if (draftPicked.current || typeof c.provider !== 'string' || typeof c.model !== 'string' || !c.provider || !c.model) return;
    // A default that zot no longer offers (provider disabled, model gone) is not forced on the draft.
    const list = Array.isArray(fresh) ? fresh : modelsRef.current;
    if (Array.isArray(list) && list.length && !list.some(x => x.provider === c.provider && x.id === c.model)) return;
    setDraftModel(m => (m && m.provider === c.provider && m.model === c.model ? m : { provider: c.provider, model: c.model, reasoning: defaultEffort(c.provider) }));
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const i = await loadInfo(false);
      await refreshAll();
      // Read the last open project before anything can overwrite it.
      const last = await api('ui:get', { key: 'last' });
      if (!alive) return;
      if (last && last.value && typeof last.value === 'object') { const lp = last.value.projectId; if (lp) { setProjectIdRaw(lp); setDraft(d => (d.projectId || d.parent ? d : { projectId: lp, parent: null })); } }
      setLoading(false);
      loadSettings();
      if (i && i.zotFound) {
        // The model list first, then the default from Settings: otherwise the "first model of the list" fallback could
        // fill the draft before the default is known, and a new chat after a restart would ignore the default.
        const ml = await loadModels(false);
        if (alive) await applyDefaultModel(ml && ml.ok ? ml.models || [] : null);
      }
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Problems with Studio's own saved data (could not be read, cannot be saved): always shown until dismissed.
  useEffect(() => {
    let alive = true;
    const load = () => api('app:notices', {}).then(r => { if (alive && r.ok && Array.isArray(r.notices)) setNotices(r.notices); });
    load();
    const off = on('app:notice', load);
    return () => { alive = false; off(); };
  }, []);
  // A newer Studio was downloaded from GitHub and checked: one quiet line until it installs (by itself when Studio
  // is idle, or on close) or is put away for this session.
  const [update, setUpdate] = useState(null);
  useEffect(() => {
    const take = (v) => { if (v) setUpdate(u => (u && u.hidden === v ? u : { version: v })); };
    api('update:last').then(r => take(r && r.last && r.last.ready && r.last.readyVersion));
    return on('update:ready', (p) => take(p && p.version));
  }, []);
  // Project checks and the AI tester, per chat: { [chatKey]: { checks: {...}, review: {...} } }.
  const [after, setAfter] = useState({});
  const putAfter = useCallback((key, kind, patch) => setAfter(m => ({ ...m, [key]: { ...(m[key] || {}), [kind]: { ...((m[key] || {})[kind] || {}), ...patch } } })), []);
  useEffect(() => {
    const offs = [
      on('checks:progress', (p) => { if (p && p.chatKey) putAfter(p.chatKey, 'checks', { running: true, done: p.done, total: p.total, current: p.current || '', error: '' }); }),
      on('review:progress', (p) => { if (p && p.chatKey) putAfter(p.chatKey, 'review', { running: true, steps: p.steps || 0, tool: p.tool || '' }); }),
      on('run:budget', (p) => { if (p && p.text) toast(p.text); }), // a warning only: zot keeps working
      on('zotUpdate:done', (p) => { if (p && p.version) toast(`zot updated to ${p.version}`); loadInfo(true); loadModels(true); }),
      // zot did not know the chosen model and runs with its default instead (it can cost more).
      on('run:model', (p) => { if (p && p.text) toast(p.text, 12000); }),
      on('run:paused', (p) => { if (p && p.chatKey) dispatch({ type: 'chat/patch', key: p.chatKey, patch: (x) => (x.run ? { run: { ...x.run, paused: !!p.paused } } : {}) }); }),
    ];
    return () => offs.forEach(f => f());
  }, [putAfter, toast, loadInfo, loadModels]);
  const dismissNotice = (id) => { setNotices(n => n.filter(x => x.id !== id)); api('app:noticeDismiss', { id }); };

  useEffect(() => {
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(refreshChats, 400); };
    const offs = [
      on('chats:changed', later), on('projects:changed', () => refreshProjects()),
      on('settings:changed', () => { loadSettings(); applyDefaultModel(); }), on('cfg:authChanged', () => loadModels(true)),
      on('run:list', (p) => setRuns((p && p.runs) || [])),
      on('run:events', (p) => { if (p && p.items) dispatch({ type: 'chat/events', items: p.items }); }),
      on('run:exit', (p) => onExit.current(p)),
      on('tasks:run', (p) => onTaskRun.current(p)),
    ];
    api('run:list', {}).then(r => { if (r.ok) setRuns(r.runs || []); });
    return () => { clearTimeout(t); offs.forEach(f => f()); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------------------------------------------------- derived */
  const chat = chatKey ? state.chats[chatKey] || null : null;
  const listItem = chatKey ? chatList.find(c => c.key === chatKey) : null;
  const pid = chat ? (chat.projectId ?? null) : draft.projectId;
  const project = pid ? projects.find(p => p.id === pid && !p.archived) || null : null;
  // One project folder can hold several sites or apps. The dev server, preview and checks follow the one the open
  // chat works on (worked out from the files zot wrote, or picked by hand); a new chat uses the last one picked.
  const [appsOf, setAppsOf] = useState({}); // project id -> [{ sub, cmd, framework, defaultPort }]
  const [appOfChat, setAppOfChat] = useState({}); // chat key -> sub, answers of chats:app
  const asked = useRef(new Set());
  const projPath = project ? project.path : '';
  const loadApps = useCallback(async (p) => {
    if (!p || p.missing) return;
    const r = await api('dev:apps', { cwd: p.path, extra: p.appDirs || [] });
    // A failed look (folder briefly locked) keeps the list that was there.
    if (r && r.ok) setAppsOf(m => ({ ...m, [p.id]: r.apps || [] }));
  }, []);
  // Looked at again when the project changes, when any run ends (zot may just have made a new site), when a
  // package.json or index.html appears in the project (made by anyone), and each time the dev server panel opens.
  const appDirsKey = project ? (project.appDirs || []).join('|') : '';
  useEffect(() => { if (project) loadApps(project); }, [pid, projPath, appDirsKey, runs.length, loadApps]); // eslint-disable-line react-hooks/exhaustive-deps
  const projectNow = useRef(null); projectNow.current = project;
  const refreshApps = useCallback(() => loadApps(projectNow.current), [loadApps]);
  useEffect(() => {
    const offs = [
      on('run:exit', () => setTimeout(refreshApps, 300)),
      on('projects:sitesChanged', (p) => {
        const cur = projectNow.current;
        if (cur && p && typeof p.path === 'string' && p.path.replace(/[\\/]+$/, '').toLowerCase() === cur.path.replace(/[\\/]+$/, '').toLowerCase()) refreshApps();
      }),
    ];
    return () => offs.forEach(f => f());
  }, [refreshApps]);
  const apps = useMemo(() => {
    const list = (project && appsOf[project.id]) || [];
    // A dev setup saved for the project folder counts even when its command was typed by hand.
    return project && project.dev && !list.some(a => a.sub === '') ? [{ sub: '', cmd: project.dev.cmd || '', framework: project.dev.framework || '' }, ...list] : list;
  }, [project, appsOf]);
  const chatKeyNow = chat ? chat.sessionPath || chat.key : null;
  useEffect(() => {
    if (!chat || !chat.sessionPath || !listItem || listItem.app != null || asked.current.has(chat.sessionPath)) return;
    asked.current.add(chat.sessionPath);
    const key = chat.sessionPath;
    api('chats:app', { key }).then(r => { if (r && r.ok && typeof r.app === 'string') setAppOfChat(m => ({ ...m, [key]: r.app })); });
  }, [chat, listItem]);
  // A chat that has not settled on a site yet (its first answer is still coming) shows the last one picked.
  const wantedApp = chat && listItem && listItem.app != null ? listItem.app
    : chat && appOfChat[chatKeyNow] !== undefined ? appOfChat[chatKeyNow]
      : project ? store.get('zs.app.' + project.id, null) : null;
  const app = apps.find(a => a.sub === wantedApp) || apps.find(a => a.sub === '') || apps[0] || null;
  const site = useMemo(() => {
    if (!project || !app) return project && project.dev ? project : null;
    if (!app.sub) return project.dev ? project : { ...project, dev: { cmd: app.cmd, port: app.defaultPort || undefined, path: '/' } };
    const sep = project.path.includes('\\') ? '\\' : '/';
    const saved = (project.apps || {})[app.sub];
    return {
      ...project, id: `${project.id}::${app.sub}`, name: `${project.name} / ${app.sub}`, path: project.path.replace(/[\\/]+$/, '') + sep + app.sub.split('/').join(sep),
      dev: saved && saved.cmd ? saved : { ...(saved || {}), cmd: app.cmd, port: (saved && saved.port) || app.defaultPort || undefined, path: (saved && saved.path) || '/' },
      appOf: { pid: project.id, sub: app.sub },
    };
  }, [project, app]);
  const pickApp = useCallback((sub) => {
    if (!project) return;
    store.set('zs.app.' + project.id, sub);
    if (chat) setAppOfChat(m => ({ ...m, [chat.sessionPath || chat.key]: sub }));
    if (chat && chat.sessionPath) {
      const key = chat.sessionPath;
      setChatList(list => list.map(c => (c.key === key ? { ...c, app: sub } : c)));
      api('chats:setMeta', { key, patch: { app: sub } });
    } else setProbeTick(n => n + 1);
  }, [project, chat]);
  // A site folder the scan does not find, chosen by hand. It stays in the list of this project.
  const chooseApp = useCallback(async () => {
    const p = projectNow.current;
    if (!p) return;
    const f = await api('app:pickFolder', { start: p.path, title: 'Choose the site folder' });
    if (!f || !f.ok || !f.path) return;
    const r = await api('projects:update', { id: p.id, patch: { addApp: f.path } });
    if (!r || !r.ok) { toast((r && r.error) || 'That folder could not be added.'); return; }
    await loadApps(r.project);
    pickApp(r.sub);
  }, [loadApps, pickApp, toast]);
  const removeApp = useCallback(async (sub) => {
    const p = projectNow.current;
    if (!p || !sub) return;
    const r = await api('projects:update', { id: p.id, patch: { removeApp: sub } });
    if (!r || !r.ok) { toast((r && r.error) || 'That folder could not be removed.'); return; }
    await loadApps(r.project);
  }, [loadApps, toast]);
  // The site of an open chat is also what a new chat in the same project starts with.
  useEffect(() => { if (project && chat && app) store.set('zs.app.' + project.id, app.sub); }, [project, chat, app]);
  const hasWeb = !!site;
  const git = useGit(project ? project.path : null);
  const tasks = useTasks(project ? project.id : null);
  const dev = useDev(site);
  const devOn = !!(dev && dev.status && dev.status.running && dev.status.ready);
  const quality = { responsive: settings['quality.responsive'] !== false, seo: settings['quality.seo'] !== false, a11y: settings['quality.a11y'] !== false };
  const scan = useSiteScan({ project: site, dev, devices: myDevices, enabled: hasWeb && quality.responsive });
  // What zot sees in this window: the project, the open chat and the Problems list (see reportView).
  const viewCwd = project && project.path ? String(project.path) : '';
  useEffect(() => { reportView({ source: 'main', projectCwd: viewCwd, chatKey: chatKey || null }); }, [viewCwd, chatKey]);
  const viewIssues = scan && scan.status !== 'off' && scan.result ? scan.result.issues : null;
  useEffect(() => { reportView({ problems: problemsOf(viewIssues) }); }, [viewIssues]);
  const running = !!(chat && chat.run);
  const runningKeys = useMemo(() => new Set([...runs.map(r => r.sessionPath || r.chatKey), ...Object.values(state.chats).filter(c => c.run).map(c => c.key)]), [runs, state.chats]);
  // A new chat in a project with its own default model (Settings, This project) starts on that model, unless the
  // person picked one for this draft by hand.
  const projDefault = !chat && project && project.settings && project.settings.provider && project.settings.model && !draftPicked.current
    ? { provider: project.settings.provider, model: project.settings.model, reasoning: project.settings.reasoning || (draftModel && draftModel.reasoning) || 'high' } : null;
  const sel = chat ? { provider: chat.provider, model: chat.model, reasoning: chat.reasoning } : (projDefault || draftModel || { provider: '', model: '', reasoning: 'high' });
  const changes = git && git.info && git.info.isRepo ? (git.info.files || []).length : 0;

  // Chats that exist only in this window so far (first answer still coming) are shown in the sidebar too.
  const sideChats = useMemo(() => {
    const known = new Set(chatList.map(c => c.key));
    const extra = Object.values(state.chats).filter(c => !known.has(c.key) && c.messages.length).map(c => ({ key: c.key, path: c.sessionPath || '', title: c.title || 'New chat', cwd: c.cwd, projectId: c.projectId ?? null, parent: c.parent || null, pinned: false, unread: false, updated: new Date(c.startedAt || Date.now()).toISOString() }));
    return [...extra, ...chatList];
  }, [chatList, state.chats]);

  const setProjectId = useCallback((id) => { setProjectIdRaw(id); if (view === 'media') setMediaPid(id); }, [view]);
  useEffect(() => { if (!loading) api('ui:set', { key: 'last', value: { projectId: pid } }); }, [pid, loading]);
  // No model chosen yet (first start, or the saved one is no longer offered): take the first available one.
  useEffect(() => {
    modelsRef.current = models;
    if (!models || !models.length) return;
    setDraftModel(m => (m && m.model && models.some(x => x.provider === m.provider && x.id === m.model) ? m : { provider: models[0].provider, model: models[0].id, reasoning: defaultEffort(models[0].provider) }));
  }, [models]);
  useEffect(() => { let on2 = true; api('media:list', { projectId: pid }).then(r => { if (on2 && r.ok) setMediaCount((r.items || []).length); }); return () => { on2 = false; }; }, [pid, chatList.length, view]);
  useEffect(() => { setSeo({ loading: false, result: null, error: '' }); }, [pid]);
  // The open chat or its project can disappear (deleted, archived, removed in the terminal): never leave a dead view.
  useEffect(() => {
    if (loading) return;
    if (chatKey && !chat) { setChatKey(null); return; }
    if (chat && chat.sessionPath && !chat.run && !chat.loading && chatList.length && !listItem && chat.loaded && !chat.fresh) { setChatKey(null); setDraft({ projectId: chat.projectId ?? null, parent: null }); }
    if (!chatKey && draft.projectId && !projects.some(p => p.id === draft.projectId && !p.archived)) setDraft({ projectId: null, parent: null });
    if (panel === 'preview' && !hasWeb) setPanel(null);
    if (panel && !project) setPanel(null);
    if (view === 'board' && !hasWeb) setView('chat');
  }, [loading, chatKey, chat, listItem, chatList.length, draft.projectId, projects, panel, hasWeb, project, view]);

  /* ------------------------------------------------------------- chats */
  const openChat = useCallback(async (key) => {
    setView('chat'); setPop(null);
    const item = chatList.find(c => c.key === key);
    const have = stateRef.current.chats[key];
    setChatKey(key);
    if (item && item.projectId) setProjectIdRaw(item.projectId);
    if (have && (have.loaded || have.run)) { if (item && item.unread) api('chats:setMeta', { key, patch: { unread: false } }); return true; }
    if (!item) return false;
    const saved = store.get('zs.chatModel.' + key, null) || {};
    dispatch({ type: 'chat/upsert', chat: makeChat({ key, sessionPath: key, cwd: item.cwd, projectId: item.projectId, title: item.title, parent: item.parent, provider: saved.provider || item.provider, model: saved.model || item.model, reasoning: saved.reasoning || defaultEffort(saved.provider || item.provider), loading: true, loaded: false, cid: uid() }) });
    const r = await api('chats:load', { key, limit: 300 });
    if (!r.ok) { dispatch({ type: 'chat/patch', key, patch: { loading: false, loaded: true, error: r.error || 'This chat could not be opened.' } }); if (r.gone) refreshChats(); return false; }
    dispatch({ type: 'chat/patch', key, patch: { loading: false, loaded: true, messages: r.messages || [], hiddenBefore: r.hiddenBefore || 0, total: r.total || 0, usage: r.usage || null, lastUsage: r.lastUsage || null } });
    return true;
  }, [chatList, refreshChats]);

  const newChat = useCallback((projId) => { setDraft({ projectId: projId === undefined ? pid : projId, parent: null }); setChatKey(null); setView('chat'); setPanel(null); setPop(null); }, [pid]);
  const newSub = useCallback((item) => { if (!item || !item.path) { toast('Wait for the first answer before branching this chat'); return; } setDraft({ projectId: item.projectId ?? null, parent: item }); setChatKey(null); setView('chat'); setPop(null); }, [toast]);

  // `over` lets a caller change the model of this one message right away (the reducer has not run yet).
  const send = useCallback(async (key, text, attachments, over) => {
    const c0 = stateRef.current.chats[key];
    const c = c0 && over ? { ...c0, ...over } : c0;
    if (!c) return;
    if (c.run) { dispatch({ type: 'chat/patch', key, patch: (x) => ({ queue: [...(x.queue || []), { text, attachments: attachments || [] }] }) }); return; }
    const runId = uid();
    const msg = { role: 'user', time: new Date().toISOString(), pending: true, attachments: attachments || [], blocks: [{ type: 'text', text }] };
    // A message that was not delivered and is sent again ("Edit and send again", or typed again) takes the place of
    // its failed bubble: it must not be shown twice. Only failed bubbles at the end of the thread with the same text.
    const textOf = (m) => stripStudioContext((m.blocks || []).filter(b => b.type === 'text').map(b => b.text).join(''));
    const dropFailed = (list) => { let end = list.length; while (end > 0 && list[end - 1].role === 'user' && list[end - 1].failed && textOf(list[end - 1]) === text) end--; return end === list.length ? list : list.slice(0, end); };
    dispatch({ type: 'chat/patch', key, patch: (x) => ({ messages: [...dropFailed(x.messages), msg], error: null, zotMissing: false, stopped: false, live: null, run: { runId, status: 'thinking', startedAt: Date.now() } }) });
    const proj = c.projectId ? projects.find(p => p.id === c.projectId) : null;
    const r = await api('run:start', { runId, chatKey: key, prompt: text, attachments, cwd: c.cwd || (proj && proj.path) || '', sessionPath: c.sessionPath || null, provider: c.provider, model: c.model, reasoning: effortsFor(c.provider, findModel(models, c.provider, c.model)).length ? c.reasoning : '', parent: c.parent || null, widths: proj && proj.dev ? myDevices.map(d => d.w) : [] });
    if (!r.ok) dispatch({ type: 'chat/patch', key, patch: (x) => ({ run: null, error: (r.invalid && String(text).length > 10000000 ? 'That message is too long to send.' : r.error) || 'zot could not be started.', zotMissing: !!r.zotMissing, messages: x.messages.map(m => (m.pending ? { ...m, pending: false, failed: true } : m)) }) });
  }, [projects, models, myDevices]);

  const sendDraft = useCallback((text, attachments) => {
    if (!sel.model) { toast('Choose a model first'); return false; }
    const proj = draft.projectId ? projects.find(p => p.id === draft.projectId) : null;
    if (proj && proj.missing) { toast('The project folder was moved or deleted'); return false; }
    // A long first message becomes the title up to the last whole word, with an ellipsis (not "...zavrsena. Ur").
    const flat = text.replace(/\s+/g, ' ').trim();
    // Only a space near the end counts: text with few spaces (code, a link) is cut at 72 characters as before.
    const head = flat.slice(0, 72), sp = head.search(/\s\S*$/);
    const title = flat.length <= 72 ? flat || 'New chat' : (sp >= 52 ? head.slice(0, sp) : head).replace(/[\s.,;:]+$/, '') + '…';
    (async () => {
      let key = 'new:' + uid(), sessionPath = null;
      if (draft.parent) {
        const f = await api('chats:fork', { key: draft.parent.key });
        if (!f.ok) { toast(f.error || 'Could not branch from that chat'); setSeed({ text, n: Date.now() }); return; }
        key = f.key; sessionPath = f.key;
        await api('chats:setMeta', { key, patch: { title } });
        const l = await api('chats:load', { key, limit: 300 });
        dispatch({ type: 'chat/upsert', chat: makeChat({ key, sessionPath, cwd: draft.parent.cwd || (proj && proj.path) || '', projectId: draft.projectId, title, parent: draft.parent.key, ...sel, loaded: true, fresh: true, cid: uid(), messages: l.ok ? l.messages : [], hiddenBefore: l.ok ? l.hiddenBefore : 0, usage: l.ok ? l.usage : null, lastUsage: l.ok ? l.lastUsage : null }) });
      } else {
        dispatch({ type: 'chat/upsert', chat: makeChat({ key, cwd: proj ? proj.path : (info && info.home) || '', projectId: draft.projectId, title, ...sel, loaded: true, fresh: true, cid: uid() }) });
      }
      setChatKey(key);
      setTimeout(() => send(key, text, attachments), 0);
    })();
    return true;
  }, [sel, draft, projects, info, send, toast]);

  // A task list (or its plan) started a run: the window shows that chat at once and follows its output, as if the
  // person had sent the message. In "One chat" mode an open chat just gets its run.
  const onTaskRun = useRef(() => {});
  onTaskRun.current = (p) => {
    if (!p || typeof p.chatKey !== 'string' || typeof p.runId !== 'string') return;
    const msg = { role: 'user', time: new Date().toISOString(), pending: true, attachments: [], blocks: [{ type: 'text', text: String(p.prompt || '') }] };
    const run = { runId: p.runId, status: 'thinking', startedAt: Date.now() };
    const have = stateRef.current.chats[p.chatKey];
    if (have) {
      // The person's own run in this chat stays as it is (the list waits for it in the main process).
      if (have.run && have.run.runId && have.run.runId !== p.runId) return;
      if (have.loaded) dispatch({ type: 'chat/patch', key: p.chatKey, patch: (x) => ({ messages: [...x.messages, msg], error: null, stopped: false, live: null, run }) });
      return;
    }
    if (p.sessionPath) return; // a saved chat that is not open: it is read from disk when opened
    dispatch({ type: 'chat/upsert', chat: makeChat({ key: p.chatKey, cwd: p.cwd || '', projectId: p.projectId || null, title: p.title || 'Task', parent: p.parent || null, provider: p.provider || '', model: p.model || '', reasoning: p.reasoning || '', loaded: true, fresh: true, cid: uid(), messages: [msg], run }) });
  };
  const onExit = useRef(() => {});
  onExit.current = (p) => {
    if (!p) return;
    const before = stateRef.current.chats[p.chatKey];
    // A task list start that was refused never belonged to the run this chat shows.
    if (p.queue && before && before.run && before.run.runId && before.run.runId !== p.runId) return;
    dispatch({ type: 'chat/exit', payload: p });
    if (p.error) dispatch({ type: 'chat/patch', key: p.chatKey, patch: { error: p.error, zotMissing: !!p.zotMissing } });
    let key = p.chatKey;
    if (p.sessionPath && p.chatKey !== p.sessionPath && String(p.chatKey).startsWith('new:')) {
      key = p.sessionPath;
      dispatch({ type: 'chat/rekey', from: p.chatKey, to: key });
      setChatKey(k => (k === p.chatKey ? key : k));
      api('media:rekey', { from: p.chatKey, to: key, projectId: before ? before.projectId ?? null : null });
      if (before && before.title) api('chats:setMeta', { key, patch: { title: before.title } });
      if (before) store.set('zs.chatModel.' + key, { provider: before.provider, model: before.model, reasoning: before.reasoning });
    }
    // The chat counts as new until the list from disk includes it; otherwise it would look deleted for a moment.
    refreshChats().then(() => dispatch({ type: 'chat/patch', key, patch: { fresh: false } }));
    if (p.zotMissing) loadInfo(true);
    const active = chatKeyRef.current === p.chatKey || chatKeyRef.current === key;
    if (!active && p.sessionPath && !p.stopped) api('chats:setMeta', { key: p.sessionPath, patch: { unread: true } });
    if (before && before.projectId && before.projectId === pidRef.current && scanRef.current && scanRef.current.rescan) setTimeout(() => scanRef.current.rescan(), 1200);
    // After a finished task: the project's own checks and the AI tester, when the project (or Studio) asks for them.
    // Not after a stop or a failure, and not while more queued messages are waiting.
    // Task list runs: the list runs the project's checks itself, after each task.
    if (before && before.projectId && !p.stopped && p.code === 0 && !p.queue && !(before.queue || []).length) {
      const proj = projectsRef.current.find(x => x.id === before.projectId);
      const ps = (proj && proj.settings) || {};
      setTimeout(() => {
        if (ps.checksAuto && Array.isArray(ps.checks) && ps.checks.length) runChecksFor(key, before.projectId, before.cwd);
        if (ps.review === true || (ps.review !== false && settingsRef.current['review.auto'])) runReviewFor(key, before.projectId, before.cwd, before.provider, before.model);
      }, 1500);
    }
    // Next queued message, unless the person stopped zot or it failed.
    setTimeout(() => {
      const c = stateRef.current.chats[key];
      if (!c || c.run || !(c.queue || []).length) return;
      if (p.stopped || p.code !== 0) return;
      const [next, ...rest] = c.queue;
      dispatch({ type: 'chat/patch', key, patch: { queue: rest } });
      setTimeout(() => send(key, next.text, next.attachments), 0);
    }, 60);
  };
  const projectsRef = useRef(projects); projectsRef.current = projects;
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const devUrlRef = useRef(''); devUrlRef.current = dev && dev.status && dev.status.running && dev.status.ready ? dev.status.url || '' : '';
  const runChecksFor = useCallback(async (key, projectId, cwd) => {
    putAfter(key, 'checks', { running: true, error: '', result: null, done: 0, total: 0 });
    const r = await api('checks:run', { chatKey: key, projectId, cwd });
    if (r && r.ok) putAfter(key, 'checks', { running: false, result: r, error: '' });
    else putAfter(key, 'checks', { running: false, error: (r && r.error) || 'The checks could not run.' });
  }, [putAfter]);
  const runReviewFor = useCallback(async (key, projectId, cwd, provider, model) => {
    putAfter(key, 'review', { running: true, steps: 0, tool: '', result: null });
    const r = await api('review:run', { chatKey: key, projectId, cwd, devUrl: devUrlRef.current, provider, model });
    putAfter(key, 'review', { running: false, result: r || { ok: false, error: 'The tester did not answer.' } });
  }, [putAfter]);
  const pause = useCallback(async () => {
    const c = chatKeyRef.current && stateRef.current.chats[chatKeyRef.current];
    if (!c || !c.run) return;
    const want = !c.run.paused;
    const r = await api('run:pause', { runId: c.run.runId, chatKey: c.key, pause: want });
    if (r && r.ok) { dispatch({ type: 'chat/patch', key: c.key, patch: (x) => (x.run ? { run: { ...x.run, paused: !!r.paused } } : {}) }); toast(r.paused ? 'Paused. zot goes on exactly from here when you press Resume.' : 'Resumed'); }
    else toast((r && r.error) || 'Could not pause zot');
  }, [toast]);
  const chatKeyRef = useRef(chatKey); chatKeyRef.current = chatKey;
  const pidRef = useRef(pid); pidRef.current = pid;
  const scanRef = useRef(scan); scanRef.current = scan;

  const stop = useCallback(async () => {
    const c = chatKeyRef.current && stateRef.current.chats[chatKeyRef.current];
    if (!c || !c.run) return;
    dispatch({ type: 'chat/patch', key: c.key, patch: { stopped: true, queue: [] } });
    const r = await api('run:stop', { runId: c.run.runId, chatKey: c.key });
    toast(r.ok ? 'Stopped' : 'Could not stop zot');
  }, [toast]);

  const pickModel = (m) => {
    const eff = effortsFor(m.provider, m);
    const reasoning = eff.includes(sel.reasoning) ? sel.reasoning : (eff.length ? defaultEffort(m.provider) : sel.reasoning);
    const next = { provider: m.provider, model: m.id, reasoning };
    if (chat) { dispatch({ type: 'chat/patch', key: chat.key, patch: next }); if (chat.sessionPath) store.set('zs.chatModel.' + chat.sessionPath, next); }
    if (!chat) draftPicked.current = true;
    setDraftModel(next); store.set('zs.model', next);
  };
  const pickEffort = (e) => { const next = { ...sel, reasoning: e }; if (chat) { dispatch({ type: 'chat/patch', key: chat.key, patch: { reasoning: e } }); if (chat.sessionPath) store.set('zs.chatModel.' + chat.sessionPath, next); } setDraftModel(next); store.set('zs.model', next); };

  // A run that failed (provider down, rate limit, expired sign-in): try again on another model. zot keeps the message
  // in the chat even when the model failed, so the new model is asked to carry on instead of getting it twice.
  // A message that never reached zot (not delivered) is sent again as it was.
  const rescue = (m) => {
    const c = chat;
    if (!c || c.run) return;
    closePop();
    pickModel(m);
    const eff = effortsFor(m.provider, m);
    const over = { provider: m.provider, model: m.id, reasoning: eff.includes(c.reasoning) ? c.reasoning : (eff.length ? defaultEffort(m.provider) : c.reasoning) };
    const lastUser = [...c.messages].reverse().find(x => x.role === 'user');
    const textOf = (x) => stripStudioContext((x.blocks || []).filter(b => b.type === 'text').map(b => b.text).join(''));
    dispatch({ type: 'chat/patch', key: c.key, patch: { error: null } });
    if (lastUser && lastUser.failed) send(c.key, textOf(lastUser), lastUser.attachments || [], over);
    else send(c.key, 'The previous model stopped with an error before it finished. Please continue with my last request from where it stopped.', [], over);
  };
  const askZot = useCallback((text) => { setView('chat'); setSeed({ text, n: Date.now() }); toast('Added to your message. Review it and press Enter.'); }, [toast]);
  const askFix = (issues, seoRes) => {
    if (issues) askZot(`Fix these layout problems that Zot Studio measured on the running site. Each line is: page path -> element and problem (screen widths) [selector].\n\n${issuesText(issues.slice(0, 60))}\n\nFix the cause in the code, then tell me which files you changed.`);
    else if (seoRes) {
      const lines = [...seoRes.site.filter(c => !c.ok).map(c => `site -> ${c.label}: ${c.detail}`), ...seoRes.pages.flatMap(p => p.checks.filter(c => !c.ok).map(c => `${p.path} -> ${c.label}: ${c.detail}`))];
      askZot(`Fix these SEO problems found on the running site:\n\n${lines.slice(0, 60).join('\n')}`);
    }
  };
  const runSeo = async () => {
    const base = dev && dev.status ? originOf(dev.status.url) : '';
    if (!base) { setSeo({ loading: false, result: null, error: 'Start the dev server first.' }); return; }
    setSeo(s => ({ ...s, loading: true, error: '' }));
    const paths = scan && scan.result && scan.result.pages && scan.result.pages.length ? scan.result.pages.map(p => p.path) : [(site && site.dev && site.dev.path) || '/'];
    const r = await api('seo:scan', { baseUrl: base, paths });
    setSeo({ loading: false, result: r.ok ? r : null, error: r.ok ? '' : (r.error || 'The check could not run.') });
  };
  const openLab = (params) => { api('preview:lab', params || {}); toast('Preview Lab opened in its own window'); };

  /* ---------------------------------------------------------- keyboard */
  useEffect(() => {
    const k = (e) => {
      const mod = e.ctrlKey || e.metaKey, key = String(e.key).toLowerCase();
      if (mod && key === 'k') { e.preventDefault(); setPalette(p => !p); }
      else if (mod && key === 'b') { e.preventDefault(); setSidebar(s => !s); }
      else if (mod && key === 'n') { e.preventDefault(); newChat(); }
      else if (e.key === 'Escape' && !e.defaultPrevented) {
        if (document.querySelector('.scrim, .pop, .lightbox, .md-lb')) return;
        if (view !== 'chat') { setView('chat'); return; }
        const c = chatKeyRef.current && stateRef.current.chats[chatKeyRef.current];
        if (c && c.run) { if (Date.now() - escAt.current < 1600) { escAt.current = 0; stop(); } else { escAt.current = Date.now(); toast('Press Esc again to stop zot'); } }
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [newChat, stop, toast, view]);

  /* -------------------------------------------------------------- views */
  const openPop = (id) => (e) => { const el = e.currentTarget; setPop(p => (p && p.id === id ? null : { id, el })); };
  const closePop = useCallback(() => setPop(null), []);
  const openPanel = (name, file) => { setView('chat'); setPanel(name); if (file) setPanelFile(file); };
  const sideMax = Math.max(220, Math.min(520, (appSize.w || 1440) - 600));
  const sideShown = Math.min(sideW, sideMax);
  const inMedia = view === 'media';
  const headProject = inMedia ? (projects.find(p => p.id === mediaPid) || null) : project;
  const trail = (() => {
    if (inMedia) return headProject ? ['Media'] : ['No project', 'Media'];
    if (!chat) return [draft.parent ? 'New sub-chat' : 'New chat'];
    // The list from disk holds the chat's current name (a rename in the sidebar or in another window); the window's own
    // copy is only the fallback for a chat that is not on disk yet.
    const out = [(listItem && listItem.title) || chat.title || 'Chat'];
    let parent = (listItem && listItem.parent) || chat.parent, guard = 0;
    while (parent && guard++ < 6) { const it = chatList.find(c => c.key === parent); if (!it) break; out.unshift(it.title); parent = it.parent; }
    return out;
  })();
  const relFile = (f) => { if (!project || !f) return f; const a = String(f).replace(/\\/g, '/'), b = project.path.replace(/\\/g, '/'); return a.toLowerCase().startsWith(b.toLowerCase() + '/') ? a.slice(b.length + 1) : a; };

  const composer = (draftMode) => (
    <>
    {project && <TaskStrip list={tasks} toast={toast} onOpen={() => { setView('chat'); setPanel('tasks'); }} />}
    <Composer key={chat ? chat.cid || chat.key : 'draft'} draftKey={chat ? (chat.sessionPath || chat.key) : 'new-' + (draft.projectId || 'none') + (draft.parent ? '-sub' : '')} running={running}
      paused={!!(chat && chat.run && chat.run.paused)} onPause={running ? pause : null}
      queued={chat ? chat.queue || [] : []} onUnqueue={(i) => chat && dispatch({ type: 'chat/patch', key: chat.key, patch: (x) => ({ queue: x.queue.filter((_, j) => j !== i) }) })}
      onSend={(t, a) => (draftMode ? sendDraft(t, a) : (send(chat.key, t, a), true))} onStop={stop} openModel={openPop('model')}
      provider={sel.provider} model={sel.model} effort={sel.reasoning} models={models || []} usage={chat ? chat.lastUsage : null} seed={seed}
      projectId={pid} chatKey={chat ? chat.key : null} disabled={!!(info && !info.zotFound)}
      placeholder={draftMode ? (project ? 'Describe the task, paste a ticket, drop a screenshot…' : 'Ask anything. This chat runs without a project folder.') : undefined} />
    </>
  );

  if (!info) return <div className="app-boot"><I i={LoaderCircle} s={22} className="spin" /></div>;

  return (
    <div ref={appRef} className={`app ${sidebar ? '' : 'noside'}`}>
      {sidebar && (
        <div className="side-wrap" style={{ width: sideShown }}>
          <ErrorBoundary name="The sidebar">
            <Probe id="sidebar" />
            <Sidebar projects={projects} chats={sideChats} loading={loading} projectId={pid} setProjectId={(id) => { setProjectId(id); if (chat && (chat.projectId ?? null) !== id && !inMedia) newChat(id); else if (!chat) setDraft(d => ({ ...d, projectId: id, parent: null })); }}
              chatKey={chatKey} onChat={openChat} onNew={newChat} onNewSub={newSub} onNewProject={() => setNewProject(true)} onPalette={() => setPalette(true)} onCollapse={() => setSidebar(false)}
              running={runningKeys} onRunning={openPop('running')} theme={getTheme(themeId).base} onTheme={() => setThemeId(id => (getTheme(id).base === 'dark' ? 'paper' : 'graphite'))}
              onMedia={() => { setMediaPid(pid || null); setView(v => (v === 'media' ? 'chat' : 'media')); }} mediaCount={mediaCount} mediaScope={project ? project.name : 'No project'}
              onSettings={() => setSettingsOpen(true)} toast={toast} refresh={refreshAll} onSetupRepo={(p) => setNewProject({ attach: p })} />
          </ErrorBoundary>
          <Resizer edge="right" value={sideShown} onChange={setSideW} min={220} max={sideMax} reset={288} label="Resize the sidebar" />
        </div>
      )}
      <main className="main">
        <header className="hdr drag">
          {!sidebar && <button className="ibtn sm nodrag" onClick={() => setSidebar(true)} title="Show sidebar (Ctrl B)"><I i={PanelLeft} s={16} /></button>}
          <div className="hdr-crumbs">
            {headProject && <span className="hc-proj"><span className="pmark sm" style={{ '--h': headProject.hue }}>{(headProject.name || '?')[0].toUpperCase()}</span>{headProject.name}</span>}
            {trail.map((c, i) => <React.Fragment key={i}>{(headProject || i > 0) && <span className="hc-sep">/</span>}<span className={i === trail.length - 1 ? 'hc-cur' : 'hc-mid'} title={c}>{c}</span></React.Fragment>)}
          </div>
          <div className="hdr-tools nodrag">
            {running && (chat.run.paused
              ? <span className="live-chip paused"><I i={Pause} s={12} /> Paused</span>
              : <span className="live-chip"><I i={LoaderCircle} s={12} className="spin" /> Working · <Since from={chat.run.startedAt} /></span>)}
            {project && (
              <div className="tabs3">
                <button className={panel === 'changes' && view === 'chat' ? 'on' : ''} onClick={() => { setView('chat'); setPanel(p => (p === 'changes' ? null : 'changes')); }} title="Changed files"><I i={FileDiff} s={14} /> Changes{changes > 0 && <span className="cnt">{changes > 99 ? '99+' : changes}</span>}</button>
                {hasWeb && <button className={panel === 'preview' && view === 'chat' ? 'on' : ''} onClick={() => { setView('chat'); setPanel(p => (p === 'preview' ? null : 'preview')); }} title="Live preview"><I i={Monitor} s={14} /> Preview</button>}
                {hasWeb && <button className={view === 'board' ? 'on' : ''} onClick={() => setView(v => (v === 'board' ? 'chat' : 'board'))} title="All device sizes side by side"><I i={MonitorSmartphone} s={14} /> Devices</button>}
                <button className={panel === 'git' && view === 'chat' ? 'on' : ''} onClick={() => { setView('chat'); setPanel(p => (p === 'git' ? null : 'git')); }} title="Git and GitHub"><I i={GitBranch} s={14} /> Git</button>
                <button className={panel === 'tasks' && view === 'chat' ? 'on' : ''} onClick={() => { setView('chat'); setPanel(p => (p === 'tasks' ? null : 'tasks')); }} title="Task list: jobs for zot that run one after another" data-testid="tasks-button"><I i={ListTodo} s={14} /> Tasks{openCount(tasks) > 0 && <span className="cnt">{openCount(tasks)}</span>}</button>
              </div>
            )}
          </div>
        </header>

        {update && !update.hidden && (
          <div className="banner" role="status" data-notice="update">
            <I i={RefreshCw} s={15} />
            <span className="notice-txt">{update.sure && runs.length ? `${runs.length} task${runs.length === 1 ? ' is' : 's are'} still running and will be stopped. Install anyway?` : `Zot Studio ${update.version} is downloaded. It installs by itself when nothing is running and the computer is idle, or when you close Studio.`}</span>
            <button className="btn sm primary" disabled={!!update.busy} onClick={async () => {
              if (runs.length && !update.sure) { setUpdate(u => ({ ...u, sure: true })); return; }
              setUpdate(u => ({ ...u, busy: true }));
              const r = await api('update:install');
              if (!r || !r.ok) { toast((r && r.error) || 'The update could not be installed.'); setUpdate(u => ({ ...u, busy: false })); }
            }}>{update.busy ? 'Restarting…' : update.sure && runs.length ? 'Stop them and restart' : 'Restart now'}</button>
            <button className="btn sm ghost" onClick={() => setUpdate(u => ({ ...u, hidden: u.version }))}>Later</button>
          </div>
        )}
        {notices.map(n => (
          <div key={n.id} className={`banner notice-${n.level}`} role={n.level === 'error' ? 'alert' : 'status'} data-notice={n.id}>
            <I i={TriangleAlert} s={15} />
            <span className="notice-txt">{n.text}{n.files && n.files.length > 0 && <span className="notice-files muted small mono">{n.files.join('  ·  ')}</span>}</span>
            {n.files && n.files.length > 0 && <button className="btn sm" onClick={() => api('shell:showItem', { path: n.files[0] })}><I i={FolderOpen} s={13} /> Show the file</button>}
            {n.id !== 'save' && <button className="btn sm ghost" onClick={() => dismissNotice(n.id)} aria-label="Dismiss this message">OK</button>}
          </div>
        ))}
        {!info.zotFound && <div className="banner"><I i={TriangleAlert} s={15} /><span>zot is not installed on this computer yet, so chats cannot run.</span><button className="btn sm primary" onClick={() => setView('setup')}>Set up zot</button></div>}
        {info.zotFound && models && models.length === 0 && <div className="banner"><I i={KeyRound} s={15} /><span>Sign in to Claude, ChatGPT or another AI provider to start.</span><button className="btn sm primary" onClick={() => setSettingsOpen('accounts')}>Sign in</button><button className="btn sm ghost" onClick={() => loadModels(true)}><I i={RefreshCw} s={13} /></button></div>}

        <div className="content" ref={contentRef}>
          {view === 'setup' || (!info.zotFound && view === 'chat' && !chat) ? (
            <Setup info={info} onRecheck={async () => { const r = await loadInfo(true); if (r.ok && r.zotFound) { toast(`Found zot ${r.zotVersion}`); loadModels(true); setView('chat'); } else toast('zot was not found yet'); }} onPicked={async () => { await loadInfo(true); loadModels(true); setView('chat'); }} onClose={() => setView('chat')} />
          ) : inMedia ? (
            <div className="media-host"><ErrorBoundary name="The media library" onClose={() => setView('chat')} resetKey={mediaPid}>
              <Probe id="media" />
              <MediaLibrary key={mediaPid || 'none'} project={projects.find(p => p.id === mediaPid) || null} chats={chatList} onOpenChat={openChat} onClose={() => setView('chat')} toast={toast} />
            </ErrorBoundary></div>
          ) : view === 'board' && hasWeb ? (
            <ErrorBoundary name="The device board" onClose={() => setView('chat')}>
              <Probe id="board" />
              <ResponsiveBoard project={site} dev={dev} devices={myDevices} scan={scan} onClose={() => setView('chat')} onManage={() => setDevMgr(true)} onPick={() => { setView('chat'); setPanel('preview'); }} onAskZot={askZot} />
            </ErrorBoundary>
          ) : (
            <>
              <div className="center">
                <ErrorBoundary name="This chat" resetKey={chatKey || 'draft'}>
                  <Probe id="chat" />
                  {chat ? (
                    <>
                      <Thread chat={chat} models={models || []} onFile={(f) => openPanel('changes', relFile(f))} onSub={listItem ? () => newSub(listItem) : null} onSettings={(s) => setSettingsOpen(s || true)} onRecheck={() => setView('setup')}
                        onDismissError={() => dispatch({ type: 'chat/patch', key: chat.key, patch: { error: null } })} onEditResend={(t) => setSeed({ text: t, n: Date.now() })}
                        onRescue={(el) => setPop({ id: 'rescue', el })}
                        onLoadEarlier={async () => { const r = await api('chats:load', { key: chat.sessionPath, limit: 5000 }); if (r.ok) dispatch({ type: 'chat/patch', key: chat.key, patch: { messages: r.messages, hiddenBefore: r.hiddenBefore } }); else toast(r.error); }}
                        footer={chat.messages.some(m => m.role === 'assistant') && project ? (
                          <>
                            {hasWeb && (quality.responsive || quality.seo) && <QualityCard scan={scan} seo={seo} devOn={devOn} onOpenPreview={() => openPanel('preview')} onRunSeo={runSeo} onAskFix={askFix} onStartDev={() => dev.start && dev.start({})} />}
                            <AfterTask checks={(after[chat.key] || {}).checks} review={(after[chat.key] || {}).review}
                              hasChecks={!!(project.settings && Array.isArray(project.settings.checks) && project.settings.checks.length)}
                              onRunChecks={() => runChecksFor(chat.key, project.id, site ? site.path : chat.cwd)}
                              onRunReview={() => runReviewFor(chat.key, project.id, site ? site.path : chat.cwd, chat.provider, chat.model)}
                              onStop={(kind) => api('checks:stop', { chatKey: chat.key, kind })} onAskFix={askZot} />
                          </>
                        ) : null} />
                      {composer(false)}
                    </>
                  ) : (
                    <div className="scroll"><div className="thread is-new">
                      <NewChat project={project} parent={draft.parent} branch={git && git.info && git.info.isRepo ? git.info.branch : ''} onPickProject={openPop('ncProject')} onPickBranch={openPop('branches')}
                        composer={composer(true)} quality={quality} deviceCount={myDevices.length}
                        onStarter={(s) => { if (s.p === null) setNewProject(true); else setSeed({ text: s.p, n: Date.now() }); }} />
                    </div></div>
                  )}
                </ErrorBoundary>
              </div>
              {panel && project && (() => {
                const maxW = Math.max(340, (contentSize.w || 1200) - 300);
                const isPrev = panel === 'preview';
                const w = Math.min(isPrev ? previewW : otherW, maxW);
                return (
                  <div className="side-panel" style={{ width: w }}>
                    <Resizer edge="left" value={w} onChange={isPrev ? setPreviewW : setOtherW} min={340} max={maxW} reset={isPrev ? 720 : 560} label="Resize the panel" />
                    <ErrorBoundary name={`The ${panel} panel`} onClose={() => setPanel(null)} resetKey={panel + pid}>
                      <Probe id="panel" />
                      {panel === 'changes' && <ChangesPanel project={project} git={git} file={panelFile} setFile={setPanelFile} toast={toast} onClose={() => setPanel(null)} />}
                      {panel === 'preview' && hasWeb && <PreviewPanel key={site.id} project={site} dev={dev} scan={scan} devices={myDevices} onManageDevices={() => setDevMgr(true)} toast={toast} onClose={() => setPanel(null)} onOpenLab={openLab} onOpenBoard={() => setView('board')} onAskZot={askZot} />}
                      {panel === 'tasks' && <TasksPanel project={project} list={tasks} sel={sel} toast={toast} onOpenChat={(k) => { openChat(k).then(okk => { if (!okk && !stateRef.current.chats[k]) toast('That chat is not saved yet'); }); }} onClose={() => setPanel(null)} />}
                      {panel === 'git' && <GitPanel project={project} git={git} toast={toast} onClose={() => setPanel(null)} onSetupRepo={() => setNewProject({ attach: project })} />}
                    </ErrorBoundary>
                  </div>
                );
              })()}
            </>
          )}
        </div>

        <ErrorBoundary name="The status bar">
          <Probe id="status" />
          <StatusBar project={project} git={git} toast={toast} onOpenPanel={(n) => openPanel(n)} onSetupRepo={() => project && setNewProject({ attach: project })} onAttachFolder={() => setNewProject(true)}
            devSlot={hasWeb ? <DevPill project={site} dev={dev} toast={toast} apps={apps} app={app ? app.sub : ''} onPickApp={pickApp} onOpen={refreshApps} onChooseApp={chooseApp} onRemoveApp={removeApp} /> : null} />
        </ErrorBoundary>
      </main>

      {pop && pop.id === 'model' && (
        <Pop key="model" anchor={pop.el} onClose={closePop} width={420} place="top" className="pop-flush">
          <ModelMenu models={models || []} loading={models === null} provider={sel.provider} model={sel.model} effort={sel.reasoning} onPick={pickModel} onEffort={pickEffort} onClose={closePop} onSignIn={() => { closePop(); setSettingsOpen('accounts'); }} />
        </Pop>
      )}
      {pop && pop.id === 'rescue' && chat && (
        <Pop key="rescue" anchor={pop.el} onClose={closePop} width={420} place="top" className="pop-flush">
          <ModelMenu title="Try again with another model" models={(models || []).filter(m => !(m.provider === chat.provider && m.id === chat.model))} loading={models === null}
            provider={chat.provider} model={chat.model} effort={chat.reasoning} onPick={rescue} onEffort={() => {}} onClose={closePop} onSignIn={() => { closePop(); setSettingsOpen('accounts'); }} />
        </Pop>
      )}
      {pop && pop.id === 'ncProject' && (
        <Pop key="ncp" anchor={pop.el} onClose={closePop} width={330}>
          <div className="pop-h">Project</div>
          {projects.filter(p => !p.archived).map(p => <MenuItem key={p.id} label={p.name} sub={p.path} checked={draft.projectId === p.id} onClick={() => { setDraft(d => ({ ...d, projectId: p.id, parent: null })); closePop(); }} />)}
          <MenuItem icon={Inbox} label="No project" sub="A quick task without a folder" checked={!draft.projectId} onClick={() => { setDraft(d => ({ ...d, projectId: null, parent: null })); closePop(); }} />
          <div className="pop-sep" />
          <MenuItem icon={FolderPlus} label="New project…" onClick={() => { closePop(); setNewProject(true); }} />
        </Pop>
      )}
      {pop && pop.id === 'branches' && project && (
        <Pop key="br" anchor={pop.el} onClose={closePop} width={620} className="pop-flush"><BranchPicker cwd={project.path} git={git} onClose={closePop} toast={toast} /></Pop>
      )}
      {pop && pop.id === 'running' && <Pop key="run" anchor={pop.el} onClose={closePop} width={400} place="top"><RunningList runs={runs} chats={sideChats} onOpen={(k) => { closePop(); openChat(k); }} toast={toast} /></Pop>}

      {palette && <Palette chats={sideChats} projects={projects} onClose={() => setPalette(false)} run={(a) => {
        if (a === 'new') newChat();
        else if (a === 'newproject') setNewProject(true);
        else if (a === 'preview' && hasWeb) openPanel('preview');
        else if (a === 'board' && hasWeb) setView('board');
        else if (a === 'changes' && project) openPanel('changes');
        else if (a === 'git' && project) openPanel('git');
        else if (a === 'media') { setMediaPid(pid || null); setView('media'); }
        else if (a === 'lab' && hasWeb && dev.status) openLab({ id: site.id, name: site.name, cwd: site.path, origin: originOf(dev.status.url), path: (site.dev && site.dev.path) || '/', w: 393 });
        else if (a === 'devices') setDevMgr(true);
        else if (a === 'theme') setSettingsOpen('appearance');
        else if (a === 'login') setSettingsOpen('accounts');
        else if (a === 'settings') setSettingsOpen(true);
        else if (a === 'terminal') api('shell:openTerminal', { cwd: project ? project.path : (info && info.home) });
        else if (a.startsWith('chat:')) openChat(a.slice(5));
        else if (a.startsWith('proj:')) newChat(a.slice(5));
        else toast('Open a web project first');
      }} hasWeb={hasWeb} hasProject={!!project} />}
      {settingsOpen && <ErrorBoundary name="Settings" onClose={() => setSettingsOpen(false)}><Probe id="settings" /><SettingsModal themeId={themeId} setThemeId={setThemeId} onClose={() => { setSettingsOpen(false); loadSettings(); loadModels(true).then((r) => applyDefaultModel(r && r.ok ? r.models || [] : null)); loadInfo(false); }} toast={toast} initialSection={typeof settingsOpen === 'string' ? settingsOpen : undefined} project={project ? { id: project.id, name: project.name, path: project.path } : null} /></ErrorBoundary>}
      {devMgr && <DeviceManager myDevices={myDevices} setMyDevices={setMyDevices} onClose={() => setDevMgr(false)} toast={toast} />}
      {newProject && <ErrorBoundary name="New project" onClose={() => setNewProject(null)}><Probe id="newproject" /><NewProjectModal home={info.home} project={newProject.attach || null} toast={toast} onClose={() => setNewProject(null)} onCreated={async (p) => { await refreshAll(); if (git && git.refresh) git.refresh(); if (!newProject.attach) { setProjectIdRaw(p.id); setDraft({ projectId: p.id, parent: null }); setChatKey(null); setView('chat'); } }} /></ErrorBoundary>}
      {toasts.length > 0 && <div className="toasts" role="status" aria-live="polite">{toasts.map(t => <div key={t.id} className="toast"><I i={CircleCheck} s={15} className="ok" /> {t.text}</div>)}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ setup */
function Setup({ info, onRecheck, onPicked, onClose }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const act = async (name, fn) => { if (busy) return; setBusy(name); setErr(''); const r = await fn(); setBusy(''); if (r && !r.ok && !r.cancelled) setErr(r.error || 'That did not work.'); return r; };
  return (
    <div className="onb">
      <div className="onb-card">
        <h1>{info.zotFound ? 'zot is ready' : 'One thing to set up: zot'}</h1>
        <p>Zot Studio is the window. <b>zot</b> is the coding agent that does the work behind it. {info.zotFound ? `Studio found zot ${info.zotVersion} at ${info.zotPath}.` : 'It is a small free program that Studio could not find on this computer.'}</p>
        {!info.zotFound && (
          <div className="onb-steps">
            <button className="opt" disabled={!!busy} onClick={() => act('install', () => api('app:installZot', {}))}><I i={Download} s={16} /><span className="opt-main"><b>Install zot for me</b><span>Opens a terminal that runs the official installer from zot.sh. When it says it is done, press Check again.</span></span></button>
            <button className="opt" disabled={!!busy} onClick={async () => { const r = await act('pick', () => api('app:pickZot', {})); if (r && r.ok) onPicked(); }}><I i={FolderOpen} s={16} /><span className="opt-main"><b>I already have zot</b><span>Show Studio where zot.exe is.</span></span></button>
          </div>
        )}
        {err && <div className="inline-err"><I i={TriangleAlert} s={13} /> {err}</div>}
        <div className="row-gap">
          <button className="btn primary" disabled={!!busy} onClick={() => act('check', async () => { await onRecheck(); return { ok: true }; })}>{busy === 'check' ? <I i={LoaderCircle} s={14} className="spin" /> : <I i={RefreshCw} s={14} />} Check again</button>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------- running things */
function RunningList({ runs, chats, onOpen, toast }) {
  const [procs, setProcs] = useState(null);
  const [servers, setServers] = useState([]);
  const load = useCallback(async () => { const [p, d] = await Promise.all([api('procs:list', {}), api('dev:list', {})]); setProcs(p.ok ? p.procs || [] : []); setServers(d.ok ? (d.servers || []).filter(s => s.running) : []); }, []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  const titleOf = (r) => (chats.find(c => c.key === (r.sessionPath || r.chatKey)) || {}).title || r.prompt || 'Chat';
  const others = (procs || []).filter(p => p.kind !== 'studio');
  return (
    <>
      <div className="pop-h">Running now</div>
      {runs.length === 0 && servers.length === 0 && <div className="pal-empty" style={{ padding: 16 }}>Nothing is running.</div>}
      {runs.map(r => (
        <div key={r.runId} className="runrow">
          <I i={LoaderCircle} s={14} className="spin accent-t" />
          <div className="runrow-main"><b>{titleOf(r)}</b><span className="muted small">zot is working · <Since from={r.started} /></span></div>
          <button className="btn sm" onClick={() => onOpen(r.sessionPath || r.chatKey)}>Open</button>
          <button className="ibtn sm danger" title="Stop" onClick={async () => { const x = await api('run:stop', { runId: r.runId }); toast(x.ok ? 'Stopped' : 'Could not stop it'); }}><I i={Square} s={11} fill="currentColor" /></button>
        </div>
      ))}
      {servers.map(s => (
        <div key={s.id} className="runrow">
          <span className="devdot on" />
          <div className="runrow-main"><b>{s.label ? `Dev server: ${s.label}` : 'Dev server'}</b><span className="muted small mono" title={s.cwd || ''}>{s.url || `port ${s.port}`}{s.label ? '' : s.cwd ? ` · ${s.cwd}` : ''}</span></div>
          <button className="ibtn sm danger" title={s.label ? `Stop the dev server of ${s.label}` : 'Stop the dev server'} onClick={async () => { await api('dev:stop', { id: s.id }); load(); toast('Dev server stopped'); }}><I i={Square} s={11} fill="currentColor" /></button>
        </div>
      ))}
      {others.length > 0 && <><div className="pop-sep" /><div className="pop-h">Other zot windows on this computer</div></>}
      {others.slice(0, 8).map(p => (
        <div key={p.pid} className="runrow">
          <I i={Terminal} s={14} className="muted" />
          <div className="runrow-main"><b>{p.kind === 'tui' ? 'zot in a terminal' : `zot (${p.kind})`}</b><span className="muted small">process {p.pid}</span></div>
          <button className="ibtn sm danger" title="End this process" onClick={async () => { const x = await api('procs:kill', { pid: p.pid }); toast(x.ok ? 'Process ended' : x.error || 'Could not end it'); load(); }}><I i={Square} s={11} fill="currentColor" /></button>
        </div>
      ))}
    </>
  );
}

/* ---------------------------------------------------------------- palette */
function Palette({ chats, projects, onClose, run, hasWeb, hasProject }) {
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
