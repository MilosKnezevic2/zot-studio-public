// Lead, read only: lists the skills zot would discover, through Studio's own backend function (the real ZOT_HOME).
import { createRequire } from 'module';
import path from 'path';
import os from 'os';
const require = createRequire(import.meta.url);
const z = require('../../electron/services/zotcfg.cjs');
const home = path.join(process.env.LOCALAPPDATA, 'zot');
const r = await z.skills({}, { home, userHome: os.homedir() });
if (!r.ok) { console.log('error', r.error); process.exit(1); }
for (const s of r.skills) console.log(`${s.enabled ? 'on ' : 'off'} ${s.scope.padEnd(8)} ${s.flavour.padEnd(7)} ${s.name.padEnd(20)} ${s.path}${s.shadowedBy ? ' (shadowed)' : ''}`);
