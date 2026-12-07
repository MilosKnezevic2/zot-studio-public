// Unit tests for electron/services/costs.cjs (AI cost report from zot session files). Plain node, everything in %TEMP%.
// Synthetic session files only: the real zot home is never read or written here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const C = require(path.join(here, '..', '..', '..', 'electron', 'services', 'costs.cjs'));
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
// Even the fallback zot home (used when ctx.paths fails) points into the test folder, never at the real one.
process.env.ZOT_HOME = path.join(os.tmpdir(), 'zot-studio-test', 'no-zot-home');
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'costs-'));
const HOME = path.join(ROOT, 'zothome');
const SESS = path.join(HOME, 'sessions');
const P = (...x) => path.join(ROOT, 'proj', ...x);
const projects = [
  { id: 'pa', name: 'Alpha', path: P('alpha'), archived: false },
  { id: 'pn', name: 'Nested', path: P('alpha', 'nested'), archived: false },
  { id: 'pb', name: 'Beta, "the" one', path: P('beta'), archived: true },
];
C._setCtx({ testing: true, paths: { zotHome: HOME }, state: () => ({ projects }) });

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

// Times without a zone are local time, so the expected months hold in every time zone.
const meta = (cwd, started) => JSON.stringify({ type: 'meta', meta: { id: 'x', cwd, model: 'm', provider: 'p', started } });
const msg = (time, text = 'hi', role = 'user') => JSON.stringify({ type: 'message', message: { role, content: [{ text }], time } });
const tok = (cost, i = 0, o = 0, cr = 0, cw = 0) => ({ input_tokens: i, output_tokens: o, cache_read_tokens: cr, cache_write_tokens: cw, cost_usd: cost });
const use = (cum, usage) => JSON.stringify(cum ? { type: 'usage', usage: usage || tok(0), cumulative: cum } : { type: 'usage', usage });
function session(dir, name, lines) {
  const d = path.join(SESS, dir); fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, name); fs.writeFileSync(f, lines.join('\n') + (lines.length ? '\n' : ''));
  return f;
}

// Alpha: 0.25 in October, 0.15 in November; tokens in 160/300/500, out 20/50/80 (running totals).
const fileA = session('h1', 'a.jsonl', [
  meta(P('alpha'), '2026-10-20T10:00:00'),
  msg('2026-10-20T10:00:01'), use(tok(0.10, 100, 20, 50, 10)), use(tok(0.25, 200, 50, 80, 20)),
  msg('2026-11-02T09:00:00'), use(tok(0.40, 300, 80, 150, 50)),
]);
// Alpha subfolder, upper case path, no cumulative at all, one garbage line: 0.12 in November, tokens in 20, out 10.
session('h1', 'a2.jsonl', [
  meta(P('ALPHA', 'Sub').toUpperCase(), '2026-11-10T10:00:00'),
  msg('2026-11-10T10:00:01'), use(null, tok(0.05, 10, 5)), '{"type":"message","message":{broken', 'not json at all',
  use(null, tok(0.07, 10, 5)),
]);
// Nested project inside Alpha: the longest match wins. 0.02 in October.
session('h2', 'n.jsonl', [meta(P('alpha', 'nested', 'deep'), '2026-10-05T10:00:00'), msg('2026-10-05T10:00:01'), use(tok(0.02, 1, 1))]);
// Beta: the running total resets (0.30, 0.50, then 0.20, 0.35): 0.85 in October. Then a 2 MB image message in
// November followed by a usage line: 0.95 - 0.35 = 0.60 in November.
const big = JSON.stringify({ type: 'message', message: { role: 'user', content: [{ text: 'see "time":"2026-01-01T00:00:00" here' }, { type: 'image', mime: 'image/png', data: 'A'.repeat(2 * 1024 * 1024) }], time: '2026-11-05T09:00:00' } });
session('h3', 'b.jsonl', [
  meta(P('beta'), '2026-10-01T10:00:00'),
  msg('2026-10-01T10:00:01'), use(tok(0.30, 10, 1)), use(tok(0.50, 20, 2)),
  JSON.stringify({ type: 'compaction', summary: 'x' }),
  use(tok(0.20, 5, 1)), use(tok(0.35, 8, 2)),
  big, use(tok(0.95, 30, 5)),
]);
// Outside every project: no message before the usage, so meta.started (October) is used. 1.00.
session('h4', 'c.jsonl', [meta(path.join(ROOT, 'elsewhere'), '2026-10-03T10:00:00'), use(tok(1.0, 1, 1))]);
// A sibling folder whose name starts with the project's name is not inside it. 0.01 in November.
session('h4', 'd.jsonl', [meta(P('alpha-other'), '2026-11-03T10:00:00'), msg('2026-11-03T10:00:01'), use(tok(0.01))]);
// Older than the default 12 months: 9.00 in January 2025.
session('h5', 'old.jsonl', [meta(P('beta'), '2025-01-10T10:00:00'), msg('2025-01-10T10:00:01'), use(tok(9.0, 1, 1))]);
// An empty file and a file without any usage.
session('h5', 'empty.jsonl', []);
session('h5', 'nousage.jsonl', [meta(P('beta'), '2026-11-01T10:00:00'), msg('2026-11-01T10:00:01')]);
fs.writeFileSync(path.join(SESS, 'h5', 'notes.txt'), 'not a session');

