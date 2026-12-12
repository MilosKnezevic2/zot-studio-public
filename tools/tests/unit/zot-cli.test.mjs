// Unit tests for electron/zot-cli.cjs: version compare, version check, the fake swap and locating zot.
// The exec, spawn and file-exists functions are injected: the real zot is never run.
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Z = require(path.join(here, '..', '..', '..', 'electron', 'zot-cli.cjs'));

let pass = 0, total = 0;
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { console.log('FAIL ' + name + ' [' + e.message + ']'); } }

const ENV = ['ZOT_STUDIO_FAKE_ZOT', 'ZOT_STUDIO_NO_ZOT', 'ZOT_STUDIO_TEST_ZOT_VERSION'];
const saved = Object.fromEntries(ENV.map(k => [k, process.env[k]]));
const clearEnv = () => { for (const k of ENV) delete process.env[k]; };
// A version check against a made-up `zot --version` answer.
async function versionFor(answer) {
  clearEnv();
  Z.configure({ testing: false, savedPath: () => '' });
  Z._inject({ exec: async () => answer, exists: () => false });
  return Z.version(true);
}

await test('Z00 MIN_VERSION is 0.4.86', async () => { eq(Z.MIN_VERSION, '0.4.86'); });

await test('Z01 cmp compares x.y.z numerically and gives null for anything else', async () => {
  eq(Z.cmp('0.4.86', '0.4.9'), 1, '0.4.86 vs 0.4.9');
  eq(Z.cmp('0.10.0', '0.9.9'), 1, '0.10.0 vs 0.9.9');
  eq(Z.cmp('x', '1.0.0'), null, 'x');
  eq(Z.cmp('0.4.86', '0.4.86'), 0, 'equal');
  eq(Z.cmp('0.4.10', '0.4.86'), -1, 'older');
  eq(Z.cmp('1.0', '1.0.0'), null, 'two parts');
  eq(Z.cmp(undefined, '1.0.0'), null, 'undefined');
});

await test('Z02 zot 0.4.10 is not supported, 0.4.86 and 1.0.0 are', async () => {
  const old = await versionFor({ stdout: 'zot 0.4.10\n' });
  eq([old.found, old.version, old.supported], [true, '0.4.10', false], '0.4.10');
  const min = await versionFor({ stdout: 'zot 0.4.86 (windows/amd64)\n' });
  eq([min.found, min.version, min.supported], [true, '0.4.86', true], '0.4.86');
  const one = await versionFor({ stdout: 'zot 1.0.0' });
  eq([one.found, one.supported], [true, true], '1.0.0');
});

await test('Z03 odd answers never throw: dev, a pre-release, empty text and an exec error', async () => {
  const dev = await versionFor({ stdout: 'zot dev' });
  eq([dev.found, dev.supported], [true, null], 'zot dev');
  const rc = await versionFor({ stdout: 'zot 0.5.0-rc1+abc' });
  eq([rc.found, rc.version, rc.supported], [true, '0.5.0-rc1+abc', true], 'pre-release compared on 0.5.0');
  const empty = await versionFor({ stdout: '' });
  eq([empty.found, empty.supported], [true, null], 'empty text');
  const err = await versionFor({ err: new Error('ENOENT'), stdout: '' });
  eq([err.found, err.supported], [false, null], 'exec error');
  clearEnv();
  Z._inject({ exec: async () => { throw new Error('exec itself threw'); }, exists: () => false });
  const thrown = await Z.version(true);
  eq([thrown.found, thrown.supported], [false, null], 'a throwing exec');
});

await test('Z04 spawnZot swaps in the fake only in test mode', async () => {
  const calls = [];
  const spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { pid: 1 }; };
  clearEnv();
  process.env.ZOT_STUDIO_FAKE_ZOT = path.join(os.tmpdir(), 'fake-zot.cjs');
  Z.configure({ testing: true, savedPath: () => '' });
  Z._inject({ spawn, exists: () => false });
  Z.spawnZot(['--json'], { cwd: 'C:\\x', env: { A: '1' } });
  eq(calls[0].cmd, process.execPath, 'fake runs with the app executable');
  eq(calls[0].args, [process.env.ZOT_STUDIO_FAKE_ZOT, '--json'], 'script first');
  eq([calls[0].opts.env.ELECTRON_RUN_AS_NODE, calls[0].opts.env.A, calls[0].opts.cwd], ['1', '1', 'C:\\x'], 'env and cwd');
  eq(Z.fakeScript(), process.env.ZOT_STUDIO_FAKE_ZOT, 'fakeScript in test mode');
  // ZOT_STUDIO_NO_ZOT ("zot is not installed") wins over the fake.
  process.env.ZOT_STUDIO_NO_ZOT = '1';
  eq(Z.fakeScript(), '', 'NO_ZOT wins');
  delete process.env.ZOT_STUDIO_NO_ZOT;
  // A person's copy never uses the fake, even when the variable is set.
  const real = path.join(os.tmpdir(), 'zs-saved', 'zot.exe');
  Z.configure({ testing: false, savedPath: () => real });
  Z._inject({ spawn, exists: (p) => p === real });
  eq(Z.fakeScript(), '', 'no fake outside test mode');
  Z.spawnZot(['--json'], { env: { A: '1' } });
  eq([calls[1].cmd, calls[1].args, calls[1].opts.env.ELECTRON_RUN_AS_NODE], [real, ['--json'], undefined], 'real path');
});

