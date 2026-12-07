// b3: devserver.cjs against REAL projects (Vite, Next.js, Astro, concurrently, monorepo, odd servers).
//   node tools\tests\unit\b3-devserver.test.mjs [--only <substring>] [--slow]
// Needs the fixtures: node tools\tests\b3-fix\mkfix.mjs (+ npm install, see tools\tests\b3-fix\install.bat).
// Ports 4800-4829 only. Prints PASS/FAIL lines and "SUMMARY x/y passed".
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const dev = require(path.join(here, '..', '..', '..', 'electron', 'services', 'devserver.cjs'));
const ROOT = path.join(os.tmpdir(), 'zot-studio-test', 'b3-projects');
const P = (n) => path.join(ROOT, n);
const only = process.argv.includes('--only') ? String(process.argv[process.argv.indexOf('--only') + 1] || '').toLowerCase() : '';
const slow = process.argv.includes('--slow');

const events = [];
dev.setContext({ emit: (channel, payload) => events.push({ channel, payload, at: Date.now() }) });
process.env.B3_API_TOKEN = 'b3-secret-value-0123456789';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (a !== b) throw new Error((m || 'not equal') + ': got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b)); };
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function until(fn, ms = 8000, step = 100) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }
async function get(url, opts) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...(opts || {}) });
    return { status: res.status, text: await res.text() };
  } catch (e) { return { status: 0, text: '', error: String(e.cause && e.cause.code || e.message) }; }
}
function getTls(url) {
  return new Promise((resolve) => {
    const req = https.get(url, { rejectUnauthorized: false, timeout: 5000 }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ status: res.statusCode, text: t })); });
    req.on('error', (e) => resolve({ status: 0, text: '', error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, text: '', error: 'timeout' }); });
  });
}
const listenOn = (port, host) => new Promise((resolve) => { const s = net.createServer(); s.once('error', (e) => resolve({ error: e.code })); s.listen({ port, host, exclusive: true }, () => resolve({ srv: s })); });
// Safe for a holder that could not be opened (port taken by someone else): nothing to close then.
const closeSrv = (s) => new Promise((r) => { if (!s) { r(); return; } try { s.close(() => r()); } catch { r(); } });
const free = (port) => dev.isPortFree(port);
const ready = (id, ms = 30000) => until(async () => { const s = await dev.status({ id }); return s.ready ? s : (!s.running ? s : null); }, ms, 150);

