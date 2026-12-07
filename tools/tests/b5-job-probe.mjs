// b5: does Windows end the children (and grandchildren) of a Node/Electron process that is killed hard?
// A parent spawns a child (normal) which spawns a grandchild, plus one detached child; the parent is then killed.
import { spawn, execFileSync } from 'child_process';
const node = process.execPath;
const sleeper = 'setTimeout(() => {}, 60000)';
const childCode = `const { spawn } = require('child_process'); const g = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore' }); console.log('G' + g.pid); setTimeout(() => {}, 60000);`;
const parentCode = `const { spawn } = require('child_process');
const c = spawn(process.execPath, ['-e', ${JSON.stringify(childCode)}], { stdio: ['ignore', 'pipe', 'ignore'] });
c.stdout.on('data', d => console.log(String(d).trim()));
const d = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore', detached: true }); d.unref();
console.log('C' + c.pid); console.log('D' + d.pid); setTimeout(() => {}, 60000);`;
const p = spawn(node, ['-e', parentCode], { stdio: ['ignore', 'pipe', 'inherit'] });
let out = '';
p.stdout.on('data', d => { out += d; });
await new Promise(r => setTimeout(r, 1500));
const pid = (k) => +((out.match(new RegExp('^' + k + '(\\d+)', 'm')) || [])[1] || 0);
const ids = { child: pid('C'), grandchild: pid('G'), detached: pid('D') };
execFileSync('taskkill', ['/PID', String(p.pid), '/F'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const alive = (n) => { try { process.kill(n, 0); return true; } catch { return false; } };
for (const [k, v] of Object.entries(ids)) console.log(`${k} pid=${v} alive after the parent was killed: ${alive(v)}`);
for (const v of Object.values(ids)) { try { process.kill(v); } catch { /* gone */ } }
