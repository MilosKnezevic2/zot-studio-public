import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2] || 'src/mockup';
for (const f of fs.readdirSync(dir)) {
  const p = path.join(dir, f);
  if (!fs.statSync(p).isFile()) continue;
  const t = fs.readFileSync(p, 'utf8');
  console.log(String(t.split('\n').length).padStart(5), String(t.length).padStart(7), f);
}
