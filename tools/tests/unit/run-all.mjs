// Runs every backend test file one after another and prints one summary line per file.
// Usage: node tools/tests/unit/run-all.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = ['git.test.mjs', 'devserver.test.mjs', 'zotcfg.test.mjs', 'store.test.mjs', 'updates.test.mjs', 'costs.test.mjs', 'checks.test.mjs', 'git-secrets.test.mjs', 'awareness.test.mjs', 'tasks.test.mjs', 'public-sync.test.mjs'].filter(f => fs.existsSync(path.join(here, f)));
let bad = 0;
for (const f of files) {
  const out = await new Promise(resolve => {
    let buf = '';
    const p = spawn(process.execPath, [path.join(here, f)], { windowsHide: true });
    p.stdout.on('data', d => { buf += d; });
    p.stderr.on('data', d => { buf += d; });
    p.on('close', code => resolve({ code, buf }));
    p.on('error', e => resolve({ code: 1, buf: String(e) }));
  });
  const lines = out.buf.split(/\r?\n/);
  const summary = lines.filter(l => l.startsWith('SUMMARY')).pop() || 'no summary';
  for (const l of lines) if (l.startsWith('FAIL')) console.log('  ' + l);
  console.log(`${out.code === 0 ? 'OK  ' : 'BAD '} ${f}  ${summary}`);
  if (out.code !== 0) bad++;
}
console.log(bad ? `${bad} test file(s) failed` : 'All backend tests passed');
process.exit(bad ? 1 : 0);