// Other testers' apps sometimes take ports of this range in the middle of a run (b5-kill.js picks 4795-4834). When a
// test fails ONLY because Studio correctly refused such a port ("Port N is already used by X (pid P)") and P is not
// one of this test's fixture servers, the test is reported as SKIP naming the owner, not as a Studio failure.
const cmdOf = (pid) => new Promise((r) => {
  try {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { windowsHide: true });
    let s = '';
    ps.stdout.on('data', (d) => { s += d; });
    ps.on('close', () => r(s.trim()));
    setTimeout(() => { try { ps.kill(); } catch { /* gone */ } r(s.trim()); }, 8000);
  } catch { r(''); }
});
async function foreignPortTaken(message) {
  const m = /Port (\d+) is already used by ([^\s(]+) \(pid (\d+)\)/.exec(String(message || ''));
  if (!m || +m[3] === process.pid) return null;
  const cmd = await cmdOf(+m[3]);
  if (/b3-projects|b3-fix/i.test(cmd)) return null;
  return `port ${m[1]} was taken by another program during the run: ${m[2]} pid ${m[3]} ${cmd.slice(0, 80)}`;
}
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ------------------------------------------------------------------ detection

test('detect: every project type gets the right command and framework', async () => {
  const want = {
    'vite-react': ['npm run dev', 'vite', 5173], 'next-app': ['npm run dev', 'next', 3000], 'astro-site': ['npm run dev', 'astro', 4321],
    static30: ['Built-in static server', 'static', 8080], compound: ['npm run dev', 'unknown', 3000], nomodules: ['npm run dev', 'vite', 5173],
  };
  for (const [n, [cmd, fw, port]] of Object.entries(want)) {
    const d = await dev.detect({ cwd: P(n) });
    eq(d.found, true, n + ' found'); eq(d.cmd, cmd, n + ' cmd'); eq(d.framework, fw, n + ' framework'); eq(d.defaultPort, port, n + ' port');
  }
  eq((await dev.detect({ cwd: P('nomodules') })).hasNodeModules, false, 'nomodules');
  eq((await dev.detect({ cwd: P('vite-react') })).hasNodeModules, true, 'vite modules');
});

test('detect: a found static site carries no "nothing was found" reason', async () => {
  const d = await dev.detect({ cwd: P('static30') });
  eq(d.found, true);
  assert(!d.reason, 'reason on a found project: ' + d.reason);
});

test('detect: monorepo with the app in apps\\web, no package.json at the root', async () => {
  const d = await dev.detect({ cwd: P('mono-a') });
  eq(d.found, true); eq(d.subdir, 'apps/web'); eq(d.cmd, 'npm run dev');
});

test('detect: monorepo whose root package.json only lists workspaces (the usual shape)', async () => {
  const d = await dev.detect({ cwd: P('mono-b') });
  eq(d.found, true, 'found (reason: ' + d.reason + ')'); eq(d.subdir, 'apps/web'); eq(d.cmd, 'npm run dev');
});

test('detect: a root package.json WITH a dev script still wins over apps\\web', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'b3-tmp-'));
  try {
    fs.mkdirSync(path.join(dir, 'apps', 'web'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'turbo dev' } }));
    fs.writeFileSync(path.join(dir, 'apps', 'web', 'package.json'), JSON.stringify({ scripts: { dev: 'next dev' }, dependencies: { next: '15' } }));
    const d = await dev.detect({ cwd: dir });
    eq(d.found, true); eq(d.subdir, undefined); eq(d.scriptText, 'turbo dev');
    // a broken root package.json is reported, not silently skipped
    fs.writeFileSync(path.join(dir, 'package.json'), '{ not json');
    const b = await dev.detect({ cwd: dir });
    eq(b.found, false); eq(b.invalidPackageJson, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('command: each framework gets its own port and host flags; compound scripts get none', async () => {
  const line = (n, lan) => { const p = dev.buildCommand({ cwd: P(n), port: 4810, lan }); assert(p.ok, n + ': ' + p.error); return p.display; };
  eq(line('vite-react', false), 'npm run dev -- --port 4810 --strictPort');
  eq(line('vite-react', true), 'npm run dev -- --port 4810 --strictPort --host 0.0.0.0');
  eq(line('next-app', true), 'npm run dev -- -p 4810 -H 0.0.0.0');
  eq(line('astro-site', true), 'npm run dev -- --port 4810 --host 0.0.0.0');
  eq(line('compound', true), 'npm run dev');
  const c = dev.buildCommand({ cwd: P('compound'), port: 4810, lan: true });
  eq(c.env.PORT, '4810'); eq(c.env.HOST, '0.0.0.0'); eq(c.env.BROWSER, 'none');
  const m = dev.buildCommand({ cwd: P('mono-a'), port: 4810 });
  assert(m.ok && /apps[\\/]web$/.test(m.runCwd), 'monorepo runs in apps/web: ' + m.runCwd);
});

test('custom command: every unsafe character is refused, plain commands pass', async () => {
  const cwd = P('craft');
  const bad = ['node x.js & calc', 'node x.js && calc', 'a | b', 'a || b', 'node x.js > out.txt', 'node < in.txt', 'node ^x', 'node `whoami`', 'node %PATH%', 'node %1',
    'node x\ty', 'node x\ny', 'node x\ry', 'node \u0000', 'node \u001b[31m', 'node \u007f', 'node "unclosed', "node 'unclosed", 'n'.repeat(1001), '   ', ''];
  for (const c of bad) {
    const v = dev.validateCustomCommand(c);
    if (c.trim() === '' && c !== '   ') { assert(v, 'empty refused'); continue; }
    const r = dev.buildCommand({ cwd, port: 4810, cmd: c });
    // an empty or blank custom command means "use the detected one", everything else in the list must be refused
    if (!c.trim()) { assert(r.ok, 'blank falls back'); continue; }
    assert(!r.ok && r.error, 'refused: ' + JSON.stringify(c.slice(0, 30)) + ' -> ' + JSON.stringify(r).slice(0, 120));
    assert(!/\n\s+at\s|Error:|node:internal/.test(r.error), 'human message: ' + r.error);
  }
  for (const c of [123, {}, [], true]) { const r = dev.buildCommand({ cwd, port: 4810, cmd: c }); assert(!r.ok, 'non-text refused: ' + JSON.stringify(c)); }
  const good = { 'node server.cjs': 'node server.cjs', 'npm run dev': 'npm run dev', 'npm dev': 'npm run dev', 'node server.cjs --port {port}': 'node server.cjs --port 4810', 'FOO=bar node server.cjs': 'node server.cjs', 'node "server.cjs"': 'node server.cjs' };
  for (const [c, shown] of Object.entries(good)) { const r = dev.buildCommand({ cwd, port: 4810, cmd: c }); assert(r.ok, c + ': ' + r.error); eq(r.display, shown, c); }
  eq(dev.buildCommand({ cwd, port: 4810, cmd: 'FOO=bar node server.cjs' }).env.FOO, 'bar');
  for (const c of ['npm run nope', 'nosuchprogram-b3 --x', 'server.cjs', 'package.json']) { const r = dev.buildCommand({ cwd, port: 4810, cmd: c }); assert(!r.ok, 'refused: ' + c); }
});

test('port: below 1024, above 65535 and non-numbers are refused before anything starts', async () => {
  for (const port of [0, 80, 1023, 65536, 99999, -1, 4810.5, 'abc', '48a0', '', null, undefined, NaN, Infinity, '4810; calc', [4810], { port: 4810 }]) {
    const r = await dev.start({ id: 'b3-badport', cwd: P('static30'), port });
    assert(r.ok === false && /1024 and 65535/.test(r.error), 'refused ' + JSON.stringify(port) + ': ' + JSON.stringify(r));
  }
  eq((await dev.status({ id: 'b3-badport' })).running, false);
});

test('lan: the address is a real IPv4 of this computer', async () => {
  const r = await dev.lanIp();
  const mine = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  if (!mine.length) { eq(r.ip, '', 'no network: empty'); return; }
  assert(mine.includes(r.ip), 'ip ' + r.ip + ' is one of ' + mine.join(','));
  assert(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(r.ip) || mine.every((a) => !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)), 'prefers a private address: ' + r.ip);
});

