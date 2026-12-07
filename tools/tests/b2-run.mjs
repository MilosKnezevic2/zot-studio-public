// Starts a command hidden and detached, output to a log file, and returns at once (no window, no console).
// Usage: node tools\tests\b2-run.mjs <logfile> <exe> [args...]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [log, cmd, ...args] = process.argv.slice(2);
if (!log || !cmd) { console.log('usage: b2-run.mjs <logfile> <exe> [args...]'); process.exit(2); }
fs.mkdirSync(path.dirname(path.resolve(log)), { recursive: true });
const fd = fs.openSync(log, 'w');
const exe = cmd === 'node' ? process.execPath : cmd;
const child = spawn(exe, args, { detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: process.env });
child.on('error', (e) => { console.log('could not start: ' + e.message); process.exit(1); });
child.unref();
console.log('started pid ' + child.pid + ' -> ' + log);
setTimeout(() => process.exit(0), 150);
