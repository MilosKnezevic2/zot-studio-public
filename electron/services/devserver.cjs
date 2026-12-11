'use strict';
// Dev server service: detects how to run a project, starts/stops its dev server on a chosen port,
// lists busy ports and reports the LAN address. See docs/CONTRACT.md ("dev server").
// Every exported function resolves to a plain object and never throws.

const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const { spawn, execFile, execFileSync } = require('node:child_process');

const isWin = process.platform === 'win32';
const MAX_LOG = 500;
const STATUS_LOG = 200;
const MAX_PKG_BYTES = 2 * 1024 * 1024;
const LOG_SLOT_MS = 55; // at most 20 dev:log events per second per server (a little slack for timer jitter)
const READY_POLL_MS = 300;
const READY_MAX_MS = 90000;
const PORTS_CACHE_MS = 2000;
const PORTS_MAX = 200;
const SUBDIRS = ['web', 'app', 'frontend', 'client', 'apps/web'];
const SCRIPT_ORDER = ['dev', 'start', 'serve', 'develop'];
const PMS = ['npm', 'pnpm', 'yarn', 'bun'];

const servers = new Map(); // id -> record
const starting = new Map(); // id -> promise of a start in flight
let ctxRef = null;

// ---------------------------------------------------------------- small helpers

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const errText = (e) => String((e && e.message) || e || 'Unknown error').slice(0, 500);
const fail = (error, extra) => Object.assign({ ok: false, error: String(error) }, extra || {});

function sysExe(name) {
  if (!isWin) return name;
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const full = path.join(root, 'System32', name);
  try { if (fs.existsSync(full)) return full; } catch { /* fall through */ }
  return name;
}

function emit(channel, payload) {
  try { if (ctxRef && typeof ctxRef.emit === 'function') ctxRef.emit(channel, payload); } catch { /* never throw */ }
}
function changed(rec, reason) { emit('dev:changed', { id: rec.id, reason }); }

function setContext(ctx) { ctxRef = ctx || null; }

function run(file, args, timeout) {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (err, stdout) => {
        resolve({ ok: !err, out: String(stdout || '') });
      });
    } catch { resolve({ ok: false, out: '' }); }
  });
}

function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

// ---------------------------------------------------------------- frameworks

const FRAMEWORKS = {
  next: { port: 3000, dep: ['next'], re: /(^|[\s/\\])next(\s|$)/ },
  nuxt: { port: 3000, dep: ['nuxt', 'nuxt3', 'nuxt-edge'], re: /(^|[\s/\\])(nuxt|nuxi)(\s|$)/ },
  remix: { port: 3000, dep: ['@remix-run/dev', '@remix-run/react', '@remix-run/node'], re: /(^|[\s/\\])(remix|remix-serve)(\s|$)/ },
  sveltekit: { port: 5173, dep: ['@sveltejs/kit'], re: /(^|[\s/\\])svelte-kit(\s|$)/ },
  astro: { port: 4321, dep: ['astro'], re: /(^|[\s/\\])astro(\s|$)/ },
  gatsby: { port: 8000, dep: ['gatsby'], re: /(^|[\s/\\])gatsby(\s|$)/ },
  cra: { port: 3000, dep: ['react-scripts'], re: /(^|[\s/\\])(react-scripts|craco|react-app-rewired)(\s|$)/ },
  angular: { port: 4200, dep: ['@angular/cli'], re: /(^|[\s/\\])ng\s+serve(\s|$)/ },
  eleventy: { port: 8080, dep: ['@11ty/eleventy'], re: /(^|[\s/\\])(eleventy|@11ty\/eleventy)(\s|$)/ },
  'vue-cli': { port: 8080, dep: ['@vue/cli-service'], re: /(^|[\s/\\])vue-cli-service(\s|$)/ },
  vite: { port: 5173, dep: ['vite'], re: /(^|[\s/\\])vite(\s|$)/ },
  webpack: { port: 8080, dep: ['webpack-dev-server'], re: /(^|[\s/\\])(webpack-dev-server|webpack\s+serve)(\s|$)/ },
  parcel: { port: 1234, dep: ['parcel', 'parcel-bundler'], re: /(^|[\s/\\])parcel(\s|$)/ },
  static: { port: 8080, dep: [], re: null },
  unknown: { port: 3000, dep: [], re: null },
};
const FW_ORDER = ['next', 'nuxt', 'remix', 'sveltekit', 'astro', 'gatsby', 'cra', 'angular', 'eleventy', 'vue-cli', 'vite', 'webpack', 'parcel'];
// Scripts that run several commands: a flag appended at the end would reach the wrong program.
const COMPLEX_SCRIPT = /&&|\|\||;|\|(?!\|)|\bconcurrently\b|\bnpm-run-all\b|\brun-[ps]\b|\bturbo\b|\bnx\b|\blerna\b/;

function frameworkFromText(text) {
  const s = String(text || '');
  for (const name of FW_ORDER) { if (FRAMEWORKS[name].re && FRAMEWORKS[name].re.test(s)) return name; }
  return null;
}

function frameworkFromDeps(pkg) {
  const deps = Object.assign({}, pkg && typeof pkg.dependencies === 'object' ? pkg.dependencies : null,
    pkg && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : null);
  for (const name of FW_ORDER) { if (FRAMEWORKS[name].dep.some((d) => Object.prototype.hasOwnProperty.call(deps, d))) return name; }
  return null;
}

/** Framework for a package.json object and the script that will run. */
function detectFramework(pkg, scriptText) {
  const fromScript = frameworkFromText(scriptText);
  const fromDeps = frameworkFromDeps(pkg);
  // `vite dev` is also how SvelteKit, Remix and others start: the dependency list is more specific there.
  if (fromScript && fromScript !== 'vite') return fromScript;
  if (fromScript === 'vite') return ['sveltekit', 'remix', 'nuxt'].includes(fromDeps) ? fromDeps : 'vite';
  return fromDeps || 'unknown';
}

/** Port and host flags a framework's own CLI understands. `env` carries extra environment variables. */
function frameworkFlags(framework, port, lan) {
  const p = String(port);
  const out = { args: [], env: {} };
  switch (framework) {
    case 'next': case 'gatsby':
      out.args = ['-p', p]; if (lan) out.args.push('-H', '0.0.0.0'); break;
    case 'vite':
      out.args = ['--port', p, '--strictPort']; if (lan) out.args.push('--host', '0.0.0.0'); break;
    case 'astro': case 'sveltekit': case 'nuxt': case 'remix': case 'angular': case 'vue-cli': case 'webpack':
      out.args = ['--port', p]; if (lan) out.args.push('--host', '0.0.0.0'); break;
    case 'parcel':
      out.args = ['-p', p]; if (lan) out.args.push('--host', '0.0.0.0'); break;
    case 'eleventy':
      out.args = ['--port', p]; break;
    default: break; // cra and unknown: PORT env only
  }
  if (lan && (framework === 'cra' || framework === 'unknown' || framework === 'nuxt')) out.env.HOST = '0.0.0.0';
  return out;
}

// ---------------------------------------------------------------- detect