// ------------------------------------------------------------------ static site

test('static: 30 pages served; stop frees the port; stop twice and start twice are harmless', async () => {
  const id = 'b3-static';
  const [a, b] = await Promise.all([dev.start({ id, cwd: P('static30'), port: 4800 }), dev.start({ id, cwd: P('static30'), port: 4800 })]);
  assert(a.ok && b.ok, 'both starts answer ok: ' + JSON.stringify([a, b]));
  eq(a.port, 4800); eq(b.port, 4800);
  eq((await dev.list()).servers.filter((s) => s.running && s.id === id).length, 1, 'one server');
  const c = await dev.start({ id, cwd: P('static30'), port: 4801 });
  assert(c.ok && c.already && c.port === 4800, 'third start hands back the running one: ' + JSON.stringify(c));
  assert(await free(4801), 'no second listener on 4801');
  for (let i = 1; i <= 29; i++) { const r = await get('http://localhost:4800/p' + i + '.html'); eq(r.status, 200, 'p' + i); assert(r.text.includes('Page ' + i + '<'), 'body p' + i); }
  eq((await get('http://localhost:4800/p3')).status, 200, 'extensionless');
  eq((await get('http://localhost:4800/nope')).status, 404);
  eq((await get('http://127.0.0.1:4800/')).status, 200, 'ipv4');
  eq((await get('http://[::1]:4800/')).status, 200, 'ipv6');
  const [s1, s2] = await Promise.all([dev.stop({ id }), dev.stop({ id })]);
  assert(s1.ok && s2.ok && s1.portFree && s2.portFree, 'two stops at once: ' + JSON.stringify([s1, s2]));
  const s3 = await dev.stop({ id });
  assert(s3.ok && s3.stopped === false, 'stop again: ' + JSON.stringify(s3));
  assert(await free(4800), 'port free');
  const st = await dev.status({ id });
  eq(st.running, false); assert(st.log.some((l) => /Server stopped/.test(l)), 'log kept after stop');
});

