// Unit tests for electron/services/devserver.cjs. Plain node, no framework.
//   node tools\tests\unit\devserver.test.mjs [--only <substring>]
// Prints PASS/FAIL lines and "SUMMARY x/y passed". Exit code 1 on any failure.
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures');
const dev = require(path.join(here, '..', '..', '..', 'electron', 'services', 'devserver.cjs'));
const isWin = process.platform === 'win32';

const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx >= 0 ? String(process.argv[onlyIdx + 1] || '').toLowerCase() : '';

// ------------------------------------------------------------------ bookkeeping

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-devserver-test-'));
const trackedPids = new Set();
const occupiers = new Set();
const events = [];
dev.setContext({ emit: (channel, payload) => { events.push({ channel, payload, at: Date.now() }); } });
process.env.ZOT_TEST_SECRET_TOKEN = 'supersecretvalue-1234567890';
process.env.CI = 'true'; // must be removed for the child

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'not equal') + ': got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b)); }

function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
async function waitGone(pids, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = pids.filter(pidAlive);
    if (!alive.length) return [];
    if (Date.now() > end) return alive;
    await sleep(100);
  }
}

function listenOn(port, host) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(null));
    s.listen({ port, host, exclusive: true }, () => resolve(s));
  });
}
const closeSrv = (s) => new Promise((r) => { occupiers.delete(s); try { s.close(() => r()); if (s.closeAllConnections) s.closeAllConnections(); } catch { r(); } });

async function reallyFree(port) {
  for (const host of ['127.0.0.1', '0.0.0.0']) {
    const s = await listenOn(port, host);
    if (!s) return false;
    await closeSrv(s);
  }
  return true;
}

const usedPorts = new Set();
/** A free port whose neighbour (port + 1) is free as well. */
async function freePort() {
  // Windows hands out ephemeral ports in a narrow range that other programs (and the runs before this one) use heavily;
  // a port whose neighbour is taken is common there, so many tries with a short pause are normal, not a sign of trouble.
  for (let i = 0; i < 400; i++) {
    if (i && i % 50 === 0) await new Promise((r) => setTimeout(r, 200));
    const s = await listenOn(0, '127.0.0.1');
    const p = s.address().port;
    await closeSrv(s);
    if (p < 1024 || p >= 65000 || usedPorts.has(p) || usedPorts.has(p + 1) || usedPorts.has(p - 1)) continue;
    if ((await reallyFree(p)) && (await reallyFree(p + 1))) { usedPorts.add(p); usedPorts.add(p + 1); return p; }
  }
  throw new Error('no free port found');
}

function get(port, reqPath, host) {
  return new Promise((resolve) => {
    const req = http.request({ host: host || '127.0.0.1', port, path: reqPath || '/', method: 'GET', agent: false, timeout: 4000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => resolve({ status: 0, body: '' }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '' }); });
    req.on('error', () => resolve({ status: 0, body: '' }));
    req.end();
  });
}

/** Sends the request target exactly as given (no normalisation by a URL parser). */
function rawGet(port, target) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    let data = '';
    const done = () => { try { sock.destroy(); } catch { /* ignore */ } const m = /^HTTP\/1\.1 (\d+)/.exec(data); resolve({ status: m ? Number(m[1]) : 0, body: data }); };
    sock.setTimeout(4000, done);
    sock.on('connect', () => sock.write('GET ' + target + ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'));
    sock.on('data', (d) => { data += d.toString('utf8'); });
    sock.on('end', done);
    sock.on('error', done);
  });
}

async function serverPid(id) {
  for (let i = 0; i < 30; i++) {
    const st = await dev.status({ id });
    const line = (st.log || []).find((l) => /^PID:\d+/.test(l));
    if (line) { const pid = Number(line.slice(4)); trackedPids.add(pid); return pid; }
    await sleep(100);
  }
  return null;
}

async function startOk(payload) {
  const r = await dev.start(payload);
  if (r && r.pid && r.pid !== process.pid) trackedPids.add(r.pid);
  assert(r && r.ok === true, 'start failed: ' + JSON.stringify(r));
  return r;
}

async function waitReady(id, ms) {
  const end = Date.now() + (ms || 8000);
  for (;;) {
    const st = await dev.status({ id });
    if (st.ready) return st;
    if (!st.running || Date.now() > end) throw new Error('server not ready: ' + JSON.stringify({ running: st.running, error: st.error, log: (st.log || []).slice(-8) }));
    await sleep(100);
  }
}

// ------------------------------------------------------------------ fixtures (created on the fly)

function mk(name, files) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files || {})) {
    const f = path.join(dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}
const fixtureSrc = (n) => fs.readFileSync(path.join(FIX, n), 'utf8');
const SERVER = fixtureSrc('server.js');
const CRASH = fixtureSrc('crash.js');

const P = {};
function buildFixtures() {
  P.vite = mk('a-vite', { 'package.json': { name: 'fake-vite', scripts: { dev: 'node server.js', build: 'node -v' }, devDependencies: { vite: '^6.0.0' } }, 'server.js': SERVER, 'package-lock.json': '{}', 'node_modules/.keep': '' });
  P.crash = mk('b-crash', { 'package.json': { name: 'fake-crash', scripts: { dev: 'node crash.js' } }, 'crash.js': CRASH });
  P.other = mk('c-otherport', { 'package.json': { name: 'fake-other', scripts: { dev: 'node otherport.js' } }, 'otherport.js': SERVER });
  P.static = mk('d-static', {
    'index.html': '<!doctype html><title>static home</title><h1>STATIC-HOME</h1>', 'style.css': 'body{color:red}', 'app.js': 'console.log(1)',
    'data.json': '{"a":1}', 'pic.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'sub/index.html': '<h1>SUB-INDEX</h1>', 'empty/.keep': '',
    'about.html': '<h1>ABOUT</h1>', '.env': 'INSIDE_SECRET=1',
  });
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'TOP-SECRET-OUTSIDE-ROOT');
  P.invalid = mk('e-invalid', { 'package.json': '{ "name": "broken", "scripts": { "dev": ' });
  P.unicode = mk('f my sit\u00e9 \u017e\u00fc', { 'package.json': { name: 'fake-unicode', scripts: { start: 'node server.js' } }, 'server.js': SERVER });
  P.noModules = mk('g-nomodules', { 'package.json': { name: 'fake-nomodules', scripts: { dev: 'zz-not-installed-tool-xyz dev' }, dependencies: { 'zz-not-installed-tool-xyz': '1.0.0' } } });
  P.chatty = mk('h-chatty', { 'package.json': { name: 'ready-app', scripts: { dev: 'node chatty.js' } }, 'chatty.js': SERVER });
  P.empty = mk('i-empty', {});
  P.mono = mk('j-mono', { 'apps/web/package.json': { name: 'web', scripts: { dev: 'next dev' }, dependencies: { next: '15.0.0' } }, 'pnpm-lock.yaml': '' });
  P.bom = mk('k-bom', { 'package.json': '\ufeff' + JSON.stringify({ scripts: { serve: 'astro dev' }, dependencies: { astro: '5' } }), 'yarn.lock': '' });
  P.huge = mk('l-huge', { 'package.json': '{"scripts":{"dev":"vite"},"x":"' + 'a'.repeat(2 * 1024 * 1024 + 10) + '"}' });
  P.noScript = mk('m-noscript', { 'package.json': { name: 'lib', scripts: { build: 'tsc' } } });
}

