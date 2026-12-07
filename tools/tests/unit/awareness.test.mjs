// Unit tests for electron/services/awareness.cjs: project journal, what the person sees (setView/viewLines),
// the bridge for the zot extension (auth), unsafeToWatch and the alerts. Plain node, everything in %TEMP%.
// Nothing here reads or writes the real zot home or Studio data; the bridge listens on 127.0.0.1 only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
process.env.ZOT_HOME = path.join(os.tmpdir(), 'zot-studio-test', 'no-zot-home');
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'aware-'));
const A = require(path.join(here, '..', '..', '..', 'electron', 'services', 'awareness.cjs'));

const USER = path.join(ROOT, 'userData');
const P = (...x) => path.join(ROOT, 'proj', ...x);
fs.mkdirSync(P('alpha', 'src'), { recursive: true });
fs.mkdirSync(P('beta'), { recursive: true });
const projects = [
  { id: 'pa', name: 'Alpha', path: P('alpha') },
  { id: 'pb', name: 'Beta', path: P('beta') },
];
const settings = { 'context.awareness': true, 'context.alerts': true };
const emitted = [], notified = [];
A._setCtx({
  testing: true,
  paths: { userData: USER },
  state: () => ({ projects }),
  settings: { get: (k, fb) => (k in settings ? settings[k] : fb) },
  emit: (ch, p) => emitted.push({ ch, p }),
  notify: (t, b) => notified.push(b),
  log: () => {},
});

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await new Promise(r => setTimeout(r, 40)); } };
const alerts = () => emitted.filter(e => e.ch === 'awareness:alert').map(e => e.p);
let runN = 0;
const run = (cwd, prompt, extra) => { const r = { runId: 'r' + (++runN), chatKey: 'c' + runN, cwd, prompt, started: Date.now(), ...extra }; A.runStarted(r); return r; };

/* ------------------------------------------------------------------ a new site appears in a project */
await test('sites: a new package.json or index.html in a project tells the window to look again; other files do not', async () => {
  const rec = { dir: P('alpha'), kind: 'project', label: 'Alpha', events: new Map(), flood: 0, floodAt: 0, since: Date.now() - 1000 };
  const seen = () => emitted.filter(e => e.ch === 'projects:sitesChanged');
  fs.writeFileSync(P('alpha', 'src', 'app.js'), 'x');
  A.record(rec, path.join('src', 'app.js'));
  await new Promise(r => setTimeout(r, 1200));
  eq(seen().length, 0, 'an ordinary file');
  fs.mkdirSync(P('alpha', 'shop'), { recursive: true });
  fs.writeFileSync(P('alpha', 'shop', 'package.json'), '{}');
  fs.writeFileSync(P('alpha', 'shop', 'index.html'), '<h1>x</h1>');
  A.record(rec, path.join('shop', 'package.json'));
  A.record(rec, path.join('shop', 'index.html'));
  ok(await until(() => seen().length), 'told');
  await new Promise(r => setTimeout(r, 1200));
  eq(seen().length, 1, 'once for a burst');
  eq(seen()[0].p.path, P('alpha'), 'with the project folder');
  const personal = { ...rec, kind: 'personal', events: new Map() };
  fs.writeFileSync(P('alpha', 'shop', 'index.html'), '<h1>y</h1>');
  A.record(personal, path.join('shop', 'index.html'));
  await new Promise(r => setTimeout(r, 1200));
  eq(seen().length, 1, 'not for Desktop or Downloads');
});

