// Lead, read only: the largest content blocks in a session, with their role, keys and a short preview.
import fs from 'fs';
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const big = []; const byKind = {};
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type !== 'message') continue;
  for (const b of o.message.content || []) {
    const s = JSON.stringify(b);
    const kind = o.message.role + ':' + Object.keys(b).sort().join('+') + (b.mime_type || b.mime || b.media_type ? ':' + (b.mime_type || b.mime || b.media_type) : '');
    byKind[kind] = byKind[kind] || { n: 0, chars: 0 }; byKind[kind].n++; byKind[kind].chars += s.length;
    big.push({ len: s.length, role: o.message.role, preview: s.slice(0, 160) });
  }
}
console.log(JSON.stringify(byKind, null, 1));
big.sort((a, b) => b.len - a.len);
for (const b of big.slice(0, 6)) console.log(b.len, b.role, b.preview);
