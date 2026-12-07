// Lead, read only: did the model plan the design (palette, type, layout) before writing CSS? Prints reasoning
// and assistant text that mention design words, in time order, plus the first lines of the CSS it wrote.
import fs from 'fs';
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const re = /palet|typograf|font|serif|design|dizajn|layout|hero|boj|color|colour|aesthetic|izgled|frontend-design/i;
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type !== 'message' || o.message.role !== 'assistant') continue;
  const t = String(o.message.time).slice(11, 19);
  const rr = o.message.meta && o.message.meta.readable_reasoning;
  if (rr && re.test(rr)) console.log(`${t} [thinking] ${rr.replace(/\s+/g, ' ').slice(0, 400)}`);
  for (const b of o.message.content || []) {
    if (typeof b.text === 'string' && re.test(b.text)) console.log(`${t} [said] ${b.text.replace(/\s+/g, ' ').slice(0, 300)}`);
    if (b.name === 'write') {
      let a = b.arguments; try { a = typeof a === 'string' ? JSON.parse(a) : a; } catch { /* raw */ }
      if (a && /site\.css$/.test(a.path || '')) console.log(`${t} [site.css first lines]\n${String(a.content).split('\n').slice(0, 40).join('\n')}`);
    }
  }
}