/* ------------------------------------------------------------------ unsafeToWatch */
await test('unsafeToWatch: drive roots', () => {
  const root = path.parse(process.cwd()).root; // C:\ on Windows
  ok(A.unsafeToWatch(root), root);
  if (process.platform === 'win32') { ok(A.unsafeToWatch(root.slice(0, 2)), 'C:'); ok(A.unsafeToWatch(root.toLowerCase()), 'lower case root'); }
});
await test('unsafeToWatch: home, temp, Windows and program folders', () => {
  ok(A.unsafeToWatch(os.homedir()), 'home');
  ok(A.unsafeToWatch(os.homedir() + path.sep), 'home with trailing slash');
  ok(A.unsafeToWatch(os.tmpdir()), 'temp');
  if (process.platform === 'win32') {
    ok(A.unsafeToWatch(process.env.SystemRoot), 'Windows');
    ok(A.unsafeToWatch(path.join(process.env.SystemRoot, 'System32')), 'inside Windows');
    ok(A.unsafeToWatch(process.env.ProgramFiles), 'Program Files');
    ok(A.unsafeToWatch(path.join(process.env.ProgramFiles, 'Some App', 'x')), 'inside Program Files');
    if (process.env.ProgramData) ok(A.unsafeToWatch(process.env.ProgramData), 'ProgramData');
    ok(A.unsafeToWatch(process.env.SystemRoot.toUpperCase()), 'case does not matter');
  }
});
await test('unsafeToWatch: normal project folders are watched', () => {
  ok(!A.unsafeToWatch(P('alpha')), 'project in temp subfolder');
  ok(!A.unsafeToWatch(path.join(os.homedir(), 'Desktop', 'some-site')), 'project on the Desktop');
  ok(!A.unsafeToWatch(path.join(os.homedir(), 'Documents')), 'Documents');
  // A folder whose name only starts like Program Files is not inside it.
  if (process.platform === 'win32') ok(!A.unsafeToWatch(process.env.ProgramFiles + ' Projects'), 'name prefix only');
});

/* ------------------------------------------------------------------ journal */
await test('journal: missing file reads as empty', async () => { eq(await A.readJournal(P('alpha'), 12), []); });
await test('journal: finished task is written with its files, outcome and clean task text', async () => {
  const r = run(P('alpha'), 'Make the header blue\n<studio-context>\nsecret stuff\n</studio-context>');
  const h = A._runHist.find(x => x.runId === r.runId);
  h.wrote.add(P('alpha', 'src', 'header.css'));
  h.wrote.add(P('beta', 'not-in-alpha.txt')); // outside the project: never listed
  A.runEnded(r, null, { code: 0 });
  const got = await until(async () => (await A.readJournal(P('alpha'), 12)).length === 1 && await A.readJournal(P('alpha'), 12));
  ok(got, 'journal line appeared');
  const e = got[0];
  eq(e.task, 'Make the header blue', 'task without studio-context');
  eq(e.files, [path.join('src', 'header.css')], 'files');
  eq(e.outcome, 'finished', 'outcome');
  ok(typeof e.t === 'number' && e.ms >= 0, 'time fields');
  ok(emitted.some(x => x.ch === 'awareness:journal' && x.p.projectId === 'pa'), 'journal event emitted');
});
await test('journal: stopped and failed outcomes, newest last, n limits', async () => {
  const a = run(P('alpha', 'src'), 'Stop me'); A.runEnded(a, null, { stopped: true });
  await until(async () => (await A.readJournal(P('alpha'), 99)).length === 2);
  const b = run(P('alpha'), 'Break it'); A.runEnded(b, null, { code: 3 });
  const all = await until(async () => { const j = await A.readJournal(P('alpha'), 99); return j.length === 3 && j; });
  ok(all, 'three lines');
  eq(all.map(x => x.outcome), ['finished', 'stopped by the person', 'ended with a problem (exit 3)']);
  eq((await A.readJournal(P('alpha'), 2)).map(x => x.task), ['Stop me', 'Break it'], 'last 2');
});
await test('journal: one file per project, other projects untouched', async () => {
  eq(await A.readJournal(P('beta'), 12), [], 'beta empty');
  const r = run(P('beta'), 'Beta task'); A.runEnded(r, null, { code: 0 });
  ok(await until(async () => (await A.readJournal(P('beta'), 12)).length === 1), 'beta has one');
  eq((await A.readJournal(P('alpha'), 99)).length, 3, 'alpha unchanged');
  const dir = path.join(USER, 'journal');
  eq(fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).length, 2, 'two journal files');
});
await test('journal: task outside every project writes nothing, unknown run is ignored', async () => {
  const before = fs.readdirSync(path.join(USER, 'journal')).length;
  const r = run(path.join(ROOT, 'elsewhere'), 'Loose task'); A.runEnded(r, null, { code: 0 });
  A.runEnded({ runId: 'nope' }, null, { code: 0 });
  await new Promise(res => setTimeout(res, 300));
  eq(fs.readdirSync(path.join(USER, 'journal')).length, before);
});
await test('journal: broken lines are skipped', async () => {
  const f = path.join(USER, 'journal', fs.readdirSync(path.join(USER, 'journal')).find(x => (fs.readFileSync(path.join(USER, 'journal', x), 'utf8')).includes('Beta task')));
  fs.appendFileSync(f, '{"broken\nnot json\n');
  const j = await A.readJournal(P('beta'), 12);
  eq(j.map(x => x.task), ['Beta task']);
});
await test('journal: kept at the newest 300 tasks when it grows past 400 KB', async () => {
  const f = path.join(USER, 'journal', fs.readdirSync(path.join(USER, 'journal')).find(x => (fs.readFileSync(path.join(USER, 'journal', x), 'utf8')).includes('Beta task')));
  const pad = 'x'.repeat(1500);
  const lines = []; for (let i = 0; i < 400; i++) lines.push(JSON.stringify({ t: i, task: 'old ' + i, files: [], outcome: 'finished', summary: pad }));
  fs.writeFileSync(f, lines.join('\n') + '\n');
  const r = run(P('beta'), 'Newest'); A.runEnded(r, null, { code: 0 });
  const j = await until(async () => { const x = await A.readJournal(P('beta'), 1000); return x.length === 300 && x; });
  ok(j, 'trimmed to 300, got ' + (await A.readJournal(P('beta'), 1000)).length);
  eq(j[j.length - 1].task, 'Newest', 'newest kept');
  eq(j[0].task, 'old 101', 'oldest dropped');
  ok(fs.statSync(f).size < 600 * 1024, 'size went down');
  ok(!fs.existsSync(f + '.tmp'), 'no temp file left');
});