test('static: restart on a new port right after stop', async () => {
  const id = 'b3-static2';
  assert((await dev.start({ id, cwd: P('static30'), port: 4800 })).ok);
  const stopping = dev.stop({ id });
  const again = await dev.start({ id, cwd: P('static30'), port: 4802 });
  await stopping;
  assert(again.ok && again.port === 4802 && !again.already, 'new server on the new port: ' + JSON.stringify(again));
  eq((await get('http://localhost:4802/')).status, 200);
  assert(await free(4800), 'old port free');
  await dev.stop({ id });
  assert(await free(4802), 'new port free');
});

test('busy port: the error names the program that holds it and the suggestion is really free', async () => {
  const hold = await listenOn(4803, '127.0.0.1');
  const hold2 = await listenOn(4804, '127.0.0.1'); // the next port is taken too
  try {
    if (!hold.srv || !hold2.srv) {
      const o = await dev.portOwner(hold.srv ? 4804 : 4803);
      throw new Error(`Port ${hold.srv ? 4804 : 4803} is already used by ${o ? o.name : 'unknown'} (pid ${o ? o.pid : 0})`);
    }
    const r = await dev.start({ id: 'b3-busy', cwd: P('static30'), port: 4803 });
    assert(r.ok === false, 'refused');
    assert(r.busyBy && r.busyBy.pid === process.pid && /^node(\.exe)?$/i.test(r.busyBy.name), 'owner: ' + JSON.stringify(r.busyBy));
    assert(r.error.includes('node') && r.error.includes(String(process.pid)), 'message names it: ' + r.error);
    eq(r.suggestion, 4805, 'suggestion skips the busy 4804');
    const probe = await listenOn(r.suggestion, '127.0.0.1');
    assert(probe.srv, 'suggested port can really be opened: ' + probe.error);
    await closeSrv(probe.srv);
    eq((await dev.status({ id: 'b3-busy' })).running, false);
    const list = await dev.ports({ fresh: true });
    const mine = list.ports.find((p) => p.port === 4803);
    assert(mine && mine.pid === process.pid && /node/i.test(mine.name) && mine.mine === false, 'dev:ports lists it: ' + JSON.stringify(mine));
  } finally { await closeSrv(hold.srv); await closeSrv(hold2.srv); }
});

test('busy port: only listening on IPv6 loopback still counts as busy', async () => {
  const hold = await listenOn(4803, '::1');
  if (!hold.srv) return; // no IPv6 on this machine
  try {
    const r = await dev.start({ id: 'b3-busy6', cwd: P('static30'), port: 4803 });
    assert(r.ok === false && /already used/.test(r.error), JSON.stringify(r));
  } finally { await closeSrv(hold.srv); }
});

test('busy port: another Studio project holds it', async () => {
  assert((await dev.start({ id: 'b3-own1', cwd: P('static30'), port: 4806 })).ok);
  try {
    const r = await dev.start({ id: 'b3-own2', cwd: P('fixme'), port: 4806 });
    assert(r.ok === false && /another project in Zot Studio/.test(r.error) && r.busyBy.name === 'Zot Studio' && r.busyBy.id === 'b3-own1', JSON.stringify(r));
    assert(r.suggestion > 4806 && await free(r.suggestion), 'suggestion free: ' + r.suggestion);
    const list = await dev.ports({ fresh: true });
    const e = list.ports.find((p) => p.port === 4806);
    assert(e && e.mine === true, 'marked as ours: ' + JSON.stringify(e));
  } finally { await dev.stop({ id: 'b3-own1' }); }
});

// ------------------------------------------------------------------ odd servers

test('odd: the server prints another port than the one asked for', async () => {
  const id = 'b3-diff';
  const r = await dev.start({ id, cwd: P('odd-diffport'), port: 4807, waitMs: 15000 });
  assert(r.ok && r.ready, JSON.stringify(r));
  const st = await dev.status({ id });
  eq(st.port, 4808, 'real port'); eq(st.requestedPort, 4807); eq(st.url, 'http://localhost:4808');
  assert((await get(st.url + '/')).text.includes('odd diffport'), 'page answers on the reported address');
  assert(!st.log.join('\n').includes('\u001b'), 'no escape codes in the log');
  const s = await dev.stop({ id });
  assert(s.ok && s.portFree && await free(4808) && await free(4807), 'both ports free: ' + JSON.stringify(s));
});

