// API registry: channel checks, test-mode blocks, size cap, result shaping. Fake handlers, no Electron.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { createRegistry } = require('../../../electron/api/registry.cjs');

let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
const logs = [];
const mk = (o = {}) => createRegistry({ testing: false, env: {}, log: (...a) => logs.push(a.join(' ')), sizeOf: (v) => JSON.stringify(v).length, ...o });
const ipc = { transport: 'ipc' };

try {
  let r = mk();
  let res = await r.invoke('nope:x', {}, ipc);
  ok('R01 unknown channel answers missing', res.ok === false && res.missing === true && res.error === 'This part of Zot Studio is not available (nope:x).', JSON.stringify(res));

  res = await r.invoke('a'.repeat(81), {}, ipc);
  ok('R02 81-char channel refused', res.ok === false && res.error === 'Not allowed.' && !res.missing, JSON.stringify(res));
  res = await r.invoke(5, {}, ipc);
  ok('R02b non-string channel refused', res.error === 'Not allowed.');

  let seen = null;
  r.handle('p:x', (p) => { seen = p; return { ok: true }; });
  const evil = JSON.parse('{"a":{"__proto__":{"bad":1}},"b":[{"__proto__":{"bad":2}}],"c":1}');
  await r.invoke('p:x', evil, ipc);
  ok('R03 __proto__ key removed before the handler', seen && !Object.prototype.hasOwnProperty.call(seen.a, '__proto__') && !Object.prototype.hasOwnProperty.call(seen.b[0], '__proto__') && seen.c === 1);

  const blocked = ['gh:createRepo', 'gh:connectRepo', 'gh:createPr', 'gh:mergePr', 'gh:login', 'git:push', 'git:sync', 'git:pull', 'git:fetch', 'git:clone', 'git:setRemote', 'procs:kill', 'cfg:login', 'app:installZot'];
  let rt = mk({ testing: true }), rl = mk({ testing: true, env: { ZOT_STUDIO_ALLOW_LIVE: '1' } });
  for (const c of [rt, rl]) for (const ch of blocked) c.handle(ch, () => ({ ok: true, ran: true }));
  let allBlocked = true, allLive = true;
  for (const ch of blocked) {
    const a = await rt.invoke(ch, {}, ipc), b = await rl.invoke(ch, {}, ipc);
    if (!(a.ok === false && a.testBlocked === true && a.error === 'Switched off in automated tests.')) allBlocked = false;
    if (!b.ran) allLive = false;
  }
  ok('R04 every TEST_BLOCKED channel blocked in test mode', allBlocked);
  ok('R05 and allowed with ZOT_STUDIO_ALLOW_LIVE', allLive);

  const rg = mk({ testing: true, env: { ZOT_STUDIO_ALLOW_LOCAL_GIT: '1' } });
  rg.handle('git:push', () => ({ ok: true, ran: true }));
  rg.handle('git:commit', () => ({ ok: true, ran: true }));
  rg.handle('git:procs', () => ({ ok: true }));
  ok('R06 git:push allowed with ZOT_STUDIO_ALLOW_LOCAL_GIT', (await rg.invoke('git:push', {}, ipc)).ran === true);
  rt.handle('git:commit', () => ({ ok: true, ran: true }));
  ok('R06b git:commit push blocked without it', (await rt.invoke('git:commit', { push: true }, ipc)).testBlocked === true);
  ok('R06c git:commit without push passes', (await rt.invoke('git:commit', {}, ipc)).ran === true);

  r.handle('ui:set', () => ({ ok: true, stored: true }));
  res = await r.invoke('ui:set', { key: 'k', value: 'x'.repeat(65 * 1024) }, ipc);
  ok('R07 ui:set 65 KB refused', res.ok === false && res.error === 'That value is too large to remember.', JSON.stringify(res));
  ok('R07b ui:set small value passes', (await r.invoke('ui:set', { key: 'k', value: 'ok' }, ipc)).stored === true);

  r.handle('u:none', () => undefined);
  r.handle('u:null', () => null);
  ok('R08 undefined and null become { ok: true }', JSON.stringify(await r.invoke('u:none', {}, ipc)) === '{"ok":true}' && JSON.stringify(await r.invoke('u:null', {}, ipc)) === '{"ok":true}');

  r.handle('t:throw', () => { throw new Error('x\n    at foo (a.js:1)'); });
  res = await r.invoke('t:throw', {}, ipc);
  ok('R09 throw answered with the cleaned message', res.ok === false && res.error === 'x', JSON.stringify(res));
  r.handle('t:plain', () => { throw { message: 'plain object' }; });
  res = await r.invoke('t:plain', {}, ipc);
  ok('R18 a thrown plain object with a message answers that message', res.ok === false && res.error === 'plain object', JSON.stringify(res));
  r.handle('t:str', () => { throw 'just text'; });
  res = await r.invoke('t:str', {}, ipc);
  ok('R19 a thrown string answers the generic text', res.ok === false && res.error === 'Something went wrong', JSON.stringify(res));

  r.define('d:x', { handler: () => ({ ok: true, who: 'first' }) });
  r.define('d:x', { handler: () => ({ ok: true, who: 'second' }) });
  ok('R10 duplicate define keeps the first and logs', (await r.invoke('d:x', {}, ipc)).who === 'first' && logs.some(l => l.includes('duplicate handler ignored') && l.includes('d:x')));

  r.define('rm:x', { handler: () => ({ ok: true, hit: true }), remote: 'no' });
  const a = await r.invoke('rm:x', {}, { transport: 'remote' }), b = await r.invoke('rm:x', {}, ipc);
  ok('R11 remote:no is missing for remote, reachable for ipc', a.missing === true && b.hit === true, JSON.stringify([a, b]));

  const l = r.list();
  const names = l.map(x => x.channel);
  ok('R12 list() sorted with hasSchema and remote', names.length > 3 && names.join() === [...names].sort().join() && l.every(x => x.hasSchema === false) && l.find(x => x.channel === 'rm:x').remote === 'no', JSON.stringify(l.slice(0, 2)));

  r.handle('rd:x', () => ({ ok: true, hit: true }));
  const d1 = await r.invoke('rd:x', {}, { transport: 'remote' }), d2 = await r.invoke('rd:x', {}, ipc);
  ok('R15 handle() without remote is missing for remote, reachable for ipc', d1.missing === true && d2.hit === true, JSON.stringify([d1, d2]));
  r.define('bad:x', { handler: () => ({ ok: true }), remote: 'yes' });
  ok('R16 invalid remote value is ignored and logged', (await r.invoke('bad:x', {}, ipc)).missing === true && logs.some(x => x.includes('bad:x')));
  ok('R17 list() reports no for a default', r.list().find(x => x.channel === 'rd:x').remote === 'no');

  let seenCaller = null, seenEmpty = null;
  r.handle('c:x', (p, c) => { seenCaller = c; seenEmpty = p; return { ok: true }; });
  await r.invoke('c:x', 'text', { transport: 'ipc', window: 'W' });
  ok('R13 non-object payload becomes {} and the caller is passed', seenCaller.window === 'W' && Object.keys(seenEmpty).length === 0);

  r.useSchemas({}, {});
  ok('R14 useSchemas with an empty map is accepted (schema modes: api-schemas.test.mjs)', true);
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + (e && e.stack || e)); }

console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
