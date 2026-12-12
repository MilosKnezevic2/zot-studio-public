// Unit tests for electron/services/store.cjs and electron/zot.cjs. Plain node:  node tools/tests/unit/store.test.mjs
// Everything runs in %TEMP%\zot-studio-test\b1-unit-*. zot is the scripted stand-in (tools/tests/fake-zot.cjs).
// Lines starting with INFO show how the code behaved BEFORE the b1 fixes (only when tools\archive\tests\b1-orig.bat was run).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..', '..');
const TEST_ROOT = path.join(os.tmpdir(), 'zot-studio-test');
fs.mkdirSync(TEST_ROOT, { recursive: true });
const ROOT = fs.mkdtempSync(path.join(TEST_ROOT, 'b1-unit-'));
const FAKE = path.join(repo, 'tools', 'tests', 'fake-zot.cjs');
const only = process.argv[2] || '';

const userData = path.join(ROOT, 'profile');
const zotHome = path.join(userData, 'zot-home');
const sessions = path.join(zotHome, 'sessions');
const work = path.join(ROOT, 'work');
for (const d of [userData, sessions, work]) fs.mkdirSync(d, { recursive: true });
process.env.ZOT_HOME = zotHome;              // the stand-in writes its sessions here, never in the real zot folder
process.env.ZOT_STUDIO_FAKE_ZOT = FAKE;
delete process.env.ZOT_STUDIO_NO_ZOT;

const require = createRequire(import.meta.url);
// zot-cli.cjs starts zot for the store: in test mode it swaps in the scripted stand-in (main.cjs does this in the app).
require(path.join(repo, 'electron', 'zot-cli.cjs')).configure({ testing: true, savedPath: () => '' });
const fixed = require(path.join(repo, 'electron', 'services', 'store.cjs'));
const zlib = require(path.join(repo, 'electron', 'zot.cjs'));
const origFile = path.join(TEST_ROOT, 'b1-orig', 'electron', 'services', 'store.cjs');
let orig = null, origMod = null;
try { if (fs.existsSync(origFile)) origMod = require(origFile); } catch (e) { console.log('INFO original code could not be loaded: ' + e.message); }

/* ------------------------------------------------------------ fake app context */
let state, events;
const ctx = {
  testing: true,
  get paths() { return { userData, home: os.homedir(), zotHome }; },
  state: () => state,
  saveState() {},
  emit(ch, p) { events.push([ch, p]); for (const w of waiters.slice()) w(ch, p); },
  audit() {}, log() {}, notify() {},
  settings: { get: (_k, fb) => fb, set() {} },
  trash: async () => { throw new Error('no recycle bin in unit tests'); },
  zotPath: () => 'zot',
};
const waiters = [];
function reset() {
  state = { version: 2, projects: [], chatMeta: {}, settings: {}, seeded: true, media: [] };
  events = [];
  fs.mkdirSync(sessions, { recursive: true });
  for (const n of fs.readdirSync(sessions)) fs.rmSync(path.join(sessions, n), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  fs.rmSync(path.join(userData, 'media'), { recursive: true, force: true });
  fs.rmSync(path.join(userData, 'test-recycle-bin'), { recursive: true, force: true });
}
fixed._setCtx(ctx);
reset();
// The code as it was before the fixes only exposes its functions through its IPC handlers.
if (origMod) {
  const h = {};
  origMod.register((ch, fn) => { h[ch] = fn; }, ctx);
  const call = (ch) => async (p) => h[ch](p && typeof p === 'object' ? p : {});
  orig = {
    createProject: call('projects:create'), updateProject: call('projects:update'), removeProject: call('projects:remove'), listProjects: call('projects:list'),
    listChats: call('chats:list'), loadChat: call('chats:load'), setMeta: call('chats:setMeta'), removeChat: call('chats:remove'), forkChat: call('chats:fork'), searchChats: call('chats:search'),
    attach: call('chats:attach'), listMedia: call('media:list'), removeMedia: call('media:remove'), mediaRekey: call('media:rekey'),
    startRun: call('run:start'), stopRun: call('run:stop'), listRuns: () => h['run:list']().runs, stopAll: origMod.stopAll, dispose: origMod.dispose,
  };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function waitEvent(pred, ms = 20000) {
  return new Promise((resolve) => {
    const hit = events.find(([c, p]) => pred(c, p));
    if (hit) return resolve(hit[1]);
    const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); resolve(null); }, ms);
    const w = (c, p) => { if (pred(c, p)) { clearTimeout(t); waiters.splice(waiters.indexOf(w), 1); resolve(p); } };
    waiters.push(w);
  });
}
const exitOf = (runId, ms) => waitEvent((c, p) => c === 'run:exit' && p.runId === runId, ms);
const textOfRun = (runId) => events.filter(([c]) => c === 'run:events').flatMap(([, p]) => p.items).filter(i => i.runId === runId).map(i => (i.event.type === 'text_delta' ? i.event.delta : '')).join('');
async function runOnce(store, o, ms) {
  const r = await store.startRun(o);
  if (!r.ok) return { start: r };
  const exit = await exitOf(r.runId, ms);
  return { start: r, exit, text: textOfRun(r.runId) };
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/* --------------------------------------------------------------- file helpers */
const sessDir = (cwd) => path.join(sessions, crypto.createHash('sha1').update(String(cwd).toLowerCase()).digest('hex').slice(0, 16));
let sn = 0;
function writeSession(cwd, o = {}) {
  const dir = o.dir || sessDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  const id = crypto.randomUUID();
  const file = path.join(dir, `${o.name || 'u' + (++sn) + '-' + id.slice(0, 8)}.jsonl`);
  const t0 = Date.now() - (o.agoMs || 0);
  const lines = [JSON.stringify({ type: 'meta', meta: { id, cwd, model: 'claude-test-1', provider: 'anthropic', started: new Date(t0).toISOString(), version: 'x', ...(o.meta || {}) } })];
  const n = o.messages === undefined ? 1 : o.messages;
  const pad = o.pad ? ' ' + 'lorem ipsum '.repeat(Math.ceil(o.pad / 12)).slice(0, o.pad) : '';
  for (let i = 0; i < n; i++) {
    const time = new Date(t0 + i * 1000).toISOString();
    lines.push(JSON.stringify({ type: 'message', message: { role: 'user', content: [{ text: ((o.texts && o.texts[i]) ?? `${o.label || 'msg'} question ${i}`) + pad }], time } }));
    lines.push(JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ text: ((o.answers && o.answers[i]) ?? `${o.label || 'msg'} answer ${i}`) + pad }], time } }));
  }
  for (const l of o.extra || []) lines.push(l);
  fs.writeFileSync(file, lines.join('\n') + (o.noNewline ? '' : '\n'));
  return file;
}
const mkdir = (...p) => { const d = path.join(...p); fs.mkdirSync(d, { recursive: true }); return d; };
const lsAll = (d) => { const out = []; const walk = (x) => { for (const it of fs.readdirSync(x, { withFileTypes: true })) { const f = path.join(x, it.name); if (it.isDirectory()) walk(f); else out.push(f); } }; if (fs.existsSync(d)) walk(d); return out; };
const sessionFiles = () => lsAll(sessions).filter(f => f.endsWith('.jsonl'));
const loneSurrogate = (s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
const validJsonl = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).every(l => { try { JSON.parse(l); return true; } catch { return false; } });
const fakeFs = (op) => new Promise((resolve) => {
  const p = spawn(process.execPath, [FAKE, '--json'], { env: { ...process.env, ZOT_HOME: zotHome }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop()).result); } catch { resolve({ ok: false, error: out.slice(0, 200) }); } });
  p.stdin.end('[b1fs]' + JSON.stringify(op));
});

/* --------------------------------------------------------------------- runner */
let pass = 0, total = 0;
const failed = [];
const info = (msg) => console.log('INFO original: ' + msg);
const ok = (v, what) => { if (!v) throw new Error(what || 'expected a truthy value'); };
const eq = (a, b, what) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${what || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) {
  if (only && !name.startsWith(only)) return;
  total++;
  reset();
  const t0 = Date.now();
  try { await fn(); pass++; console.log(`PASS ${name} (${Date.now() - t0} ms)`); }
  catch (e) { failed.push(name); console.log(`FAIL ${name} [${String((e && e.message) || e).slice(0, 500)}]`); }
  // nothing may be left running between tests
  for (const s of [fixed, orig]) if (s) { try { await s.stopAll(); } catch { /* ignore */ } }
  for (let i = 0; i < 60 && (fixed.listRuns().length || (orig && orig.listRuns().length)); i++) await sleep(50);
}
const before = async (label, fn) => { if (!orig) return; try { info(label + ' -> ' + await fn(orig)); } catch (e) { info(label + ' -> threw ' + String(e.message).slice(0, 160)); } };
const proj = async (dir, name, store = fixed) => { const r = await store.createProject({ mode: 'existing', path: dir, name, github: 'none', git: false }); ok(r.ok, 'project not created: ' + r.error); return r.project; };