test('odd: a server that crashes after 5 seconds is noticed, with its reason and its log', async () => {
  const id = 'b3-crash';
  const n0 = events.length;
  const r = await dev.start({ id, cwd: P('odd-crash5'), port: 4809, waitMs: 15000 });
  assert(r.ok && r.ready, JSON.stringify(r));
  const pid = r.pid;
  const gone = await until(async () => { const s = await dev.status({ id }); return s.running ? null : s; }, 12000);
  assert(gone, 'noticed that it died');
  eq(gone.ready, false); eq(gone.url, ''); eq(gone.exitCode, 7);
  assert(/exit code 7/.test(gone.error) && /deliberate crash/.test(gone.error), 'reason: ' + gone.error);
  assert(gone.log.some((l) => /ready on http/.test(l)) && gone.log.some((l) => /deliberate crash/.test(l)), 'log kept');
  assert(events.slice(n0).some((e) => e.channel === 'dev:changed' && e.payload.id === id && e.payload.reason === 'error'), 'dev:changed error sent');
  assert(await free(4809), 'port free');
  assert(!pidAlive(pid), 'wrapper gone');
  const again = await dev.start({ id, cwd: P('odd-crash5'), port: 4809, waitMs: 15000 });
  assert(again.ok && !again.already, 'can be started again');
  assert((await dev.stop({ id })).portFree, 'stopped');
});

test('odd: 800 lines of coloured output: 500 kept, 200 in status, no escape codes, secrets hidden', async () => {
  const id = 'b3-flood';
  const n0 = events.length;
  const r = await dev.start({ id, cwd: P('odd-flood'), port: 4810, waitMs: 15000 });
  assert(r.ok, JSON.stringify(r));
  const st = await until(async () => { const s = await dev.status({ id }); return s.log.some((l) => l === 'FLOOD-END') ? s : null; }, 10000);
  assert(st, 'flood arrived');
  eq(st.log.length, 200, 'status carries the last 200 lines');
  eq(st.log[st.log.length - 1], 'FLOOD-END');
  // eslint-disable-next-line no-control-regex
  assert(!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(st.log.join('\n')), 'no control characters');
  assert(st.log.includes('FLOOD line 0800 link'), 'ANSI colours and OSC links stripped: ' + JSON.stringify(st.log[st.log.length - 3]));
  assert(st.log.includes('SECRET_CHECK ***') && !st.log.join('\n').includes('b3-secret-value'), 'secret masked: ' + st.log[st.log.length - 2]);
  await sleep(300);
  const logEvents = events.slice(n0).filter((e) => e.channel === 'dev:log' && e.payload.id === id);
  const lines = logEvents.flatMap((e) => e.payload.lines);
  assert(lines.includes('FLOOD line 0001 link') && lines.includes('FLOOD-END'), 'every line was sent as an event');
  assert(logEvents.length < 80, 'events are batched: ' + logEvents.length);
  assert(!lines.join('\n').includes('b3-secret-value'), 'secret not in events');
  await dev.stop({ id });
  assert(await free(4810));
});

test('odd: a command that ends at once without a server', async () => {
  const r = await dev.start({ id: 'b3-exit0', cwd: P('odd-exit0'), port: 4811, waitMs: 15000 });
  assert(r.ok === false && /finished without starting a server/.test(r.error) && /nothing to do/.test(r.error), JSON.stringify(r).slice(0, 300));
  eq((await dev.status({ id: 'b3-exit0' })).running, false);
});

test('odd: never ready: start answers "not ready", stop while starting leaves nothing behind', async () => {
  const id = 'b3-never';
  const r = await dev.start({ id, cwd: P('odd-never'), port: 4812, waitMs: 2500 });
  assert(r.ok && r.ready === false && r.pid, JSON.stringify(r));
  let st = await dev.status({ id });
  eq(st.running, true); eq(st.ready, false);
  assert(st.log.some((l) => /never opens a port/.test(l)), 'its output is shown while waiting');
  const s = await dev.stop({ id });
  assert(s.ok && s.stopped, JSON.stringify(s));
  st = await dev.status({ id });
  eq(st.running, false); eq(st.error, null, 'a stop is not an error');
  assert(await until(() => !pidAlive(r.pid), 4000), 'process gone');
  // start and stop at the same moment
  const p1 = dev.start({ id, cwd: P('odd-never'), port: 4812, waitMs: 2000 });
  const p2 = dev.stop({ id });
  const [a, b] = await Promise.all([p1, p2]);
  assert(a.ok && b.ok && b.stopped, 'stop waits for the start, then stops: ' + JSON.stringify([a, b]));
  eq((await dev.status({ id })).running, false);
  assert(await until(() => !pidAlive(a.pid), 4000), 'process gone (2)');
});