const RANGE = { from: '2026-01', to: '2026-12' };
const rowOf = (r, id) => r.projects.find(p => p.projectId === id);

await test('C01 totals per project and overall are exact, sorted by cost', async () => {
  const r = await C.report(RANGE);
  ok(r.ok && !r.partial, JSON.stringify(r));
  eq(r.projects.map(p => [p.projectId, p.name, p.total]), [['pb', 'Beta, "the" one', 1.45], [null, 'No project', 1.01], ['pa', 'Alpha', 0.52], ['pn', 'Nested', 0.02]], 'rows');
  eq(r.total, 3, 'total');
  eq(r.months.length, 12, 'months');
});
await test('C02 costs land in the month of the last message before them', async () => {
  const r = await C.report(RANGE);
  eq(rowOf(r, 'pa').months, { '2026-10': 0.25, '2026-11': 0.27 }, 'alpha');
  eq(rowOf(r, 'pb').months, { '2026-10': 0.85, '2026-11': 0.6 }, 'beta (reset and image line)');
  eq(rowOf(r, null).months, { '2026-10': 1, '2026-11': 0.01 }, 'no project (meta.started fallback)');
  eq(rowOf(r, 'pn').months, { '2026-10': 0.02 }, 'nested');
});
await test('C03 chats and tokens are counted', async () => {
  const r = await C.report(RANGE);
  const a = rowOf(r, 'pa');
  eq([a.chats, a.tokensIn, a.tokensOut], [2, 520, 90], 'alpha');
  const b = rowOf(r, 'pb');
  eq([b.chats, b.tokensIn, b.tokensOut], [1, 50, 7], 'beta (reset counted from zero)');
  eq(rowOf(r, null).chats, 2, 'no project chats');
});
await test('C04 the month range filters, and the default is the last 12 months', async () => {
  let r = await C.report({ from: '2025-01', to: '2025-01' });
  eq(r.projects.map(p => [p.projectId, p.total]), [['pb', 9]], 'old month');
  r = await C.report({ from: '2026-11', to: '2026-11' });
  eq(r.total, 0.88, 'november only');
  const d = C.monthRange();
  const now = new Date(); const cur = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  ok(d.length === 12 && d[11] === cur, JSON.stringify(d));
  r = await C.report({});
  eq(r.to, cur, 'default end');
  eq(C.monthRange('2026-03', '2026-01'), ['2026-01', '2026-02', '2026-03'], 'swapped');
  eq(C.monthRange('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02'], 'year change');
  const long = C.monthRange('1990-01', '2026-12');
  ok(long.length === 120 && long[119] === '2026-12' && long[0] === '2017-01', 'a long range keeps the newest 120 months');
  r = await C.report({ from: '1990-01', to: '2026-12' });
  eq(r.total, 12, 'everything, including January 2025');
});
await test('C05 monthCost answers per project and month', async () => {
  eq(await C.monthCost('pa', '2026-10'), 0.25);
  eq(await C.monthCost('pa', '2026-11'), 0.27);
  eq(await C.monthCost(null, '2026-11'), 0.01);
  eq(await C.monthCost('nope', '2026-11'), 0);
});
await test('C06 a second report reads no unchanged file; a changed file is read again', async () => {
  await C.report(RANGE);
  C._reads = 0;
  const r1 = await C.report(RANGE);
  await C.monthCost('pa', '2026-11');
  eq(C._reads, 0, 'reads after cache');
  fs.appendFileSync(fileA, msg('2026-11-20T10:00:00') + '\n' + use(tok(0.50, 400, 90, 150, 50)) + '\n');
  const r2 = await C.report(RANGE);
  eq(C._reads, 1, 'reads after one file grew');
  eq(rowOf(r2, 'pa').months['2026-11'], 0.37, 'grown file counted');
  eq(Math.round((r2.total - r1.total) * 10000) / 10000, 0.1, 'total grew');
  C._clearCache(); C._reads = 0;
  await C.report(RANGE);
  eq(C._reads, 9, 'all session files read after clearing');
});
await test('C07 an unreadable session file gives a partial report, not an error', async () => {
  const bad = path.join(SESS, 'h6', 'locked.jsonl'); fs.mkdirSync(bad, { recursive: true }); // a folder: cannot be read as a file
  const r = await C.report(RANGE);
  ok(r.ok && r.partial === true && r.total === 3.1, JSON.stringify({ ok: r.ok, partial: r.partial, total: r.total }));
  fs.rmSync(path.join(SESS, 'h6'), { recursive: true, force: true });
  ok(!(await C.report(RANGE)).partial, 'partial cleared');
});
await test('C08 csv: quoted names, one row per project and month, total row, CRLF', async () => {
  const text = C.csv(await C.report(RANGE));
  const lines = text.split('\r\n');
  eq(lines[0], 'Project,Month,Cost USD,Chats,Input tokens,Output tokens', 'header');
  ok(text.endsWith('\r\n') && !/[^\r]\n/.test(text), 'CRLF only');
  ok(lines.includes('"Beta, ""the"" one",2026-10,0.8500,1,28,4'), lines.join(' | '));
  ok(lines.includes('Alpha,2026-11,0.3700,2,320,50'), lines.join(' | '));
  ok(lines.includes('No project,2026-10,1.0000,1,1,1'), lines.join(' | '));
  eq(lines.filter(Boolean).length, 1 + 7 + 1, 'row count');
  eq(lines[lines.length - 2], 'Total,2026-01 to 2026-12,3.1000,6,672,109', 'total row');
  eq(C.csv({ ok: true, projects: [], total: 0 }), 'Project,Month,Cost USD,Chats,Input tokens,Output tokens\r\nTotal,,0.0000,0,0,0\r\n', 'empty');
});
await test('C09 IPC handlers answer and never throw', async () => {
  const h = new Map();
  C.register((ch, fn) => h.set(ch, fn), { testing: true, paths: { zotHome: HOME }, state: () => ({ projects }) });
  const r = await h.get('costs:report')(RANGE);
  ok(r.ok && r.total === 3.1, JSON.stringify(r).slice(0, 200));
  const c = await h.get('costs:csv')(RANGE);
  ok(c.ok && c.text.startsWith('Project,'), JSON.stringify(c).slice(0, 200));
  C.register((ch, fn) => h.set(ch, fn), { testing: true, paths: { zotHome: path.join(ROOT, 'missing') }, state: () => { throw new Error('boom'); } });
  const e = await h.get('costs:report')({ from: 'garbage', to: 12 });
  ok(e.ok && e.total === 0 && e.projects.length === 0, JSON.stringify(e));
  C.register((ch, fn) => h.set(ch, fn), { testing: true, get paths() { throw new Error('no paths'); }, state: () => ({ projects }) });
  const e2 = await h.get('costs:csv')(null);
  ok(e2.ok && /^Project,/.test(e2.text), JSON.stringify(e2));
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed.length ? 1 : 0);
