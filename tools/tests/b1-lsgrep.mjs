// Looks for a text inside the Local Storage files of ONE b1 test profile (only %TEMP%\zot-studio-test\app-b1-*).
// Usage: node tools\tests\b1-lsgrep.mjs <profile e.g. b1-kill> <text>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const [prof, ...rest] = process.argv.slice(2);
const needle = rest.join(' ');
if (!/^b1-[a-z0-9-]+$/.test(prof || '') || !needle) { console.log('usage: b1-lsgrep.mjs b1-<profile> <text>'); process.exit(2); }
const dir = path.join(os.tmpdir(), 'zot-studio-test', 'app-' + prof, 'Local Storage', 'leveldb');
let files = [];
try { files = fs.readdirSync(dir); } catch (e) { console.log('no local storage folder:', e.message); process.exit(1); }
const n8 = Buffer.from(needle, 'utf8'), n16 = Buffer.from(needle, 'utf16le'), n1 = Buffer.from(needle, 'latin1');
for (const f of files) {
  const b = fs.readFileSync(path.join(dir, f));
  console.log(f.padEnd(24), String(b.length).padStart(8), b.includes(n8) || b.includes(n16) || b.includes(n1) ? 'FOUND' : '-');
}
