// @ts-check
// Every channel is either covered by a schema or listed in electron/api/unvalidated.json. The channel list is built
// from main.cjs (literal handle('x:y') calls) and from every service's register(). The services run in a CHILD process
// with the user folders (LOCALAPPDATA, APPDATA, USERPROFILE, ZOT_HOME) pointing into %TEMP%\zot-studio-test, the update
// URL on a closed local port and a fake ctx, so nothing real is written and nothing reaches the network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..', '..');
const require = createRequire(import.meta.url);

// --write-list: rewrites electron/api/unvalidated.json from the current channels and schemas (review the diff).
const WRITE = process.argv[2] === '--write-list';
if (process.argv[2] === '--child') await child(process.argv[3]);
else await parent();

/** The child: registers every service against a recording handle and prints the channel names as JSON into a file. */
/** @param {string} outFile */
async function child(outFile) {
  const root = path.dirname(outFile);
  // Refuse to run when the redirect did not take: a service must never see the real user folders.
  for (const v of [os.homedir(), process.env.LOCALAPPDATA, process.env.APPDATA, process.env.ZOT_HOME]) {
    if (!v || !path.resolve(v).toLowerCase().startsWith(path.resolve(root).toLowerCase())) throw new Error('user folders are not redirected: ' + v);
  }
  const names = mainServiceNames();
  /** @type {string[]} */
  const channels = [];
  /** @type {any} */
  const ctx = {
    testing: true, packaged: true,
    paths: { userData: path.join(root, 'userData'), home: path.join(root, 'home'), zotHome: path.join(root, 'zot-home'), logs: path.join(root, 'userData', 'logs') },
    emit() {}, audit() {}, log() {}, notice() {}, clearNotice() {}, notify() {}, saveState() {}, quit() {},
    zotPath: () => '', state: () => ({ projects: [], settings: {}, ui: {}, taskLists: {} }),
    settings: { get: (/** @type {string} */ _k, /** @type {unknown} */ fb) => fb, set() {}, all: () => ({}) },
    mainWindow: () => null, appVersion: () => '0.0.0', busy: async () => ({ runs: 0, servers: 0 }), idleSeconds: () => 0,
    backupForUpdate: async () => ({}), restoreState() {}, restoreDrafts() {}, openPath: async () => '', showItem() {}, openExternal() {},
    trash: async () => {}, openTerminal: () => false,
  };
  for (const d of ['userData', 'home', 'zot-home']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const loaded = [];
  for (const name of names) {
    const svc = require(path.join(repo, 'electron', 'services', name + '.cjs'));
    svc.register((/** @type {string} */ ch) => { channels.push(ch); }, ctx);
    loaded.push({ name, svc });
  }
  for (const { svc } of loaded) for (const fn of ['stopAll', 'dispose', 'shutdown']) if (typeof svc[fn] === 'function') await Promise.race([svc[fn](), new Promise((r) => setTimeout(r, 6000))]);
  fs.writeFileSync(outFile, JSON.stringify(channels));
  // No process.exit: a service that leaves a timer or a watcher running keeps the child alive and the test fails.
}

/** The service names main.cjs loads, read from its loadServices() so a new service cannot be forgotten here. */
function mainServiceNames() {
  const src = fs.readFileSync(path.join(repo, 'electron', 'main.cjs'), 'utf8');
  const m = /function loadServices\(\) \{\s*for \(const name of \[([^\]]+)\]/.exec(src);
  if (!m) throw new Error('loadServices() list not found in main.cjs');
  return [...m[1].matchAll(/'([\w-]+)'/g)].map((x) => x[1]);
}

async function parent() {
  let n = 0, fails = 0;
  /** @param {string} name @param {unknown} cond @param {unknown} [info] */
  const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
  try {
    // (a) main.cjs: literal registrations only
    const mainSrc = fs.readFileSync(path.join(repo, 'electron', 'main.cjs'), 'utf8');
    const literal = [...mainSrc.matchAll(/(?<![\w.])handle\(\s*'([\w:.-]+)'/g)].map((m) => m[1]);
    const calls = [...mainSrc.matchAll(/(?<![\w.])(?:registry\.)?(?:handle|define)\(/g)].length;
    const other = calls - literal.length;
    ok('C01 main.cjs registers channels only through literal handle(\'x:y\'', other === 0, `${other} other call(s)`);
    ok('C02 main.cjs does not alias or loop over the registry', !/registry\.(handle|define)\b/.test(mainSrc.replace(/const handle = registry\.handle;/, '')));

    // (b) services, in a child process inside a fresh temp folder
    const testRoot = path.join(os.tmpdir(), 'zot-studio-test');
    fs.mkdirSync(testRoot, { recursive: true });
    const root = fs.mkdtempSync(path.join(testRoot, 'api-channels-'));
    const outFile = path.join(root, 'channels.json');
    /** @type {Record<string, string | undefined>} */
    const env = {
      ...process.env,
      ZOT_HOME: path.join(root, 'zot-home'), LOCALAPPDATA: path.join(root, 'localappdata'), APPDATA: path.join(root, 'appdata'),
      USERPROFILE: path.join(root, 'home'), HOME: path.join(root, 'home'), XDG_CONFIG_HOME: path.join(root, 'xdg'),
      ZOT_STUDIO_UPDATE_URL: 'http://127.0.0.1:9/', ZOT_STUDIO_FAKE_ZOT: path.join(repo, 'tools', 'tests', 'fake-zot.cjs'),
    };
    delete env.ZOT_STUDIO_UPDATE_PUBKEY;
    const res = await new Promise((resolve) => {
      let buf = '';
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', outFile], { env, windowsHide: true });
      const t = setTimeout(() => { p.kill(); resolve({ code: -1, buf: buf + ' (timeout)' }); }, 60000);
      p.stdout.on('data', (d) => { buf += d; });
      p.stderr.on('data', (d) => { buf += d; });
      p.on('close', (code) => { clearTimeout(t); resolve({ code, buf }); });
    });
    ok('C03 the services register in a child process that exits on its own', /** @type {any} */ (res).code === 0 && fs.existsSync(outFile), JSON.stringify(res).slice(0, 600));
    /** @type {string[]} */
    const fromServices = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : [];
    ok('C04 the child saw only redirected user folders and registered channels', fromServices.length > 0);

    const all = [...literal, ...fromServices];
    const dup = all.filter((c, i) => all.indexOf(c) !== i);
    ok('C05 no channel is registered twice', dup.length === 0, dup.join(','));
    const channels = [...new Set(all)].sort();
    console.log(`INFO channels: ${channels.length} (${literal.length} literal in main.cjs, ${fromServices.length} from ${mainServiceNames().length} services)`);

    // (c) the list
    const listFile = path.join(repo, 'electron', 'api', 'unvalidated.json');
    /** @type {Set<string>} */
    let covered = new Set();
    const schemaFile = path.join(repo, 'electron', 'api', 'schemas.cjs');
    // Contract (Task 6 creates the file): electron/api/schemas.cjs exports `groups` = [{ map, mode }] and `schemas` = the merged
    // map of all groups; main.cjs attaches them with `for (const g of groups) registry.useSchemas(g.map, { mode: g.mode })`.
    if (fs.existsSync(schemaFile)) covered = new Set(Object.keys(require(schemaFile).schemas || {}));
    if (WRITE) fs.writeFileSync(listFile, JSON.stringify(channels.filter((c) => !covered.has(c)), null, 2) + '\n');
    /** @type {string[]} */
    const listed = JSON.parse(fs.readFileSync(listFile, 'utf8'));
    const sorted = [...listed].sort();
    ok('U01 unvalidated.json is sorted and has no duplicates', JSON.stringify(sorted) === JSON.stringify(listed) && new Set(listed).size === listed.length);
    const gone = listed.filter((c) => !channels.includes(c));
    ok('U02 every listed channel exists', gone.length === 0, gone.join(','));
    const missing = channels.filter((c) => !covered.has(c) && !listed.includes(c));
    ok('U03 every channel without a schema is listed', missing.length === 0, missing.join(','));
    const both = listed.filter((c) => covered.has(c));
    ok('U04 no listed channel has a schema', both.length === 0, both.join(','));
    ok('U05 the list is exactly the channels without a schema', JSON.stringify(listed) === JSON.stringify(channels.filter((c) => !covered.has(c))));
    if (fs.existsSync(schemaFile)) {
      const sch = require(schemaFile);
      const typo = Object.keys(sch.schemas).filter((c) => !channels.includes(c));
      ok('U06 every schema key is a registered channel', typo.length === 0, typo.join(','));
      const noInput = sch.groups.flatMap((/** @type {any} */ g) => Object.entries(g.map)).filter((/** @type {any} */ [, v]) => !v || !v.input || typeof v.input.safeParse !== 'function').map((/** @type {any} */ e) => e[0]);
      ok('U07 every schema entry has an input with safeParse', noInput.length === 0, noInput.join(','));
    }
    fs.rmSync(root, { recursive: true, force: true });
  } catch (e) { fails++; n++; console.log('FAIL unexpected: ' + ((e && /** @type {Error} */ (e).stack) || e)); }
  console.log(`SUMMARY ${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
}
