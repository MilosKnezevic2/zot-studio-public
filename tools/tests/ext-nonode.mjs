// The zot extension as an installed Studio runs it on a PC without Node: the Studio executable in Node mode
// (ELECTRON_RUN_AS_NODE=1) runs electron/zot-ext/studio-ext.cjs from app.asar.unpacked. This test plays zot's side of
// the protocol (hello, hello_ack, events, intercept, tool call, shutdown) and Studio's bridge, with no node.exe on PATH.
// No tokens, no network (127.0.0.1 only), everything in %TEMP%. No window opens: in Node mode the exe is plain Node.
// Usage: node tools/tests/ext-nonode.mjs [path to Zot Studio.exe]   (default release\win-unpacked\Zot Studio.exe)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const EXE = path.resolve(process.argv[2] || path.join(here, '..', '..', 'release', 'win-unpacked', 'Zot Studio.exe'));
const SCRIPT = path.join(path.dirname(EXE), 'resources', 'app.asar.unpacked', 'electron', 'zot-ext', 'studio-ext.cjs');
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'extnn-'));

let pass = 0, total = 0; const failed = [];
const ok = (name, v, info) => { total++; if (v) { pass++; console.log('PASS ' + name); } else { failed.push(name); console.log('FAIL ' + name + (info ? ' [' + String(info).slice(0, 400) + ']' : '')); } };

ok('the installed app has the extension unpacked', fs.existsSync(SCRIPT), SCRIPT);
ok('the extension is not only inside app.asar', !/app\.asar[\\/]/.test(SCRIPT), SCRIPT);
if (!fs.existsSync(EXE) || !fs.existsSync(SCRIPT)) { console.log(`SUMMARY ${pass}/${total} passed`); process.exit(1); }

// Studio's bridge, as awareness.cjs answers it.
const TOKEN = 'b'.repeat(48), RUN = 'r'.repeat(24);
const asked = [];
const server = http.createServer((req, res) => {
  let body = ''; req.setEncoding('utf8');
  req.on('data', d => { body += d; });
  req.on('end', () => {
    let m = null; try { m = JSON.parse(body); } catch { /* bad */ }
    const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (!m || m.token !== TOKEN || m.run !== RUN) return send(403, { ok: false });
    asked.push(m);
    if (m.op === 'who') return send(200, { ok: true, by: 'the person or another program (not a Studio chat)', diff: '-old line\n+line changed by hand' });
    if (m.op === 'tool') return send(200, { ok: true, text: `TOPIC=${m.topic} from the test bridge` });
    if (m.op === 'wrote') return send(200, { ok: true });
    send(200, { ok: false, error: 'unknown request' });
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;

// A PATH without any folder that has node.exe: the computer of a colleague without Node.
const PATH = String(process.env.PATH || '').split(path.delimiter).filter(d => { try { return d && !fs.existsSync(path.join(d.replace(/^"|"$/g, ''), 'node.exe')); } catch { return true; } }).join(path.delimiter);
const env = { ...process.env, PATH, Path: PATH, ELECTRON_RUN_AS_NODE: '1', ZOT_STUDIO_URL: URL_, ZOT_STUDIO_TOKEN: TOKEN, ZOT_STUDIO_RUN: RUN };
delete env.NODE_OPTIONS;
const t0 = Date.now();
const p = spawn(EXE, [SCRIPT], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let stderr = '';
p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { stderr += d; });
const frames = [];
const waiters = [];
readline.createInterface({ input: p.stdout }).on('line', (l) => {
  let f; try { f = JSON.parse(l); } catch { f = { type: 'RAW', line: l }; }
  f._t = Date.now(); frames.push(f);
  for (const w of [...waiters]) if (w.fn(f)) { waiters.splice(waiters.indexOf(w), 1); w.res(f); }
});
const exited = new Promise(r => p.on('close', (code) => r(code)));
const next = (fn, ms = 15000) => { const hit = frames.find(fn); if (hit) return Promise.resolve(hit); return new Promise(res => { const w = { fn, res }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); res(null); } }, ms); }); };
const send = (o) => p.stdin.write(JSON.stringify(o) + '\n');

const hello = await next(f => f.type === 'hello', 20000);
ok('hello is the first frame', !!hello && frames[0] === hello, JSON.stringify(frames[0]) + ' ' + stderr);
console.log(`INFO start to hello: ${hello ? hello._t - t0 : 'none'} ms`);
ok('hello names zot-studio', hello && hello.name === 'zot-studio', JSON.stringify(hello));
send({ type: 'hello_ack', protocol_version: 1, cwd: ROOT, provider: 'anthropic', model: 'test' });
const reg = await next(f => f.type === 'register_tool');
ok('the studio tool is registered', reg && reg.name === 'studio' && reg.schema && reg.schema.properties.topic.enum.includes('view'), JSON.stringify(reg));
const sub = await next(f => f.type === 'subscribe');
ok('it subscribes to tool_call and tool_result and intercepts tool_call', sub && sub.events.includes('tool_result') && sub.intercept.includes('tool_call'), JSON.stringify(sub));
ok('ready', !!(await next(f => f.type === 'ready')));

