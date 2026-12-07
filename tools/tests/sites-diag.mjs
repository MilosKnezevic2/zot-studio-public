// Lead, read only: why does the installed Studio not find the site of a chat? Prints the installed build date,
// what Studio saved per chat (app, appPicked), the sites the folder holds today, and what the files each recent
// chat wrote say. Nothing is written.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const asar = path.join(process.env.LOCALAPPDATA, 'Programs', 'Zot Studio', 'resources', 'app.asar');
try { console.log('installed app.asar', fs.statSync(asar).mtime.toISOString()); } catch { console.log('installed app.asar not found'); }
const st = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'Zot Studio', 'studio-state.json'), 'utf8'));
const dev = require('../../electron/services/devserver.cjs');
const store = require('../../electron/services/store.cjs');
const sessRoot = path.join(process.env.LOCALAPPDATA, 'zot', 'sessions');
const files = [];
for (const d of fs.readdirSync(sessRoot)) { const dir = path.join(sessRoot, d); if (!fs.statSync(dir).isDirectory()) continue; for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) files.push(path.join(dir, f)); }
const cwdOf = (f) => { try { const l = fs.readFileSync(f, 'utf8').split('\n', 1)[0]; return JSON.parse(l).meta.cwd; } catch { return null; } };
const lc = (p) => String(p || '').toLowerCase().replace(/[\\/]+$/, '');
for (const p of st.projects.filter(p => !p.archived)) {
  const list = dev.listAppsSync(p.path);
  const chats = files.filter(f => { const c = cwdOf(f); return c && (lc(c) === lc(p.path) || lc(c).startsWith(lc(p.path) + '\\')); })
    .map(f => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, 8);
  if (!chats.length) continue;
  console.log(`\n=== ${p.name}  ${p.path}`);
  console.log('    sites now:', list.ok ? list.apps.map(a => a.sub || '(project folder)').join(', ') : list.error);
  console.log('    apps settings:', JSON.stringify(p.apps || {}));
  for (const { f, t } of chats) {
    const m = st.chatMeta[f] || {};
    const g = await store.guessApp(f, p.path);
    console.log(`    ${new Date(t).toISOString().slice(0, 16)} ${path.basename(f).padEnd(34)} saved app=${JSON.stringify(m.app)} picked=${!!m.appPicked}  files say=${JSON.stringify(g)}  title=${JSON.stringify((m.title || '').slice(0, 40))}`);
  }
}
