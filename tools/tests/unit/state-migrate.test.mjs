// @ts-check
// electron/state-migrate.cjs: the migrations table and the moved sanitizeState. The expected files next to the fixtures were
// captured from the sanitizeState of main.cjs at 94e54ad (before the move), so equal output proves the move changed nothing.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'state');

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => {
  n++; if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`);
};
/** @param {string} f */
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
// A project with a repeated or missing id gets a random one; only that part differs between runs.
/** @param {unknown} v */
const norm = (v) => JSON.stringify(v).replace(/"p-[0-9a-f]{12}"/g, '"p-RANDOM"');
/** @param {any} o @returns {any} */
const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };

try {
  const m = require('../../../electron/state-migrate.cjs');
  ok('S01 STATE_VERSION is 2', m.STATE_VERSION === 2);
  ok('S02 the table is empty while the version is 2', Object.keys(m.MIGRATIONS).length === 0);
  ok('S03 DEFAULT_STATE carries the current version', m.DEFAULT_STATE.version === 2 && Array.isArray(m.DEFAULT_STATE.projects));

  for (const name of ['v2-1.4.1', 'v2-1.5.0', 'no-version', 'v1']) {
    const mig = m.migrate(load(name + '.json'));
    const got = m.sanitizeState(mig.state);
    ok(`S10 ${name}: migrate then sanitizeState equals the output of the code before the move`,
      norm(got) === norm(load(name + '.expected.json')), norm(got).slice(0, 200));
    ok(`S11 ${name}: not a future version`, mig.future === false);
  }
  ok('S12 version is read: v1 -> 1, no version -> 2, 1.5.0 -> 2',
    m.migrate(load('v1.json')).from === 1 && m.migrate(load('no-version.json')).from === 2 && m.migrate(load('v2-1.5.0.json')).from === 2);
  ok('S13 a non-finite or non-number version counts as 2',
    m.migrate({ version: 'x' }).from === 2 && m.migrate({ version: null }).from === 2 && m.migrate({ version: NaN }).from === 2);

  const addA = (/** @type {any} */ j) => ({ ...j, order: [...(j.order || []), 'A'] });
  const addB = (/** @type {any} */ j) => ({ ...j, order: [...(j.order || []), 'B'] });
  const table = { 3: addA, 4: addB };
  const r = m.migrate({ version: 2, projects: [] }, table);
  ok('S20 steps 3 and 4 run in order on a v2 state', r.state.order.join('') === 'AB' && r.state.version === 4, JSON.stringify(r.state));
  const r3 = m.migrate({ version: 3, projects: [] }, table);
  ok('S21 a v3 state is already newer than STATE_VERSION 2: nothing runs', r3.future === true && r3.state.order === undefined);
  const r4 = m.migrate({ version: 4, projects: [] }, table);
  ok('S22 a v4 state runs nothing', r4.state.order === undefined && r4.from === 4);
  const r7 = m.migrate({ version: 7, keep: 1 }, table);
  ok('S23 version 7 is future and untouched', r7.future === true && r7.state.order === undefined && r7.state.version === 7 && r7.from === 7);
  const noVer = m.migrate({ projects: [] }, table);
  ok('S24 a file without version is treated as v2', noVer.state.order.join('') === 'AB');

  const frozen = deepFreeze({ version: 2, projects: [{ id: 'p-1', path: 'C:\\work\\demo' }], settings: { a: { b: 1 } } });
  const mutating = (/** @type {any} */ j) => { j.settings.a.b = 2; j.projects.push({ id: 'x' }); return j; };
  let threw = false, res = null;
  try { res = m.migrate(frozen, { 3: mutating }); } catch { threw = true; }
  ok('S30 a step that mutates its argument does not touch the input', !threw && frozen.settings.a.b === 1 && frozen.projects.length === 1, threw);
  ok('S31 the result carries the step output', !!res && res.state.settings.a.b === 2 && res.state.version === 3);
  const snap = JSON.stringify(frozen);
  m.migrate(frozen); m.sanitizeState(frozen);
  ok('S32 migrate and sanitizeState leave a frozen input unchanged', JSON.stringify(frozen) === snap);

  ok('S40 a step that returns nothing is a failure that is not hidden', (() => { try { m.migrate({ version: 2 }, { 3: () => null }); return false; } catch { return true; } })());
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + ((e && /** @type {Error} */ (e).stack) || e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
