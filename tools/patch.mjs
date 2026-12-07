// node tools/patch.mjs <file> <patch.json>  : [{from, to, all?}] exact string replacements, fails loudly if a 'from' is missing
import fs from 'node:fs';
const [file, pf] = process.argv.slice(2);
let s = fs.readFileSync(file, 'utf8');
for (const p of JSON.parse(fs.readFileSync(pf, 'utf8'))) {
  if (!s.includes(p.from)) { console.log('MISSING: ' + p.from.slice(0, 70)); process.exitCode = 1; continue; }
  s = p.all ? s.split(p.from).join(p.to) : s.replace(p.from, () => p.to);
}
fs.writeFileSync(file, s);
console.log('patched', file);
