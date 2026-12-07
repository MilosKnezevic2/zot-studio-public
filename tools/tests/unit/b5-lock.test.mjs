// b5 group E: single-instance lock outside test mode, on throwaway profiles (never %APPDATA%\Zot Studio).
// Uses the same Electron call as main.cjs (app.requestSingleInstanceLock) through tools\tests\b5-lock-probe.cjs; no window.
// node tools\tests\unit\b5-lock.test.mjs
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const T = path.join(os.tmpdir(), 'zot-studio-test');
let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + String(info).slice(0, 300) + ']' : '')); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const env = { ...process.env }; delete env.ZOT_STUDIO_SHOT; delete env.ZOT_STUDIO_PROFILE; delete env.ELECTRON_RUN_AS_NODE;
const probe = (dir, tag) => { const p = spawn(path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'), [path.join(ROOT, 'tools', 'tests', 'b5-lock-probe.cjs'), dir, tag], { windowsHide: true, stdio: 'ignore', env }); return new Promise(r => p.on('close', r)); };
const read = (dir, tag) => { try { return fs.readFileSync(path.join(dir, `lock-${tag}.txt`), 'utf8'); } catch { return ''; } };
(async () => {
  const a = path.join(T, 'b5-lock-a'), b = path.join(T, 'b5-lock-b');
  for (const d of [a, b]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  const first = probe(a, 'first');
  await sleep(2500);
  const second = probe(a, 'second');
  await sleep(2500);
  const other = probe(b, 'other');
  await Promise.all([second, other]);
  ok('the first copy gets the lock', /^GOT/.test(read(a, 'first')), read(a, 'first'));
  ok('a second copy on the same profile does not get it and quits', /^LOST/.test(read(a, 'second')), read(a, 'second'));
  ok('the first copy is told (second-instance), so it can come to the front', /second-instance seen 1/.test(read(a, 'first')), read(a, 'first'));
  ok('a copy with another profile (another Windows user) has its own lock', /^GOT/.test(read(b, 'other')), read(b, 'other'));
  await first;
  // After the first copy ends, the lock is free again (also after a kill: Windows releases it with the process).
  const again = probe(a, 'again');
  await again;
  ok('after the first copy ended, a new copy gets the lock', /^GOT/.test(read(a, 'again')), read(a, 'again'));
  const src = fs.readFileSync(path.join(ROOT, 'electron', 'main.cjs'), 'utf8');
  ok('main.cjs asks for the lock before anything else runs (outside test mode)', /if \(!TESTING && !app\.requestSingleInstanceLock\(\)\) \{ app\.quit\(\); process\.exit\(0\); \}/.test(src), '');
  console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
})();