test('odd: the listener is a grandchild: stop takes the whole tree down', async () => {
  const id = 'b3-tree';
  const r = await dev.start({ id, cwd: P('odd-tree'), port: 4813, waitMs: 15000 });
  assert(r.ok && r.ready, JSON.stringify(r));
  const st = await dev.status({ id });
  const leaf = Number((/leaf pid (\d+)/.exec(st.log.join('\n')) || [])[1]);
  const wrap = Number((/wrapper pid (\d+)/.exec(st.log.join('\n')) || [])[1]);
  assert(leaf && wrap && pidAlive(leaf) && pidAlive(wrap), 'tree is up: ' + wrap + ' > ' + leaf);
  const s = await dev.stop({ id });
  assert(s.ok && s.portFree, JSON.stringify(s));
  assert(await until(() => !pidAlive(leaf) && !pidAlive(wrap) && !pidAlive(r.pid), 4000), 'every process of the tree is gone');
});

test('odd: the app process ends while a server runs: nothing survives', async () => {
  const script = path.join(os.tmpdir(), 'zot-studio-test', 'b3-exit-child.cjs');
  fs.writeFileSync(script, `const dev = require(${JSON.stringify(path.join(here, '..', '..', '..', 'electron', 'services', 'devserver.cjs'))});
dev.start({ id: 'x', cwd: ${JSON.stringify(P('odd-tree'))}, port: 4814, waitMs: 15000 }).then(async (r) => {
  const st = await dev.status({ id: 'x' });
  console.log(JSON.stringify({ ok: r.ok, ready: r.ready, pid: r.pid, log: st.log }));
  setTimeout(() => process.exit(0), 300); // like app.exit(): no stopAll, only the exit hook
});`);
  const out = await new Promise((resolve) => { let t = ''; const c = spawn(process.execPath, [script], { windowsHide: true }); c.stdout.on('data', (d) => { t += d; }); c.stderr.on('data', (d) => { t += d; }); c.on('close', () => resolve(t)); });
  const j = JSON.parse(out.trim().split('\n').pop());
  assert(j.ok && j.ready, out.slice(0, 300));
  const leaf = Number((/leaf pid (\d+)/.exec(j.log.join('\n')) || [])[1]);
  assert(await until(async () => !pidAlive(leaf) && !pidAlive(j.pid) && await free(4814), 5000), 'tree gone and port free after the parent exited (leaf ' + leaf + ' alive=' + pidAlive(leaf) + ')');
});

test('compound: a concurrently script starts, is ready, and stops completely', async () => {
  const id = 'b3-compound';
  const r = await dev.start({ id, cwd: P('compound'), port: 4815, waitMs: 20000 });
  assert(r.ok && r.ready, JSON.stringify(r).slice(0, 400));
  const st = await dev.status({ id });
  eq(st.port, 4815);
  assert((await get('http://localhost:4815/')).text.includes('Hello b3 compound'), 'page');
  const both = await until(async () => (await dev.status({ id })).log.some((l) => /watcher started/.test(l)), 5000);
  assert(both, 'second process of the script runs too: ' + JSON.stringify(st.log));
  const s = await dev.stop({ id });
  assert(s.ok && s.portFree && await free(4815), JSON.stringify(s));
});

test('monorepo: the app in apps\\web is the one that runs', async () => {
  for (const [n, port] of [['mono-a', 4816], ['mono-b', 4817]]) {
    const id = 'b3-' + n;
    const r = await dev.start({ id, cwd: P(n), port, waitMs: 15000 });
    assert(r.ok && r.ready, n + ': ' + JSON.stringify(r).slice(0, 300));
    const page = await get('http://localhost:' + port + '/');
    assert(page.text.includes('Hello ' + n + ' from apps/web'), n + ' page: ' + page.text.slice(-90));
    assert((await dev.stop({ id })).portFree, n + ' stopped');
  }
});

test('no node_modules: the start is refused with "run npm install", not with a stack trace', async () => {
  const id = 'b3-nomod';
  const r = await dev.start({ id, cwd: P('nomodules'), port: 4818, waitMs: 20000 });
  assert(r.ok === false && r.needsInstall === true, JSON.stringify(r).slice(0, 300));
  eq(r.error, 'Dependencies are not installed. Run npm install first.');
  const st = await dev.status({ id });
  eq(st.running, false); eq(st.needsInstall, true);
  assert(await free(4818));
});

