// Lead, read only: where a session's transcript weight comes from (images, tool results, text) and any error or stop markers.
import fs from 'fs';
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const w = { image: 0, toolText: 0, text: 0, reasoning: 0, other: 0 }; let images = 0; const stops = {};
const walk = (b, inTool) => {
  if (!b || typeof b !== 'object') return;
  if (Array.isArray(b)) return b.forEach(x => walk(x, inTool));
  if (b.type === 'image' || b.data && b.mime) { images++; w.image += JSON.stringify(b).length; return; }
  if (b.type === 'tool_result') return walk(b.content, true);
  if (typeof b.text === 'string') { w[inTool ? 'toolText' : 'text'] += b.text.length; return; }
  if (b.type === 'reasoning' || b.thinking) { w.reasoning += JSON.stringify(b).length; return; }
  w.other += JSON.stringify(b).length;
};
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type !== 'message') continue;
  const m = o.message;
  if (m.stop_reason || m.stopReason) { const s = m.stop_reason || m.stopReason; stops[s] = (stops[s] || 0) + 1; }
  if (m.error) console.log('error', String(m.error).slice(0, 200));
  walk(m.content, m.role === 'tool' || m.role === 'tool_result');
}
console.log('images', images, JSON.stringify(w), 'stops', JSON.stringify(stops));
