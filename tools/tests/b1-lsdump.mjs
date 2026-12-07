// Prints the readable text around a key in the Local Storage files of ONE b1 test profile.
// Usage: node tools\tests\b1-lsdump.mjs <profile e.g. b1-runs> <part of a key>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const [prof, needle] = process.argv.slice(2);
if (!/^b1-[a-z0-9-]+$/.test(prof || '') || !needle) { console.log('usage: b1-lsdump.mjs b1-<profile> <key part>'); process.exit(2); }
const dir = path.join(os.tmpdir(), 'zot-studio-test', 'app-' + prof, 'Local Storage', 'leveldb');
for (const f of fs.readdirSync(dir)) {
  const b = fs.readFileSync(path.join(dir, f));
  const s = b.toString('latin1');
  let i = s.indexOf(needle);
  while (i >= 0) {
    const chunk = b.subarray(Math.max(0, i - 20), Math.min(b.length, i + 260)).toString('utf8').replace(/[\x00-\x08\x0b-\x1f]/g, '.');
    console.log(f, '@', i, ':', chunk);
    i = s.indexOf(needle, i + needle.length);
  }
}
