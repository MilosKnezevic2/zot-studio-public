// node tools/grep.mjs <queries.txt>   each line: file :: regex [:: context]
import fs from 'node:fs';
const qs = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean);
for (const q of qs) {
  const [file, pat, ctx = '0'] = q.split(' :: ');
  const re = new RegExp(pat);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const c = +ctx;
  console.log(`### ${file} :: ${pat}`);
  lines.forEach((l, i) => {
    if (!re.test(l)) return;
    for (let j = Math.max(0, i - c); j <= Math.min(lines.length - 1, i + c); j++) console.log(`${j + 1}: ${lines[j].slice(0, 420)}`);
    if (c) console.log('--');
  });
}