/* ------------------------------------------------------------------ setView / viewLines */
const inAlpha = { path: P('alpha') };
await test('view: nothing reported, no lines', () => { eq(A._viewLines(inAlpha, Date.now()), []); });
await test('view: preview, diff, problems and console of the main window', () => {
  A.setView({ projectCwd: P('alpha'), chatKey: 'c1', preview: { open: true, url: 'http://localhost:5173/about', path: '/about', width: 390, height: 844, device: 'iPhone 14' }, changes: { file: 'src/a.css' },
    problems: [{ path: '/about', label: 'Sideways scroll', msg: 'page is 412 px wide', widths: [390, 'x', NaN, 412], sel: '.hero' }],
    console: [{ level: 'warning', text: 'deprecated', url: 'http://localhost:5173/src/main.js', line: 12 }, { level: 'weird', text: 'x' }] });
  const L = A._viewLines(inAlpha, Date.now());
  eq(L[0], '- Main window: preview of /about at 390x844 (iPhone 14), http://localhost:5173/about');
  eq(L[1], '- Main window: looking at the diff of src/a.css');
  eq(L[2], '- Layout problems Studio measured (1; the person may mean these):');
  eq(L[3], '  - /about -> Sideways scroll: page is 412 px wide (390, 412 px) [.hero]', 'NaN and text widths dropped');
  eq(L[4], '- Browser console of that page (2, newest last):');
  eq(L[5], '  - warning: deprecated (main.js:12)');
  eq(L[6], '  - warning: x', 'unknown level becomes warning');
});
await test('view: the Lab window is reported separately', () => {
  A.setView({ source: 'lab', projectCwd: P('alpha'), preview: { open: true, url: 'http://localhost:5173/', path: '/', width: 1280, height: 800 } });
  const L = A._viewLines(inAlpha, Date.now());
  ok(L.some(l => l === '- Preview Lab window: preview of / at 1280x800, http://localhost:5173/'), L.join(' | '));
  ok(L.some(l => l.startsWith('- Main window:')), 'main still there');
});
await test('view: other project and old reports are left out', () => {
  eq(A._viewLines({ path: P('beta') }, Date.now()), [], 'other project');
  ok(A._viewLines({ path: P('alpha', 'src') }, Date.now()).length > 0, 'subfolder of the viewed project counts');
  eq(A._viewLines(inAlpha, Date.now() + 31 * 60e3), [], 'older than 30 min');
  ok(A._viewLines(null, Date.now()).length > 0, 'no project: everything');
});
await test('view: closed preview is not listed; limits on long input', () => {
  const long = 'y'.repeat(5000);
  const problems = Array.from({ length: 50 }, (_, i) => ({ path: '/p' + i, label: long, msg: long, widths: Array.from({ length: 40 }, (_, k) => k) }));
  const cons = Array.from({ length: 50 }, (_, i) => ({ level: 'warning', text: 'w' + i + long }));
  eq(A.setView({ projectCwd: P('alpha'), preview: { open: false, url: 'http://x/' }, problems, console: cons }), { ok: true });
  const L = A._viewLines(inAlpha, Date.now()).filter(l => !l.includes('Preview Lab'));
  ok(!L.some(l => l.includes('preview of')), 'closed preview not shown');
  ok(L.includes('- Layout problems Studio measured (30; the person may mean these):'), 'problems capped at 30');
  eq(L.filter(l => l.startsWith('  - /p')).length, 10, 'at most 10 problem lines');
  ok(L.includes('- Browser console of that page (20, newest last):'), 'console capped at 20');
  const cl = L.filter(l => l.startsWith('  - warning: w'));
  eq(cl.length, 8, '8 console lines');
  ok(cl[7].startsWith('  - warning: w49'), 'newest last');
  ok(L.every(l => l.length < 700), 'every line clipped');
});
await test('view: junk payloads do not throw', () => {
  for (const p of [{}, { preview: 'x', problems: 'x', console: 5 }, { problems: [null, 3, 'a'], console: [null, 1] }, { projectCwd: 42, chatKey: {} }]) eq(A.setView(p), { ok: true });
});

