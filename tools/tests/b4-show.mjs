// Shows the interesting lines of b4 test logs:  node tools\tests\b4-show.mjs <name> [<name> ...] [--all]
// Without --all: FAIL lines, notes, errors, renderer errors and the SUMMARY. Flags a log that has no SUMMARY yet.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
const args = process.argv.slice(2);
const all = args.includes('--all');
for (const name of args.filter(a => !a.startsWith('--'))) {
  let text = '';
  try { text = fs.readFileSync(path.join(dir, `${name}.log`), 'utf8'); } catch { console.log(`== ${name}: no log`); continue; }
  const lines = text.split(/\r?\n/).map(l => l.replace(/^\[shot-js\] /, ''));
  const pass = lines.filter(l => l.startsWith('PASS ')).length;
  const keep = lines.filter(l => all ? l.trim() : /^(FAIL |SUMMARY| {3}\S|ERR |\[shot-renderer\]|\[main\] (test watchdog|handler|uncaught|unhandled|renderer gone))/.test(l));
  console.log(`== ${name}: ${pass} PASS lines${/^SUMMARY/m.test(lines.join('\n')) ? '' : '  (NO SUMMARY YET: still running or died)'}`);
  for (const l of keep) console.log(l.length > 900 ? l.slice(0, 900) + ' …' : l);
}
