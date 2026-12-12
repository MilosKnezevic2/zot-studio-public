// b5: main-process rules that are easier to prove without a window. Runs the real electron/main.cjs through b5-host.cjs.
//  - test hooks do not exist outside test mode (a person's copy), the test-blocked channels behave as documented
//  - the frame-header stripping applies to local addresses only, on every session previews use
//  - a foreign page (not Studio's own file) gets "Not allowed." from the bridge
//  - the orphan cleanup stops only provably-ours leftovers and never a detached program
// node tools\tests\unit\b5-main.test.mjs
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn, execFileSync } from 'child_process';

const HERE = import.meta.dirname;
const TEST_ROOT = path.join(os.tmpdir(), 'zot-studio-test');
let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + String(info).slice(0, 400) + ']' : '')); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function host(profile, script, timeoutMs = 30000) {
  const sf = path.join(TEST_ROOT, profile + '.script.json');
  fs.writeFileSync(sf, JSON.stringify(script));
  return new Promise(resolve => {
    const p = spawn(process.execPath, [path.join(HERE, 'b5-host.cjs'), profile, sf], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { out += d; });
    const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, timeoutMs);
    p.on('close', () => {
      clearTimeout(t);
      const lines = out.split(/\r?\n/);
      const calls = lines.filter(l => l.startsWith('CALL ')).map(l => { const m = /^CALL (\S+) (.*)$/.exec(l); try { return { ch: m[1], v: JSON.parse(m[2]) }; } catch { return { ch: m[1], v: m[2] }; } });
      const headers = lines.filter(l => l.startsWith('HEADERS ')).map(l => JSON.parse(l.slice(8)));
      const certs = lines.filter(l => l.startsWith('CERT ')).map(l => JSON.parse(l.slice(5)));
      const certSessions = JSON.parse((lines.find(l => l.startsWith('CERTSESSIONS ')) || 'CERTSESSIONS []').slice(13));
      resolve({ out, calls, headers, certs, certSessions, pid: p.pid });
    });
  });
}

