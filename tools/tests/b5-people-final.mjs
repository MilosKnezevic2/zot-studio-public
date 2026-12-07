// b5 group E, 3 runs in a row: four copies x ~3 minutes each time (b5-people.bat). Waits for all four to finish.
// node tools\tests\b5-people-final.mjs   log: tools\tests\out\b5-people-final.log (caller's redirect)
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'tools', 'tests', 'out');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
(async () => {
  for (let n = 1; n <= 3; n++) {
    execFileSync('cmd.exe', ['/c', path.join(ROOT, 'tools', 'tests', 'b5-people.bat')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', timeout: 60000 });
    const t0 = Date.now();
    const logs = ['b5-p1', 'b5-p2', 'b5-p3', 'b5-p4'].map(p => path.join(OUT, p + '.log'));
    while (Date.now() - t0 < 360000 && !logs.every(f => /\[shot\] saved|test watchdog/.test(read(f)))) await sleep(3000);
    const res = logs.map(f => (read(f).match(/SUMMARY \d+\/\d+ passed, \d+ failed/g) || ['NO SUMMARY']).pop());
    const infos = logs.map(f => (read(f).match(/\[info\] b5-p\d: frames[^\n]*|\[info\] b5-p\d: rounds[^\n]*/g) || []).join(' ; '));
    console.log(`== run ${n}: ${res.join(' | ')}`);
    for (const i of infos) console.log('   ' + i);
    for (const f of logs) { const fails = read(f).split(/\r?\n/).filter(l => /FAIL /.test(l)); for (const l of fails) console.log('   ' + l.slice(0, 300)); }
    const cpu = read(path.join(OUT, 'b5-people-cpu.log')).trim().split(/\r?\n/).slice(1).map(l => l.split(','));
    if (cpu.length) console.log(`   cpu % of machine max ${Math.max(...cpu.map(c => +c[2] || 0))}, samples ${cpu.length}`);
    fs.copyFileSync(path.join(OUT, 'b5-people-cpu.log'), path.join(OUT, `b5-people-cpu-run${n}.log`));
    await sleep(8000);
  }
  console.log('DONE');
})();
