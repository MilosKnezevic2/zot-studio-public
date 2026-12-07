// After b3-a2-dev has ended: the app was closed while two dev servers were running. Is everything gone?
//   node tools\tests\b3-fix\after-exit.mjs [log name, default b3-a2-dev]
// Reads the LEFT-RUNNING line of the log (pids and ports), then checks processes and ports. PASS/FAIL + SUMMARY.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const name = process.argv[2] || 'b3-a2-dev';
const text = fs.readFileSync(path.join(here, '..', 'out', name + '.log'), 'utf8');
let n = 0, f = 0;
const ok = (label, cond, info) => { n++; if (!cond) f++; console.log((cond ? 'PASS ' : 'FAIL ') + label + (cond || info === undefined ? '' : ' [' + info + ']')); };
const alive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const free = (port) => new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen({ port, host: '127.0.0.1', exclusive: true }, () => s.close(() => resolve(true))); });
const answers = (port) => new Promise((resolve) => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); setTimeout(() => { s.destroy(); resolve(false); }, 800); });

ok('the app run finished (screenshot saved, no watchdog)', /\[shot\] saved/.test(text) && !/watchdog/.test(text));
const m = /LEFT-RUNNING (\{.*\})/.exec(text);
ok('the run left two servers running when it closed', !!m);
if (m) {
  const info = JSON.parse(m[1]);
  const pids = { 'vite wrapper (cmd/npm)': info.vite.pid, 'vite listener': (info.owners.find((o) => o.port === info.vite.port) || {}).pid, 'tree wrapper': info.tree.pid, 'tree middle process': info.tree.wrapper, 'tree listener (grandchild)': info.tree.leaf, 'server that was stopped while starting': info.slowPid };
  for (const [label, pid] of Object.entries(pids)) ok(`${label} (pid ${pid || 'unknown'}) is gone`, !!pid && !alive(pid), 'still alive');
  for (const port of [info.vite.port, info.tree.port]) {
    ok(`port ${port} is free after the app exited`, await free(port));
    ok(`nothing answers on port ${port}`, !(await answers(port)));
  }
}
for (let p = 4855; p <= 4869; p++) if (!(await free(p))) ok(`port ${p} is free`, false, 'in use');
ok('ports 4855-4869 checked', true);
console.log(`SUMMARY ${n - f}/${n} passed, ${f} failed`);
process.exit(f ? 1 : 0);
