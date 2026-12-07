// Lead, read only: argument keys and paths of write/edit tool calls in a session (first few and a folder tally).
import fs from 'fs';
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const tally = {}; let shown = 0;
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type !== 'message' || o.message.role !== 'assistant') continue;
  for (const b of o.message.content || []) {
    if (!b.name || !['write', 'edit'].includes(b.name)) continue;
    const a = b.arguments || b.args || {};
    if (shown++ < 3) console.log(b.name, 'keys', Object.keys(a).join(','), 'path', a.path || a.file_path);
    const p = String(a.path || a.file_path || '').replace(/\\/g, '/');
    const top = p.split('/').slice(0, p.startsWith('C:') ? 5 : 1).join('/');
    tally[top] = (tally[top] || 0) + 1;
  }
}
console.log(JSON.stringify(tally, null, 1));
