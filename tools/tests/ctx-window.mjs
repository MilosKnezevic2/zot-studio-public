// Lead, read only: context window of the given model ids from zot's models cache.
import fs from 'fs';
import path from 'path';
const raw = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'zot', 'models-cache.json'), 'utf8'));
const seen = new Set();
const walk = o => {
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)) return o.forEach(walk);
  if (typeof o.id === 'string' && process.argv.slice(2).includes(o.id) && !seen.has(o.id)) { seen.add(o.id); console.log(o.id, 'context_window', o.context_window || o.contextWindow, 'max_output', o.max_output || o.max_tokens || o.maxTokens); }
  Object.values(o).forEach(walk);
};
walk(raw);
