// Removes leftover b2 unit-suite folders (%TEMP%\zot-studio-test\b2-unit-*) that are no longer in use. Only that
// pattern, only inside the test area. Start it hidden through b2-run.mjs; it may take minutes for 500 000 files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(fs.realpathSync.native(os.tmpdir()), 'zot-studio-test');
const keep = new Set(process.argv.slice(2));
for (const name of fs.readdirSync(root)) {
  if (!/^b2-unit-[a-z0-9]{8}$/.test(name) || keep.has(name)) continue;
  const d = path.join(root, name);
  const t0 = Date.now();
  try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { console.log('could not remove ' + d + ': ' + e.message); }
  console.log((fs.existsSync(d) ? 'STILL THERE ' : 'removed ') + d + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s');
}
