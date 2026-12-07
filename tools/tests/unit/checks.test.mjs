// Unit tests for electron/services/checks.cjs (project checks, tester brief) and the project settings of store.cjs.
// Plain node, everything in %TEMP%\zot-studio-test. The tester itself is covered by the a14-work app test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const C = require(path.join(here, '..', '..', '..', 'electron', 'services', 'checks.cjs'));
const S = require(path.join(here, '..', '..', '..', 'electron', 'services', 'store.cjs'));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'checks-'));
const proj = { id: 'p-1', name: 'demo', path: ROOT, settings: {} };
const events = [];
C._setCtx({ testing: true, state: () => ({ projects: [proj] }), emit: (c, p) => events.push([c, p]), audit() {}, paths: { zotHome: ROOT }, zotPath: () => 'zot' });

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

await test('K01 checks run in the project folder, in order, with exit codes and output (quotes survive)', async () => {
  fs.mkdirSync(path.join(ROOT, 'site'));
  fs.writeFileSync(path.join(ROOT, 'site', 'here.txt'), 'x');
  proj.settings.checks = [
    { name: 'quoted', cmd: 'node -e "console.log(String(1 + 1) + \'ok\')"' },
    { name: 'fails', cmd: 'node -e "console.error(\'bad thing\'); process.exit(4)"' },
    { name: 'where', cmd: 'node -e "console.log(require(\'fs\').existsSync(\'here.txt\') ? \'IN-SITE\' : \'NOT\')"' },
  ];
  const r = await C.runChecks({ projectId: 'p-1', cwd: path.join(ROOT, 'site'), chatKey: 'k' });
  ok(r.ok, JSON.stringify(r));
  eq(r.results.map(x => [x.name, x.ok, x.code]), [['quoted', true, 0], ['fails', false, 4], ['where', true, 0]], 'results');
  ok(/2ok/.test(r.results[0].out), r.results[0].out);
  ok(/bad thing/.test(r.results[1].out), r.results[1].out);
  ok(/IN-SITE/.test(r.results[2].out), 'runs where the chat works: ' + r.results[2].out);
  eq(r.passed, false, 'not passed');
  ok(events.some(([c]) => c === 'checks:done'), 'done event');
});
await test('K02 a folder outside the project is never used; no checks gives a clear answer', async () => {
  proj.settings.checks = [{ cmd: 'node -e "console.log(process.cwd())"' }];
  const r = await C.runChecks({ projectId: 'p-1', cwd: os.tmpdir(), chatKey: 'k2' });
  eq(path.resolve(r.results[0].out.trim()).toLowerCase(), path.resolve(ROOT).toLowerCase(), 'fell back to the project folder');
  proj.settings.checks = [];
  const n = await C.runChecks({ projectId: 'p-1', chatKey: 'k3' });
  ok(!n.ok && n.none, JSON.stringify(n));
  ok(!(await C.runChecks({ projectId: 'nope' })).ok, 'unknown project');
});
await test('K03 tokens printed by a check are masked', async () => {
  const fake = 'gh' + 'p_' + 'A'.repeat(36);
  proj.settings.checks = [{ cmd: `node -e "console.log('${fake}')"` }];
  const r = await C.runChecks({ projectId: 'p-1', chatKey: 'k4' });
  ok(!r.results[0].out.includes(fake) && /ghp_\*\*\*/.test(r.results[0].out), r.results[0].out);
});
await test('K04 the tester brief: read-only rules, responsive and SEO always, focus areas only when asked', async () => {
  const b = C.testerBrief({ project: 'C:\\p', site: '', focus: ['database', 'nope'], devUrl: 'http://localhost:3000', changedNote: ' M a.js' });
  ok(/Do not change the project/.test(b) && /Responsive:/.test(b) && /SEO:/.test(b), 'always parts');
  ok(/Database: schema/.test(b) && !/Payments:/.test(b), 'only the chosen focus');
  ok(/Running dev server: http:\/\/localhost:3000/.test(b) && / M a\.js/.test(b), 'dev server and changed files');
  ok(/VERDICT: PASS critical=0/.test(b), 'verdict format asked for');
  const b2 = C.testerBrief({ project: 'C:\\p', focus: [], devUrl: '' });
  ok(/No dev server is running/.test(b2) && !/Required by the person/.test(b2), 'no focus, no server');
});
await test('K05 the verdict line is read, a missing one is null', async () => {
  eq(C.parseVerdict('...\nVERDICT: FAIL critical=1 high=2 medium=3 low=4'), { pass: false, critical: 1, high: 2, medium: 3, low: 4 });
  eq(C.parseVerdict('VERDICT: pass critical=0 high=0 medium=0 low=9').pass, true);
  eq(C.parseVerdict('no verdict here'), null);
});
await test('K06 project settings: allowed keys are checked, null goes back to the global setting', async () => {
  let r = S.projectSettingsPatch({}, { reasoning: 'high', maxSteps: 50, budgetTask: 2.5, checks: [{ name: ' Lint ', cmd: ' npm run lint ' }], toolsBlocked: ['bash', 'bash'], reviewFocus: ['security'] });
  ok(r.ok, JSON.stringify(r));
  eq(r.settings, { reasoning: 'high', maxSteps: 50, budgetTask: 2.5, checks: [{ cmd: 'npm run lint', name: 'Lint' }], toolsBlocked: ['bash'], reviewFocus: ['security'] });
  r = S.projectSettingsPatch(r.settings, { maxSteps: null, reasoning: null });
  eq(Object.keys(r.settings).sort(), ['budgetTask', 'checks', 'reviewFocus', 'toolsBlocked'], 'removed');
  for (const bad of [{ maxSteps: 0 }, { maxSteps: 1.5 }, { budgetTask: -1 }, { reasoning: 'ultra' }, { checks: [{ cmd: 'a\nb' }] }, { checks: [{ cmd: '' }] }, { toolsBlocked: ['Bad Tool'] }, { unknown: 1 }, { model: 'a b' }, { reviewFocus: ['DROP TABLE'] }]) {
    ok(!S.projectSettingsPatch({}, bad).ok, 'refused ' + JSON.stringify(bad));
  }
  ok(!S.projectSettingsPatch({}, null).ok && !S.projectSettingsPatch({}, []).ok, 'not an object');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed.length ? 1 : 0);
