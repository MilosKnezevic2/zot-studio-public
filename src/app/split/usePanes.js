// Split view state for App.jsx. It hands App the same chatKey / setChatKey / draft / setDraft it always had; they now
// mean "the focused pane", so every single-pane path stays as it was. The open* calls answer at once (from a ref of
// the current layout) so the caller can show "full" right away.
import { useCallback, useMemo, useRef, useState } from 'react';
import * as Lay from './layout.js';
import { chatGone } from './layout.js';

/** @typedef {import('./layout.js').Layout} Layout */
/** @typedef {import('./layout.js').Draft} Draft */
export const FULL_TEXT = 'Split view holds 3 chats. Close one first.';
export const HERE_TEXT = 'A new chat of this project is already open.';

export function usePanes() {
  const [layout, setLayoutRaw] = useState(() => Lay.single());
  const ref = useRef(layout);
  const nextId = useRef(1);
  /** @param {Layout} next */
  const commit = useCallback((next) => { if (next !== ref.current) { ref.current = next; setLayoutRaw(next); } }, []);
  /** @param {(l: Layout) => Layout} fn */
  const change = useCallback((fn) => commit(fn(ref.current)), [commit]);

  const setChatKey = useCallback((/** @type {any} */ v) => change(l => {
    const cur = Lay.focusedPane(l).chatKey;
    return Lay.setFocused(l, { chatKey: typeof v === 'function' ? v(cur) : v });
  }), [change]);
  const setDraft = useCallback((/** @type {any} */ v) => change(l => {
    const cur = Lay.focusedPane(l).draft;
    return Lay.setFocusedDraft(l, typeof v === 'function' ? v(cur) : v);
  }), [change]);
  const openChatInPane = useCallback((/** @type {string} */ key) => {
    const r = Lay.openChat(ref.current, key, 'pane-' + nextId.current++);
    commit(r.layout);
    return r.result;
  }, [commit]);
  const openDraftInPane = useCallback((/** @type {Draft} */ draft) => {
    const r = Lay.openDraft(ref.current, draft, 'pane-' + nextId.current++);
    commit(r.layout);
    return r.result;
  }, [commit]);
  const focus = useCallback((/** @type {string} */ id) => change(l => Lay.focusPane(l, id)), [change]);
  const focusedId = useCallback(() => ref.current.focus, []);
  const setChatIn = useCallback((/** @type {string} */ id, /** @type {string} */ key) => change(l => Lay.setChatIn(l, id, key)), [change]);
  const close = useCallback((/** @type {string} */ id) => change(l => Lay.closePane(l, id)), [change]);
  const rekey = useCallback((/** @type {string} */ from, /** @type {string} */ to) => change(l => Lay.rekey(l, from, to)), [change]);
  /** @param {{ chat: (key: string) => boolean, project: (id: string) => boolean }} alive @returns {boolean} changed */
  const prune = useCallback((alive) => { const before = ref.current; change(l => Lay.prune(l, alive)); return ref.current !== before; }, [change]);

  const focused = Lay.focusedPane(layout);
  return useMemo(() => ({
    layout, chatKey: focused.chatKey, draft: focused.draft, setChatKey, setDraft,
    openChatInPane, openDraftInPane, focus, focusedId, setChatIn, close, rekey, prune, full: layout.panes.length >= Lay.MAX_PANES,
  }), [layout, focused, setChatKey, setDraft, openChatInPane, openDraftInPane, focus, focusedId, setChatIn, close, rekey, prune]);
}

/** What a pane shows, for its header, the tab row and the awareness report.
 * @param {import('./layout.js').Pane} pane
 * @param {{ chats: Record<string, any>, chatList: any[], projects: any[], running: Set<string> }} src */
export function describePane(pane, { chats, chatList, projects, running }) {
  const chat = pane.chatKey ? chats[pane.chatKey] || null : null;
  const item = pane.chatKey ? chatList.find(c => c.key === pane.chatKey) : null;
  const pid = pane.chatKey ? ((item && item.projectId) ?? (chat && chat.projectId) ?? null) : pane.draft.projectId;
  const project = pid ? projects.find(p => p.id === pid && !p.archived) || null : null;
  const title = pane.chatKey ? ((item && item.title) || (chat && chat.title) || 'Chat') : (pane.draft.parent ? 'New sub-chat' : 'New chat');
  return { chat, title: String(title), project, projectCwd: project ? String(project.path || '') : '', running: !!(pane.chatKey && running.has(pane.chatKey)) };
}

/** Which panes still have something to show: the chat exists (in this window or on disk) and its project was not
 * removed or archived (the window's copy keeps the project the chat was opened in). */
export function paneAlive({ chats, chatList, projects }) {
  const live = (id) => projects.some(p => p.id === id && !p.archived);
  return {
    project: live,
    chat: (k) => {
      const c = chats[k], inList = chatList.some(x => x.key === k);
      if ((!c && !inList) || chatGone(c, inList, chatList.length)) return false;
      return !(c && c.projectId) || live(c.projectId);
    },
  };
}
