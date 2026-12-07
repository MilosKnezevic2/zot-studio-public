// Prints a log file that PowerShell wrote as UTF-16 (or UTF-8). Usage: node u16.mjs file [lastN]
import fs from 'fs';
const buf = fs.readFileSync(process.argv[2]);
let t = buf[0] === 0xff && buf[1] === 0xfe ? buf.slice(2).toString('utf16le') : buf.toString('utf8');
const lines = t.split(/\r?\n/);
const n = +process.argv[3] || 40;
console.log(lines.slice(-n).join('\n'));