(async () => {
  fs.mkdirSync(TEST_ROOT, { recursive: true });
  // 1. A person's copy: no test hooks, nothing blocked as "testBlocked", dialogs not replaced.
  const person = 'b5u-person';
  fs.rmSync(path.join(TEST_ROOT, person), { recursive: true, force: true });
  const hooks = ['test:channels', 'test:probe', 'test:stateInfo', 'test:crashRenderer', 'test:hangRenderer', 'test:foreignPage', 'test:screenshot', 'update:testLog'];
  // update:testLog (the update test server's request log) exists only in test mode, even with a test update address set.
  const r1 = await host(person, { person: true, env: { ZOT_STUDIO_UPDATE_URL: 'http://127.0.0.1:47999/' }, calls: [...hooks.map(h => [h, {}]), ['app:info', {}], ['procs:kill', { pid: 4 }]] });
  ok('test hooks do not exist in a person\'s copy', r1.calls.slice(0, hooks.length).every(c => c.v && c.v.ok === false && c.v.missing === true), JSON.stringify(r1.calls.slice(0, hooks.length).map(c => c.v)));
  const info = (r1.calls.find(c => c.ch === 'app:info') || {}).v || {};
  ok('a person\'s copy reports testing: false and its own data folder', info.ok && info.testing === false && String(info.userData).includes(person), JSON.stringify(info).slice(0, 200));
  ok('the person-mode run never touched the real zot', info.zotPath === process.execPath && info.zotFound === false, info.zotPath);
  // ZOT_STUDIO_TEST_ZOT_VERSION stands in for the scripted zot's version in test mode only; a person's copy ignores it.
  const zv = { ZOT_STUDIO_TEST_ZOT_VERSION: '0.4.10' };
  const pv = ((await host(person, { person: true, env: zv, calls: [['app:info', {}]] })).calls[0] || {}).v || {};
  ok('a person\'s copy ignores ZOT_STUDIO_TEST_ZOT_VERSION', pv.ok && pv.zotMin === '0.4.86' && pv.zotVersion !== '0.4.10' && pv.zotSupported !== false, JSON.stringify(pv).slice(0, 200));
  const tv = ((await host('b5u-zotver', { env: zv, calls: [['app:info', {}]], waitMs: 50 })).calls[0] || {}).v || {};
  ok('test mode uses ZOT_STUDIO_TEST_ZOT_VERSION and reports the old zot', tv.ok && tv.zotVersion === '0.4.10' && tv.zotSupported === false, JSON.stringify(tv).slice(0, 200));
  ok('procs:kill is not test-blocked in a person\'s copy but refuses a pid that is not zot', (() => { const v = r1.calls.find(c => c.ch === 'procs:kill').v; return v.ok === false && !v.testBlocked; })(), JSON.stringify(r1.calls.find(c => c.ch === 'procs:kill').v));
  // A person's copy never honours ZOT_STUDIO_DIST: a page from that folder is a foreign page.
  const { pathToFileURL } = await import('url');
  const rd = await host(person, { person: true, pageUrl: pathToFileURL(path.join(TEST_ROOT, 'b5-unit-dist', 'index.html')).href, calls: [['app:info', {}]] });
  ok('a person\'s copy ignores ZOT_STUDIO_DIST (that page gets Not allowed)', rd.calls[0].v.ok === false && /Not allowed/.test(rd.calls[0].v.error), JSON.stringify(rd.calls[0].v));
  // A foreign page in test mode (data:, another file, the same file name in another folder) gets Not allowed.
  for (const u of ['data:text/html,x', 'file:///C:/Windows/win.ini', pathToFileURL(path.join(TEST_ROOT, 'b5-other', 'index.html')).href, 'https://example.com/index.html']) {
    const rf = await host('b5u-foreign', { pageUrl: u, calls: [['app:info', {}]], waitMs: 50 });
    ok(`a foreign page gets Not allowed: ${u.slice(0, 60)}`, rf.calls[0].v.ok === false && /Not allowed/.test(rf.calls[0].v.error), JSON.stringify(rf.calls[0].v));
  }
  // The same in test mode: hooks exist.
  const r2 = await host('b5u-testmode', { calls: [['test:channels', {}], ['procs:kill', { pid: 4 }], ['gh:createRepo', {}], ['git:push', { cwd: 'C:\\x' }]] });
  ok('in test mode the hooks exist', r2.calls[0].v.ok && r2.calls[0].v.channels.includes('test:probe'), '');
  ok('in test mode live channels are blocked', r2.calls.slice(1).every(c => c.v.testBlocked === true), JSON.stringify(r2.calls.slice(1).map(c => c.v)));
  // The lead's netWrite rule: commit-and-push and deleting a remote branch reach the network, so they are blocked in
  // test mode too, unless ZOT_STUDIO_ALLOW_LOCAL_GIT is set; the same calls without push / remote are not blocked.
  const cwd = path.join(TEST_ROOT, 'b5u-netwrite-none');
  const netCalls = [['git:commit', { cwd, message: 'x', push: true }], ['git:deleteBranch', { cwd, name: 'b', remote: true }], ['git:commit', { cwd, message: 'x' }], ['git:deleteBranch', { cwd, name: 'b' }]];
  const r5 = await host('b5u-netwrite', { calls: netCalls, waitMs: 50 });
  ok('test mode blocks git:commit with push and git:deleteBranch with remote', r5.calls[0].v.testBlocked === true && r5.calls[1].v.testBlocked === true, JSON.stringify(r5.calls.slice(0, 2).map(c => c.v)));
  ok('the same git calls without push / remote are not test-blocked', !r5.calls[2].v.testBlocked && !r5.calls[3].v.testBlocked, JSON.stringify(r5.calls.slice(2).map(c => c.v)));
  const r6 = await host('b5u-netwrite', { env: { ZOT_STUDIO_ALLOW_LOCAL_GIT: '1' }, calls: netCalls.slice(0, 2), waitMs: 50 });
  ok('with ZOT_STUDIO_ALLOW_LOCAL_GIT they reach git (and fail here only because the folder does not exist)', r6.calls.every(c => !c.v.testBlocked && c.v.ok === false), JSON.stringify(r6.calls.map(c => c.v)));
  const r7 = await host(person, { person: true, calls: netCalls.slice(0, 2) });
  ok('a person\'s copy is never test-blocked', r7.calls.every(c => !c.v.testBlocked), JSON.stringify(r7.calls.map(c => c.v)));

  // 2. Frame headers: stripped only for local addresses and only for sub frames, on default + preview sessions.
  const urls = [
    ['http://localhost:3000/', true], ['http://127.0.0.1:5173/x', true], ['http://10.1.2.3/', true], ['http://192.168.0.9:8080/', true], ['http://172.20.0.1/', true], ['http://[::1]:3000/', true], ['http://app.localhost:3000/', true],
    ['http://localhost.evil.com/', false], ['http://127.evil.com/', false], ['http://10.evil.com/', false], ['http://192.168.evil.com/', false], ['http://172.16.evil.com/', false], ['https://example.com/', false], ['http://172.32.0.1/', false], ['http://256.1.1.1/', false], ['http://localhost@evil.com/', false],
  ];
  const r3 = await host('b5u-headers', { calls: [], headers: [...urls.map(([u]) => [u, 'subFrame']), ['http://localhost:3000/', 'mainFrame']] });
  const sessions = [...new Set(r3.headers.map(h => h.session))].sort();
  ok('header filter installed on default, preview and preview-lab sessions', ['default', 'preview', 'preview-lab'].every(s => sessions.includes(s)), sessions.join(','));
  const wrong = [];
  for (const [u, want] of urls) for (const h of r3.headers.filter(x => x.url === u && x.type === 'subFrame')) if (h.stripped !== want) wrong.push(`${h.session} ${u} stripped=${h.stripped}`);
  ok('frame headers are stripped for local addresses only (localhost.evil.com, 10.evil.com, 172.32.x keep them)', wrong.length === 0, wrong.join(' | '));
  ok('a main frame never loses its headers', r3.headers.filter(h => h.type === 'mainFrame').every(h => !h.stripped), '');

  // 2b. Certificate rule (b3 finding 4): a bad certificate is accepted ONLY on the preview sessions and ONLY for local
  //     hosts (the same list as above); every other case keeps Chromium's own verdict (-3). A good certificate: -3 too.
  const hosts = [['localhost', 0], ['127.0.0.1', 0], ['::1', 0], ['192.168.1.20', 0], ['10.0.0.5', 0], ['172.16.4.4', 0], ['app.localhost', 0],
    ['example.com', -3], ['b5-public.example.com', -3], ['localhost.evil.com', -3], ['127.0.0.1.nip.io', -3], ['172.32.0.1', -3], ['8.8.8.8', -3], ['192.169.0.1', -3]];
  const r8 = await host('b5u-certs', { calls: [], certs: [...hosts.map(([h]) => [h, -202]), ['localhost', 0], ['example.com', 0]] });
  ok('certificate rule is installed only on the preview sessions (never on the app window session)', JSON.stringify([...r8.certSessions].sort()) === JSON.stringify(['preview', 'preview-lab']), JSON.stringify(r8.certSessions));
  const badCert = [];
  for (const [h, want] of hosts) for (const c of r8.certs.filter(x => x.hostname === h && x.errorCode === -202)) if (c.result !== want) badCert.push(`${c.session} ${h} -> ${c.result}`);
  ok('a self-signed certificate is accepted for local and LAN hosts only; public and look-alike hosts keep the error', badCert.length === 0, badCert.join(' | '));
  ok('a valid certificate is left to Chromium (-3) also for local hosts', r8.certs.filter(c => c.errorCode === 0).every(c => c.result === -3), JSON.stringify(r8.certs.filter(c => c.errorCode === 0)));

  // 3. Orphan cleanup: a leftover record of a dead session with (a) a process that matches (ours) and (b) a pid
  //    whose start time does not match (reused pid, someone else's) and (c) a dead owner. Only (a) is stopped.
  const prof = 'b5u-orphans';
  const d = path.join(TEST_ROOT, prof);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  const victim = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { windowsHide: true, stdio: 'ignore' });
  const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { windowsHide: true, stdio: 'ignore' });
  await sleep(500);
  const startOf = (pid) => +execFileSync('powershell.exe', ['-NoProfile', '-Command', `([DateTimeOffset](Get-Process -Id ${pid}).StartTime).ToUnixTimeMilliseconds()`], { encoding: 'utf8', windowsHide: true }).trim();
  const vStart = startOf(victim.pid);
  fs.writeFileSync(path.join(d, 'children.json'), JSON.stringify({ owner: 999999, ownerStart: 1, kids: [{ pid: victim.pid, file: 'node.exe', at: vStart }, { pid: bystander.pid, file: 'node.exe', at: vStart - 600000 }] }));
  const r4 = await host(prof, { calls: [], waitMs: 6000 });
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  ok('orphan cleanup stops a leftover that is provably ours (same program, same start time)', !alive(victim.pid), victim.pid);
  ok('orphan cleanup never stops a process whose start time does not match (a reused pid)', alive(bystander.pid), bystander.pid);
  ok('orphan cleanup tells the person', /stopping a process left behind/.test(r4.out), r4.out.slice(-300));
  try { bystander.kill(); } catch { /* gone */ }
  // A record whose owner is still running (a second copy on the same profile) is left alone.
  const v2 = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { windowsHide: true, stdio: 'ignore' });
  const owner = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { windowsHide: true, stdio: 'ignore' });
  await sleep(500);
  fs.writeFileSync(path.join(d, 'children.json'), JSON.stringify({ owner: owner.pid, ownerStart: startOf(owner.pid), kids: [{ pid: v2.pid, file: 'node.exe', at: startOf(v2.pid) }] }));
  await host(prof, { calls: [], waitMs: 6000 });
  ok('orphan cleanup leaves the processes of a session that is still running', alive(v2.pid), v2.pid);
  try { v2.kill(); owner.kill(); } catch { /* gone */ }

  // 4. The spawn bookkeeping never records detached programs (a terminal or VS Code the person keeps).
  const src = fs.readFileSync(path.join(HERE, '..', '..', '..', 'electron', 'main.cjs'), 'utf8');
  ok('detached programs are not recorded for cleanup (read from the code)', /!opts\.detached/.test(src) && /detached: true/.test(src), '');
  console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
})();
