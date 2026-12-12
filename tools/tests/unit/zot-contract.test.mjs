// Contract tests: what Studio reads from zot, checked against output the REAL zot printed (recorded once per tested
// zot version with tools/tests/zot-record.mjs, private values replaced). When a new zot changes its format, record
// again and these tests say what Studio no longer understands. C06 keeps the scripted zot of the app tests honest.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..', '..');
const require = createRequire(import.meta.url);
const z = require(path.join(repo, 'electron', 'zot.cjs'));
const zcli = require(path.join(repo, 'electron', 'zot-cli.cjs'));
const store = require(path.join(repo, 'electron', 'services', 'store.cjs'));
const costs = require(path.join(repo, 'electron', 'services', 'costs.cjs'));

// The newest recorded zot version.
const FIX_ROOT = path.join(here, 'fixtures');
const dirs = fs.readdirSync(FIX_ROOT).filter(n => /^zot-\d+\.\d+\.\d+$/.test(n)).sort((a, b) => zcli.cmp(a.slice(4), b.slice(4)));
const FIX = path.join(FIX_ROOT, dirs[dirs.length - 1] || 'zot-missing');
const fixVersion = (() => { try { return fs.readFileSync(path.join(FIX, 'version.txt'), 'utf8').trim(); } catch { return 'no fixtures'; } })();
const STREAMS = ['stream-text.jsonl', 'stream-tools.jsonl'];
const lines = (f) => fs.readFileSync(path.join(FIX, f), 'utf8').split('\n').filter(Boolean);

let pass = 0, total = 0;
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
async function test(name, fn) {
  total++;
  try { await fn(); pass++; console.log(`PASS ${name} (fixtures: ${fixVersion})`); } catch (e) { console.log(`FAIL ${name} (fixtures: ${fixVersion}) [${e.message}]`); }
}

const realTypes = new Set();
await test('C01 every stream line is JSON with a string type', async () => {
  for (const f of STREAMS) {
    lines(f).forEach((l, i) => {
      let o;
      try { o = JSON.parse(l); } catch { throw new Error(`${f} line ${i + 1} is not JSON`); }
      ok(o && typeof o.type === 'string' && o.type, `${f} line ${i + 1} has no type`);
      realTypes.add(o.type);
    });
  }
  ok(realTypes.size > 0, 'no lines');
});

await test('C02 the types Studio needs are there and normalizeEvent reads every line', async () => {
  for (const t of ['assistant_message', 'usage', 'tool_call', 'tool_result']) ok(realTypes.has(t), `type ${t} missing`);
  let n = 0;
  for (const f of STREAMS) for (const l of lines(f)) {
    const ev = store.normalizeEvent(JSON.parse(l));
    ok(ev && typeof ev.type === 'string', `no type after normalizeEvent: ${l.slice(0, 80)}`);
    n++;
  }
  // The pieces the chat shows: answer text, the tool call with its arguments, the tool result text.
  const evs = lines('stream-tools.jsonl').map(l => store.normalizeEvent(JSON.parse(l)));
  const call = evs.find(e => e.type === 'tool_call');
  ok(call && typeof call.name === 'string' && call.args && typeof call.args === 'object', 'tool_call has no name or args');
  ok(evs.some(e => e.type === 'tool_result' && typeof e.text === 'string' && e.text.length > 0), 'tool_result has no text');
  ok(evs.some(e => e.type === 'assistant_message' && e.blocks.some(b => b.type === 'text' && b.text)), 'no assistant text');
  ok(n > 0, 'no events');
});

const SESSION = path.join(FIX, 'session.jsonl');
await test('C03 loadSession finds a user and an assistant message with text', async () => {
  const s = await z.loadSession(SESSION);
  const textOf = (m) => m.blocks.filter(b => b.type === 'text').map(b => b.text).join('');
  ok(s.messages.some(m => m.role === 'user' && textOf(m).trim()), 'no user message with text');
  ok(s.messages.some(m => m.role === 'assistant' && textOf(m).trim()), 'no assistant message with text');
  ok(s.messages.some(m => m.blocks.some(b => b.type === 'tool_call')), 'no tool call in the session');
});

await test('C04 indexSession gives the chat a title and a time', async () => {
  const e = await z.indexSession(SESSION);
  ok(e, 'indexSession returned nothing (no meta line?)');
  // zot writes no title of its own into a new session: the list shows the first prompt, as store.chatTitle does.
  const title = store.chatTitle(e);
  ok(typeof title === 'string' && title && title !== 'New chat', `title: ${title}`);
  ok(Number.isFinite(Date.parse(e.started)) && Number.isFinite(Date.parse(e.updated)), `times: ${e.started} / ${e.updated}`);
  ok(e.cwd === 'C:\\work\\project', `cwd: ${e.cwd}`);
});

await test('C05 the costs reader finds a cost above 0', async () => {
  const entry = await costs.fileEntry(SESSION);
  const sum = Object.values(entry.months || {}).reduce((s, m) => s + m.cost, 0);
  ok(sum > 0, `cost ${sum}`);
});

await test('C06 the scripted zot prints only event types the real zot prints', async () => {
  // A fresh machine (CI) has no test folder yet.
  fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'contract-'));
  fs.mkdirSync(path.join(tmp, 'home', 'sessions'), { recursive: true });
  const out = await new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(repo, 'tools', 'tests', 'fake-zot.cjs'), '--json', '--show-reasoning', '--session', path.join(tmp, 's.jsonl'), '--cwd', tmp],
      { cwd: tmp, env: { ...process.env, ZOT_HOME: path.join(tmp, 'home') }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let buf = '';
    p.stdout.on('data', d => { buf += d; });
    const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 30000);
    p.on('close', () => { clearTimeout(t); resolve(buf); });
    p.stdin.end('Say hello in one sentence.');
  });
  const fakeTypes = new Set(out.split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l).type));
  ok(fakeTypes.size > 3, `the scripted zot printed only ${[...fakeTypes].join(', ')}`);
  const extra = [...fakeTypes].filter(t => !realTypes.has(t));
  ok(!extra.length, `types the real zot does not print: ${extra.join(', ')}`);
  fs.rmSync(tmp, { recursive: true, force: true });
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed`);
process.exit(pass === total ? 0 : 1);
