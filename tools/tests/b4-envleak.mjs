// Shows why the old zotcfg2 "models: 500 entries" FAIL happened: the scripted zot inherits FAKE_ZOT_MODELS_FAIL
// from the console. Runs zotcfg.models() in a temp sandbox with and without that variable. Touches nothing real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const cfg = require(path.join(here, '..', '..', 'electron', 'services', 'zotcfg.cjs'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'b4-envleak-'));
const mk = (n) => { const home = path.join(root, n); fs.mkdirSync(home, { recursive: true }); return { home, userHome: root, userData: root, env: {}, testing: true, zotPath: process.execPath, zotPrefixArgs: [path.join(here, 'fake-zot.cjs')] }; };
process.env.FAKE_ZOT_MODELS = '500';
process.env.FAKE_ZOT_MODELS_FAIL = '2'; // what a console that had called b4-c-models.env.bat carries
const a = await cfg.models({ refresh: true }, mk('a'));
console.log('with FAKE_ZOT_MODELS_FAIL inherited:', a.ok ? `${a.models.length} models` : a.error);
delete process.env.FAKE_ZOT_MODELS_FAIL;
const b = await cfg.models({ refresh: true }, mk('b'));
console.log('without it:', b.ok ? `${b.models.length} models` : b.error);
fs.rmSync(root, { recursive: true, force: true });