/* ================================================================= A. projects */
await test('A01 new-folder names: bad ones are refused with a reason and create nothing', async () => {
  const parent = mkdir(work, 'a01');
  const bad = ['', '   ', 'x'.repeat(300), '..', '.', 'a/b', 'a\\b', 'CON', 'con', 'NUL', 'LPT1', 'com3.txt', 'name.', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b>', 'a|b', 'bad\u0001name', null, 42, {}];
  for (const name of bad) {
    const r = await fixed.createProject({ mode: 'new', parentDir: parent, name, github: 'none', git: false });
    ok(r && r.ok === false && typeof r.error === 'string' && r.error.length > 5 && !/ at |Error:|EINVAL|ENOENT/.test(r.error), `name ${JSON.stringify(name)} gave ${JSON.stringify(r).slice(0, 200)}`);
  }
  eq(fs.readdirSync(parent), [], 'nothing was created');
  eq(state.projects.length, 0, 'no project was added');
  await before('names 300 chars / a/b / name. / CON', async (s) => {
    const p2 = mkdir(work, 'a01-orig');
    const out = [];
    for (const name of ['x'.repeat(300), 'a/b', 'name.', 'CON']) { const r = await s.createProject({ mode: 'new', parentDir: p2, name, github: 'none', git: false }); out.push(`${name.slice(0, 8)}: ${r.ok ? 'created folder "' + path.basename(r.project.path).slice(0, 12) + (path.basename(r.project.path).length > 12 ? '..(' + path.basename(r.project.path).length + ' chars)' : '') + '"' : 'refused (' + String(r.error).slice(0, 60) + ')'}`); }
    return out.join(' | ');
  });
});
await test('A02 new-folder names: good ones create exactly that folder', async () => {
  const parent = mkdir(work, 'a02 parent with spaces');
  for (const name of ['Čaj & Šećer', 'plain', 'with space', 'dots.in.name', 'x'.repeat(80), '日本語 プロジェクト', 'emoji 🚀 site', 'console', 'con1', "o'brien", '  padded  ']) {
    const r = await fixed.createProject({ mode: 'new', parentDir: parent, name, github: 'none', git: false });
    ok(r.ok, `${name}: ${r.error}`);
    ok(fs.statSync(path.join(parent, name.trim())).isDirectory(), 'folder missing for ' + name);
    eq(path.basename(r.project.path), name.trim(), 'folder name');
    eq(r.project.name, name.trim().replace(/\s+/g, ' '), 'shown name');
  }
  eq(state.projects.length, 11, 'projects');
});
await test('A03 new folder: existing empty folder is used, a non-empty one and a file are refused', async () => {
  const parent = mkdir(work, 'a03');
  mkdir(parent, 'empty'); mkdir(parent, 'full'); fs.writeFileSync(path.join(parent, 'full', 'keep.txt'), 'keep'); fs.writeFileSync(path.join(parent, 'afile'), 'x');
  const a = await fixed.createProject({ mode: 'new', parentDir: parent, name: 'empty', github: 'none', git: false });
  const b = await fixed.createProject({ mode: 'new', parentDir: parent, name: 'full', github: 'none', git: false });
  const c = await fixed.createProject({ mode: 'new', parentDir: parent, name: 'afile', github: 'none', git: false });
  const d = await fixed.createProject({ mode: 'new', parentDir: path.join(parent, 'nope'), name: 'x', github: 'none', git: false });
  const e = await fixed.createProject({ mode: 'new', parentDir: 'relative\\dir', name: 'x', github: 'none', git: false });
  ok(a.ok, 'empty folder: ' + a.error);
  ok(!b.ok && /not empty/.test(b.error), 'full: ' + JSON.stringify(b).slice(0, 200));
  ok(!c.ok && /file named afile/.test(c.error), 'file: ' + JSON.stringify(c).slice(0, 200));
  ok(!d.ok && !e.ok, 'missing or relative parent accepted');
  eq(fs.readFileSync(path.join(parent, 'full', 'keep.txt'), 'utf8'), 'keep', 'existing content');
  eq(fs.readFileSync(path.join(parent, 'afile'), 'utf8'), 'x', 'existing file');
  eq(state.projects.length, 1, 'projects');
});
await test('A04 the same folder is never two projects (case, trailing slash, forward slashes, archived)', async () => {
  const dir = mkdir(work, 'a04', 'MyProj');
  const p = await proj(dir, 'One');
  const variants = [dir, dir + '\\', dir + '/', dir.replace(/\\/g, '/'), dir.toUpperCase(), dir.toLowerCase(), path.join(dir, '.'), path.join(dir, 'x', '..')];
  for (const v of variants) { const r = await fixed.createProject({ mode: 'existing', path: v, name: 'Other name', github: 'none', git: false }); ok(r.ok && r.project.id === p.id && r.existed === true, `variant ${v}: ${JSON.stringify(r).slice(0, 160)}`); }
  eq(state.projects.length, 1, 'still one project');
  eq(state.projects[0].name, 'One', 'the first name is kept');
  await fixed.updateProject({ id: p.id, patch: { archived: true } });
  const r = await fixed.createProject({ mode: 'existing', path: dir, github: 'none', git: false });
  ok(r.ok && r.project.id === p.id && r.project.archived === false, 'adding an archived project restores it');
  const rel = await fixed.createProject({ mode: 'existing', path: 'tools', github: 'none', git: false });
  ok(!rel.ok, 'a relative path must be refused');
  for (const bad of [null, 5, '', 'Z:\\no\\such', path.join(dir, 'file.txt')]) { const x = await fixed.createProject({ mode: 'existing', path: bad, github: 'none', git: false }); ok(!x.ok && typeof x.error === 'string', 'bad path accepted: ' + bad); }
  await before('relative path "tools" as an existing folder', async (s) => { const cwd0 = process.cwd(); process.chdir(repo); try { const x = await s.createProject({ mode: 'existing', path: 'tools', github: 'none', git: false }); if (x.ok) state.projects = state.projects.filter(q => q.id !== x.project.id); return x.ok ? 'accepted as ' + x.project.path : 'refused'; } finally { process.chdir(cwd0); } });
});
await test('A05 a folder inside another project: each chat goes to the deepest project; look-alike names do not mix', async () => {
  const outer = mkdir(work, 'a05', 'site'), inner = mkdir(outer, 'packages', 'app'), twin = mkdir(work, 'a05', 'site2');
  const po = await proj(outer), pi = await proj(inner), pt = await proj(twin);
  writeSession(outer, { label: 'outer' }); writeSession(inner, { label: 'inner' }); writeSession(path.join(inner, 'src'), { label: 'deep' }); writeSession(twin, { label: 'twin' });
  writeSession(outer.toUpperCase() + '\\', { label: 'case' }); writeSession(outer.replace(/\\/g, '/'), { label: 'slash' }); writeSession(path.join(work, 'a05'), { label: 'above' });
  const { chats } = await fixed.listChats();
  const of = (label) => chats.find(c => c.title.startsWith(label)).projectId;
  eq([of('outer'), of('inner'), of('deep'), of('twin'), of('case'), of('slash'), of('above')], [po.id, pi.id, pi.id, pt.id, po.id, po.id, null], 'grouping');
  eq(chats.length, 7, 'every chat listed once');
});
await test('A06 rename, archive, restore', async () => {
  const p = await proj(mkdir(work, 'a06'), 'First');
  eq((await fixed.updateProject({ id: p.id, patch: { name: '  New   Name  ' } })).project.name, 'New Name', 'rename');
  eq((await fixed.updateProject({ id: p.id, patch: { name: '   ' } })).project.name, 'New Name', 'blank name ignored');
  eq((await fixed.updateProject({ id: p.id, patch: { name: 'y'.repeat(300) } })).project.name.length, 80, 'long name cut');
  eq((await fixed.updateProject({ id: p.id, patch: { name: 'Čaj <b>&</b> "Šećer"' } })).project.name, 'Čaj -b-&-/b- -Šećer-'.replace('-/b-', '--b-'), 'odd characters');
  const a = await fixed.updateProject({ id: p.id, patch: { archived: true } });
  ok(a.project.archived && a.project.archivedAt, 'archived');
  const b = await fixed.updateProject({ id: p.id, patch: { archived: false } });
  ok(!b.project.archived && b.project.archivedAt === null, 'restored');
  ok(fs.existsSync(p.path), 'folder untouched');
  for (const bad of [{ id: 'nope', patch: {} }, { id: p.id, patch: null }, { id: p.id, patch: 'x' }, {}]) { const r = await fixed.updateProject(bad); ok(r && typeof r.ok === 'boolean', 'bad update threw'); }
  const other = await proj(mkdir(work, 'a06b'));
  const clash = await fixed.updateProject({ id: other.id, patch: { path: p.path.toUpperCase() } });
  ok(!clash.ok && /already uses/.test(clash.error), 'two projects may not share a folder: ' + JSON.stringify(clash).slice(0, 120));
  await before('moving a project onto another project\'s folder', async (s) => { const r = await s.updateProject({ id: other.id, patch: { path: p.path } }); return r.ok ? 'accepted: two projects on one folder' : 'refused'; });
});
await test('A07 remove without deleting chats: chats stay (under No project), folder stays', async () => {
  const dir = mkdir(work, 'a07'); fs.writeFileSync(path.join(dir, 'index.html'), '<h1>keep</h1>');
  const p = await proj(dir);
  const s1 = writeSession(dir, { label: 'one' }), s2 = writeSession(dir, { label: 'two' });
  const r = await fixed.removeProject({ id: p.id, trashChats: false });
  ok(r.ok && r.trashed === 0, JSON.stringify(r));
  ok(fs.existsSync(s1) && fs.existsSync(s2), 'sessions must stay');
  const { chats } = await fixed.listChats();
  eq(chats.map(c => c.projectId), [null, null], 'chats moved to No project');
  eq(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), '<h1>keep</h1>', 'project file');
  eq(state.projects.length, 0, 'project gone');
  ok(!(await fixed.removeProject({ id: p.id })).ok, 'removing twice is refused politely');
});
await test('A08 remove with chats: its sessions leave zot-home\\sessions, nothing else does, the folder is never deleted', async () => {
  const dir = mkdir(work, 'a08', 'proj'), sub = mkdir(dir, 'src'), twin = mkdir(work, 'a08', 'proj2'), inner = mkdir(dir, 'nested');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'A'); fs.writeFileSync(path.join(sub, 'b.txt'), 'B');
  const p = await proj(dir), pt = await proj(twin), pin = await proj(inner);
  const mine = [writeSession(dir, { label: 'm1' }), writeSession(sub, { label: 'm2' }), writeSession(dir.toUpperCase(), { label: 'm3' })];
  const others = [writeSession(twin, { label: 'o1' }), writeSession(inner, { label: 'o2' }), writeSession(os.tmpdir(), { label: 'o3' })];
  fs.writeFileSync(mine[0] + '.lock', 'x');
  const r = await fixed.removeProject({ id: p.id, trashChats: true });
  ok(r.ok && r.trashed === 3, JSON.stringify(r));
  ok(mine.every(f => !fs.existsSync(f)), 'its sessions are still in zot-home\\sessions');
  ok(!fs.existsSync(mine[0] + '.lock'), 'lock file left behind');
  ok(others.every(f => fs.existsSync(f)), 'a session of another project was deleted');
  eq(lsAll(dir).map(f => path.relative(dir, f)).sort(), ['a.txt', 'src\\b.txt'], 'project folder content');
  ok(fs.statSync(inner).isDirectory() && fs.statSync(twin).isDirectory(), 'folders');
  eq(fs.readdirSync(path.join(userData, 'test-recycle-bin')).length, 3, 'deleted chats are in the (test) recycle bin');
  eq(state.projects.map(x => x.id).sort(), [pt.id, pin.id].sort(), 'other projects stay');
  eq((await fixed.listChats()).chats.length, 3, 'three chats left');
});
await test('A09 folder deleted or renamed while the app runs: marked missing, sending refused politely, nothing started', async () => {
  const dir = mkdir(work, 'a09');
  const p = await proj(dir);
  const first = await runOnce(fixed, { chatKey: 'new:a09', prompt: 'hello', cwd: dir });
  ok(first.exit && first.exit.code === 0 && first.exit.sessionPath, 'first run');
  fs.renameSync(dir, dir + '-moved');
  events.length = 0;
  ok(await fixed.checkMissing(), 'the change was not noticed');
  ok(events.some(([c]) => c === 'projects:changed'), 'window not told');
  ok(!(await fixed.checkMissing()), 'told again without a change');
  eq((await fixed.listProjects()).projects[0].missing, true, 'missing flag');
  const n0 = sessionFiles().length;
  for (const o of [{ chatKey: 'new:a09b', prompt: 'new chat', cwd: dir }, { chatKey: first.exit.sessionPath, sessionPath: first.exit.sessionPath, prompt: 'follow up', cwd: dir }]) {
    const r = await fixed.startRun(o);
    ok(!r.ok && r.folderMissing && /moved or deleted/.test(r.error) && !/ENOENT|spawn/.test(r.error), JSON.stringify(r).slice(0, 200));
  }
  eq(fixed.listRuns().length, 0, 'a run was started');
  eq(sessionFiles().length, n0, 'a session was written');
  eq((await fixed.listChats()).chats.length, 1, 'the old chat is still listed');
  ok((await fixed.loadChat({ key: first.exit.sessionPath })).ok, 'the old chat can still be read');
  fs.renameSync(dir + '-moved', dir);
  await fixed.checkMissing();
  eq((await fixed.listProjects()).projects[0].missing, false, 'back again');
  ok((await runOnce(fixed, { chatKey: first.exit.sessionPath, sessionPath: first.exit.sessionPath, prompt: 'works again', cwd: dir })).exit.code === 0, 'sending works again');
  eq(p.id, state.projects[0].id, 'same project');
});
await test('A10 forty projects', async () => {
  const t0 = Date.now();
  for (let i = 0; i < 40; i++) { const d = mkdir(work, 'a10', 'project ' + i); await proj(d, 'Project ' + i); writeSession(d, { label: 'p' + i + 'x' }); }
  const made = Date.now() - t0;
  const t1 = Date.now();
  const l = await fixed.listProjects(), c = await fixed.listChats();
  const ms = Date.now() - t1;
  eq(l.projects.length, 40, 'projects'); eq(new Set(l.projects.map(p => p.id)).size, 40, 'unique ids');
  eq(c.chats.length, 40, 'chats'); eq(new Set(c.chats.map(x => x.projectId)).size, 40, 'each chat in its own project');
  ok(ms < 1500, `listing 40 projects and chats took ${ms} ms`);
  console.log(`     created in ${made} ms, listed in ${ms} ms`);
});
await test('A11 folder with spaces and unicode in its path: project, run, session, grouping', async () => {
  const dir = mkdir(work, 'a11 Müller & Söhne', 'Čaj & Šećer (2026) 日本');
  const p = await proj(dir);
  const r = await runOnce(fixed, { chatKey: 'new:a11', prompt: 'where am I [args]', cwd: dir });
  ok(r.exit && r.exit.code === 0, 'run failed: ' + JSON.stringify(r.exit || r.start).slice(0, 200));
  ok(r.text.includes(JSON.stringify(dir).slice(1, -1)), 'zot did not get the folder: ' + r.text.slice(0, 200));
  const { chats } = await fixed.listChats();
  eq(chats.length, 1, 'one chat'); eq(chats[0].projectId, p.id, 'grouped under the project'); eq(chats[0].cwd, dir, 'cwd');
});
await test('A12 read-only folder: project works, a run answers, nothing crashes', async () => {
  const dir = mkdir(work, 'a12-readonly');
  const d = await fakeFs({ op: 'deny', path: dir });
  try {
    ok(d.ok, 'could not make the folder read-only: ' + d.error);
    let wrote = true; try { fs.writeFileSync(path.join(dir, 'x.txt'), 'x'); } catch { wrote = false; }
    ok(!wrote, 'the folder is not really read-only');
    const p = await proj(dir);
    const r = await runOnce(fixed, { chatKey: 'new:a12', prompt: 'write something [tools]', cwd: dir });
    ok(r.exit && r.exit.code === 0 && /Fake answer/.test(r.text), 'run: ' + JSON.stringify(r.exit || r.start).slice(0, 200));
    eq((await fixed.listChats()).chats[0].projectId, p.id, 'chat saved under the project');
    ok((await fixed.createProject({ mode: 'new', parentDir: dir, name: 'child', github: 'none', git: false })).ok === false, 'creating a folder inside must fail politely');
  } finally { await fakeFs({ op: 'allow', path: dir }); }
});

