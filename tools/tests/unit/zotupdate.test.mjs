// @ts-check
// Unit tests for the automatic zot update (zotupdate.cjs, zot-release.cjs, zot-swap.cjs and the start gate in zot-cli.cjs).
// A scripted zot.exe and a local release server (tools/tests/zot-fakes.mjs), all in %TEMP%\zot-studio-test. No network, and
// the real zot is never touched: a run that would look at it is refused by the service itself (test T02).
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT, fakeExe, makeZip, serve } from '../zot-fakes.mjs';

const require = createRequire(import.meta.url);
const zcli = require('../../../electron/zot-cli.cjs');
const R = require('../../../electron/services/zot-release.cjs');
const W = require('../../../electron/services/zot-swap.cjs');
const P = require('../../../electron/services/zot-probe.cjs');
const U = require('../../../electron/services/zotupdate.cjs');

let pass = 0, total = 0;
/** @param {unknown} v @param {string} [w] */
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
/** @param {unknown} a @param {unknown} b @param {string} [w] */
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
/** @param {string} name @param {() => Promise<void>} fn */
async function test(name, fn) {
  total++;
  try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { console.log(`FAIL ${name} [${/** @type {Error} */ (e).message}]`); }
}
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** @param {() => unknown} fn */
async function until(fn, ms = 20000) { for (const t = Date.now(); Date.now() - t < ms; await sleep(40)) if (fn()) return true; return false; }

