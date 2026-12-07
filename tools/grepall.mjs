// node tools/grepall.mjs <pattern-file> [dir]  : first line of the file is a regex, searched in every source file of dir
import fs from 'node:fs';
import path from 'node:path';
const re = new RegExp(fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/)[0]);
const dir = process.argv[3] || 'src/mockup';
for (const f of fs.readdirSync(dir)) {
  if (!/\.(jsx?|css|cjs)$/.test(f)) continue;
  fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => { if (re.test(l)) console.log(`${f}:${i + 1}: ${l.trim().slice(0, 260)}`); });
}
