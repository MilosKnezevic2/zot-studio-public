// b5: final runs of every app-level b5 test file, 3 times in a row, on the final code. Two at a time at most.
// Each run gets its own log name (b5-<suite>-r<N>.log) so the three results stay side by side.
// node tools\tests\b5-final.mjs   summary: tools\tests\out\b5-final.log (written by the caller's redirect)
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'tools', 'tests', 'out');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const all = [['b5-diag', '-'], ['b5-sec', 'site'], ['b5-crash', 'site'], ['b5-ui', 'site'], ['b5-themes', '-'], ['b5-defmodel', '-'], ['b5-chatfix', '-'], ['b5-preview', 'site'], ['b5-listeners', 'site'], ['b5-unload', 'site']];
// node b5-final.mjs [suite,suite]   (default: all)
const only = (process.argv[2] || '').split(',').filter(Boolean);
const suites = only.length ? all.filter(([s]) => only.includes(s)) : all;
const summary = (f) => { try { const m = fs.readFileSync(f, 'utf8').match(/SUMMARY \d+\/\d+ passed, \d+ failed/g); return m ? m[m.length - 1] : ''; } catch { return ''; } };
const done = (f) => { try { const t = fs.readFileSync(f, 'utf8'); return /\[shot\] saved|test watchdog|\[shot\] failed/.test(t); } catch { return false; } };

// Runs one suite under a run-specific name: the steps, env file and profile are copies named <suite>-r<N>.
function start(suite, site, n) {
  const name = `${suite}-r${n}`;
  // b5-preview needs the self-signed https test server (port 4961; it ends itself after 10 minutes).
  if (suite === 'b5-preview') { try { execFileSync('cmd.exe', ['/c', 'start', '', '/b', 'node', path.join(ROOT, 'tools', 'tests', 'b5-https.cjs'), '4961', '127.0.0.1', 'b5-public.example.com'], { cwd: ROOT, windowsHide: true, stdio: 'ignore', timeout: 10000 }); } catch { /* already running */ } }
  fs.copyFileSync(path.join(ROOT, 'tools', 'tests', suite + '.js'), path.join(ROOT, 'tools', 'tests', name + '.js'));
  const env = path.join(ROOT, 'tools', 'tests', suite + '.env.bat');
  if (fs.existsSync(env)) fs.copyFileSync(env, path.join(ROOT, 'tools', 'tests', name + '.env.bat'));
  execFileSync('cmd.exe', ['/c', path.join(ROOT, 'tools', 'tests', 'app-bg.bat'), name, '-', '-', site], { cwd: ROOT, windowsHide: true, stdio: 'ignore', timeout: 30000 });
  return name;
}
function cleanup(name) { for (const ext of ['.js', '.env.bat']) { try { fs.unlinkSync(path.join(ROOT, 'tools', 'tests', name + ext)); } catch { /* gone */ } } }

(async () => {
  const results = {};
  for (let n = 1; n <= 3; n++) {
    const queue = [...suites];
    const running = new Set();
    while (queue.length || running.size) {
      while (running.size < 2 && queue.length) { const [s, site] = queue.shift(); const name = start(s, site, n); running.add(name); console.log(new Date().toISOString().slice(11, 19), 'started', name); await sleep(3000); }
      await sleep(3000);
      for (const name of [...running]) {
        if (done(path.join(OUT, name + '.log'))) { running.delete(name); const s = summary(path.join(OUT, name + '.log')); (results[name.replace(/-r\d$/, '')] ||= []).push(s || 'NO SUMMARY'); console.log(new Date().toISOString().slice(11, 19), 'finished', name, s || 'NO SUMMARY'); cleanup(name); }
      }
    }
  }
  console.log('== final');
  for (const [k, v] of Object.entries(results)) console.log(k, '|', v.join(' | '));
})();
