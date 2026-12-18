// @ts-check
// Input schemas of projects:* (electron/services/store.schema.cjs, map `projects`) and tasks:* (electron/services/tasks.schema.cjs).
// Every call site in src/ and in the app test step files has a case with the payload copied from that call (plan, Review Focus
// 1), optional fields absent and present; every field has at least one refused case. No Electron, no files.
import { createRequire } from 'module';
import { isDeepStrictEqual } from 'util';
const require = createRequire(import.meta.url);
const store = require('../../../electron/services/store.schema.cjs');
const tasks = require('../../../electron/services/tasks.schema.cjs');
const { groups, schemas } = require('../../../electron/api/schemas.cjs');
const { createRegistry } = require('../../../electron/api/registry.cjs');

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => {
  n++; if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`);
};
/** @type {Record<string, any>} */
const all = { ...store.projects, ...tasks };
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
/** @param {string} name @param {string} ch @param {unknown[]} good @param {unknown[]} bad */
const both = (name, ch, good, bad) => {
  ok(`${name}1 ${ch} accepts every call-site payload unchanged`, accepts(ch, good), why(ch, good));
  ok(`${name}2 ${ch} refuses each bad field`, refuses(ch, bad), passed(ch, bad));
};

// Paths in the style of the fixtures: no real names, no machine names.
const PROJ = 'C:\\work\\demo';
const UNC = '\\\\fileserver\\projects\\demo';
const PID = 'p-0a1b2c3d4e5f';
const TID = '9f8e7d6c5b4a';
const M = { provider: 'anthropic', model: 'claude-test-1' };
const SEL = { provider: 'anthropic', model: 'claude-haiku-4-5', reasoning: 'high' };

try {
  const wantP = ['projects:create', 'projects:list', 'projects:remove', 'projects:update'];
  const wantT = ['tasks:add', 'tasks:clear', 'tasks:get', 'tasks:move', 'tasks:pause', 'tasks:plan', 'tasks:remove', 'tasks:retry',
    'tasks:setMode', 'tasks:skip', 'tasks:start', 'tasks:stop', 'tasks:update'];
  ok('G01 the projects map holds exactly the 4 projects channels', isDeepStrictEqual(Object.keys(store.projects).sort(), wantP),
    Object.keys(store.projects).join(','));
  ok('G02 the tasks map holds exactly the 13 tasks channels', isDeepStrictEqual(Object.keys(tasks).sort(), wantT),
    Object.keys(tasks).join(','));
  const merged = Object.assign({}, ...groups.map((/** @type {any} */ g) => g.map));
  ok('G03 schemas.cjs merges every group, the 17 included, and no channel is in two groups',
    isDeepStrictEqual(Object.keys(schemas).sort(), Object.keys(merged).sort())
    && [...wantP, ...wantT].every((c) => schemas[c] === all[c])
    && groups.reduce((s, /** @type {any} */ g) => s + Object.keys(g.map).length, 0) === Object.keys(merged).length);
  const mine = groups.filter((/** @type {any} */ g) => g.map === store.projects || g.map === tasks);
  ok('G04 the projects and tasks groups are enforced', mine.length === 2 && mine.every((/** @type {any} */ g) => g.mode === 'enforce'),
    JSON.stringify(mine.map((/** @type {any} */ g) => g.mode)));
  ok('G05 no channel has a remote level (Decision 5)', Object.values(all).every((e) => e.remote === undefined || e.remote === 'no'));

  // projects:list: App.jsx:137, Settings.jsx:1482 (no payload: {} through the registry, E04), a11:176, a13:70, a16:165, b5-state
  both('PL', 'projects:list', [{}], [{ x: 1 }, { all: true }]);

  // projects:create: NewProject.jsx:107 (attach to GitHub; existing, new and clone sources; GitHub not chosen while the folder
  // already has a remote = null), the step files a11 to a18 and b5-state ({ mode: 'existing', path, git: false }), a17:16 (new)
  const newRepo = { name: 'demo', private: true };
  const creates = [
    { mode: 'existing', path: PROJ, name: 'demo', github: 'new', repo: '', newRepo },
    { mode: 'existing', path: PROJ, name: 'demo', github: 'existing', repo: 'someone/demo', newRepo: { name: 'demo', private: false } },
    { mode: 'existing', path: PROJ, name: 'demo', github: null, repo: '', newRepo },
    { mode: 'existing', path: PROJ, parentDir: '', name: 'demo', cloneUrl: '', github: 'none', repo: '', newRepo: { name: '', private: true },
      git: true },
    { mode: 'existing', path: UNC, parentDir: 'D:\\sites', name: 'demo', cloneUrl: '', github: 'none', repo: '', newRepo, git: true },
    { mode: 'new', path: '', parentDir: PROJ, name: 'dental-clinic-site', cloneUrl: '', github: 'new', repo: '', newRepo, git: true },
    { mode: 'new', path: '', parentDir: UNC, name: 'site', cloneUrl: '', github: 'existing', repo: 'someone/site', newRepo, git: true },
    { mode: 'clone', path: '', parentDir: PROJ, name: 'site', cloneUrl: 'someone/site', github: 'none', repo: '', newRepo, git: true },
    { mode: 'clone', path: PROJ, parentDir: PROJ, name: 'site', cloneUrl: 'https://github.com/someone/site.git', github: 'none', repo: '',
      newRepo, git: true },
    { mode: 'existing', path: PROJ, git: false },
    { mode: 'existing', path: PROJ + '\\proj-d', git: false },
    { mode: 'new', parentDir: PROJ, name: 'proj-b', git: false },
    // A folder name is up to 255 characters; the handler shortens the shown name to 80 (safeName).
    { mode: 'existing', path: PROJ, name: 'n'.repeat(255), git: false },
    { mode: 'existing', path: PROJ, newRepo: { name: 'demo', private: true, description: 'A site' } },
  ];
  const cBad = [
    { mode: 'existing', path: PROJ, x: 1 }, { mode: 'move', path: PROJ }, { mode: 1, path: PROJ },
    { mode: 'existing', path: 'work\\demo' }, { mode: 'existing', path: '\\\\?\\C:\\work' }, { mode: 'existing', path: 'C:\\a\0b' },
    { mode: 'new', parentDir: 'work', name: 'x' }, { mode: 'new', parentDir: 5, name: 'x' }, { mode: 'existing', path: PROJ, name: 7 },
    { mode: 'existing', path: PROJ, name: 'n'.repeat(1001) }, { mode: 'clone', parentDir: PROJ, name: 'x', cloneUrl: 'u'.repeat(4001) },
    { mode: 'existing', path: PROJ, github: 'yes' }, { mode: 'existing', path: PROJ, repo: 3 }, { mode: 'existing', path: PROJ, git: 'no' },
    { mode: 'existing', path: PROJ, newRepo: { name: 'x', private: 'no' } },
    { mode: 'existing', path: PROJ, newRepo: { name: 'x', owner: 'y' } },
    { mode: 'existing', path: PROJ, newRepo: 'x' },
  ];
  both('PC', 'projects:create', creates, cBad);

  // projects:update: App.jsx:312 (addApp), :320 (removeApp), PreviewUI.jsx:762 (dev of the project or of a site in a subfolder),
  // Settings.jsx:1505 (every key it saves, null = use the global setting), Sidebar.jsx:122 (archive), :124 (rename), :268 (redetect),
  // a14:12, a14:141, a17:169 and :179
  const settings = [
    { provider: 'google', model: 'gemini-test-flash' }, { provider: null, model: null }, { reasoning: 'xhigh' }, { reasoning: null },
    { toolsBlocked: ['bash', 'web_fetch'] }, { toolsBlocked: [] }, { toolsBlocked: null }, { codemode: true }, { codemode: null },
    { maxSteps: 40 }, { maxSteps: null }, { budgetTask: 1 }, { budgetTask: 0.25 }, { budgetMonth: 1000000 }, { budgetMonth: null },
    { checks: [{ name: 'Tests', cmd: 'npm test' }, { cmd: 'npm run lint' }] }, { checks: null }, { checksAuto: true }, { checksAuto: null },
    { review: false }, { reviewFocus: ['security', 'database'] }, { reviewFocus: null }, { reviewModel: M }, { reviewModel: null },
    { provider: 'google', model: 'gemini-test-flash', budgetTask: 1, reviewFocus: ['security', 'database'],
      checks: [{ name: 'Node is there', cmd: 'node --version' }, { name: 'Unit tests', cmd: 'node -e "process.exit(3)"' }] },
    { checksAuto: true, review: true }, { checks: [], checksAuto: false },
    { checks: [{ name: 'no stray file', cmd: 'node -e "process.exit(require(\'fs\').existsSync(\'fake-output.txt\')?1:0)"' }],
      checksAuto: true },
  ];
  const updates = [
    { id: PID, patch: { addApp: PROJ + '\\apps\\web' } }, { id: PID, patch: { addApp: UNC + '\\web' } },
    { id: PID, patch: { removeApp: 'apps/web' } },
    { id: PID, patch: { app: 'apps/web', dev: { port: 5173, path: '/', lan: false, cmd: 'npm run dev' } } },
    { id: PID, patch: { dev: { port: 3000, path: '/', lan: true } } }, { id: PID, patch: { dev: null } },
    { id: PID, patch: { archived: true } }, { id: PID, patch: { archived: false } }, { id: PID, patch: { name: 'Clinic site' } },
    { id: PID, patch: { redetect: true } }, { id: PID, patch: { path: PROJ } }, { id: PID, patch: { path: UNC } }, { id: PID },
    { id: PID, patch: { dev: { cmd: 'npm start', framework: 'next', port: 80, path: 'no-slash' } } },
    ...settings.map((s) => ({ id: PID, patch: { settings: s } })),
  ];
  const s = (/** @type {any} */ v) => ({ id: PID, patch: { settings: v } });
  const uBad = [
    { id: PID, patch: {}, x: 1 }, { id: 'p 1', patch: {} }, { patch: {} }, { id: PID, patch: { nope: 1 } }, { id: PID, patch: 'x' },
    { id: PID, patch: { name: 5 } }, { id: PID, patch: { name: 'n'.repeat(1001) } }, { id: PID, patch: { archived: 'yes' } },
    { id: PID, patch: { path: 'work\\demo' } }, { id: PID, patch: { addApp: 'apps\\web' } }, { id: PID, patch: { addApp: '\\\\.\\COM1' } },
    { id: PID, patch: { removeApp: 4 } }, { id: PID, patch: { app: 'a'.repeat(1001) } }, { id: PID, patch: { redetect: 'yes' } },
    { id: PID, patch: { dev: { port: '3000' } } }, { id: PID, patch: { dev: { cmd: 'c'.repeat(4001) } } },
    { id: PID, patch: { dev: { lan: 1 } } },
    { id: PID, patch: { dev: { other: 1 } } }, { id: PID, patch: { dev: 'npm run dev' } },
    s({ maxSteps: -4, nope: 1 }), s({ nope: 1 }), s(null), s([]), s({ maxSteps: 1.5 }), s({ maxSteps: 100001 }), s({ maxSteps: '40' }),
    s({ reasoning: 'extreme' }), s({ provider: 'p'.repeat(62) }), s({ model: 'm'.repeat(121) }), s({ codemode: 'on' }),
    s({ toolsBlocked: Array(51).fill('bash') }), s({ toolsBlocked: ['t'.repeat(65)] }), s({ budgetTask: 0 }), s({ budgetTask: 100001 }),
    s({ budgetMonth: -1 }), s({ checks: Array(13).fill({ cmd: 'npm test' }) }), s({ checks: [{ cmd: 'c'.repeat(301) }] }),
    s({ checks: [{ cmd: 'npm test', name: 'n'.repeat(61) }] }), s({ checks: ['npm test'] }), s({ checksAuto: 1 }),
    s({ reviewFocus: Array(13).fill('security') }), s({ reviewFocus: ['f'.repeat(31)] }), s({ reviewModel: { provider: 'a' } }),
  ];
  both('PU', 'projects:update', updates, uBad);

  // projects:remove: Sidebar.jsx:129 (trashChats from the switch), a13:170, a17:382
  both('PR', 'projects:remove', [{ id: PID, trashChats: false }, { id: PID, trashChats: true }, { id: PID }],
    [{ id: PID, x: 1 }, { id: 5 }, {}, { id: PID, trashChats: 'yes' }, { id: 'a'.repeat(81) }]);

  // tasks:get: Tasks.jsx:18, a16:165, a17:26, a17:384 (a removed project)
  both('TG', 'tasks:get', [{ projectId: PID }, { projectId: 'nope' }],
    [{}, { projectId: 5 }, { projectId: 'p 1' }, { projectId: PID, x: 1 }]);

  // tasks:add: Tasks.jsx:114 (title typed, or the first line of the prompt), a17:29 and S9 (odd characters, 20 000 characters,
  // longer text that tasks.cjs cuts to 200 and 20 000, empty text the handler refuses itself), a17:381
  const odd = 'Čćžšđ "quotes" <b>tags</b> 🚀 \\ back\\slash `code` & ampersand';
  const adds = [
    { projectId: PID, title: 'Header', prompt: 'Make the header sticky.\nKeep the logo.' },
    { projectId: PID, title: 'Only a prompt', prompt: 'Only a prompt' },
    { projectId: PID, title: odd, prompt: 'Unicode ' + odd + ' [think:100]' },
    { projectId: PID, title: 'Big prompt', prompt: 'x'.repeat(20000) },
    { projectId: PID, title: 'T'.repeat(300), prompt: 'y'.repeat(25000) }, { projectId: PID, title: '   ', prompt: '   ' },
    { projectId: PID, title: 'No prompt', prompt: '' }, { projectId: 'nope', title: 'x', prompt: 'y' },
    { projectId: PID, title: 'x', prompt: 'y', after: TID },
    { projectId: PID, title: 'T'.repeat(2000), prompt: 'p'.repeat(10000000) },
  ];
  both('TA', 'tasks:add', adds, [
    { projectId: PID, title: { x: 1 }, prompt: ['a'] }, { projectId: PID, title: 'x', prompt: 5 }, { title: 'x', prompt: 'y' },
    { projectId: PID, title: 'T'.repeat(2001), prompt: 'y' }, { projectId: PID, title: 'x', prompt: 'p'.repeat(10000001) },
    { projectId: PID, title: 'x', prompt: 'y', after: 7 }, { projectId: PID, title: 'x', prompt: 'y', status: 'done' },
  ]);

  // tasks:update: Tasks.jsx:54 (save title and prompt), :82 (Run again), a17:51, :157, S9 ('missing' id, empty patch)
  both('TU', 'tasks:update', [
    { projectId: PID, id: TID, patch: { title: 'Header', prompt: 'Make it sticky.' } },
    { projectId: PID, id: TID, patch: { status: 'pending' } },
    { projectId: PID, id: TID, patch: { title: 'Changed' } }, { projectId: PID, id: TID, patch: { prompt: 'fixed now' } },
    { projectId: PID, id: 'missing', patch: {} }, { projectId: PID, id: TID, patch: { title: 'T'.repeat(300), prompt: 'y'.repeat(25000) } },
  ], [
    { projectId: PID, id: TID, patch: { title: 5 } }, { projectId: PID, id: TID, patch: { status: 'later' } },
    { projectId: PID, id: TID, patch: { x: 1 } },
    { projectId: PID, id: TID }, { projectId: PID, patch: {} }, { projectId: PID, id: TID, patch: {}, x: 1 },
    { projectId: PID, id: TID, patch: { prompt: 'p'.repeat(10000001) } },
  ]);

  // tasks:remove: Tasks.jsx:69, a17:52 and :57
  both('TR', 'tasks:remove', [{ projectId: PID, id: TID }],
    [{ projectId: PID }, { projectId: PID, id: 5 }, { projectId: PID, id: TID, all: true }]);
  // tasks:move: Tasks.jsx:111 (index of the drop target), a17:53 and :56; the handler clamps the index and refuses a non-integer
  both('TM', 'tasks:move', [{ projectId: PID, id: TID, to: 4 }, { projectId: PID, id: TID, to: 15 }, { projectId: PID, id: TID, to: 0 }],
    [{ projectId: PID, id: TID, to: 'top' }, { projectId: PID, id: TID }, { projectId: PID, id: TID, to: 1, from: 0 }]);
  // tasks:clear: Tasks.jsx:191, a17 (which: 'all')
  both('TC', 'tasks:clear', [{ projectId: PID, which: 'finished' }, { projectId: PID, which: 'all' }, { projectId: PID }],
    [{ projectId: PID, which: 'everything' }, { projectId: PID, which: true }]);
  // tasks:setMode: Tasks.jsx:155 and :157, a17:188 and :222
  both('TS', 'tasks:setMode', [{ projectId: PID, mode: 'separate' }, { projectId: PID, mode: 'single' }],
    [{ projectId: PID, mode: 'parallel' }, { projectId: PID }, { projectId: PID, mode: 'single', x: 1 }]);

  // tasks:start: Tasks.jsx:117 (the chat's model: provider, model or reasoning may be null or undefined), a17:30, :366, :385, S9
  both('TT', 'tasks:start', [
    { projectId: PID, ...SEL }, { projectId: PID, provider: null, model: 'claude-test-1', reasoning: null },
    { projectId: PID, provider: undefined, model: 'm', reasoning: undefined }, { projectId: PID, ...M },
    { projectId: PID, ...M, mode: 'single' },
    { projectId: PID, model: 'bad model; rm -rf' },
  ], [
    { projectId: PID, ...M, mode: 'parallel' }, { projectId: PID, model: 5 }, { projectId: PID, model: 'm'.repeat(201) },
    { projectId: PID, ...M, x: 1 },
  ]);
  // tasks:retry (Tasks.jsx:166, a17:158), tasks:stop (Tasks.jsx:213, a17:128), tasks:pause (Tasks.jsx:211, a17:112), tasks:skip
  // (Tasks.jsx:167 with the failed task, :212 without, a17:122 and :153)
  both('TY', 'tasks:retry', [{ projectId: PID }], [{ projectId: PID, ...M }, {}]);
  both('TO', 'tasks:stop', [{ projectId: PID }], [{ projectId: PID, id: TID }, { projectId: null }]);
  both('TP', 'tasks:pause', [{ projectId: PID, pause: true }, { projectId: PID, pause: false }, { projectId: PID }],
    [{ projectId: PID, pause: 'yes' }, { projectId: PID, pause: true, x: 1 }]);
  both('TK', 'tasks:skip', [{ projectId: PID, id: TID }, { projectId: PID }, { projectId: PID, id: undefined }],
    [{ projectId: PID, id: 5 }, { projectId: PID, id: 'has space' }, { projectId: PID, all: true }]);

  // tasks:plan: Tasks.jsx:120, a17:89, :253, :267, :375; tasks.cjs cuts the prompt to 20 000 characters
  both('TN', 'tasks:plan', [
    { projectId: PID, prompt: 'Add a contact page', ...SEL }, { projectId: PID, prompt: '[plan] more', ...M },
    { projectId: PID, prompt: '', provider: null, model: null, reasoning: null }, { projectId: PID, prompt: 'p'.repeat(25000), ...M },
  ], [
    { projectId: PID, prompt: 5, ...M }, { projectId: PID, prompt: 'p'.repeat(10000001), ...M }, { prompt: 'x', ...M },
    { projectId: PID, prompt: 'x', ...M, tasks: [] },
  ]);

  // Hostile payloads (Review Focus 2): refused, and quickly.
  const t0 = Date.now();
  const hostile = [
    ['tasks:add', { projectId: PID, title: 'x', prompt: 'x'.repeat(50 * 1024 * 1024) }],
    ['tasks:plan', { projectId: PID, prompt: 'x'.repeat(50 * 1024 * 1024) }],
    ['projects:update', { id: PID, patch: { settings: { toolsBlocked: Array(100000).fill('bash') } } }],
    ['projects:update', { id: PID, patch: { settings: { checks: Array(100000).fill({ cmd: 'x' }) } } }],
  ];
  const allRefused = hostile.every(([ch, v]) => !parse(/** @type {string} */ (ch), v).success);
  ok('H01 hostile payloads are refused within 2 s', allRefused && Date.now() - t0 < 2000, `${allRefused} ${Date.now() - t0} ms`);

  // Through the registry with the real groups.
  /** @param {boolean} testing */
  const mkReg = (testing) => {
    /** @type {string[]} */
    const logs = [];
    const reg = createRegistry({ testing, env: {}, log: (...a) => logs.push(a.join(' ')), sizeOf: (v) => JSON.stringify(v).length });
    /** @type {{ seen: any }} */
    const box = { seen: null };
    for (const ch of Object.keys(schemas)) reg.handle(ch, (p) => { box.seen = p; return { ok: true }; });
    for (const g of groups) reg.useSchemas(g.map, { mode: g.mode });
    return { reg, logs, box };
  };
  const ipc = { transport: /** @type {'ipc'} */ ('ipc') };
  const { reg, logs, box } = mkReg(false);
  let res = await reg.invoke('projects:create', structuredClone(creates[3]), ipc);
  ok('E01 a call-site payload reaches the handler as sent', res.ok === true && isDeepStrictEqual(box.seen, creates[3]), JSON.stringify(res));
  box.seen = null;
  res = await reg.invoke('tasks:add', { projectId: PID, title: { x: 1 }, prompt: ['a'] }, ipc);
  ok('E02 enforce: a bad payload is refused with the plain text and never reaches the handler',
    res.ok === false && res.invalid === true && res.error === 'That request is not valid.' && box.seen === null, JSON.stringify(res));
  ok('E03 the log line names the paths and codes, never the value',
    logs.some((l) => /^SCHEMA MISMATCH tasks:add title:invalid_type,prompt:invalid_type$/.test(l)), logs.join('|'));
  res = await reg.invoke('projects:list', undefined, ipc);
  ok('E04 a missing payload is {} (projects:list answers)', res.ok === true && isDeepStrictEqual(box.seen, {}), JSON.stringify(res));
  // In automated runs, a clone or a GitHub step is switched off before the schema is looked at (the test-mode block reads
  // mode and github first), even for a payload the schema would refuse.
  const t = mkReg(true);
  const blocked = [{ mode: 'clone', parentDir: PROJ, name: 'x', cloneUrl: 'someone/site' }, { mode: 'existing', path: PROJ, github: 'new' },
    { mode: 'clone', x: 1 }, { mode: 'existing', path: 'relative', github: 'existing' }];
  const answers = [];
  for (const p of blocked) answers.push(await t.reg.invoke('projects:create', p, ipc));
  ok('E05 test mode: clone and GitHub creates answer testBlocked before the schema runs',
    answers.every((r) => r.testBlocked === true && !r.invalid) && t.box.seen === null && !t.logs.some((l) => /SCHEMA MISMATCH/.test(l)),
    JSON.stringify(answers));
  res = await t.reg.invoke('projects:create', { mode: 'existing', path: PROJ, git: false }, ipc);
  ok('E06 test mode: a plain existing-folder create still reaches the handler', res.ok === true && t.box.seen !== null, JSON.stringify(res));
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + ((e && /** @type {Error} */ (e).stack) || e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
