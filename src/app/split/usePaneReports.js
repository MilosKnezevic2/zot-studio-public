// Split view side effects that follow what the panes show: awareness gets one line per pane (awareness:view `panes`),
// and a chat that comes on screen (its pane shown by a tab, the Devices board closed) loses its unread mark.
// Also the two ways to open a pane from the sidebar and the header, with the toasts when nothing could open.
import { useEffect } from 'react';
import { api } from '../api.js';
import { reportView } from '../PreviewUI.jsx';
import { FULL_TEXT, HERE_TEXT } from './usePanes.js';

/** @param {{ layout: any, shown: string[], onScreen: Set<string|null>, chatList: any[], paneInfo: (p: any) => any, panes: any, toast: (t: string) => void, openChat: (k: string) => void, setView: (v: string) => void }} o */
export function usePaneReports({ layout, shown, onScreen, chatList, paneInfo, panes, toast, openChat, setView }) {
  const paneView = JSON.stringify(layout.panes.length > 1 ? layout.panes.map(p => { const d = paneInfo(p); return { projectCwd: d.projectCwd, chatKey: p.chatKey, title: d.title.slice(0, 120), focused: p.id === layout.focus, visible: shown.includes(p.id) }; }) : []);
  useEffect(() => { reportView({ panes: JSON.parse(paneView) }); }, [paneView]);
  const unreadShown = chatList.filter(c => c.unread && onScreen.has(c.key)).map(c => c.key).join('\n');
  useEffect(() => { if (unreadShown) unreadShown.split('\n').forEach(key => api('chats:setMeta', { key, patch: { unread: false } })); }, [unreadShown]);
  const splitChat = (/** @type {string} */ k) => { if (panes.openChatInPane(k) === 'full') toast(FULL_TEXT); else openChat(k); };
  const splitProject = (/** @type {string|null} */ id) => { const r = panes.openDraftInPane({ projectId: id || null, parent: null }); if (r === 'full' || r === 'here') toast(r === 'full' ? FULL_TEXT : HERE_TEXT); else setView('chat'); };
  return { splitChat, splitProject };
}
