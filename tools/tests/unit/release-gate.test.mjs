// Unit tests for tools/release-gate.mjs, the checks a release must pass before it is built. Runs nothing real:
// the npm steps are a stand-in function, and release.mjs itself is only read as text, never started.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(here, '..', '..');
const G = await import(pathToFileURL(path.join(tools, 'release-gate.mjs')).href);

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

await test('R01 --skip-tests is refused without --dry-run and accepted with it', async () => {
  ok(/--skip-tests works only with --dry-run/.test(G.argsProblem(['--skip-tests'])), 'refused alone');
  ok(G.argsProblem(['--notes', 'x', '--skip-tests', '--skip-build']) !== '', 'refused with --skip-build');
  eq(G.argsProblem(['--skip-tests', '--dry-run']), '', 'dry run');
  eq(G.argsProblem(['--notes', 'x']), '', 'normal release');
  eq(G.argsProblem(['--dry-run', '--skip-build']), '', 'dry run without skipping tests');
});
await test('R02 all steps pass: lint, size, types, test in that order', async () => {
  const ran = [];
  eq(G.runChecks((s) => { ran.push(s); return 0; }), { ok: true }, 'result');
  eq(ran, ['lint', 'size', 'types', 'test'], 'order');
});
await test('R03 a failing step stops the checks and is named; a killed step (null) counts as a failure', async () => {
  for (const [bad, code] of [['lint', 1], ['size', 1], ['types', 1], ['test', 2], ['size', null]]) {
    const ran = [];
    const r = G.runChecks((s) => { ran.push(s); return s === bad ? code : 0; });
    eq([r.ok, r.step], [false, bad], 'result for ' + bad);
    ok(r.error.includes(`npm run ${bad}`), r.error);
    eq(ran, G.CHECK_STEPS.slice(0, G.CHECK_STEPS.indexOf(bad) + 1), 'nothing after ' + bad);
  }
});
await test('R04 the steps are exactly the "check" script of package.json', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(tools, '..', 'package.json'), 'utf8'));
  const steps = pkg.scripts.check.split('&&').map(s => s.trim()).map(s => s === 'npm test' ? 'test' : s.replace(/^npm run /, ''));
  eq(steps, G.CHECK_STEPS, 'npm run check');
  for (const s of steps) ok(pkg.scripts[s], 'script ' + s + ' exists');
});
await test('R05 release.mjs refuses bad arguments first and runs the checks before the build', async () => {
  const src = fs.readFileSync(path.join(tools, 'release.mjs'), 'utf8');
  const at = (re) => { const m = re.exec(src); ok(m, 'missing ' + re); return m.index; };
  const args = at(/argsProblem\(args\)/), key = at(/signing key is missing/), checks = at(/runChecks\(/), build = at(/npm run dist/);
  ok(args < key, 'arguments are checked before anything else');
  ok(checks < build, 'checks run before the build');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
process.exit(failed.length ? 1 : 0);
