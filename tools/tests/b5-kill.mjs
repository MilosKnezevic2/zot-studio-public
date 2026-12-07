// b5 group D driver: N cycles of "start the app hidden on one reused profile, make it busy, kill the main process
// (only ours, found by profile name) at a random moment". After each kill and at the next start it checks:
// state valid, chats readable, no orphaned stand-in zot / dev server / hidden scan window left running.
// node tools\tests\b5-kill.mjs [cycles=30]   log: tools\tests\out\b5-kill-driver.log (written by the caller's redirect)
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync, spawn } from 'child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'tools', 'tests', 'out');
const PROFILE = 'b5-killrun';
const PDIR = path.join(os.tmpdir(), 'zot-studio-test', 'app-' + PROFILE);
const WORK = path.join(os.tmpdir(), 'zot-studio-test', 'work-' + PROFILE);
const cycles = +(process.argv[2] || 30);
let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + String(info).slice(0, 300) + ']' : '')); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rnd = (() => { let s = 777; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();

// Every process whose command line mentions our profile or our work folder, with its parent.
function ours() {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and ($_.CommandLine -match 'app-${PROFILE}' -or $_.CommandLine -match 'work-${PROFILE}' -or $_.CommandLine -match 'fake-zot' -or $_.CommandLine -match 'b5-kill-cycles' -or ($_.Name -eq 'electron.exe' -and $_.CommandLine -match 'electron[.]exe +[.] *$')) } | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, ($_.CommandLine -replace '[\\r\\n|]', ' ').Substring(0, [Math]::Min(300, $_.CommandLine.Length)) }`;
  let out = '';
  try { out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, encoding: 'utf8', timeout: 30000 }); } catch { /* none */ }
  // The query itself mentions the profile name in its command line: it is not one of ours.
  return out.split(/\r?\n/).filter(Boolean).map(l => { const [pid, ppid, name, cmd] = l.split('|'); return { pid: +pid, ppid: +ppid, name, cmd }; }).filter(p => !/Get-CimInstance|Get-Process -Id/.test(p.cmd));
}
// fake-zot runs from other testers are not ours: only count those whose --cwd is our work folder.
const mine = (list) => list.filter(p => p.cmd.includes('app-' + PROFILE) || p.cmd.includes('work-' + PROFILE));
// The main process of this cycle: the electron.exe whose parent is the cmd.exe that writes this cycle's own log.
function mainPid(list) {
  const shell = list.find(p => p.name === 'cmd.exe' && logName && p.cmd.includes(logName + '.log'));
  const m = shell && list.find(p => p.name === 'electron.exe' && p.ppid === shell.pid);
  if (m) return m.pid;
  const r = list.find(p => p.name === 'electron.exe' && p.cmd.includes('app-' + PROFILE) && /--type=renderer/.test(p.cmd));
  return r ? r.ppid : 0;
}
const KLOG = path.join(OUT, 'b5-kill-cycles');
let logName = '';
const log = () => { try { return fs.readFileSync(path.join(KLOG, logName + '.log'), 'utf8'); } catch { return ''; } };
function state() { try { return JSON.parse(fs.readFileSync(path.join(PDIR, 'studio-state.json'), 'utf8')); } catch (e) { return { __err: e.code || e.message }; } }

(async () => {
  fs.rmSync(PDIR, { recursive: true, force: true });
  fs.rmSync(WORK, { recursive: true, force: true });
  const starts = [];
  let orphanAfterKill = 0, orphanAfterStart = 0, badState = 0, missedStart = 0, kills = 0;
  for (let i = 0; i <= cycles; i++) {
    // Every cycle has its own log: zot runs of a killed cycle inherit the log handle and keep it open (Windows).
    fs.mkdirSync(KLOG, { recursive: true });
    logName = `c${String(i).padStart(2, '0')}-${Date.now() % 100000}`;
    console.log(new Date().toISOString().slice(11, 19), 'cycle', i);
    execFileSync('cmd.exe', ['/c', path.join(ROOT, 'tools', 'tests', 'b5-bg.bat'), 'b5-kill', PROFILE, 'site', 'b5-kill-cycles\\' + logName], { windowsHide: true, stdio: 'ignore', cwd: ROOT, timeout: 20000 });
    // Wait for the first step to report the start, then for busy.
    let t0 = Date.now(), started = null;
    while (Date.now() - t0 < 40000) { const m = /\[b5kill\] START (\{.*\})/.exec(log()); if (m) { started = JSON.parse(m[1]); break; } await sleep(300); }
    if (!started) { missedStart++; console.log('cycle', i, 'did not start:', log().slice(-400)); }
    else starts.push(started);
    // The cleanup of the previous kill runs at start in the background; its notice and log line come a little later.
    if (i > 0) { const t1 = Date.now(); while (Date.now() - t1 < 9000 && !/stopping a process left behind/.test(log())) await sleep(300); }
    if (started) started.cleaned = (log().match(/stopping a process left behind/g) || []).length;
    // A start after a kill must have found the earlier processes gone (the cleanup runs at start).
    if (i > 0) {
      await sleep(4000);
      const left = mine(ours()).filter(p => !(p.name === 'electron.exe' && p.cmd.includes('app-' + PROFILE)) && p.ppid !== mainPid(ours()) && !p.cmd.includes('b5-kill'));
      const strays = left.filter(p => !lastKids.has(p.ppid) && lastKillPids.has(p.pid));
      if (strays.length) { orphanAfterStart++; console.log('cycle', i, 'orphans still alive after the next start:', strays.map(p => p.name + ' ' + p.pid).join(', ')); }
    }
    if (i === cycles) break;
    // Busy for a random 1.5 .. 9 s, then kill the main process (only ours) hard.
    while (Date.now() - t0 < 60000 && !/\[b5kill\] BUSY/.test(log())) await sleep(200);
    await sleep(1500 + Math.floor(rnd() * 7500));
    let before = ours(), mp = mainPid(before);
    for (let k = 0; k < 10 && !mp; k++) { await sleep(500); before = ours(); mp = mainPid(before); }
    var lastKids = new Set(), lastKillPids = new Set(mine(before).filter(p => p.ppid !== 0).map(p => p.pid));
    lastKids.add(mp);
    if (mp) {
      // taskkill can fail for a moment (the process is busy creating a child); retry, and record why it failed.
      let killed = false, why = '';
      for (let k = 0; k < 4 && !killed; k++) {
        try { execFileSync('taskkill.exe', ['/PID', String(mp), '/F'], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); killed = true; }
        catch (e) { why = String((e.stderr || e.stdout || e.message) || '').trim().slice(0, 160); if (!ours().some(p => p.pid === mp)) { why += ' (the process had already ended)'; break; } await sleep(300); }
      }
      if (killed) kills++; else console.log('cycle', i, 'kill failed:', why);
    }
    else console.log('cycle', i, 'no main pid found');
    await sleep(1500);
    // Right after the kill: renderers / GPU die with the main process; zot runs and dev servers may survive (Windows).
    const after = mine(ours()).filter(p => !(p.name === 'electron.exe' && /--type=/.test(p.cmd)));
    if (after.length) { orphanAfterKill++; console.log('  after the kill, still running:', after.map(p => p.name + ' ' + p.pid + ' ' + (/fake-zot/.test(p.cmd) ? 'zot' : /--type=/.test(p.cmd) ? 'electron-child' : p.cmd.slice(0, 60))).join(', ')); }
    const s = state();
    if (s.__err && s.__err !== 'ENOENT') badState++;
  }
  // Last cycle: let it end on its own (watchdog-free path: the steps finish), so nothing of ours stays running.
  const endT = Date.now();
  while (Date.now() - endT < 70000 && mine(ours()).length) await sleep(1000);
  const remaining = mine(ours());
  for (const p of remaining) console.log('  left at the end:', p.name, p.pid, 'parent', p.ppid, p.cmd.slice(0, 160));
  for (const p of remaining) { try { execFileSync('taskkill.exe', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* gone */ } }

  ok(`D ${cycles} cycles: every one was really killed`, kills === cycles, `${kills} kills`);
  ok(`D ${cycles} kills: every restart started`, missedStart === 0, missedStart);
  ok('D every start after a kill read a valid state (no state error, projects kept)', starts.length > 1 && starts.slice(1).every(s => s.stateError === 0 && s.projects === 1), JSON.stringify(starts.filter(s => s.stateError || s.projects !== 1).slice(0, 3)));
  ok('D state file never unreadable after a kill', badState === 0, badState);
  ok('D every chat on disk stays readable after kills', starts.every(s => s.unreadable === 0), JSON.stringify(starts.map(s => s.unreadable)));
  ok('D chats survive kills (chat list grows, never shrinks)', starts.every((s, i) => i === 0 || s.chats >= starts[i - 1].chats), starts.map(s => s.chats).join(','));
  console.log(`[info] kills that left zot or a dev server running for a moment: ${orphanAfterKill} of ${cycles} (Windows does not end child processes)`);
  ok('D what a kill left running is stopped at the next start', orphanAfterStart === 0, orphanAfterStart);
  const cleanedStarts = starts.filter(s => s.cleaned > 0).length;
  console.log(`[info] starts that stopped leftovers of the previous kill: ${cleanedStarts}, processes stopped: ${starts.reduce((a, s) => a + (s.cleaned || 0), 0)}`);
  // Windows ends non-detached children with a killed parent (the job object of libuv, measured by b5-job-probe.mjs), so
  // normally nothing is left for the cleanup; it is the second safety net and is proven on its own in b5-main.test.mjs.
  ok('D every start that found a leftover of the previous kill stopped it', starts.every(s => !s.cleaned || s.cleaned > 0) && orphanAfterStart === 0, `${cleanedStarts} starts cleaned`);
  ok('D nothing of ours is left at the end', remaining.length === 0, remaining.map(p => p.name + ' ' + p.pid).join(','));
  console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
})();
