// @ts-check
// Split view: the panes of the main window as one plain value and the rules that change it. Pure functions: every call
// returns a new layout (or the same one when nothing changes) and never touches its input. The focused pane is what the
// rest of App.jsx calls "the open chat". The layout is never saved: Studio always starts with one pane (owner, 2026-12-23).

export const MAX_PANES = 3;
export const PANE_MIN_W = 480;

/** @typedef {{ projectId: string|null, parent: any }} Draft */
/** @typedef {{ id: string, chatKey: string|null, draft: Draft }} Pane */
/** @typedef {{ panes: Pane[], focus: string, mru: string[] }} Layout */

/** @param {any} d @returns {Draft} */
const cleanDraft = (d) => ({ projectId: d && d.projectId != null ? d.projectId : null, parent: (d && d.parent) || null });

/** @param {string|null} [chatKey] @param {Draft} [draft] @returns {Layout} */
export function single(chatKey = null, draft) {
  return { panes: [{ id: 'main', chatKey: chatKey || null, draft: cleanDraft(draft) }], focus: 'main', mru: ['main'] };
}

/** @param {Layout} l @returns {Pane} */
export function focusedPane(l) {
  return l.panes.find(p => p.id === l.focus) || l.panes[0];
}

/** @param {Layout} l @param {string} id @returns {Layout} */
export function focusPane(l, id) {
  if (!l.panes.some(p => p.id === id)) return l;
  if (l.focus === id && l.mru[0] === id) return l;
  return { ...l, focus: id, mru: [id, ...l.mru.filter(x => x !== id)] };
}

/** @param {Layout} l @param {string} id @param {Partial<Pane>} patch @returns {Layout} */
const patchPane = (l, id, patch) => ({ ...l, panes: l.panes.map(p => (p.id === id ? { ...p, ...patch } : p)) });

/** @param {Layout} l @param {string} key @returns {Pane|null} */
export function paneOfChat(l, key) {
  return (key && l.panes.find(p => p.chatKey === key)) || null;
}

/** @param {Layout} l @param {string|null} projectId @returns {Pane|null} */
export function paneOfDraft(l, projectId) {
  const want = projectId == null ? null : projectId;
  return l.panes.find(p => p.chatKey === null && p.draft.projectId === want) || null;
}

/** A chat shown in another pane is focused there instead of being shown twice.
 * @param {Layout} l @param {{ chatKey?: string|null, draft?: Draft }} patch @returns {Layout} */
export function setFocused(l, patch) {
  const cur = focusedPane(l);
  if (patch.chatKey) {
    const other = paneOfChat(l, patch.chatKey);
    if (other && other.id !== cur.id) return focusPane(l, other.id);
  }
  /** @type {Partial<Pane>} */
  const next = {};
  if (patch.chatKey !== undefined && patch.chatKey !== cur.chatKey) next.chatKey = patch.chatKey || null;
  if (patch.draft !== undefined && patch.draft !== cur.draft) next.draft = cleanDraft(patch.draft);
  return Object.keys(next).length ? patchPane(l, cur.id, next) : l;
}

/** Two drafts of one project would share one saved draft text: the pane that already holds it takes the new draft.
 * @param {Layout} l @param {Draft} draft @returns {Layout} */
export function setFocusedDraft(l, draft) {
  const d = cleanDraft(draft);
  const cur = focusedPane(l);
  const other = paneOfDraft(l, d.projectId);
  if (other && other.id !== cur.id) return patchPane(focusPane(l, other.id), other.id, { draft: d });
  return setFocused(l, { draft: d });
}

/** @param {Layout} l @param {Pane} pane @returns {Layout} */
function insertAfterFocus(l, pane) {
  const at = l.panes.findIndex(p => p.id === l.focus);
  const panes = [...l.panes.slice(0, at + 1), pane, ...l.panes.slice(at + 1)];
  return focusPane({ ...l, panes, mru: [...l.mru, pane.id] }, pane.id);
}

/** 'here': the focused pane already is what was asked for, so nothing changed. @typedef {'opened'|'focused'|'here'|'full'} OpenResult */

