// Prints the interesting lines of a test log: node tail.mjs <name> [all]
// Default: FAIL / SUMMARY / ERR / watchdog lines and a PASS count. With "all": everything except noise.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'out', process.argv[2] + '.log');
let text = '';
try { text = fs.readFileSync(file, 'utf8'); } catch { console.log('no log yet: ' + file); process.exit(0); }
const lines = text.split(/\r?\n/);
const all = process.argv[3] === 'all';
let pass = 0;
for (const l of lines) {
  const body = l.replace(/^\[(shot|lab)-js\]\s*/, '');
  if (/^PASS /.test(body)) pass++;
  if (all ? l.trim() && !/^\[\d+:\d+\/|DevTools|GPU|gpu_|cache/.test(l) : /FAIL |SUMMARY|ERR |watchdog|uncaught|unhandled|renderer gone|INFO |KNOWN-BUG /.test(l)) console.log(l.slice(0, 1200));
}
console.log(`(${pass} PASS lines, ${lines.length} lines, ${/\[shot\] saved/.test(text) ? 'finished' : 'still running or cut short'})`);
