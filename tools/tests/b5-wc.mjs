// b5 helper: line counts and handler names per file. Usage: node b5-wc.mjs
import fs from 'fs';
import path from 'path';
const root = path.resolve(import.meta.dirname, '..', '..');
const files = ['electron/main.cjs', 'electron/zot.cjs', ...fs.readdirSync(path.join(root, 'electron/services')).map(f => 'electron/services/' + f), ...fs.readdirSync(path.join(root, 'src/app')).map(f => 'src/app/' + f), 'src/mockup/ui.jsx', 'src/store.js', 'tools/tests/fake-zot.cjs'];
for (const f of files) {
  const t = fs.readFileSync(path.join(root, f), 'utf8');
  const ch = [...t.matchAll(/\bhandle\('([^']+)'/g)].map(m => m[1]);
  console.log(f, t.split('\n').length, 'lines', ch.length ? '\n   ' + ch.join(' ') : '');
}