// ------------------------------------------------------------------ tests

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('detect: fake vite project (a)', async () => {
  const r = await dev.detect({ cwd: P.vite });
  eq(r.ok, true); eq(r.found, true); eq(r.script, 'dev'); eq(r.cmd, 'npm run dev'); eq(r.framework, 'vite');
  eq(r.defaultPort, 5173); eq(r.packageManager, 'npm'); eq(r.hasNodeModules, true);
});

test('detect: crash (b), other port (c), static (d), invalid json (e), unicode path (f)', async () => {
  let r = await dev.detect({ cwd: P.crash });
  eq(r.found, true); eq(r.framework, 'unknown'); eq(r.hasNodeModules, false); eq(r.defaultPort, 3000);
  r = await dev.detect({ cwd: P.other });
  eq(r.found, true); eq(r.script, 'dev');
  r = await dev.detect({ cwd: P.static });
  eq(r.ok, true); eq(r.found, true); eq(r.framework, 'static'); eq(r.script, null); assert(Number.isInteger(r.defaultPort), 'static default port');
  r = await dev.detect({ cwd: P.invalid });
  eq(r.ok, true); eq(r.found, false); assert(/package\.json/.test(r.reason), 'reason mentions package.json');
  r = await dev.detect({ cwd: P.unicode });
  eq(r.found, true); eq(r.script, 'start'); eq(r.cmd, 'npm run start');
});

test('detect: missing folder, empty folder, bad payloads, BOM, huge file, subfolder, no script', async () => {
  let r = await dev.detect({ cwd: path.join(tmp, 'does-not-exist') });
  eq(r.ok, false); assert(typeof r.error === 'string' && r.error.length > 5, 'error text');
  for (const bad of [undefined, null, {}, { cwd: 5 }, { cwd: '' }, 'x']) { r = await dev.detect(bad); eq(r.ok, false, 'bad payload ' + JSON.stringify(bad)); }
  r = await dev.detect({ cwd: P.empty }); eq(r.ok, true); eq(r.found, false);
  r = await dev.detect({ cwd: P.bom }); eq(r.found, true); eq(r.script, 'serve'); eq(r.framework, 'astro'); eq(r.packageManager, 'yarn'); eq(r.cmd, 'yarn run serve'); eq(r.defaultPort, 4321);
  r = await dev.detect({ cwd: P.huge }); eq(r.ok, true); eq(r.found, false);
  r = await dev.detect({ cwd: P.mono }); eq(r.found, true); eq(r.subdir, 'apps/web'); eq(r.framework, 'next'); eq(r.packageManager, 'pnpm');
  r = await dev.detect({ cwd: P.noScript }); eq(r.ok, true); eq(r.found, false);
});

test('detect: framework by dependency name (table)', async () => {
  const table = [
    ['next', 'next', 3000], ['vite', 'vite', 5173], ['astro', 'astro', 4321], ['nuxt', 'nuxt', 3000], ['@remix-run/dev', 'remix', 3000],
    ['@sveltejs/kit', 'sveltekit', 5173], ['react-scripts', 'cra', 3000], ['gatsby', 'gatsby', 8000], ['@11ty/eleventy', 'eleventy', 8080],
    ['@angular/cli', 'angular', 4200], ['@vue/cli-service', 'vue-cli', 8080], ['webpack-dev-server', 'webpack', 8080], ['parcel', 'parcel', 1234],
  ];
  let n = 0;
  for (const [dep, fw, port] of table) {
    for (const field of ['dependencies', 'devDependencies']) {
      const pkg = { scripts: { dev: 'node run.js' }, [field]: { react: '18', [dep]: '1.0.0' } };
      eq(dev.detectFramework(pkg, pkg.scripts.dev), fw, dep + ' in ' + field);
      const dir = mk('t-dep-' + (n++), { 'package.json': pkg });
      const r = await dev.detect({ cwd: dir });
      eq(r.framework, fw, 'detect ' + dep); eq(r.defaultPort, port, 'port for ' + dep);
    }
  }
});

