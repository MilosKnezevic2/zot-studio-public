// Probe: zot files in awkward states (unreadable, a folder, huge, a junction to elsewhere, UTF-16, a duplicate key,
// a NaN-like value) through every writer. Prints, per case, whether the file is byte-identical afterwards and what
// the call answered. Temp folder only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const cfg = require(path.join(here, '..', '..', 'electron', 'services', 'zotcfg.cjs'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'b4-cfg-'));
const sha = (f) => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 10); } catch (e) { return e.code; } };
let n = 0;
const mk = () => { const home = path.join(root, `h${++n}`); fs.mkdirSync(home, { recursive: true }); return { home, userHome: root, userData: path.join(root, `u${n}`), testing: true, env: {}, settings: { get: (k, d) => d, set() {} } }; };
const user = os.userInfo().username;
const cases = [
  ['UTF-16 LE with BOM', (f) => fs.writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{"provider":"anthropic","x":1}', 'utf16le')]))],
  ['duplicate key', (f) => fs.writeFileSync(f, '{"model":"a","model":"b","keep":1}')],
  ['comment (JSONC)', (f) => fs.writeFileSync(f, '{\n  // my note\n  "keep": 1\n}\n')],
  ['trailing comma', (f) => fs.writeFileSync(f, '{"keep":1,}')],
  ['huge number', (f) => fs.writeFileSync(f, '{"keep":12345678901234567890123,"f":1.0000000000000001}')],
  ['big file 20 MB', (f) => fs.writeFileSync(f, JSON.stringify({ keep: 'x'.repeat(20 * 1024 * 1024) }))],
  ['read denied', (f) => { fs.writeFileSync(f, '{"keep":1}'); execFileSync('icacls', [f, '/deny', `${user}:(R)`], { windowsHide: true, stdio: 'ignore' }); }],
  ['is a folder', (f) => fs.mkdirSync(f)],
  ['NUL bytes inside', (f) => fs.writeFileSync(f, '{"keep":"a\u0000b"}')],
  ['lone surrogate escape', (f) => fs.writeFileSync(f, '{"keep":"\\ud800"}')],
];
for (const [label, prep] of cases) {
  const o = mk();
  const f = path.join(o.home, 'config.json');
  prep(f);
  const before = sha(f);
  const r = await cfg.setConfig({ patch: { show_reasoning: true } }, o);
  const after = sha(f);
  let keep = '';
  try { const j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); keep = JSON.stringify({ keep: typeof j.keep === 'string' ? j.keep.length + ' chars' : j.keep, model: j.model, x: j.x, f: j.f }); } catch (e) { keep = e.code || 'not json'; }
  const files = fs.readdirSync(o.home).filter(x => x !== 'config.json');
  console.log(`${label.padEnd(24)} ok=${String(r.ok).padEnd(5)} ${before === after ? 'UNCHANGED' : 'rewritten'} keep=${keep} extra=[${files}] ${r.ok ? '' : String(r.error).replace(o.home, '<home>').slice(0, 110)}`);
  if (label === 'read denied') try { execFileSync('icacls', [f, '/remove:d', user], { windowsHide: true, stdio: 'ignore' }); } catch { /* ignore */ }
}
fs.rmSync(root, { recursive: true, force: true });
