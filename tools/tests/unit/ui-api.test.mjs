// Unit tests for src/app/api.js: the only door between the UI and window.zot. api.js reads window.zot when it is
// imported, so every case sets a fake globalThis.window first and imports its own copy (query string).
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const API = pathToFileURL(path.join(here, '..', '..', '..', 'src', 'app', 'api.js')).href;
let pass = 0, fail = 0, n = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (extra ? ' ' + extra : '')); } };
async function load(bridge) {
  if (bridge === undefined) delete globalThis.window; else globalThis.window = { zot: bridge };
  return import(API + '?case=' + (++n));
}

try {
  let m = await load({ pathForFile: (f) => 'C:\\x\\' + f.name });
  ok(m.localPathOf({ name: 'a.png' }) === 'C:\\x\\a.png', 'localPathOf returns the bridge value');

  m = await load({});
  ok(m.localPathOf({ name: 'a.png' }) === '', 'localPathOf is empty when the bridge has no pathForFile');
  m = await load(undefined);
  ok(m.localPathOf({ name: 'a.png' }) === '', 'localPathOf is empty with no window');
  ok(m.hasBridge === false, 'hasBridge is false with no window');
  m = await load({ pathForFile: () => { throw new Error('boom'); } });
  ok(m.localPathOf({}) === '', 'localPathOf is empty when pathForFile throws');
  m = await load({ pathForFile: () => undefined });
  ok(m.localPathOf({}) === '', 'localPathOf is empty when pathForFile returns nothing');

  m = await load(undefined);
  const c0 = await m.hostCaps();
  ok(c0 && typeof c0 === 'object' && Object.keys(c0).length === 0, 'hostCaps is {} with no bridge');

  let calls = 0;
  const caps = { preview: true, localFiles: true };
  m = await load({ invoke: async (ch) => { calls++; return ch === 'app:info' ? { ok: true, caps } : { ok: false }; } });
  const [a, b] = await Promise.all([m.hostCaps(), m.hostCaps()]);
  const c = await m.hostCaps();
  ok(a.preview === true && b.localFiles === true && c.preview === true, 'hostCaps returns caps from app:info');
  ok(calls === 1, 'hostCaps calls app:info once for three calls', 'calls=' + calls);

  m = await load({ invoke: async () => { throw new Error('down'); } });
  ok(Object.keys(await m.hostCaps()).length === 0, 'hostCaps is {} when app:info fails');
  m = await load({ invoke: async () => ({ ok: true, version: '1' }) });
  ok(Object.keys(await m.hostCaps()).length === 0, 'hostCaps is {} when app:info has no caps');

  m = await load({ invoke: async (ch, p) => ({ ok: true, ch, p }) });
  const r = await m.api('x:y', { a: 1 });
  ok(r.ok && r.ch === 'x:y' && r.p.a === 1 && m.hasBridge === true, 'api and hasBridge are unchanged');
} catch (e) {
  fail++; console.log('FAIL crashed ' + (e && e.stack || e));
}
console.log(`SUMMARY ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
