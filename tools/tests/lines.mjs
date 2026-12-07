// Prints lines FROM..TO of a file (1-based). Usage: node tools/tests/lines.mjs <file> <from> <to>
import fs from 'node:fs';
const [file, from, to] = process.argv.slice(2);
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
for (let i = Math.max(1, +from); i <= Math.min(lines.length, +to); i++) console.log(i + ': ' + lines[i - 1].slice(0, 400));