test('detect: framework by script text, script priority, lock files', async () => {
  const scripts = [
    ['next dev', 'next'], ['vite', 'vite'], ['vite --open', 'vite'], ['astro dev', 'astro'], ['nuxt dev', 'nuxt'], ['nuxi dev', 'nuxt'], ['remix dev', 'remix'],
    ['react-scripts start', 'cra'], ['gatsby develop', 'gatsby'], ['eleventy --serve', 'eleventy'], ['npx @11ty/eleventy --serve', 'eleventy'],
    ['ng serve', 'angular'], ['vue-cli-service serve', 'vue-cli'], ['webpack-dev-server --mode development', 'webpack'], ['webpack serve', 'webpack'],
    ['parcel index.html', 'parcel'], ['node server.js', 'unknown'], ['cross-env NODE_ENV=development next dev', 'next'],
  ];
  for (const [text, fw] of scripts) eq(dev.detectFramework({}, text), fw, 'script "' + text + '"');
  eq(dev.detectFramework({ devDependencies: { '@sveltejs/kit': '2', vite: '6' } }, 'vite dev'), 'sveltekit', 'sveltekit runs through vite');
  eq(dev.detectFramework({ dependencies: { next: '15', vite: '6' } }, 'vite'), 'vite', 'script wins over dependency');
  for (const [scr, want] of [[{ start: 'a', dev: 'b' }, 'dev'], [{ serve: 'a', start: 'b' }, 'start'], [{ develop: 'a', serve: 'b' }, 'serve'], [{ develop: 'a' }, 'develop']]) {
    const r = await dev.detect({ cwd: mk('t-prio-' + want + Object.keys(scr).length, { 'package.json': { scripts: scr } }) });
    eq(r.script, want, 'priority ' + JSON.stringify(scr));
  }
  for (const [file, pm] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['package-lock.json', 'npm']]) {
    const r = await dev.detect({ cwd: mk('t-lock-' + file, { 'package.json': { scripts: { dev: 'vite' } }, [file]: '' }) });
    eq(r.packageManager, pm, file); eq(r.cmd, pm + ' run dev');
  }
});

test('framework flags and built command', async () => {
  const j = (fw, lan) => dev.frameworkFlags(fw, 4000, lan).args.join(' ');
  eq(j('next', false), '-p 4000'); eq(j('next', true), '-p 4000 -H 0.0.0.0');
  eq(j('vite', false), '--port 4000 --strictPort'); eq(j('vite', true), '--port 4000 --strictPort --host 0.0.0.0');
  for (const fw of ['astro', 'sveltekit', 'nuxt', 'remix', 'angular']) { eq(j(fw, false), '--port 4000', fw); eq(j(fw, true), '--port 4000 --host 0.0.0.0', fw + ' lan'); }
  eq(j('gatsby', false), '-p 4000'); eq(j('cra', false), ''); eq(dev.frameworkFlags('cra', 4000, true).env.HOST, '0.0.0.0');
  const plan = dev.buildCommand({ cwd: P.vite, port: 4000, lan: true });
  eq(plan.ok, true); eq(plan.kind, 'process'); eq(plan.display, 'npm run dev -- --port 4000 --strictPort --host 0.0.0.0');
  eq(plan.env.PORT, '4000'); eq(plan.env.BROWSER, 'none'); eq(plan.env.FORCE_COLOR, '0'); eq(plan.env.NO_COLOR, '1');
  assert(!Object.keys(plan.env).some((k) => k.toUpperCase() === 'CI'), 'CI must be unset');
  if (isWin) {
    assert(/cmd\.exe$/i.test(plan.file), 'runs through cmd.exe: ' + plan.file);
    eq(plan.args.slice(0, 3).join(' '), '/d /s /c');
    assert(/npm\.cmd"? run dev -- --port 4000 --strictPort --host 0\.0\.0\.0"$/.test(plan.args[3]), 'command line: ' + plan.args[3]);
  }
  const mono = dev.buildCommand({ cwd: P.mono, port: 4100, lan: false });
  eq(mono.ok, true); assert(mono.runCwd.endsWith(path.join('apps', 'web')), 'runs inside the subfolder');
  assert(/ run dev -p 4100$/.test(mono.display) || /npm run dev -- -p 4100$/.test(mono.display), 'next flags: ' + mono.display);
  const node = dev.buildCommand({ cwd: P.vite, cmd: 'node server.js --port {port}', port: 4200 });
  eq(node.ok, true); assert(/node(\.exe)?$/i.test(node.file), 'node runs directly, no shell: ' + node.file); eq(node.args.join(' '), 'server.js --port 4200');
});

test('start: invalid ports are refused', async () => {
  for (const port of [0, 80, 1023, 65536, 70000, 'abc', 3000.5, -5, NaN, null, undefined, '', '3000x', {}, [3000], Infinity]) {
    const r = await dev.start({ id: 'bad-port', cwd: P.vite, port });
    eq(r.ok, false, 'port ' + String(port)); assert(/port/i.test(r.error) && /1024/.test(r.error), 'message for ' + String(port) + ': ' + r.error);
  }
  eq((await dev.status({ id: 'bad-port' })).running, false);
});

test('start: missing folder, invalid package.json, empty folder, bad payloads', async () => {
  const port = await freePort();
  let r = await dev.start({ id: 'x1', cwd: path.join(tmp, 'nope'), port }); eq(r.ok, false); assert(/does not exist/.test(r.error), r.error);
  r = await dev.start({ id: 'x2', cwd: P.invalid, port }); eq(r.ok, false); assert(/package\.json/.test(r.error), r.error);
  r = await dev.start({ id: 'x3', cwd: P.empty, port }); eq(r.ok, false);
  for (const bad of [undefined, null, {}, 7, 'str', { id: 'x4' }, { cwd: 12, port }, { id: {}, cwd: [], port }]) { r = await dev.start(bad); eq(r.ok, false, JSON.stringify(bad)); assert(typeof r.error === 'string', 'error text'); }
  eq((await dev.list()).servers.filter((s) => s.running).length, 0, 'nothing running');
});

