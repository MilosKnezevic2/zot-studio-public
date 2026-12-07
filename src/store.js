// Central state: open chats (keyed), tabs, and pure reducers that fold zot --json events into a chat.

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));

export function makeChat(init = {}) {
  return {
    key: init.key || init.sessionPath || 'new:' + uid(),
    sessionPath: init.sessionPath || null,
    alias: init.alias || '',
    cwd: init.cwd || '',
    provider: init.provider || '',
    model: init.model || '',
    reasoning: init.reasoning || '',
    messages: [],
    hiddenBefore: 0,
    total: 0,
    loaded: !init.sessionPath,
    loading: false,
    usage: null,
    lastUsage: null,
    run: null,
    live: null,
    progress: {},
    queue: [],
    error: null,
    stderr: '',
    draft: '',
    startedAt: init.sessionPath ? null : Date.now(),
    ...init,
  };
}

const capStr = (s, n) => (s.length > n ? s.slice(s.length - n) : s);

function mapUsage(u) {
  if (!u) return null;
  return {
    input: u.input || 0,
    output: u.output || 0,
    reasoning: u.reasoning || 0,
    cacheRead: u.cache_read || 0,
    cacheWrite: u.cache_write || 0,
    cost: u.cost_usd || 0,
  };
}

export function applyEvent(chat, runId, ev) {
  if (chat.run && chat.run.runId !== runId) return chat; // stale run
  const c = { ...chat };
  const run = c.run ? { ...c.run, lastEventAt: Date.now() } : null;
  c.run = run;
  switch (ev.type) {
    case 'user_message': {
      const msgs = c.messages.slice();
      const idx = msgs.findIndex(m => m.pending);
      const msg = { role: 'user', time: ev.time, blocks: ev.blocks };
      if (idx >= 0) msgs[idx] = msg; else msgs.push(msg);
      c.messages = msgs;
      break;
    }
    case 'turn_start':
      if (run) { run.step = ev.step; run.status = 'thinking'; }
      break;
    case 'assistant_start':
      c.live = { text: '', reasoning: '', tools: [] };
      if (run) run.status = 'thinking';
      break;
    case 'reasoning_delta':
      c.live = { ...(c.live || { text: '', tools: [] }), reasoning: ((c.live && c.live.reasoning) || '') + (ev.delta || '') };
      if (run) run.status = 'thinking';
      break;
    case 'text_delta':
      c.live = { ...(c.live || { reasoning: '', tools: [] }), text: ((c.live && c.live.text) || '') + (ev.delta || '') };
      if (run) run.status = 'writing';
      break;
    case 'tool_use_start': {
      const live = c.live || { text: '', reasoning: '', tools: [] };
      c.live = { ...live, tools: [...live.tools, { id: ev.id, name: ev.name, args: '' }] };
      if (run) { run.status = 'tool'; run.tool = ev.name; }
      break;
    }
    case 'tool_use_args': {
      if (!c.live) break;
      c.live = { ...c.live, tools: c.live.tools.map(t => (t.id === ev.id ? { ...t, args: capStr(t.args + (ev.delta || ''), 40000) } : t)) };
      break;
    }
    case 'assistant_message': {
      const blocks = ev.blocks.slice();
      if (c.live && c.live.reasoning && !blocks.some(b => b.type === 'reasoning')) {
        blocks.unshift({ type: 'reasoning', text: c.live.reasoning });
      }
      c.messages = [...c.messages, { role: 'assistant', time: ev.time, blocks, model: c.model }];
      c.live = null;
      break;
    }
    case 'tool_call':
      if (run) { run.status = 'tool'; run.tool = ev.name; }
      break;
    case 'tool_progress':
      c.progress = { ...c.progress, [ev.id]: capStr((c.progress[ev.id] || '') + (ev.text || ''), 30000) };
      break;
    case 'tool_result': {
      c.messages = [...c.messages, { role: 'tool', time: new Date().toISOString(), blocks: [{ type: 'tool_result', callId: ev.id, isError: ev.isError, text: ev.text, images: ev.images || [] }] }];
      if (c.progress[ev.id]) { const p = { ...c.progress }; delete p[ev.id]; c.progress = p; }
      if (run) run.status = 'thinking';
      break;
    }
    case 'usage': {
      const cum = mapUsage(ev.cumulative);
      if (cum) c.usage = cum;
      if (!ev.auxiliary) c.lastUsage = mapUsage(ev);
      break;
    }
    case 'turn_end':
      if (ev.stop === 'error' && ev.error) c.error = ev.error;
      break;
    case 'error':
      c.error = ev.message || 'Unknown error';
      break;
    case 'stderr':
    case 'log':
      c.stderr = capStr(c.stderr + (ev.text || ''), 20000);
      break;
    case 'done':
      if (run) run.status = 'finishing';
      break;
    default:
      break;
  }
  return c;
}

