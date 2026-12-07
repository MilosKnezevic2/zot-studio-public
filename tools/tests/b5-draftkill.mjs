// b5 driver: start the app hidden on profile app-b5-draftkill, wait until the draft is typed (+400 ms), kill the main
// process (only this run's, found through its own log's cmd.exe), start again on the same profile, print the result.
// node tools\tests\b5-draftkill.mjs   (prints SUMMARY of the second start)
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync } from 'child_process';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'tools', 'tests', 'out');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
function mainOf(logName) {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '${logName}[.]log' -or ($_.Name -eq 'electron.exe') } | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, $_.CommandLine }`;
  const lines = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, encoding: 'utf8', timeout: 30000 }).split(/\r?\n/).filter(Boolean).map(l => { const [pid, ppid, name, ...c] = l.split('|'); return { pid: +pid, ppid: +ppid, name, cmd: c.join('|') }; });
  const shell = lines.find(p => p.name === 'cmd.exe' && p.cmd.includes(logName + '.log') && !/Get-CimInstance/.test(p.cmd));
  const m = shell && lines.find(p => p.name === 'electron.exe' && p.ppid === shell.pid);
  return m ? m.pid : 0;
}
(async () => {
  // A profile of its own for every run: the second start of the previous run may still be closing its files.
  const prof = `b5-draftkill-${Date.now() % 100000}`;
  const a = `${prof}-a`, b = `${prof}-b`;
  execFileSync('cmd.exe', ['/c', path.join(ROOT, 'tools', 'tests', 'b5-bg.bat'), 'b5-draftkill', prof, '-', a], { cwd: ROOT, windowsHide: true, stdio: 'ignore', timeout: 30000 });
  const t0 = Date.now();
  while (Date.now() - t0 < 45000 && !/READY-TO-KILL/.test(read(path.join(OUT, a + '.log')))) await sleep(50);
  if (!/READY-TO-KILL/.test(read(path.join(OUT, a + '.log')))) { console.log('FAIL the first start never got ready'); console.log('SUMMARY 0/1 passed, 1 failed'); return; }
  const pid = mainOf(a);
  if (!pid) { console.log('FAIL main pid of the first start not found'); console.log('SUMMARY 0/1 passed, 1 failed'); return; }
  execFileSync('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true, stdio: 'ignore' });
  console.log(`killed main pid ${pid} ${Date.now() - t0} ms after start, right after the 400 ms wait`);
  await sleep(2500);
  execFileSync('cmd.exe', ['/c', path.join(ROOT, 'tools', 'tests', 'b5-bg.bat'), 'b5-draftkill', prof, '-', b], { cwd: ROOT, windowsHide: true, stdio: 'ignore', timeout: 30000 });
  const t1 = Date.now();
  while (Date.now() - t1 < 60000 && !/SUMMARY/.test(read(path.join(OUT, b + '.log')))) await sleep(500);
  // Wait until the second start has quit (it writes [shot] saved on its way out), then remove this run's profile.
  while (Date.now() - t1 < 90000 && !/\[shot\] (saved|failed)/.test(read(path.join(OUT, b + '.log')))) await sleep(500);
  await sleep(1500);
  for (const d of ['app-' + prof, 'work-' + prof]) { try { fs.rmSync(path.join(os.tmpdir(), 'zot-studio-test', d), { recursive: true, force: true }); } catch { /* still closing: removed by the next cleanup */ } }
  for (const l of read(path.join(OUT, b + '.log')).split(/\r?\n/)) if (/PASS|FAIL|SUMMARY/.test(l)) console.log(l.replace(/^\[shot-js\] /, ''));
  if (!/SUMMARY/.test(read(path.join(OUT, b + '.log')))) console.log('FAIL the second start did not finish\nSUMMARY 0/1 passed, 1 failed');
})();