/* =================================================================== B. chats */
await test('B01 first message makes exactly one session; follow-ups append to the same file', async () => {
  const dir = mkdir(work, 'b01'); const p = await proj(dir);
  const a = await runOnce(fixed, { chatKey: 'new:b01', prompt: 'first message', cwd: dir });
  ok(a.exit && a.exit.code === 0 && a.exit.sessionPath, JSON.stringify(a.exit || a.start).slice(0, 200));
  eq(sessionFiles().length, 1, 'session files after the first message');
  const size1 = fs.statSync(a.exit.sessionPath).size;
  for (const t of ['second', 'third']) { const b = await runOnce(fixed, { chatKey: a.exit.sessionPath, sessionPath: a.exit.sessionPath, prompt: t, cwd: dir }); eq(b.exit.sessionPath, a.exit.sessionPath, 'same session'); }
  eq(sessionFiles().length, 1, 'session files after follow-ups');
  ok(fs.statSync(a.exit.sessionPath).size > size1, 'file did not grow');
  const l = await fixed.loadChat({ key: a.exit.sessionPath });
  eq(l.messages.filter(m => m.role === 'user').map(m => m.blocks[0].text), ['first message', 'second', 'third'], 'messages in order');
  const { chats } = await fixed.listChats();
  eq(chats.length, 1, 'one row'); eq(chats[0].title, 'first message', 'title'); eq(chats[0].projectId, p.id, 'project');
  ok(validJsonl(a.exit.sessionPath), 'session file is valid');
});
await test('B02 while the first answer is still coming the chat is not listed twice', async () => {
  const dir = mkdir(work, 'b02');
  const r = await fixed.startRun({ chatKey: 'new:b02', prompt: 'slow one [stream:1500:bb]', cwd: dir });
  ok(r.ok);
  await sleep(700);
  eq((await fixed.listChats()).chats.length, 0, 'listed from disk while the window still shows its own row');
  const ex = await exitOf(r.runId);
  eq((await fixed.listChats()).chats.length, 1, 'listed once after the answer');
  ok(ex.sessionPath, 'session path reported');
});
await test('B03 titles from the first message: long, multi-line, emoji, markdown, html, huge', async () => {
  const dir = mkdir(work, 'b03');
  const cases = {
    long: 'word '.repeat(200), multi: 'line one\n\n\tline two\r\nline three', emoji: '😀'.repeat(90), odd: 'a' + '👩‍👩‍👧‍👦🚀'.repeat(30),
    md: '# Heading **bold** `code` [link](https://x.y) | a | b |', html: '<script>alert(1)</script><img src=x onerror=alert(2)><b>bold</b>', spaces: '   \n  ',
    huge: '🚀 start\n' + 'x'.repeat(200000), bidi: 'safe \u202Egnp.exe \u2066x', attach: 'look at this\n\n[Attached files. Open each one with the read tool before answering]\n- C:\\x\\y.png',
    esc: 'q"uote\\back\\\\slash\u0001ctl ' + 'é'.repeat(700),
  };
  const files = {};
  for (const [k, text] of Object.entries(cases)) files[k] = writeSession(dir, { texts: [text], name: 'b03-' + k });
  const { chats } = await fixed.listChats();
  const t = (k) => chats.find(c => c.key === files[k]).title;
  for (const k of Object.keys(cases)) {
    if (k === 'spaces') continue;
    const title = t(k);
    ok(typeof title === 'string' && title.length > 0 && Array.from(title).length <= 73 && !/[\r\n\t]/.test(title) && !loneSurrogate(title) && !/[\u202A-\u202E\u2066-\u2069]/.test(title), `${k}: ${JSON.stringify(title)}`);
  }
  eq(t('multi'), 'line one line two line three', 'multi-line'); eq(t('attach'), 'look at this', 'attachment list is not part of the title');
  eq(t('md'), cases.md, 'markdown is kept as plain text'); eq(t('html'), cases.html, 'html is kept as plain text');
  ok(t('huge').startsWith('🚀 start xxxx'), 'huge: ' + t('huge').slice(0, 30));
  eq(t('bidi'), 'safe gnp.exe x', 'direction marks removed');
  ok(t('esc').startsWith('q"uote\\back\\\\slash'), 'escapes: ' + t('esc').slice(0, 30));
  ok(!chats.some(c => c.key === files.spaces) || t('spaces') === 'New chat', 'blank first message');
  await before('title of "a" + 60 emoji', async (s) => { const x = (await s.listChats()).chats.find(c => c.key === files.odd).title; return loneSurrogate(x) ? 'ends in half an emoji (broken character)' : 'fine'; });
});
await test('B04 rename, pin, unread; names survive a moment in which the file cannot be read', async () => {
  const dir = mkdir(work, 'b04');
  const f = writeSession(dir, { label: 'orig' }), g = writeSession(dir, { label: 'other' });
  ok((await fixed.setMeta({ key: f, patch: { title: '  My   renamed\nchat ' + '😀'.repeat(130) } })).ok);
  let c = (await fixed.listChats()).chats.find(x => x.key === f);
  ok(c.title.startsWith('My renamed chat 😀') && Array.from(c.title).length === 120 && !loneSurrogate(c.title), 'title: ' + c.title.length);
  await fixed.setMeta({ key: f, patch: { title: 'Kept name', pinned: true, unread: true, parent: g } });
  c = (await fixed.listChats()).chats.find(x => x.key === f);
  eq([c.title, c.pinned, c.unread, c.parent], ['Kept name', true, true, g], 'meta');
  await fixed.loadChat({ key: f });
  eq((await fixed.listChats()).chats.find(x => x.key === f).unread, false, 'opening clears unread');
  await fixed.setMeta({ key: f, patch: { title: '' } });
  eq((await fixed.listChats()).chats.find(x => x.key === f).title, 'orig question 0', 'empty name falls back to the first message');
  await fixed.setMeta({ key: f, patch: { title: 'Kept name' } });
  for (const bad of [{ key: 'new:abc', patch: { title: 'x' } }, { key: 'C:\\Windows\\win.ini', patch: { pinned: true } }, { key: f, patch: null }, { key: 5, patch: {} }, { key: path.join(sessions, '..', '..', 'x.jsonl'), patch: { title: 'x' } }]) ok(!(await fixed.setMeta(bad)).ok, 'bad setMeta accepted: ' + JSON.stringify(bad).slice(0, 80));
  eq(Object.keys(state.chatMeta).sort(), [f].sort(), 'only real chats are remembered');
  ok(!(await fixed.setMeta({ key: f, patch: { parent: f } })).ok === false && (await fixed.listChats()).chats.find(x => x.key === f).parent === g, 'a chat cannot become its own parent');
  // zot rewrites a session (compaction) or a sync tool locks it: for a moment there is no readable header
  const body = fs.readFileSync(f);
  const demo = async (s) => { fs.writeFileSync(f, ''); await s.listChats(); fs.writeFileSync(f, body); const x = (await s.listChats()).chats.find(y => y.key === f); return x; };
  if (orig) { const keep = JSON.stringify(state.chatMeta); const x = await demo(orig); info(`chat renamed "Kept name" + pinned, file unreadable for one refresh -> afterwards title "${x.title}", pinned ${x.pinned}, parent ${x.parent ? 'kept' : 'LOST'}`); state.chatMeta = JSON.parse(keep); }
  const x = await demo(fixed);
  eq([x.title, x.pinned, x.parent], ['Kept name', true, g], 'name, pin and parent after the file was unreadable for a moment');
  fs.unlinkSync(f);
  await fixed.listChats();
  ok(!state.chatMeta[f], 'details of a really deleted chat are forgotten');
});
await test('B05 delete one and many; nothing outside zot-home\\sessions can be read, copied or deleted', async () => {
  const dir = mkdir(work, 'b05');
  const fsx = Array.from({ length: 6 }, (_, i) => writeSession(dir, { label: 'd' + i }));
  for (const f of fsx) await fixed.setMeta({ key: f, patch: { pinned: true } });
  const one = await fixed.removeChat({ keys: [fsx[0]] });
  ok(one.ok && one.removed === 1 && /1 chat moved/.test(one.message), JSON.stringify(one));
  const many = await fixed.removeChat({ keys: [fsx[1], fsx[2], fsx[3], fsx[1], fsx[0], 'C:\\Windows\\win.ini'] });
  ok(many.ok && many.removed === 3, JSON.stringify(many));
  eq(fsx.map(f => fs.existsSync(f)), [false, false, false, false, true, true], 'files');
  eq(Object.keys(state.chatMeta).sort(), [fsx[4], fsx[5]].sort(), 'meta of deleted chats is gone');
  eq((await fixed.listChats()).chats.length, 2, 'listed');
  const victim = path.join(ROOT, 'victim.jsonl'); const vbody = '{"type":"meta","meta":{"id":"v","cwd":"C:\\\\x"}}\n{"type":"message","message":{"role":"user","content":[{"text":"private"}]}}\n';
  fs.writeFileSync(victim, vbody);
  const sneaky = path.join(sessions, 'x') + '\\..\\..\\..\\..\\victim.jsonl';
  eq(path.resolve(sneaky), victim, 'test path');
  for (const k of [victim, sneaky, sneaky.replace(/\\/g, '/'), sessions, path.join(sessions, 'a.txt'), '', null, {}, ['x']]) {
    for (const [name, r] of [['remove', await fixed.removeChat({ keys: [k] })], ['load', await fixed.loadChat({ key: k })], ['fork', await fixed.forkChat({ key: k })], ['run', await fixed.startRun({ chatKey: 'x', sessionPath: k || 'x', prompt: 'hi', cwd: dir })]]) ok(r && r.ok === false && typeof r.error === 'string', `${name} accepted ${JSON.stringify(k)}`);
  }
  eq(fs.readFileSync(victim, 'utf8'), vbody, 'file outside sessions');
  eq(fixed.listRuns().length, 0, 'runs');
  for (const bad of [{}, { keys: null }, { keys: 'x' }, { keys: [] }]) ok(!(await fixed.removeChat(bad)).ok, 'bad remove');
  await before('chats:remove / chats:load / chats:fork with a ..\\ path that points outside zot-home\\sessions', async (s) => {
    const l = await s.loadChat({ key: sneaky }); const f = await s.forkChat({ key: sneaky }); if (f.ok) { try { fs.unlinkSync(f.key); } catch { /* */ } delete state.chatMeta[f.key]; }
    await s.removeChat({ keys: [sneaky] }); const gone = !fs.existsSync(victim); if (gone) fs.writeFileSync(victim, vbody);
    return `load ${l.ok ? 'READ the file (' + l.messages.length + ' message)' : 'refused'}, fork ${f.ok ? 'COPIED it' : 'refused'}, remove ${gone ? 'DELETED it' : 'refused'}`;
  });
});
await test('B06 chats made outside Studio appear, in the right project; odd and broken files never break the list', async () => {
  const dir = mkdir(work, 'b06'), loose = mkdir(work, 'b06-not-a-project'); const p = await proj(dir);
  const good = writeSession(dir, { label: 'outside' }), other = writeSession(loose, { label: 'loose' });
  const d = sessDir(dir);
  const put = (name, body) => { const f = path.join(d, name + '.jsonl'); fs.writeFileSync(f, body); return f; };
  const meta = (extra = {}) => JSON.stringify({ type: 'meta', meta: { id: crypto.randomUUID(), cwd: dir, model: 'm', provider: 'p', started: new Date().toISOString(), ...extra } });
  const msg = (role, text) => JSON.stringify({ type: 'message', message: { role, content: [{ text }], time: new Date().toISOString() } });
  const odd = {
    zero: put('zero', ''), blank: put('blank', '\n\n   \n'), garbage: put('garbage', 'not json at all\n{{{\n\u0000\u0001'), nometa: put('nometa', msg('user', 'no header') + '\n'),
    metaonly: put('metaonly', meta() + '\n'),
    corrupt: put('corrupt', [meta(), 'garbage line', msg('user', 'corrupt first'), '{"type":"message","message":', msg('assistant', 'still here'), '{"type":"message"}', '{"type":"message","message":"text"}', '{"type":"message","message":{"content":[{"text":"no role"}]}}', '5', 'null', '[]', '"str"', '{"type":"usage","cumulative":"x"}', msg('user', 'corrupt last')].join('\n') + '\n{"type":"mess'),
    nulls: put('nulls', [meta(), JSON.stringify({ type: 'message', message: { role: 'user', content: [null, 7, 'str', { text: 'nulls first' }], time: 'not a date' } }), JSON.stringify({ type: 'message', message: { role: 'tool', content: [{ call_id: 'c', content: [null, { text: 'r' }, { mime_type: 'image/png', data: 5 }] }] } }), JSON.stringify({ type: 'message', message: { role: 'assistant', content: { not: 'an array' } } })].join('\n') + '\n'),
    types: put('types', [JSON.stringify({ type: 'meta', meta: { id: 9, cwd: 123, model: {}, provider: [], started: 'yesterday', title: { a: 1 }, alias: 5 } }), msg('user', 'odd types')].join('\n') + '\n'),
    titled: put('titled', [meta({ title: 'Title\nfrom zot \u202E' + 'z'.repeat(300) }), msg('user', 'has a title')].join('\n') + '\n'),
    crlf: put('crlf', [meta(), msg('user', 'windows line ends'), msg('assistant', 'ok')].join('\r\n') + '\r\n'),
    bom: put('bom', '\uFEFF' + [meta(), msg('user', 'with bom')].join('\n') + '\n'),
  };
  fs.writeFileSync(path.join(d, 'notes.txt'), 'not a session'); fs.mkdirSync(path.join(d, 'folder.jsonl')); fs.writeFileSync(path.join(sessions, 'stray.jsonl'), meta() + '\n' + msg('user', 'stray') + '\n');
  const r = await fixed.listChats();
  ok(r.ok, 'list failed');
  const by = (f) => r.chats.find(c => c.key === f);
  ok(by(good) && by(good).projectId === p.id, 'outside chat not under its project');
  ok(by(other) && by(other).projectId === null, 'chat of a folder that is not a project');
  for (const k of ['zero', 'blank', 'garbage', 'nometa', 'metaonly']) ok(!by(odd[k]), `${k} file should not be shown as a chat`);
  for (const k of ['corrupt', 'nulls', 'types', 'titled', 'crlf']) ok(by(odd[k]), `${k} file is missing from the list`);
  for (const c of r.chats) ok(typeof c.title === 'string' && c.title && typeof c.cwd === 'string' && typeof c.updated === 'string' && Number.isFinite(Date.parse(c.updated)) && typeof c.provider === 'string' && typeof c.model === 'string', 'odd fields in ' + JSON.stringify(c).slice(0, 300));
  eq(by(odd.corrupt).title, 'corrupt first', 'corrupt title'); eq(by(odd.nulls).title, 'nulls first', 'nulls title'); eq(by(odd.types).title, 'odd types', 'types title');
  ok(by(odd.titled).title.startsWith('Title from zot zzz') && Array.from(by(odd.titled).title).length <= 121, 'zot title: ' + by(odd.titled).title.slice(0, 40));
  for (const k of Object.keys(odd)) {
    const l = await fixed.loadChat({ key: odd[k] });
    ok(l && typeof l.ok === 'boolean' && (!l.ok ? typeof l.error === 'string' : Array.isArray(l.messages)), `${k}: load gave ${JSON.stringify(l).slice(0, 200)}`);
    if (l.ok) for (const m of l.messages) ok(typeof m.role === 'string' && Array.isArray(m.blocks), `${k}: bad message ${JSON.stringify(m).slice(0, 200)}`);
  }
  eq((await fixed.loadChat({ key: odd.corrupt })).messages.map(m => m.blocks[0] && m.blocks[0].text), ['corrupt first', 'still here', 'corrupt last'], 'good lines of the corrupt file');
  eq((await fixed.loadChat({ key: odd.crlf })).messages.length, 2, 'CRLF file');
  eq((await fixed.loadChat({ key: odd.zero })).messages.length, 0, '0-byte file loads as empty');
  ok(!(await fixed.forkChat({ key: odd.zero })).ok && !(await fixed.forkChat({ key: odd.garbage })).ok, 'fork of a file without a header must be refused');
  ok((await fixed.searchChats({ query: 'corrupt' })).hits.length === 1, 'search over broken files');
  await before('session whose header has title: {object} / content: [null, ...]', async (s) => { const l = (await s.listChats()).chats; const t = l.find(c => c.key === odd.types), n = l.find(c => c.key === odd.nulls); return `odd types: ${t ? 'listed with title of type ' + typeof t.title : 'hidden'}; null in content: ${n ? 'listed' : 'chat hidden from the list'}`; });
});
await test('B07 a 30 MB chat and a 5000-message chat: list and open stay fast, earlier messages can be loaded', async () => {
  const dir = mkdir(work, 'b07');
  const big = writeSession(dir, { label: 'big', messages: 160, pad: 100000, name: 'b07-30mb' });
  const many = writeSession(dir, { label: 'many', messages: 2500, name: 'b07-5000' });
  const more = writeSession(dir, { label: 'more', messages: 3500, name: 'b07-7000' });
  ok(fs.statSync(big).size > 30 * 1024 * 1024, 'big file is ' + fs.statSync(big).size);
  let t = Date.now(); const l1 = await fixed.listChats(); const listMs = Date.now() - t;
  t = Date.now(); await fixed.listChats(); const list2 = Date.now() - t;
  eq(l1.chats.length, 3, 'chats');
  t = Date.now(); const b = await fixed.loadChat({ key: big, limit: 300 }); const bigMs = Date.now() - t;
  ok(b.ok && b.total === 320 && b.messages.length === 300 && b.hiddenBefore === 20, `big: ${b.total}/${b.messages.length}/${b.hiddenBefore}`);
  ok(JSON.stringify(b.messages).length < 25 * 1024 * 1024, 'payload to the window is too large: ' + JSON.stringify(b.messages).length);
  t = Date.now(); const m = await fixed.loadChat({ key: many, limit: 300 }); const manyMs = Date.now() - t;
  ok(m.ok && m.total === 5000 && m.messages.length === 300 && m.hiddenBefore === 4700 && m.messages[0].role === 'user', `many: ${m.total}/${m.messages.length}/${m.hiddenBefore}`);
  eq(m.messages[m.messages.length - 1].blocks[0].text, 'many answer 2499', 'newest message is last');
  t = Date.now(); const all = await fixed.loadChat({ key: many, limit: 5000 }); const allMs = Date.now() - t;
  ok(all.ok && all.messages.length === 5000 && all.hiddenBefore === 0 && all.messages[0].blocks[0].text === 'many question 0', `load earlier: ${all.messages.length}/${all.hiddenBefore}`);
  const x = await fixed.loadChat({ key: more, limit: 5000 });
  console.log(`     list ${listMs} ms (again ${list2} ms), open 30 MB ${bigMs} ms, open 5000 messages ${manyMs} ms, load all 5000 ${allMs} ms; a 7000-message chat with limit 5000 still hides ${x.hiddenBefore}`);
  ok(listMs < 2000 && list2 < 300, `list took ${listMs}/${list2} ms`);
  ok(bigMs < 6000, `opening 30 MB took ${bigMs} ms`); ok(manyMs < 2000 && allMs < 3000, `opening 5000 messages took ${manyMs}/${allMs} ms`);
  for (const lim of [0, -5, 'x', 1e9, null]) ok((await fixed.loadChat({ key: many, limit: lim })).ok, 'odd limit ' + lim);
});
await test('B08 a file that is being written while Studio reads it', async () => {
  const dir = mkdir(work, 'b08');
  const f = writeSession(dir, { label: 'live', messages: 3 });
  const writer = fakeFs({ op: 'slowappend', path: f, count: 30, everyMs: 25, pad: 300 });
  let last = 0, reads = 0, forks = 0;
  const done = writer.then(() => 'done');
  for (;;) {
    const l = await fixed.loadChat({ key: f });
    ok(l.ok && l.messages.length >= last, `messages went from ${last} to ${l.messages && l.messages.length}: ${l.error}`);
    for (const m of l.messages) ok(m.blocks.every(b => typeof b.text === 'string'), 'half a message was shown');
    last = l.messages.length; reads++;
    const c = await fixed.listChats(); ok(c.ok && c.chats.length >= 1, 'list failed while writing');
    if (reads % 5 === 0) { const k = await fixed.forkChat({ key: f }); ok(k.ok && validJsonl(k.key), 'copy made while writing is damaged'); fs.unlinkSync(k.key); forks++; }
    const s = await fixed.searchChats({ query: 'live line' }); ok(s.ok, 'search failed while writing');
    if (await Promise.race([done, sleep(15)]) === 'done') break;
  }
  eq((await fixed.loadChat({ key: f })).messages.length, 36, 'all messages after the writer finished');
  ok(reads >= 5 && forks >= 1, `only ${reads} reads / ${forks} copies happened during the write`);
  console.log(`     ${reads} reads and ${forks} copies while 30 messages were appended`);
});
await test('B09 two chats at once in two projects: every piece of text lands in its own chat', async () => {
  const d1 = mkdir(work, 'b09-one'), d2 = mkdir(work, 'b09-two');
  const p1 = await proj(d1), p2 = await proj(d2);
  const [a, b] = await Promise.all([fixed.startRun({ chatKey: 'new:b09a', prompt: '[stream:1500:alpha]', cwd: d1 }), fixed.startRun({ chatKey: 'new:b09b', prompt: '[stream:1500:beta]', cwd: d2 })]);
  ok(a.ok && b.ok, 'both must start');
  eq(fixed.listRuns().map(r => r.projectId).sort(), [p1.id, p2.id].sort(), 'run list shows both projects');
  const [ea, eb] = await Promise.all([exitOf(a.runId), exitOf(b.runId)]);
  const items = events.filter(([c]) => c === 'run:events').flatMap(([, p]) => p.items);
  for (const i of items) { const t = JSON.stringify(i.event); ok(i.runId === a.runId ? (i.chatKey === 'new:b09a' && !/beta-/.test(t)) : (i.chatKey === 'new:b09b' && !/alpha-/.test(t)), 'an event landed in the wrong chat: ' + t.slice(0, 120)); }
  ok(/alpha-5/.test(textOfRun(a.runId)) && /beta-5/.test(textOfRun(b.runId)), 'texts');
  ok(ea.sessionPath !== eb.sessionPath && ea.code === 0 && eb.code === 0, 'two sessions');
  const la = await fixed.loadChat({ key: ea.sessionPath }), lb = await fixed.loadChat({ key: eb.sessionPath });
  ok(/alpha-/.test(JSON.stringify(la.messages)) && !/beta-/.test(JSON.stringify(la.messages)) && /beta-/.test(JSON.stringify(lb.messages)) && !/alpha-/.test(JSON.stringify(lb.messages)), 'saved texts are mixed');
  const { chats } = await fixed.listChats();
  eq(chats.map(c => c.projectId).sort(), [p1.id, p2.id].sort(), 'each chat in its project');
});
await test('B10 six at once is the limit, the seventh is refused politely, a freed place can be used', async () => {
  const dir = mkdir(work, 'b10');
  const starts = await Promise.all(Array.from({ length: 9 }, (_, i) => fixed.startRun({ chatKey: 'new:b10-' + i, prompt: `[stream:2500:r${i}]`, cwd: dir })));
  const okN = starts.filter(r => r.ok), no = starts.filter(r => !r.ok);
  eq(okN.length, 6, 'started at the same moment');
  for (const r of no) ok(r.limit && /6 tasks are already running/.test(r.error), JSON.stringify(r));
  eq(fixed.listRuns().length, 6, 'run list');
  const late = await fixed.startRun({ chatKey: 'new:b10-late', prompt: 'one more', cwd: dir });
  ok(!late.ok && late.limit, 'seventh: ' + JSON.stringify(late));
  // zot writes its session file when it has started. On a slow machine (CI) a stop can come before that, and the
  // stopped chat then rightly leaves no file: wait until all six are really running, so the count below is exact.
  for (const t0 = Date.now(); sessionFiles().length < 6 && Date.now() - t0 < 20000;) await new Promise(r => setTimeout(r, 50));
  eq(sessionFiles().length, 6, 'all six zot processes started before one is stopped');
  ok((await fixed.stopRun({ runId: okN[0].runId })).ok, 'stop one');
  await exitOf(okN[0].runId);
  const again = await runOnce(fixed, { chatKey: 'new:b10-again', prompt: 'now there is room', cwd: dir });
  ok(again.exit && again.exit.code === 0, 'after one stopped a new one must start: ' + JSON.stringify(again.start));
  await Promise.all(okN.slice(1).map(r => exitOf(r.runId)));
  eq(fixed.listRuns().length, 0, 'all finished');
  eq(sessionFiles().length, 7, 'six chats plus the late one');
  await before('nine chats started in the same instant', async (s) => {
    const r = await Promise.all(Array.from({ length: 9 }, (_, i) => s.startRun({ chatKey: 'new:b10o-' + i, prompt: `[stream:300:o${i}]`, cwd: dir })));
    const n = r.filter(x => x.ok).length; await Promise.all(r.filter(x => x.ok).map(x => exitOf(x.runId))); return `${n} zot processes started (limit is 6)`;
  });
});
await test('B11 one chat never runs twice (double click, same session from two places)', async () => {
  const dir = mkdir(work, 'b11');
  const twice = await Promise.all([fixed.startRun({ chatKey: 'new:b11', prompt: '[stream:800:dd]', cwd: dir }), fixed.startRun({ chatKey: 'new:b11', prompt: '[stream:800:dd]', cwd: dir })]);
  eq(twice.filter(r => r.ok).length, 1, 'two starts in the same instant');
  ok(twice.find(r => !r.ok).busy && /already working/.test(twice.find(r => !r.ok).error), 'refusal text');
  const ex = await exitOf(twice.find(r => r.ok).runId);
  eq(sessionFiles().length, 1, 'sessions');
  const sp = ex.sessionPath;
  const both = await Promise.all([fixed.startRun({ chatKey: sp, sessionPath: sp, prompt: '[stream:600:ee]', cwd: dir }), fixed.startRun({ chatKey: 'other-window', sessionPath: sp.toUpperCase(), prompt: 'second', cwd: dir }), fixed.startRun({ chatKey: 'third', sessionPath: sp.replace(/\\/g, '/'), prompt: 'third', cwd: dir })]);
  eq(both.filter(r => r.ok).length, 1, 'same session started from two places');
  ok(!(await fixed.removeChat({ keys: [sp.toUpperCase()] })).ok && fs.existsSync(sp), 'a working chat was deleted');
  await exitOf(both.find(r => r.ok).runId);
  eq((await fixed.loadChat({ key: sp })).messages.filter(m => m.role === 'user').length, 2, 'user messages in the session');
  ok(validJsonl(sp), 'session valid');
  await before('the same chat started twice in the same instant', async (s) => {
    const r = await Promise.all([s.startRun({ chatKey: 'new:b11o', prompt: '[stream:300:x]', cwd: dir }), s.startRun({ chatKey: 'new:b11o', prompt: '[stream:300:x]', cwd: dir })]);
    await Promise.all(r.filter(x => x.ok).map(x => exitOf(x.runId))); return `${r.filter(x => x.ok).length} zot processes for one chat`;
  });
});
await test('B12 stop while thinking, inside a tool, at the very end, and twice', async () => {
  const dir = mkdir(work, 'b12');
  const cases = [['thinking', '[think:20000] hi', 500, 'reasoning_delta'], ['tool', '[toolhang:20000] hi', 700, 'tool_call'], ['writing', '[stream:20000:ww]', 600, 'text_delta'], ['end', 'short [linger:20000]', 0, 'done']];
  for (const [name, prompt, waitMs, sign] of cases) {
    const r = await fixed.startRun({ chatKey: 'new:b12-' + name, prompt, cwd: dir });
    ok(r.ok, name + ' did not start');
    const seen = await waitEvent((c, p) => c === 'run:events' && p.items.some(i => i.runId === r.runId && i.event.type === sign), 8000);
    ok(seen, `${name}: never reached "${sign}"`);
    await sleep(waitMs ? 150 : 0);
    const pid = fixed.listRuns().find(x => x.runId === r.runId).pid;
    const t0 = Date.now();
    const [s1, s2] = await Promise.all([fixed.stopRun({ runId: r.runId }), fixed.stopRun({ chatKey: 'new:b12-' + name })]);
    ok(s1.ok || s2.ok, `${name}: stop failed`);
    const ex = await exitOf(r.runId, 8000);
    ok(ex && ex.stopped === true, `${name}: exit ${JSON.stringify(ex).slice(0, 160)}`);
    ok(Date.now() - t0 < 5000, `${name}: stopping took ${Date.now() - t0} ms`);
    for (let i = 0; i < 40 && alive(pid); i++) await sleep(50);
    ok(!alive(pid), `${name}: the zot process is still running`);
    ok((await fixed.stopRun({ runId: r.runId })).ok, `${name}: stopping again must be harmless`);
    if (ex.sessionPath) { ok(validJsonl(ex.sessionPath), name + ': session damaged'); ok((await fixed.loadChat({ key: ex.sessionPath })).ok, name + ': unreadable after stop'); const nx = await runOnce(fixed, { chatKey: ex.sessionPath, sessionPath: ex.sessionPath, prompt: 'continue after stop', cwd: dir }); ok(nx.exit && nx.exit.code === 0, name + ': cannot continue after stop'); }
  }
  eq(fixed.listRuns().length, 0, 'runs left');
  ok((await fixed.stopRun({})).ok && (await fixed.stopRun({ runId: 'nope' })).ok, 'stopping nothing is harmless');
});
await test('B13 empty, blank, 200 000 characters, odd characters, failing and crashing zot', async () => {
  const dir = mkdir(work, 'b13');
  for (const prompt of ['', '   ', '\n\t \u00a0', null, 5, {}]) { const r = await fixed.startRun({ chatKey: 'new:b13e', prompt, cwd: dir }); ok(!r.ok && /Type a message/.test(r.error), 'blank accepted: ' + JSON.stringify(prompt)); }
  eq(sessionFiles().length, 0, 'a blank message made a session');
  const big = 'START ' + 'Ž€😀 <script>x</script> "q" \\ \n'.repeat(6452).slice(0, 199988) + ' END';
  eq(big.length, 200000 - 2, 'test text length');
  const r = await runOnce(fixed, { chatKey: 'new:b13big', prompt: big + '\ud83d', cwd: dir }, 30000);
  ok(r.exit && r.exit.code === 0, 'big message failed: ' + JSON.stringify(r.exit || r.start).slice(0, 200));
  const line = fs.readFileSync(r.exit.sessionPath, 'utf8').split('\n').find(l => l.includes('"role":"user"'));
  const got = JSON.parse(line).message.content[0].text;
  ok(got.startsWith(big) && got.length === big.length + 1 && !loneSurrogate(got), `zot received ${got.length} characters`);
  ok((await fixed.listChats()).chats[0].title.startsWith('START Ž€😀 <script>'), 'title of the big chat');
  const fail = await runOnce(fixed, { chatKey: 'new:b13f', prompt: 'please [fail]', cwd: dir });
  ok(fail.exit.code === 1 && /401/.test(fail.exit.stderr) && !fail.exit.stopped, 'failure: ' + JSON.stringify(fail.exit).slice(0, 200));
  const crash = await runOnce(fixed, { chatKey: 'new:b13c', prompt: 'please [crash]', cwd: dir });
  ok(crash.exit.code === 137, 'crash code ' + crash.exit.code);
  const after = await runOnce(fixed, { chatKey: crash.exit.sessionPath, sessionPath: crash.exit.sessionPath, prompt: 'again after the crash', cwd: dir });
  ok(after.exit.code === 0, 'the chat cannot continue after a crash');
  for (const bad of [null, undefined, 'x', 5, { prompt: 'hi' }, { chatKey: 'k', prompt: 'hi', cwd: 'relative' }, { chatKey: 'k', prompt: 'hi', cwd: 'Z:\\none' }, { chatKey: 'k', prompt: 'hi', cwd: 7 }, { chatKey: 'k', prompt: 'hi', cwd: dir, attachments: 'x' }]) { const x = await fixed.startRun(bad); ok(x && typeof x.ok === 'boolean', 'threw for ' + JSON.stringify(bad)); if (x.ok) await exitOf(x.runId); }
  eq(fixed.listRuns().length, 0, 'runs left');
});

