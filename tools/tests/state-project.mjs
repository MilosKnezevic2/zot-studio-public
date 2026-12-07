// Lead, read only: the TestStudio project entry in the real Studio state (dev config decides the quality goal text).
import fs from 'fs';
import path from 'path';
const f = path.join(process.env.APPDATA, 'Zot Studio', 'studio-state.json');
const s = JSON.parse(fs.readFileSync(f, 'utf8'));
for (const p of s.projects || []) if (/TestStudio/i.test(p.path)) console.log(JSON.stringify({ name: p.name, path: p.path, dev: p.dev }));
const set = s.settings || {};
console.log('quality settings:', JSON.stringify(Object.fromEntries(Object.entries(set).filter(([k]) => /quality|tools|run\./.test(k)))));
const m = (s.ui || {});
console.log('ui keys:', Object.keys(m).join(','));