await test('Z05 resolve: the saved path when it exists, else the first existing candidate, else zot', async () => {
  clearEnv();
  const savedP = path.join(os.tmpdir(), 'zs-saved', 'zot.exe');
  const cands = Z.candidates();
  ok(cands.length >= 2, 'candidates');
  Z.configure({ testing: false, savedPath: () => savedP });
  Z._inject({ exists: (p) => p === savedP || p === cands[1] });
  eq(Z.resolve(), savedP, 'saved path');
  Z._inject({ exists: (p) => p === cands[1] || p === cands[2] });
  eq(Z.resolve(), cands[1], 'first existing candidate');
  Z._inject({ exists: () => false });
  eq(Z.resolve(), 'zot', 'nothing found');
  // Test mode with ZOT_STUDIO_NO_ZOT points at a file that does not exist.
  process.env.ZOT_STUDIO_NO_ZOT = '1';
  Z.configure({ testing: true, savedPath: () => savedP });
  Z._inject({ exists: () => true });
  ok(/no-such-zot\.exe$/.test(Z.resolve()), 'no zot in test mode');
});

await test('Z06 ZOT_STUDIO_TEST_ZOT_VERSION replaces the fake version only in test mode', async () => {
  clearEnv();
  process.env.ZOT_STUDIO_FAKE_ZOT = path.join(os.tmpdir(), 'fake-zot.cjs');
  process.env.ZOT_STUDIO_TEST_ZOT_VERSION = '0.4.10';
  Z.configure({ testing: true, savedPath: () => '' });
  Z._inject({ exec: async () => { throw new Error('the fake is never executed for --version'); }, exists: () => false });
  const t = await Z.version(true);
  eq([t.found, t.version, t.supported], [true, '0.4.10', false], 'test mode');
  delete process.env.ZOT_STUDIO_TEST_ZOT_VERSION;
  const f = await Z.version(true);
  eq([f.version, f.supported], ['9.9.9-fake', true], 'default fake');
  process.env.ZOT_STUDIO_TEST_ZOT_VERSION = '0.4.10';
  Z.configure({ testing: false, savedPath: () => '' });
  Z._inject({ exec: async () => ({ stdout: 'zot 0.4.86' }), exists: () => false });
  const p = await Z.version(true);
  eq([p.version, p.supported], ['0.4.86', true], 'ignored in a person\'s copy');
  // The cache: without force the last answer comes back.
  Z._inject({ exec: async () => ({ stdout: 'zot 0.1.0' }), exists: () => false });
  eq((await Z.version(false)).version, '0.4.86', 'cached');
});

await test('Z07 never configured and ZOT_STUDIO_FAKE_ZOT set: spawnZot refuses instead of starting the real zot', async () => {
  const file = require.resolve(path.join(here, '..', '..', '..', 'electron', 'zot-cli.cjs'));
  delete require.cache[file];
  const fresh = require(file); // a copy that configure() never reached, like a service test that forgot it
  const calls = [];
  fresh._inject({ spawn: (cmd, args) => { calls.push({ cmd, args }); return { pid: 1 }; }, exists: () => false });
  clearEnv();
  process.env.ZOT_STUDIO_FAKE_ZOT = path.join(os.tmpdir(), 'fake-zot.cjs');
  let err = '';
  try { fresh.spawnZot(['--json'], {}); } catch (e) { err = e.message; }
  ok(/not configured/.test(err), 'refused: ' + err);
  eq(calls, [], 'nothing was started');
  delete process.env.ZOT_STUDIO_FAKE_ZOT;
  fresh.spawnZot(['--json'], {});
  eq(calls.length, 1, 'without the variable it starts zot as before');
  process.env.ZOT_STUDIO_FAKE_ZOT = path.join(os.tmpdir(), 'fake-zot.cjs');
  fresh.configure({ testing: true, savedPath: () => '' });
  fresh.spawnZot(['--json'], {});
  eq(calls[1].args[0], process.env.ZOT_STUDIO_FAKE_ZOT, 'once configured for tests the fake runs');
});

for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed`);
process.exit(pass === total ? 0 : 1);
