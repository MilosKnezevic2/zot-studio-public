// Lead, read only: user prompt times, last activity before each prompt, and transcript size in characters at each prompt.
import fs from 'fs';
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
let chars = 0, last = null;
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type === 'meta') console.log('meta', JSON.stringify(o.meta).slice(0, 400));
  if (o.type !== 'message') continue;
  const m = o.message, t = m.time || m.timestamp || o.time || '';
  if (m.role === 'user' && !(m.content || []).some(b => b.type === 'tool_result')) console.log('USER at', t, 'prev activity', last, 'transcript chars so far', chars, JSON.stringify(m.content).slice(0, 120));
  chars += JSON.stringify(m.content || '').length;
  last = t;
}
console.log('final transcript chars', chars, '(~tokens', Math.round(chars / 3.5), ')');