export function applyExit(chat, { runId, code, sessionPath, alias, stderr }) {
  if (!chat.run || chat.run.runId !== runId) return chat;
  const c = { ...chat, run: null, progress: {} };
  if (c.live && (c.live.text || c.live.reasoning)) {
    const blocks = [];
    if (c.live.reasoning) blocks.push({ type: 'reasoning', text: c.live.reasoning });
    if (c.live.text) blocks.push({ type: 'text', text: c.live.text });
    c.messages = [...c.messages, { role: 'assistant', time: new Date().toISOString(), blocks, interrupted: true }];
  }
  c.live = null;
  c.messages = c.messages.map(m => (m.pending ? { ...m, pending: false, failed: true } : m));
  if (sessionPath) c.sessionPath = sessionPath;
  if (alias) c.alias = alias;
  if (code && code !== 0 && !c.stopped) {
    const tail = (stderr || c.stderr || '').trim().split('\n').slice(-6).join('\n');
    c.error = c.error || `zot exited with code ${code}${tail ? `\n${tail}` : ''}`;
  }
  c.stopped = false;
  return c;
}

export const initialState = {
  chats: {},        // key -> chat
  tabs: [],         // [{ id, type: 'chat'|'agent'|'overview'|'processes'|'settings', key?, agent? }]
  activeTab: null,
};

export function reducer(state, action) {
  switch (action.type) {
    case 'chat/upsert': {
      const existing = state.chats[action.chat.key];
      return { ...state, chats: { ...state.chats, [action.chat.key]: existing ? { ...existing, ...action.chat } : action.chat } };
    }
    case 'chat/patch': {
      const ch = state.chats[action.key];
      if (!ch) return state;
      const patch = typeof action.patch === 'function' ? action.patch(ch) : action.patch;
      return { ...state, chats: { ...state.chats, [action.key]: { ...ch, ...patch } } };
    }
    case 'chat/remove': {
      const chats = { ...state.chats };
      delete chats[action.key];
      return { ...state, chats };
    }
    case 'chat/events': {
      const chats = { ...state.chats };
      for (const { chatKey, runId, event } of action.items) {
        const ch = chats[chatKey];
        if (ch) chats[chatKey] = applyEvent(ch, runId, event);
      }
      return { ...state, chats };
    }
    case 'chat/exit': {
      const ch = state.chats[action.payload.chatKey];
      if (!ch) return state;
      return { ...state, chats: { ...state.chats, [ch.key]: applyExit(ch, action.payload) } };
    }
    case 'tab/open': {
      const tab = action.tab;
      const exists = state.tabs.find(t => t.id === tab.id);
      if (exists) return { ...state, activeTab: tab.id };
      const tabs = state.tabs.slice();
      const at = state.tabs.findIndex(t => t.id === state.activeTab);
      if (action.replacePreview) {
        const pi = tabs.findIndex(t => t.preview);
        if (pi >= 0) { tabs[pi] = tab; return { ...state, tabs, activeTab: tab.id }; }
      }
      tabs.splice(at >= 0 ? at + 1 : tabs.length, 0, tab);
      return { ...state, tabs, activeTab: tab.id };
    }
    case 'tab/pin': // a preview tab becomes permanent
      return { ...state, tabs: state.tabs.map(t => (t.id === action.id ? { ...t, preview: false } : t)) };
    case 'tab/close': {
      const idx = state.tabs.findIndex(t => t.id === action.id);
      if (idx < 0) return state;
      const tabs = state.tabs.filter(t => t.id !== action.id);
      let activeTab = state.activeTab;
      if (activeTab === action.id) activeTab = tabs.length ? tabs[Math.min(idx, tabs.length - 1)].id : null;
      return { ...state, tabs, activeTab };
    }
    case 'tab/closeOthers':
      return { ...state, tabs: state.tabs.filter(t => t.id === action.id), activeTab: action.id };
    case 'tab/activate':
      if (!state.tabs.some(t => t.id === action.id)) return state;
      return { ...state, activeTab: action.id };
    case 'tab/move': {
      const tabs = state.tabs.slice();
      const from = tabs.findIndex(t => t.id === action.id);
      const to = tabs.findIndex(t => t.id === action.before);
      if (from < 0 || to < 0 || from === to) return state;
      const [t] = tabs.splice(from, 1);
      tabs.splice(tabs.findIndex(x => x.id === action.before), 0, t);
      return { ...state, tabs };
    }
    case 'tab/rekey':
      return { ...state, tabs: state.tabs.map(t => (t.id === action.from ? { ...t, ...action.patch } : t)) };
    default:
      return state;
  }
}

// Files touched by tool calls in a chat, newest first.
export function filesTouched(messages) {
  const map = new Map();
  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    for (const b of m.blocks) {
      if (b.type !== 'tool_call' || !b.args) continue;
      const p = b.args.path || b.args.file_path || b.args.file;
      if (typeof p !== 'string') continue;
      const kind = /write|edit|patch|create/i.test(b.name) ? 'write' : 'read';
      const prev = map.get(p);
      map.set(p, { path: p, kind: prev && prev.kind === 'write' ? 'write' : kind, count: (prev ? prev.count : 0) + 1, time: m.time });
    }
  }
  return [...map.values()].reverse();
}

export function toolStats(messages) {
  const counts = {};
  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    for (const b of m.blocks) if (b.type === 'tool_call') counts[b.name] = (counts[b.name] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}
