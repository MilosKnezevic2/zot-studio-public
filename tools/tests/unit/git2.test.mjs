// b2 QA suite for electron/services/git.cjs and github.cjs: team work against local bare remotes.
// Run: node tools\tests\unit\git2.test.mjs [--only text] [--jobs n] [--parts a+b+c+f+g+h+i]
// (use + between parts: cmd.exe splits arguments at commas)
// Plain node. Never opens a window or a console, never touches the network, GitHub or the person's git config.
import { main } from './git2-lib.mjs';

const argv = process.argv.slice(2);
const i = argv.indexOf('--parts');
const parts = (i >= 0 ? argv[i + 1] : 'a+b+c+f+g+h+i').split(/[+,]/).filter(Boolean);
for (const p of parts) await import('./git2-' + p + '.mjs');
await main();
