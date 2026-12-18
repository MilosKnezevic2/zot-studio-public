// @ts-check
// Shared shapes (zod) and the two schema modes of the API registry. Fake handlers, no Electron.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { createRegistry } = require('../../../electron/api/registry.cjs');
const S = require('../../../electron/api/shapes.cjs');
const { z } = S;

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
/** @type {string[]} */
const logs = [];
const mk = () => createRegistry({ testing: false, env: {}, log: (...a) => logs.push(a.join(' ')), sizeOf: (v) => JSON.stringify(v).length });
const ipc = { transport: /** @type {'ipc'} */ ('ipc') };
const accepts = (/** @type {any} */ schema, /** @type {unknown[]} */ list) => list.every((v) => schema.safeParse(v).success);
const refuses = (/** @type {any} */ schema, /** @type {unknown[]} */ list) => list.every((v) => !schema.safeParse(v).success);

try {
  // Shapes
  ok('S01 absPath accepts local absolute paths', accepts(S.absPath, ['C:\\Users\\x\\proj', 'D:/work/site', 'C:\\a b\\c.txt']));
  ok('S02 absPath refuses UNC, device, relative, control and long paths',
    refuses(S.absPath, ['', '\\\\server\\share', '\\\\?\\C:\\x', 'relative\\dir', 'C:\\x\\con', 'C:\\nul.txt', 'C:\\lpt1\\a', 'C:\\x\ny', 'C:\\x\0y', 'C:\\' + 'a'.repeat(1000), 5, null, {}]));
  ok('S03 safeLocalPath returns the resolved path or an empty string', S.safeLocalPath('C:\\a\\..\\b') === 'C:\\b' && S.safeLocalPath('\\\\x\\y') === '' && S.safeLocalPath(undefined) === '');
  // A zot home on a network share is allowed (store.cjs checks the sessions folder by string comparison before any disk access).
  ok('S04 sessionFile needs .jsonl; a network share is allowed, a device path is not',
    accepts(S.sessionFile, ['C:\\s\\a.jsonl', 'C:\\s\\A.JSONL', '\\\\h\\s\\a.jsonl'])
    && refuses(S.sessionFile, ['C:\\s\\a.json', 'C:\\s\\a', 's\\a.jsonl', '\\\\?\\C:\\s\\a.jsonl', '\\\\.\\h\\a.jsonl']));
  ok('S05 id', accepts(S.id, ['a', 'run-1_x.2', 'a'.repeat(80)]) && refuses(S.id, ['', 'a b', 'a/b', 'a'.repeat(81), '..\\x', 5]));
  ok('S06 text(max), shortText and prompt limits', accepts(S.text(3), ['', 'abc']) && refuses(S.text(3), ['abcd', 1])
    && accepts(S.shortText, ['x'.repeat(200)]) && refuses(S.shortText, ['x'.repeat(201)])
    && accepts(S.prompt, ['x'.repeat(10000000)]) && refuses(S.prompt, ['x'.repeat(10000001)]));
  ok('S07 list(item, max)', accepts(S.list(S.id, 2), [[], ['a', 'b']]) && refuses(S.list(S.id, 2), [['a', 'b', 'c'], ['a b'], 'a']));

  // Report mode: the handler still runs with the ORIGINAL payload, one line without the value
  let r = mk();
  /** @type {any} */
  let seen = null, calls = 0;
  r.handle('t:one', (p) => { calls++; seen = p; return { ok: true }; });
  r.useSchemas({ 't:one': { input: z.object({ id: S.id, n: z.number().optional() }) } }, { mode: 'report' });
  logs.length = 0;
  let bad = { id: 'has space SECRET-VALUE', n: 'SECRET-NUMBER', extra: 1 };
  let res = await r.invoke('t:one', bad, ipc);
  ok('M01 report: handler runs and gets the original payload', res.ok === true && calls === 1 && seen === bad && seen.extra === 1, JSON.stringify(res));
  ok('M02 report: one SCHEMA MISMATCH line with paths and codes', logs.length === 1 && /^SCHEMA MISMATCH t:one id:invalid_format,n:invalid_type$/.test(logs[0]), logs.join('|'));
  ok('M03 report: the log line never holds a value', !/SECRET/.test(logs.join('')));
  logs.length = 0;
  await r.invoke('t:one', { id: 'fine' }, ipc);
  ok('M04 report: a valid payload logs nothing', logs.length === 0, logs.join('|'));
  logs.length = 0;
  await r.invoke('t:one', undefined, ipc);
  ok('M05 report: a missing payload is {} before parsing (id required: root-level path is id)', logs.length === 1 && /^SCHEMA MISMATCH t:one id:invalid_type$/.test(logs[0]), logs.join('|'));
  logs.length = 0;
  await r.invoke('t:one', 'text', ipc);
  ok('M06 report: a non-object payload is {} before parsing', logs.length === 1 && /id:invalid_type/.test(logs[0]), logs.join('|'));

  const many = z.object(Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => [k, z.string()])));
  r = mk();
  r.handle('t:many', () => ({ ok: true }));
  r.useSchemas({ 't:many': { input: many } }, { mode: 'report' });
  logs.length = 0;
  await r.invoke('t:many', {}, ipc);
  ok('M07 at most 5 issues in the line', logs.length === 1 && logs[0].split(' ')[3].split(',').length === 5, logs.join('|'));
  r = mk();
  r.handle('t:root', () => ({ ok: true }));
  r.useSchemas({ 't:root': { input: z.array(z.string()) } }, { mode: 'report' });
  logs.length = 0;
  await r.invoke('t:root', {}, ipc);
  ok('M08 an issue at the top is shown as (root)', /^SCHEMA MISMATCH t:root \(root\):invalid_type$/.test(logs[0] || ''), logs.join('|'));
  r = mk();
  r.handle('t:rec', () => ({ ok: true }));
  r.useSchemas({ 't:rec': { input: z.record(z.string(), z.number()) } }, { mode: 'report' });
  logs.length = 0;
  await r.invoke('t:rec', { 'C:\\secret key/name': 'x' }, ipc);
  ok('M09 odd characters in a key are replaced, not logged', logs.length === 1 && /^SCHEMA MISMATCH t:rec [\w?-]+:invalid_type$/.test(logs[0]), logs.join('|'));

  // Enforce mode
  r = mk();
  calls = 0; seen = null;
  r.handle('t:two', (p) => { calls++; seen = p; return { ok: true }; });
  r.useSchemas({ 't:two': { input: z.object({ id: S.id }) } }, { mode: 'enforce' });
  logs.length = 0;
  res = await r.invoke('t:two', { id: 'bad id' }, ipc);
  ok('E01 enforce: refusal, handler not called', calls === 0 && res.ok === false && res.invalid === true && res.error === 'That request is not valid.' && Object.keys(res).length === 3, JSON.stringify(res));
  ok('E02 enforce: the refusal is logged too, without the value', logs.length === 1 && /^SCHEMA MISMATCH t:two id:invalid_format$/.test(logs[0]) && !/bad id/.test(logs[0]), logs.join('|'));
  res = await r.invoke('t:two', { id: 'good', extra: 'x' }, ipc);
  ok('E03 enforce: the handler gets the parsed value (unknown keys dropped)', calls === 1 && seen && seen.id === 'good' && !('extra' in seen), JSON.stringify(seen));
  res = await r.invoke('t:two', null, ipc);
  ok('E04 enforce: a missing payload is refused as {}', res.invalid === true && calls === 1);

  // Order of checks
  res = await r.invoke('t:unknown', { id: 'bad id' }, ipc);
  ok('O01 unknown channel still answers missing, never invalid', res.missing === true && !res.invalid, JSON.stringify(res));
  r.useSchemas({ 't:two': { input: z.object({ id: S.id }), remote: 'no' } }, { mode: 'enforce' });
  res = await r.invoke('t:two', { id: 'bad id' }, { transport: 'remote' });
  ok('O02 a channel closed to remote callers answers missing before the schema', res.missing === true && !res.invalid, JSON.stringify(res));
  const rt = createRegistry({ testing: true, env: {}, log: () => {}, sizeOf: () => 0 });
  rt.handle('git:push', () => ({ ok: true }));
  rt.useSchemas({ 'git:push': { input: z.object({ cwd: S.absPath }) } }, { mode: 'enforce' });
  res = await rt.invoke('git:push', { cwd: 'bad' }, ipc);
  ok('O03 test-mode block comes before the schema', res.testBlocked === true && !res.invalid, JSON.stringify(res));
  r = mk();
  r.handle('ui:set', () => ({ ok: true }));
  r.useSchemas({ 'ui:set': { input: z.object({ key: S.text(60), value: z.any() }) } }, { mode: 'enforce' });
  res = await r.invoke('ui:set', { key: 'k', value: 'x'.repeat(70000) }, ipc);
  ok('O04 the ui:set size cap comes before the schema', res.ok === false && /too large/.test(res.error) && !res.invalid, JSON.stringify(res));

  // The map: before or after define, remote levels, list()
  r = mk();
  r.useSchemas({ 'late:x': { input: z.object({}), remote: 'read' } }, { mode: 'report' });
  r.handle('late:x', () => ({ ok: true }));
  r.handle('plain:y', () => ({ ok: true }));
  const l = r.list();
  ok('L01 list: hasSchema true only for covered channels, remote from the map', l.find((e) => e.channel === 'late:x')?.hasSchema === true && l.find((e) => e.channel === 'late:x')?.remote === 'read'
    && l.find((e) => e.channel === 'plain:y')?.hasSchema === false && l.find((e) => e.channel === 'plain:y')?.remote === 'no', JSON.stringify(l));
  res = await r.invoke('late:x', {}, { transport: 'remote' });
  ok('L02 remote level from the map opens the channel to remote callers', res.ok === true, JSON.stringify(res));
  r = mk();
  r.handle('early:x', () => ({ ok: true }));
  r.useSchemas({ 'early:x': { input: z.object({}), remote: 'write' } }, {});
  ok('L03 map after define updates the remote level', r.list()[0].remote === 'write');
  logs.length = 0;
  r.useSchemas({ 'early:x': { input: z.object({}), remote: /** @type {any} */ ('everyone') } }, {});
  ok('L04 invalid remote in the map is ignored and logged', logs.some((x) => /invalid remote value ignored/.test(x)));
  r = mk();
  r.handle('d:x', () => ({ ok: true }));
  r.useSchemas({ 'd:x': { input: { safeParse() { throw new Error('boom'); } } } }, { mode: 'enforce' });
  logs.length = 0;
  res = await r.invoke('d:x', {}, ipc);
  ok('L05 a schema that throws is a refusal in enforce mode, not a crash', res.invalid === true && /schema_threw/.test(logs.join('')), JSON.stringify(res));
  r = mk();
  r.handle('d:x', () => ({ ok: true }));
  r.useSchemas({ 'd:x': { input: { safeParse() { throw new Error('boom'); } } } }, { mode: 'report' });
  res = await r.invoke('d:x', {}, ipc);
  ok('L06 a schema that throws still lets the handler run in report mode', res.ok === true);
  // Maps attach additively, each with its own mode
  r = mk();
  /** @type {string[]} */
  const ran = [];
  r.handle('m1:x', (p) => { ran.push('m1:' + JSON.stringify(p)); return { ok: true }; });
  r.handle('m2:x', (p) => { ran.push('m2:' + JSON.stringify(p)); return { ok: true }; });
  r.useSchemas({ 'm1:x': { input: z.object({ id: S.id }) } }, { mode: 'enforce' });
  r.useSchemas({ 'm2:x': { input: z.object({ id: S.id }) }, 'm1:x': { input: z.object({}) } }, { mode: 'report' });
  const attachLogs = logs.join('|');
  logs.length = 0;
  res = await r.invoke('m1:x', { id: 'bad id' }, ipc);
  ok('A01 map 1 (enforce) still refuses after map 2 was attached', res.invalid === true && !ran.length, JSON.stringify(res));
  res = await r.invoke('m2:x', { id: 'bad id' }, ipc);
  ok('A02 map 2 (report) logs and runs the handler with the original payload', res.ok === true && ran[0] === 'm2:{"id":"bad id"}' && logs.some((x) => /SCHEMA MISMATCH m2:x/.test(x)), logs.join('|'));
  ok('A03 a channel attached twice keeps the first and logs it', /duplicate schema ignored: m1:x/.test(attachLogs), attachLogs);
  ok('A04 list: hasSchema true for both maps', r.list().every((e) => e.hasSchema));
  r = mk();
  r.useSchemas({ 'z:a': { input: z.object({}) } }, { mode: 'enforce' });
  r.useSchemas({ 'z:b': { input: z.object({}) } }, { mode: 'report' });
  r.handle('z:a', () => ({ ok: true }));
  res = await r.invoke('z:a', { x: 1 }, ipc);
  ok('A05 maps attached before define are kept side by side', r.list().length === 1 && res.ok === true);

  // Hostile payloads: a plain refusal each, never a crash, each under 1 s
  const shape = z.strictObject({ cwd: S.absPath, files: S.list(S.absPath, 20), name: S.shortText });
  r = mk();
  r.handle('h:x', () => ({ ok: true }));
  r.useSchemas({ 'h:x': { input: shape } }, { mode: 'enforce' });
  let deep = /** @type {any} */ ({});
  for (let i = 0; i < 70; i++) deep = { k: deep };
  /** @type {[string, any][]} */
  const hostile = [
    ['50 MB string', { cwd: 'C:\\x', files: [], name: 'x'.repeat(50 * 1024 * 1024) }],
    ['100000-item array', { cwd: 'C:\\x', files: Array.from({ length: 100000 }, () => 'C:\\a'), name: 'n' }],
    ['70 nested levels in an unknown key', { cwd: 'C:\\x', files: [], name: 'n', extra: deep }],
    // stripProto removes this key before the schema runs, so the request is valid without it: checked below, not refused
    ['__proto__ key', JSON.parse('{"cwd":"C:\\\\x","files":[],"name":"n","__proto__":{"admin":true}}')],
  ];
  for (const [label, payload] of hostile.filter((h) => h[0] !== '__proto__ key')) {
    const t0 = Date.now();
    let out;
    try { out = await r.invoke('h:x', payload, ipc); } catch (e) { out = { threw: String(e) }; }
    const ms = Date.now() - t0;
    ok('H01 ' + label + ': plain refusal under 1 s', out.ok === false && out.invalid === true && out.error === 'That request is not valid.' && ms < 1000, JSON.stringify(out).slice(0, 120) + ' ' + ms + 'ms');
  }
  /** @type {any} */
  let got = null;
  r.handle('h:y', (p) => { got = p; return { ok: true }; });
  r.useSchemas({ 'h:y': { input: shape } }, { mode: 'enforce' });
  const t1 = Date.now();
  res = await r.invoke('h:y', hostile[3][1], ipc);
  ok('H03 __proto__ key is stripped before the schema: no crash, no such key reaches the handler, under 1 s',
    res.ok === true && got && !Object.prototype.hasOwnProperty.call(got, '__proto__') && Date.now() - t1 < 1000, JSON.stringify(res));
  res = await r.invoke('h:y', JSON.parse('{"cwd":"C:\\\\x","files":[],"name":"n","a":{"__proto__":{"x":1}}}'), ipc);
  ok('H04 __proto__ nested in an unknown key: the strict object refuses the unknown key', res.invalid === true, JSON.stringify(res));
  ok('H02 absPath: exactly 1000 chars accepted, 1001 refused', S.absPath.safeParse('C:\\' + 'a'.repeat(997)).success && !S.absPath.safeParse('C:\\' + 'a'.repeat(998)).success);
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + ((e && /** @type {Error} */ (e).stack) || e)); }

console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