/* ============================================================== C. sub-chats */
await test('C01 fork carries the history, three levels deep, links survive a restart', async () => {
  const dir = mkdir(work, 'c01'); const p = await proj(dir);
  const a = await runOnce(fixed, { chatKey: 'new:c01', prompt: 'root question', cwd: dir });
  const root = a.exit.sessionPath;
  const k1 = await fixed.forkChat({ key: root }); ok(k1.ok && k1.key !== root, JSON.stringify(k1));
  const l0 = await fixed.loadChat({ key: root }), l1 = await fixed.loadChat({ key: k1.key });
  eq(l1.messages.map(m => m.blocks.map(b => b.text)), l0.messages.map(m => m.blocks.map(b => b.text)), 'history copied');
  const r1 = await runOnce(fixed, { chatKey: k1.key, sessionPath: k1.key, prompt: 'child question', cwd: dir, parent: root });
  ok(r1.exit.code === 0);
  const k2 = await fixed.forkChat({ key: k1.key }); const r2 = await runOnce(fixed, { chatKey: k2.key, sessionPath: k2.key, prompt: 'grandchild question', cwd: dir });
  const k3 = await fixed.forkChat({ key: k2.key });
  ok(r2.exit.code === 0 && k3.ok);
  eq((await fixed.loadChat({ key: k3.key })).messages.filter(m => m.role === 'user').map(m => m.blocks[0].text), ['root question', 'child question', 'grandchild question'], 'third level has everything');
  eq((await fixed.loadChat({ key: root })).messages.length, l0.messages.length, 'the parent did not change');
  const ids = [root, k1.key, k2.key, k3.key].map(f => JSON.parse(fs.readFileSync(f, 'utf8').split('\n')[0]).meta.id);
  eq(new Set(ids).size, 4, 'every copy has its own id');
  ok([k1.key, k2.key, k3.key].every(validJsonl), 'copies are valid');
  const want = [[root, null], [k1.key, root], [k2.key, k1.key], [k3.key, k2.key]].sort((x, y) => x[0].localeCompare(y[0]));
  const tree = async () => (await fixed.listChats()).chats.map(c => [c.key, c.parent]).sort((x, y) => x[0].localeCompare(y[0]));
  eq(await tree(), want, 'tree');
  state = JSON.parse(JSON.stringify(state));   // what a restart does: state comes back from studio-state.json
  eq(await tree(), want, 'tree after restart');
  eq((await fixed.listChats()).chats.every(c => c.projectId === p.id), true, 'all in the project');
  const same = await Promise.all([fixed.forkChat({ key: root }), fixed.forkChat({ key: root }), fixed.forkChat({ key: root })]);
  eq(new Set(same.map(x => x.key)).size, 3, 'three copies made in the same second have three files');
});
await test('C02 deleting a parent never hides its sub-chats', async () => {
  const dir = mkdir(work, 'c02');
  const root = writeSession(dir, { label: 'root' });
  const kid = (await fixed.forkChat({ key: root })).key, grand = (await fixed.forkChat({ key: kid })).key, kid2 = (await fixed.forkChat({ key: root })).key;
  await fixed.setMeta({ key: kid, patch: { title: 'kid' } }); await fixed.setMeta({ key: grand, patch: { title: 'grand' } }); await fixed.setMeta({ key: kid2, patch: { title: 'kid2' } });
  const roots = async () => { const l = (await fixed.listChats()).chats; const keys = new Set(l.map(c => c.key)); const reach = new Set(); const walk = (k) => { reach.add(k); for (const c of l) if (c.parent === k) walk(c.key); }; for (const c of l) if (!c.parent) walk(c.key); return { n: l.length, unreachable: l.filter(c => !reach.has(c.key)).map(c => c.title), dangling: l.filter(c => c.parent && !keys.has(c.parent)).length }; };
  eq(await roots(), { n: 4, unreachable: [], dangling: 0 }, 'before');
  ok((await fixed.removeChat({ keys: [kid] })).ok);            // the middle one only
  let l = (await fixed.listChats()).chats;
  eq(l.find(c => c.key === grand).parent, root, 'the grandchild moves up one level, under its grandparent');
  eq(await roots(), { n: 3, unreachable: [], dangling: 0 }, 'after deleting the middle');
  fs.unlinkSync(root);                                          // deleted outside Studio
  eq(await roots(), { n: 2, unreachable: [], dangling: 0 }, 'after the root vanished');
  eq((await fixed.listChats()).chats.map(c => c.title).sort(), ['grand', 'kid2'], 'both survivors are listed');
  ok((await fixed.loadChat({ key: grand })).ok && (await fixed.loadChat({ key: kid2 })).ok, 'survivors can be opened');
  // a parent that exists but is not shown (no message yet), and parents in a circle
  const a = writeSession(dir, { label: 'a' }), b = writeSession(dir, { label: 'b' }), c = writeSession(dir, { label: 'c' }), hidden = writeSession(dir, { messages: 0 });
  state.chatMeta[a] = { parent: b }; state.chatMeta[b] = { parent: a }; state.chatMeta[c] = { parent: hidden }; state.chatMeta[grand] = { title: 'grand', parent: grand };
  if (orig) { const lo = (await orig.listChats()).chats; const keys = new Set(lo.map(x => x.key)); const top = lo.filter(x => !x.parent || !keys.has(x.parent)); const reach = new Set(); const walk = (k) => { if (reach.has(k)) return; reach.add(k); for (const x of lo) if (x.parent === k) walk(x.key); }; for (const x of lo.filter(y => !y.parent)) walk(x.key); info(`parents in a circle / parent without messages -> ${lo.length - reach.size} of ${lo.length} chats cannot be reached in the sidebar (${top.length} shown at the top)`); }
  eq(await roots(), { n: 5, unreachable: [], dangling: 0 }, 'circle and hidden parent');
});
await test('C03 fork while the parent is working, and of odd files', async () => {
  const dir = mkdir(work, 'c03');
  const a = await runOnce(fixed, { chatKey: 'new:c03', prompt: 'before', cwd: dir });
  const root = a.exit.sessionPath;
  const r = await fixed.startRun({ chatKey: root, sessionPath: root, prompt: '[toolhang:1500] working', cwd: dir });
  await waitEvent((c, p) => c === 'run:events' && p.items.some(i => i.runId === r.runId && i.event.type === 'tool_call'));
  const k = await fixed.forkChat({ key: root });
  ok(k.ok && validJsonl(k.key), 'fork during a run: ' + JSON.stringify(k).slice(0, 160));
  const lk = await fixed.loadChat({ key: k.key });
  ok(lk.ok && lk.messages.some(m => m.blocks.some(b => b.text === 'before')), 'history up to that moment');
  const sub = await runOnce(fixed, { chatKey: k.key, sessionPath: k.key, prompt: 'sub-chat works while the parent works', cwd: dir });
  ok(sub.exit && sub.exit.code === 0, 'the sub-chat must be usable while the parent runs: ' + JSON.stringify(sub.start));
  const ex = await exitOf(r.runId);
  ok(ex.code === 0 && validJsonl(root), 'parent finished normally');
  ok(!JSON.stringify((await fixed.loadChat({ key: root })).messages).includes('sub-chat works'), 'the sub-chat wrote into its parent');
  ok(!JSON.stringify((await fixed.loadChat({ key: k.key })).messages).includes('finally done'), 'the parent wrote into the sub-chat');
  const cut = writeSession(dir, { label: 'cut', noNewline: true, extra: ['{"type":"message","message":{"role":"assistant","content":[{"text":"half wri'] });
  const kc = await fixed.forkChat({ key: cut });
  ok(kc.ok && validJsonl(kc.key) && (await fixed.loadChat({ key: kc.key })).messages.length === 2, 'a half-written last line must not be copied');
  for (const bad of [null, 5, '', 'x', path.join(sessions, 'nope.jsonl'), {}]) ok(!(await fixed.forkChat({ key: bad })).ok, 'bad fork accepted');
});

