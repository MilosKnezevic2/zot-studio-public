// The whole surface the UI gets: one invoke, one event subscription, one file-path helper.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listeners = new Map(); // channel -> Set<fn>
ipcRenderer.on('zs:event', (_e, channel, payload) => {
  const set = listeners.get(channel);
  if (!set) return;
  for (const fn of [...set]) { try { fn(payload); } catch (err) { console.error('[studio] listener for ' + channel + ' failed: ' + (err && err.message)); } }
});

const invoke = (channel, payload) => ipcRenderer.invoke('zs:invoke', String(channel), payload);

contextBridge.exposeInMainWorld('zot', {
  invoke,
  on(channel, cb) {
    if (typeof cb !== 'function') return () => {};
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(cb);
    return () => { const s = listeners.get(channel); if (s) s.delete(cb); };
  },
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } },
  // Kept for the design mockup (src/mockup), which predates the generic bridge.
  setTheme: (t) => invoke('win:theme', t),
  openExternal: (url) => invoke('shell:openExternal', { url }),
  openPath: (p) => invoke('shell:openPath', { path: p }),
  openLab: (o) => invoke('preview:lab', o),
});
