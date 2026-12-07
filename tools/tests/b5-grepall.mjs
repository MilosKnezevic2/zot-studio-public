// b5 helper: node b5-grepall.mjs <regex> <dir> [dir...]   prints file:line: text for every match (no node_modules)
import fs from 'fs';
import path from 'path';
const [pat, ...dirs] = process.argv.slice(2);
const re = new RegExp(pat);
const root = path.resolve(import.meta.dirname, '..', '..');
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'out') walk(p); continue; }
    if (!/\.(cjs|mjs|js|jsx|css|html|json|bat|ps1)$/.test(e.name)) continue;
    fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (re.test(l)) console.log(path.relative(root, p) + ':' + (i + 1) + ': ' + l.trim().slice(0, 260)); });
  }
}
for (const d of dirs) { const p = path.join(root, d); if (fs.statSync(p).isDirectory()) walk(p); else fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (re.test(l)) console.log(d + ':' + (i + 1) + ': ' + l.trim().slice(0, 260)); }); }
