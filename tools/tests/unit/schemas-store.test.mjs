// @ts-check
// Input schemas of run:*, chats:* (electron/services/store.schema.cjs) and drafts:* (electron/drafts.schema.cjs).
// Every call site in src/ has a case with the payload copied from that call (plan, Review Focus 1), optional fields absent
// and present; every field has at least one refused case. No Electron, no files.
import { createRequire } from 'module';
import { isDeepStrictEqual } from 'util';
const require = createRequire(import.meta.url);
const store = require('../../../electron/services/store.schema.cjs').runChats;
const drafts = require('../../../electron/drafts.schema.cjs');
const shp = require('../../../electron/api/shapes.cjs');
const { groups, schemas } = require('../../../electron/api/schemas.cjs');
const { createRegistry } = require('../../../electron/api/registry.cjs');

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => {
  n++; if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`);
};
/** @type {Record<string, any>} */
const all = { ...store, ...drafts };
/** @param {string} ch @param {unknown} v */
const parse = (ch, v) => all[ch].input.safeParse(v);
// Accepted AND handed on unchanged: in enforce mode the handler gets the parsed value, so nothing may be dropped or added.
/** @param {string} ch @param {unknown[]} list */
const accepts = (ch, list) => list.every((v) => { const r = parse(ch, v); return r.success && isDeepStrictEqual(r.data, v); });
/** @param {any} r */
const issues = (r) => r.error.issues.map((/** @type {any} */ x) => x.path.join('.') + ':' + x.code).join(',');
/** @param {string} ch @param {unknown[]} list */
const why = (ch, list) => list.map((v, i) => {
  const r = parse(ch, v);
  return r.success ? (isDeepStrictEqual(r.data, v) ? '' : `#${i} changed`) : `#${i} ${issues(r)}`;
}).filter(Boolean).join(' | ');
/** @param {string} ch @param {unknown[]} list */
const refuses = (ch, list) => list.every((v) => !parse(ch, v).success);
/** @param {string} ch @param {unknown[]} list */
const passed = (ch, list) => list.map((v, i) => (parse(ch, v).success ? `#${i}` : '')).filter(Boolean).join(',');
/** @param {any} s @param {unknown[]} l */
const okAll = (s, l) => l.every((v) => s.safeParse(v).success);
/** @param {any} s @param {unknown[]} l */
const noneOk = (s, l) => l.every((v) => !s.safeParse(v).success);

// Paths in the style of the fixtures: no real names, no machine names.
const S1 = 'C:\\work\\zot-home\\sessions\\20261218-101500-abcd1234.jsonl';
const S2 = 'C:\\work\\zot-home\\sessions\\20261218-101600-ef567890.jsonl';
const NEW = 'new:2f1c7a52-6a4e-4d0e-9b1f-0c8a1d2e3f40';
const PROJ = 'C:\\work\\demo';
const UNC = '\\\\fileserver\\projects\\demo';
const MEDIA = 'C:\\work\\userData\\media\\sent\\0a1b2c3d4e5f60718293.png';
// What chats:attach answers (store.cjs mediaEntry) and what the composer keeps (Chat.jsx setAtts).
const ENTRY = {
  id: '0a1b2c3d4e5f60718293', file: MEDIA, url: 'file:///C:/work/userData/media/sent/0a1b2c3d4e5f60718293.png',
  name: 'shot.png', kind: 'image', from: 'you', bytes: 2048, time: '2026-12-18T10:15:00.000Z',
};
// What the composer saves as a draft (Chat.jsx setAtts: six fields, url/kind/bytes may be undefined).
const DRAFT_ATT = { id: ENTRY.id, file: ENTRY.file, url: undefined, name: ENTRY.name, kind: undefined, bytes: undefined };
const RUN = '9b2d5c1e-3f4a-4b6c-8d7e-1f2a3b4c5d6e';
const PID = 'p-0a1b2c3d4e5f';

