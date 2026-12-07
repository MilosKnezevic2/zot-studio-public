// Small in-place text substitutions for test files: node sub.mjs <file> <rules.json>
// rules.json = [[from, to, all?], ...]; every "from" must be found, otherwise nothing is written.
import fs from 'node:fs';
const [file, rulesFile] = process.argv.slice(2);
let text = fs.readFileSync(file, 'utf8');
const rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8'));
for (const [from, to, all] of rules) {
  if (!text.includes(from)) { console.log('NOT FOUND: ' + from.slice(0, 80)); process.exit(1); }
  text = all ? text.split(from).join(to) : text.replace(from, () => to);
}
fs.writeFileSync(file, text);
console.log('ok, ' + rules.length + ' rules');
