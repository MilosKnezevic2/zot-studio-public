// Read-only search: node b4-find.mjs <regex> [file or folder ...]. Prints file:line: text (max 300 chars).
import fs from 'fs';
import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
// cmd cannot pass a | inline, so ~ stands for | in the pattern
const re = new RegExp(process.argv[2].replace(/~/g, '|'), 'i');
const targets = process.argv.slice(3).length ? process.argv.slice(3) : ['src/app', 'electron'];
const walk = (p) => {
  const full = path.resolve(root, p);
  const st = fs.statSync(full);
  if (st.isDirectory()) { for (const e of fs.readdirSync(full)) if (e !== 'node_modules') walk(path.join(p, e)); return; }
  if (!/\.(c?js|jsx|mjs|css|md|bat|ps1|json)$/.test(full)) return;
  fs.readFileSync(full, 'utf8').split(/\r?\n/).forEach((l, i) => { if (re.test(l)) console.log(`${p}:${i + 1}: ${l.trim().slice(0, 300)}`); });
};
for (const t of targets) walk(t);
