// @ts-check
// The Electron IPC transport: checks who is asking, hands requests to the registry, forwards events to the windows.
'use strict';

/**
 * The Electron objects are `any`: this file is the one place that touches them.
 * @param {{
 *   ipcMain: any, BrowserWindow: any, windows: Set<any>, isAppUrl: (url: string) => boolean,
 *   registry: import('./registry.cjs').Registry, events: import('./events.cjs').Events,
 * }} deps
 * @returns {() => void} stops forwarding events
 */
function attachIpc({ ipcMain, BrowserWindow, windows, isAppUrl, registry, events }) {
  ipcMain.handle('zs:invoke', async (/** @type {any} */ e, /** @type {unknown} */ channel, /** @type {unknown} */ payload) => {
    // Only our own windows may talk to the backend; previews and web pages never can.
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w || !windows.has(w) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame || !isAppUrl(e.senderFrame.url)) return { ok: false, error: 'Not allowed.' };
    return registry.invoke(channel, payload, { transport: 'ipc', window: w });
  });
  // A window whose page crashed or is loading again gets nothing until it is back: events are hints, the page reloads
  // its data from disk when it starts.
  return events.subscribe((channel, payload) => {
    for (const w of windows) { try { if (!w.isDestroyed() && !w.webContents.isCrashed() && !w.webContents.isLoadingMainFrame()) w.webContents.send('zs:event', channel, payload); } catch { /* window closing */ } }
  });
}

module.exports = { attachIpc };
