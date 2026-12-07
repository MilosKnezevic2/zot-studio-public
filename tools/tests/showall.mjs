// node tools/tests/showall.mjs <name> [name...] : one line per run + every failure
import fs from 'node:fs';
let bad = 0;
for (const name of process.argv.slice(2)) {
  let txt = '';
  try { txt = fs.readFileSync(`tools/tests/out/${name}.log`, 'utf8'); } catch { console.log(name.padEnd(14), 'NO LOG'); bad++; continue; }
  const lines = txt.split(/\r?\n/).filter(l => !/cache_util|disk_cache|gpu_disk_cache/.test(l) && l.trim());
  const sums = lines.filter(l => /SUMMARY/.test(l)).map(l => l.replace(/^.*SUMMARY /, ''));
  const fails = lines.filter(l => /FAIL|ERR |\[main\] (uncaught|unhandled|renderer gone)|failed \w/.test(l) && !/SUMMARY/.test(l));
  const rend = lines.filter(l => /\[(lab-)?renderer\]/.test(l) && !/Simulated failure|cannot be parsed/.test(l));
  const ok = sums.length > 0 && sums.every(s => /, 0 failed/.test(s)) && !fails.length && !rend.length;
  if (!ok) bad++;
  console.log(name.padEnd(14), ok ? 'OK  ' : 'BAD ', sums.join(' + ') || 'did not finish');
  for (const l of [...fails, ...rend]) console.log('     ' + l.slice(0, 700));
}
console.log(bad ? `\n${bad} run(s) need attention` : '\nall runs clean');