function readPackageJson(dir) {
  const file = path.join(dir, 'package.json');
  let st;
  try { st = fs.statSync(file); } catch { return { exists: false }; }
  if (!st.isFile()) return { exists: false };
  if (st.size > MAX_PKG_BYTES) return { exists: true, invalid: true, reason: 'package.json is too large to read.' };
  try {
    let text = fs.readFileSync(file, 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const pkg = JSON.parse(text);
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return { exists: true, invalid: true, reason: 'package.json is not valid.' };
    return { exists: true, pkg };
  } catch {
    return { exists: true, invalid: true, reason: 'package.json could not be read (invalid JSON).' };
  }
}

function isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

function detectPackageManager(dir, extraDir) {
  for (const d of [dir, extraDir]) {
    if (!d) continue;
    if (isFile(path.join(d, 'pnpm-lock.yaml'))) return 'pnpm';
    if (isFile(path.join(d, 'yarn.lock'))) return 'yarn';
    if (isFile(path.join(d, 'bun.lockb')) || isFile(path.join(d, 'bun.lock'))) return 'bun';
    if (isFile(path.join(d, 'package-lock.json'))) return 'npm';
  }
  return 'npm';
}

function pickScript(pkg) {
  const scripts = pkg && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  for (const name of SCRIPT_ORDER) {
    if (typeof scripts[name] === 'string' && scripts[name].trim()) return { name, text: scripts[name] };
  }
  return null;
}

function countDeps(pkg) {
  let n = 0;
  for (const k of ['dependencies', 'devDependencies']) { if (pkg && pkg[k] && typeof pkg[k] === 'object') n += Object.keys(pkg[k]).length; }
  return n;
}

function detectDir(dir, rootDir) {
  const base = {
    ok: true, found: false, script: null, cmd: null, framework: null, defaultPort: null,
    packageManager: detectPackageManager(dir, rootDir !== dir ? rootDir : null),
    hasNodeModules: isDir(path.join(dir, 'node_modules')) || (rootDir !== dir && isDir(path.join(rootDir, 'node_modules'))),
    hasPackageJson: false,
  };
  const pj = readPackageJson(dir);
  const hasIndex = isFile(path.join(dir, 'index.html'));
  if (pj.exists) base.hasPackageJson = true;
  if (pj.exists && !pj.invalid) {
    const s = pickScript(pj.pkg);
    if (s) {
      const framework = detectFramework(pj.pkg, s.text);
      return Object.assign(base, {
        found: true, script: s.name, scriptText: String(s.text).slice(0, 500), cmd: base.packageManager + ' run ' + s.name,
        framework, defaultPort: FRAMEWORKS[framework].port, depCount: countDeps(pj.pkg),
      });
    }
    base.reason = 'package.json has no dev, start, serve or develop script.';
  } else if (pj.exists) {
    base.invalidPackageJson = true;
    base.reason = pj.reason;
  } else {
    base.reason = 'No package.json or index.html was found in this folder.';
  }
  if (hasIndex) {
    delete base.reason; // something was found: the folder is served as it is
    return Object.assign(base, { found: true, framework: 'static', defaultPort: FRAMEWORKS.static.port, cmd: 'Built-in static server', builtin: true });
  }
  return base;
}

function detectSync(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return fail('No project folder was given.');
  const root = path.resolve(cwd);
  if (!isDir(root)) return fail('The project folder does not exist: ' + root);
  const top = detectDir(root, root);
  // A root package.json without any start script is the usual shape of a monorepo (it only lists workspaces):
  // the app is one level down. A package.json that cannot be read is reported as it is.
  if (top.found || top.invalidPackageJson) return top;
  for (const sub of SUBDIRS) {
    const dir = path.join(root, ...sub.split('/'));
    if (!isDir(dir)) continue;
    const r = detectDir(dir, root);
    if (r.found) return Object.assign(r, { subdir: sub });
  }
  // A generated static site one level down: tools in the folder build it into site/, dist/, www/ ... (a package.json
  // that only holds the build tools has no dev script). The built pages are served as they are.
  for (const sub of STATIC_SUBDIRS) {
    const dir = path.join(root, sub);
    if (isDir(dir) && isFile(path.join(dir, 'index.html'))) {
      return Object.assign(detectDir(dir, root), { subdir: sub });
    }
  }
  return top;
}
const STATIC_SUBDIRS = ['site', 'www', 'dist', 'build', 'out', '_site'];

async function detect(payload) {
  try { return detectSync(payload && payload.cwd); } catch (e) { return fail('Could not inspect the project: ' + errText(e)); }
}

// One project folder can hold several sites or apps (zot may build a second one in a subfolder). Each one found is
// listed with its folder relative to the project: '' for the project folder itself. Folders that only hold build
// output or assets are skipped, so a public/index.html is not mistaken for a site. Symlinks are not followed.
const APP_SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'public', 'static', 'assets', 'playwright-report',
  'test-results', 'storybook-static', 'vendor', 'tmp', 'temp']);
const APP_NEST = new Set(['apps', 'packages', 'sites', 'projects']);
const MAX_APPS = 24;
const MAX_APP_SCAN = 300;
function appEntry(sub, d) {
  return { sub, cmd: d.cmd || '', framework: d.framework || '', defaultPort: d.defaultPort || null, builtin: !!d.builtin, subdir: d.subdir || '' };
}
// `extra`: folders inside the project the person chose by hand (relative, '/'-separated). They are listed after the
// ones found by the scan, also when they lie deeper than it looks; one that is gone or holds no site is left out.
function listAppsSync(cwd, extra) {
  if (typeof cwd !== 'string' || !cwd.trim()) return fail('No project folder was given.');
  const root = path.resolve(cwd);
  if (!isDir(root)) return fail('The project folder does not exist: ' + root);
  const apps = [];
  const top = detectSync(root);
  // The project folder itself may run an app one level down (web, app, ...): that folder is not listed twice.
  const taken = new Set();
  if (top.ok && top.found) { apps.push(appEntry('', top)); if (top.subdir) taken.add(top.subdir.toLowerCase()); }
  let scanned = 0;
  const visit = (rel, depth) => {
    let ents;
    try { ents = fs.readdirSync(rel ? path.join(root, ...rel.split('/')) : root, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      if (apps.length >= MAX_APPS || scanned >= MAX_APP_SCAN) return;
      if (!e.isDirectory() || e.name.startsWith('.') || APP_SKIP.has(e.name.toLowerCase())) continue;
      const sub = rel ? rel + '/' + e.name : e.name;
      scanned++;
      if (taken.has(sub.toLowerCase())) continue;
      const dir = path.join(root, ...sub.split('/'));
      // The same rules as for the project folder: its own scripts, an app in web/ or app/, or built pages in site/.
      const d = detectSync(dir);
      if (d.ok && d.found) apps.push(appEntry(sub, d));
      else if (depth === 0 && APP_NEST.has(e.name.toLowerCase())) visit(sub, 1);
    }
  };
  visit('', 0);
  for (const x of Array.isArray(extra) ? extra.slice(0, MAX_APPS) : []) {
    const sub = typeof x === 'string' ? x.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
    if (!sub || sub.length > 300 || /^[a-z]:/i.test(sub) || sub.split('/').some(y => !y || y === '.' || y === '..')) continue;
    if (taken.has(sub.toLowerCase()) || apps.some(a => a.sub.toLowerCase() === sub.toLowerCase())) continue;
    const dir = path.join(root, ...sub.split('/'));
    if (!isDir(dir)) continue;
    const d = detectSync(dir);
    if (d.ok && d.found) apps.push(Object.assign(appEntry(sub, d), { chosen: true }));
  }
  return { ok: true, apps };
}
async function apps(payload) {
  try { return listAppsSync(payload && payload.cwd, payload && payload.extra); } catch (e) { return fail('Could not look through the project: ' + errText(e)); }
}

// ---------------------------------------------------------------- ports: free check, owner, listing

function tryListen(port, host) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { try { srv.close(); } catch { /* ignore */ } fin('free'); }, 1500);
    const srv = net.createServer();
    srv.once('error', (e) => { fin(e && e.code === 'EADDRINUSE' ? 'busy' : e && e.code === 'EACCES' ? 'denied' : 'free'); });
    try {
      srv.listen({ port, host, exclusive: true }, () => { srv.close(() => fin('free')); });
    } catch { fin('free'); }
  });
}

/** 'free' | 'busy' | 'denied'. Tries the loopback and the wildcard address of both IP families. */
async function portState(port) {
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) {
    const r = await tryListen(port, host);
    if (r !== 'free') return r;
  }
  return 'free';
}
async function isPortFree(port) { return (await portState(port)) === 'free'; }

async function waitPortFree(port, maxMs) {
  const end = Date.now() + maxMs;
  for (;;) {
    if (await isPortFree(port)) return true;
    if (Date.now() >= end) return false;
    await sleep(120);
  }
}

function ownPorts(exceptId) {
  const set = new Set();
  for (const r of servers.values()) { if (r.running && r.id !== exceptId) { set.add(r.port); set.add(r.requestedPort); } }
  return set;
}

