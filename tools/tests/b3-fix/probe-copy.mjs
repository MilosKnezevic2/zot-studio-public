// Quick look (not a test): does the scripted zot's [b3copy] really change the file, and what happens to its times?
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(os.tmpdir(), 'zot-studio-test', 'b3-projects', 'vite-react');
const f = path.join(dir, 'src', 'Message.jsx');
const show = (label) => { const s = fs.statSync(f); console.log(label, (fs.readFileSync(f, 'utf8').match(/message:\w+/) || [])[0], 'mtime', s.mtimeMs, 'atime', s.atimeMs, 'size', s.size); };
show('before      ');
for (const [from, n] of [['b3/Message.new.txt', 1], ['b3/Message.orig.txt', 2]]) {
  const ses = path.join(os.tmpdir(), 'zot-studio-test', 'b3-probe-session-' + n + '.jsonl');
  try { fs.unlinkSync(ses); } catch { /* none */ }
  const r = spawnSync(process.execPath, [path.join(here, '..', 'fake-zot.cjs'), '--json', '--cwd', dir, '--session', ses], { input: `go [b3copy ${from} src/Message.jsx]`, encoding: 'utf8', windowsHide: true });
  console.log('exit', r.status, 'deltas:', (r.stdout.match(/"delta":"[^"]*cop[^"]*"/g) || []).join(' '), r.stderr.slice(0, 200));
  show('after copy ' + n);
}
for (const n of ['b3/Message.new.txt', 'b3/Message.orig.txt']) console.log(n, fs.statSync(path.join(dir, n)).mtimeMs);
