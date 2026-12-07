// Tiny helper: node find.mjs <file> <substring> [<substring> ...]  -> prints matching lines with numbers.
import fs from 'node:fs';
const [file, ...needles] = process.argv.slice(2);
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
lines.forEach((l, i) => {
  if (needles.some((n) => l.toLowerCase().includes(n.toLowerCase()))) console.log(String(i + 1).padStart(5) + ': ' + l.slice(0, 220));
});
