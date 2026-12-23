// @ts-check
// What the person sees in Studio, as zot is told (electron/services/awareness-view.cjs), with split view panes, and the
// schema of awareness:view (electron/services/awareness.schema.cjs). No Electron, no files.
import { createRequire } from 'module';
import { isDeepStrictEqual } from 'util';
const require = createRequire(import.meta.url);
const { createViews } = require('../../../electron/services/awareness-view.cjs');
const schema = require('../../../electron/services/awareness.schema.cjs');

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
const norm = (/** @type {string} */ p) => String(p || '').replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
const inside = (/** @type {string} */ c, /** @type {string} */ p) => { const a = norm(c), b = norm(p); return !!b && (a === b || a.startsWith(b + '\\')); };
const clip = (/** @type {unknown} */ s, /** @type {number} */ k) => { const a = Array.from(String(s == null ? '' : s).replace(/\s+/g, ' ').trim()); return a.length > k ? a.slice(0, k - 1).join('') + '…' : a.join(''); };
const A = 'C:\\work\\alpha', B = 'C:\\work\\beta', C = 'C:\\work\\gamma';
const fresh = () => createViews({ inside, clip });
const preview = { open: true, url: 'http://localhost:5173/about', path: '/about', width: 390, height: 844, device: 'iPhone 14' };
/** @param {any} [over] */
const pane = (over) => ({ projectCwd: A, chatKey: 'C:\\s\\a.jsonl', title: 'Fix header', focused: false, visible: true, ...over });

try {
  let V = fresh();
  V.setView({ projectCwd: A, chatKey: 'c1', preview, changes: { file: 'src/app.js' } });
  let L = V.viewLines({ path: A }, Date.now());
  ok('single view lines unchanged', L[0] === '- Main window: preview of /about at 390x844 (iPhone 14), http://localhost:5173/about' && L[1] === '- Main window: looking at the diff of src/app.js' && L.length === 2, JSON.stringify(L));
  V.setView({ projectCwd: A, chatKey: 'c1', preview, panes: [pane({ focused: true })] });
  ok('one pane gives no pane lines', V.viewLines({ path: A }, Date.now()).every(l => !l.includes('pane')));

  V = fresh();
  V.setView({ projectCwd: A, chatKey: 'a', preview, panes: [pane({ focused: true }), pane({ projectCwd: B, chatKey: 'b', title: 'Add login' })] });
  L = V.viewLines({ path: A }, Date.now());
  ok('two panes give two lines', L[0] === '- Main window, pane 1 of 2 (focused): chat "Fix header" in alpha (C:\\work\\alpha)' && L[1] === '- Main window, pane 2 of 2: chat "Add login" in beta (C:\\work\\beta)', JSON.stringify(L));
  ok('focused pane place name', L.includes('- Main window, focused pane: preview of /about at 390x844 (iPhone 14), http://localhost:5173/about'), JSON.stringify(L));
  L = V.viewLines({ path: B }, Date.now());
  ok('pane lines appear for a run in another project', L.length === 2 && L[1].startsWith('- Main window, pane 2 of 2'), JSON.stringify(L));
  ok('preview lines stay filtered by project', !L.some(l => l.includes('preview of')));
  ok('no project: pane lines and preview', V.viewLines(null, Date.now()).length === 3);

  V = fresh();
  V.setView({ projectCwd: A, panes: [pane(), pane({ focused: true, chatKey: null, title: '', projectCwd: B }), pane({ projectCwd: '', chatKey: 'c', title: 'Quick', visible: false })] });
  L = V.viewLines({ path: C }, Date.now());
  ok('three panes, folded pane says not on screen', L[2] === '- Main window, pane 3 of 3 (not on screen): chat "Quick" with no project', JSON.stringify(L));
  ok('a draft pane says new chat', L[1] === '- Main window, pane 2 of 3 (focused): new chat in beta (C:\\work\\beta)', L[1]);

  V = fresh();
  const v = V.setView({ projectCwd: A, panes: [pane(), pane(), pane(), pane({ title: 'four' })] });
  ok('more than 3 panes kept to 3', v.panes.length === 3);
  ok('setView returns the stored view', v.projectCwd === A && typeof v.at === 'number');
  V.setView({ projectCwd: A, panes: [pane({ focused: true, title: 'x'.repeat(500) }), pane()] });
  ok('long title cut to 120', V.views.main.panes[0].title.length === 120);
  const bad = V.setView({ projectCwd: A, panes: [null, 3, 'a', { projectCwd: 5, focused: 'yes' }] });
  ok('bad panes entries ignored', bad.panes.length === 1 && bad.panes[0].projectCwd === '' && bad.panes[0].focused === false && bad.panes[0].chatKey === null && bad.panes[0].visible === true, JSON.stringify(bad.panes));
  ok('panes not an array: none', !V.setView({ projectCwd: A, panes: 'x' }).panes);
  V.setView({ projectCwd: A, panes: [pane({ focused: true }), pane()] });
  ok('older than 30 min: nothing', V.viewLines({ path: A }, Date.now() + 31 * 60e3).length === 0);
  V.setView({ source: 'lab', projectCwd: A, preview: { open: true, url: 'http://localhost:5173/', path: '/', width: 1280, height: 800 } });
  ok('lab view keeps its own place name', V.viewLines({ path: A }, Date.now()).some(l => l.startsWith('- Preview Lab window: preview of /')));

  // schema
  const s = schema['awareness:view'].input;
  /** @param {unknown} p */
  const acc = (p) => { const r = s.safeParse(p); return r.success && isDeepStrictEqual(r.data, p); };
  const problems = [{ path: '/', label: 'Text overflows', msg: 'h1 is wider than the screen', widths: [320, 375], sel: 'h1.title' }, { path: '/a', label: 'x', msg: '' }];
  const cons = [{ level: 'error', text: 'TypeError: x', url: 'http://localhost:5173/app.js', line: 12, at: '2026-12-23T10:00:00.000Z' }];
  const calls = [
    { source: 'main', projectCwd: A, chatKey: null },
    { source: 'main', projectCwd: A, chatKey: 'C:\\s\\a.jsonl', problems, panes: [] },
    { source: 'main', projectCwd: '', chatKey: 'new:abc', panes: [pane({ focused: true }), pane({ chatKey: null, title: '' })] },
    { source: 'lab', projectCwd: A, chatKey: null, changes: null, preview: { open: true, url: '', path: '/', width: 393, height: 852, device: 'iPhone 15' } },
    { source: 'main', projectCwd: A, chatKey: 'k', preview: null, changes: { file: 'src/a.js' }, console: cons },
    { source: 'main', projectCwd: A, chatKey: 'k', changes: { file: null }, console: [], problems: [] },
  ];
  ok('schema accepts every reportView payload', calls.every(acc), JSON.stringify(calls.map(acc)));
  ok('schema refuses panes of 4', !s.safeParse({ projectCwd: A, panes: [pane(), pane(), pane(), pane()] }).success);
  ok('schema refuses a non-boolean focused', !s.safeParse({ projectCwd: A, panes: [pane({ focused: 'yes' })] }).success);
  ok('schema refuses an unknown top field', !s.safeParse({ projectCwd: A, extra: 1 }).success);
  ok('schema refuses a wrong source', !s.safeParse({ source: 'other', projectCwd: A }).success);
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + (e instanceof Error ? e.stack : e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
