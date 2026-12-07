// Runs node tools\tests\unit\git2.test.mjs N times in a row with the same arguments, hidden. Start it through b2-run.mjs.
// Usage: node tools\tests\b2-loop.mjs <n> [args for git2.test.mjs]
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [n, ...args] = process.argv.slice(2);
for (let i = 1; i <= (Number(n) || 1); i++) {
  console.log('=== run ' + i + ' ' + new Date().toISOString());
  const r = spawnSync(process.execPath, [path.join(here, 'unit', 'git2.test.mjs'), ...args], { windowsHide: true, encoding: 'utf8', timeout: 900000 });
  process.stdout.write(String(r.stdout || '') + String(r.stderr || ''));
}
console.log('=== loop done ' + new Date().toISOString());
