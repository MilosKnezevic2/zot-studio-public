// Prints the interesting lines of a b1 log, each cut to a readable length:  node tools\tests\b1-show.mjs <name> [all]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
const names = process.argv.slice(2).filter(a => a !== 'all');
const all = process.argv.includes('all');
for (const name of names) {
  let text = '';
  try { text = fs.readFileSync(path.join(dir, name + '.log'), 'utf8'); } catch { console.log(`== ${name}: no log yet`); continue; }
  const lines = text.split(/\r?\n/);
  const pass = lines.filter(l => /PASS /.test(l)).length;
  console.log(`== ${name}: ${pass} PASS lines`);
  for (const l of lines) {
    if (all ? l.trim() : /FAIL |KNOWN-BUG|SUMMARY|ERR |watchdog|renderer\]|uncaught|SKIPPED|\d+ ms/.test(l)) console.log('  ' + l.slice(0, 420));
  }
}