fs.mkdirSync(ROOT, { recursive: true });
const root = fs.mkdtempSync(path.join(ROOT, 'zotupdate-'));
const gh = await serve();
let n = 0;
/** @type {Array<[string, any]>} */
let events = [];
/** @type {Record<string, unknown>} */
let prefs = {};
/** @type {Record<string, () => Promise<any>>} */
const calls = {};
// A fresh folder with an installed zot, a fresh profile, and the service registered. The timer never fires on its own.
/** @param {Buffer | null} exe */
async function setup(exe, { first = '3600000' } = {}) {
  await U.dispose();
  U._reset();
  U._setFailWait(0);
  const dir = path.join(root, String(++n)), bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const file = path.join(bin, 'zot.exe');
  if (exe) fs.writeFileSync(file, exe);
  process.env.ZOT_STUDIO_TEST_ZOT_EXE = file;
  process.env.ZOT_STUDIO_ZOT_UPDATE_URL = gh.url;
  process.env.ZOT_STUDIO_ZOT_UPDATE_FIRST_MS = first;
  events = []; prefs = {};
  Object.assign(gh.site, { status: 200, stall: false, redirect: '' });
  gh.site.hits.length = 0;
  const ctx = {
    testing: true, packaged: false, paths: { userData: dir }, log() {}, audit() {},
    emit: (/** @type {string} */ c, /** @type {any} */ p) => events.push([c, p]),
    settings: { get: (/** @type {string} */ k, /** @type {unknown} */ fb) => (k in prefs ? prefs[k] : fb) },
  };
  const start = () => U.register((/** @type {string} */ c, /** @type {any} */ f) => { calls[c] = f; }, ctx);
  start();
  return { dir, bin, file, state: path.join(dir, 'zot-update.json'), start, files: () => fs.readdirSync(bin).sort() };
}
/** @param {string} file */
const verOf = (file) => (/ZSV:([\d.]+):/.exec(fs.readFileSync(file, 'latin1').slice(-60)) || [])[1];
/** A real child that runs until end(). @param {string} file */
async function holder(file) {
  const p = spawn(file, ['--wait'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  await new Promise((r) => p.stdout.once('data', r));
  return { p, end: () => new Promise((r) => { p.once('exit', r); p.stdin.end(); }) };
}
zcli.configure({ testing: false, savedPath: () => '' });
zcli._inject({ exec: async () => ({ stdout: 'zot 1.0.0' }), exists: () => false, spawn: (/** @type {string} */ _f, /** @type {string[]} */ a) => spawn(a[0], a.slice(1), { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }) });

await test('S01 Windows: a running exe cannot be overwritten or deleted, but it can be renamed and keeps running', async () => {
  const s = await setup(fakeExe('0.5.0'));
  const h = await holder(s.file);
  let over = '', del = '';
  try { fs.writeFileSync(s.file, 'x'); } catch (e) { over = String(/** @type {any} */ (e).code); }
  try { fs.unlinkSync(s.file); } catch (e) { del = String(/** @type {any} */ (e).code); }
  fs.renameSync(s.file, s.file + '.moved');
  const alive = h.p.exitCode === null;
  await h.end();
  ok(over && del && alive, JSON.stringify({ over, del, alive }));
  console.log(`INFO overwrite ${over}, delete ${del}, rename ok`);
});

await test('R01 parseSums reads the Windows line and refuses none, two, a bad hash and an odd version', async () => {
  const h = 'a'.repeat(64), line = `${h}  zot_0.5.13_windows_amd64.zip`;
  eq(R.parseSums(`${h}  zot_0.5.13_linux_amd64.tar.gz\n${line}\n`), { ok: true, sha256: h, name: 'zot_0.5.13_windows_amd64.zip', version: '0.5.13' });
  for (const bad of ['', '<html>', `${line}\n${h}  zot_0.5.14_windows_amd64.zip`, line.slice(1), `${h}  zot_../x_windows_amd64.zip`]) ok(!R.parseSums(bad).ok, bad);
});
await test('R02 fileFromZip reads deflated and stored files; damaged, cut and foreign archives throw', async () => {
  const data = Buffer.from('hello '.repeat(5000));
  for (const store of [false, true]) ok((await R.fileFromZip(makeZip({ a: Buffer.from('1'), 'zot.exe': data }, { store }), 'zot.exe')).equals(data), 'store ' + store);
  const hurt = makeZip({ 'zot.exe': data }, { store: true }); hurt[60] ^= 1;
  const good = makeZip({ 'zot.exe': data });
  for (const z of [hurt, good.subarray(0, 50), Buffer.from('no zip'), makeZip({ 'dir/zot.exe': data })]) {
    let threw = false;
    try { await R.fileFromZip(z, 'zot.exe'); } catch { threw = true; }
    ok(threw, 'must throw');
  }
});
await test('R03 a stalled download ends by itself; a redirect to another host is refused before it is asked', async () => {
  await setup(null);
  gh.publish('0.6.0', fakeExe('0.6.0'));
  const r = await R.readLatest({ base: gh.url });
  if (!r.ok) throw new Error(r.error);
  gh.site.stall = true;
  const d = await R.download(r, { base: gh.url, stallMs: 300 });
  ok(!d.ok && /no data/.test(d.error), JSON.stringify(d));
  gh.site.stall = false; gh.site.redirect = 'http://example.com/x';
  const f = await R.readLatest({ base: gh.url });
  ok(!f.ok && /unexpected address/.test(f.error), JSON.stringify(f));
});

await test('R04 an answer that Electron cut without an error ends the wait', async () => {
  const feed = require('../../../electron/services/update-feed.cjs');
  const stream = new PassThrough();
  const r = feed.readText({ stream, abort() {} }, 100).then(() => 'text', () => 'refused');
  stream.write('half'); stream.destroy();
  eq(await Promise.race([r, sleep(3000).then(() => 'hangs')]), 'refused');
});

await test('T01 a newer zot is installed by itself: event, state, previous exe kept, nothing else left', async () => {
  const s = await setup(fakeExe('0.5.0'), { first: '20' });
  gh.publish('0.6.0', fakeExe('0.6.0'));
  ok(await until(() => events.length), 'no event: ' + JSON.stringify(U._status()));
  eq(events, [['zotUpdate:done', { version: '0.6.0', from: '0.5.0' }]]);
  eq([verOf(s.file), verOf(path.join(s.bin, 'zot.studio-prev.exe')), s.files()], ['0.6.0', '0.5.0', ['zot.exe', 'zot.studio-prev.exe']]);
  const st = await calls['zotUpdate:status']();
  eq([st.enabled, st.on, st.state, st.version, st.last.version, st.last.from], [true, true, 'current', '0.6.0', '0.6.0', '0.5.0']);
  await U.run();
  eq([gh.site.hits.filter((h) => h.endsWith('.zip')).length, events.length], [1, 1], 'an up to date zot downloads nothing');
});
await test('T02 without a test server or with an exe outside the test folder it is off and never looks', async () => {
  const s = await setup(fakeExe('0.5.0'));
  await U.dispose();
  for (const [k, v] of [['ZOT_STUDIO_ZOT_UPDATE_URL', ''], ['ZOT_STUDIO_ZOT_UPDATE_URL', 'https://github.com/'], ['ZOT_STUDIO_TEST_ZOT_EXE', 'C:\\Windows\\zot.exe'], ['ZOT_STUDIO_TEST_ZOT_EXE', '']]) {
    const old = process.env[k]; process.env[k] = v;
    s.start();
    eq((await calls['zotUpdate:status']()).enabled, false, k + '=' + v);
    process.env[k] = old;
  }
  eq(gh.site.hits, []);
});
await test('T03 while a run is active nothing is swapped; it goes in when the last run ends', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0'));
  const a = zcli.spawnZot([s.file, '--wait']), b = zcli.spawnZot([s.file, '--wait']);
  await U.run();
  eq([verOf(s.file), U._status().state, events.length], ['0.5.0', 'waiting', 0]);
  await U.run();
  eq(gh.site.hits.filter((h) => h.endsWith('.zip')).length, 1, 'a waiting version is not downloaded again');
  a.stdin.end(); await new Promise((r) => a.once('exit', r)); await sleep(200);
  eq(verOf(s.file), '0.5.0', 'one run is still active');
  b.stdin.end();
  ok(await until(() => events.length), 'not installed after the last run');
  eq(verOf(s.file), '0.6.0');
});
await test('T04 a start during the swap waits and then runs; a hold ends by itself; no hold while something runs', async () => {
  const free = zcli.holdStarts(60000) || (() => { throw new Error('no hold'); });
  let went = false;
  const w = zcli.whenFree().then(() => { went = true; });
  await sleep(60);
  ok(!went && zcli.holdStarts() === null, 'held');
  free(); await w;
  ok(went, 'released');
  zcli.holdStarts(50); const t = Date.now(); await zcli.whenFree();
  ok(Date.now() - t < 2000, 'the limit ends a hold');
  const s = await setup(fakeExe('0.5.0')), c = zcli.spawnZot([s.file, '--wait']);
  eq(zcli.holdStarts(), null);
  c.stdin.end(); await new Promise((r) => c.once('exit', r));
  const bad = zcli.spawnZot([path.join(s.bin, 'missing.exe')]);
  await new Promise((r) => bad.once('error', r));
  const again = zcli.holdStarts(); ok(again, 'a start that failed does not count as running'); if (again) again();
});
await test('T05 a zot in a terminal keeps running through two updates, and its old files go later', async () => {
  const s = await setup(fakeExe('0.5.0'));
  const h = await holder(s.file);
  gh.publish('0.6.0', fakeExe('0.6.0')); await U.run();
  gh.publish('0.6.1', fakeExe('0.6.1')); await U.run();
  eq([verOf(s.file), h.p.exitCode, s.files().length], ['0.6.1', null, 3], s.files().join());
  await h.end();
  gh.publish('0.6.2', fakeExe('0.6.2')); await U.run();
  eq([verOf(s.file), s.files()], ['0.6.2', ['zot.exe', 'zot.studio-prev.exe']]);
});
await test('T06 a zot that fails after the swap is rolled back, and left alone after three tries', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0', 'deadhere'));
  await U.run();
  eq([verOf(s.file), s.files(), events.length], ['0.5.0', ['zot.exe'], 0]);
  ok(/zot 0\.5\.0 is back in use/.test(U._status().error || ''), JSON.stringify(U._status()));
  await U.run(); await U.run();
  const zips = () => gh.site.hits.filter((h) => h.endsWith('.zip')).length;
  eq(zips(), 3);
  await U.run();
  eq([zips(), verOf(s.file)], [3, '0.5.0'], 'no fourth download');
  gh.publish('0.6.1', fakeExe('0.6.1')); await U.run();
  eq([verOf(s.file), W.readState(s.state).failed], ['0.6.1', {}], 'the next version goes in');
});
await test('T07 a zot that does not start, lacks an option, has another version or a wrong checksum never goes in', async () => {
  const s = await setup(fakeExe('0.5.0'));
  /** @type {Array<[string, Buffer, any, RegExp]>} */
  const cases = [
    ['0.6.1', fakeExe('0.6.1', 'dead'), {}, /did not start/], ['0.6.2', fakeExe('0.6.2', 'noflag'), {}, /does not know --ext/],
    ['0.6.3', fakeExe('0.5.9'), {}, /did not start/], ['0.6.4', fakeExe('0.6.4'), { sums: 'b'.repeat(64) }, /does not match its checksum/],
    ['0.6.5', fakeExe('0.6.5'), { zip: Buffer.from('not a zip') }, /not a zip/],
  ];
  for (const [v, exe, o, why] of cases) {
    gh.publish(v, exe, o); await U.run();
    ok(why.test(U._status().error || ''), v + ' ' + JSON.stringify(U._status()));
    eq([verOf(s.file), s.files()], ['0.5.0', ['zot.exe']], v);
  }
  const before = gh.site.hits.length;
  gh.publish('0.6.2', fakeExe('0.6.2')); await U.run();
  eq(gh.site.hits.length - before, 1, 'a zot without a needed option is not downloaded again');
});
await test('T08 a file changed on disk while it waits is thrown away', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0'));
  const c = zcli.spawnZot([s.file, '--wait']);
  await U.run();
  fs.appendFileSync(path.join(s.bin, 'zot.studio-new.exe'), 'ZSV:0.6.0:ok;');
  c.stdin.end(); await new Promise((r) => c.once('exit', r));
  ok(await until(() => !U._pending()), 'still pending');
  await sleep(100);
  eq([verOf(s.file), events.length, s.files()], ['0.5.0', 0, ['zot.exe']]);
});
await test('T09 a swap that a crash stopped is repaired at the next start, at each of its steps', async () => {
  const prev = (/** @type {string} */ f) => W.names(f).prev;
  /** @type {Array<[string, (f: string) => void, string]>} */
  const steps = [
    ['before the first rename', () => {}, '0.5.0'],
    ['between the renames', (f) => { fs.renameSync(f, prev(f)); fs.writeFileSync(W.names(f).fresh, fakeExe('0.6.0')); }, '0.5.0'],
    ['after both, new zot works', (f) => { fs.renameSync(f, prev(f)); fs.writeFileSync(f, fakeExe('0.6.0')); }, '0.6.0'],
    ['the person installed another zot meanwhile', (f) => { fs.renameSync(f, prev(f)); fs.writeFileSync(f, fakeExe('0.7.0')); }, '0.7.0'],
    ['broken, and no previous zot', (f) => { fs.writeFileSync(f, fakeExe('0.6.0', 'dead')); }, '0.6.0'],
    ['after both, new zot is broken', (f) => { fs.renameSync(f, prev(f)); fs.writeFileSync(f, fakeExe('0.6.0', 'dead')); }, '0.5.0'],
  ];
  for (const [name, make, want] of steps) {
    const s = await setup(fakeExe('0.5.0'));
    await U.dispose();
    gh.publish('0.5.0', fakeExe('0.5.0'));
    make(s.file);
    await W.writeState(s.state, { swap: { exe: s.file, prev: prev(s.file), from: '0.5.0', to: '0.6.0' }, failed: {}, last: null });
    s.start();
    ok(fs.existsSync(s.file), name + ': zot.exe is there right after the start');
    await U.run();
    eq([verOf(s.file), W.readState(s.state).swap], [want, null], name);
  }
});
await test('T10 the switch: off does nothing and drops a waiting file, on checks at once', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0'));
  const c = zcli.spawnZot([s.file, '--wait']);
  await U.run();
  prefs['zot.autoUpdate'] = false; U.settingChanged(); await U.run();
  eq([s.files(), U._status().state], [['zot.exe'], 'idle']);
  const hits = gh.site.hits.length;
  c.stdin.end(); await new Promise((r) => c.once('exit', r)); await U.run();
  eq([gh.site.hits.length, verOf(s.file)], [hits, '0.5.0'], 'off asks nothing');
  prefs['zot.autoUpdate'] = true; U.settingChanged();
  ok(await until(() => events.length), 'on installs');
});
await test('T11 offline, no zot, a dev build and a package manager\'s shim are left alone with a reason', async () => {
  let s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0')); gh.site.status = 503;
  await U.run(); eq([U._status().state, verOf(s.file)], ['error', '0.5.0'], 'offline');
  s = await setup(null); await U.run(); eq(U._status().state, 'unsupported', 'no zot');
  s = await setup(fakeExe('0.0.0')); await U.run(); eq(U._status().state, 'unsupported', 'dev build');
  s = await setup(fakeExe('0.5.0')); fs.writeFileSync(path.join(s.bin, 'zot.shim'), ''); await U.run();
  eq([U._status().state, verOf(s.file), gh.site.hits.length], ['unsupported', '0.5.0', 0], 'shim');
});
await test('T12 a state file with other paths is not followed', async () => {
  const s = await setup(fakeExe('0.5.0'));
  fs.writeFileSync(s.state, JSON.stringify({ swap: { exe: 'C:\\x\\a.exe', prev: 'C:\\Windows\\notepad.exe', from: '1', to: '2' }, failed: { a: 'x', b: 2 } }));
  eq(W.readState(s.state), { swap: null, failed: { b: 2 }, last: null, checked: '' });
  const other = 'C:\\x\\notepad.exe';
  fs.writeFileSync(s.state, JSON.stringify({ swap: { exe: other, prev: W.names(other).prev, from: '1', to: '2' } }));
  eq(W.readState(s.state).swap, null, 'only a file named zot.exe');
  const zot = 'C:\\x\\ZOT.EXE', w = { exe: zot, prev: W.names(zot).prev, from: '1', to: '2' };
  fs.writeFileSync(s.state, JSON.stringify({ swap: w }));
  eq(W.readState(s.state).swap, w, 'any case');
});
await test('T18 a zot with another file name is left alone; a new zot is asked without the person\'s environment', async () => {
  let s = await setup(fakeExe('0.5.0'));
  const renamed = path.join(s.bin, 'zot-0.5.exe'); fs.renameSync(s.file, renamed);
  process.env.ZOT_STUDIO_TEST_ZOT_EXE = renamed;
  gh.publish('0.6.0', fakeExe('0.6.0')); await U.run();
  eq([U._status().state, gh.site.hits.length, fs.readdirSync(s.bin)], ['unsupported', 0, ['zot-0.5.exe']], 'other name');
  process.env.ZS_TEST_SECRET = 'not for zot';
  try {
    s = await setup(fakeExe('0.5.0', 'noenv'));
    gh.publish('0.6.0', fakeExe('0.6.0', 'noenv')); await U.run();
    eq([verOf(s.file), U._status().state], ['0.6.0', 'current'], JSON.stringify(U._status()));
  } finally { delete process.env.ZS_TEST_SECRET; }
});
await test('T19 the timer checks once a day, also when Studio stays open overnight; offline does not count', async () => {
  const s = await setup(fakeExe('0.5.0'));
  const zips = () => gh.site.hits.filter((h) => h.endsWith('.zip')).length;
  try {
    U._setToday('2026-12-23');
    gh.publish('0.6.0', fakeExe('0.6.0')); await U._tick();
    eq([verOf(s.file), W.readState(s.state).checked], ['0.6.0', '2026-12-23'], 'first check of the day');
    gh.publish('0.6.1', fakeExe('0.6.1'));
    const hits = gh.site.hits.length;
    await U._tick(); await U._tick();
    eq([gh.site.hits.length, verOf(s.file)], [hits, '0.6.0'], 'same day: not asked again');
    await U.dispose(); s.start(); await U._tick();
    eq(gh.site.hits.length, hits, 'a restart on the same day does not ask either');
    U._setToday('2026-12-24'); await U._tick();
    eq([verOf(s.file), zips()], ['0.6.1', 2], 'the next day, Studio still open');
    U._setToday('2026-12-25'); gh.site.status = 503; await U._tick();
    eq([U._status().state, W.readState(s.state).checked], ['error', '2026-12-24'], 'offline does not count');
    gh.site.status = 200; gh.publish('0.6.2', fakeExe('0.6.2')); await U._tick();
    eq([verOf(s.file), W.readState(s.state).checked], ['0.6.2', '2026-12-25'], 'the next tick tries again');
  } finally { U._setToday(null); }
});
await test('S02 a check that misses its time limit once does not undo a good zot', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'slow-')), exe = path.join(dir, 'zot.exe'), stateFile = path.join(dir, 'zot-update.json');
  fs.writeFileSync(exe, 'old'); fs.writeFileSync(W.names(exe).fresh, 'new');
  let n = 0;
  const r = await W.swap({ exe, from: '1', to: '2', stateFile, check: async () => ++n > 1 });
  eq([r, n, fs.readFileSync(exe, 'utf8')], [{ ok: true }, 2, 'new'], 'swap');
  n = 0;
  fs.writeFileSync(W.names(exe).fresh, 'newer');
  const bad = await W.swap({ exe, from: '2', to: '3', stateFile, check: async () => (++n, false) });
  eq([bad.ok, n, fs.readFileSync(exe, 'utf8')], [false, 2, 'new'], 'two misses put the old one back');
  await W.writeState(stateFile, { swap: { exe, prev: W.names(exe).prev, from: '1', to: '2' }, failed: {}, last: null });
  fs.writeFileSync(W.names(exe).prev, 'old'); n = 0;
  const res = await W.recover(stateFile, async () => (++n > 1 ? '2' : ''));
  eq([res, n, fs.readFileSync(exe, 'utf8')], ['kept', 2, 'new'], 'recover');
});
await test('T13 closing Studio drops a waiting file and swaps nothing afterwards', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0'));
  const c = zcli.spawnZot([s.file, '--wait']);
  await U.run(); await U.dispose();
  c.stdin.end(); await new Promise((r) => c.once('exit', r)); await sleep(100);
  eq([verOf(s.file), s.files()], ['0.5.0', ['zot.exe']]);
});