// zot reads a file, the person changes it, zot wants to overwrite it: refused, with who and the diff.
const file = path.join(ROOT, 'notes.txt');
fs.writeFileSync(file, 'old line\n');
send({ type: 'event', event: 'tool_call', tool_id: 'r1', tool_name: 'read', tool_args: { path: 'notes.txt' }, cwd: ROOT });
send({ type: 'event', event: 'tool_result', tool_id: 'r1', tool_name: 'read', status: 'completed', cwd: ROOT });
await new Promise(r => setTimeout(r, 1800));
fs.writeFileSync(file, 'line changed by hand\n');
send({ type: 'event_intercept', id: 'i1', event: 'tool_call', tool_id: 'w1', tool_name: 'write', tool_args: { path: 'notes.txt', content: 'zot' } });
const i1 = await next(f => f.type === 'event_intercept_response' && f.id === 'i1');
ok('a write over the person\'s change is refused', i1 && i1.block === true, JSON.stringify(i1));
ok('the reason names who changed it and shows the diff', i1 && /the person or another program/.test(i1.reason) && /line changed by hand/.test(i1.reason), i1 && i1.reason);
ok('the bridge was asked with the run token', asked.some(m => m.op === 'who' && path.resolve(m.file) === file), JSON.stringify(asked));
// A new file and an unchanged file go through.
send({ type: 'event_intercept', id: 'i2', event: 'tool_call', tool_id: 'w2', tool_name: 'write', tool_args: { path: 'new.txt', content: 'x' } });
const i2 = await next(f => f.type === 'event_intercept_response' && f.id === 'i2');
ok('a new file is allowed', i2 && !i2.block, JSON.stringify(i2));
send({ type: 'event_intercept', id: 'i3', event: 'tool_call', tool_id: 'b1', tool_name: 'bash', tool_args: { command: 'dir' } });
const i3 = await next(f => f.type === 'event_intercept_response' && f.id === 'i3');
ok('other tools are allowed', i3 && !i3.block, JSON.stringify(i3));
// The studio tool reaches the bridge.
send({ type: 'tool_call', id: 't1', name: 'studio', args: { topic: 'view' } });
const t1 = await next(f => f.type === 'tool_result' && f.id === 't1');
ok('the studio tool answers from Studio', t1 && !t1.is_error && /TOPIC=view from the test bridge/.test(t1.content[0].text), JSON.stringify(t1));
// Shutdown within zot's 2 s.
const s0 = Date.now();
send({ type: 'shutdown' });
const ack = await next(f => f.type === 'shutdown_ack', 2000);
const code = await Promise.race([exited, new Promise(r => setTimeout(() => r('still running'), 3000))]);
ok('shutdown_ack and exit 0 within 2 s', !!ack && code === 0 && Date.now() - s0 < 2500, `ack=${!!ack} code=${code} ${Date.now() - s0} ms`);
ok('nothing written to stderr', !stderr.trim(), stderr);
if (code === 'still running') p.kill();

// Without Studio (bridge closed): zot is never blocked and the tool says Studio is not there.
server.close();
const p2 = spawn(EXE, [SCRIPT], { cwd: ROOT, env: { ...env, ZOT_STUDIO_URL: 'http://127.0.0.1:9/' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
const f2 = []; const rl2 = readline.createInterface({ input: p2.stdout }); rl2.on('line', l => { try { f2.push(JSON.parse(l)); } catch { /* raw */ } });
const w2 = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const h = f2.find(fn); if (h) return h; await new Promise(r => setTimeout(r, 50)); } return null; };
await w2(f => f.type === 'hello', 20000);
p2.stdin.write(JSON.stringify({ type: 'hello_ack', cwd: ROOT }) + '\n');
await w2(f => f.type === 'ready');
await new Promise(r => setTimeout(r, 1800)); // a change later than the task start (plus the 1.5 s slack)
fs.writeFileSync(file, 'changed again\n');
p2.stdin.write(JSON.stringify({ type: 'event_intercept', id: 'j1', event: 'tool_call', tool_name: 'edit', tool_args: { path: file } }) + '\n');
p2.stdin.write(JSON.stringify({ type: 'tool_call', id: 'j2', name: 'studio', args: { topic: 'overview' } }) + '\n');
const j1 = await w2(f => f.id === 'j1' && f.type === 'event_intercept_response', 8000);
const j2 = await w2(f => f.id === 'j2' && f.type === 'tool_result', 8000);
ok('Studio closed: the guard still refuses a changed file, naming "someone else"', j1 && j1.block === true && /someone else/.test(j1.reason), JSON.stringify(j1));
ok('Studio closed: the studio tool says Studio cannot be reached', j2 && j2.is_error && /could not be reached/.test(j2.content[0].text), JSON.stringify(j2));
p2.stdin.end();
const code2 = await Promise.race([new Promise(r => p2.on('close', r)), new Promise(r => setTimeout(() => r('still running'), 3000))]);
ok('stdin closed: the extension exits', code2 === 0, code2);
if (code2 === 'still running') p2.kill();

console.log(`SUMMARY ${pass}/${total} passed`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* left in temp */ }
process.exit(failed.length ? 1 : 0);
