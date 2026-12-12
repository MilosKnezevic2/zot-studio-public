// Records what the REAL zot prints (spends tokens, a few cents with a cheap model), so the contract tests in
// tools/tests/unit/zot-contract.test.mjs can pin the format Studio reads. Run it once per tested zot version.
// The way the other live scripts do it (tasks-live.mjs): the project and the session file live in
// %TEMP%\zot-studio-test\record, zot's home is only read for the sign-in, nothing of it is copied or written by us.
// Two runs with --json --show-reasoning into one session: a text-only answer, then one that reads and writes a file.
// The temp path, the home path, the user name and the machine name are replaced by placeholders before anything is
// written to tools/tests/unit/fixtures/zot-<version>/; the script fails if any of them is still there, if a line
// matches tools/public-denylist.txt, or if a line looks like a secret.
// Usage: node tools/tests/zot-record.mjs [model]   (default claude-haiku-4-5)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const zcli = require('../../electron/zot-cli.cjs');
const z = require('../../electron/zot.cjs');
const { scan, readDenylist } = await import(pathToFileURL(path.join(repo, 'tools', 'public-sync.mjs')).href);

const MODEL = process.argv[2] || 'claude-haiku-4-5';
const ROOT = path.join(os.tmpdir(), 'zot-studio-test', 'record');
const PROJECT = path.join(ROOT, 'project');
const SESSION = path.join(ROOT, 'session.jsonl');
const RUN_MS = 180000;
const fail = (why) => { console.log('RECORD FAILED: ' + why); process.exit(1); };

fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
fs.mkdirSync(PROJECT, { recursive: true });
fs.writeFileSync(path.join(PROJECT, 'notes.txt'), 'hello from the fixture\nsecond line\n');

zcli.configure({ testing: false, savedPath: () => '' });
const exe = zcli.resolve();

// zot's home: top-level names with mtime and size only (never contents), to show that nothing there changed.
function homeListing() {
  const home = z.zotHome();
  const out = {};
  for (const e of fs.readdirSync(home, { withFileTypes: true })) {
    try { const st = fs.statSync(path.join(home, e.name)); out[e.name] = `${e.isDirectory() ? 'dir' : 'file'} ${st.size} ${Math.round(st.mtimeMs)}`; } catch { out[e.name] = 'unreadable'; }
  }
  return out;
}

function runZot(prompt) {
  return new Promise((resolve) => {
    const args = ['--json', '--show-reasoning', '--session', SESSION, '--no-mcp', '--no-skill', '--model', MODEL, '--cwd', PROJECT];
    const p = spawn(exe, args, { cwd: PROJECT, env: { ...process.env, NO_COLOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '';
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err = (err + d).slice(-8000); });
    const t0 = Date.now();
    const timer = setTimeout(() => { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } }, RUN_MS);
    p.on('error', e => { err += String(e); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, out, err, ms: Date.now() - t0 }); });
    p.stdin.end(prompt);
  });
}

const events = (text) => text.split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } });
const costOf = (evs) => evs.filter(e => e && e.type === 'usage' && !e.auxiliary)
  .reduce((s, e) => s + (typeof e.cost_usd === 'number' ? e.cost_usd : (e.usage && typeof e.usage.cost_usd === 'number' ? e.usage.cost_usd : 0)), 0);

