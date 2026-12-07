// Which ports 4800-4899 does each b3 test file name? So that runs that go in parallel never share a port.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dirs = [path.join(here, '..'), path.join(here, '..', 'unit')];
for (const d of dirs) {
  for (const f of fs.readdirSync(d).filter(n => /^b3-.*\.(js|mjs)$/.test(n))) {
    const t = fs.readFileSync(path.join(d, f), 'utf8');
    const ports = [...new Set((t.match(/\b48\d\d\b/g) || []).map(Number))].sort((a, b) => a - b);
    console.log(f.padEnd(28), ports.join(' '));
  }
}
