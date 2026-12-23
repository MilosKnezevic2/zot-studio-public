// @ts-check
// The window's chat list against the list from disk (App.jsx refreshChats). Pure parts, tested in
// tools/tests/unit/chat-list-sync.test.mjs.

/** Answers of chats:list can arrive out of order (each one reads the disk anew): an older answer never replaces a newer
 * one. begin() numbers a call, accept(n) says whether its answer may be shown. */
export function listGate() {
  let sent = 0, shown = 0;
  return {
    begin: () => ++sent,
    /** @param {number} n */
    accept: (n) => { if (n <= shown) return false; shown = n; return true; },
  };
}

/** What a list from disk changes in the window's own chats: a chat renamed on disk gets the new name, and a new chat
 * stops counting as new once the list includes it and it does not run. Until then it is never taken for deleted
 * (layout.js chatGone), so its pane stays even when an answer was old, failed or the disk lagged.
 * @param {{ key: string, title?: string }[] | null | undefined} list
 * @param {Record<string, any>} chats
 * @returns {{ key: string, patch: { title?: string, fresh?: false } }[]} */
export function listPatches(list, chats) {
  /** @type {{ key: string, patch: { title?: string, fresh?: false } }[]} */
  const out = [];
  for (const it of list || []) {
    const c = chats[it.key];
    if (!c) continue;
    /** @type {{ title?: string, fresh?: false }} */
    const patch = {};
    if (it.title && c.title !== it.title) patch.title = it.title;
    if (c.fresh && !c.run) patch.fresh = false;
    if (patch.title !== undefined || patch.fresh !== undefined) out.push({ key: it.key, patch });
  }
  return out;
}
