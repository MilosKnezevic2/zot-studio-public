// Quick look (not a test): what does devserver.cjs say about every fixture project?
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dev = require('../../../electron/services/devserver.cjs');
const root = path.join(os.tmpdir(), 'zot-studio-test', 'b3-projects');
const names = ['vite-react', 'next-app', 'astro-site', 'static30', 'compound', 'mono-a', 'mono-b', 'nomodules', 'odd-diffport', 'odd-https', 'craft', 'fixme'];
for (const n of names) {
  const d = await dev.detect({ cwd: path.join(root, n) });
  const plan = dev.buildCommand({ cwd: path.join(root, n), port: 4810, lan: true });
  console.log(n.padEnd(13), JSON.stringify({ found: d.found, cmd: d.cmd, fw: d.framework, port: d.defaultPort, sub: d.subdir, nm: d.hasNodeModules, reason: d.reason }), '\n   plan:', plan.ok ? plan.display + '  [' + path.basename(plan.file || 'static') + ' ' + (plan.args || []).join(' ') + ']' : 'REFUSED ' + plan.error);
}