test('custom command: dangerous characters are rejected', async () => {
  const port = await freePort();
  const bad = ['node server.js & calc.exe', 'node server.js && del x', 'node a.js | more', 'node a.js > out.txt', 'node a.js < in.txt', 'node a.js ^', 'node `whoami`',
    'echo %PATH%', 'node %USERPROFILE%\\x.js', 'node a.js\nnode b.js', 'node a.js\r', 'node\ta.js', 'node a.js\u0000', 'node a.js\u001b[0m', 'node "unclosed', 'x'.repeat(1001)];
  for (const cmd of bad) {
    const r = await dev.start({ id: 'bad-cmd', cwd: P.vite, cmd, port });
    eq(r.ok, false, JSON.stringify(cmd.slice(0, 30))); assert(typeof r.error === 'string' && r.error.length > 10, 'clear message');
    eq(dev.splitCommand(cmd).ok, false, 'split ' + JSON.stringify(cmd.slice(0, 30)));
  }
  eq(dev.splitCommand('   ').ok, false, 'blank command does not split'); // start() treats a blank cmd as "use the detected one"
  assert(/&/.test((await dev.start({ id: 'bad-cmd', cwd: P.vite, cmd: 'a & b', port })).error), 'names the character');
  let r = await dev.start({ id: 'bad-cmd', cwd: P.vite, cmd: 5, port }); eq(r.ok, false);
  r = await dev.start({ id: 'bad-cmd', cwd: P.vite, cmd: 'zz-no-such-program-xyz --serve', port }); eq(r.ok, false); assert(/not found/.test(r.error), r.error);
  r = await dev.start({ id: 'bad-cmd', cwd: P.vite, cmd: 'npm run nothere', port }); eq(r.ok, false); assert(/script/.test(r.error), r.error);
  eq((await dev.status({ id: 'bad-cmd' })).running, false);
  eq(await reallyFree(port), true, 'nothing was started');
});

test('custom command: quote-aware splitter', async () => {
  const s = (c) => dev.splitCommand(c).args;
  eq(JSON.stringify(s('node server.js --port 3000')), JSON.stringify(['node', 'server.js', '--port', '3000']));
  eq(JSON.stringify(s('node "my file.js"   --name \'a b\'')), JSON.stringify(['node', 'my file.js', '--name', 'a b']));
  eq(JSON.stringify(s('  node   x.js  ')), JSON.stringify(['node', 'x.js']));
  eq(JSON.stringify(s('node --title="hello world" ""')), JSON.stringify(['node', '--title=hello world', '']));
  eq(JSON.stringify(s('C:\\tools\\node.exe a\\b.js')), JSON.stringify(['C:\\tools\\node.exe', 'a\\b.js']));
});

test('start -> ready -> GET 200 -> status -> double start -> stop -> port free', async () => {
  const port = await freePort();
  events.length = 0;
  const r = await startOk({ id: 'main', cwd: P.vite, port });
  eq(r.port, port); assert(Number.isInteger(r.pid) && r.pid > 0, 'pid');
  const st = await waitReady('main');
  eq(st.ok, true); eq(st.running, true); eq(st.ready, true); eq(st.port, port); eq(st.pid, r.pid); eq(st.url, 'http://localhost:' + port);
  assert(!Number.isNaN(Date.parse(st.startedAt)), 'startedAt is a date'); eq(st.lanUrl, '', 'no LAN url without lan');
  assert(Array.isArray(st.log) && st.log.length <= 200 && st.log.every((l) => typeof l === 'string'), 'log lines');
  assert(st.log.some((l) => l.includes('Local:') && l.includes(String(port))), 'log has the Local line');
  assert(!st.log.join('\n').includes('\u001b'), 'no ANSI codes in the log');
  const args = st.log.find((l) => l.startsWith('ARGS '));
  eq(args, 'ARGS ' + JSON.stringify(['--port', String(port), '--strictPort']), 'vite flags reached the script');
  const envLine = st.log.find((l) => l.startsWith('ENVCHECK'));
  eq(envLine, 'ENVCHECK BROWSER=none PORT=' + port + ' CI=unset NO_COLOR=1 FORCE_COLOR=0');
  eq(JSON.stringify(JSON.parse(JSON.stringify(st))), JSON.stringify(st), 'status is plain data');
  assert(!('child' in st) && !('httpServers' in st), 'no handles');
  const res = await get(port, '/'); eq(res.status, 200); assert(res.body.includes('hello from fake dev server'), 'body');
  const realPid = await serverPid('main'); assert(realPid && pidAlive(realPid), 'server process alive');

  const again = await dev.start({ id: 'main', cwd: P.vite, port });
  eq(again.ok, true); eq(again.pid, r.pid, 'same pid'); eq(again.port, port); eq(again.already, true);
  const again2 = await dev.start({ id: 'main', cwd: P.vite, port: port + 1 }); eq(again2.pid, r.pid, 'still the same process');
  const l = await dev.list(); eq(l.ok, true); eq(l.servers.filter((s) => s.running).length, 1, 'one server only');
  eq(JSON.stringify(JSON.parse(JSON.stringify(l))), JSON.stringify(l), 'list is plain data');

  const pr = await dev.ports({ fresh: true });
  eq(pr.ok, true); assert(Array.isArray(pr.ports) && pr.ports.length <= 200, 'ports list');
  const mine = pr.ports.find((e) => e.port === port); assert(mine, 'test port listed'); eq(mine.mine, true, 'marked mine');
  if (!pr.partial) { eq(mine.pid, realPid, 'pid of the listening process'); assert(/node/i.test(mine.name), 'name ' + mine.name); }
  const seen = new Set(); for (const e of pr.ports) { assert(!seen.has(e.port), 'duplicate ' + e.port); seen.add(e.port); assert(typeof e.name === 'string' && typeof e.mine === 'boolean', 'entry shape'); }
  const rank = (p) => (p >= 3000 && p <= 9999 ? 0 : 1);
  for (let i = 1; i < pr.ports.length; i++) { const a = pr.ports[i - 1]; const b = pr.ports[i]; assert(rank(a.port) < rank(b.port) || (rank(a.port) === rank(b.port) && a.port < b.port), 'sorted'); }
  const t0 = Date.now(); const cached = await dev.ports(); assert(Date.now() - t0 < 300, 'second call comes from the cache'); eq(cached.ports.length, pr.ports.length);

  const s = await dev.stop({ id: 'main' });
  eq(s.ok, true); eq(s.stopped, true); eq(s.portFree, true);
  eq(await reallyFree(port), true, 'port free again');
  eq((await waitGone([r.pid, realPid], 3000)).length, 0, 'processes gone');
  const after = await dev.status({ id: 'main' }); eq(after.running, false); eq(after.ready, false); eq(after.pid, null); eq(after.error, null, 'a normal stop is not an error');
  eq((await get(port, '/')).status, 0, 'no longer answers');
  const reasons = events.filter((e) => e.channel === 'dev:changed' && e.payload.id === 'main').map((e) => e.payload.reason);
  for (const want of ['start', 'ready', 'exit']) assert(reasons.includes(want), 'dev:changed ' + want + ' in ' + reasons.join(','));
  assert(events.some((e) => e.channel === 'dev:log' && e.payload.id === 'main' && typeof e.payload.line === 'string'), 'dev:log events');

  const twice = await dev.stop({ id: 'main' }); eq(twice.ok, true); eq(twice.stopped, false, 'second stop is a no-op');
});