await test('T14 a start that waited for a swap does not run zot once Studio closes', async () => {
  const s = await setup(fakeExe('0.5.0')), free = zcli.holdStarts();
  let said = '';
  const start = zcli.whenFree().then(() => zcli.spawnZot([s.file, '--wait'])).catch((e) => { said = e.message; });
  await U.dispose(); if (free) free(); await start;
  eq(said, 'Zot Studio is closing.');
});
await test('T15 a help that fails counts as one try, not as a missing option; a wrong checksum stops after three', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0', 'nohelp')); await U.run();
  eq(W.readState(s.state).failed, { '0.6.0': 1 });
  gh.publish('0.6.1', fakeExe('0.6.1'), { sums: 'c'.repeat(64) });
  for (let i = 0; i < 5; i++) await U.run();
  eq([gh.site.hits.filter((h) => h.includes('0.6.1')).length, verOf(s.file), s.files()], [3, '0.5.0', ['zot.exe']]);
});

await test('P01 a zot whose live output or saved chat Studio cannot read never goes in', async () => {
  const s = await setup(fakeExe('0.5.0'));
  /** @type {Array<[string, string, RegExp]>} */
  const cases = [['0.6.0', 'badlive', /no finished answer/], ['0.6.1', 'badsaved', /saved chats cannot be read/]];
  for (const [v, mode, why] of cases) {
    gh.publish(v, fakeExe(v, mode)); await U.run();
    ok(why.test(U._status().error || ''), JSON.stringify(U._status()));
    eq([verOf(s.file), s.files(), W.readState(s.state).failed[v]], ['0.5.0', ['zot.exe'], 1], mode);
  }
});
await test('P02 a test chat that hangs is ended by its limit or when Studio closes; its folder is removed', async () => {
  const s = await setup(fakeExe('0.6.0', 'hang'));
  const dir = path.join(root, 'probe');
  eq(await P.probe(s.file, { root: dir, timeoutMs: 700 }), 'the test chat did not end in time');
  const ac = new AbortController(), t = Date.now();
  setTimeout(() => ac.abort(), 300);
  ok(await P.probe(s.file, { root: dir, signal: ac.signal }), 'an ended chat is no success');
  ok(Date.now() - t < 10000, 'took ' + (Date.now() - t));
  eq(fs.readdirSync(dir), []);
});

await test('T16 a version that failed is not downloaded again within the hour, a newer one goes in at once', async () => {
  const s = await setup(fakeExe('0.5.0'));
  U._setFailWait(3600000);
  gh.publish('0.6.0', fakeExe('0.6.0', 'dead'));
  await U.run(); const said = U._status().error;
  await U.run(); await U.run();
  eq([gh.site.hits.filter((h) => h.endsWith('.zip')).length, W.readState(s.state).failed, U._status().error], [1, { '0.6.0': 1 }, said]);
  gh.publish('0.6.1', fakeExe('0.6.1')); await U.run();
  eq(verOf(s.file), '0.6.1');
});
await test('T17 after no connection the next check installs the update', async () => {
  const s = await setup(fakeExe('0.5.0'));
  gh.publish('0.6.0', fakeExe('0.6.0')); gh.site.status = 503;
  await U.run(); eq(verOf(s.file), '0.5.0');
  gh.site.status = 200; await U.run(); eq(verOf(s.file), '0.6.0');
});

await U.dispose();
gh.server.close();
fs.rmSync(root, { recursive: true, force: true });
console.log(`SUMMARY ${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