try {
  // The contract the api-channels test reads.
  const want = ['run:list', 'run:pause', 'run:start', 'run:stop', 'chats:app', 'chats:attach', 'chats:fork', 'chats:list', 'chats:load',
    'chats:remove', 'chats:search', 'chats:setMeta', 'drafts:del', 'drafts:get', 'drafts:set'].sort();
  ok('G01 the two maps hold exactly the 15 channels', isDeepStrictEqual(Object.keys(all).sort(), want), Object.keys(all).sort().join(','));
  // Other groups join schemas.cjs later (Task 7: projects, tasks); schemas-tasks.test.mjs checks the whole merge.
  ok('G02 schemas.cjs holds the 15 channels with these entries', want.every((c) => schemas[c] === all[c]));
  const modes = groups.filter((/** @type {any} */ g) => g.map === store || g.map === drafts).map((/** @type {any} */ g) => g.mode);
  ok('G03 both groups are enforced', modes.length === 2 && modes.every((/** @type {string} */ m) => m === 'enforce'), JSON.stringify(modes));
  ok('G04 no channel has a remote level (Decision 5)', Object.values(all).every((e) => e.remote === undefined || e.remote === 'no'));
  ok('G05 anyAbsPath: local and network-share paths yes; relative, device, control characters, too long no',
    okAll(shp.anyAbsPath, [PROJ, 'D:/work/site', UNC, UNC + '\\a b.png', 'C:\\' + 'a'.repeat(997)])
    && noneOk(shp.anyAbsPath, ['', 'work\\demo', '.\\x', '\\\\?\\C:\\x', '\\\\.\\COM1', '//?/C:/x', 'C:\\a\rb', 'C:\\a\0b',
      'C:\\' + 'a'.repeat(998), 5, null]));
  ok('G06 attachment: known fields typed, other fields kept (loose)',
    okAll(shp.attachment, [{}, ENTRY, { ...ENTRY, older: 1 }]) && shp.attachment.parse({ ...ENTRY, older: 1 }).older === 1
    && noneOk(shp.attachment, [{ ...ENTRY, file: 1 }, { ...ENTRY, bytes: 'x' }, { name: 'x'.repeat(4001) }, 'x', null]));

  // run:list: App.jsx:231, a14/a16/a17 step files
  ok('RL1 run:list accepts {}', accepts('run:list', [{}]), why('run:list', [{}]));
  ok('RL2 run:list refuses an unknown key', refuses('run:list', [{ x: 1 }]));

  // run:start: App.jsx:409 (new chat, saved chat, sub-chat, no model yet, project on a share), a17-tasks-stress.js:210 and :231
  const startNew = {
    runId: RUN, chatKey: NEW, prompt: 'Build the page', attachments: [], cwd: PROJ, sessionPath: null,
    provider: 'anthropic', model: 'claude-haiku-4-5', reasoning: '', parent: null, widths: [],
  };
  const startSaved = {
    ...startNew, chatKey: S1, sessionPath: S1, attachments: [ENTRY, DRAFT_ATT], reasoning: 'medium', parent: S2,
    widths: [360, 390, 820, 1366, 1920],
  };
  const M = { provider: 'anthropic', model: 'claude-test-1' };
  const starts = [
    startNew, startSaved,
    { ...startNew, provider: undefined, model: undefined, reasoning: undefined, cwd: '' },
    { ...startNew, provider: null, model: null, reasoning: null },
    { ...startNew, cwd: UNC },
    { ...startNew, prompt: '', attachments: [ENTRY] },
    { chatKey: S1, sessionPath: S1, prompt: 'A question of my own [think:3000]', cwd: PROJ, ...M },
    { chatKey: 'new:own0' + 1766052900000, prompt: 'My own chat 0 [think:15000]', cwd: PROJ, ...M },
    { prompt: 'x'.repeat(10000000), chatKey: NEW },
  ];
  ok('RS1 run:start accepts every call-site payload unchanged', accepts('run:start', starts), why('run:start', starts));
  const startBad = [
    { ...startNew, x: 1 }, // unknown key
    { ...startNew, prompt: 5 }, { ...startNew, prompt: 'x'.repeat(10000001) },
    { ...startNew, chatKey: 'chat 1' }, { ...startNew, chatKey: 'sessions\\a.jsonl' }, { ...startNew, chatKey: 'C:\\work\\a.json' },
    { ...startNew, chatKey: 7 },
    { ...startNew, cwd: 'work\\demo' }, { ...startNew, cwd: '\\\\?\\C:\\work' }, { ...startNew, cwd: 'C:\\a\0b' },
    { ...startNew, cwd: 'C:\\' + 'a'.repeat(1000) }, { ...startNew, cwd: 3 },
    { ...startNew, sessionPath: 'a.jsonl' }, { ...startNew, sessionPath: 'C:\\work\\a.txt' }, { ...startNew, sessionPath: '' },
    { ...startNew, runId: 'has space' }, { ...startNew, runId: 'a'.repeat(81) },
    { ...startNew, provider: 1 }, { ...startNew, model: 'm'.repeat(201) }, { ...startNew, reasoning: {} },
    { ...startNew, parent: 'x' }, { ...startNew, widths: ['360'] }, { ...startNew, widths: Array(101).fill(360) },
    { ...startNew, attachments: 'x' }, { ...startNew, attachments: [ENTRY, 5] }, { ...startNew, attachments: [{ ...ENTRY, file: 5 }] },
    { ...startNew, attachments: Array(51).fill(ENTRY) },
  ];
  ok('RS2 run:start refuses each bad field', refuses('run:start', startBad), passed('run:start', startBad));

  // run:pause: App.jsx:519, a17:204
  const pauses = [
    { runId: RUN, chatKey: NEW, pause: true }, { runId: RUN, chatKey: S1, pause: false },
    { runId: 'a1b2c3d4e5f6', chatKey: 'new:a1b2c3d4e5f6', pause: false }, {},
  ];
  ok('RP1 run:pause accepts the call-site payloads', accepts('run:pause', pauses), why('run:pause', pauses));
  const pauseBad = [{ runId: RUN, pause: 'yes' }, { runId: 'a b' }, { chatKey: 'chat' }, { runId: RUN, extra: true }];
  ok('RP2 run:pause refuses each bad field', refuses('run:pause', pauseBad), passed('run:pause', pauseBad));

  // run:stop: App.jsx:531 and :861, a17:286
  const stops = [{ runId: RUN, chatKey: NEW }, { runId: RUN }, { runId: 'a1b2c3d4e5f6', chatKey: 'new:a1b2c3d4e5f6' }, { chatKey: S1 }];
  ok('RT1 run:stop accepts the call-site payloads', accepts('run:stop', stops), why('run:stop', stops));
  const stopBad = [{ runId: 5 }, { runId: '../x' }, { chatKey: 'relative.jsonl' }, { runId: RUN, now: true }];
  ok('RT2 run:stop refuses each bad field', refuses('run:stop', stopBad), passed('run:stop', stopBad));

  // chats:list: App.jsx:139, a11 step file
  ok('CL1 chats:list accepts {}', accepts('chats:list', [{}]));
  ok('CL2 chats:list refuses an unknown key', refuses('chats:list', [{ all: true }]));

  // chats:app: App.jsx:278
  ok('CA1 chats:app accepts { key: session file }', accepts('chats:app', [{ key: S1 }]), why('chats:app', [{ key: S1 }]));
  const appBad = [{}, { key: 'a.jsonl' }, { key: 'C:\\x\\a.txt' }, { key: 1 }, { key: S1, more: 1 }];
  ok('CA2 chats:app refuses each bad field', refuses('chats:app', appBad), passed('chats:app', appBad));

  // chats:setMeta: App.jsx:303 (app and ''), :382, :428, :471, :478; Sidebar.jsx:123 (rename, also a new chat), :254
  const metas = [
    { key: S1, patch: { app: 'apps/web' } }, { key: S1, patch: { app: '' } }, { key: S1, patch: { unread: false } },
    { key: S1, patch: { title: 'Fix the header…' } }, { key: S1, patch: { unread: true } }, { key: S1, patch: { title: 'x'.repeat(120) } },
    { key: NEW, patch: { title: 'Renamed' } }, { key: S2, patch: { pinned: true } }, { key: S1, patch: { parent: null } },
    { key: S1, patch: { parent: S2 } }, { key: S1, patch: { app: 'web', appPicked: false } },
    { key: S1, patch: { quality: { score: 3, ok: true, note: 'x' } } },
  ];
  ok('CM1 chats:setMeta accepts every call-site payload unchanged', accepts('chats:setMeta', metas), why('chats:setMeta', metas));
  const metaBad = [
    { patch: { pinned: true } }, { key: S1 }, { key: 'chat', patch: {} }, { key: S1, patch: { pinned: 'yes' } },
    { key: S1, patch: { title: 'x'.repeat(201) } }, { key: S1, patch: { color: 'red' } }, { key: S1, patch: {}, x: 1 },
    { key: S1, patch: { parent: 'up' } }, { key: S1, patch: { quality: { a: { deep: 1 } } } },
    { key: S1, patch: { quality: Object.fromEntries(Array.from({ length: 51 }, (_, i) => ['k' + i, 1])) } },
    { key: S1, patch: { app: 'a'.repeat(1001) } }, { key: S1, patch: 'title' },
  ];
  ok('CM2 chats:setMeta refuses each bad field', refuses('chats:setMeta', metaBad), passed('chats:setMeta', metaBad));

  // chats:load: App.jsx:386, :429, :717
  const loads = [{ key: S1, limit: 300 }, { key: S1, limit: 5000 }, { key: S1 }];
  ok('CO1 chats:load accepts the call-site payloads', accepts('chats:load', loads), why('chats:load', loads));
  const loadBad = [{ key: NEW, limit: 300 }, { key: S1, limit: '300' }, { key: S1, limit: Infinity }, { key: 'a.jsonl' }, { key: S1, from: 0 }];
  ok('CO2 chats:load refuses each bad field', refuses('chats:load', loadBad), passed('chats:load', loadBad));

  // chats:fork: App.jsx:425
  ok('CF1 chats:fork accepts { key }', accepts('chats:fork', [{ key: S1 }, { key: NEW }]), why('chats:fork', [{ key: S1 }, { key: NEW }]));
  const forkBad = [{}, { key: 'x' }, { key: S1, as: 'copy' }];
  ok('CF2 chats:fork refuses each bad field', refuses('chats:fork', forkBad), passed('chats:fork', forkBad));

  // chats:search: App.jsx:894 (the box has no length limit; the handler reads the first 500 characters)
  const searches = [{ query: 'header' }, { query: 'x'.repeat(10000) }, {}];
  ok('CS1 chats:search accepts the call-site payloads', accepts('chats:search', searches), why('chats:search', searches));
  const searchBad = [{ query: 5 }, { query: 'x'.repeat(10001) }, { query: 'a', limit: 3 }];
  ok('CS2 chats:search refuses each bad field', refuses('chats:search', searchBad), passed('chats:search', searchBad));

  // chats:remove: Sidebar.jsx:131 (the chat and its sub-chats; a sub-chat may still be new)
  const removes = [{ keys: [S1] }, { keys: [S1, S2, NEW] }];
  ok('CR1 chats:remove accepts the call-site payloads', accepts('chats:remove', removes), why('chats:remove', removes));
  const removeBad = [{}, { keys: S1 }, { keys: ['x'] }, { keys: [S1, 3] }, { keys: Array(10001).fill(S1) }, { keys: [S1], hard: true }];
  ok('CR2 chats:remove refuses each bad field', refuses('chats:remove', removeBad), passed('chats:remove', removeBad));

  // chats:attach: Chat.jsx:798 through addFiles (drop or paste with a path, file picker, pasted bytes, no chat yet)
  const dataUrl = 'data:image/png;base64,' + 'iVBORw0KGgo='.repeat(10);
  const attaches = [
    { files: ['C:\\work\\demo\\shot.png'], chatKey: NEW, projectId: PID }, { files: ['C:\\a.png', 'D:\\b.txt'], chatKey: S1, projectId: null },
    { dataUrl, name: '', chatKey: null, projectId: null }, { dataUrl, name: 'x'.repeat(255) + '.png', chatKey: NEW, projectId: PID },
    { files: [UNC + '\\shot.png'], chatKey: S1, projectId: PID }, { files: Array(21).fill('C:\\a.png') }, { files: ['C:\\a.png'] },
  ];
  ok('CT1 chats:attach accepts every call-site payload unchanged', accepts('chats:attach', attaches), why('chats:attach', attaches));
  const attachBad = [
    { files: ['shot.png'] }, { files: 'C:\\a.png' }, { files: ['\\\\.\\PhysicalDrive0'] }, { files: ['C:\\a\nb.png'] },
    { files: Array(10001).fill('C:\\a.png') }, { dataUrl: 5 }, { dataUrl: 'x'.repeat(Math.ceil(25 * 1024 * 1024 * 1.4) + 301) },
    { dataUrl, name: 'x'.repeat(1001) }, { dataUrl, name: 3 }, { files: ['C:\\a.png'], chatKey: 'chat' },
    { files: ['C:\\a.png'], projectId: 'p'.repeat(201) }, { files: ['C:\\a.png'], move: true },
  ];
  ok('CT2 chats:attach refuses each bad field', refuses('chats:attach', attachBad), passed('chats:attach', attachBad));

  // drafts:get: Chat.jsx:30; b5-drafts unit test (keys)
  const gets = [{}, { keys: ['zs.draft.new-none', 'zs.draft.big'] }];
  ok('DG1 drafts:get accepts the call-site payloads', accepts('drafts:get', gets), why('drafts:get', gets));
  const getBad = [{ keys: 'zs.draft.x' }, { keys: ['zs.model'] }, { keys: Array(501).fill('zs.draft.x') }, { all: true }];
  ok('DG2 drafts:get refuses each bad field', refuses('drafts:get', getBad), passed('drafts:get', getBad));

  // drafts:set: Chat.jsx:26 through draftSet (text, the composer's six-field records, a new chat's full records) and :40 (from
  // localStorage, any older record); b5-drafts: a draft over 200 000 characters is cut by the handler, not refused here
  const sets = [
    { key: 'zs.draft.new-none', value: 'hello' }, { key: 'zs.draft.' + S1, value: 'x'.repeat(200000) },
    { key: 'zs.atts.' + S1, value: [DRAFT_ATT] }, { key: 'zs.atts.new-p-0a1b2c3d4e5f-sub', value: [ENTRY, ENTRY] },
    { key: 'zs.draft.' + NEW, value: '' }, { key: 'zs.atts.' + NEW, value: [] }, { key: 'zs.draft.big', value: 'y'.repeat(250000) },
    { key: 'zs.atts.C:\\s\\a.jsonl', value: [{ id: 'x', file: 'C:\\m\\a.png', name: 'a.png', kind: 'image', bytes: 3, evil: 'no' }] },
  ];
  ok('DS1 drafts:set accepts every call-site payload unchanged', accepts('drafts:set', sets), why('drafts:set', sets));
  const setBad = [
    { key: 'zs.model', value: 'x' }, { key: '__proto__', value: 'x' }, { key: 'zs.draft.' + 'x'.repeat(1992), value: 'x' },
    { value: 'x' }, { key: 'zs.draft.x' }, { key: 'zs.draft.obj', value: { a: 1 } }, { key: 'zs.draft.x', value: 'x'.repeat(10000001) },
    { key: 'zs.atts.x', value: Array(51).fill(ENTRY) }, { key: 'zs.atts.x', value: [{ ...ENTRY, bytes: '3' }] },
    { key: 'zs.atts.x', value: ['C:\\a.png'] }, { key: 'zs.draft.x', value: 'x', at: 1 },
  ];
  ok('DS2 drafts:set refuses each bad field', refuses('drafts:set', setBad), passed('drafts:set', setBad));

  // drafts:del: Chat.jsx:27 through draftDel; keys (no UI caller, read by the handler)
  const dels = [{ key: 'zs.draft.' + NEW }, { key: 'zs.atts.' + S1 }, { keys: ['zs.draft.a', 'zs.atts.a'] }];
  ok('DD1 drafts:del accepts the call-site payloads', accepts('drafts:del', dels), why('drafts:del', dels));
  const delBad = [{ key: 'other.x' }, { key: 5 }, { keys: ['zs.x'] }, { keys: Array(501).fill('zs.draft.x') }, { key: 'zs.draft.x', all: true }];
  ok('DD2 drafts:del refuses each bad field', refuses('drafts:del', delBad), passed('drafts:del', delBad));

  // A zot home on a network share (ZOT_HOME=\\server\...): every saved chat is keyed by a UNC session file and must pass.
  const U1 = '\\\\fileserver\\home\\zot\\sessions\\20261218-101500-abcd1234.jsonl';
  const unc = [
    ['chats:load', { key: U1, limit: 300 }], ['chats:app', { key: U1 }], ['chats:setMeta', { key: U1, patch: { pinned: true } }],
    ['chats:remove', { keys: [U1, NEW] }], ['chats:fork', { key: U1 }], ['run:stop', { runId: RUN, chatKey: U1 }],
    ['run:start', { ...startNew, chatKey: U1, sessionPath: U1, parent: U1, cwd: UNC }],
  ];
  const uncBad = unc.filter(([ch, v]) => !accepts(/** @type {string} */ (ch), [v])).map(([ch]) => ch);
  ok('UN1 a session file on a network share passes every chat channel unchanged', uncBad.length === 0, uncBad.join(','));
  const devBad = [['chats:load', { key: '\\\\?\\C:\\s\\a.jsonl' }], ['run:start', { ...startNew, sessionPath: '\\\\.\\h\\a.jsonl' }],
    ['chats:setMeta', { key: '\\\\?\\UNC\\h\\s\\a.jsonl', patch: {} }]];
  ok('UN2 a device path as session file is still refused', devBad.every(([ch, v]) => !parse(/** @type {string} */ (ch), v).success));

  const million = Object.fromEntries(Array.from({ length: 1000000 }, (_, i) => ['k' + i, 1]));
  const tq = Date.now();
  const manyKeys = parse('chats:setMeta', { key: S1, patch: { quality: million } });
  const dq = Date.now() - tq;
  ok('H02 a quality record with 1 000 000 keys is refused in under 500 ms (key enumeration alone is about 200 ms; was 1175 ms)', !manyKeys.success && dq < 500, dq + ' ms');
  // Hostile payloads (Review Focus 2): refused, and quickly.
  const t0 = Date.now();
  const hostile = [
    ['run:start', { chatKey: NEW, prompt: 'x'.repeat(50 * 1024 * 1024) }], ['chats:remove', { keys: Array(100000).fill(S1) }],
    ['chats:attach', { files: Array(100000).fill('C:\\a.png') }], ['drafts:set', { key: 'zs.draft.x', value: Array(100000).fill(ENTRY) }],
  ];
  const allRefused = hostile.every(([ch, v]) => !parse(/** @type {string} */ (ch), v).success);
  ok('H01 hostile payloads are refused within 2 s', allRefused && Date.now() - t0 < 2000, `${allRefused} ${Date.now() - t0} ms`);

  // Through the registry with the real groups: the handler gets the payload as sent, a bad one never reaches it.
  /** @type {string[]} */
  const logs = [];
  const reg = createRegistry({ testing: false, env: {}, log: (...a) => logs.push(a.join(' ')), sizeOf: (v) => JSON.stringify(v).length });
  /** @type {any} */
  let seen = null;
  for (const ch of Object.keys(all)) reg.handle(ch, (p) => { seen = p; return { ok: true }; });
  for (const g of groups) reg.useSchemas(g.map, { mode: g.mode });
  const ipc = { transport: /** @type {'ipc'} */ ('ipc') };
  let res = await reg.invoke('run:start', structuredClone(startSaved), ipc);
  ok('E01 enforce: a call-site payload reaches the handler as sent', res.ok === true && isDeepStrictEqual(seen, startSaved), JSON.stringify(res));
  seen = null;
  res = await reg.invoke('run:start', { ...startNew, prompt: 'x'.repeat(10000001) }, ipc);
  ok('E02 enforce: a too long prompt is refused with the plain text and never reaches the handler',
    res.ok === false && res.invalid === true && res.error === 'That request is not valid.' && seen === null, JSON.stringify(res));
  ok('E03 enforce: the log line names the path and code, never the value',
    logs.some((l) => /^SCHEMA MISMATCH run:start prompt:too_big$/.test(l)) && !logs.some((l) => /xxxx/.test(l)), logs.join('|'));
  res = await reg.invoke('drafts:get', undefined, ipc);
  ok('E04 enforce: a missing payload is {} (drafts:get answers)', res.ok === true && isDeepStrictEqual(seen, {}), JSON.stringify(res));
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + ((e && /** @type {Error} */ (e).stack) || e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