test('stop: unknown ids and bad payloads are safe', async () => {
  for (const p of [{ id: 'never-started' }, {}, undefined, null, { id: 42 }, { id: '' }, 'x', { id: {} }]) { const r = await dev.stop(p); eq(r.ok, true, JSON.stringify(p)); eq(r.stopped, false); }
  const st = await dev.status({ id: 'never-started' }); eq(st.ok, true); eq(st.running, false); eq(st.ready, false); assert(Array.isArray(st.log), 'log array');
  eq((await dev.status(undefined)).ok, true);
});

test('start on a busy port: error, owner and a suggestion that is really free', async () => {
  for (const host of ['127.0.0.1', '0.0.0.0']) {
    const port = await freePort();
    const occ = http.createServer((q, s) => s.end('occupied'));
    await new Promise((r) => occ.listen(port, host, r)); occupiers.add(occ);
    // also occupy the next port, so the suggestion has to skip it
    const occ2 = await listenOn(port + 1, '127.0.0.1'); if (occ2) occupiers.add(occ2);
    const r = await dev.start({ id: 'busy', cwd: P.vite, port });
    eq(r.ok, false, host);
    assert(new RegExp('^Port ' + port + ' is already used by ').test(r.error), r.error);
    assert(r.busyBy && r.busyBy.pid === process.pid, 'busyBy pid: ' + JSON.stringify(r.busyBy)); assert(/node/i.test(r.busyBy.name), 'busyBy name');
    assert(new RegExp('^Port ' + port + ' is already used by node(\\.exe)? \\(pid ' + process.pid + '\\)$').test(r.error), 'full message: ' + r.error);
    assert(Number.isInteger(r.suggestion) && r.suggestion > port + 1 && r.suggestion <= 65535, 'suggestion ' + r.suggestion);
    eq(await reallyFree(r.suggestion), true, 'suggestion is free');
    eq((await dev.status({ id: 'busy' })).running, false);
    eq((await get(port, '/')).body, 'occupied', 'the other program was not disturbed');
    await closeSrv(occ); if (occ2) await closeSrv(occ2);
  }
});

test('crash on start gives a readable error', async () => {
  const port = await freePort();
  events.length = 0;
  const r = await dev.start({ id: 'crash', cwd: P.crash, port });
  eq(r.ok, false); assert(/Config file site\.config\.js is broken/.test(r.error), 'error from the log: ' + r.error);
  assert(/stopped right after starting/.test(r.error), r.error); assert(!r.needsInstall, 'not an install problem');
  const st = await dev.status({ id: 'crash' }); eq(st.running, false); eq(st.error, r.error); eq(st.exitCode, 1);
  assert(events.some((e) => e.channel === 'dev:changed' && e.payload.id === 'crash' && e.payload.reason === 'error'), 'dev:changed error');
  eq(await reallyFree(port), true);
  eq((await dev.stop({ id: 'crash' })).stopped, false);
});

test('missing dependencies: needsInstall', async () => {
  const port = await freePort();
  const r = await dev.start({ id: 'nomod', cwd: P.noModules, port });
  eq(r.ok, false); eq(r.needsInstall, true); eq(r.error, 'Dependencies are not installed. Run npm install first.');
});

test('process prints a different port: the real one is recorded', async () => {
  const port = await freePort();
  await startOk({ id: 'other', cwd: P.other, port });
  const st = await waitReady('other');
  eq(st.port, port + 1, 'real port'); eq(st.requestedPort, port); eq(st.url, 'http://localhost:' + (port + 1));
  eq((await get(port + 1, '/')).status, 200);
  const pid = await serverPid('other');
  const s = await dev.stop({ id: 'other' }); eq(s.portFree, true); eq(await reallyFree(port + 1), true);
  eq((await waitGone([pid], 3000)).length, 0);
});

test('path with a space and unicode characters, lan flag, custom command', async () => {
  const port = await freePort();
  const r = await startOk({ id: 'uni', cwd: P.unicode, port, lan: true });
  let st = await waitReady('uni');
  eq(st.port, port); eq((await get(port, '/')).status, 200);
  const ip = (await dev.lanIp()).ip; eq(st.lanUrl, ip ? 'http://' + ip + ':' + port : '');
  const pid = await serverPid('uni');
  eq((await dev.stop({ id: 'uni' })).portFree, true); eq((await waitGone([r.pid, pid], 3000)).length, 0);
  // same folder with a typed command, run directly without a shell
  await startOk({ id: 'uni', cwd: P.unicode, port, cmd: 'node "server.js" --port {port}' });
  st = await waitReady('uni'); eq((await get(port, '/')).status, 200);
  eq(st.log.find((l) => l.startsWith('ARGS ')), 'ARGS ' + JSON.stringify(['--port', String(port)]));
  const pid2 = await serverPid('uni');
  eq((await dev.stop({ id: 'uni' })).portFree, true); eq((await waitGone([pid2], 3000)).length, 0);
});

