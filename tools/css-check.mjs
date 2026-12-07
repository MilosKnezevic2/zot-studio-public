// Lists class names used in src/app/*.jsx that no stylesheet defines (helps catch unstyled UI).
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const cssFiles = [...fs.readdirSync(path.join(root, 'src/mockup')).filter(f => f.endsWith('.css')).map(f => 'src/mockup/' + f), ...fs.readdirSync(path.join(root, 'src/app')).filter(f => f.endsWith('.css')).map(f => 'src/app/' + f)];
const css = cssFiles.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const defined = new Set([...css.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map(m => m[1]));
const only = process.argv[2];
for (const f of fs.readdirSync(path.join(root, 'src/app')).filter(f => f.endsWith('.jsx'))) {
  if (only && !f.includes(only)) continue;
  const src = fs.readFileSync(path.join(root, 'src/app', f), 'utf8');
  const used = new Set();
  for (const m of src.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)) for (const c of (m[1] || m[2]).replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^[a-z][\w-]*$/i.test(c)) used.add(c);
  const missing = [...used].filter(c => !defined.has(c));
  console.log(f + ': ' + (missing.length ? missing.join(' ') : 'all defined'));
}
