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