test('logs: ANSI stripped, 500 kept, 200 in status, throttled events, no secrets', async () => {
  const port = await freePort();
  events.length = 0;
  await startOk({ id: 'chatty', cwd: P.chatty, port });
  await waitReady('chatty');
  await sleep(400);
  const st = await dev.status({ id: 'chatty' });
  eq(st.log.length, 200, 'status carries the last 200 lines');
  const text = st.log.join('\n');
  assert(!text.includes('\u001b') && !/\[\d+(;\d+)*m/.test(text), 'ANSI stripped'); assert(text.includes('line 700 done'), 'last line kept');
  const logEvents = events.filter((e) => e.channel === 'dev:log' && e.payload.id === 'chatty');
  const all = logEvents.flatMap((e) => e.payload.lines);
  for (let n = 1; n <= 700; n++) { if (!all.includes('line ' + n + ' done')) throw new Error('event stream lost line ' + n); }
  assert(logEvents.every((e) => e.payload.line === e.payload.lines.join('\n')), 'line holds the batch');
  for (let i = 0; i < logEvents.length; i++) {
    const inWindow = logEvents.filter((e) => e.at >= logEvents[i].at && e.at < logEvents[i].at + 1000).length;
    assert(inWindow <= 20, 'more than 20 log events in one second: ' + inWindow);
  }
  assert(logEvents.length < 120, 'batched, got ' + logEvents.length + ' events for 700 lines');
  const everything = all.join('\n') + text + JSON.stringify(await dev.list());
  assert(!everything.includes(process.env.ZOT_TEST_SECRET_TOKEN), 'secret from env leaked');
  assert(all.some((l) => l === 'token is ***'), 'secret was masked');
  assert(!everything.includes(process.env.PATH.slice(0, 40)), 'PATH leaked');
  eq((await dev.stop({ id: 'chatty' })).portFree, true);
});

test('static server: files, MIME types, index, 404, no listing', async () => {
  const port = await freePort();
  const r = await startOk({ id: 'static', cwd: P.static, port });
  eq(r.ready, true);
  const st = await dev.status({ id: 'static' }); eq(st.running, true); eq(st.ready, true); eq(st.framework, 'static'); eq(st.url, 'http://localhost:' + port);
  let g = await get(port, '/'); eq(g.status, 200); assert(g.body.includes('STATIC-HOME'), 'index'); eq(g.headers['content-type'], 'text/html; charset=utf-8');
  for (const [p, type] of [['/style.css', 'text/css; charset=utf-8'], ['/app.js', 'text/javascript; charset=utf-8'], ['/data.json', 'application/json; charset=utf-8'], ['/pic.svg', 'image/svg+xml'], ['/index.html?x=1', 'text/html; charset=utf-8']]) {
    g = await get(port, p); eq(g.status, 200, p); eq(g.headers['content-type'], type, p);
  }
  g = await get(port, '/sub/'); eq(g.status, 200); assert(g.body.includes('SUB-INDEX'), 'folder index');
  g = await get(port, '/sub'); eq(g.status, 301); eq(g.headers.location, '/sub/');
  g = await get(port, '/about'); eq(g.status, 200); assert(g.body.includes('ABOUT'), 'clean url');
  g = await get(port, '/empty/'); eq(g.status, 404, 'no directory listing'); assert(!g.body.includes('.keep'), 'no listing');
  g = await get(port, '/missing.html'); eq(g.status, 404); assert(/404/.test(g.body) && /<html/.test(g.body), '404 page'); eq(g.headers['content-type'], 'text/html; charset=utf-8');
  g = await get(port, '/.env'); eq(g.status, 404, 'dot files hidden'); assert(!g.body.includes('INSIDE_SECRET'), 'no .env');
  const post = await new Promise((resolve) => { const q = http.request({ host: '127.0.0.1', port, path: '/', method: 'POST', agent: false }, (s) => { s.resume(); resolve(s.statusCode); }); q.on('error', () => resolve(0)); q.end(); });
  eq(post, 405);
  eq(mineOf(await dev.ports({ fresh: true }), port), true, 'static port is marked mine');

  // path traversal
  const winIni = isWin ? fs.readFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'win.ini'), 'utf8').slice(0, 20) : null;
  const attacks = ['/../../Windows/win.ini', '/../secret.txt', '/%2e%2e/secret.txt', '/%2e%2e%2fsecret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/%2e%2e%5csecret.txt',
    '/sub/../../secret.txt', '/sub/%2e%2e/%2e%2e/secret.txt', '/sub/..%5c..%5csecret.txt', '/..\\secret.txt', '/....//secret.txt', '/%252e%252e/secret.txt',
    '/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/%2e%2e/Windows/win.ini', '/..%2f..%2f..%2f..%2f..%2f..%2fWindows%2fwin.ini', '/C:/Windows/win.ini', '/C:%5cWindows%5cwin.ini',
    '//../secret.txt', '/%00/../secret.txt', '/index.html%00.txt', '/%c0%ae%c0%ae/secret.txt', '/%', '/.%2e/secret.txt', '/sub/.../secret.txt', '/index.html::$DATA', '/con'];
  for (const a of attacks) {
    for (const res of [await rawGet(port, a), await get(port, a)]) {
      eq(res.status, 404, 'attack ' + a);
      assert(!res.body.includes('TOP-SECRET-OUTSIDE-ROOT'), 'leaked secret for ' + a);
      if (winIni && winIni.trim()) assert(!res.body.includes(winIni), 'leaked win.ini for ' + a);
    }
  }
  eq((await rawGet(port, 'http://evil.example/../secret.txt')).status, 404, 'absolute-form target');
  g = await get(port, '/'); eq(g.status, 200, 'still serving after the attacks');

  const s = await dev.stop({ id: 'static' }); eq(s.stopped, true); eq(s.portFree, true); eq(await reallyFree(port), true);
  eq((await get(port, '/')).status, 0);
  eq((await dev.stop({ id: 'static' })).stopped, false);
});
function mineOf(res, port) { const e = res.ports.find((x) => x.port === port); return e ? e.mine : null; }

test('static server: a project opened by its 8.3 short path still serves its files', async () => {
  // A folder like C:\Users\RUNNER~1 (GitHub's runners, old tools): the root and each file must be compared in the same form.
  let short = '';
  if (isWin) { try { short = execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'for %I in (.) do @echo %~sI'], { cwd: P.static, encoding: 'utf8', windowsHide: true }).trim(); } catch { /* no cmd */ } }
  if (!short || short.toLowerCase() === P.static.toLowerCase()) { console.log('     (no 8.3 short name for the fixture folder here, skipped)'); return; }
  const port = await freePort();
  const r = await startOk({ id: 'static-short', cwd: short, port });
  eq(r.ready, true);
  const g = await get(port, '/'); eq(g.status, 200, 'index via ' + short); assert(g.body.includes('STATIC-HOME'), 'index');
  eq((await get(port, '/sub/')).status, 200, 'folder index');
  eq((await get(port, '/../secret.txt')).status, 404, 'still nothing outside');
  await dev.stop({ id: 'static-short' });
});