/* ============================================================ E. attachments */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
await test('E01 attach by path: copies are made, originals are never touched, odd names are safe', async () => {
  const dir = mkdir(work, 'e01 files');
  const names = ['plain.png', 'with space.PNG', 'Čaj & Šećer (1).jpg', 'no-extension', 'archive.tar.gz', 'notes.txt', 'doc.pdf', 'weird.p!n#g', '日本語.webp', 'UPPER.JPEG', 'dot.at.end.', 'x'.repeat(150) + '.png'];
  const src = names.map((n, i) => { const f = path.join(dir, n); fs.writeFileSync(f, Buffer.concat([PNG, Buffer.from('#' + i)])); return f; });
  const beforeBytes = src.map(f => fs.readFileSync(f).toString('base64'));
  const r = await fixed.attach({ files: src });
  ok(r.ok && r.items.length === src.length, JSON.stringify(r).slice(0, 300));
  const sent = path.join(userData, 'media', 'sent');
  for (const it of r.items) { ok(path.dirname(it.file) === sent && /^[0-9a-f]{20}\.[a-z0-9]{1,8}$/.test(path.basename(it.file)), 'copy at an odd place: ' + it.file); ok(fs.existsSync(it.file), 'copy missing'); ok(it.url.startsWith('file:///') && !/[ ]/.test(it.url), 'url ' + it.url); ok(it.name.length <= 80 && !/[\\/:*?"<>|]/.test(it.name), 'name ' + it.name); }
  eq(r.items.map(i => i.kind), ['image', 'image', 'image', 'file', 'file', 'file', 'pdf', 'file', 'image', 'image', 'file', 'image'], 'kinds');
  eq(r.items.slice(0, 3).map(i => i.name), ['plain.png', 'with space.PNG', 'Čaj & Šećer (1).jpg'], 'names shown');
  eq(src.map(f => fs.readFileSync(f).toString('base64')), beforeBytes, 'originals changed');
  eq(fs.readdirSync(sent).length, src.length, 'one copy per file, no temp files left');
  eq(state.media.length, 0, 'nothing is in the library before the message is sent');
  const again = await fixed.attach({ files: [src[0], src[0]] });
  ok(again.ok && again.items.length === 1 && again.items[0].file === r.items[0].file, 'the same file twice is one attachment');
  const mixed = await fixed.attach({ files: [src[0], path.join(dir, 'missing.png'), dir, 'relative.png', 7, null] });
  ok(!mixed.ok && mixed.items.length === 1 && /missing\.png was not found/.test(mixed.error) && /is a folder/.test(mixed.error), 'problems must be named, good files kept: ' + JSON.stringify(mixed).slice(0, 300));
  const many = await fixed.attach({ files: Array.from({ length: 25 }, (_, i) => { const f = path.join(dir, `m${i}.txt`); fs.writeFileSync(f, 'file ' + i); return f; }) });
  ok(!many.ok && many.items.length === 20 && /first 20/.test(many.error), 'more than 20 files: ' + JSON.stringify(many).slice(0, 200));
  for (const bad of [{}, { files: 'x' }, { files: null }, { dataUrl: 5 }, { files: [{}] }]) { const x = await fixed.attach(bad); ok(x && typeof x.ok === 'boolean' && Array.isArray(x.items), 'threw for ' + JSON.stringify(bad)); }
  await before('attach of [good file, missing file, a folder]', async (s) => { const x = await s.attach({ files: [src[1], path.join(dir, 'missing.png'), dir] }); state.media = []; return `ok ${x.ok}, ${x.items.length} attached, message: ${x.error || 'none (the missing file and the folder are dropped without a word)'}`; });
});
await test('E02 attach by data URL: png, jpg, too large, not an image, wrong type, nonsense', async () => {
  const durl = (mime, buf) => `data:${mime};base64,${buf.toString('base64')}`;
  const p = await fixed.attach({ dataUrl: durl('image/png', PNG) }); const j = await fixed.attach({ dataUrl: durl('image/jpeg', JPG), name: 'photo from phone.jpg' });
  ok(p.ok && /^pasted-\d+\.png$/.test(p.items[0].name) && p.items[0].kind === 'image' && p.items[0].bytes === PNG.length, JSON.stringify(p).slice(0, 200));
  ok(j.ok && j.items[0].name === 'photo from phone.jpg' && j.items[0].file.endsWith('.jpg') && fs.readFileSync(j.items[0].file).equals(JPG), JSON.stringify(j).slice(0, 200));
  const huge = 'data:image/png;base64,' + 'A'.repeat(40 * 1024 * 1024);   // 30 MB of zero bytes
  const t0 = Date.now(); const h = await fixed.attach({ dataUrl: huge, name: 'huge.png' }); const ms = Date.now() - t0;
  ok(!h.ok && h.items.length === 0 && /larger than 25 MB/.test(h.error), 'a 30 MB picture must be refused: ' + JSON.stringify(h).slice(0, 200));
  const edge = await fixed.attach({ dataUrl: 'data:image/png;base64,' + Buffer.alloc(25 * 1024 * 1024 + 1).toString('base64'), name: 'edge.png' });
  ok(!edge.ok && /larger than 25 MB/.test(edge.error), '25 MB + 1 byte must be refused');
  const txt = await fixed.attach({ dataUrl: durl('text/plain', Buffer.from('hello')), name: 'note.txt' });
  ok(txt.ok && txt.items[0].kind === 'file' && fs.readFileSync(txt.items[0].file, 'utf8') === 'hello', 'a text file');
  const html = await fixed.attach({ dataUrl: durl('text/html', Buffer.from('<script>alert(1)</script>')), name: '..\\..\\..\\evil.html' });
  ok(html.ok && html.items[0].name === 'evil.html' && path.dirname(html.items[0].file) === path.join(userData, 'media', 'sent') && html.items[0].kind === 'file', 'path in the name: ' + JSON.stringify(html).slice(0, 200));
  const lie = await fixed.attach({ dataUrl: durl('image/png', Buffer.from('this is not a picture')), name: 'lie.png' });
  ok(lie.ok && lie.items[0].kind === 'image', 'wrong content with a picture name is stored (it is only ever shown as a broken picture)');
  const names = await Promise.all(['..\\..\\up.png', '../../up2.png', 'C:\\Windows\\system32\\cmd.exe', 'a\u202Egnp.exe', 'CON.png', '   ', 'x.' + 'e'.repeat(40), '.hidden'].map((name, i) => fixed.attach({ dataUrl: durl('image/png', Buffer.concat([PNG, Buffer.from('n' + i)])), name })));
  for (const n of names) ok(n.ok && path.dirname(n.items[0].file) === path.join(userData, 'media', 'sent') && !/[\\/\u202E]/.test(n.items[0].name) && /^[0-9a-f]{20}\.[a-z0-9]{1,8}$/.test(path.basename(n.items[0].file)), 'odd name: ' + JSON.stringify(n).slice(0, 200));
  eq(names.map(n => n.items[0].name).slice(0, 4), ['up.png', 'up2.png', 'cmd.exe', 'agnp.exe'], 'names shown');
  for (const bad of ['data:', 'data:image/png', 'data:image/png;base64,', 'data:text/plain,hello', 'data:image/png;base64,@@@@', 'http://example.com/x.png', 'x', 'data:image/png;base64,' + PNG.toString('base64') + '<script>']) {
    const b = await fixed.attach({ dataUrl: bad });
    ok(!b.ok && b.items.length === 0 && typeof b.error === 'string', 'nonsense accepted: ' + bad.slice(0, 40));
  }
  const stray = lsAll(userData).filter(f => !f.startsWith(path.join(userData, 'media', 'sent') + path.sep) && !f.startsWith(zotHome + path.sep));
  eq(stray, [], 'files written outside media\\sent');
  ok(!fs.existsSync(path.join(ROOT, 'evil.html')) && !fs.existsSync(path.join(ROOT, 'up.png')), 'a file escaped the profile');
  console.log(`     refusing a 30 MB data URL took ${ms} ms`);
  ok(ms < 1500, 'refusing took ' + ms + ' ms');
  await before('data URLs "data:text/plain,hello" and "data:"', async (s) => { const a = await s.attach({ dataUrl: 'data:text/plain,hello' }); const b = await s.attach({ dataUrl: 'data:' }); state.media = []; return `${a.ok ? 'stored a ' + a.items[0].bytes + '-byte junk file as ' + a.items[0].name.replace(/\d+/, 'N') : 'refused'}; ${b.ok ? 'stored a ' + b.items[0].bytes + '-byte junk file' : 'refused'}`; });
});
await test('E03 what zot receives: the copied files are listed in the prompt, nothing else is', async () => {
  const dir = mkdir(work, 'e03'); const p = await proj(dir);
  const a = path.join(dir, 'screen shot 1.png'), b = path.join(dir, 'Čaj.txt'); fs.writeFileSync(a, PNG); fs.writeFileSync(b, 'tea');
  const at = await fixed.attach({ files: [a, b] });
  const secret = path.join(ROOT, 'secret.txt'); fs.writeFileSync(secret, 's');
  const sneaky = path.join(userData, 'media', 'sent') + '\\..\\..\\..\\secret.txt';
  const r = await runOnce(fixed, { chatKey: 'new:e03', prompt: 'look [args]', cwd: dir, attachments: [...at.items, at.items[0], { file: secret }, { file: sneaky }, { file: 'C:\\Windows\\win.ini' }, null, 'x', { file: 5 }] });
  ok(r.exit && r.exit.code === 0, JSON.stringify(r.exit || r.start).slice(0, 200));
  const got = JSON.parse(fs.readFileSync(r.exit.sessionPath, 'utf8').split('\n')[1]).message.content[0].text;
  eq(got, `look [args]\n\n[Attached files. Open each one with the read tool before answering]\n- ${at.items[0].file}\n- ${at.items[1].file}`, 'prompt');
  ok(r.text.includes(path.basename(at.items[0].file)) && r.text.includes(path.basename(at.items[1].file)), 'zot echoed what it got');
  ok(!/secret|win\.ini/.test(got), 'a file from outside was passed to zot');
  const only = await runOnce(fixed, { chatKey: 'new:e03b', prompt: '', cwd: dir, attachments: [at.items[0]] });
  ok(only.exit && only.exit.code === 0, 'files without text can be sent');
  ok(!(await fixed.startRun({ chatKey: 'new:e03c', prompt: '  ', cwd: dir, attachments: [{ file: secret }] })).ok, 'only a foreign file and no text is an empty message');
  const lots = []; for (let i = 0; i < 13; i++) { const f = path.join(dir, `n${i}.txt`); fs.writeFileSync(f, 'n' + i); lots.push((await fixed.attach({ files: [f] })).items[0]); }
  const over = await fixed.startRun({ chatKey: 'new:e03d', prompt: 'thirteen', cwd: dir, attachments: lots });
  ok(!over.ok && /at most 12 files/.test(over.error), '13 files: ' + JSON.stringify(over).slice(0, 200));
  const twelve = await runOnce(fixed, { chatKey: 'new:e03e', prompt: 'twelve', cwd: dir, attachments: lots.slice(0, 12) });
  ok(twelve.exit && twelve.exit.code === 0, '12 files must work');
  eq((JSON.parse(fs.readFileSync(twelve.exit.sessionPath, 'utf8').split('\n')[1]).message.content[0].text.match(/^- /gm) || []).length, 12, 'twelve listed');
  fs.unlinkSync(lots[12].file);
  const gone = await fixed.startRun({ chatKey: 'new:e03f', prompt: 'file vanished', cwd: dir, attachments: [lots[12]] });
  ok(!gone.ok && /no longer available/.test(gone.error), 'a vanished copy: ' + JSON.stringify(gone).slice(0, 200));
  eq(fixed.listRuns().length, 0, 'runs');
  eq((await fixed.listChats()).chats.filter(c => c.projectId === p.id).length, 3, 'chats');
  ok((await fixed.listChats()).chats.every(c => !/Attached files/.test(c.title)), 'the file list leaked into a title');
});
await test('E04 media library: only the open project, counts, removed-before-send, rekey, remove, deleted chat, removed project', async () => {
  const d1 = mkdir(work, 'e04-one'), d2 = mkdir(work, 'e04-two'); const p1 = await proj(d1), p2 = await proj(d2);
  const mk = (n, body) => { const f = path.join(d1, n); fs.writeFileSync(f, body); return f; };
  const fa = mk('a.png', PNG), fb = mk('b.txt', 'bee'), fc = mk('c.png', Buffer.concat([PNG, Buffer.from('c')])), fd = mk('never-sent.png', Buffer.concat([PNG, Buffer.from('d')]));
  const A = (await fixed.attach({ files: [fa] })).items[0], B = (await fixed.attach({ files: [fb] })).items[0], C = (await fixed.attach({ files: [fc] })).items[0], D = (await fixed.attach({ files: [fd] })).items[0];
  const count = async (id) => (await fixed.listMedia({ projectId: id })).items.length;
  eq([await count(p1.id), await count(p2.id), await count(null)], [0, 0, 0], 'attached but not sent: nothing in any library');
  // chat 1 in project one sends A and B; while it runs the files already belong to it
  const s1 = await fixed.startRun({ chatKey: 'new:e04-1', prompt: '[stream:500:m]', cwd: d1, attachments: [A, B] });
  eq((await fixed.listMedia({ projectId: p1.id })).items.map(m => m.chatKey), ['new:e04-1', 'new:e04-1'], 'during the first answer');
  const e1 = await exitOf(s1.runId);
  eq((await fixed.listMedia({ projectId: p1.id })).items.map(m => m.chatKey), [e1.sessionPath, e1.sessionPath], 'after the first answer the files point at the saved chat');
  ok((await fixed.mediaRekey({ from: 'new:e04-1', to: e1.sessionPath, projectId: p1.id })).ok, 'the window may still ask for the same move');
  // chat 2 in project two sends A (same picture) and C; chat 3 without a project sends C
  const e2 = (await runOnce(fixed, { chatKey: 'new:e04-2', prompt: 'two', cwd: d2, attachments: [A, C] })).exit;
  const e3 = (await runOnce(fixed, { chatKey: 'new:e04-3', prompt: 'three', cwd: os.tmpdir(), attachments: [C] })).exit;
  await runOnce(fixed, { chatKey: e1.sessionPath, sessionPath: e1.sessionPath, prompt: 'again', cwd: d1, attachments: [A] });
  eq([await count(p1.id), await count(p2.id), await count(null), await count('nope'), await count(undefined)], [2, 2, 1, 0, 1], 'each library shows only its own files');
  ok((await fixed.listMedia({ projectId: p2.id })).items.every(m => m.chatKey === e2.sessionPath && m.projectId === p2.id), 'project two entries');
  ok(fs.existsSync(D.file) && !state.media.some(m => m.file === D.file), 'a file removed before sending is in no library');
  // remove A from project one only
  const rm = await fixed.removeMedia({ id: A.id, chatKey: e1.sessionPath, projectId: p1.id });
  ok(rm.ok && rm.removed === 1, JSON.stringify(rm));
  eq([await count(p1.id), await count(p2.id)], [1, 2], 'only that library lost it');
  ok(fs.existsSync(A.file), 'the copy is still needed by the other chat and must stay');
  ok((await fixed.removeMedia({ id: A.id, chatKey: e2.sessionPath, projectId: p2.id })).ok && !fs.existsSync(A.file), 'last user removed: the copy goes');
  ok(fs.existsSync(fa) && fs.readFileSync(fa).equals(PNG), 'THE ORIGINAL must never be deleted');
  ok(!(await fixed.removeMedia({ id: A.id })).ok && !(await fixed.removeMedia({})).ok && !(await fixed.removeMedia({ id: '..\\..\\x' })).ok, 'removing what is not there is refused politely');
  // deleted chat: its files stay visible until removed
  await fixed.removeChat({ keys: [e1.sessionPath] });
  eq((await fixed.listMedia({ projectId: p1.id })).items.map(m => m.name), ['b.txt'], 'files of a deleted chat stay in the library');
  // removed project: its files move to the place its chats moved to
  await fixed.removeProject({ id: p2.id, trashChats: false });
  eq([await count(p2.id), await count(null)], [0, 2], 'files of a removed project are under No project, like its chats');
  const p2b = await proj(d2);
  eq([await count(p2b.id), await count(null)], [1, 1], 'and come back when the folder becomes a project again');
  ok((await fixed.removeMedia({ id: B.id })).ok && !fs.existsSync(B.file) && fs.readFileSync(fb, 'utf8') === 'bee', 'remove without a chat removes every entry, original untouched');
  ok(lsAll(d1).length === 4 && lsAll(path.join(userData, 'media')).every(f => f.includes('media')), 'project files untouched');
  void e3;
  if (orig) {
    reset(); const q1 = await proj(mkdir(work, 'e04o-1'), undefined, orig), q2 = await proj(mkdir(work, 'e04o-2'), undefined, orig);
    const pic = path.join(q1.path, 'p.png'); fs.writeFileSync(pic, PNG);
    const x1 = (await orig.attach({ files: [pic], chatKey: null, projectId: q1.id })).items[0];
    const n0 = (await orig.listMedia({ projectId: q1.id })).items.length;
    const run = await runOnce(orig, { chatKey: 'new:e04o', prompt: 'x', cwd: q1.path, attachments: [x1] });
    await orig.mediaRekey({ from: 'new:e04o', to: run.exit.sessionPath, projectId: q1.id });
    const linked = (await orig.listMedia({ projectId: q1.id })).items[0].chatKey;
    await orig.attach({ files: [pic], chatKey: 'k2', projectId: q2.id });
    await orig.removeMedia({ id: x1.id });
    info(`picture attached to a new chat -> in the library before sending: ${n0}; after the first answer it is linked to ${linked === run.exit.sessionPath ? 'the chat' : 'NO chat (shown as "deleted chat")'}; removing it in project one left ${(await orig.listMedia({ projectId: q2.id })).items.length} entries in project two (same picture sent there too)`);
  }
});
await test('E05 pictures zot made are collected once, and stay removed when removed', async () => {
  const dir = mkdir(work, 'e05'); const p = await proj(dir);
  const r = await runOnce(fixed, { chatKey: 'new:e05', prompt: 'take one [image]', cwd: dir });
  ok(r.exit.code === 0);
  const wait = async (n) => { for (let i = 0; i < 40; i++) { if ((await fixed.listMedia({ projectId: p.id })).items.length === n) return true; await sleep(50); } return false; };
  for (let i = 0; i < 3; i++) await fixed.loadChat({ key: r.exit.sessionPath });
  ok(await wait(1), 'the picture should appear once, got ' + (await fixed.listMedia({ projectId: p.id })).items.length);
  const m = (await fixed.listMedia({ projectId: p.id })).items[0];
  ok(m.from === 'zot' && m.kind === 'image' && m.chatKey === r.exit.sessionPath && fs.existsSync(m.file) && fs.readFileSync(m.file).equals(PNG), JSON.stringify(m).slice(0, 200));
  ok((await fixed.removeMedia({ id: m.id, chatKey: m.chatKey, projectId: p.id })).ok && !fs.existsSync(m.file), 'removed');
  await fixed.loadChat({ key: r.exit.sessionPath }); await sleep(300);
  eq((await fixed.listMedia({ projectId: p.id })).items.length, 0, 'a removed picture came back when the chat was opened again');
  await before('picture made by zot, removed from the library, chat opened again', async (s) => { state.mediaGone = {}; await s.loadChat({ key: r.exit.sessionPath }); await sleep(300); const n = (await s.listMedia({ projectId: p.id })).items.length; return n ? 'it is back in the library' : 'stays removed'; });
});

/* ================================================================== F. search */
await test('F01 search inside chats: unicode, quotes, regex characters, lengths, no false hits', async () => {
  const dir = mkdir(work, 'f01');
  const f = {
    uni: writeSession(dir, { texts: ['Kupi ČAJ & Šećer za 5€ 😀 danas'], answers: ['Naravno, čaj i šećer.'] }),
    quote: writeSession(dir, { texts: ['he said "hello world" and left'], answers: ['a\\b path C:\\Users\\x and a\ttab\nnew line here'] }),
    regex: writeSession(dir, { texts: ['pattern (.* and [a-z]+ and $^ and a|b and \\d{3}'], answers: ['done'] }),
    html: writeSession(dir, { texts: ['fix <div class="hero"> & <script>'], answers: ['ok'] }),
    plain: writeSession(dir, { texts: ['nothing special in this one'], answers: ['fine'] }),
    tool: writeSession(dir, { texts: ['run it'], extra: [JSON.stringify({ type: 'message', message: { role: 'tool', content: [{ call_id: 't', content: [{ text: 'tool output zebra-crossing' }] }] } })] }),
    att: writeSession(dir, { texts: ['see file\n\n[Attached files. Open each one with the read tool before answering]\n- C:\\profile\\media\\sent\\abcdef.png'] }),
  };
  const find = async (q) => (await fixed.searchChats({ query: q })).hits.map(h => h.key);
  eq(await find('šećer'), [f.uni], 'unicode, any letter case'); eq(await find('ČAJ & ŠEĆER'), [f.uni], 'upper case query'); eq(await find('5€ 😀'), [f.uni], 'symbols and emoji');
  eq(await find('"hello world"'), [f.quote], 'quotes'); eq(await find('C:\\Users\\x'), [f.quote], 'backslashes'); eq(await find('a\\b'), [f.quote], 'one backslash');
  eq(await find('(.*'), [f.regex], 'regex characters'); eq(await find('[a-z]+'), [f.regex], 'brackets'); eq(await find('$^'), [f.regex], 'anchors'); eq(await find('\\d{3}'), [f.regex], 'escape'); eq(await find('a|b'), [f.regex], 'pipe');
  eq(await find('<div class="hero">'), [f.html], 'html'); eq(await find('zebra-crossing'), [f.tool], 'tool output');
  eq(await find('  nothing special  '), [f.plain], 'spaces around the query');
  for (const q of ['message', 'role', '"type"', 'content', 'claude-test-1', 'anthropic', 'cwd', '{"', '":"', 'assistant', 'abcdef.png', 'media\\sent', '\\n']) eq(await find(q), [], `"${q}" is only in the file's own structure`);
  eq(await find('x'), [], 'one character'); eq(await find(''), [], 'empty'); eq(await find('qqqqzzzz'), [], 'no match');
  for (const q of [null, undefined, 5, {}, [], 'a'.repeat(500), '😀'.repeat(250), '(.*'.repeat(160), '\u0000\u0001', '\\'.repeat(499)]) { const t0 = Date.now(); const r = await fixed.searchChats({ query: q }); ok(r.ok && Array.isArray(r.hits) && Date.now() - t0 < 1500, 'query ' + String(q).slice(0, 20)); }
  const h = (await fixed.searchChats({ query: 'hello world' })).hits[0];
  ok(h.count === 1 && h.snippet === 'he said "hello world" and left', 'snippet is readable text: ' + JSON.stringify(h));
  const tab = (await fixed.searchChats({ query: 'new line' })).hits[0];
  ok(tab && !/[\n\t]/.test(tab.snippet) && /a tab new line here/.test(tab.snippet), 'snippet on one line: ' + JSON.stringify(tab));
  await before('searching for "message" / "hello world" in quotes / <div class="hero">', async (s) => `"message" matched ${(await s.searchChats({ query: 'message' })).hits.length} of 7 chats (it is in none of the texts); "hello world" in quotes matched ${(await s.searchChats({ query: '"hello world"' })).hits.length}; C:\\Users\\x matched ${(await s.searchChats({ query: 'C:\\Users\\x' })).hits.length}`);
});
await test('F02 search over 300 chats stays quick', async () => {
  const dir = mkdir(work, 'f02');
  for (let i = 0; i < 300; i++) writeSession(dir, { texts: [`chat number ${i} about topic needle${i}x ${i % 50 === 0 ? 'rarewordé' : ''}`], messages: 4, pad: 2000, agoMs: i * 60000 });
  let t = Date.now(); const l = await fixed.listChats(); const listMs = Date.now() - t;
  eq(l.chats.length, 300, 'chats');
  const time = async (q) => { const t0 = Date.now(); const r = await fixed.searchChats({ query: q }); return { ms: Date.now() - t0, n: r.hits.length, partial: r.partial }; };
  const one = await time('needle217x'), rare = await time('rarewordé'), none = await time('zzzznotthere'), all = await time('chat number'), uni = await time('ŠĐČ'), long = await time('q'.repeat(500));
  console.log(`     list 300 chats ${listMs} ms; search: one hit ${one.ms} ms, 6 hits ${rare.ms} ms, no hit ${none.ms} ms, everything matches ${all.ms} ms (${all.n} shown), unicode miss ${uni.ms} ms, 500 chars ${long.ms} ms`);
  eq([one.n, rare.n, none.n, uni.n, long.n], [1, 6, 0, 0, 0], 'hits');
  ok(all.n === 40 && all.partial === true, 'the list is capped at 40 and says so');
  for (const x of [one, rare, none, all, uni, long]) ok(x.ms < 3000, 'a search took ' + x.ms + ' ms');
  ok(listMs < 3000, 'list took ' + listMs + ' ms');
  const many = await Promise.all(Array.from({ length: 8 }, (_, i) => time('needle' + (i * 30) + 'x')));
  ok(many.every(x => x.n === 1), 'eight searches at once (fast typing) all answer');
});

/* ============================================================== zot.cjs bits */
await test('Z01 inside(), safeName(), labels', async () => {
  const s = path.join(ROOT, 'p', 'sessions');
  eq([fixed.inside(s + '\\a\\b.jsonl', s), fixed.inside(s, s), fixed.inside(s + '2\\x', s), fixed.inside(s + '\\..\\x', s), fixed.inside(s + '\\a\\..\\..\\x', s), fixed.inside(s.toUpperCase() + '/a', s), fixed.inside('', s), fixed.inside(s, ''), fixed.inside(null, s), fixed.inside('rel', s)], [true, true, false, false, false, true, false, false, false, false], 'inside');
  eq(fixed.cutLabel('a' + '😀'.repeat(100), 72).length, 1 + 71 * 2 + 1, 'cut on whole characters');
  eq(fixed.cleanLabel('ok\ud83d'), 'ok', 'half an emoji removed'); eq(fixed.cleanLabel('\ude00ok'), 'ok', 'other half'); eq(fixed.cleanLabel('😀ok'), '😀ok', 'whole emoji kept');
  eq(fixed.safeName('  a<b>:c  '), 'a-b--c', 'safeName');
  eq(zlib.normBlocks([null, 5, 'x', { text: 'a' }, { type: 'tool_result', call_id: 'c', content: [null, { text: 'r' }] }, { type: 'image', data: 7 }]).map(b => b.type), ['text', 'tool_result', 'image'], 'normBlocks');
  eq(zlib.normMessage(null), null, 'null message'); eq(zlib.normMessage('x'), null, 'string message'); eq(zlib.normMessage({ content: [] }), null, 'no role');
});

/* ============================================================== several sites in one project */
const devsvc = require(path.join(repo, 'electron', 'services', 'devserver.cjs'));
const writeCalls = (cwd, files) => files.map((f, i) => JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ id: 't' + i, name: i % 2 ? 'edit' : 'write', arguments: { path: f, content: 'x' } }], time: new Date().toISOString() } }));
function siteFolder(name) {
  const root = mkdir(work, name);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'node server.js' } }));
  mkdir(root, 'second');
  fs.writeFileSync(path.join(root, 'second', 'package.json'), JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '1' } }));
  mkdir(root, 'plain');
  fs.writeFileSync(path.join(root, 'plain', 'index.html'), '<h1>x</h1>');
  mkdir(root, 'public');
  fs.writeFileSync(path.join(root, 'public', 'index.html'), '<h1>assets only</h1>'); // build output or assets: never a site
  mkdir(root, 'node_modules', 'pkg');
  fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'package.json'), JSON.stringify({ scripts: { start: 'x' } }));
  mkdir(root, 'apps', 'admin');
  fs.writeFileSync(path.join(root, 'apps', 'admin', 'package.json'), JSON.stringify({ scripts: { start: 'next start' }, dependencies: { next: '1' } }));
  mkdir(root, 'notes');
  return root;
}
await test('S01 every site or app of a project folder is listed, assets and dependencies are not', async () => {
  const root = siteFolder('s01');
  const r = devsvc.listAppsSync(root);
  ok(r.ok, 'listed');
  eq(r.apps.map(a => a.sub), ['', 'apps/admin', 'plain', 'second'], 'sites');
  eq(r.apps.map(a => a.framework), ['unknown', 'next', 'static', 'vite'], 'frameworks');
  eq(devsvc.listAppsSync(mkdir(work, 's01-empty')).apps, [], 'empty folder');
  ok(!devsvc.listAppsSync(path.join(work, 'nope')).ok, 'missing folder is an error, not an empty list');
  // A project whose own app lives in web/ (found by the old detection) is not listed twice.
  const mono = mkdir(work, 's01-mono');
  mkdir(mono, 'web');
  fs.writeFileSync(path.join(mono, 'web', 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }));
  eq(devsvc.listAppsSync(mono).apps.map(a => [a.sub, a.subdir]), [['', 'web']], 'web/ only once');
});
await test('S02 a chat follows the site zot wrote its files into; a hand-picked site is kept', async () => {
  reset();
  const root = siteFolder('s02');
  state.projects.push({ id: 'p-s02', name: 's02', path: root, hue: 1, dev: { cmd: 'npm run dev', port: 3000, path: '/' } });
  const a = writeSession(root, { extra: writeCalls(root, [path.join(root, 'second', 'a.js'), path.join(root, 'second', 'b.js'), 'second/c.js', path.join(root, 'server.js')]) });
  const b = writeSession(root, { extra: writeCalls(root, [path.join(root, 'server.js'), path.join(root, 'views', 'x.ejs')]) });
  const c = writeSession(root, {});
  eq(await fixed.guessApp(a, root), 'second', 'mostly in second/ (relative paths count too)');
  eq(await fixed.guessApp(b, root), '', 'the project folder itself');
  eq(await fixed.guessApp(c, root), null, 'no files written: no guess');
  eq((await fixed.settleApp(a, false)), 'second', 'settled');
  eq(state.chatMeta[a].app, 'second', 'remembered with the chat');
  const l = await fixed.listChats();
  eq(l.chats.find(x => x.key === a).app, 'second', 'listed with the chat');
  eq(l.chats.find(x => x.key === c).app, null, 'unknown stays null');
  ok((await fixed.setMeta({ key: a, patch: { app: 'plain' } })).ok, 'picked by hand');
  eq((await fixed.settleApp(a, true)), 'plain', 'a later run does not override the choice');
  ok((await fixed.setMeta({ key: a, patch: { app: '..\\x' } })).ok, 'a bad value is ignored');
  eq(state.chatMeta[a].app, 'plain', 'still plain');
  ok((await fixed.setMeta({ key: b, patch: { app: '' } })).ok && state.chatMeta[b].app === '' && state.chatMeta[b].appPicked === true, 'project folder picked');
});
await test('S03 dev settings of a site in a subfolder are kept apart from the project folder', async () => {
  reset();
  const root = siteFolder('s03');
  state.projects.push({ id: 'p-s03', name: 's03', path: root, hue: 1, dev: { cmd: 'npm run dev', port: 3000, path: '/' } });
  let r = await fixed.updateProject({ id: 'p-s03', patch: { app: 'second', dev: { cmd: 'npm run dev', port: 5174, lan: true, path: '/' } } });
  ok(r.ok, 'saved');
  eq(r.project.dev, { cmd: 'npm run dev', port: 3000, path: '/' }, 'project folder untouched');
  eq(r.project.apps, { second: { cmd: 'npm run dev', port: 5174, path: '/', lan: true } }, 'subfolder settings');
  r = await fixed.updateProject({ id: 'p-s03', patch: { app: '../outside', dev: { port: 4000 } } });
  ok(!r.ok, 'outside the project is refused');
  r = await fixed.updateProject({ id: 'p-s03', patch: { app: 'second', dev: { port: 80 } } });
  eq(r.project.apps.second.port, 5174, 'a low port is ignored');
  r = await fixed.updateProject({ id: 'p-s03', patch: { app: 'second', dev: null } });
  eq(r.project.apps, {}, 'removed');
  eq(r.project.dev.port, 3000, 'project folder still there');
  ok(!state.projects[0].devOff, 'removing a subfolder setup does not switch the project dev server off');
});
await test('S05 a generated site (tools in the folder, the pages in site/) is found; a later run moves a hand-picked chat', async () => {
  reset();
  const root = siteFolder('s05');
  // As a real chat built it: package.json with only build tools, the built pages in <app>/site/index.html.
  mkdir(root, 'gen', 'site');
  fs.writeFileSync(path.join(root, 'gen', 'package.json'), JSON.stringify({ name: 'gen', dependencies: { sharp: '1' } }));
  fs.writeFileSync(path.join(root, 'gen', 'site', 'index.html'), '<h1>gen</h1>');
  mkdir(root, 'gen', 'tools');
  const list = devsvc.listAppsSync(root).apps;
  const gen = list.find(a => a.sub === 'gen');
  ok(gen && gen.builtin && gen.subdir === 'site', 'gen is a static site served from site/: ' + JSON.stringify(gen));
  const plan = devsvc.buildCommand({ cwd: path.join(root, 'gen'), port: 4790, lan: false });
  ok(plan.ok && plan.kind === 'static' && /gen[\\/]site$/.test(plan.runCwd), 'served from gen/site: ' + JSON.stringify([plan.kind, plan.runCwd]));
  state.projects.push({ id: 'p-s05', name: 's05', path: root, hue: 1, dev: { cmd: 'npm run dev', port: 3000, path: '/' } });
  const t0 = Date.now() - 60000;
  const old = (f, t) => JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ id: 'w', name: 'write', arguments: { path: f, content: 'x' } }], time: new Date(t).toISOString() } });
  const a = writeSession(root, { extra: [old(path.join(root, 'plain', 'a.html'), t0), old(path.join(root, 'plain', 'b.html'), t0), old(path.join(root, 'gen', 'tools', 'build.mjs'), Date.now())] });
  ok((await fixed.setMeta({ key: a, patch: { app: 'plain' } })).ok, 'picked plain by hand');
  eq(await fixed.settleApp(a, true), 'plain', 'without a new run the choice stays');
  eq(await fixed.settleApp(a, true, Date.now() - 5000), 'gen', 'the newest run wrote into gen: the chat follows it');
  eq([state.chatMeta[a].app, state.chatMeta[a].appPicked], ['gen', false], 'saved, no longer a hand pick');
  // A run that wrote nothing keeps the site.
  eq(await fixed.settleApp(a, true, Date.now() + 60000), 'gen', 'no files in the run: unchanged');
});
await test('S06 a site folder chosen by hand is listed, even deeper than the scan looks; bad choices are refused', async () => {
  reset();
  const root = siteFolder('s06');
  mkdir(root, 'clients', 'deep');
  fs.writeFileSync(path.join(root, 'clients', 'deep', 'index.html'), '<h1>deep</h1>');
  mkdir(root, 'clients', 'empty');
  eq(devsvc.listAppsSync(root).apps.map(a => a.sub).includes('clients/deep'), false, 'two levels down is not scanned');
  eq(devsvc.listAppsSync(root, ['clients/deep']).apps.map(a => a.sub), ['', 'apps/admin', 'plain', 'second', 'clients/deep'], 'chosen folder listed last');
  eq(devsvc.listAppsSync(root, ['second', 'clients/empty', '../x', 'C:/x', 'gone', 5, null]).apps.map(a => a.sub), ['', 'apps/admin', 'plain', 'second'], 'duplicates, empty, outside and missing folders are left out');
  eq((await devsvc.apps({ cwd: root, extra: ['clients/deep'] })).apps.length, 5, 'dev:apps takes the chosen folders');
  state.projects.push({ id: 'p-s06', name: 's06', path: root, hue: 1, dev: null });
  let r = await fixed.updateProject({ id: 'p-s06', patch: { addApp: path.join(root, 'clients', 'deep') } });
  ok(r.ok, 'added: ' + r.error);
  eq([r.project.appDirs, r.sub], [['clients/deep'], 'clients/deep'], 'saved relative to the project');
  r = await fixed.updateProject({ id: 'p-s06', patch: { addApp: path.join(root, 'clients', 'deep') + path.sep } });
  eq(r.project.appDirs, ['clients/deep'], 'not added twice');
  r = await fixed.updateProject({ id: 'p-s06', patch: { addApp: path.join(root, 'clients', 'empty') } });
  ok(!r.ok && /no site/i.test(r.error), 'a folder without a site is refused: ' + r.error);
  r = await fixed.updateProject({ id: 'p-s06', patch: { addApp: path.join(work, 's01') } });
  ok(!r.ok && /inside the project/.test(r.error), 'outside the project is refused: ' + r.error);
  r = await fixed.updateProject({ id: 'p-s06', patch: { addApp: root } });
  ok(!r.ok, 'the project folder itself is refused');
  r = await fixed.updateProject({ id: 'p-s06', patch: { addApp: 'clients/deep' } });
  ok(!r.ok, 'a relative path is refused');
  r = await fixed.updateProject({ id: 'p-s06', patch: { removeApp: 'clients/deep' } });
  ok(r.ok, 'removed'); eq(r.project.appDirs, [], 'list empty again');
});
await test('S04 a run in a project whose only site is in a subfolder still gets the quality goals', async () => {
  reset();
  const root = mkdir(work, 's04');
  mkdir(root, 'shop');
  fs.writeFileSync(path.join(root, 'shop', 'index.html'), '<h1>x</h1>');
  state.projects.push({ id: 'p-s04', name: 's04', path: root, hue: 1, dev: null });
  const r = await runOnce(fixed, { prompt: '[args]', cwd: root, chatKey: 'k-s04' }, 30000);
  ok(r.start.ok, 'started');
  ok(/Website quality goals/.test(r.text), 'quality goals sent: ' + r.text.slice(0, 300));
  // A project with no site at all gets nothing extra.
  const none = mkdir(work, 's04-none');
  state.projects.push({ id: 'p-s04b', name: 's04b', path: none, hue: 1, dev: null });
  const r2 = await runOnce(fixed, { prompt: '[args]', cwd: none, chatKey: 'k-s04b' }, 30000);
  ok(r2.start.ok && r2.text.includes('--json') && !/Website quality goals/.test(r2.text), 'no goals without a site: ' + r2.text.slice(0, 300));
});

