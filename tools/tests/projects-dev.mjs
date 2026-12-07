// Lead, read only: list Studio projects and their dev setting from the installed app's state file.
import fs from 'fs';
import path from 'path';
const s = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'Zot Studio', 'studio-state.json'), 'utf8'));
const list = s.projects || (s.data && s.data.projects) || [];
console.log('top keys', Object.keys(s).join(','));
for (const p of list) console.log(p.name, '|', p.path, '| dev:', JSON.stringify(p.dev), '| devOff:', p.devOff);
