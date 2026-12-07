// Lead, read only: where the time, tokens and money of one zot session went. Usage: node session-cost.mjs <file.jsonl>
import fs from 'fs';
const f = process.argv[2];
const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
const msgs = [];
let lastCum = null, usages = 0, metas = [];
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type === 'meta') metas.push(o.meta);
  if (o.type === 'usage') { usages++; lastCum = o.cumulative || lastCum; }
  if (o.type === 'message') msgs.push(o.message);
}
console.log('lines', lines.length, 'messages', msgs.length, 'usage records', usages);
console.log('meta', JSON.stringify(metas.map(m => ({ model: m.model, provider: m.provider, started: m.started }))));
console.log('cumulative usage', JSON.stringify(lastCum));
const users = msgs.filter(m => m.role === 'user');
console.log('user messages', users.length, users.map(u => `${String(u.time).slice(11, 19)} ${JSON.stringify((u.content || []).map(b => b.text || '').join(' ').slice(0, 90))}`).join('\n  '));
// tool calls with their result time -> duration
const calls = new Map();
const byName = {};
let firstT = null, lastT = null;
for (const m of msgs) {
  const t = Date.parse(m.time);
  if (Number.isFinite(t)) { firstT = firstT ?? t; lastT = t; }
  for (const b of m.content || []) {
    if (b.name && m.role === 'assistant') {
      let a = b.arguments; try { a = typeof a === 'string' ? JSON.parse(a) : a; } catch { /* raw */ }
      calls.set(b.id, { name: b.name, args: a, start: t, size: JSON.stringify(a || '').length });
    }
    if (b.call_id && calls.has(b.call_id)) {
      const c = calls.get(b.call_id);
      c.end = t; c.err = String(b.is_error) === 'true';
      c.out = typeof b.content === 'string' ? b.content.length : JSON.stringify(b.content || '').length;
    }
  }
}
console.log('first message', new Date(firstT).toLocaleTimeString(), 'last', new Date(lastT).toLocaleTimeString(), 'span min', ((lastT - firstT) / 60000).toFixed(1));
const list = [...calls.values()];
for (const c of list) {
  const k = c.name;
  byName[k] = byName[k] || { n: 0, ms: 0, err: 0, outKB: 0, inKB: 0 };
  byName[k].n++; byName[k].ms += (c.end || c.start) - c.start; byName[k].err += c.err ? 1 : 0; byName[k].outKB += (c.out || 0) / 1024; byName[k].inKB += c.size / 1024;
}
console.log('\ntools: name count totalMinutes errors resultKB argsKB');
for (const [k, v] of Object.entries(byName).sort((a, b) => b[1].ms - a[1].ms)) console.log(`  ${k.padEnd(12)} ${String(v.n).padStart(4)} ${(v.ms / 60000).toFixed(1).padStart(6)} ${String(v.err).padStart(4)} ${v.outKB.toFixed(0).padStart(7)} ${v.inKB.toFixed(0).padStart(6)}`);
const cmd = (c) => String((c.args && (c.args.command || c.args.path)) || '').replace(/\s+/g, ' ');
console.log('\nslowest 25 steps (seconds, name, what):');
for (const c of list.filter(c => c.end).sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, 25)) console.log(`  ${((c.end - c.start) / 1000).toFixed(0).padStart(5)}s ${c.name.padEnd(6)} ${c.err ? 'ERR ' : ''}${cmd(c).slice(0, 150)}`);
// network-ish commands
const net = list.filter(c => /npm (i|install|ci)|npx |pnpm|yarn|curl|wget|Invoke-WebRequest|iwr |playwright install|pip install|git (clone|push|pull|fetch)|https?:\/\//i.test(cmd(c)));
console.log(`\ncommands that may use the internet: ${net.length}`);
for (const c of net.slice(0, 60)) console.log(`  ${String(new Date(c.start).toLocaleTimeString()).padEnd(12)} ${((((c.end || c.start) - c.start)) / 1000).toFixed(0).padStart(4)}s ${cmd(c).slice(0, 160)}`);
// repeated commands
const rep = {};
for (const c of list.filter(c => c.name === 'bash' || c.name === 'powershell')) { const k = cmd(c).slice(0, 80); rep[k] = (rep[k] || 0) + 1; }
console.log('\nmost repeated commands:');
for (const [k, n] of Object.entries(rep).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${String(n).padStart(3)}x ${k}`);
// results with images (screenshots read back into the model)
let imgs = 0, imgKB = 0;
for (const m of msgs) for (const b of m.content || []) if (b.call_id) { const s = typeof b.content === 'string' ? b.content : JSON.stringify(b.content || ''); const n = (s.match(/mime_type/g) || []).length; if (n) { imgs += n; imgKB += s.length / 1024; } }
console.log(`\nscreenshots/images sent back to the model: ${imgs}, about ${imgKB.toFixed(0)} KB of base64`);
// waiting: gaps between a tool result and the next assistant message (model thinking time)
let think = 0, tool = 0;
for (let i = 1; i < msgs.length; i++) {
  const d = Date.parse(msgs[i].time) - Date.parse(msgs[i - 1].time);
  if (!Number.isFinite(d) || d < 0) continue;
  if (msgs[i].role === 'assistant') think += d; else tool += d;
}
console.log(`time waiting for the model: ${(think / 60000).toFixed(1)} min, time in tools: ${(tool / 60000).toFixed(1)} min`);
