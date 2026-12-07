// Lead: the path the packaged app uses for pause.ps1 exists and the script works from there.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
const inAsar = path.join(process.cwd(), 'release', 'win-unpacked', 'resources', 'app.asar', 'electron', 'services');
const p = path.join(inAsar, '..', 'pause.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
console.log('script', p, fs.existsSync(p) ? 'EXISTS' : 'MISSING');
const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true });
const run = (m) => new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', p, '-Id', String(child.pid), '-Mode', m], { windowsHide: true }, (e, o) => r(String(o || e).trim())));
console.log('suspend', await run('suspend'));
console.log('resume', await run('resume'));
child.kill();
