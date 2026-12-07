// Lead, read only: models zot knows about, with price per million tokens when listed.
import fs from 'fs';
import path from 'path';
const f = path.join(process.env.LOCALAPPDATA, 'zot', 'models-cache.json');
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
const list = Array.isArray(j) ? j : j.models || Object.values(j).flat();
for (const m of list.filter(Boolean)) {
  if (typeof m !== 'object') continue;
  const c = m.cost || m.pricing || {};
  console.log(`${String(m.provider || '').padEnd(14)} ${String(m.id || m.model).padEnd(28)} ctx ${String(m.context_window || m.contextWindow || '').padEnd(8)} in ${c.input ?? c.prompt ?? ''} out ${c.output ?? c.completion ?? ''} cacheRead ${c.cache_read ?? c.cacheRead ?? ''}`);
}