test('ports(): returns fast when the system call hangs, caps and sorts', async () => {
  dev._setPortLister(() => new Promise(() => {}));
  let t0 = Date.now();
  let r = await dev.ports({ timeoutMs: 300 });
  eq(r.ok, true); eq(r.partial, true); eq(r.ports.length, 0); assert(Date.now() - t0 < 2000, 'returned in time');
  dev._setPortLister(() => { throw new Error('boom'); });
  r = await dev.ports({}); eq(r.ok, true); eq(r.partial, true);
  dev._setPortLister(async () => { const l = []; for (let p = 1; p <= 400; p++) l.push({ port: p * 100, pid: p, name: 'x.exe' }, { port: p * 100, pid: p, name: 'x.exe' }); return l; });
  r = await dev.ports({}); eq(r.ports.length, 200, 'capped'); eq(r.ports[0].port, 3000, 'dev ports first'); eq(r.ports[69].port, 9900); eq(r.ports[70].port, 100, 'then the rest'); assert(!r.partial, 'complete');
  dev._setPortLister(null);
  t0 = Date.now();
  r = await dev.ports({ fresh: true }); eq(r.ok, true); assert(Date.now() - t0 < 8000, 'real call within 8 s');
  assert(r.partial || r.ports.length > 0, 'a real machine has listening ports');
  if (isWin) {
    const parsed = dev.parseNetstat('  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1234\r\n  TCP    127.0.0.1:5173         127.0.0.1:60000        ESTABLISHED     77\r\n  TCP    [::]:3000              [::]:0                 ABH\u00d6REN         88\r\n  UDP    0.0.0.0:53   *:*    5');
    eq(JSON.stringify(parsed.map((e) => [e.port, e.pid])), JSON.stringify([[135, 1234], [3000, 88]]));
  }
  eq(dev.parseTasklistCsv('"node.exe","4321","Console","1","50,000 K"\r\n"System","4","Services","0","1 K"').get(4321), 'node.exe');
  const lsof = dev.parseLsof('COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME\nnode    91234 me   23u  IPv6 0x1 0t0  TCP *:3000 (LISTEN)\nnginx   55 root 6u IPv4 0x2 0t0 TCP 127.0.0.1:8080 (LISTEN)');
  eq(JSON.stringify(lsof), JSON.stringify([{ port: 3000, pid: 91234, name: 'node' }, { port: 8080, pid: 55, name: 'nginx' }]));
});

test('lanIp: valid IPv4 or empty, adapter preference', async () => {
  const r = await dev.lanIp(); eq(r.ok, true); eq(typeof r.ip, 'string');
  if (r.ip !== '') { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(r.ip); assert(m && m.slice(1).every((x) => Number(x) <= 255), 'IPv4: ' + r.ip); assert(!r.ip.startsWith('127.'), 'not loopback'); }
  const a = (address, internal) => [{ address, family: 'IPv4', internal: !!internal }];
  eq(dev.pickLanIp({}), ''); eq(dev.pickLanIp({ lo: a('127.0.0.1', true) }), '');
  eq(dev.pickLanIp({ 'vEthernet (WSL)': a('172.20.0.1'), 'Wi-Fi': a('192.168.1.23') }), '192.168.1.23');
  eq(dev.pickLanIp({ 'vEthernet (Default Switch)': a('192.168.99.1'), Ethernet: a('10.0.0.5') }), '10.0.0.5', 'real adapter beats a virtual 192.168');
  eq(dev.pickLanIp({ 'VirtualBox Host-Only': a('192.168.56.1') }), '192.168.56.1', 'virtual is used when it is the only one');
  eq(dev.pickLanIp({ Ethernet: a('84.12.3.4'), 'Wi-Fi': a('10.1.2.3') }), '10.1.2.3', 'private range first');
  eq(dev.pickLanIp({ A: a('172.16.5.5'), B: a('10.9.9.9'), C: a('192.168.0.2') }), '192.168.0.2');
  eq(dev.pickLanIp({ Tailscale: a('100.64.0.1'), 'Docker Desktop': a('172.17.0.1'), eth0: a('172.31.4.4') }), '172.31.4.4');
  eq(dev.pickLanIp({ x: [{ address: 'fe80::1', family: 'IPv6', internal: false }, { address: '169.254.1.1', family: 'IPv4', internal: false }] }), '');
  eq(dev.pickLanIp({ x: [{ address: '192.168.1.9', family: 4, internal: false }] }), '192.168.1.9', 'numeric family');
});

test('register: all channels, handlers never throw, ctx members may be missing', async () => {
  const handlers = {};
  dev.register((ch, fn) => { handlers[ch] = fn; }, {});
  eq(Object.keys(handlers).sort().join(','), 'dev:apps,dev:detect,dev:lanIp,dev:list,dev:ports,dev:start,dev:status,dev:stop');
  for (const [ch, fn] of Object.entries(handlers)) {
    if (ch === 'dev:ports') continue;
    for (const p of [undefined, null, 5, 'x', [], { id: null, cwd: null, port: null }]) { const r = await fn(p); assert(r && typeof r.ok === 'boolean', ch + ' with ' + JSON.stringify(p)); }
  }
  // a ctx whose emit throws must not break anything
  dev.register(() => {}, { emit: () => { throw new Error('window gone'); } });
  const port = await freePort();
  await startOk({ id: 'noctx', cwd: P.static, port }); eq((await get(port, '/')).status, 200); eq((await dev.stop({ id: 'noctx' })).stopped, true);
  dev.register(() => {}, undefined);
  dev.setContext({ emit: (channel, payload) => { events.push({ channel, payload, at: Date.now() }); } });
});

