// Lead, read only: the block shapes in the last lines of a session file (to see how zot stores tool calls).
import fs from 'fs';
const f = process.argv[2];
const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
const first = JSON.parse(lines[0]);
console.log('first line', JSON.stringify(first).slice(0, 300));
for (const l of lines.slice(-(+process.argv[3] || 6))) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type !== 'message') continue;
  for (const b of o.message.content || []) {
    const keys = Object.keys(b);
    const short = {};
    for (const k of keys) short[k] = typeof b[k] === 'string' ? b[k].slice(0, 120) : JSON.stringify(b[k]).slice(0, 160);
    console.log(o.message.role, JSON.stringify(short));
  }
}
