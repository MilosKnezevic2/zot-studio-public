// Lead, read only: the SHAPE of the real auth.json (key names and value types only, never a value).
import fs from 'fs';
import path from 'path';
const j = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'zot', 'auth.json'), 'utf8'));
const shape = (v, d = 0) => {
  if (Array.isArray(v)) return `array(${v.length})`;
  if (v && typeof v === 'object') return d > 2 ? 'object' : '{ ' + Object.entries(v).map(([k, x]) => `${k}: ${shape(x, d + 1)}`).join(', ') + ' }';
  if (typeof v === 'string') return `string(${v.length})`;
  return typeof v;
};
for (const [k, v] of Object.entries(j)) console.log(k, '=>', shape(v));
