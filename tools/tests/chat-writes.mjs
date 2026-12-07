// Lead, read only: in one session, where zot wrote files (write/edit tool paths) and what bash/powershell commands
// created folders or files, to see where a site was really made.
import fs from 'node:fs';
import readline from 'node:readline';
const file = process.argv[2];
const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
const dirs = {}; let n = 0; const cmds = []; let cwd = '';
for await (const line of rl) {
  if (line.length > 4e6) continue;
  let o; try { o = JSON.parse(line); } catch { continue; }
  if (o.type === 'meta') { cwd = o.meta.cwd; console.log('cwd', cwd, 'model', o.meta.model); }
  if (o.type !== 'message' || o.message.role !== 'assistant') continue;
  for (const b of o.message.content || []) {
    if (!b || !b.name) continue;
    const a = b.arguments || {};
    if (b.name === 'write' || b.name === 'edit') { n++; const p = String(a.path || a.file_path || ''); const k = p.replace(/\\/g, '/').split('/').slice(0, 6).join('/'); dirs[k] = (dirs[k] || 0) + 1; }
    else if ((b.name === 'bash' || b.name === 'powershell') && cmds.length < 25) cmds.push(String(a.command || a.script || '').replace(/\s+/g, ' ').slice(0, 160));
  }
}
console.log('write/edit calls', n, JSON.stringify(dirs, null, 1));
console.log('first shell commands:'); for (const c of cmds) console.log('  ' + c);
