// Lead, read only: compares zot sessions started from the terminal with sessions started by Studio (alias studio-*):
// first-request context size, tool names offered, compactions, steps, usage. No session is changed.
import fs from 'fs';
import path from 'path';
const root = path.join(process.env.LOCALAPPDATA, 'zot', 'sessions');
const rows = [];
for (const d of fs.readdirSync(root, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  for (const f of fs.readdirSync(path.join(root, d.name))) {
    if (!f.endsWith('.jsonl')) continue;
    const file = path.join(root, d.name, f);
    const st = fs.statSync(file);
    if (st.size < 2000 || st.size > 60e6) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    let meta = null, firstUsage = null, lastCum = null, compactions = 0, msgs = 0, calls = 0, users = 0;
    const tools = new Set();
    for (const l of lines) {
      let o; try { o = JSON.parse(l); } catch { continue; }
      if (o.type === 'meta' && !meta) meta = o.meta;
      if (o.type === 'usage') { if (!firstUsage) firstUsage = o.usage || o.cumulative; lastCum = o.cumulative || lastCum; }
      if (o.type === 'compaction') compactions++;
      if (o.type === 'message') { msgs++; if (o.message.role === 'user') users++; for (const b of o.message.content || []) if (b.name && o.message.role === 'assistant') { calls++; tools.add(b.name); } }
    }
    if (!meta || !firstUsage) continue;
    const studio = /^studio-/.test(meta.alias || '') || /named-studio-/.test(f);
    const ctx1 = (firstUsage.input_tokens || firstUsage.input || 0) + (firstUsage.cache_read_tokens || firstUsage.cache_read || 0) + (firstUsage.cache_write_tokens || firstUsage.cache_write || 0);
    rows.push({ when: (meta.started || '').slice(0, 16), from: studio ? 'STUDIO ' : 'console', model: `${meta.provider}/${meta.model}`.slice(0, 32), ctx1, users, calls, compactions, cost: lastCum ? (lastCum.cost_usd || 0) : 0, mb: (st.size / 1e6).toFixed(1), tools: [...tools].sort().join(','), file: f });
  }
}
rows.sort((a, b) => b.when.localeCompare(a.when));
console.log('when             from    model                            1st-req-ctx  prompts steps compact  cost$   MB  tools used');
for (const r of rows.slice(0, 30)) console.log(`${r.when.padEnd(16)} ${r.from} ${r.model.padEnd(32)} ${String(r.ctx1).padStart(11)} ${String(r.users).padStart(8)} ${String(r.calls).padStart(5)} ${String(r.compactions).padStart(7)} ${r.cost.toFixed(2).padStart(6)} ${r.mb.padStart(5)}  ${r.file}`);
