// Lead, read only: a time line of one session: what the model did in each 5-minute block, and the turns with the most
// context. Usage: node session-steps.mjs <file.jsonl> [filter-regex]
import fs from 'fs';
const [f, filt] = process.argv.slice(2);
const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
const re = filt ? new RegExp(filt, 'i') : null;
const blocks = new Map();
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type !== 'message' || o.message.role !== 'assistant') continue;
  const t = new Date(o.message.time);
  for (const b of o.message.content || []) {
    if (!b.name) continue;
    let a = b.arguments; try { a = typeof a === 'string' ? JSON.parse(a) : a; } catch { /* raw */ }
    const what = String((a && (a.command || a.path || a.name)) || '').replace(/\s+/g, ' ');
    if (re && !re.test(what)) continue;
    if (re) { console.log(t.toLocaleTimeString(), b.name, what.slice(0, 220)); continue; }
    const k = `${String(t.getHours()).padStart(2, '0')}:${String(Math.floor(t.getMinutes() / 5) * 5).padStart(2, '0')}`;
    const s = blocks.get(k) || { n: 0, items: [] };
    s.n++; if (s.items.length < 6) s.items.push(`${b.name} ${what.replace(/C:\\Users\\[^\\]+\\Desktop\\TestStudio\\?/gi, '').slice(0, 70)}`);
    blocks.set(k, s);
  }
}
if (!re) for (const [k, s] of blocks) console.log(`${k}  ${String(s.n).padStart(3)} steps: ${s.items.join(' | ')}`);
