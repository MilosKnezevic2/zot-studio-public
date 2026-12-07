// Builds one awareness block against the real Studio state (read-only) and prints it with timings.
// Usage: node tools/tests/awareness-probe.mjs [cwd]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../../electron/services/awareness.cjs');
const z = require('../../electron/zot.cjs');
const stateFile = path.join(process.env.APPDATA, 'Zot Studio', 'studio-state.json');
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const handlers = {};
A.register((ch, fn) => { handlers[ch] = fn; }, {
  testing: true, state: () => state, log: (...a) => console.error('LOG', ...a),
  settings: { get: (_k, fb) => fb }, paths: { zotHome: z.zotHome(), home: os.homedir() },
});
const cwd = process.argv[2] || state.projects[0].path;
A.syncWatchers();
// Touch a file in the temp folder of a project-like place to see events flow: write then delete in TestStudio.
const probeDir = path.join(os.homedir(), 'Desktop', 'TestStudio');
await new Promise(r => setTimeout(r, 500));
if (fs.existsSync(probeDir)) { fs.writeFileSync(path.join(probeDir, 'awareness-probe.txt'), 'x'); }
await new Promise(r => setTimeout(r, 800));
let t = Date.now();
const a = await A.build({ cwd, chatKey: 'new:probe', sessionPath: null, runs: [] });
console.log(`--- first build ${Date.now() - t} ms, ${a.length} chars`);
t = Date.now();
const b = await A.build({ cwd, chatKey: 'new:probe', sessionPath: null, runs: [] });
console.log(`--- second build ${Date.now() - t} ms, ${b.length} chars`);
console.log(b);
if (fs.existsSync(path.join(probeDir, 'awareness-probe.txt'))) fs.unlinkSync(path.join(probeDir, 'awareness-probe.txt'));
console.log('unsafe C:\\Windows\\System32 =', A.unsafeToWatch('C:\\Windows\\System32'), ' unsafe C:\\ =', A.unsafeToWatch('C:\\'), ' unsafe home =', A.unsafeToWatch(os.homedir()), ' unsafe TestStudio =', A.unsafeToWatch(probeDir));
A.dispose();
process.exit(0);
