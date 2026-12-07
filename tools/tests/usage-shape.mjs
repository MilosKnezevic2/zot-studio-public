// Lead, read only: prints the shape of the first usage records and per-step context growth for one session file.
import fs from 'fs';
const file = process.argv[2];
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
let n = 0, maxCtx = 0, steps = 0, types = {};
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  types[o.type] = (types[o.type] || 0) + 1;
  if (o.type === 'usage') {
    if (n < 2) console.log(JSON.stringify(o).slice(0, 600));
    n++;
  }
  if (o.type === 'message' && o.message.role === 'assistant' && o.message.usage) {
    const u = o.message.usage; steps++;
    const ctx = (u.input_tokens || u.input || 0) + (u.cache_read_tokens || u.cache_read || 0) + (u.cache_write_tokens || u.cache_write || 0);
    if (ctx > maxCtx) maxCtx = ctx;
    if (steps <= 1) console.log('first assistant usage', JSON.stringify(u));
  }
}
console.log('types', JSON.stringify(types), 'usage records', n, 'max per-step ctx', maxCtx);