// Every original in the spellings it can have inside the files: as is, with forward slashes, JSON-escaped.
function forms(p) {
  const s = String(p);
  return [...new Set([s, s.replace(/\\/g, '/'), s.replace(/\\/g, '\\\\')])];
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function placeholders() {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
  const pairs = [];
  for (const [orig, ph] of [[PROJECT, 'C:\\work\\project'], [real(PROJECT), 'C:\\work\\project'], [ROOT, 'C:\\work'], [real(ROOT), 'C:\\work'],
    [os.tmpdir(), 'C:\\work\\temp'], [real(os.tmpdir()), 'C:\\work\\temp'], [os.homedir(), 'C:\\Users\\user']]) {
    const a = forms(orig), b = forms(ph);
    a.forEach((f, i) => pairs.push([f, b[Math.min(i, b.length - 1)]]));
  }
  pairs.sort((x, y) => y[0].length - x[0].length);
  for (const name of [os.userInfo().username, os.hostname()]) if (name && name.length >= 3) pairs.push([name, 'user']);
  return pairs;
}
function clean(text, pairs) {
  let t = text;
  for (const [orig, ph] of pairs) t = t.replace(new RegExp(esc(orig), 'gi'), ph.replace(/\$/g, '$$$$'));
  return t;
}

(async () => {
  console.log(`zot: ${exe === 'zot' ? 'zot (from PATH)' : path.basename(exe)}  model: ${MODEL}`);
  const ver = await zcli.version(true);
  if (!ver.found || !/^\d+\.\d+\.\d+/.test(ver.version)) fail('zot --version did not answer like zot');
  console.log(`zot version: ${ver.version}`);
  const before = homeListing();

  const r1 = await runZot('Answer in one short sentence: what colour is a clear daytime sky? Do not use any tools.');
  const e1 = events(r1.out);
  console.log(`run 1 (text): exit ${r1.code}, ${(r1.ms / 1000).toFixed(1)} s, ${e1.length} lines, cost $${costOf(e1).toFixed(4)}`);
  const r2 = await runZot('Use the read tool to read notes.txt, then use the write tool to create summary.txt containing only the first line of notes.txt in upper case. Then reply with the single word done.');
  const e2 = events(r2.out);
  console.log(`run 2 (tools): exit ${r2.code}, ${(r2.ms / 1000).toFixed(1)} s, ${e2.length} lines, cost $${costOf(e2).toFixed(4)}`);
  console.log(`total cost: $${(costOf(e1) + costOf(e2)).toFixed(4)}`);

  const after = homeListing();
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]);
  console.log(`zot home: ${Object.keys(before).length} top-level entries before, ${Object.keys(after).length} after; changed: ${changed.length ? changed.map(k => `${k} (${before[k] ? 'was ' + before[k].split(' ')[0] : 'new'}${after[k] ? '' : ', removed'})`).join(', ') : 'none'}`);

  const tail = (r) => r.err.split(/\r?\n/).filter(Boolean).slice(-3).join(' | ').slice(0, 300);
  if (r1.code !== 0 || r2.code !== 0) fail(`a zot run did not end cleanly (exit ${r1.code} / ${r2.code}); stderr: ${clean(tail(r1.code ? r1 : r2), placeholders())}`);
  const types = (evs) => new Set(evs.filter(Boolean).map(e => e.type));
  if (!types(e1).has('assistant_message')) fail('run 1 printed no assistant_message');
  if (!types(e2).has('tool_call') || !types(e2).has('tool_result')) fail('run 2 used no tool');
  if (!fs.existsSync(SESSION)) fail('zot wrote no session file at the --session path');
  console.log(`event types: ${[...new Set([...types(e1), ...types(e2)])].sort().join(', ')}`);
  const wrote = fs.existsSync(path.join(PROJECT, 'summary.txt')) ? fs.readFileSync(path.join(PROJECT, 'summary.txt'), 'utf8').trim() : '(missing)';
  console.log(`summary.txt: ${wrote}`);

  const pairs = placeholders();
  const files = {
    'stream-text.jsonl': r1.out, 'stream-tools.jsonl': r2.out,
    'session.jsonl': fs.readFileSync(SESSION, 'utf8'), 'version.txt': ver.raw + '\n',
  };
  const stage = path.join(ROOT, 'fixtures');
  fs.mkdirSync(stage, { recursive: true });
  const originals = pairs.map(p => p[0].toLowerCase());
  for (const [name, text] of Object.entries(files)) {
    const out = clean(text.replace(/\r\n/g, '\n'), pairs);
    const low = out.toLowerCase();
    const left = originals.filter(o => low.includes(o));
    if (left.length) fail(`${name} still holds ${left.length} private value(s) after the placeholders`);
    if (name.endsWith('.jsonl')) out.split('\n').filter(Boolean).forEach((l, i) => { try { JSON.parse(l); } catch { fail(`${name} line ${i + 1} is no longer JSON after the placeholders`); } });
    fs.writeFileSync(path.join(stage, name), out);
  }
  // The denylist holds real names: a hit is reported by file and line only, never with the matching entry.
  const hits = scan(stage, readDenylist(path.join(repo, 'tools', 'public-denylist.txt')));
  if (hits.length) fail(`${hits.length} line(s) match the denylist or look like a secret: ${hits.map(h => h.split(': ')[0]).join(', ')}`);
  const dest = path.join(repo, 'tools', 'tests', 'unit', 'fixtures', 'zot-' + ver.version.match(/^\d+\.\d+\.\d+/)[0]);
  fs.mkdirSync(dest, { recursive: true });
  for (const name of Object.keys(files)) fs.copyFileSync(path.join(stage, name), path.join(dest, name));
  console.log(`fixtures written: ${path.relative(repo, dest)} (${Object.keys(files).join(', ')})`);
})().catch(e => fail(String(e && e.message || e)));