async function suggestPort(port, exceptId) {
  const mine = ownPorts(exceptId);
  for (let p = port + 1, n = 0; p <= 65535 && n < 200; p++, n++) {
    if (mine.has(p)) continue;
    if (await isPortFree(p)) return p;
  }
  for (let p = 3000, n = 0; n < 100; p++, n++) {
    if (p === port || mine.has(p)) continue;
    if (await isPortFree(p)) return p;
  }
  return null;
}

function canConnectHost(port, host, timeout) {
  return new Promise((resolve) => {
    let done = false;
    let sock;
    const fin = (v) => { if (!done) { done = true; clearTimeout(timer); try { sock.destroy(); } catch { /* ignore */ } resolve(v); } };
    const timer = setTimeout(() => fin(false), timeout);
    try {
      sock = net.connect({ port, host });
      sock.once('connect', () => fin(true));
      sock.once('error', () => fin(false));
    } catch { fin(false); }
  });
}
async function canConnect(port, timeout) {
  const r = await Promise.all([canConnectHost(port, '127.0.0.1', timeout || 250), canConnectHost(port, '::1', timeout || 250)]);
  return r[0] || r[1];
}

function parseNetstat(out) {
  const list = [];
  for (const line of String(out).split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t.length < 4 || t[0] !== 'TCP') continue;
    // A listening socket has no remote end. The state word is translated on non-English Windows, so it is not used.
    if (!/^(0\.0\.0\.0|\[::\]|\*):(0|\*)$/.test(t[2])) continue;
    const port = Number(t[1].slice(t[1].lastIndexOf(':') + 1));
    const pid = Number(t[t.length - 1]);
    if (Number.isInteger(port) && port > 0 && Number.isInteger(pid)) list.push({ port, pid, name: '' });
  }
  return list;
}

function parseTasklistCsv(out) {
  const names = new Map();
  for (const line of String(out).split(/\r?\n/)) {
    const m = /^"([^"]*)","(\d+)"/.exec(line.trim());
    if (m) names.set(Number(m[2]), m[1]);
  }
  return names;
}

function parseLsof(out) {
  const list = [];
  for (const line of String(out).split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t.length < 9 || t[0] === 'COMMAND') continue;
    const i = t.indexOf('(LISTEN)');
    const addr = i > 0 ? t[i - 1] : t[t.length - 1];
    const port = Number(addr.slice(addr.lastIndexOf(':') + 1));
    const pid = Number(t[1]);
    if (Number.isInteger(port) && port > 0 && Number.isInteger(pid)) list.push({ port, pid, name: t[0] });
  }
  return list;
}

function winName(name, pid) {
  const n = String(name || '').trim();
  if (!n) return pid === 4 ? 'System' : '';
  if (pid === 0 || pid === 4 || /^(system|idle|system idle process|registry)$/i.test(n)) return n;
  return /\.[a-z0-9]{2,4}$/i.test(n) ? n : n + '.exe';
}

// Fixed script, no user input.
const PS_PORTS = "$ErrorActionPreference='Stop';$n=@{};Get-Process|ForEach-Object{$n[[int]$_.Id]=$_.ProcessName};"
  + "Get-NetTCPConnection -State Listen|ForEach-Object{'{0}|{1}|{2}' -f $_.LocalPort,$_.OwningProcess,$n[[int]$_.OwningProcess]}";

async function listWindowsFast() {
  const [ns, tl] = await Promise.all([run(sysExe('netstat.exe'), ['-ano'], 2500), run(sysExe('tasklist.exe'), ['/FO', 'CSV', '/NH'], 2500)]);
  if (!ns.ok) return null;
  const names = tl.ok ? parseTasklistCsv(tl.out) : new Map();
  return parseNetstat(ns.out).map((e) => ({ port: e.port, pid: e.pid, name: winName(names.get(e.pid), e.pid) }));
}

async function listSystemPorts() {
  if (isWin) {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const r = await run(fs.existsSync(ps) ? ps : 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_PORTS], 4500);
    if (r.ok) {
      const list = [];
      for (const line of r.out.split(/\r?\n/)) {
        const m = /^(\d+)\|(\d+)\|(.*)$/.exec(line.trim());
        if (m) list.push({ port: Number(m[1]), pid: Number(m[2]), name: winName(m[3], Number(m[2])) });
      }
      if (list.length) return list;
    }
    return listWindowsFast();
  }
  const r = await run('lsof', ['-iTCP', '-sTCP:LISTEN', '-P', '-n'], 5000);
  return r.ok || r.out ? parseLsof(r.out) : null;
}

let portLister = listSystemPorts;
let portsCache = null; // { at, list }
let portsInFlight = null;

function sortPorts(list) {
  const seen = new Map();
  for (const e of list) {
    if (!e || !Number.isInteger(e.port) || e.port < 1 || e.port > 65535) continue;
    const prev = seen.get(e.port);
    if (!prev || (!prev.name && e.name)) seen.set(e.port, { port: e.port, pid: Number.isInteger(e.pid) ? e.pid : 0, name: String(e.name || '') });
  }
  const dev = (p) => (p >= 3000 && p <= 9999 ? 0 : 1);
  return [...seen.values()].sort((a, b) => dev(a.port) - dev(b.port) || a.port - b.port);
}

function ownerOf(entry) {
  for (const r of servers.values()) {
    if (!r.running) continue;
    if (r.port === entry.port) return r;
    if (entry.pid && r.kind !== 'static' && (entry.pid === r.pid || entry.pid === r.listenPid)) return r;
  }
  return null;
}
function isMine(entry) { return !!ownerOf(entry); }

async function ports(payload) {
  try {
    const fresh = !!(payload && payload.fresh);
    let limit = Number(payload && payload.timeoutMs);
    limit = Number.isFinite(limit) ? Math.min(7500, Math.max(100, limit)) : 7500;
    let list = !fresh && portsCache && Date.now() - portsCache.at < PORTS_CACHE_MS ? portsCache.list : null;
    let partial = false;
    if (!list) {
      if (!portsInFlight) {
        const lister = portLister;
        portsInFlight = Promise.resolve().then(() => lister()).then((l) => {
          if (Array.isArray(l)) { const sorted = sortPorts(l); portsCache = { at: Date.now(), list: sorted }; return sorted; }
          return null;
        }).catch(() => null);
        const mineFlight = portsInFlight;
        mineFlight.then(() => { if (portsInFlight === mineFlight) portsInFlight = null; });
      }
      let timer;
      const res = await Promise.race([portsInFlight, new Promise((r) => { timer = setTimeout(() => r('timeout'), limit); })]);
      clearTimeout(timer);
      if (res === 'timeout') { portsInFlight = null; partial = true; list = []; } else if (!res) { partial = true; list = []; } else list = res;
    }
    const out = list.map((e) => ({ port: e.port, pid: e.pid, name: e.name, mine: isMine(e) }));
    // Servers we started always show up, even when the system call failed or was cut off.
    for (const r of servers.values()) {
      if (r.running && !out.some((e) => e.port === r.port)) out.push({ port: r.port, pid: r.pid || 0, name: r.kind === 'static' ? 'Zot Studio' : '', mine: true });
    }
    // A port held by one of Studio's own dev servers names that server, so the window can offer to stop it.
    const capped = sortPorts(out).map((e) => {
      const mine = out.find((o) => o.port === e.port).mine;
      const own = mine ? ownerOf(e) : null;
      return own ? { port: e.port, pid: e.pid, name: e.name, mine, serverId: own.id, label: own.label || '' } : { port: e.port, pid: e.pid, name: e.name, mine };
    });
    const res = { ok: true, ports: capped.slice(0, PORTS_MAX) };
    if (partial) res.partial = true;
    if (capped.length > PORTS_MAX) res.truncated = true;
    return res;
  } catch {
    return { ok: true, ports: [], partial: true };
  }
}

