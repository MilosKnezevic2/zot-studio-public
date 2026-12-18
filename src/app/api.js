// The only door between the UI and the main process. Calls never reject: a failure is a value.
const bridge = typeof window !== 'undefined' ? window.zot : null;

export async function api(channel, payload) {
  if (!bridge || !bridge.invoke) return { ok: false, error: 'Zot Studio is not running inside its desktop window.' };
  try {
    const r = await bridge.invoke(channel, payload);
    if (r && typeof r === 'object') return r;
    return { ok: true, value: r };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') };
  }
}

export function on(channel, cb) {
  if (!bridge || !bridge.on) return () => {};
  try { return bridge.on(channel, cb); } catch { return () => {}; }
}

export const hasBridge = !!(bridge && bridge.invoke);

// Real path of a dropped or pasted File. Empty outside the desktop window and for files that have no path
// (a browser upload, a pasted screenshot): the caller then sends the bytes instead.
export function localPathOf(file) {
  if (!bridge || !bridge.pathForFile) return '';
  try { return bridge.pathForFile(file) || ''; } catch { return ''; }
}

// What this host can do (app:info caps). Asked once; {} outside the desktop window or when the answer is missing.
let capsPromise = null;
export function hostCaps() {
  if (!capsPromise) capsPromise = api('app:info', {}).then(r => (r && r.ok && r.caps && typeof r.caps === 'object' ? r.caps : {}));
  return capsPromise;
}

// Window-chrome helpers: cosmetic, so a missing bridge is not an error.
export function openExternal(url) {
  if (!bridge || !bridge.openExternal) return false;
  try { bridge.openExternal(url); return true; } catch { return false; }
}
export function setWindowTheme(t) {
  if (!bridge || !bridge.setTheme) return;
  try { const p = bridge.setTheme(t); if (p && p.catch) p.catch(() => {}); } catch { /* window chrome is cosmetic */ }
}
