// Lead, read only: which sites/apps Studio finds in a folder, and which one each given session worked on.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const dev = require('../../electron/services/devserver.cjs');
const root = process.argv[2];
console.log(JSON.stringify(dev.listAppsSync(root), null, 1));
const sessions = process.argv.slice(3);
if (sessions.length) {
  const store = require('../../electron/services/store.cjs');
  for (const s of sessions) console.log(s.split(/[\\/]/).pop(), '->', JSON.stringify(await store.guessApp(s, root)));
}