await test('tasks: plan run is read-only, carries the plan env, run end is announced to listeners', async () => {
  reset();
  const aw = require(path.join(repo, 'electron', 'services', 'awareness.cjs'));
  aw._setCtx(ctx);
  const ends = [];
  fixed.onRunEnd((i) => { ends.push(i); });
  const root = mkdir(work, 'tq-plan');
  // From the window (IPC) a second argument never arrives: a normal run keeps every tool.
  const n = await runOnce(fixed, { prompt: '[args]', cwd: root, chatKey: 'k-tq0' }, 30000);
  ok(n.start.ok && !/read,glob/.test(n.text), 'normal run has no tool limit: ' + n.text.slice(0, 200));
  eq(n.exit.queue, false, 'normal run is not a queue run');
  const a = await fixed.startRun({ prompt: '[args]', cwd: root, chatKey: 'k-tq1' }, { plan: true });
  ok(a.ok, a.error);
  const ex = await exitOf(a.runId, 30000);
  const t = textOfRun(a.runId);
  ok(/--tools[\s",]+read,glob/.test(t), 'plan run limited to read and glob: ' + t.slice(0, 300));
  ok(/--ext/.test(t), 'plan run has the Studio extension');
  eq(ex.queue, true, 'run:exit says queue');
  ok(ends.some(e => e.runId === a.runId && e.code === 0), 'listener told about the end');
  // The scripted zot posts its plan to the bridge only when Studio marked the run as a plan run.
  const p = await fixed.startRun({ prompt: '[plan]', cwd: root, chatKey: 'k-tq2' }, { plan: true });
  await exitOf(p.runId, 30000);
  const res = events.filter(([c]) => c === 'run:events').flatMap(([, x]) => x.items).filter(i => i.runId === p.runId && i.event.type === 'tool_result');
  ok(res.length === 1 && /not planning a task list|Unknown run/.test(res[0].event.text), 'plan reached the bridge: ' + JSON.stringify(res.map(r => r.event.text)));
  aw.dispose();
});

await test('tasks: chatBusy is true only while a run works in that chat', async () => {
  reset();
  const root = mkdir(work, 'tq-busy');
  eq(fixed.chatBusy('k-busy'), false, 'nothing runs yet');
  eq(fixed.chatBusy(''), false); eq(fixed.chatBusy(null), false);
  const a = await fixed.startRun({ prompt: '[slow]', cwd: root, chatKey: 'k-busy' });
  ok(a.ok, a.error);
  eq(fixed.chatBusy('k-busy'), true, 'busy while zot runs');
  eq(fixed.chatBusy('k-other'), false, 'another chat is free');
  await fixed.stopRun({ runId: a.runId, chatKey: 'k-busy' });
  await exitOf(a.runId, 30000);
  eq(fixed.chatBusy('k-busy'), false, 'free after the run ended');
});

await test('model swap: zot using another model than the one asked for is told to the window and to run end listeners', async () => {
  reset();
  const ends = [];
  fixed.onRunEnd((i) => { ends.push(i); });
  const root = mkdir(work, 'swap');
  const a = await fixed.startRun({ prompt: 'hello [swapmodel]', cwd: root, chatKey: 'k-swap', model: 'claude-gone-1' });
  ok(a.ok, a.error);
  const ex = await exitOf(a.runId, 30000);
  eq(ex.code, 0, 'zot itself does not fail');
  const w = events.filter(([c, p]) => c === 'run:model' && p.runId === a.runId);
  eq(w.length, 1, 'one warning');
  eq(w[0][1].asked, 'claude-gone-1'); eq(w[0][1].used, 'claude-sonnet-5-5');
  ok(/claude-gone-1/.test(w[0][1].text) && /claude-sonnet-5-5/.test(w[0][1].text), w[0][1].text);
  eq(ex.modelSwap && ex.modelSwap.used, 'claude-sonnet-5-5', 'run:exit carries it');
  const e = ends.find(x => x.runId === a.runId);
  eq(e && e.modelSwap, { asked: 'claude-gone-1', used: 'claude-sonnet-5-5' }, 'listener told');
  // A normal run has none.
  const b = await runOnce(fixed, { prompt: 'hello', cwd: root, chatKey: 'k-swap2' }, 30000);
  ok(!events.some(([c, p]) => c === 'run:model' && p.runId === b.start.runId), 'no warning without a swap');
  ok(!b.exit.modelSwap, 'no swap on exit');
});

if (orig) { try { orig.dispose(); } catch { /* closing */ } }
console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
try { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { console.log('(temp folder not removed: ' + ROOT + ')'); }
process.exit(failed.length ? 1 : 0);
