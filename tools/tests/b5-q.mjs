// b5 helper: node b5-q.mjs   reads tools\tests\out\b5-q.txt, one query per line: <file or dir> :: <regex>
// prints file:line: text for every match (no node_modules, no out). Lets regexes with | and quotes avoid cmd.
import fs from 'fs';
import path from 'path';
const root = path.resolve(import.meta.dirname, '..', '..');
const qf = process.argv[2] || path.join(root, 'tools', 'tests', 'out', 'b5-q.txt');
function walk(d, re) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'out', '.git', 'release'].includes(e.name) && !e.name.startsWith('.tmp')) walk(p, re); continue; }
    if (!/\.(cjs|mjs|js|jsx|css|html|json|bat|ps1|md)$/.test(e.name)) continue;
    one(p, re);
  }
}
function one(p, re) {
  fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (re.test(l)) console.log(path.relative(root, p) + ':' + (i + 1) + ': ' + l.trim().slice(0, 300)); });
}
for (const line of fs.readFileSync(qf, 'utf8').split(/\r?\n/)) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [where, ...rest] = line.split(' :: ');
  const re = new RegExp(rest.join(' :: '));
  console.log('== ' + line);
  for (const w of where.split(',')) {
    const p = path.join(root, w.trim());
    if (fs.statSync(p).isDirectory()) walk(p, re); else one(p, re);
  }
}