test('https: a dev server with a self-signed certificate is reported with an https address', async () => {
  const id = 'b3-https';
  const r = await dev.start({ id, cwd: P('odd-https'), port: 4819, waitMs: 15000 });
  assert(r.ok && r.ready, JSON.stringify(r).slice(0, 300));
  const st = await dev.status({ id });
  try {
    assert((await getTls('https://localhost:4819/')).text.includes('odd https'), 'it really speaks https');
    eq(st.url, 'https://localhost:4819', 'status url');
    eq(r.url, 'https://localhost:4819', 'start url');
  } finally { await dev.stop({ id }); }
  assert(await free(4819));
});

// ------------------------------------------------------------------ real frameworks

test('real Vite + React: starts on the chosen port, serves the app, also on the LAN address, stops clean', async () => {
  const id = 'b3-vite';
  const r = await dev.start({ id, cwd: P('vite-react'), port: 4820, lan: true, waitMs: 20000 });
  assert(r.ok && r.ready, JSON.stringify(r).slice(0, 400));
  const st = await dev.status({ id });
  eq(st.port, 4820); eq(st.framework, 'vite'); eq(st.cmd, 'npm run dev -- --port 4820 --strictPort --host 0.0.0.0');
  const home = await get('http://localhost:4820/');
  assert(home.status === 200 && home.text.includes('<title>B3 Vite React</title>') && home.text.includes('/src/main.jsx'), 'index: ' + home.status);
  assert((await get('http://localhost:4820/src/App.jsx')).text.includes('Hello b3 vite'), 'module transformed');
  const ip = (await dev.lanIp()).ip;
  if (ip) { eq(st.lanUrl, 'http://' + ip + ':4820'); eq((await get(st.lanUrl + '/')).status, 200, 'reachable on the LAN address'); }
  assert(!st.log.join('\n').includes('\u001b'), 'no escape codes');
  const s = await dev.stop({ id });
  assert(s.ok && s.portFree && await free(4820), JSON.stringify(s));
});

test('real Vite: a busy port is caught by Studio, and --strictPort means Vite never moves silently', async () => {
  const hold = await listenOn(4820, '127.0.0.1');
  try {
    const r = await dev.start({ id: 'b3-vite-busy', cwd: P('vite-react'), port: 4820, waitMs: 20000 });
    assert(r.ok === false && r.busyBy && r.busyBy.pid === process.pid, JSON.stringify(r).slice(0, 300));
  } finally { await closeSrv(hold.srv); }
});

test('real Next.js (app router): 3 pages, a dynamic route and the custom 404', async () => {
  const id = 'b3-next';
  const r = await dev.start({ id, cwd: P('next-app'), port: 4821, waitMs: 20000 });
  assert(r.ok, JSON.stringify(r).slice(0, 400));
  const st = await ready(id, 40000);
  assert(st && st.ready, 'ready: ' + JSON.stringify(st && st.log.slice(-5)));
  eq(st.port, 4821); eq(st.framework, 'next');
  const home = await get('http://localhost:4821/', { signal: AbortSignal.timeout(50000) });
  assert(home.status === 200 && home.text.includes('Hello b3 next'), 'home: ' + home.status + ' ' + home.error);
  const about = await get('http://localhost:4821/about', { signal: AbortSignal.timeout(40000) });
  assert(about.status === 200 && about.text.includes('About b3 next'), 'about');
  const post = await get('http://localhost:4821/blog/hello-world', { signal: AbortSignal.timeout(40000) });
  assert(post.status === 200 && /slug:(<!-- -->)?hello-world/.test(post.text), 'dynamic route');
  const nf = await get('http://localhost:4821/does/not/exist', { signal: AbortSignal.timeout(40000) });
  assert(nf.status === 404 && nf.text.includes('B3 custom 404'), '404: ' + nf.status);
  const s = await dev.stop({ id });
  assert(s.ok && s.portFree && await free(4821), JSON.stringify(s));
});

