// Read-only: node b4-lines.mjs <file> <from> <to>  prints those lines with numbers.
import fs from 'fs';
const [f, a, b] = process.argv.slice(2);
const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
for (let i = +a; i <= Math.min(+b, lines.length); i++) console.log(`${i}: ${lines[i - 1]}`);