test('5 start/stop cycles on the same port: no leak, no EADDRINUSE', async () => {
  const port = await freePort();
  const pids = [];
  for (let i = 1; i <= 5; i++) {
    const r = await startOk({ id: 'cycle', cwd: P.vite, port });
    const st = await waitReady('cycle'); eq(st.port, port, 'cycle ' + i);
    eq((await get(port, '/')).status, 200, 'cycle ' + i + ' answers');
    const pid = await serverPid('cycle'); assert(pid && !pids.includes(pid), 'a new process each time'); pids.push(pid, r.pid);
    const s = await dev.stop({ id: 'cycle' }); eq(s.stopped, true); eq(s.portFree, true, 'cycle ' + i + ' port free');
    assert(!(await dev.status({ id: 'cycle' })).log.join('\n').includes('EADDRINUSE'), 'EADDRINUSE in cycle ' + i);
  }
  eq((await waitGone(pids, 3000)).length, 0, 'no leaked process'); eq(await reallyFree(port), true);
  eq((await dev.list()).servers.filter((s) => s.id === 'cycle').length, 1, 'one record per id');
});

test('start and stop at the same time, concurrent double start', async () => {
  const port = await freePort();
  const [a, b] = await Promise.all([dev.start({ id: 'race', cwd: P.vite, port }), dev.start({ id: 'race', cwd: P.vite, port })]);
  eq(a.ok, true); eq(b.ok, true); eq(a.pid, b.pid, 'one process for two simultaneous starts'); trackedPids.add(a.pid);
  const pid = await serverPid('race');
  const [s1, s2] = await Promise.all([dev.stop({ id: 'race' }), dev.stop({ id: 'race' })]);
  eq(s1.ok, true); eq(s2.ok, true); eq(await reallyFree(port), true); eq((await waitGone([a.pid, pid], 3000)).length, 0);
});

test('stopAll with three servers leaves no process alive and never throws', async () => {
  const ports = [await freePort(), await freePort(), await freePort()];
  const rs = await Promise.all([
    startOk({ id: 'all-1', cwd: P.vite, port: ports[0] }), startOk({ id: 'all-2', cwd: P.unicode, port: ports[1] }), startOk({ id: 'all-3', cwd: P.static, port: ports[2] }),
  ]);
  await Promise.all(['all-1', 'all-2', 'all-3'].map((id) => waitReady(id)));
  const pids = [rs[0].pid, rs[1].pid, await serverPid('all-1'), await serverPid('all-2')];
  assert(pids.every((p) => p && pidAlive(p)), 'all alive before');
  for (const p of ports) eq((await get(p, '/')).status, 200);
  const [r, r2] = await Promise.all([dev.stopAll(), dev.stopAll()]);
  eq(r.ok, true); eq(r2.ok, true); eq(r.stopped, 3);
  eq((await waitGone(pids, 3000)).length, 0, 'child processes gone');
  for (const p of ports) { eq(await reallyFree(p), true, 'port ' + p + ' free'); eq((await get(p, '/')).status, 0); }
  eq((await dev.list()).servers.filter((s) => s.running).length, 0);
  eq((await dev.stopAll()).stopped, 0, 'nothing left to stop');
  eq(pidAlive(process.pid), true, 'the static server did not kill the app itself');
});

// ------------------------------------------------------------------ runner

let passed = 0;
let total = 0;
let finished = false;

async function cleanup() {
  try { await Promise.race([dev.stopAll(), sleep(8000)]); } catch { /* ignore */ }
  for (const s of [...occupiers]) { try { await closeSrv(s); } catch { /* ignore */ } }
  for (const pid of trackedPids) {
    if (pid === process.pid || !pidAlive(pid)) continue;
    try {
      if (isWin) execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 4000 });
      else process.kill(pid, 'SIGKILL');
    } catch { /* ignore */ }
  }
  for (let i = 0; i < 10; i++) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* retry */ }
    if (!fs.existsSync(tmp)) break;
    await sleep(200);
  }
}

async function finish(code) {
  if (finished) return;
  finished = true;
  await cleanup();
  const left = [...trackedPids].filter((p) => p !== process.pid && pidAlive(p));
  if (left.length) { console.log('FAIL cleanup [processes still alive: ' + left.join(', ') + ']'); code = 1; }
  if (fs.existsSync(tmp)) { console.log('FAIL cleanup [temp folder not removed: ' + tmp + ']'); code = 1; }
  console.log('SUMMARY ' + passed + '/' + total + ' passed');
  process.exit(code);
}

const watchdog = setTimeout(() => { total++; console.log('FAIL watchdog [the suite ran longer than 50 seconds]'); finish(1); }, 50000);
process.on('uncaughtException', (e) => { total++; console.log('FAIL uncaughtException [' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e) + ']'); finish(1); });
process.on('unhandledRejection', (e) => { total++; console.log('FAIL unhandledRejection [' + (e && e.message ? e.message : e) + ']'); finish(1); });
process.on('SIGINT', () => finish(1));

const began = Date.now();
try {
  buildFixtures();
  const selected = tests.filter((t) => !only || t.name.toLowerCase().includes(only));
  for (const t of selected) {
    if (finished) break;
    total++;
    const t0 = Date.now();
    let timer;
    try {
      await Promise.race([t.fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('test timed out after 30 s')), 30000); })]);
      passed++;
      console.log('PASS ' + t.name + ' (' + (Date.now() - t0) + ' ms)');
    } catch (e) {
      console.log('FAIL ' + t.name + ' [' + String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 600) + ']');
      try { await Promise.race([dev.stopAll(), sleep(6000)]); } catch { /* ignore */ }
      dev._setPortLister(null);
    } finally { clearTimeout(timer); }
  }
} catch (e) {
  total++;
  console.log('FAIL setup [' + String((e && e.message) || e) + ']');
}
clearTimeout(watchdog);
if (!finished) {
  console.log('TIME ' + ((Date.now() - began) / 1000).toFixed(1) + ' s');
  await finish(passed === total && total > 0 ? 0 : 1);
}