/** @param {Layout} l @param {string} key @param {string} newId @returns {{ layout: Layout, result: OpenResult }} */
export function openChat(l, key, newId) {
  const have = paneOfChat(l, key);
  if (have) return { layout: focusPane(l, have.id), result: 'focused' };
  if (l.panes.length >= MAX_PANES) return { layout: l, result: 'full' };
  return { layout: insertAfterFocus(l, { id: newId, chatKey: key, draft: cleanDraft(null) }), result: 'opened' };
}

/** @param {Layout} l @param {Draft} draft @param {string} newId @returns {{ layout: Layout, result: OpenResult }} */
export function openDraft(l, draft, newId) {
  const d = cleanDraft(draft);
  const have = paneOfDraft(l, d.projectId);
  if (have && have.id === l.focus) return { layout: l, result: 'here' };
  if (have) return { layout: patchPane(focusPane(l, have.id), have.id, { draft: d }), result: 'focused' };
  if (l.panes.length >= MAX_PANES) return { layout: l, result: 'full' };
  return { layout: insertAfterFocus(l, { id: newId, chatKey: null, draft: d }), result: 'opened' };
}

/** A chat made after slow work (a sub-chat is forked first) goes to the pane it was sent from, which may no longer be
 * focused; the focused pane when that pane was closed. A chat already shown elsewhere is focused there.
 * @param {Layout} l @param {string} id @param {string} key @returns {Layout} */
export function setChatIn(l, id, key) {
  const pane = l.panes.find(p => p.id === id);
  if (!pane) return setFocused(l, { chatKey: key });
  const other = paneOfChat(l, key);
  if (other && other.id !== id) return focusPane(l, other.id);
  return pane.chatKey === key ? l : patchPane(l, id, { chatKey: key || null });
}

/** Closing a pane never touches its run; the focus goes to the left neighbour (the right one for the first pane).
 * @param {Layout} l @param {string} id @returns {Layout} */
export function closePane(l, id) {
  const at = l.panes.findIndex(p => p.id === id);
  if (at < 0 || l.panes.length <= 1) return l;
  const panes = l.panes.filter(p => p.id !== id);
  const mru = l.mru.filter(x => x !== id);
  if (l.focus !== id) return { ...l, panes, mru };
  const next = panes[Math.max(0, at - 1)];
  return { panes, focus: next.id, mru: [next.id, ...mru.filter(x => x !== next.id)] };
}

/** A new chat gets its session file as key after its first answer, in whatever pane it is.
 * @param {Layout} l @param {string} from @param {string} to @returns {Layout} */
export function rekey(l, from, to) {
  if (!l.panes.some(p => p.chatKey === from)) return l;
  return { ...l, panes: l.panes.map(p => (p.chatKey === from ? { ...p, chatKey: to } : p)) };
}

/** Panes whose chat was deleted or whose project was removed close; the last pane stays for App's own rule.
 * @param {Layout} l @param {{ chat: (key: string) => boolean, project: (id: string) => boolean }} alive @returns {Layout} */
export function prune(l, alive) {
  let out = l;
  for (const p of l.panes) {
    if (out.panes.length <= 1) break;
    const dead = p.chatKey ? !alive.chat(p.chatKey) : (p.draft.projectId != null && !alive.project(p.draft.projectId));
    if (dead) out = closePane(out, p.id);
  }
  return out;
}

/** App's rule for an open chat that no longer exists on disk (deleted, archived, removed in the terminal).
 * @param {any} chat @param {boolean} inList @param {number} listLength @returns {boolean} */
export function chatGone(chat, inList, listLength) {
  return !!chat && !!chat.sessionPath && !chat.run && !chat.loading && listLength > 0 && !inList && !!chat.loaded && !chat.fresh;
}

/** @param {number} width @returns {number} */
export function slotCount(width) {
  const n = Math.floor((Number(width) || 0) / PANE_MIN_W);
  return Math.max(1, Math.min(MAX_PANES, n));
}

/** The panes on screen for a width: the focused one, then the most recently focused; in layout order.
 * @param {Layout} l @param {number} width @returns {string[]} */
export function visibleIds(l, width) {
  const n = Math.min(slotCount(width), l.panes.length);
  const order = [l.focus, ...l.mru.filter(x => x !== l.focus), ...l.panes.map(p => p.id)];
  const pick = new Set();
  for (const id of order) { if (pick.size >= n) break; if (l.panes.some(p => p.id === id)) pick.add(id); }
  return l.panes.filter(p => pick.has(p.id)).map(p => p.id);
}
