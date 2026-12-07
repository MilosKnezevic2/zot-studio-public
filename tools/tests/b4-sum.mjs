// Prints, for every b4 log in tools\tests\out, its time, SUMMARY line and every FAIL line. Read-only.
import fs from 'fs';
import path from 'path';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'out');
const only = process.argv[2] || 'b4-';
for (const f of fs.readdirSync(dir).filter(f => f.startsWith(only) && f.endsWith('.log')).sort()) {
  const p = path.join(dir, f);
  const t = fs.readFileSync(p, 'utf8');
  const st = fs.statSync(p);
  const sum = (t.match(/SUMMARY[^\r\n]*/g) || []).pop() || '(no SUMMARY)';
  console.log(`${f}  ${st.mtime.toISOString().slice(11, 19)}Z  ${sum}`);
  for (const l of t.split(/\r?\n/)) if (/(^|\] )FAIL/.test(l) || /watchdog|Uncaught|crash/i.test(l) && !/crash=0/.test(l)) console.log('    ' + l.slice(0, 400));
}
