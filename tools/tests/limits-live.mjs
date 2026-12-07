// Lead, read only: the real cfg:limits result for this computer's zot sign-ins (no tokens printed: the function never returns them).
import { createRequire } from 'module';
import path from 'path';
const require = createRequire(import.meta.url);
const z = require('../../electron/services/zotcfg.cjs');
const r = await z.limits({ refresh: true }, { home: path.join(process.env.LOCALAPPDATA, 'zot') });
console.log(JSON.stringify(r, null, 1));