/** Who listens on one port: `{ pid, name }` or null. Quick path used for the busy-port message. */
async function portOwner(port) {
  try {
    if (port === undefined || port === null) return null;
    for (const r of servers.values()) {
      if (r.running && r.kind === 'static' && r.port === port) return { pid: process.pid, name: 'Zot Studio' };
    }
    if (isWin) {
      const ns = await run(sysExe('netstat.exe'), ['-ano'], 3000);
      const hit = ns.ok ? parseNetstat(ns.out).find((e) => e.port === port && e.pid > 0) : null;
      if (!hit) return null;
      const tl = await run(sysExe('tasklist.exe'), ['/FI', 'PID eq ' + hit.pid, '/FO', 'CSV', '/NH'], 3000);
      const name = tl.ok ? parseTasklistCsv(tl.out).get(hit.pid) : '';
      return { pid: hit.pid, name: winName(name, hit.pid) };
    }
    const r = await run('lsof', ['-iTCP:' + port, '-sTCP:LISTEN', '-P', '-n'], 3000);
    const hit = parseLsof(r.out).find((e) => e.port === port);
    return hit ? { pid: hit.pid, name: hit.name } : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- LAN address

const VIRTUAL_RE = /vEthernet|VirtualBox|VMware|WSL|Loopback|Hyper-V|docker|tailscale/i;

function pickLanIp(interfaces) {
  const cands = [];
  for (const [name, addrs] of Object.entries(interfaces || {})) {
    for (const a of Array.isArray(addrs) ? addrs : []) {
      if (!a || a.internal) continue;
      if (!(a.family === 'IPv4' || a.family === 4)) continue;
      const ip = String(a.address || '');
      const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
      if (!m || m.slice(1).some((x) => Number(x) > 255)) continue;
      const o1 = Number(m[1]);
      const o2 = Number(m[2]);
      if (o1 === 127 || o1 === 0 || (o1 === 169 && o2 === 254)) continue;
      let score = 3;
      if (o1 === 192 && o2 === 168) score = 0;
      else if (o1 === 10) score = 1;
      else if (o1 === 172 && o2 >= 16 && o2 <= 31) score = 2;
      if (VIRTUAL_RE.test(name)) score += 10;
      cands.push({ ip, score, i: cands.length });
    }
  }
  cands.sort((a, b) => a.score - b.score || a.i - b.i);
  return cands.length ? cands[0].ip : '';
}

async function lanIp() {
  try { return { ok: true, ip: pickLanIp(os.networkInterfaces()) }; } catch { return { ok: true, ip: '' }; }
}

// ---------------------------------------------------------------- custom commands

function validateCustomCommand(cmd) {
  if (typeof cmd !== 'string') return 'The command must be text.';
  if (!cmd.trim()) return 'The command is empty.';
  if (cmd.length > 1000) return 'The command is too long (1000 characters at most).';
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(cmd)) return 'The command contains control characters (tabs or line breaks). Type it on one line.';
  const bad = /[&|<>^`]/.exec(cmd);
  if (bad) return 'The command contains "' + bad[0] + '", which is not allowed. Use one plain command without &, |, >, <, ^ or backticks.';
  if (cmd.includes('%')) return 'The command contains a percent sign. Variables like %VAR% are not allowed.';
  return null;
}

/** Quote-aware split. Returns `{ ok, args }` or `{ ok: false, error }`. Backslashes stay literal (Windows paths). */
function splitCommand(cmd) {
  const problem = validateCustomCommand(cmd);
  if (problem) return fail(problem);
  const args = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (const ch of cmd) {
    if (quote) {
      if (ch === quote) quote = null; else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch; has = true;
    } else if (ch === ' ') {
      if (has || cur) { args.push(cur); cur = ''; has = false; }
    } else { cur += ch; has = true; }
  }
  if (quote) return fail('The command has a quote that is never closed.');
  if (has || cur) args.push(cur);
  if (!args.length) return fail('The command is empty.');
  if (args.some((a) => a.includes('"'))) return fail('The command contains nested quotes, which are not supported.');
  return { ok: true, args };
}

function findProgram(name, cwd, envPath) {
  const hasSep = /[\\/]/.test(name);
  if (!isWin) {
    if (hasSep) { const p = path.resolve(cwd, name); return isFile(p) ? p : null; }
    for (const d of String(envPath || '').split(path.delimiter)) { if (d && isFile(path.join(d, name))) return path.join(d, name); }
    return null;
  }
  const exts = path.extname(name) ? [''] : ['.com', '.exe', '.bat', '.cmd'];
  const dirs = hasSep ? [null] : String(envPath || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    for (const ext of exts) {
      const p = d === null ? path.resolve(cwd, name + ext) : path.join(d.replace(/^"|"$/g, ''), name + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}

function envPathOf(env) {
  for (const k of Object.keys(env)) { if (k.toUpperCase() === 'PATH') return env[k]; }
  return '';
}

function winQuote(token) {
  return /^[A-Za-z0-9_\-.:\\/@+]+$/.test(token) ? token : '"' + token + '"';
}

/** Turns "program + args" into what spawn needs. `.cmd`/`.bat` files go through `cmd.exe /d /s /c`, everything else runs directly. */
function toSpawn(program, args) {
  if (isWin && /\.(cmd|bat)$/i.test(program)) {
    // Every token is either fixed text or has passed validateCustomCommand (no cmd metacharacters, no quotes).
    const line = [program, ...args].map(winQuote).join(' ');
    return { file: sysExe('cmd.exe'), args: ['/d', '/s', '/c', '"' + line + '"'], verbatim: true };
  }
  return { file: program, args, verbatim: false };
}

function childEnv(port, extra) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    const up = k.toUpperCase();
    if (up === 'CI' || up === 'ELECTRON_RUN_AS_NODE' || up === 'ELECTRON_NO_ATTACH_CONSOLE') continue;
    if (['PORT', 'BROWSER', 'FORCE_COLOR', 'NO_COLOR'].includes(up)) continue; // set below, avoid case duplicates on Windows
    if (typeof v === 'string') env[k] = v;
  }
  Object.assign(env, extra || {});
  env.PORT = String(port);
  env.BROWSER = 'none';
  env.FORCE_COLOR = '0';
  env.NO_COLOR = '1';
  return env;
}

/**
 * Decides what to run. Returns `{ ok, kind: 'static' | 'process', file, args, verbatim, env, runCwd, display, framework, ... }`.
 * Pure apart from reading the project folder and PATH, so it can be unit-tested.
 */
function buildCommand(opts) {
  const { cwd, port, lan } = opts;
  const det = opts.det || detectSync(cwd);
  if (!det.ok) return det;
  const runCwd = det.subdir ? path.join(path.resolve(cwd), ...det.subdir.split('/')) : path.resolve(cwd);
  const custom = typeof opts.cmd === 'string' && opts.cmd.trim() ? opts.cmd.trim() : null;
  if (opts.cmd !== undefined && opts.cmd !== null && typeof opts.cmd !== 'string') return fail('The command must be text.');

  let pm = det.packageManager || 'npm';
  let script = det.script;
  let rawArgs = null;
  const extraEnv = {};

  if (custom && !(det.builtin && custom === det.cmd)) {
    const sp = splitCommand(custom);
    if (!sp.ok) return sp;
    const args = sp.args.slice();
    while (args.length > 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(args[0])) {
      const t = args.shift();
      extraEnv[t.slice(0, t.indexOf('='))] = t.slice(t.indexOf('=') + 1);
    }
    const head = args[0].toLowerCase().replace(/\.(cmd|exe)$/, '');
    const pj = readPackageJson(runCwd);
    const scripts = pj.pkg && pj.pkg.scripts && typeof pj.pkg.scripts === 'object' ? pj.pkg.scripts : {};
    const has = (n) => typeof scripts[n] === 'string' && Object.prototype.hasOwnProperty.call(scripts, n);
    if (PMS.includes(head) && args.length === 3 && args[1] === 'run') {
      if (!/^[A-Za-z0-9_:.\-]+$/.test(args[2]) || !has(args[2])) return fail('There is no "' + args[2].slice(0, 60) + '" script in package.json.');
      pm = head; script = args[2];
    } else if (PMS.includes(head) && args.length === 2 && /^[A-Za-z0-9_:.\-]+$/.test(args[1]) && has(args[1])) {
      pm = head; script = args[1];
    } else {
      rawArgs = args;
    }
    if (!rawArgs) {
      const text = String(scripts[script]);
      det.framework = detectFramework(pj.pkg, text);
      det.scriptText = text;
    }
  } else if (det.framework === 'static') {
    return { ok: true, kind: 'static', runCwd, framework: 'static', display: 'Built-in static server', det };
  } else if (!det.found) {
    return fail(det.reason ? det.reason + ' Type the command that starts this project.' : 'Could not find out how to start this project.');
  }

  const basePath = envPathOf(process.env);

  if (rawArgs) {
    const framework = frameworkFromText(rawArgs.join(' ')) || 'unknown';
    const flags = frameworkFlags(framework, port, lan);
    let args = rawArgs.map((a) => a.split('{port}').join(String(port)));
    const mentionsPort = rawArgs.some((a) => a.includes('{port}') || /^(--port(=.*)?|-p)$/.test(a));
    if (!mentionsPort && !COMPLEX_SCRIPT.test(rawArgs.join(' '))) args = args.concat(flags.args);
    const program = findProgram(args[0], runCwd, basePath);
    if (!program) return fail('The program "' + args[0].slice(0, 80) + '" was not found. Check the command.');
    if (isWin && !/\.(exe|com|cmd|bat)$/i.test(program)) return fail('"' + path.basename(program).slice(0, 80) + '" is not a program that can be started directly.');
    const sp = toSpawn(program, args.slice(1));
    return Object.assign(sp, {
      ok: true, kind: 'process', runCwd, framework, det, custom: true,
      env: childEnv(port, Object.assign({}, flags.env, extraEnv)),
      display: [path.basename(args[0]), ...args.slice(1)].join(' '),
    });
  }

  // Package manager + script name: both come from fixed lists / validated names, never free text.
  const framework = det.framework || 'unknown';
  const flags = frameworkFlags(framework, port, lan);
  const extra = COMPLEX_SCRIPT.test(String(det.scriptText || '')) ? [] : flags.args;
  let note = null;
  let program = findProgram(pm, runCwd, basePath);
  if (!program && pm !== 'npm') {
    note = pm + ' is not installed, using npm instead.';
    pm = 'npm';
    program = findProgram('npm', runCwd, basePath);
  }
  if (!program) program = isWin ? pm + '.cmd' : pm;
  // npm needs "--" before script arguments; pnpm, yarn and bun pass them through as they are.
  const args = ['run', script].concat(extra.length ? (pm === 'npm' ? ['--'] : []).concat(extra) : []);
  const sp = toSpawn(program, args);
  return Object.assign(sp, {
    ok: true, kind: 'process', runCwd, framework, det, packageManager: pm, script, note,
    env: childEnv(port, Object.assign({}, flags.env, extraEnv)),
    display: [pm, ...args].join(' '),
  });
}

// ---------------------------------------------------------------- built-in static server

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};
function mimeFor(file) { return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

const NOT_FOUND_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>Page not found</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#111;color:#ddd}'
  + 'main{text-align:center}h1{font-size:56px;margin:0}p{color:#999}</style></head><body><main><h1>404</h1><p>This page does not exist in the project folder.</p></main></body></html>';

/** Maps a request target to path segments below the root, or null when the request must be refused. */
function safeSegments(rawUrl) {
  let p = String(rawUrl || '');
  const q = p.search(/[?#]/);
  if (q >= 0) p = p.slice(0, q);
  if (!p.startsWith('/')) return null;
  try { p = decodeURIComponent(p); } catch { return null; }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(p)) return null;
  p = p.replace(/\\/g, '/');
  const segs = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return null;
    if (seg.startsWith('.') && seg !== '.well-known') return null; // .env, .git and friends are never served
    if (/[:*?"<>|]/.test(seg) || /[. ]$/.test(seg)) return null;
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(seg)) return null;
    segs.push(seg);
  }
  return { segs, dir: p.endsWith('/') };
}

function inside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function createStaticHandler(rootDir) {
  const root = path.resolve(rootDir);
  let realRoot = root;
  // .native, like fs.promises.realpath below: the JS realpathSync keeps 8.3 short names (C:\Users\RUNNER~1), the native one
  // expands them, and the two must agree or every file of a project opened by its short path answers 404.
  try { realRoot = fs.realpathSync.native(root); } catch { /* keep */ }

  const send404 = (req, res) => {
    let body = NOT_FOUND_PAGE;
    try {
      const custom = path.join(root, '404.html');
      const st = fs.statSync(custom);
      if (st.isFile() && st.size < 1024 * 1024) body = fs.readFileSync(custom, 'utf8');
    } catch { /* built-in page */ }
    const buf = Buffer.from(body, 'utf8');
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : buf);
  };

  const statFile = async (p) => { try { return await fs.promises.stat(p); } catch { return null; } };

  return async function handler(req, res) {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method not allowed');
        return;
      }
      const parsed = safeSegments(req.url);
      if (!parsed) { send404(req, res); return; }
      let file = path.join(root, ...parsed.segs);
      if (!inside(root, file)) { send404(req, res); return; }
      let st = await statFile(file);
      if (st && st.isDirectory()) {
        if (!parsed.dir && parsed.segs.length) {
          const q = String(req.url).indexOf('?');
          res.writeHead(301, { Location: '/' + parsed.segs.map(encodeURIComponent).join('/') + '/' + (q >= 0 ? String(req.url).slice(q) : ''), 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        file = path.join(file, 'index.html');
        st = await statFile(file);
      } else if (!st && parsed.segs.length && !parsed.dir && !path.extname(file)) {
        file += '.html';
        st = await statFile(file);
      }
      if (!st || !st.isFile()) { send404(req, res); return; }
      let real;
      try { real = await fs.promises.realpath(file); } catch { send404(req, res); return; }
      if (!inside(realRoot, real)) { send404(req, res); return; } // a link that points outside the project
      const headers = {
        'Content-Type': mimeFor(file), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(),
      };
      let startAt = 0;
      let endAt = st.size - 1;
      let status = 200;
      const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      if (range && st.size > 0 && (range[1] || range[2])) {
        if (range[1]) { startAt = Number(range[1]); if (range[2]) endAt = Math.min(Number(range[2]), st.size - 1); } else startAt = Math.max(0, st.size - Number(range[2]));
        if (!(startAt <= endAt) || startAt >= st.size) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + st.size });
          res.end();
          return;
        }
        status = 206;
        headers['Content-Range'] = 'bytes ' + startAt + '-' + endAt + '/' + st.size;
      }
      headers['Content-Length'] = st.size === 0 ? 0 : endAt - startAt + 1;
      res.writeHead(status, headers);
      if (req.method === 'HEAD' || st.size === 0) { res.end(); return; }
      const stream = fs.createReadStream(file, { start: startAt, end: endAt });
      stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
      res.on('close', () => { try { stream.destroy(); } catch { /* ignore */ } });
      stream.pipe(res);
    } catch {
      try { if (!res.headersSent) send404(req, res); else res.destroy(); } catch { /* ignore */ }
    }
  };
}

function listenHttp(handler, port, host) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.on('clientError', (_e, socket) => { try { socket.destroy(); } catch { /* ignore */ } });
    srv.once('error', (e) => resolve({ error: e }));
    try { srv.listen({ port, host, exclusive: true }, () => { srv.removeAllListeners('error'); srv.on('error', () => {}); resolve({ srv }); }); } catch (e) { resolve({ error: e }); }
  });
}

function closeHttp(srv) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 2000);
    try {
      srv.close(() => { clearTimeout(t); resolve(); });
      if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
    } catch { clearTimeout(t); resolve(); }
  });
}

// ---------------------------------------------------------------- records, logs, readiness

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)?|[PX^_][^\x1B]*(?:\x1B\\)?|[@-Z\\-_]|[()][0-9A-B])/g;
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\x00-\x08\x0B-\x1F\x7F]/g;

function stripAnsi(s) { return String(s).replace(ANSI_RE, '').replace(CTRL_RE, ''); }

function secretValues(env) {
  const out = [];
  for (const [k, v] of Object.entries(env || {})) {
    if (out.length >= 60) break;
    if (typeof v === 'string' && v.length >= 8 && /KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH/i.test(k)) out.push(v);
  }
  return out.sort((a, b) => b.length - a.length);
}

function newRecord(id, o) {
  let resolveReady;
  let resolveExit;
  const rec = {
    id, cwd: o.cwd, runCwd: o.runCwd, kind: o.kind, framework: o.framework, cmd: o.display, lan: !!o.lan, label: o.label || '',
    port: o.port, requestedPort: o.port, pid: null, listenPid: null, child: null, httpServers: null,
    running: true, ready: false, startedAt: new Date().toISOString(), startedMs: Date.now(), readyAt: null,
    log: [], pending: [], emitTimer: null, lastEmit: 0, bufs: { out: '', err: '' }, secrets: o.secrets || [],
    error: null, needsInstall: false, exitCode: null, stopRequested: false, stopPromise: null, finalized: false,
    pollTimer: null, closeTimer: null, det: o.det || null, packageManager: o.packageManager || 'npm',
  };
  rec.readyP = new Promise((r) => { resolveReady = r; });
  rec.exitP = new Promise((r) => { resolveExit = r; });
  rec.resolveReady = resolveReady;
  rec.resolveExit = resolveExit;
  return rec;
}

function flushLog(rec) {
  if (rec.emitTimer) { clearTimeout(rec.emitTimer); rec.emitTimer = null; }
  if (!rec.pending.length) return;
  const lines = rec.pending;
  rec.pending = [];
  rec.lastEmit = Date.now();
  // seq = number of the first line. dev:status carries logSeq (lines so far), so a listener can tell which
  // lines it already got with the status and never shows one twice.
  emit('dev:log', { id: rec.id, line: lines.join('\n'), lines, seq: rec.total - lines.length });
}

function addLine(rec, raw) {
  let line = String(raw);
  const cr = line.lastIndexOf('\r');
  if (cr >= 0) line = cr === line.length - 1 ? line.slice(line.lastIndexOf('\r', cr - 1) + 1, cr) : line.slice(cr + 1); // progress bars: keep the last redraw
  line = stripAnsi(line).replace(/\s+$/, '');
  for (const s of rec.secrets) { if (line.includes(s)) line = line.split(s).join('***'); }
  if (line.length > 2000) line = line.slice(0, 2000) + ' ...';
  rec.log.push(line);
  rec.total = (rec.total || 0) + 1;
  if (rec.log.length > MAX_LOG) rec.log.splice(0, rec.log.length - MAX_LOG);
  rec.pending.push(line);
  if (!rec.emitTimer) {
    const wait = rec.lastEmit + LOG_SLOT_MS - Date.now();
    if (wait <= 0) flushLog(rec);
    else { rec.emitTimer = setTimeout(() => { rec.emitTimer = null; flushLog(rec); }, wait); }
  }
  if (line) inspectLine(rec, line);
}

function onChunk(rec, which, chunk) {
  let buf = rec.bufs[which] + chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    addLine(rec, buf.slice(0, i));
    buf = buf.slice(i + 1);
  }
  if (buf.length > 65536) { addLine(rec, buf); buf = ''; }
  rec.bufs[which] = buf;
}

const URL_RE = /(https?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/i;
const urlOf = (rec) => (rec.https ? 'https' : 'http') + '://localhost:' + rec.port;
const READY_RE = /\bready\b|compiled|Local:/i;

function inspectLine(rec, line) {
  if (!rec.running || rec.kind === 'static') return;
  if (/^\s*(>|\[studio\])/.test(line)) return; // npm's echo of the script and our own notes say nothing about readiness
  const m = URL_RE.exec(line);
  if (m) {
    const p = Number(m[2]);
    const valid = Number.isInteger(p) && p > 0 && p <= 65535;
    const secure = m[1].toLowerCase() === 'https';
    if (!rec.ready) {
      if (valid) rec.https = secure; // the server says how it wants to be reached (self-signed https is common)
      markReady(rec, valid ? p : null, 'log');
    } else if (valid && p !== rec.port && /local/i.test(line)) { rec.port = p; rec.https = secure; changed(rec, 'port'); }
    else if (valid && p === rec.port && secure !== !!rec.https) { rec.https = secure; changed(rec, 'port'); } // found by the port probe first
    return;
  }
  if (!rec.ready && READY_RE.test(line) && !/error|failed|not ready/i.test(line)) markReady(rec, null, 'log');
}

function markReady(rec, port, how) {
  if (!rec.running || rec.ready) return;
  if (port && port !== rec.port) rec.port = port; // the tool picked another port than the one asked for
  rec.ready = true;
  rec.readyAt = new Date().toISOString();
  rec.readyBy = how;
  if (rec.pollTimer) { clearTimeout(rec.pollTimer); rec.pollTimer = null; }
  rec.resolveReady(true);
  changed(rec, 'ready');
  if (rec.kind === 'process') {
    // Remember which process really holds the port, so stop can still reach it if the wrapper dies first.
    const p = rec.port;
    setTimeout(() => {
      if (!rec.running || rec.stopRequested) return;
      portOwner(p).then((o) => { if (o && o.pid && o.pid !== process.pid && rec.running && rec.port === p) rec.listenPid = o.pid; }).catch(() => {});
    }, 150);
  }
}

function pollReady(rec) {
  const tick = async () => {
    rec.pollTimer = null;
    if (!rec.running || rec.ready || rec.stopRequested) return;
    if (Date.now() - rec.startedMs > READY_MAX_MS) {
      addLine(rec, '[studio] The server has not answered on port ' + rec.port + ' after 90 seconds.');
      rec.slow = true;
      changed(rec, 'slow');
      return;
    }
    let up = false;
    try { up = await canConnect(rec.port, 250); } catch { up = false; }
    if (!rec.running || rec.ready || rec.stopRequested) return;
    if (up) { markReady(rec, null, 'tcp'); return; }
    rec.pollTimer = setTimeout(tick, READY_POLL_MS);
  };
  rec.pollTimer = setTimeout(tick, READY_POLL_MS);
}

function installHint(rec) { return 'Dependencies are not installed. Run ' + (rec.packageManager || 'npm') + ' install first.'; }

function explainExit(rec, code, spawnError) {
  if (spawnError) {
    return { error: spawnError.code === 'ENOENT' ? 'The command could not be started: the program was not found.' : 'The command could not be started: ' + errText(spawnError) };
  }
  const lines = rec.log.filter((l) => l && !l.startsWith('[studio]'));
  const text = lines.slice(-60).join('\n');
  const early = !rec.ready || Date.now() - rec.startedMs < 10000;
  const det = rec.det || {};
  const noModules = det.hasPackageJson !== false && det.hasNodeModules === false && rec.kind === 'process';
  if (/EADDRINUSE|address already in use|port \d+ is (already )?in use/i.test(text)) {
    return { error: 'Port ' + rec.requestedPort + ' is already in use, so the server could not start.' };
  }
  const missingTool = /is not recognized as an internal or external command|command not found|: not found|Cannot find module|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|Cannot find package/i.test(text);
  if (early && code !== 0 && noModules && (missingTool || (det.depCount || 0) > 0)) {
    return { error: installHint(rec), needsInstall: true };
  }
  if (/Missing script:|missing script|ERR_PNPM_NO_SCRIPT|Couldn't find a script named|Script not found/i.test(text)) {
    return { error: 'package.json has no script with that name.' };
  }
  const useful = lines.filter((l) => !/^\s*(npm (ERR!|error|notice|warn)|>|at\s|node:internal|Node\.js v|\^+\s*$|\}|\{)/i.test(l) && l.trim().length > 2);
  const pick = [...useful].reverse().find((l) => /error|cannot|failed|unable|missing|invalid|not found|denied|exception/i.test(l)) || useful[useful.length - 1] || '';
  const detail = pick.trim().slice(0, 300);
  if (code === 0 && !rec.ready) return { error: 'The command finished without starting a server.' + (detail ? ' Last output: ' + detail : '') };
  const head = early ? 'The dev server stopped right after starting' : 'The dev server stopped unexpectedly';
  return { error: head + (code !== null && code !== undefined ? ' (exit code ' + code + ')' : '') + (detail ? ': ' + detail : '.') };
}

function finalize(rec, code, spawnError) {
  if (rec.finalized) return;
  rec.finalized = true;
  if (rec.pollTimer) { clearTimeout(rec.pollTimer); rec.pollTimer = null; }
  if (rec.closeTimer) { clearTimeout(rec.closeTimer); rec.closeTimer = null; }
  for (const k of ['out', 'err']) { if (rec.bufs[k]) { const rest = rec.bufs[k]; rec.bufs[k] = ''; addLine(rec, rest); } }
  const wasStop = rec.stopRequested;
  rec.running = false;
  rec.ready = false;
  rec.exitCode = typeof code === 'number' ? code : null;
  rec.lastPid = rec.pid;
  rec.pid = null;
  rec.stoppedAt = new Date().toISOString();
  if (!wasStop) {
    const why = explainExit(rec, rec.exitCode, spawnError);
    rec.error = why.error;
    rec.needsInstall = !!why.needsInstall;
    addLine(rec, '[studio] ' + why.error);
  } else {
    addLine(rec, '[studio] Server stopped.');
  }
  flushLog(rec);
  rec.child = null;
  rec.resolveExit(true);
  rec.resolveReady(false);
  changed(rec, wasStop ? 'exit' : 'error');
}

function lanUrlFor(rec) {
  if (!rec.running || !rec.lan) return '';
  const ip = pickLanIp(os.networkInterfaces());
  return ip ? (rec.https ? 'https' : 'http') + '://' + ip + ':' + rec.port : '';
}

function serialise(rec, withLog) {
  const o = {
    id: rec.id, running: rec.running, port: rec.port, requestedPort: rec.requestedPort, pid: rec.pid, startedAt: rec.startedAt,
    ready: rec.ready, url: rec.running ? urlOf(rec) : '', lanUrl: '', lan: rec.lan,
    cwd: rec.cwd, cmd: rec.cmd, framework: rec.framework, kind: rec.kind, stopping: !!rec.stopPromise, label: rec.label || '',
    error: rec.error, needsInstall: rec.needsInstall, exitCode: rec.exitCode,
  };
  try { o.lanUrl = lanUrlFor(rec); } catch { o.lanUrl = ''; }
  if (withLog) { o.log = rec.log.slice(-STATUS_LOG); o.logSeq = rec.total || 0; }
  return o;
}

// ---------------------------------------------------------------- start

function normalisePort(port) {
  let n = port;
  if (typeof n === 'string' && /^\d{1,5}$/.test(n.trim())) n = Number(n.trim());
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1024 || n > 65535) return null;
  return n;
}

function normaliseId(payload) {
  const id = payload && payload.id;
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  if (typeof id === 'string' && id.trim() && id.length <= 300) return id;
  return null;
}

async function start(payload) {
  try {
    const p = payload || {};
    const id = normaliseId(p) || (typeof p.cwd === 'string' && p.cwd.trim() && p.cwd.length <= 300 ? p.cwd : null);
    if (!id) return fail('No project was given to start.');
    if (starting.has(id)) return await starting.get(id);
    const job = startInner(id, p).catch((e) => fail('The dev server could not be started: ' + errText(e)));
    starting.set(id, job);
    try { return await job; } finally { if (starting.get(id) === job) starting.delete(id); }
  } catch (e) {
    return fail('The dev server could not be started: ' + errText(e));
  }
}

async function startInner(id, p) {
  const prev = servers.get(id);
  if (prev && prev.stopPromise) { try { await prev.stopPromise; } catch { /* ignore */ } }
  if (prev && prev.running) {
    return { ok: true, port: prev.port, pid: prev.pid, already: true, ready: prev.ready, url: urlOf(prev) };
  }
  if (typeof p.cwd !== 'string' || !p.cwd.trim()) return fail('No project folder was given.');
  const cwd = path.resolve(p.cwd);
  if (!isDir(cwd)) return fail('The project folder does not exist: ' + cwd);
  const port = normalisePort(p.port);
  if (port === null) return fail('The port must be a whole number between 1024 and 65535.');
  const lan = !!p.lan;

  const plan = buildCommand({ cwd, cmd: p.cmd, port, lan });
  if (!plan.ok) return plan;

  // Is the port taken? First by one of our own servers, then by anything else on the machine.
  for (const r of servers.values()) {
    if (r.running && r.id !== id && (r.port === port || r.requestedPort === port)) {
      return fail('Port ' + port + ' is already used by ' + (r.label ? 'the dev server of ' + r.label : 'another dev server') + ' in Zot Studio.', {
        busyBy: { pid: r.pid || process.pid, name: 'Zot Studio', id: r.id, label: r.label || '', studio: true }, suggestion: await suggestPort(port, id),
      });
    }
  }
  const state = await portState(port);
  if (state !== 'free') {
    const [owner, suggestion] = await Promise.all([state === 'busy' ? portOwner(port) : null, suggestPort(port, id)]);
    if (state === 'denied' && !owner) {
      return fail('Port ' + port + ' is reserved by the system and cannot be used.', { busyBy: null, suggestion });
    }
    const who = owner ? (owner.name || 'another program') + ' (pid ' + owner.pid + ')' : 'another program';
    return fail('Port ' + port + ' is already used by ' + who, { busyBy: owner || null, suggestion });
  }

  const rec = newRecord(id, {
    cwd, runCwd: plan.runCwd, kind: plan.kind, framework: plan.framework, display: plan.display, lan, port,
    det: plan.det, packageManager: plan.packageManager || (plan.det && plan.det.packageManager), secrets: plan.env ? secretValues(plan.env) : [],
    // What the person calls it ("TestStudio / auto-limar"): shown in lists and in "port is used by" messages.
    label: typeof p.label === 'string' ? p.label.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) : '',
  });

  if (plan.kind === 'static') return startStatic(rec);

  let child;
  try {
    child = spawn(plan.file, plan.args, {
      cwd: plan.runCwd, env: plan.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      windowsVerbatimArguments: !!plan.verbatim, detached: !isWin, shell: false,
    });
  } catch (e) {
    return fail(explainExit(rec, null, e).error);
  }
  if (!child || !child.pid) {
    const err = await new Promise((resolve) => {
      if (!child) { resolve(null); return; }
      child.once('error', resolve);
      setTimeout(() => resolve(null), 500);
    });
    return fail(explainExit(rec, null, err || { code: 'ENOENT' }).error);
  }

  rec.child = child;
  rec.pid = child.pid;
  servers.set(id, rec);
  addLine(rec, '[studio] ' + rec.cmd + '  (port ' + port + ')');
  if (plan.note) addLine(rec, '[studio] ' + plan.note);

  for (const [which, stream] of [['out', child.stdout], ['err', child.stderr]]) {
    if (!stream) continue;
    try { stream.setEncoding('utf8'); } catch { /* ignore */ }
    stream.on('data', (d) => { try { onChunk(rec, which, d); } catch { /* ignore */ } });
    stream.on('error', () => {});
  }
  child.on('error', (e) => { try { finalize(rec, null, rec.pid && pidAlive(rec.pid) ? null : e); } catch { /* ignore */ } });
  child.on('exit', (code) => {
    // Wait a moment for the rest of the output, it explains why the process ended.
    rec.exitCodePending = code;
    if (!rec.closeTimer && !rec.finalized) rec.closeTimer = setTimeout(() => { rec.closeTimer = null; finalize(rec, code); }, 400);
  });
  child.on('close', (code) => { try { finalize(rec, typeof code === 'number' ? code : rec.exitCodePending); } catch { /* ignore */ } });

  changed(rec, 'start');
  pollReady(rec);

  let wait = Number(p.waitMs);
  wait = Number.isFinite(wait) ? Math.min(20000, Math.max(0, wait)) : 3000;
  let timer;
  await Promise.race([rec.readyP, rec.exitP, new Promise((r) => { timer = setTimeout(r, wait); })]);
  clearTimeout(timer);
  if (!rec.running && !rec.stopRequested) {
    const out = fail(rec.error || 'The dev server stopped right after starting.', { log: rec.log.slice(-30), exitCode: rec.exitCode });
    if (rec.needsInstall) out.needsInstall = true;
    return out;
  }
  return { ok: true, port: rec.port, pid: rec.pid, ready: rec.ready, url: urlOf(rec) };
}

async function startStatic(rec) {
  const handler = createStaticHandler(rec.runCwd);
  const hosts = rec.lan ? ['::', '0.0.0.0'] : ['127.0.0.1', '::1'];
  const list = [];
  let firstError = null;
  for (const host of hosts) {
    if (rec.lan && list.length) break; // "::" already covers IPv4 as well
    const r = await listenHttp(handler, rec.port, host);
    if (r.srv) list.push(r.srv); else if (!firstError) firstError = r.error;
  }
  if (!list.length) {
    return fail(firstError && firstError.code === 'EADDRINUSE' ? 'Port ' + rec.port + ' is already in use.' : 'The static server could not start: ' + errText(firstError));
  }
  rec.httpServers = list;
  rec.pid = process.pid;
  servers.set(rec.id, rec);
  addLine(rec, '[studio] Serving this folder at http://localhost:' + rec.port + '/');
  changed(rec, 'start');
  rec.ready = true;
  rec.readyAt = new Date().toISOString();
  rec.resolveReady(true);
  changed(rec, 'ready');
  return { ok: true, port: rec.port, pid: rec.pid, ready: true, url: 'http://localhost:' + rec.port, builtin: true };
}

// ---------------------------------------------------------------- stop

function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid || pid === process.pid) { resolve(false); return; }
    if (isWin) {
      try {
        execFile(sysExe('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, (err) => resolve(!err));
      } catch { resolve(false); }
      return;
    }
    const send = (sig) => { try { process.kill(-pid, sig); return true; } catch { try { process.kill(pid, sig); return true; } catch { return false; } } };
    const groupAlive = () => { try { process.kill(-pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; } };
    if (!send('SIGTERM')) { resolve(false); return; }
    const began = Date.now();
    const check = () => {
      if (!groupAlive()) { resolve(true); return; }
      if (Date.now() - began >= 2000) { send('SIGKILL'); resolve(true); return; }
      setTimeout(check, 100);
    };
    setTimeout(check, 100);
  });
}

async function stopRecord(rec) {
  rec.stopRequested = true;
  const port = rec.port;
  const askedPort = rec.requestedPort;
  if (rec.pollTimer) { clearTimeout(rec.pollTimer); rec.pollTimer = null; }
  changed(rec, 'stopping');
  if (rec.kind === 'static') {
    await Promise.all((rec.httpServers || []).map(closeHttp));
    rec.httpServers = null;
    finalize(rec, 0);
  } else {
    const pid = rec.pid;
    const listenPid = rec.listenPid;
    await killTree(pid);
    let timer;
    await Promise.race([rec.exitP, new Promise((r) => { timer = setTimeout(r, 3000); })]);
    clearTimeout(timer);
    if (!rec.finalized) {
      if (pidAlive(pid)) { await killTree(pid); await sleep(300); }
      finalize(rec, null);
    }
    if (!(await waitPortFree(port, 1000)) && listenPid && listenPid !== pid) {
      // The wrapper is gone but the process that held the port survived: stop it too, if it still owns the port.
      const owner = await portOwner(port);
      if (owner && owner.pid === listenPid) await killTree(listenPid);
    }
  }
  let free = await waitPortFree(port, 4000);
  if (free && askedPort !== port) free = await waitPortFree(askedPort, 1000);
  const out = { ok: true, stopped: true, port, portFree: free };
  if (!free) out.warning = 'Port ' + port + ' is still in use by another program.';
  return out;
}

async function stop(payload) {
  try {
    const id = normaliseId(payload || {});
    if (!id) return { ok: true, stopped: false };
    if (starting.has(id)) { try { await starting.get(id); } catch { /* ignore */ } }
    const rec = servers.get(id);
    if (!rec) return { ok: true, stopped: false };
    if (rec.stopPromise) return await rec.stopPromise;
    if (!rec.running) return { ok: true, stopped: false, port: rec.port };
    const job = stopRecord(rec).catch((e) => fail('The dev server could not be stopped: ' + errText(e)));
    rec.stopPromise = job;
    try { return await job; } finally { if (rec.stopPromise === job) rec.stopPromise = null; }
  } catch (e) {
    return fail('The dev server could not be stopped: ' + errText(e));
  }
}

async function stopAll() {
  let count = 0;
  try {
    try { await Promise.all([...starting.values()].map((p) => Promise.resolve(p).catch(() => null))); } catch { /* ignore */ }
    const ids = [...servers.values()].filter((r) => r.running || r.stopPromise).map((r) => r.id);
    const res = await Promise.all(ids.map((id) => stop({ id }).catch(() => null)));
    count = res.filter((r) => r && r.stopped).length;
  } catch { /* never throw */ }
  return { ok: true, stopped: count };
}

/** Last resort when the app process ends without stopAll having finished. Synchronous on purpose. */
function killAllSync() {
  for (const rec of servers.values()) {
    try {
      if (!rec.running) continue;
      if (rec.kind === 'static') { for (const s of rec.httpServers || []) { try { s.close(); } catch { /* ignore */ } } continue; }
      if (!rec.pid) continue;
      if (isWin) execFileSync(sysExe('taskkill.exe'), ['/PID', String(rec.pid), '/T', '/F'], { windowsHide: true, timeout: 3000, stdio: 'ignore' });
      else { try { process.kill(-rec.pid, 'SIGKILL'); } catch { process.kill(rec.pid, 'SIGKILL'); } }
    } catch { /* ignore */ }
  }
}
process.on('exit', killAllSync);

// ---------------------------------------------------------------- status, list, register

async function status(payload) {
  try {
    const id = normaliseId(payload || {});
    const rec = id ? servers.get(id) : null;
    if (!rec) {
      return { ok: true, id: id || null, running: false, port: null, pid: null, startedAt: null, ready: false, url: '', lanUrl: '', log: [], error: null };
    }
    return Object.assign({ ok: true }, serialise(rec, true));
  } catch (e) {
    return fail('Could not read the dev server status: ' + errText(e));
  }
}

async function list() {
  try {
    return { ok: true, servers: [...servers.values()].map((r) => serialise(r, false)) };
  } catch (e) {
    return fail('Could not list the dev servers: ' + errText(e));
  }
}

function register(handle, ctx) {
  setContext(ctx);
  const safe = (fn) => async (payload) => {
    try { return await fn(payload); } catch (e) { return fail(errText(e)); }
  };
  handle('dev:detect', safe(detect));
  handle('dev:apps', safe(apps));
  handle('dev:start', safe(start));
  handle('dev:stop', safe(stop));
  handle('dev:status', safe(status));
  handle('dev:list', safe(list));
  handle('dev:ports', safe(ports));
  handle('dev:lanIp', safe(lanIp));
}

module.exports = {
  register, detect, apps, listAppsSync, start, stop, status, list, ports, lanIp, stopAll,
  // Extra helpers, exported for unit tests and for the main process.
  setContext, killAllSync, isPortFree, portOwner, pickLanIp, detectFramework, frameworkFlags, buildCommand, detectDir,
  splitCommand, validateCustomCommand, stripAnsi, safeSegments, createStaticHandler, mimeFor, sortPorts,
  parseNetstat, parseTasklistCsv, parseLsof,
  _setPortLister(fn) { portLister = typeof fn === 'function' ? fn : listSystemPorts; portsCache = null; portsInFlight = null; },
};
