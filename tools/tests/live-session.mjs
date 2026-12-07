// Lead, read only: the newest zot session files, and what one of them is doing. Never writes anything.
// Usage: node live-session.mjs [lastN] [skip-alias]
import fs from 'fs';
import path from 'path';
const root = path.join(process.env.LOCALAPPDATA, 'zot', 'sessions');
const skip = process.argv[3] || 'gentle-robin';
const all = [];
for (const d of fs.readdirSync(root, { withFileTypes: true })) {
  const dir = path.join(root, d.name);
  const files = d.isDirectory() ? fs.readdirSync(dir).map((f) => path.join(dir, f)) : [dir];
  for (const f of files) if (f.endsWith('.jsonl')) { const s = fs.statSync(f); all.push({ f, m: s.mtimeMs, size: s.size }); }
}
all.sort((a, b) => b.m - a.m);
for (const x of all.slice(0, 4)) {
  let cwd = '';
  try { cwd = JSON.parse(fs.readFileSync(x.f, 'utf8').split('\n')[0]).meta.cwd; } catch { /* no meta */ }
  console.log(`${new Date(x.m).toLocaleTimeString()} ${Math.round(x.size / 1024)} KB ${path.basename(x.f)} cwd=${cwd}`);
}
const best = all.find((x) => !x.f.includes(skip));
console.log('\n== watching', best.f, `(${Math.round((Date.now() - best.m) / 1000)} s since last write)`);
const lines = fs.readFileSync(best.f, 'utf8').split('\n').filter(Boolean);
let calls = 0;
for (const l of lines) { try { const o = JSON.parse(l); if (o.type === 'message' && o.message.role === 'assistant') for (const b of o.message.content || []) if (b.name) calls++; } catch { /* partial */ } }
console.log('lines', lines.length, 'tool calls so far', calls);
for (const l of lines.slice(-(+process.argv[2] || 12))) {
  let o; try { o = JSON.parse(l); } catch { console.log('(partial line)'); continue; }
  if (o.type !== 'message') continue;
  const t = String(o.message.time || '').slice(11, 19);
  const parts = (o.message.content || []).map((b) => {
    if (b.name) { let a = b.arguments; try { a = JSON.parse(a); } catch { /* raw */ } const v = a && (a.path || a.command || a.pattern || a.url) || JSON.stringify(a); return `${b.name} ${String(v).replace(/\s+/g, ' ').slice(0, 110)}`; }
    if (typeof b.text === 'string' && o.message.role !== 'tool') return 'says: ' + b.text.replace(/\s+/g, ' ').slice(0, 130);
    if (b.call_id) return (String(b.is_error) === 'true' ? 'ERROR ' : 'ok ') + String(b.content).replace(/\s+/g, ' ').slice(0, 80);
    return Object.keys(b).join(',');
  });
  console.log(`${t} ${o.message.role}: ${parts.join(' | ')}`);
}
