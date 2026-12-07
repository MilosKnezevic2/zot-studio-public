// After b3-b2-preview: did a "download" from a previewed page write a file anywhere? (It must not.)
// Only looks for the test's own marker file name. PASS/FAIL + SUMMARY.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
let n = 0, f = 0;
const ok = (label, cond, info) => { n++; if (!cond) f++; console.log((cond ? 'PASS ' : 'FAIL ') + label + (cond || !info ? '' : ' [' + info + ']')); };
const NAME = /^b3-dl-marker.*\.bin/i;
const places = [path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'Desktop'), os.tmpdir(), path.join(os.tmpdir(), 'zot-studio-test'), path.join(os.tmpdir(), 'zot-studio-test', 'app-b3-b2-preview'), path.join(os.tmpdir(), 'zot-studio-test', 'app-b3-d1-checker')];
for (const dir of places) {
  let hit = [];
  try { hit = fs.readdirSync(dir).filter((x) => NAME.test(x)); } catch { /* folder not there */ }
  ok('no downloaded file in ' + dir.replace(os.homedir(), '~'), hit.length === 0, hit.join(','));
}
console.log(`SUMMARY ${n - f}/${n} passed, ${f} failed`);
process.exit(f ? 1 : 0);
