// Prints the first comment lines of every b4 test file (they say how the test is started).
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')));
for (const f of fs.readdirSync(dir).filter(f => /^b4-.*\.js$/.test(f) && f !== 'b4-lib.js').sort()) {
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).slice(0, 8).filter(l => /^\s*\/\//.test(l) && !/^\/\/ ---$/.test(l.trim()));
  console.log('== ' + f); for (const l of lines.slice(0, 4)) console.log('   ' + l.trim().slice(0, 220));
}