test('real Astro: starts on the chosen port and serves both pages', async () => {
  const id = 'b3-astro';
  const r = await dev.start({ id, cwd: P('astro-site'), port: 4822, waitMs: 20000 });
  assert(r.ok, JSON.stringify(r).slice(0, 400));
  const st = await ready(id, 40000);
  assert(st && st.ready, 'ready: ' + JSON.stringify(st && st.log.slice(-5)));
  eq(st.port, 4822); eq(st.framework, 'astro');
  const home = await get('http://localhost:4822/', { signal: AbortSignal.timeout(40000) });
  assert(home.status === 200 && home.text.includes('Hello b3 astro'), 'home ' + home.status);
  assert((await get('http://localhost:4822/about')).text.includes('About b3 astro'), 'about');
  const s = await dev.stop({ id });
  assert(s.ok && s.portFree && await free(4822), JSON.stringify(s));
});

test('slow: a server that needs 20 seconds becomes ready by itself', async () => {
  if (!slow) return 'skipped (run with --slow)';
  const id = 'b3-slow';
  const r = await dev.start({ id, cwd: P('odd-slow20'), port: 4823 });
  assert(r.ok && r.ready === false, JSON.stringify(r));
  const n0 = events.length;
  const st = await until(async () => { const s = await dev.status({ id }); return s.ready ? s : null; }, 30000, 250);
  assert(st, 'became ready');
  assert(events.slice(n0).some((e) => e.channel === 'dev:changed' && e.payload.reason === 'ready'), 'ready event');
  assert((await dev.stop({ id })).portFree);
  return undefined;
});

test('slow: a server that never answers is called slow after 90 seconds and can still be stopped', async () => {
  if (!slow) return 'skipped (run with --slow)';
  const id = 'b3-never90';
  const r = await dev.start({ id, cwd: P('odd-never'), port: 4824, waitMs: 500 });
  assert(r.ok && !r.ready);
  const n0 = events.length;
  const hit = await until(() => events.slice(n0).find((e) => e.channel === 'dev:changed' && e.payload.id === id && e.payload.reason === 'slow'), 100000, 500);
  assert(hit, 'slow event after 90 s');
  const st = await dev.status({ id });
  assert(st.running && !st.ready && st.log.some((l) => /has not answered on port 4824 after 90 seconds/.test(l)), 'note in the log');
  const s = await dev.stop({ id });
  assert(s.ok && s.stopped && !pidAlive(r.pid), 'stopped');
  return undefined;
});

// ------------------------------------------------------------------ run

let passed = 0, failed = 0, skipped = 0;
for (const t of tests) {
  if (only && !t.name.toLowerCase().includes(only)) continue;
  const t0 = Date.now();
  try {
    const note = await t.fn();
    if (typeof note === 'string') { skipped++; console.log('SKIP ' + t.name + ' [' + note + ']'); } else { passed++; console.log('PASS ' + t.name + ' (' + (Date.now() - t0) + ' ms)'); }
  } catch (e) {
    const foreign = await foreignPortTaken(e && e.message);
    if (foreign) { skipped++; console.log('SKIP ' + t.name + ' [' + foreign + ']'); await dev.stopAll(); continue; }
    failed++; console.log('FAIL ' + t.name + ' [' + String(e && e.message).slice(0, 500) + ']');
  }
}
await dev.stopAll();
// A port left in use is only a leak of THIS test when its owner is one of the fixture servers (command line in
// b3-projects) or this process. Other testers' apps sometimes take ports in this range (b5-kill.js picks 4795-4834):
// those are named, not counted.
const left = [], foreign = [];
for (let p = 4800; p <= 4829; p++) {
  if (await free(p)) continue;
  const o = await dev.portOwner(p).catch(() => null);
  const cmd = o && o.pid ? await cmdOf(o.pid) : '';
  const mine = !o || o.pid === process.pid || /b3-projects|b3-fix/i.test(cmd);
  (mine ? left : foreign).push(p + (o ? ' ' + o.name + ' pid ' + o.pid : ''));
}
if (foreign.length) console.log('INFO ports in use by other programs (not this test): ' + foreign.join(', '));
if (left.length) { failed++; console.log('FAIL ports still in use after the run [' + left.join(',') + ']'); } else { passed++; console.log('PASS no port of 4800-4829 is left in use by this test'); }
console.log(`SUMMARY ${passed}/${passed + failed} passed, ${failed} failed` + (skipped ? `, ${skipped} skipped` : ''));
process.exit(failed ? 1 : 0);