/* ------------------------------------------------------------------ alerts */
await test('alert: console errors right after a chat in that project', async () => {
  emitted.length = 0; notified.length = 0;
  const r = run(P('alpha'), 'Rewrite the menu'); A.runEnded(r, null, { code: 0 });
  A.setView({ projectCwd: P('alpha'), console: [{ level: 'error', text: 'TypeError: menu is undefined' }] });
  const a = alerts();
  eq(a.length, 1, 'one alert');
  eq(a[0].level, 'warn');
  ok(a[0].text.includes('Rewrite the menu') && a[0].text.includes('TypeError'), a[0].text);
  eq(notified.length, 1, 'desktop notification for warn');
  A.setView({ projectCwd: P('alpha'), console: [{ level: 'error', text: 'TypeError: menu is undefined' }] });
  eq(alerts().length, 1, 'same errors again: no new alert');
  const same = { level: 'error', text: 'TypeError: menu is undefined' };
  A.setView({ projectCwd: P('alpha'), console: [same, same, same] });
  eq(alerts().length, 1, 'the same error repeated: no new alert');
  A.setView({ projectCwd: P('alpha'), console: [same, same, { level: 'error', text: 'ReferenceError: x' }] });
  eq(alerts().length, 2, 'a different error: new alert');
  ok(alerts()[1].text.includes('2 different console error(s)') && alerts()[1].text.endsWith('ReferenceError: x'), alerts()[1].text);
});
await test('alert: console errors in a project no chat touched: no alert', () => {
  emitted.length = 0;
  A.setView({ projectCwd: P('gamma'), console: [{ level: 'error', text: 'Other error' }] });
  eq(alerts().length, 0);
});
await test('alert: switched off in Settings', () => {
  emitted.length = 0;
  settings['context.alerts'] = false;
  A.setView({ projectCwd: P('alpha'), console: [{ level: 'error', text: 'A brand new error' }] });
  settings['context.alerts'] = true;
  eq(alerts().length, 0);
});
await test('alert: two live chats writing the same file (sweep)', async () => {
  emitted.length = 0;
  const a = run(P('alpha'), 'Chat one'), b = run(P('alpha'), 'Chat two');
  A._runHist.find(x => x.runId === a.runId).wrote.add(P('alpha', 'src', 'App.jsx'));
  A._runHist.find(x => x.runId === b.runId).wrote.add(P('alpha', 'SRC', 'app.jsx'));
  await A.sweep();
  const x = alerts().filter(y => y.text.startsWith('Two chats are changing the same file'));
  eq(x.length, 1, 'one alert');
  ok(x[0].text.includes('Chat one') && x[0].text.includes('Chat two'), x[0].text);
  await A.sweep();
  eq(alerts().filter(y => y.text.startsWith('Two chats')).length, 1, 'not repeated within 10 min');
  A.runEnded(a, null, { code: 0 }); A.runEnded(b, null, { code: 0 });
});

