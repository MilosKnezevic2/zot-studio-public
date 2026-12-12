// b5 group C: state file torture. Runs the real electron/main.cjs (through b5-host.cjs, a stand-in for Electron) against
// prepared studio-state.json / .bak files and checks: it always starts, it never overwrites or deletes a file it could
// not read (a byte-identical copy is kept aside under a timestamped name first), and it tells the person.
// node tools\tests\unit\b5-state.test.mjs [filter]
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { spawn, execFileSync } from 'child_process';

const HERE = import.meta.dirname;
const TEST_ROOT = path.join(os.tmpdir(), 'zot-studio-test');
const only = process.argv[2] || '';
let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + String(info).slice(0, 400) + ']' : '')); };
const sha = (b) => crypto.createHash('sha1').update(b).digest('hex');

function host(profile, script, timeoutMs = 25000) {
  const sf = path.join(TEST_ROOT, profile + '.script.json');
  fs.writeFileSync(sf, JSON.stringify(script));
  return new Promise(resolve => {
    const p = spawn(process.execPath, [path.join(HERE, 'b5-host.cjs'), profile, sf], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { out += d; });
    const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, timeoutMs);
    p.on('close', code => {
      clearTimeout(t);
      const lines = out.split(/\r?\n/);
      const calls = lines.filter(l => l.startsWith('CALL ')).map(l => { const m = /^CALL (\S+) (.*)$/.exec(l); let v = null; try { v = JSON.parse(m[2]); } catch { v = m[2]; } return { ch: m[1], v }; });
      let notices = [];
      try { notices = JSON.parse((lines.find(l => l.startsWith('NOTICES ')) || 'NOTICES []').slice(8)); } catch { /* none */ }
      resolve({ code, out, calls, notices, exit: (lines.find(l => l.startsWith('EXIT ')) || '').slice(5), loadFail: out.includes('LOADFAIL') });
    });
  });
}
const dirOf = (profile) => path.join(TEST_ROOT, profile);
function prep(profile, files) {
  const d = dirOf(profile);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(path.join(d, 'zot-home', 'sessions'), { recursive: true });
  for (const [name, body] of Object.entries(files || {})) {
    if (body === null) continue;
    fs.writeFileSync(path.join(d, name), body);
  }
  return d;
}
const kept = (d) => fs.readdirSync(d).filter(f => f.startsWith('studio-state.kept-'));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const proj = (i, extra = {}) => ({ id: 'p-' + i, name: 'Project ' + i, path: path.join(TEST_ROOT, 'b5-nowhere', 'p' + i), hue: i % 360, archived: false, createdAt: '2026-01-01T00:00:00.000Z', dev: null, ...extra });
const good = (projects = [proj(1), proj(2)], extra = {}) => JSON.stringify({ version: 2, projects, chatMeta: { 'C:\\x\\a.jsonl': { title: 'Kept title', pinned: true } }, settings: { 'git.confirmMerge': true }, zotPath: '', lastChat: null, seeded: true, ...extra }, null, 2);
// A save, then a read back of the list, then the exit.
const touch = { calls: [['projects:list', {}], ['ui:set', { key: 'b5mark', value: 'after' }], ['test:stateInfo', {}]], waitMs: 500 };

