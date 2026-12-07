// Manual probe: how long does the real port listing take, and are any test leftovers around?
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
const require = createRequire(import.meta.url);
const dev = require('../../../../electron/services/devserver.cjs');
const t0 = Date.now();
const r = await dev.ports({ fresh: true });
console.log('ports:', r.ports.length, 'partial:', !!r.partial, 'ms:', Date.now() - t0);
console.log('named:', r.ports.filter((p) => p.name).length, 'sample:', JSON.stringify(r.ports.slice(0, 4)));
console.log('lanIp:', JSON.stringify(await dev.lanIp()));
console.log('leftover temp dirs:', fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('zot-devserver-test-')).length);
