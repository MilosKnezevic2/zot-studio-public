// Prints the FAIL lines (and the lines right after them) of a test log, UTF-16 or UTF-8. Usage: node fails.mjs file
import fs from 'fs';
const buf = fs.readFileSync(process.argv[2]);
const t = buf[0] === 0xff && buf[1] === 0xfe ? buf.slice(2).toString('utf16le') : buf.toString('utf8');
const lines = t.split(/\r?\n/);
lines.forEach((l, i) => { if (/FAIL|Error|assert/i.test(l)) console.log(lines.slice(i, i + 4).join('\n') + '\n--'); });
