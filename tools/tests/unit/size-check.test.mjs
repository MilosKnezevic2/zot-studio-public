// Unit tests for tools/size-check.mjs: a throwaway source tree in %TEMP%, checked with checkSizes() and with the CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', '..', 'size-check.mjs');
const S = await import(pathToFileURL(script).href);
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'size-'));

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

let n = 0;
// A fresh tree per test; `lines` lines separated by \n.
const tree = (files) => {
  const root = path.join(ROOT, 't' + (++n));
  for (const [rel, lines] of Object.entries(files)) {
    const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Array.from({ length: lines }, (_, i) => 'x' + i).join('\n'));
  }
  return root;
};
const cli = (root, ...a) => spawnSync(process.execPath, [script, '--root', root, ...a], { encoding: 'utf8', windowsHide: true });
const readBase = (root) => JSON.parse(fs.readFileSync(path.join(root, 'tools', 'size-baseline.json'), 'utf8'));
const writeBase = (root, b) => { fs.mkdirSync(path.join(root, 'tools'), { recursive: true }); fs.writeFileSync(path.join(root, 'tools', 'size-baseline.json'), JSON.stringify(b)); };

await test('S01 a new file of 401 lines is too big, 400 lines is fine', async () => {
  const root = tree({ 'src/app/big.jsx': 401, 'src/app/edge.js': 400, 'electron/small.cjs': 10 });
  const r = S.checkSizes({ root, baseline: {}, limit: 400 });
  eq(r.ok, false, 'ok'); eq(r.tooBig, [{ file: 'src/app/big.jsx', lines: 401 }], 'tooBig'); eq(r.grown, [], 'grown'); eq(r.shrunk, [], 'shrunk');
});
await test('S02 a baseline file at its recorded count passes', async () => {
  const root = tree({ 'electron/services/store.cjs': 900 });
  const r = S.checkSizes({ root, baseline: { 'electron/services/store.cjs': 900 }, limit: 400 });
  ok(r.ok, JSON.stringify(r)); eq([r.grown, r.tooBig, r.shrunk], [[], [], []], 'lists');
});
await test('S03 one line more than the baseline is grown', async () => {
  const root = tree({ 'src/app/Settings.jsx': 2397 });
  const r = S.checkSizes({ root, baseline: { 'src/app/Settings.jsx': 2396 }, limit: 400 });
  eq(r.ok, false, 'ok'); eq(r.grown, [{ file: 'src/app/Settings.jsx', lines: 2397, allowed: 2396 }], 'grown');
});
await test('S04 fewer lines is shrunk and ok stays true; a removed baseline file counts as 0 lines', async () => {
  const root = tree({ 'tools/release.mjs': 450 });
  const r = S.checkSizes({ root, baseline: { 'tools/release.mjs': 500, 'src/gone.js': 700 }, limit: 400 });
  ok(r.ok, JSON.stringify(r));
  eq(r.shrunk, [{ file: 'src/gone.js', lines: 0, allowed: 700 }, { file: 'tools/release.mjs', lines: 450, allowed: 500 }], 'shrunk');
});
await test('S05 tests, archive, build output, temp builds, local-only files and the controller folder are not counted', async () => {
  const root = tree({
    'tools/size.test.mjs': 900, 'electron/x.test.mjs': 900, 'tools/tests/a99.js': 900, 'tools/tests/unit/big.test.mjs': 900,
    'tools/tests/helper.mjs': 900, 'tools/archive/b1.mjs': 900, 'tools/archive/old.cjs': 900,
    'node_modules/pkg/index.js': 900, 'src/node_modules/x.js': 900, 'electron/node_modules/y.cjs': 900,
    'dist/assets/index.js': 900, 'src/dist/x.js': 900, 'release/win-unpacked/a.js': 900, 'electron/release/a.cjs': 900,
    '.tmp-ui/assets/index.js': 900, 'src/.tmp-x/a.jsx': 900, '.superpowers/sdd/apptests.mjs': 900, '.superpowers/x.cjs': 900,
    'tools/recon2.mjs': 900, 'tools/cut-panels.mjs': 900, 'tools/steps-lab.js': 900,
    'src/app/ok.jsx': 10,
  });
  const r = S.checkSizes({ root, baseline: {}, limit: 400 });
  ok(r.ok, JSON.stringify(r.tooBig));
  eq(S.listFiles(root), ['src/app/ok.jsx'], 'counted files');
});
await test('S06 counted: electron cjs/js at any depth, src js/jsx, tools top-level mjs/cjs only', async () => {
  const root = tree({
    'electron/main.cjs': 1, 'electron/services/a.js': 1, 'electron/zot-ext/b.cjs': 1, 'electron/pause.ps1': 1,
    'src/app/App.jsx': 1, 'src/main.js': 1, 'src/app/x.css': 1, 'src/app/y.ts': 1,
    'tools/release.mjs': 1, 'tools/b.cjs': 1, 'tools/c.js': 1, 'tools/sub/d.mjs': 1, 'other/e.js': 1, 'f.cjs': 1,
  });
  eq(S.listFiles(root), ['electron/main.cjs', 'electron/services/a.js', 'electron/zot-ext/b.cjs', 'src/app/App.jsx', 'src/main.js', 'tools/b.cjs', 'tools/release.mjs'], 'files');
});
await test('S07 CLI: one line per violation, exit 1; ok tree exits 0', async () => {
  const root = tree({ 'src/app/Settings.jsx': 2401, 'src/new.js': 401, 'electron/ok.cjs': 3 });
  writeBase(root, { 'src/app/Settings.jsx': 2396 });
  const r = cli(root);
  eq(r.status, 1, 'exit code ' + r.stdout + r.stderr);
  ok(r.stdout.includes('GROWN src/app/Settings.jsx 2401 > 2396'), r.stdout);
  ok(/TOO BIG src\/new\.js 401 > 400/.test(r.stdout), r.stdout);
  const root2 = tree({ 'src/app/Settings.jsx': 2396 });
  writeBase(root2, { 'src/app/Settings.jsx': 2396 });
  const r2 = cli(root2);
  eq(r2.status, 0, 'exit code ' + r2.stdout + r2.stderr);
});
await test('S08 --update lowers shrunk entries, drops entries at or under the limit and never raises or adds one', async () => {
  const root = tree({ 'src/a.jsx': 800, 'src/b.jsx': 1200, 'src/c.jsx': 400, 'src/d.jsx': 300, 'src/e.jsx': 500, 'src/new.js': 450 });
  writeBase(root, { 'src/a.jsx': 900, 'src/b.jsx': 1000, 'src/c.jsx': 600, 'src/d.jsx': 700, 'src/e.jsx': 500, 'src/gone.js': 999 });
  const r = cli(root, '--update');
  // b grew and new.js is too big: the update still writes what it may, and the check still fails.
  eq(r.status, 1, 'exit code ' + r.stdout + r.stderr);
  eq(readBase(root), { 'src/a.jsx': 800, 'src/b.jsx': 1000, 'src/e.jsx': 500 }, 'written baseline');
  const root2 = tree({ 'src/a.jsx': 700 });
  writeBase(root2, { 'src/a.jsx': 900 });
  const r2 = cli(root2, '--update');
  eq(r2.status, 0, 'exit code ' + r2.stdout + r2.stderr);
  eq(readBase(root2), { 'src/a.jsx': 700 }, 'lowered');
});
await test('S09 the real repository passes its own baseline', async () => {
  const repo = path.join(here, '..', '..', '..');
  const base = JSON.parse(fs.readFileSync(path.join(repo, 'tools', 'size-baseline.json'), 'utf8'));
  const r = S.checkSizes({ root: repo, baseline: base, limit: 400 });
  ok(r.ok, JSON.stringify({ grown: r.grown, tooBig: r.tooBig }));
  ok(Object.values(base).every(v => Number.isInteger(v) && v > 400), 'every entry is over the limit');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed.length ? 1 : 0);