/* ------------------------------------------------------------------ bridge auth */
const post = (url, body, headers = {}, method = 'POST') => new Promise((resolve) => {
  const u = new URL(url);
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  const req = http.request({ host: u.hostname, port: u.port, path: '/', method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
    let s = ''; res.setEncoding('utf8'); res.on('data', d => { s += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ code: res.statusCode, body: j }); });
  });
  req.on('error', e => resolve({ code: 0, error: e.code }));
  req.end(method === 'GET' ? undefined : data);
});
let env = null, br = null;
await test('bridge: runEnv gives url, token and run id on 127.0.0.1', async () => {
  br = run(P('alpha'), 'Bridge task');
  env = await A.runEnv(br.runId);
  ok(env && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(env.ZOT_STUDIO_URL), JSON.stringify(env && env.ZOT_STUDIO_URL));
  ok(/^[0-9a-f]{48}$/.test(env.ZOT_STUDIO_TOKEN), 'token shape');
  ok(/^[0-9a-f]{24}$/.test(env.ZOT_STUDIO_RUN), 'run id shape');
  const env2 = await A.runEnv(br.runId);
  eq(env2.ZOT_STUDIO_TOKEN, env.ZOT_STUDIO_TOKEN, 'same Studio token');
  ok(env2.ZOT_STUDIO_RUN !== env.ZOT_STUDIO_RUN, 'new run token each time');
});
await test('bridge: valid token and run are answered', async () => {
  const r = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'wrote', file: P('alpha', 'src', 'b.js') });
  eq(r.code, 200); eq(r.body, { ok: true });
  ok(A._runHist.find(x => x.runId === br.runId).wrote.has(P('alpha', 'src', 'b.js')), 'write recorded');
});
await test('bridge: wrong, missing, short and non-string tokens get 403', async () => {
  const t = env.ZOT_STUDIO_TOKEN;
  const wrong = (t[0] === 'a' ? 'b' : 'a') + t.slice(1);
  for (const [name, token] of [['wrong', wrong], ['missing', undefined], ['short', t.slice(0, 10)], ['longer', t + '00'], ['number', 123], ['array', [t]], ['empty', '']]) {
    const r = await post(env.ZOT_STUDIO_URL, { token, run: env.ZOT_STUDIO_RUN, op: 'tool', topic: 'overview' });
    eq(r.code, 403, name); eq(r.body && r.body.ok, false, name);
  }
});
await test('bridge: unknown or missing run gets 403', async () => {
  for (const run of ['nope', '', undefined, br.runId /* the run id itself is not a run token */]) {
    const r = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run, op: 'wrote', file: P('alpha', 'x') });
    eq(r.code, 403, String(run)); eq(r.body, { ok: false, error: 'unknown task' }, String(run));
  }
});
await test('bridge: GET, browser origin/referer and bad JSON are refused', async () => {
  const good = { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'wrote', file: P('alpha', 'y') };
  eq((await post(env.ZOT_STUDIO_URL, '', {}, 'GET')).code, 403, 'GET');
  eq((await post(env.ZOT_STUDIO_URL, good, { origin: 'http://evil.test' })).code, 403, 'origin');
  eq((await post(env.ZOT_STUDIO_URL, good, { referer: 'http://evil.test/' })).code, 403, 'referer');
  eq((await post(env.ZOT_STUDIO_URL, '{not json')).code, 400, 'bad json');
  ok(!A._runHist.find(x => x.runId === br.runId).wrote.has(P('alpha', 'y')), 'nothing recorded from refused calls');
});
await test('bridge: oversized body is cut off', async () => {
  const r = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'wrote', file: P('alpha', 'z'), pad: 'q'.repeat(100 * 1024) });
  ok(r.code !== 200, 'not answered with 200, got ' + r.code);
  ok(!A._runHist.find(x => x.runId === br.runId).wrote.has(P('alpha', 'z')), 'not recorded');
});
await test('bridge: wrote outside the run folder is ignored; who names the other chat', async () => {
  await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'wrote', file: P('beta', 'evil.txt') });
  ok(!A._runHist.find(x => x.runId === br.runId).wrote.has(P('beta', 'evil.txt')), 'outside cwd ignored');
  const other = run(P('alpha'), 'The other chat');
  A._runHist.find(x => x.runId === other.runId).wrote.add(P('alpha', 'shared.txt'));
  const r = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'who', file: P('alpha', 'shared.txt'), mtime: Date.now() });
  eq(r.code, 200);
  ok(r.body.by.includes('another Studio chat') && r.body.by.includes('The other chat'), r.body.by);
  const r2 = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'who', file: P('alpha', 'by-hand.txt'), mtime: Date.now() });
  eq(r2.body.by, 'the person or another program (not a Studio chat)');
  const r3 = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'who', file: 'relative.txt' });
  eq(r3.body, { ok: false }, 'relative path refused');
  const r4 = await post(env.ZOT_STUDIO_URL, { token: env.ZOT_STUDIO_TOKEN, run: env.ZOT_STUDIO_RUN, op: 'rm -rf' });
  eq(r4.body, { ok: false, error: 'unknown request' });
  A.runEnded(other, null, { code: 0 });
});
await test('bridge: awareness off gives no env', async () => {
  settings['context.awareness'] = false;
  const e = await A.runEnv('rX');
  settings['context.awareness'] = true;
  eq(e, null);
});
await test('bridge: the plan run of a task list gets the bridge even with awareness off', async () => {
  settings['context.awareness'] = false;
  const e = await A.runEnv('rX', true);
  const d = A.extensionDir(true);
  settings['context.awareness'] = true;
  ok(e && e.ZOT_STUDIO_URL && e.ZOT_STUDIO_RUN, 'forced env'); ok(d && fs.existsSync(path.join(d, 'extension.json')), 'forced extension dir');
});
await test('bridge: op plan reaches the task list of that run only', async () => {
  const T = require(path.join(here, '..', '..', '..', 'electron', 'services', 'tasks.cjs'));
  const planRun = run(P('alpha'), 'Plan run');
  const tstate = { projects, chatMeta: {}, taskLists: { pa: { id: 'L', mode: 'separate', status: 'idle', plan: { status: 'running', runId: planRun.runId, prompt: 'x' }, tasks: [] } } };
  T._setCtx({ state: () => tstate, saveState() {}, emit() {}, settings: { get: (k, fb) => fb }, log() {} });
  const penv = await A.runEnv(planRun.runId);
  const r = await post(penv.ZOT_STUDIO_URL, { token: penv.ZOT_STUDIO_TOKEN, run: penv.ZOT_STUDIO_RUN, op: 'plan', summary: 'Goal', tasks: [{ title: 'One', prompt: 'Do one' }] });
  eq(r.code, 200); ok(r.body && r.body.ok, JSON.stringify(r.body));
  eq(tstate.taskLists.pa.tasks.map(t => t.title), ['One']); eq(tstate.taskLists.pa.plan.status, 'ready');
  // Another run (a normal chat) cannot fill the list.
  const other = await A.runEnv(br.runId);
  const r2 = await post(other.ZOT_STUDIO_URL, { token: other.ZOT_STUDIO_TOKEN, run: other.ZOT_STUDIO_RUN, op: 'plan', tasks: [{ title: 'Two', prompt: 'x' }] });
  eq(r2.body && r2.body.ok, false); eq(tstate.taskLists.pa.tasks.length, 1);
});

A.dispose();
console.log(`SUMMARY ${pass}/${total} passed`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* left in temp */ }
process.exit(failed.length ? 1 : 0);
