// Lead, read only: seconds per model step (assistant message to next assistant message) for each session file given,
// split into model time (assistant after tool result) and tool time (tool result after assistant).
import fs from 'fs';
for (const file of process.argv.slice(2)) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  let prev = null, prevRole = null; const model = [], tool = [];
  let meta = {};
  for (const l of lines) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type === 'meta') meta = o.meta;
    if (o.type !== 'message') continue;
    const t = Date.parse(o.message.time || o.message.timestamp || '');
    if (!Number.isFinite(t)) continue;
    const r = o.message.role;
    if (prev != null) {
      const d = (t - prev) / 1000;
      if (d < 600) { if (r === 'assistant' && prevRole === 'tool') model.push(d); else if (r === 'tool' && prevRole === 'assistant') tool.push(d); }
    }
    prev = t; prevRole = r;
  }
  const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)].toFixed(1) : '-'; };
  console.log(file.split(/[\\/]/).pop().padEnd(40), meta.model, 'model steps', model.length, 'median model s', med(model), 'median tool s', med(tool));
}