async function caseBroken(label, mainBody, bakBody, expect) {
  if (only && !label.includes(only)) return;
  const prof = 'b5u-' + label.replace(/[^\w-]/g, '').slice(0, 30);
  const d = prep(prof, { 'studio-state.json': mainBody, 'studio-state.json.bak': bakBody });
  const before = { main: mainBody != null ? sha(Buffer.from(mainBody)) : null, bak: bakBody != null ? sha(Buffer.from(bakBody)) : null };
  const r = await host(prof, touch);
  ok(`${label}: starts and quits cleanly`, !r.loadFail && r.exit === '0' && r.calls.length === 3 && r.calls.every(c => c.v && typeof c.v === 'object' && !c.v.THREW), r.exit + ' ' + r.out.slice(-300));
  const list = r.calls[0] && r.calls[0].v;
  ok(`${label}: project list as expected`, list && list.ok && Array.isArray(list.projects) && list.projects.length === expect.projects, JSON.stringify(list).slice(0, 200));
  // Every input that could not be loaded exists, byte for byte, in a kept-aside copy.
  const keptSha = kept(d).map(f => sha(fs.readFileSync(path.join(d, f))));
  for (const [which, h] of Object.entries(before)) {
    if (!h || !expect.keep.includes(which)) continue;
    ok(`${label}: unreadable ${which} kept byte-identical`, keptSha.includes(h), kept(d).join(','));
  }
  const after = readJson(path.join(d, 'studio-state.json'));
  ok(`${label}: main file valid after exit`, after && after.version === 2 && Array.isArray(after.projects) && after.ui && after.ui.b5mark === 'after', fs.existsSync(path.join(d, 'studio-state.json')) ? fs.readFileSync(path.join(d, 'studio-state.json'), 'utf8').slice(0, 120) : 'missing');
  if (expect.notice) ok(`${label}: the person is told (${expect.notice})`, r.notices.some(x => x.id === expect.notice), JSON.stringify(r.notices.map(x => x.id)));
  else ok(`${label}: no alarm for a normal start`, !r.notices.some(x => x.level === 'error'), JSON.stringify(r.notices.map(x => x.id + ':' + x.level)));
  if (expect.notice) { const t = (r.notices.find(x => x.id === expect.notice) || {}).text || ''; ok(`${label}: message is plain and has no stack`, t.length > 30 && !/\bat \w+ \(|Error:|undefined|\[object/.test(t), t.slice(0, 160)); }
  if (expect.check) expect.check(d, after, r);
  // Running again on the result gives a calm start with the same data (nothing lost on the second start either).
  const r2 = await host(prof, { calls: [['projects:list', {}]], waitMs: 200 });
  ok(`${label}: second start is clean`, r2.exit === '0' && r2.calls[0].v.ok && r2.calls[0].v.projects.length === expect.projects && !r2.notices.some(x => x.id === 'state' && x.level === 'error'), JSON.stringify(r2.notices.map(x => x.id)));
  const bakNow = readJson(path.join(d, 'studio-state.json.bak'));
  ok(`${label}: backup is readable or absent`, !fs.existsSync(path.join(d, 'studio-state.json.bak')) || (bakNow && typeof bakNow === 'object'), '');
}

const big = good([proj(1)], { media: Array.from({ length: 1 }, () => ({})), ui: { blob: 'x'.repeat(50 * 1024 * 1024) } });

const cases = [
  ['missing', null, null, { projects: 0, keep: [] }],
  ['zero-bytes', '', null, { projects: 0, keep: [], notice: 'state' }],
  ['whitespace', '   \r\n  ', null, { projects: 0, keep: [], notice: 'state' }],
  ['truncated', good().slice(0, 180), null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['array', '[1,2,3]', null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['string', '"hello"', null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['number', '42', null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['null', 'null', null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['binary', crypto.randomBytes(4096), null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['utf16', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(good(), 'utf16le')]), null, { projects: 0, keep: ['main'], notice: 'state' }],
  ['bom-utf8', '\uFEFF' + good(), null, { projects: 2, keep: [] }],
  ['wrong-types', JSON.stringify({ version: 2, projects: [null, 5, 'x', { path: 5 }, proj(1), { ...proj(2), dev: 'npm run dev', hue: 'red', name: 7 }], chatMeta: { a: 5, b: null, c: { title: 9, pinned: 'yes' }, d: { title: 'ok' } }, settings: [], media: 'nope', ui: 7, mediaGone: [] }), null,
    { projects: 2, keep: ['main'], notice: 'state-repaired', check: (d, after) => ok('wrong-types: repaired values are usable', after && Array.isArray(after.media) && after.media.length === 0 && after.chatMeta.d && after.chatMeta.d.title === 'ok' && !after.chatMeta.a && after.chatMeta.c && after.chatMeta.c.pinned === true && after.chatMeta.c.title === undefined && after.projects[1].dev === null && after.projects[1].name === 'p2' && typeof after.projects[1].hue === 'number', JSON.stringify(after && after.projects[1])) }],
  ['projects-object', JSON.stringify({ version: 2, projects: { a: 1 }, chatMeta: 'x' }), null, { projects: 0, keep: ['main'], notice: 'state-repaired' }],
  ['duplicate-ids', good([proj(1), { ...proj(2), id: 'p-1' }, { ...proj(3), id: 'p-1' }]), null, { projects: 3, keep: [], check: (d, after) => ok('duplicate-ids: every project has its own id', after && new Set(after.projects.map(p => p.id)).size === 3, after && after.projects.map(p => p.id).join(',')) }],
  ['future-version', good([proj(1)], { version: 7, newThing: { a: 1 } }), null, { projects: 1, keep: ['main'], notice: 'state-newer', check: (d, after) => ok('future-version: unknown fields survive', after && after.newThing && after.newThing.a === 1, '') }],
  ['proto-keys', '{"version":2,"projects":[],"__proto__":{"polluted":1},"settings":{"__proto__":{"isAdmin":true}}}', null, { projects: 0, keep: [], check: (d, after, r) => ok('proto-keys: prototype not polluted', r.calls[2].v && ({}).polluted === undefined && !/"polluted"/.test(JSON.stringify(after)), '') }],
  ['bak-good-main-broken', good().slice(0, 50), good([proj(1), proj(2), proj(3)]), { projects: 3, keep: ['main'], notice: 'state', check: (d) => { const b = readJson(path.join(d, 'studio-state.json.bak')); ok('bak-good-main-broken: the good backup is not replaced by the broken main', b && b.projects.length === 3, b ? b.projects.length : 'unreadable'); } }],
  ['main-good-bak-broken', good([proj(1)]), '{{{ broken', { projects: 1, keep: ['bak'] }],
  ['both-broken', '{"version":2,"projects":[', 'garbage!', { projects: 0, keep: ['main', 'bak'], notice: 'state' }],
  ['bak-only', null, good([proj(1), proj(2)]), { projects: 2, keep: [], notice: 'state' }],
  ['many-projects', good(Array.from({ length: 5000 }, (_, i) => proj(i))), null, { projects: 5000, keep: [] }],
  ['odd-paths', good([proj(1, { path: 'Z:\\b5-no-drive\\x' }), proj(2, { path: '\\\\b5-no-server\\share\\x' }), proj(3, { path: path.join(TEST_ROOT, 'b5-file.txt') }), proj(4, { path: 'relative\\dir' })]), null,
    { projects: 4, keep: [], check: (d, after, r) => ok('odd-paths: all marked missing, none crash', r.calls[0].v.projects.every(p => p.missing === true), JSON.stringify(r.calls[0].v.projects.map(p => p.missing))) }],
];

(async () => {
  fs.mkdirSync(TEST_ROOT, { recursive: true });
  fs.writeFileSync(path.join(TEST_ROOT, 'b5-file.txt'), 'a file, not a folder');
  for (const c of cases) await caseBroken(...c);

  // Per-version snapshot: the first start of a new Studio version copies the state file it loaded to
  // studio-state.before-<version>.json before anything is saved; the newest 3 are kept. Never in the way of a start.
  if (!only || 'snapshot'.includes(only)) {
    const snaps = (d) => fs.readdirSync(d).filter(f => /^studio-state\.before-.*\.json$/.test(f)).sort();
    const snapTmps = (d) => fs.readdirSync(d).filter(f => f.startsWith('studio-state.before-') && f.includes('.tmp'));
    const quick = (version) => ({ calls: [['projects:list', {}]], waitMs: 200, version });
    const sh = (f) => (fs.existsSync(f) && fs.statSync(f).isFile() ? sha(fs.readFileSync(f)) : 'missing');
    let prof = 'b5u-snap1';
    const body = good([proj(1), proj(2)]);
    let d = prep(prof, { 'studio-state.json': body });
    let r = await host(prof, quick('9.9.9'));
    let snap = path.join(d, 'studio-state.before-9.9.9.json');
    ok('S-snap1: starts with the projects', r.exit === '0' && r.calls[0].v.ok && r.calls[0].v.projects.length === 2, r.out.slice(-300));
    ok('S-snap1: studio-state.before-9.9.9.json is byte-identical to the state file before the start', sh(snap) === sha(Buffer.from(body)), snaps(d).join(','));
    let saved = readJson(path.join(d, 'studio-state.json'));
    ok('S-snap1: the saved state has appVersion 9.9.9', saved && saved.appVersion === '9.9.9', saved && saved.appVersion);
    const mt = fs.existsSync(snap) ? fs.statSync(snap).mtimeMs : 0;
    r = await host(prof, quick('9.9.9'));
    ok('S-snap2: same version on the next start: no new snapshot, the old one unchanged', r.exit === '0' && snaps(d).length === 1 && sh(snap) === sha(Buffer.from(body)) && fs.statSync(snap).mtimeMs === mt, snaps(d).join(','));
    for (const v of ['9.9.10', '9.9.11', '9.9.12', '9.9.13', '9.9.14']) await host(prof, quick(v));
    ok('S-snap3: after five version changes exactly the newest 3 snapshots remain', JSON.stringify(snaps(d)) === JSON.stringify(['studio-state.before-9.9.12.json', 'studio-state.before-9.9.13.json', 'studio-state.before-9.9.14.json']), snaps(d).join(','));
    ok('S-snap3: each snapshot holds the state the version before saved', (readJson(path.join(d, 'studio-state.before-9.9.14.json')) || {}).appVersion === '9.9.13', '');
    ok('S-snap3: no temporary snapshot files left', snapTmps(d).length === 0, snapTmps(d).join(','));

    // The main file is unreadable and .bak is good: the snapshot is the file Studio really loaded, .bak stays as it was.
    prof = 'b5u-snap4';
    const bakBody = good([proj(1), proj(2), proj(3)], { appVersion: '1.4.1' });
    d = prep(prof, { 'studio-state.json': good().slice(0, 50), 'studio-state.json.bak': bakBody });
    // Ended hard after the start: a later save may rotate .bak as always, but the start itself never touches it.
    r = await host(prof, { ...quick('9.9.9'), crashAfter: true });
    snap = path.join(d, 'studio-state.before-9.9.9.json');
    ok('S-snap4: starts from .bak', r.exit === 'crash' && r.calls[0].v.ok && r.calls[0].v.projects.length === 3, r.out.slice(-300));
    ok('S-snap4: the snapshot is a copy of .bak, the file Studio loaded', sh(snap) === sha(Buffer.from(bakBody)), snaps(d).join(','));
    ok('S-snap4: .bak is byte-identical to before', sh(path.join(d, 'studio-state.json.bak')) === sha(Buffer.from(bakBody)), '');
    ok('S-snap4: the unreadable main file was still kept aside', kept(d).some(f => sh(path.join(d, f)) === sha(Buffer.from(good().slice(0, 50)))), kept(d).join(','));
    // A state saved by a newer Studio (version above STATE_VERSION) is snapshotted too.
    prof = 'b5u-snap4f';
    const future = good([proj(1)], { version: 7, appVersion: '12.0.0', newThing: { a: 1 } });
    d = prep(prof, { 'studio-state.json': future });
    r = await host(prof, quick('9.9.9'));
    ok('S-snap4: a state from a newer Studio is snapshotted byte for byte', r.exit === '0' && sh(path.join(d, 'studio-state.before-9.9.9.json')) === sha(Buffer.from(future)), snaps(d).join(','));
    ok('S-snap4: and its kept-newer copy is still made', kept(d).some(f => f.includes('newer-v7') && sh(path.join(d, f)) === sha(Buffer.from(future))), kept(d).join(','));
    // A snapshot that exists is never overwritten by a later start of the same version with other data.
    prof = 'b5u-snap4x';
    d = prep(prof, { 'studio-state.json': good([proj(1)], { appVersion: '1.0.0' }), 'studio-state.before-9.9.9.json': 'OLD SNAPSHOT' });
    r = await host(prof, quick('9.9.9'));
    ok('S-snap4: an existing snapshot of that version is never overwritten', r.exit === '0' && fs.readFileSync(path.join(d, 'studio-state.before-9.9.9.json'), 'utf8') === 'OLD SNAPSHOT', '');

    // The snapshot cannot be written (a folder has its name): Studio starts and saves normally.
    prof = 'b5u-snap5';
    d = prep(prof, { 'studio-state.json': good([proj(1)]) });
    fs.mkdirSync(path.join(d, 'studio-state.before-9.9.9.json'));
    r = await host(prof, { ...touch, version: '9.9.9' });
    ok('S-snap5: starts and quits normally', !r.loadFail && r.exit === '0' && r.calls.length === 3 && r.calls.every(c => c.v && c.v.ok) && !r.notices.some(x => x.level === 'error'), r.out.slice(-300));
    saved = readJson(path.join(d, 'studio-state.json'));
    ok('S-snap5: the state is saved as usual', saved && saved.projects.length === 1 && saved.ui && saved.ui.b5mark === 'after' && saved.appVersion === '9.9.9', JSON.stringify(saved && saved.ui));
    ok('S-snap5: the folder is left alone and no temporary file remains', fs.statSync(path.join(d, 'studio-state.before-9.9.9.json')).isDirectory() && snapTmps(d).length === 0, fs.readdirSync(d).join(','));
    ok('S-snap5: the failed write is logged', /state snapshot could not be written/.test(r.out), '');

    // A restored backup never brings back the Studio version that saved it.
    prof = 'b5u-snaprestore';
    d = prep(prof, { 'studio-state.json': good([proj(1)], { appVersion: '9.9.9' }) });
    const bdir = path.join(d, 'backups', '2020-01-01T10-00-00-000Z');
    fs.mkdirSync(path.join(bdir, 'studio'), { recursive: true });
    fs.writeFileSync(path.join(bdir, 'studio', 'studio-state.json'), good([proj(9)], { appVersion: '0.0.1' }));
    fs.writeFileSync(path.join(bdir, 'backup.json'), JSON.stringify({ files: 1, bytes: 10 }));
    r = await host(prof, { calls: [['cfg:restoreBackup', { file: bdir }], ['test:stateInfo', {}]], waitMs: 300, version: '9.9.9' });
    saved = readJson(path.join(d, 'studio-state.json'));
    ok('restore: the project of the backup is added', r.calls[0] && r.calls[0].v.ok && r.calls[0].v.projectsAdded === 1 && saved && saved.projects.some(p => p.id === 'p-9'), JSON.stringify(r.calls[0] && r.calls[0].v).slice(0, 200));
    ok('restore: appVersion is not taken from the backup', saved && saved.appVersion === '9.9.9', saved && saved.appVersion);
  }

  // 50 MB state file: starts, keeps the data, saves it again.
  if (!only || '50mb'.includes(only)) {
    const prof = 'b5u-50mb';
    const d = prep(prof, { 'studio-state.json': big });
    const t0 = Date.now();
    const r = await host(prof, touch, 55000);
    ok('50mb: starts and quits', r.exit === '0' && r.calls[0].v.ok, r.out.slice(-300));
    const after = fs.statSync(path.join(d, 'studio-state.json')).size;
    ok('50mb: data kept (file still about 50 MB)', after > 50e6, after);
    ok('50mb: whole run under 30 s', Date.now() - t0 < 30000, Date.now() - t0);
  }

  // Read-only main file: Studio starts, tells the person, keeps changes in a side file, and the next start gets them.
  if (!only || 'readonly'.includes(only)) {
    const prof = 'b5u-readonly';
    const d = prep(prof, { 'studio-state.json': good([proj(1)]) });
    const f = path.join(d, 'studio-state.json');
    fs.chmodSync(f, 0o444);
    const r = await host(prof, { calls: [['projects:list', {}], ['ui:set', { key: 'b5mark', value: 'while-readonly' }], ['test:stateInfo', {}]], waitMs: 600 });
    ok('readonly: starts', r.exit === '0' && r.calls[0].v.ok, r.out.slice(-200));
    ok('readonly: save failure reported to the person', r.notices.some(x => x.id === 'save' && x.level === 'error'), JSON.stringify(r.notices.map(x => x.id)));
    ok('readonly: the main file is unchanged', sha(fs.readFileSync(f)) === sha(Buffer.from(good([proj(1)]))), '');
    const side = fs.readdirSync(d).filter(x => x.startsWith('studio-state.unsaved-') && x.endsWith('.json'));
    ok('readonly: unsaved changes kept in a side file', side.length >= 1 && (readJson(path.join(d, side[0])) || {}).ui && readJson(path.join(d, side[0])).ui.b5mark === 'while-readonly', side.join(','));
    fs.chmodSync(f, 0o666);
    const r2 = await host(prof, { calls: [['ui:get', { key: 'b5mark' }]], waitMs: 600 });
    ok('readonly: next start (file writable again) restores the unsaved change', r2.calls[0].v && r2.calls[0].v.value === 'while-readonly', JSON.stringify(r2.calls[0]));
    ok('readonly: next start says it restored', r2.notices.some(x => x.id === 'state' && x.level === 'info'), JSON.stringify(r2.notices.map(x => x.id)));
    const after = readJson(f);
    ok('readonly: main file now holds the change and side files are gone', after && after.ui && after.ui.b5mark === 'while-readonly' && !fs.readdirSync(d).some(x => x.startsWith('studio-state.unsaved-')), fs.readdirSync(d).join(','));
  }

  // Locked by another process (exclusive open, no sharing): Studio starts, does not wipe it, tells the person.
  if (!only || 'locked'.includes(only)) {
    const prof = 'b5u-locked';
    const body = good([proj(1), proj(2)]);
    const d = prep(prof, { 'studio-state.json': body });
    const f = path.join(d, 'studio-state.json');
    const ps1 = path.join(TEST_ROOT, 'b5-lock.ps1');
    const readyF = path.join(TEST_ROOT, 'b5-lock.ready');
    fs.rmSync(readyF, { force: true });
    fs.writeFileSync(ps1, `$f = [System.IO.File]::Open('${f.replace(/'/g, "''")}', 'Open', 'ReadWrite', 'None')\nSet-Content -Path '${readyF}' -Value 1\nStart-Sleep -Seconds 14\n$f.Close()\n`);
    const locker = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { windowsHide: true, stdio: 'ignore' });
    const lockerDone = new Promise(res => locker.on('close', res));
    for (let i = 0; i < 100 && !fs.existsSync(readyF); i++) await new Promise(r => setTimeout(r, 100));
    ok('locked: the test really holds the lock', fs.existsSync(readyF), '');
    const r = await host(prof, { calls: [['projects:list', {}], ['ui:set', { key: 'b5mark', value: 'locked-run' }], ['test:stateInfo', {}]], waitMs: 800 });
    ok('locked: starts', r.exit === '0' && r.calls[0].v.ok, r.out.slice(-200));
    ok('locked: the person is told', r.notices.some(x => x.id === 'state') && r.notices.some(x => x.id === 'save'), JSON.stringify(r.notices.map(x => x.id)));
    await lockerDone;
    ok('locked: the locked file was not changed', sha(fs.readFileSync(f)) === sha(Buffer.from(body)), '');
    const r2 = await host(prof, { calls: [['projects:list', {}], ['ui:get', { key: 'b5mark' }]], waitMs: 600 });
    ok('locked: after the lock is gone both the old projects and the new change are there', r2.calls[0].v.projects.length === 2 && r2.calls[1].v.value === 'locked-run', JSON.stringify(r2.calls.map(c => c.v)).slice(0, 200));
  }

  // The lock goes away while Studio runs, and the program that held it wrote newer data into the file meanwhile.
  // Studio must add only its own change on top: the newer data (3 projects, a changed setting) must survive.
  if (!only || 'lockrelease'.includes(only)) {
    const prof = 'b5u-lockrelease';
    const d = prep(prof, { 'studio-state.json': good([proj(1)]) });
    const f = path.join(d, 'studio-state.json');
    const newer = path.join(TEST_ROOT, 'b5-newer.json');
    fs.writeFileSync(newer, good([proj(1), proj(2), proj(3)], { settings: { 'git.confirmMerge': false, other: 'theirs' }, ui: { theirs: 1 } }));
    const readyF = path.join(TEST_ROOT, 'b5-lock2.ready');
    fs.rmSync(readyF, { force: true });
    const ps1 = path.join(TEST_ROOT, 'b5-lock2.ps1');
    fs.writeFileSync(ps1, `$f = [System.IO.File]::Open('${f}', 'Open', 'ReadWrite', 'None')\nSet-Content -Path '${readyF}' -Value 1\nStart-Sleep -Seconds 4\n$b = [System.IO.File]::ReadAllBytes('${newer}')\n$f.SetLength(0)\n$f.Write($b, 0, $b.Length)\n$f.Close()\n`);
    const locker = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { windowsHide: true, stdio: 'ignore' });
    const lockerDone = new Promise(res => locker.on('close', res));
    for (let i = 0; i < 100 && !fs.existsSync(readyF); i++) await new Promise(r => setTimeout(r, 100));
    ok('lockrelease: the test really holds the lock', fs.existsSync(readyF), '');
    const r = await host(prof, { calls: [['ui:set', { key: 'b5mark', value: 'mine' }], ['chats:list', {}]], waitMs: 12000 }, 40000);
    await lockerDone;
    const after = readJson(f);
    ok('lockrelease: starts and quits', r.exit === '0', r.out.slice(-200));
    ok('lockrelease: the newer projects from the other program survive', after && after.projects.length === 3, after && after.projects.length);
    ok('lockrelease: the newer setting wins over the old copy Studio started with', after && after.settings && after.settings['git.confirmMerge'] === false && after.settings.other === 'theirs', JSON.stringify(after && after.settings));
    ok('lockrelease: Studio own change is added', after && after.ui && after.ui.b5mark === 'mine' && after.ui.theirs === 1, JSON.stringify(after && after.ui));
    ok('lockrelease: the person was told it recovered', r.notices.some(x => x.id === 'state' && x.level === 'info') && !r.notices.some(x => x.id === 'save'), JSON.stringify(r.notices.map(x => x.id + ':' + x.level)));
    ok('lockrelease: no side files left', !fs.readdirSync(d).some(x => x.startsWith('studio-state.unsaved-')), fs.readdirSync(d).join(','));
  }

  // Constant changes (one every 15 ms for 4 s) and then a hard crash: the file on disk must hold changes from at most
  // ~1 s before the crash. Before the fix every change pushed the save back, so nothing was ever written.
  if (!only || 'steady'.includes(only)) {
    const prof = 'b5u-steady';
    const d = prep(prof, {});
    const calls = [['projects:create', { mode: 'existing', path: TEST_ROOT, git: false }], ...Array.from({ length: 260 }, (_, k) => ['ui:set', { key: 'tick', value: k }])];
    await host(prof, { calls, betweenMs: 15, waitMs: 1, crashAfter: true });
    const after = readJson(path.join(d, 'studio-state.json'));
    const tick = after && after.ui ? after.ui.tick : -1;
    ok('steady: a crash during constant changes keeps the project that was added first', after && after.projects.length === 1, JSON.stringify(after && after.projects.length));
    ok('steady: and changes up to about 1 s before the crash (tick >= 180 of 259)', tick >= 180, tick);
  }

  // A value that JSON cannot write (BigInt through IPC) must not stop every later save.
  if (!only || 'bigint'.includes(only)) {
    const prof = 'b5u-bigint';
    const d = prep(prof, {});
    // BigInt cannot be put in a JSON script, so the host gets a marker and converts it.
    const r = await host(prof, { calls: [['ui:set', { key: 'b5big', value: { $bigint: '10' } }], ['ui:set', { key: 'b5after', value: 1 }], ['test:stateInfo', {}]], waitMs: 500 });
    const after = readJson(path.join(d, 'studio-state.json'));
    ok('bigint: later saves still work', after && after.ui && after.ui.b5after === 1 && r.calls[2].v.saveFails === 0, JSON.stringify(after && after.ui));
    // A huge ui value is refused (it would be written on every save).
    const r2 = await host(prof, { calls: [['ui:set', { key: 'huge', value: 'x'.repeat(200000) }], ['ui:set', { key: 'small', value: 'y'.repeat(1000) }]], waitMs: 300 });
    ok('ui:set refuses a value over 64 KB and keeps small ones', r2.calls[0].v.ok === false && r2.calls[1].v.ok === true, JSON.stringify(r2.calls.map(c => c.v)));
  }

  // Kill during saves: 30 hard kills at random moments while saving continuously. Every time the next start must load
  // a complete, valid state (main, .bak or a complete temporary file), never an empty one.
  if (!only || 'killsave'.includes(only)) {
    const prof = 'b5u-killsave';
    const d = prep(prof, { 'studio-state.json': good(Array.from({ length: 300 }, (_, i) => proj(i))) });
    let bad = 0, lost = 0;
    const rnd = (() => { let s = 12345; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    for (let i = 0; i < 30; i++) {
      const calls = Array.from({ length: 60 }, (_, k) => ['ui:set', { key: 'k' + (k % 7), value: 'v'.repeat(2000 + k) }]);
      const sf = path.join(TEST_ROOT, prof + '.kill.json');
      fs.writeFileSync(sf, JSON.stringify({ calls, betweenMs: 5, waitMs: 2000 }));
      const p = spawn(process.execPath, [path.join(HERE, 'b5-host.cjs'), prof, sf], { windowsHide: true, stdio: 'ignore' });
      await new Promise(r => setTimeout(r, 500 + Math.floor(rnd() * 900)));
      try { execFileSync('taskkill', ['/PID', String(p.pid), '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* already done */ }
      await new Promise(r => p.on('close', r));
      const r = await host(prof, { calls: [['projects:list', {}]], waitMs: 100 });
      if (!r.calls[0] || !r.calls[0].v.ok) bad++;
      else if (r.calls[0].v.projects.length !== 300) lost++;
    }
    ok('killsave: 30 kills during saves, every restart works', bad === 0, bad);
    ok('killsave: the 300 projects survive every kill', lost === 0, lost);
    ok('killsave: no stale temporary files pile up', fs.readdirSync(d).filter(x => x.includes('.tmp')).length <= 2, fs.readdirSync(d).filter(x => x.includes('.tmp')).join(','));
  }
  console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
})();
