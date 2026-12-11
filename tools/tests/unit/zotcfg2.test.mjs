// More unit tests for electron/services/zotcfg.cjs (b4 QA round):  node tools/tests/unit/zotcfg2.test.mjs
// Everything runs against temp folders below %TEMP%\zot-studio-test. The real ZOT_HOME is never read or written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(path.join(os.tmpdir(), 'zot-studio-test'), { recursive: true });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'b4-unit-'));
process.env.ZOT_HOME = path.join(TMP, 'env-default-home');
delete process.env.XDG_STATE_HOME;
// switches of the scripted zot that a test run in the same console may have left behind
for (const k of ['FAKE_ZOT_MODELS', 'FAKE_ZOT_MODELS_FAIL', 'FAKE_ZOT_MODELS_CONFIG']) delete process.env[k];
const require = createRequire(import.meta.url);
const cfg = require(path.join(here, '..', '..', '..', 'electron', 'services', 'zotcfg.cjs'));
const FAKE_ZOT = path.join(here, '..', 'fake-zot.cjs');

const SECRET = ['ZZSECRETZZ', '1234567890'].join('');
const leaks = [];
const realLog = console.log.bind(console);
const print = (...a) => { const line = a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); if (line.includes('ZZSECRETZZ')) leaks.push(`printed: ${line.slice(0, 60)}`); realLog(line.split('ZZSECRETZZ').join('<REDACTED>')); };
console.log = print; console.error = print; console.warn = print;
async function call(name, payload, o) {
  const r = await cfg[name](payload, o);
  if (JSON.stringify(r).includes('ZZSECRETZZ')) leaks.push(`result of ${name}`);
  return r;
}
let pass = 0, total = 0;
const failed = [];
async function test(name, fn) {
  total++;
  const t0 = Date.now();
  try { await fn(); pass++; print(`PASS ${name} (${Date.now() - t0} ms)`); }
  catch (e) { failed.push(name); print(`FAIL ${name} [${String((e && e.message) || e)}]`); }
}
const eq = (a, b, what) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${what || 'value'}: expected ${y.slice(0, 300)}, got ${x.slice(0, 300)}`); };
const ok = (v, what) => { if (!v) throw new Error(what || 'expected a truthy value'); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let n = 0;
function sandbox() {
  const root = path.join(TMP, `s${++n}`);
  const home = path.join(root, 'zothome'), userHome = path.join(root, 'user'), userData = path.join(root, 'userdata'), project = path.join(root, 'work', 'proj');
  for (const d of [home, userHome, userData, project]) fs.mkdirSync(d, { recursive: true });
  const audits = [], events = [], store = new Map();
  const o = { home, userHome, userData, env: {}, testing: true, audit: (a, d) => audits.push({ action: a, detail: d }), emit: (c, p) => events.push({ channel: c, payload: p }),
    settings: { get: (k, d) => (store.has(k) ? store.get(k) : d), set: (k, v) => { store.set(k, v); } }, zotPath: process.execPath, zotPrefixArgs: [FAKE_ZOT] };
  return { root, home, userHome, userData, project, o, audits, events, store };
}
const write = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const writeJson = (f, o) => write(f, JSON.stringify(o, null, 2) + '\n');
const raw = (f) => fs.readFileSync(f, 'utf8');
const readJ = (f) => JSON.parse(raw(f));
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
function tree(dir) { const out = []; const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else out.push(r); } }; walk(dir, ''); return out.sort(); }

/* ====================================================================== formatting is preserved */
await test('format: indentation and line endings of an existing file are kept', async () => {
  const cases = [
    ['tabs', JSON.stringify({ theme: 'dark', a: { b: [1, 2] } }, null, '\t') + '\n', /\n\t"theme"/, '\n'],
    ['4 spaces', JSON.stringify({ theme: 'dark', a: { b: [1, 2] } }, null, 4) + '\n', /\n {4}"theme"/, '\n'],
    ['CRLF', (JSON.stringify({ theme: 'dark', a: { b: [1, 2] } }, null, 2) + '\n').replace(/\n/g, '\r\n'), /\r\n {2}"theme"/, '\r\n'],
    ['one line', '{"theme":"dark","a":{"b":[1,2]}}', /\n {2}"theme"/, '\n'],
    ['3 spaces + BOM', '\uFEFF' + JSON.stringify({ theme: 'dark', a: { b: [1, 2] } }, null, 3), /\n {3}"theme"/, '\n'],
  ];
  for (const [name, text, re, eol] of cases) {
    const s = sandbox();
    const f = path.join(s.home, 'config.json');
    write(f, text);
    const r = await call('setConfig', { patch: { show_reasoning: true } }, s.o);
    ok(r.ok, `${name}: ${r.error}`);
    const now = raw(f);
    ok(re.test(now), `${name}: indentation kept (${JSON.stringify(now.slice(0, 30))})`);
    ok(eol === '\r\n' ? !/[^\r]\n/.test(now) && now.endsWith('}\r\n') : !now.includes('\r') && now.endsWith('}\n'), `${name}: line endings kept`);
    eq(JSON.parse(now.replace(/^\uFEFF/, '')), { theme: 'dark', a: { b: [1, 2] }, show_reasoning: true }, `${name}: content`);
    eq(Object.keys(JSON.parse(now)), ['theme', 'a', 'show_reasoning'], `${name}: key order, new key last`);
  }
  eq(cfg.jsonStyle('{\n\t\t"x": 1\n}'), { indent: '\t', eol: '\n' }, 'jsonStyle tab');
  eq(cfg.jsonStyle('{}'), { indent: 2, eol: '\n' }, 'jsonStyle default');
  // mcp.json and auth.json go through the same writer
  const s = sandbox();
  write(path.join(s.home, 'mcp.json'), JSON.stringify({ mcpServers: { a: { command: 'x', custom: { deep: true } } }, other: 1 }, null, '\t'));
  ok((await call('mcpSet', { scope: 'user', name: 'a', enabled: false }, s.o)).ok);
  ok(/\n\t"mcpServers": \{\n\t\t"a": \{\n\t\t\t"command"/.test(raw(path.join(s.home, 'mcp.json'))), 'mcp.json keeps its tabs');
  eq(readJ(path.join(s.home, 'mcp.json')), { mcpServers: { a: { command: 'x', custom: { deep: true }, enabled: false } }, other: 1 }, 'only the one field changed');
});

await test('format: a diff of before and after shows only the changed key (every config control)', async () => {
  const s = sandbox();
  const f = path.join(s.home, 'config.json');
  const base = { provider: 'google', model: 'm', theme: 'dark', tui: { a: [1, { b: null }] }, future: true, zeta: 0.5, unicode: 'ünï 🚀', big: 9007199254740991 };
  writeJson(f, base);
  const patches = [{ show_reasoning: true }, { auto_compact_threshold: 70 }, { jail_by_default: true }, { powershell_enabled: true }, { shell_timeout_seconds: 120 }, { hide_speculative_models: true }, { disabled_providers: ['groq'] }, { skill_exclude: ['~/x'] }, { compaction_mode: 'in_place' }, { provider: 'anthropic', model: 'claude-x' }];
  let prev = raw(f).split('\n');
  for (const p of patches) {
    ok((await call('setConfig', { patch: p }, s.o)).ok, JSON.stringify(p));
    const now = raw(f).split('\n');
    const removed = prev.filter(l => !now.includes(l)).map(l => l.trim().replace(/,$/, ''));
    const added = now.filter(l => !prev.includes(l)).map(l => l.trim().replace(/,$/, ''));
    const keys = Object.keys(p);
    // every added or removed line belongs to a patched key (or is the comma on the line above a new last key)
    for (const l of [...added, ...removed]) ok(keys.some(k => l.startsWith(`"${k}"`)) || /^("[^"]*"|\]|\})$/.test(l) || l === '' || prev.concat(now).some(x => x.trim().replace(/,$/, '') === l), `unexpected line change for ${JSON.stringify(p)}: ${l}`);
    const j = JSON.parse(now.join('\n'));
    for (const k of Object.keys(base)) if (!keys.includes(k)) eq(j[k], base[k], `${k} untouched by ${JSON.stringify(p)}`);
    prev = now;
  }
  ok(raw(f).includes('"big": 9007199254740991') && raw(f).includes('"zeta": 0.5') && raw(f).includes('ünï 🚀'), 'numbers and unicode are written back as they were');
});

/* ====================================================================== keys and providers */
await test('keys: characters that cannot be part of a key are refused before zot is started', async () => {
  const s = sandbox();
  for (const k of ['sk\u2013with\u2013en\u2013dashes', 'sk-zero\u200bwidth-123', 'sk-ключ-12345678', 'sk-key🔑12345678', 'sk-nbsp\u00a012345678', 'sk-ctl\u0007-12345678', 'sk-del\u007f-12345678']) {
    const r = await call('setKey', { provider: 'openai', key: k }, s.o);
    ok(r.ok === false && /plain letters|spaces|characters/.test(r.error), `${JSON.stringify(k)} must be refused (${r.error})`);
  }
  ok(!fs.existsSync(path.join(s.home, 'auth.json')), 'nothing written');
  eq(cfg.checkKey('sk-proj-ABC_def.123+/=~!@#$%^&*()'), '', 'every printable ASCII symbol is fine');
});

await test('keys: end to end through the scripted zot (auth set --stdin), nothing leaks', async () => {
  const s = sandbox();
  const key = `sk-${SECRET}`;
  eq(await call('setKey', { provider: 'anthropic', key }, s.o), { ok: true }, 'top-level provider');
  eq(await call('setKey', { provider: 'openrouter', key: `${key}-or` }, s.o), { ok: true }, 'additional provider');
  const a = readJ(path.join(s.home, 'auth.json'));
  eq(a, { anthropic: { api_key: key }, additional_api_key_creds: { openrouter: { api_key: `${key}-or` } } }, 'auth.json as providers.md describes');
  const p = await call('providers', {}, s.o);
  eq(p.providers.filter(x => x.connected).map(x => `${x.kind}:${x.id}:${x.via}`), ['key:anthropic:key', 'key:openrouter:key'], 'connected rows');
  const bad = await call('setKey', { provider: 'openai', key: `sk-REJECTME-${SECRET}` }, s.o);
  ok(bad.ok === false && bad.error.includes('***') && !bad.error.includes('REJECTME'), `zot's refusal comes back masked: ${bad.error.split(SECRET).join('<M>')}`);
  eq(Object.keys(readJ(path.join(s.home, 'auth.json'))), ['anthropic', 'additional_api_key_creds'], 'a refused key changes nothing');
  eq(s.audits.map(x => x.action), ['auth.setKey', 'auth.setKey'], 'only successes audited');
  ok(!JSON.stringify(s.audits).includes('ZZSECRETZZ'), 'audit has no key');
  for (const f of tree(s.root)) if (f !== 'zothome/auth.json') ok(!fs.readFileSync(path.join(s.root, f)).includes('ZZSECRETZZ'), `no key in ${f}`);
  // a command-backed key is replaced by a normal one
  writeJson(path.join(s.home, 'auth.json'), { additional_api_key_creds: { mistral: { api_key_command: { program: 'op', args: ['read'] } } } });
  ok((await call('setKey', { provider: 'mistral', key }, s.o)).ok);
  eq(readJ(path.join(s.home, 'auth.json')).additional_api_key_creds.mistral, { api_key: key }, 'command replaced');
});

await test('providers: OpenAI Responses has its own entry and is never mixed up with OpenAI', async () => {
  const s = sandbox();
  const f = path.join(s.home, 'auth.json');
  writeJson(f, { openai: { api_key: `${SECRET}-openai`, oauth: { access_token: `${SECRET}-chatgpt` } } });
  let p = await call('providers', {}, s.o);
  const get = (id, kind = 'key') => p.providers.find(x => x.kind === kind && x.id === id);
  eq([get('openai').connected, get('openai-responses').connected, get('openai-codex', 'subscription').connected], [true, false, true], 'an OpenAI key does not connect OpenAI Responses');
  const r = await call('signOut', { provider: 'openai-responses', kind: 'key' }, s.o);
  eq([r.ok, r.removed], [true, false], 'removing the (absent) OpenAI Responses key removes nothing');
  eq(readJ(f), { openai: { api_key: `${SECRET}-openai`, oauth: { access_token: `${SECRET}-chatgpt` } } }, 'the OpenAI key and the ChatGPT sign-in are still there');
  writeJson(f, { openai: { api_key: `${SECRET}-openai` }, additional_api_key_creds: { 'openai-responses': { api_key: `${SECRET}-resp` } } });
  p = await call('providers', {}, s.o);
  eq([get('openai').connected, get('openai-responses').connected], [true, true], 'both connected, each through its own entry');
  ok((await call('signOut', { provider: 'openai-responses', kind: 'key' }, s.o)).removed, 'removed');
  eq(readJ(f), { openai: { api_key: `${SECRET}-openai` }, additional_api_key_creds: {} }, 'only the OpenAI Responses entry went');
});

await test('providers: every credential shape, garbage entries never crash or leak', async () => {
  const s = sandbox();
  const shapes = {
    anthropic: 'just-a-string-' + SECRET, openai: { api_key: '' }, google: { api_key: null }, kimi: { oauth: {} }, xai: { oauth: { access_token: '' } },
    github_copilot: { token: `${SECRET}-cop` }, deepseek: 42, groq: [], mistral: { api_key_command: { program: '' } }, cerebras: { api_key_command: 'not an object' },
    lmstudio: { base_url: 'http://localhost:1234' }, 'llama.cpp': { base_url: `http://u:${SECRET}@127.0.0.1:8080`, api_key: `${SECRET}-llama` },
    additional_api_key_creds: 'not an object', __proto__: { api_key: 'x' }, constructor: { api_key: `${SECRET}-ctor` }, toString: { api_key: `${SECRET}-ts` },
  };
  write(path.join(s.home, 'auth.json'), JSON.stringify(shapes));
  const p = await call('providers', {}, s.o);
  ok(p.ok, p.error);
  const st = (kind, id) => { const x = p.providers.find(y => y.kind === kind && y.id === id); return [x.connected, x.via]; };
  eq(st('key', 'anthropic'), [true, 'key'], 'a plain string entry counts as a key');
  eq(st('subscription', 'anthropic'), [false, null], '...and not as a sign-in');
  eq([st('key', 'openai'), st('key', 'google'), st('key', 'deepseek'), st('key', 'groq'), st('key', 'mistral'), st('key', 'cerebras')], [[false, null], [false, null], [false, null], [false, null], [false, null], [false, null]], 'empty, null, number, array, empty command: not connected');
  eq([st('subscription', 'kimi'), st('subscription', 'xai')], [[false, null], [false, null]], 'empty oauth objects are not sign-ins');
  eq(st('subscription', 'github-copilot'), [true, 'oauth'], 'token field under github_copilot');
  eq([st('local', 'lmstudio'), st('local', 'llama.cpp')], [[true, null], [true, null]], 'registered local servers');
  ok(!JSON.stringify(p).includes('ZZSECRETZZ'), 'no value leaks');
  for (const text of ['null', '[]', '"x"', '{', '{"a":', '\u0000\u0001', 'x'.repeat(5000)]) {
    write(path.join(s.home, 'auth.json'), text);
    const r = await call('providers', {}, s.o);
    ok(r.ok && r.providers.length > 40 && r.authInvalid === true && typeof r.authError === 'string', `auth.json = ${JSON.stringify(text.slice(0, 8))}: listed with a warning`);
    eq(raw(path.join(s.home, 'auth.json')), text, 'the broken file is left exactly as it was');
  }
});

/* ====================================================================== sign-in watcher */
await test('login: the waiting watcher reacts to auth.json, can be cancelled and stops by itself', async () => {
  const s = sandbox();
  const o = { ...s.o, pollMs: 60, watchMs: 20000 };
  eq(await call('login', { provider: 'anthropic' }, o), { ok: true, opened: false }, 'testing: nothing is opened');
  await sleep(200);
  eq(s.events.length, 0, 'quiet while nothing changes');
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { oauth: { access_token: `${SECRET}-a` } } });
  let t0 = Date.now();
  while (!s.events.length && Date.now() - t0 < 4000) await sleep(20);
  eq(s.events[0], { channel: 'cfg:authChanged', payload: { provider: 'anthropic' } }, 'event when the sign-in appears');
  ok(Date.now() - t0 < 1500, `reaction time ${Date.now() - t0} ms`);
  // an unrelated file in the folder, or a rewrite with the same sign-ins, causes no event
  const count = s.events.length;
  write(path.join(s.home, 'config.json'), '{}');
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { oauth: { access_token: `${SECRET}-refreshed-token` } } });
  await sleep(300);
  eq(s.events.length, count, 'a token refresh is not a change of who is signed in');
  // a broken auth.json while waiting: no crash, no event storm
  write(path.join(s.home, 'auth.json'), '{ half written');
  await sleep(250);
  ok(s.events.length <= count + 1, 'a half-written file does not cause a storm of events');
  // cancel
  eq(await call('loginCancel', {}, o), { ok: true }, 'cancel');
  const afterCancel = s.events.length;
  writeJson(path.join(s.home, 'auth.json'), { kimi: { oauth: { access_token: `${SECRET}-k` } } });
  await sleep(300);
  eq(s.events.length, afterCancel, 'nothing after cancel');
  eq(await call('loginCancel', {}, o), { ok: true }, 'a second cancel is harmless');
  // time-out: the watcher ends by itself
  const s2 = sandbox();
  const o2 = { ...s2.o, pollMs: 50, watchMs: 300 };
  ok((await call('login', { provider: 'kimi' }, o2)).ok);
  await sleep(600);
  writeJson(path.join(s2.home, 'auth.json'), { kimi: { oauth: { access_token: `${SECRET}-late` } } });
  await sleep(300);
  eq(s2.events.length, 0, 'after the time-out nothing is watched any more');
  // a second sign-in replaces the first watcher (one at a time)
  const s3 = sandbox();
  const o3 = { ...s3.o, pollMs: 50, watchMs: 20000 };
  await call('login', { provider: 'anthropic' }, o3);
  await call('login', { provider: 'xai' }, o3);
  await sleep(150);
  writeJson(path.join(s3.home, 'auth.json'), { xai: { oauth: { access_token: `${SECRET}-x` } } });
  t0 = Date.now();
  while (!s3.events.length && Date.now() - t0 < 3000) await sleep(20);
  await sleep(200);
  eq(s3.events.map(e => e.payload.provider), ['xai'], 'exactly one event, for the sign-in that is running');
  cfg.dispose();
  // a ZOT_HOME that does not exist yet (fresh install): watching still works through polling
  const s4 = sandbox();
  fs.rmSync(s4.home, { recursive: true });
  ok((await call('login', { provider: 'anthropic' }, { ...s4.o, pollMs: 50, watchMs: 20000 })).ok, 'login with no zot folder');
  await sleep(150);
  writeJson(path.join(s4.home, 'auth.json'), { anthropic: { oauth: { access_token: `${SECRET}-new` } } });
  t0 = Date.now();
  while (!s4.events.length && Date.now() - t0 < 3000) await sleep(20);
  eq(s4.events.length, 1, 'the first sign-in on a fresh install is noticed');
  cfg.dispose();
  ok(!JSON.stringify([s.events, s3.events, s4.events]).includes('ZZSECRETZZ'), 'events carry no secret');
});

/* ====================================================================== models */
await test('models: 500 entries, failure with a clear message, then recovery', async () => {
  const s = sandbox();
  const env = { FAKE_ZOT_MODELS: process.env.FAKE_ZOT_MODELS, FAKE_ZOT_MODELS_FAIL: process.env.FAKE_ZOT_MODELS_FAIL };
  try {
    process.env.FAKE_ZOT_MODELS = '500';
    const t0 = Date.now();
    const m = await call('models', { refresh: true }, s.o);
    ok(m.ok && m.models.length === 500, `500 models (${m.ok ? m.models.length : m.error})`);
    ok(Date.now() - t0 < 5000, `listed in ${Date.now() - t0} ms`);
    ok(m.models.every(x => typeof x.provider === 'string' && typeof x.id === 'string' && typeof x.name === 'string' && Number.isFinite(x.context_window)), 'shape');
    // disabled providers are left out by zot itself
    writeJson(path.join(s.home, 'config.json'), { disabled_providers: ['google', 'openai'], hide_speculative_models: true });
    const m2 = await call('models', { refresh: true }, s.o);
    ok(m2.ok && !m2.models.some(x => x.provider === 'google' || x.provider === 'openai' || x.source === 'speculative') && m2.models.length < 500, 'disabled providers and speculative models are gone');
    // failure
    const s2 = sandbox();
    process.env.FAKE_ZOT_MODELS_FAIL = '2';
    const f1 = await call('models', {}, s2.o);
    eq([f1.ok, f1.error], [false, 'fake: the model catalog could not be loaded (test)'], 'zot failing is a clear error, with its own first line');
    const f2 = await call('models', {}, s2.o);
    eq(f2.ok, false, 'a failure is not cached: the second call asks zot again and fails again');
    const f3 = await call('models', {}, s2.o);
    ok(f3.ok && f3.models.length === 500, 'the third call (Retry) succeeds');
    eq(raw(path.join(s2.home, 'fake-models-calls.txt')), '3', 'zot was asked three times');
  } finally { for (const k of Object.keys(env)) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; } }
});

/* ====================================================================== MCP */
await test('mcp: secrets in arguments and URLs are masked, names of variables stay', async () => {
  eq(cfg.maskArgs(['server', `--api-key=${SECRET}`, '--token', SECRET, `API_KEY=${SECRET}`, '--port', '8080', '--auth', '${REF}', '--secret=${REF2}', '-y', `https://u:${SECRET}@h.example/x?sig=${SECRET}&v=`, '--password', '--verbose', 'plain']),
    ['server', '--api-key=***', '--token', '***', 'API_KEY=***', '--port', '8080', '--auth', '${REF}', '--secret=${REF2}', '-y', 'https://h.example/x?sig=***&v=', '--password', '--verbose', 'plain'], 'maskArgs');
  const s = sandbox();
  writeJson(path.join(s.home, 'mcp.json'), { mcpServers: {
    a: { command: 'npx', args: ['srv', `--api-key=${SECRET}-1`, '--token', `${SECRET}-2`, 7, null, { x: 1 }], env: { T: `${SECRET}-3` }, cwd: `C:\\${SECRET}` },
    b: { url: `https://user:${SECRET}-4@b.example/mcp?key=${SECRET}-5#frag`, headers: { Authorization: `Bearer ${SECRET}-6` }, oauth: { clientSecret: `${SECRET}-7` } },
    c: { command: `C:\\tools\\${'x'.repeat(600)}.exe` },
  } });
  const m = await call('mcp', {}, s.o);
  ok(m.ok && m.servers.length === 3, m.error);
  ok(!JSON.stringify(m).includes('ZZSECRETZZ'), 'no secret value in the list');
  const a = m.servers.find(x => x.name === 'a');
  eq([a.args, a.envNames], [['srv', '--api-key=***', '--token', '***', '7'], ['T']], 'args masked, env names only');
  const b = m.servers.find(x => x.name === 'b');
  eq([b.url, b.headerNames, b.oauth], ['https://b.example/mcp?key=***#frag', ['Authorization'], true], 'url masked, header names only');
  ok(m.servers.find(x => x.name === 'c').command.length === 500, 'a very long command is cut');
  // changing a server never rewrites or drops its secrets
  ok((await call('mcpSet', { scope: 'user', name: 'b', exposure: 'hidden' }, s.o)).ok);
  const j = readJ(path.join(s.home, 'mcp.json'));
  eq(j.mcpServers.b, { url: `https://user:${SECRET}-4@b.example/mcp?key=${SECRET}-5#frag`, headers: { Authorization: `Bearer ${SECRET}-6` }, oauth: { clientSecret: `${SECRET}-7` }, exposure: 'hidden' }, 'the entry keeps every value');
});

// b4 second tester: real-world places a token sits in an MCP definition that the first masking missed
// (found with tools\archive\tests\b4-maskprobe.mjs: 12 of 17 shapes were shown in clear text).
await test('mcp: tokens in header arguments, inline JSON, URL paths and fragments, whole command lines are masked', async () => {
  const T = `${SECRET}abc123def456`; // marker plus letters and digits, like a real token
  const s = sandbox();
  const servers = {
    hdr: { command: 'npx', args: ['mcp-remote', 'https://x.example/sse', '--header', `Authorization: Bearer ${T}`] },
    hdrEq: { command: 'npx', args: ['mcp-remote', `--header=Authorization: Bearer ${T}`] },
    dashH: { command: 'npx', args: ['srv', '-H', `X-Api-Key: ${T}`] },
    bearerWord: { command: 'npx', args: ['srv', 'Bearer', T] },
    urlArg: { command: 'npx', args: ['srv', `--url=https://u:${T}@h.example/x`] },
    fragArg: { command: 'npx', args: [`https://h.example/mcp#token=${T}`] },
    shortFlag: { command: 'npx', args: ['srv', '-t', T] },
    json: { command: 'npx', args: ['srv', '--config', `{"apiKey":"${T}","region":"eu"}`] },
    sk: { command: 'npx', args: ['srv', `sk-ant-${T}`] },
    ghp: { command: 'npx', args: ['srv', `ghp_${T}`] },
    cmdLine: { command: `C:\\tools\\srv.exe --key=${T} --verbose` },
    pathTok: { url: `https://h.example/mcp/${T}/sse` },
    frag: { url: `https://h.example/mcp#access_token=${T}` },
  };
  writeJson(path.join(s.home, 'mcp.json'), { mcpServers: servers });
  const m = await call('mcp', {}, s.o);
  ok(m.ok && m.servers.length === Object.keys(servers).length, m.error);
  const shown = (n) => { const x = m.servers.find(y => y.name === n); return JSON.stringify([x.command, x.args, x.url]); };
  const leaked = Object.keys(servers).filter(n => shown(n).includes('ZZSECRETZZ') || shown(n).includes('abc123def456'));
  eq(leaked, [], 'no token shown for any of these shapes');
  eq(m.servers.find(x => x.name === 'hdr').args, ['mcp-remote', 'https://x.example/sse', '--header', 'Authorization: Bearer ***'], 'the header name stays readable');
  eq(m.servers.find(x => x.name === 'json').args[2], '{"apiKey":"***","region":"eu"}', 'only the secret field of inline JSON is masked');
  eq(m.servers.find(x => x.name === 'cmdLine').command, 'C:\\tools\\srv.exe --key=*** --verbose', 'a whole command line in "command"');
  eq(m.servers.find(x => x.name === 'pathTok').url, 'https://h.example/mcp/***/sse', 'a token used as a path segment');
  // nothing harmless is hidden: names, paths, versions, ports, references, ordinary words
  const plain = ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Users\\me\\Projects\\client-site-2024', '--port', '8080', 'mcp-server-github@1.2.3', '--header', 'Authorization: Bearer ${GITHUB_TOKEN}', 'Content-Type: application/json', '--token', '${MY_TOKEN}', 'https://api.example.com/v1/mcp/sse', 'uvx', 'mcp-server-fetch', '--allowed-dir=/srv/data', '{"region":"eu-west-1","timeout":30}', 'org.example.server-2024-11-28'];
  eq(cfg.maskArgs(plain), plain, 'ordinary arguments are shown unchanged');
  eq(cfg.safeUrl('https://h.example/v1/mcp/sse#section-2'), 'https://h.example/v1/mcp/sse#section-2', 'ordinary path and anchor unchanged');
  // the file itself is never changed by listing
  eq(readJ(path.join(s.home, 'mcp.json')).mcpServers, servers, 'mcp.json untouched');
});

await test('mcp: add form validation, every field', async () => {
  const s = sandbox();
  const base = { scope: 'user', name: 'ok', transport: 'stdio', command: 'npx x' };
  const bad = [
    [{ ...base, scope: 'team' }, /saved/], [{ ...base, scope: 'project' }, /Open a project/], [{ ...base, scope: 'project', cwd: 'relative\\dir' }, /Open a project/], [{ ...base, scope: 'project', cwd: '\\\\.\\C:\\x' }, /Open a project/],
    [{ ...base, name: '' }, /name/], [{ ...base, name: '   ' }, /name/], [{ ...base, name: 'has space' }, /name/], [{ ...base, name: 'dot.name' }, /name/], [{ ...base, name: 'ünï' }, /name/], [{ ...base, name: 'x'.repeat(41) }, /40/], [{ ...base, name: 'a/b' }, /name/], [{ ...base, name: '__proto__x!' }, /name/], [{ ...base, name: 5 }, /name/],
    [{ ...base, transport: 'pipe' }, /local command or a remote URL/], [{ ...base, transport: undefined }, /local command/],
    [{ ...base, command: '' }, /command/], [{ ...base, command: '   ' }, /command/], [{ ...base, command: 'a\nb' }, /one line/], [{ ...base, command: 'x'.repeat(2001) }, /2000/], [{ ...base, command: 'npx "unclosed' }, /quote/], [{ ...base, command: "npx 'unclosed" }, /quote/], [{ ...base, command: '"" arg' }, /command/], [{ ...base, command: 7 }, /command/],
    [{ ...base, tokenEnvVar: 'TOKEN' }, /only applies to URL/],
    [{ ...base, exposure: 'public' }, /exposure/], [{ ...base, exposure: 5 }, /exposure/],
    [{ ...base, transport: 'http', command: undefined, url: '' }, /URL/], [{ ...base, transport: 'http', url: 'example.com/mcp' }, /http/], [{ ...base, transport: 'http', url: 'ftp://example.com' }, /http/], [{ ...base, transport: 'http', url: 'javascript:alert(1)' }, /http/], [{ ...base, transport: 'http', url: 'file:///C:/x' }, /http/],
    [{ ...base, transport: 'http', url: 'http://' }, /http/], [{ ...base, transport: 'http', url: 'https://exa mple.com' }, /http/], [{ ...base, transport: 'http', url: 'https://user:pw@example.com/mcp' }, /user name or password/], [{ ...base, transport: 'http', url: 'https://tok@example.com/mcp' }, /user name or password/],
    [{ ...base, transport: 'http', url: 'https://example.com/' + 'x'.repeat(2000) }, /http/], [{ ...base, transport: 'http', url: 5 }, /URL/],
    [{ ...base, transport: 'sse', url: 'https://example.com/sse', tokenEnvVar: `Bearer ${SECRET}` }, /NAME of an environment variable/], [{ ...base, transport: 'http', url: 'https://example.com/mcp', tokenEnvVar: `sk-${SECRET}` }, /NAME/], [{ ...base, transport: 'http', url: 'https://example.com/mcp', tokenEnvVar: '1ABC' }, /NAME/], [{ ...base, transport: 'http', url: 'https://example.com/mcp', tokenEnvVar: 'A'.repeat(65) }, /NAME/], [{ ...base, transport: 'http', url: 'https://example.com/mcp', tokenEnvVar: 7 }, /NAME/],
  ];
  for (const [p, re] of bad) { const r = await call('mcpAdd', p, s.o); ok(r.ok === false && re.test(r.error), `${JSON.stringify(p).split(SECRET).join('<M>').slice(0, 120)} -> ${String(r.error).split(SECRET).join('<M>')}`); }
  ok(!fs.existsSync(path.join(s.home, 'mcp.json')), 'nothing written for invalid input');
  ok(!fs.existsSync(path.join(s.project, '.zot')), 'no project folder created');
  // commands with quotes and spaces
  const cmds = [
    ['q1', '"C:\\Program Files\\nodejs\\node.exe" "C:\\my tools\\server.js" --root "C:\\Users\\Jo Doe\\My Docs" --flag', { command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\my tools\\server.js', '--root', 'C:\\Users\\Jo Doe\\My Docs', '--flag'] }],
    ['q2', "npx -y 'pkg with space' --say \"it's fine\" --empty \"\" tail", { command: 'npx', args: ['-y', 'pkg with space', '--say', "it's fine", '--empty', '', 'tail'] }],
    ['q3', '  uvx    tool\t--a=b   ', { command: 'uvx', args: ['tool', '--a=b'] }],
    ['q4', 'node -e "console.log(\\"hi\\")" $HOME %PATH% `x` a;b a&&b a|b >out', { command: 'node', args: ['-e', 'console.log("hi")', '$HOME', '%PATH%', '`x`', 'a;b', 'a&&b', 'a|b', '>out'] }],
    ['q5', 'single', { command: 'single' }],
    ['q6', 'C:\\path\\with\\backslashes\\srv.exe \\\\server\\share\\x', { command: 'C:\\path\\with\\backslashes\\srv.exe', args: ['\\\\server\\share\\x'] }],
  ];
  for (const [name, command, want] of cmds) { const r = await call('mcpAdd', { ...base, name, command }, s.o); ok(r.ok, `${name}: ${r.error}`); eq(readJ(path.join(s.home, 'mcp.json')).mcpServers[name], want, `${name}: one program plus arguments, nothing run through a shell`); }
  // URL servers
  ok((await call('mcpAdd', { scope: 'user', name: 'docs', transport: 'http', url: '  https://example.com/mcp?x=1  ', tokenEnvVar: 'DOCS_TOKEN', exposure: 'direct' }, s.o)).ok);
  eq(readJ(path.join(s.home, 'mcp.json')).mcpServers.docs, { url: 'https://example.com/mcp?x=1', headers: { Authorization: 'Bearer ${DOCS_TOKEN}' }, exposure: 'direct' }, 'http entry: trimmed url, token as a ${NAME} reference');
  ok((await call('mcpAdd', { scope: 'user', name: 'old', transport: 'sse', url: 'http://127.0.0.1:9/sse', exposure: 'hidden' }, s.o)).ok);
  eq(readJ(path.join(s.home, 'mcp.json')).mcpServers.old, { url: 'http://127.0.0.1:9/sse', transport: 'sse', exposure: 'hidden' }, 'sse entry');
  ok((await call('mcpAdd', { scope: 'user', name: 'idn', transport: 'http', url: 'https://bücher.example/mcp' }, s.o)).ok, 'an international host name is accepted');
  // duplicates, exact and normalised, in the same and in the other file
  for (const [nm, scope, re] of [['docs', 'user', /already exists/], ['DOCS', 'user', null], ['q-1', 'user', null], ['q_1', 'user', /collides with the existing server q-1/], ['docs', 'project', /already exists/], ['q_1', 'project', /collides/]]) {
    const r = await call('mcpAdd', { scope, cwd: s.project, name: nm, transport: 'stdio', command: 'x' }, s.o);
    if (re) ok(r.ok === false && re.test(r.error), `${nm}/${scope}: ${r.error}`); else ok(r.ok, `${nm}/${scope} is a different name: ${r.error}`);
  }
  // project scope goes to the project file, user scope to the user file
  ok((await call('mcpAdd', { scope: 'project', cwd: s.project, name: 'proj-one', transport: 'stdio', command: 'p' }, s.o)).ok);
  eq(readJ(path.join(s.project, '.zot', 'mcp.json')), { mcpServers: { 'proj-one': { command: 'p' } } }, 'project file');
  ok(!('proj-one' in readJ(path.join(s.home, 'mcp.json')).mcpServers), 'not in the user file');
  ok(!JSON.stringify(readJ(path.join(s.home, 'mcp.json'))).includes('ZZSECRETZZ'), 'a pasted token never reached the file');
  eq(s.audits.filter(a => a.action === 'mcp.add').length, 12, 'every successful add is audited (6 commands, 3 URLs, DOCS, q-1, proj-one)');
});

await test('mcp: 25 servers, merge rules, enable/exposure/remove go to the right file', async () => {
  const s = sandbox();
  const user = {}; const proj = {};
  for (let i = 0; i < 20; i++) user[`srv-${String(i).padStart(2, '0')}`] = i % 3 === 0 ? { url: `https://m${i}.example/mcp` } : i % 3 === 1 ? { command: 'npx', args: [`s${i}`] } : { url: `https://s${i}.example/sse`, transport: 'sse' };
  user.shared = { command: 'user-cmd', env: { K: `${SECRET}` }, exposure: 'direct', enabled: false };
  user.partial = { url: 'https://p.example/mcp', exposure: 'direct', custom: 1 };
  proj.shared = { command: 'proj-cmd' };
  proj.partial = { enabled: false };
  proj['only-proj'] = { type: 'http', url: 'http://localhost:1/mcp' };
  proj.orphan = { enabled: false };
  proj['typed-stdio'] = { type: 'stdio', command: 'x' };
  const uf = path.join(s.home, 'mcp.json'), pf = path.join(s.project, '.zot', 'mcp.json');
  writeJson(uf, { mcpServers: user }); writeJson(pf, { mcpServers: proj });
  let m = await call('mcp', { cwd: s.project }, s.o);
  eq(m.servers.length, 25, '25 servers');
  const get = (nm) => m.servers.find(x => x.name === nm);
  eq(m.servers.map(x => x.name), [...m.servers.map(x => x.name)].sort(), 'sorted by name');
  eq([get('shared').scope, get('shared').override, get('shared').command, get('shared').enabled, get('shared').exposure, get('shared').envNames], ['project', 'replace', 'proj-cmd', true, 'deferred', []], 'a project entry with its own command replaces the user entry completely');
  eq([get('partial').scope, get('partial').override, get('partial').url, get('partial').enabled, get('partial').exposure, get('partial').editScope], ['user', 'partial', 'https://p.example/mcp', false, 'direct', 'project'], 'a project entry without a definition only adjusts enabled/exposure');
  eq([get('only-proj').scope, get('only-proj').transport, get('typed-stdio').transport, get('srv-02').transport, get('srv-00').transport, get('srv-01').transport], ['project', 'http', 'stdio', 'sse', 'http', 'stdio'], 'every transport is recognised');
  ok(/neither a command nor a URL/.test(get('orphan').problem), 'a project adjustment without a user server is flagged');
  // without the project the user view is unchanged
  const mu = await call('mcp', {}, s.o);
  eq([mu.servers.length, mu.servers.find(x => x.name === 'shared').command, mu.servers.find(x => x.name === 'partial').enabled], [22, 'user-cmd', true], 'without a project only the user file counts');
  const u0 = raw(uf), p0 = raw(pf);
  // enabling the adjusted server writes an explicit value into the PROJECT file
  ok((await call('mcpSet', { scope: get('partial').editScope, cwd: s.project, name: 'partial', enabled: true }, s.o)).ok);
  eq(readJ(pf).mcpServers.partial, { enabled: true }, 'explicit enabled: true in the project file');
  eq(raw(uf), u0, 'the user file is untouched');
  ok((await call('mcpSet', { scope: 'project', cwd: s.project, name: 'partial', exposure: 'deferred' }, s.o)).ok);
  eq(readJ(pf).mcpServers.partial, { enabled: true, exposure: 'deferred' }, 'explicit exposure: deferred, so the direct user setting is not inherited');
  m = await call('mcp', { cwd: s.project }, s.o);
  eq([get('partial').enabled, get('partial').exposure], [true, 'deferred'], 'effective values');
  // a user server changed for the project only: a new partial override appears in the project file
  ok((await call('mcpSet', { scope: 'project', cwd: s.project, name: 'srv-01', enabled: false }, s.o)).ok);
  eq(readJ(pf).mcpServers['srv-01'], { enabled: false }, 'new partial override');
  eq(raw(uf), u0, 'the user file is still untouched');
  // a server that exists nowhere cannot be created by a set
  eq((await call('mcpSet', { scope: 'project', cwd: s.project, name: 'ghost', enabled: false }, s.o)).ok, false, 'unknown server refused for the project');
  eq((await call('mcpSet', { scope: 'user', name: 'ghost', enabled: false }, s.o)).ok, false, 'unknown server refused for the user');
  // user-scope changes
  ok((await call('mcpSet', { scope: 'user', name: 'srv-00', enabled: false, exposure: 'hidden' }, s.o)).ok);
  eq(readJ(uf).mcpServers['srv-00'], { url: 'https://m0.example/mcp', enabled: false, exposure: 'hidden' }, 'both fields in one call');
  // remove: the replacing project entry goes, the user entry is back
  const p1 = raw(uf);
  ok((await call('mcpRemove', { scope: 'project', cwd: s.project, name: 'shared' }, s.o)).ok);
  eq(raw(uf), p1, 'user file untouched by a project remove');
  m = await call('mcp', { cwd: s.project }, s.o);
  eq([get('shared').scope, get('shared').command, get('shared').enabled], ['user', 'user-cmd', false], 'the user server shows again, with its own settings');
  ok((await call('mcpRemove', { scope: 'user', name: 'srv-19' }, s.o)).ok);
  ok(!('srv-19' in readJ(uf).mcpServers) && 'srv-18' in readJ(uf).mcpServers, 'only that server removed');
  eq((await call('mcpRemove', { scope: 'user', name: 'srv-19' }, s.o)).ok, false, 'removing twice is an error, not a silent success');
  eq((await call('mcpRemove', { scope: 'project', cwd: s.project, name: 'srv-18' }, s.o)).ok, false, 'a user server cannot be removed through the project scope');
  // the project file's backup is kept in ZOT_HOME\studio-backups, never inside the project (Commit stages everything there)
  const bk = fs.existsSync(path.join(s.home, 'studio-backups')) ? fs.readdirSync(path.join(s.home, 'studio-backups')).filter(f => f.endsWith('-mcp.json.studio-bak')) : [];
  ok(raw(pf) !== p0 && !fs.existsSync(`${pf}.studio-bak`) && bk.length === 1 && raw(path.join(s.home, 'studio-backups', bk[0])) === p0, 'the project file got its one backup, outside the project');
});

// b4 second tester: a backup copy of a project file next to it was staged by `git add -A` (Studio's Commit) although
// the person had put .zot/mcp.json into .gitignore, so a token in its headers would have been committed.
await test('backups of project files never land in the project (git add -A stages nothing new, no token)', async () => {
  const { execFileSync } = await import('node:child_process');
  const s = sandbox();
  const P = s.project;
  const git = (...a) => execFileSync('git', a, { cwd: P, windowsHide: true, encoding: 'utf8', timeout: 10000, env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(s.root, 'nogit'), GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q');
  write(path.join(P, '.gitignore'), '.zot/mcp.json\n');
  writeJson(path.join(P, '.zot', 'mcp.json'), { mcpServers: { db: { url: 'https://db.example/mcp', headers: { Authorization: `Bearer ${SECRET}` } } } });
  write(path.join(P, 'AGENTS.md'), '# rules\n');
  write(path.join(path.dirname(P), 'AGENTS.md'), '# parent\n');
  ok((await call('mcpSet', { scope: 'project', cwd: P, name: 'db', enabled: false }, s.o)).ok, 'mcpSet');
  ok((await call('mcpAdd', { scope: 'project', cwd: P, name: 'two', transport: 'stdio', command: 'node x.js' }, s.o)).ok, 'mcpAdd');
  ok((await call('mcpRemove', { scope: 'project', cwd: P, name: 'two' }, s.o)).ok, 'mcpRemove');
  ok((await call('writeText', { path: path.join(P, 'AGENTS.md'), cwd: P, text: '# rules v2\n' }, s.o)).ok, 'project AGENTS.md');
  ok((await call('writeText', { path: path.join(path.dirname(P), 'AGENTS.md'), cwd: P, text: '# parent v2\n' }, s.o)).ok, 'parent AGENTS.md');
  eq(tree(P).filter(f => !f.startsWith('.git/')), ['.gitignore', '.zot/mcp.json', 'AGENTS.md'], 'the project holds only its own files');
  eq(fs.readdirSync(path.dirname(P)).sort(), ['AGENTS.md', 'proj'], 'nothing next to the parent AGENTS.md either');
  git('add', '-A');
  const staged = git('diff', '--cached', '--name-only').trim().split(/\r?\n/).filter(Boolean).sort();
  eq(staged, ['.gitignore', 'AGENTS.md'], 'git add -A stages only the person\'s files');
  ok(staged.every(f => !fs.readFileSync(path.join(P, f)).includes('ZZSECRETZZ')), 'no staged file holds the token');
  const bk = fs.readdirSync(path.join(s.home, 'studio-backups')).sort();
  eq(bk.length, 3, 'one backup each, kept in ZOT_HOME\\studio-backups');
  ok(bk.some(f => /-mcp\.json\.studio-bak$/.test(f) && raw(path.join(s.home, 'studio-backups', f)).includes('Bearer')), 'the mcp.json backup is the original file');
  // the global files keep their backup next to them, inside ZOT_HOME, as before
  write(path.join(s.home, 'AGENTS.md'), '# g\n');
  ok((await call('writeText', { path: path.join(s.home, 'AGENTS.md'), text: '# g2\n' }, s.o)).ok);
  eq(raw(path.join(s.home, 'AGENTS.md.studio-bak')), '# g\n', 'global AGENTS.md backup unchanged');
});

/* ====================================================================== AGENTS.md */
await test('rules: path allow-list (UNC, devices, streams, short names, case, traversal): all refused', async () => {
  const s = sandbox();
  const P = s.project;
  write(path.join(s.home, 'AGENTS.md'), '# global\n');
  write(path.join(P, 'AGENTS.md'), '# project\n');
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { api_key: `${SECRET}-allow` } });
  write(path.join(P, 'other.md'), 'other');
  const drive = P.slice(0, 2);
  const noDrive = P.slice(2);
  const refused = [
    path.join(s.home, 'auth.json'), path.join(s.home, 'AUTH.JSON'), path.join(s.home, 'Auth.Json'), path.join(s.home, 'mcp-auth.json'), path.join(s.home, 'config.json'),
    `${P}\\..\\..\\zothome\\auth.json`, `${P}\\AGENTS.md\\..\\..\\..\\zothome\\auth.json`, `${P}/../../zothome/auth.json`, path.join(P, '..', '..', '..', '..', '..', '..', 'Windows', 'win.ini'),
    // UNC and device namespaces (localhost only: nothing here goes to the network)
    `\\\\127.0.0.1\\${drive[0]}$${noDrive}\\AGENTS.md`, `\\\\localhost\\${drive[0]}$${s.home.slice(2)}\\auth.json`, `\\\\?\\${P}\\AGENTS.md`, `\\\\?\\${s.home}\\auth.json`, `\\\\.\\${P}\\AGENTS.md`, `\\\\?\\UNC\\127.0.0.1\\${drive[0]}$${noDrive}\\AGENTS.md`, `\\\\.\\pipe\\AGENTS.md`, `\\\\.\\PhysicalDrive0`,
    // device names
    'CON', 'NUL', 'PRN', 'AUX', 'COM1', 'LPT1', path.join(P, 'CON'), path.join(P, 'NUL'), path.join(P, 'CON.md'), path.join(P, 'AGENTS.md', 'CON'), path.join(s.home, 'NUL'), `${drive}\\CON`, 'CONIN$', 'CONOUT$',
    // alternate data streams and trailing junk Windows strips
    `${path.join(P, 'AGENTS.md')}:evil`, `${path.join(P, 'AGENTS.md')}::$DATA`, `${path.join(P, 'AGENTS.md')}:evil:$DATA`, `${path.join(s.home, 'auth.json')}::$DATA`, `${path.join(P, 'other.md')}:AGENTS.md`,
    `${path.join(s.home, 'auth.json')}.`, `${path.join(s.home, 'auth.json')} `, `${path.join(s.home, 'auth.json')}...`,
    // other files, other folders
    path.join(P, 'other.md'), path.join(P, 'AGENTS.md.bak'), path.join(P, 'AGENTS.md.studio-bak'), path.join(P, 'sub', 'AGENTS.md'), path.join(s.userData, 'AGENTS.md'), path.join(s.userHome, 'AGENTS.md'), path.join(P, 'AGENTS.txt'), path.join(P, 'XAGENTS.md'), path.join(P, 'AGENTS.mdx'),
    // relative, drive-relative, odd types
    'AGENTS.md', '.\\AGENTS.md', '..\\AGENTS.md', `${drive}AGENTS.md`, `${drive}zothome\\auth.json`, '/AGENTS.md', '\\AGENTS.md', '', ' ', null, undefined, 7, {}, [], ['x'], `${path.join(P, 'AGENTS.md')}\u0000`, `file:///${P.replace(/\\/g, '/')}/AGENTS.md`,
  ];
  // 8.3 short names of the real folders, when this drive has them
  const short = (p) => { try { return require('child_process').execFileSync('cmd.exe', ['/d', '/c', 'for %I in (.) do @echo %~sI'], { cwd: p, encoding: 'utf8', windowsHide: true }).trim(); } catch { return ''; } };
  const shortHome = process.platform === 'win32' ? short(s.home) : '';
  const shortProj = process.platform === 'win32' ? short(P) : '';
  let shortTested = 0;
  if (shortHome && shortHome.toLowerCase() !== s.home.toLowerCase()) { refused.push(path.join(shortHome, 'auth.json'), path.join(shortHome, 'AUTH~1.JSO')); shortTested++; }
  for (const nm of ['AGENTS~1.MD', 'AUTH~1.JSO', 'AGENTS~1.STU']) refused.push(path.join(P, nm), path.join(s.home, nm));
  const before = tree(s.root).map(f => [f, sha(path.join(s.root, f))]);
  for (const p of refused) {
    const a = await call('readText', { path: p, cwd: P }, s.o);
    ok(a.ok === false && !('text' in a), `readText must refuse ${JSON.stringify(p)}`);
    const b = await call('writeText', { path: p, cwd: P, text: 'pwned' }, s.o);
    ok(b.ok === false, `writeText must refuse ${JSON.stringify(p)}`);
  }
  eq(tree(s.root).map(f => [f, sha(path.join(s.root, f))]), before, 'no file was created or changed by any refused call');
  // the same file under another spelling is the same file, not a way around the list
  const up = await call('readText', { path: path.join(P, 'agents.MD').toUpperCase(), cwd: P.toLowerCase() }, s.o);
  eq([up.ok, up.text], [true, '# project\n'], 'another case of the allowed path reads the allowed file');
  const fwd = await call('readText', { path: P.replace(/\\/g, '/') + '/AGENTS.md', cwd: P }, s.o);
  eq([fwd.ok, fwd.text], [true, '# project\n'], 'forward slashes are the same path');
  if (shortProj && shortProj.toLowerCase() !== P.toLowerCase()) {
    const sp = await call('readText', { path: path.join(shortProj, 'AGENTS.md'), cwd: P }, s.o);
    eq(sp.ok, false, 'the short (8.3) spelling of the project folder is not on the list');
    shortTested++;
  }
  print(`   8.3 short names available on this drive: ${shortTested ? 'yes' : 'no (the made-up ~1 names were still tried)'}`);
  // a cwd that is not a real project folder never widens the list
  for (const cwd of ['relative', '', null, 7, '\\\\.\\C:\\', '\\\\?\\C:\\', `${P}\u0000`]) eq((await call('instructions', { cwd }, s.o)).files.map(f => f.scope), ['global'], `cwd ${JSON.stringify(cwd)} is ignored`);
  // cwd = the zot folder: its AGENTS.md is listed once, and auth.json next to it is still off limits
  const z = await call('instructions', { cwd: s.home }, s.o);
  eq(z.files.filter(f => f.path.toLowerCase() === path.join(s.home, 'AGENTS.md').toLowerCase()).length, 1, 'no duplicate row');
  eq((await call('readText', { path: path.join(s.home, 'auth.json'), cwd: s.home }, s.o)).ok, false, 'auth.json refused with cwd = zot folder');
});

await test('rules: links named AGENTS.md', async () => {
  const s = sandbox();
  writeJson(path.join(s.home, 'auth.json'), { openai: { api_key: `${SECRET}-link` } });
  write(path.join(s.root, 'outside', 'secret.txt'), `outside ${SECRET}`);
  write(path.join(s.root, 'outside', 'AGENTS.md'), '# another project\n');
  let fileLinks = false;
  try { fs.symlinkSync(path.join(s.home, 'auth.json'), path.join(s.project, 'AGENTS.md'), 'file'); fileLinks = true; } catch { /* needs developer mode or admin */ }
  if (fileLinks) {
    eq((await call('readText', { path: path.join(s.project, 'AGENTS.md'), cwd: s.project }, s.o)).ok, false, 'a link to auth.json is not read');
    eq((await call('writeText', { path: path.join(s.project, 'AGENTS.md'), cwd: s.project, text: 'x' }, s.o)).ok, false, 'a link to auth.json is not written');
    eq(readJ(path.join(s.home, 'auth.json')).openai.api_key, `${SECRET}-link`, 'target untouched');
    fs.unlinkSync(path.join(s.project, 'AGENTS.md'));
    fs.symlinkSync(path.join(s.root, 'outside', 'secret.txt'), path.join(s.project, 'AGENTS.md'), 'file');
    eq((await call('readText', { path: path.join(s.project, 'AGENTS.md'), cwd: s.project }, s.o)).ok, false, 'a link to any other file outside is not read');
    fs.unlinkSync(path.join(s.project, 'AGENTS.md'));
  }
  print(`   file symlinks can be created on this machine: ${fileLinks ? 'yes' : 'NO (those cases were not run; hard links and junctions below were)'}`);
  // a hard link needs no privilege: an AGENTS.md that IS auth.json (same file, two names)
  let hard = false;
  try { fs.linkSync(path.join(s.home, 'auth.json'), path.join(s.project, 'AGENTS.md')); hard = true; } catch { /* other volume */ }
  if (hard) {
    const r = await call('readText', { path: path.join(s.project, 'AGENTS.md'), cwd: s.project }, s.o);
    ok(r.ok === false && /hard link/.test(r.error) && !('text' in r), 'an AGENTS.md that is a hard link to auth.json is not read');
    eq((await call('writeText', { path: path.join(s.project, 'AGENTS.md'), cwd: s.project, text: 'x' }, s.o)).ok, false, 'and not written');
    eq(readJ(path.join(s.home, 'auth.json')).openai.api_key, `${SECRET}-link`, 'auth.json untouched');
    fs.unlinkSync(path.join(s.project, 'AGENTS.md'));
  }
  print(`   hard links can be created here: ${hard ? 'yes (tested)' : 'no'}`);
  // a folder junction as the project: files are reached through it, nothing above it
  const jdir = path.join(s.root, 'junction-proj');
  let junction = false;
  try { fs.symlinkSync(path.join(s.root, 'outside'), jdir, 'junction'); junction = true; } catch { /* no junctions */ }
  if (junction) {
    const r = await call('readText', { path: path.join(jdir, 'AGENTS.md'), cwd: jdir }, s.o);
    eq([r.ok, r.text], [true, '# another project\n'], 'a project folder that is a junction works');
    eq((await call('readText', { path: path.join(jdir, 'secret.txt'), cwd: jdir }, s.o)).ok, false, 'but only its AGENTS.md');
  }
  ok(junction || process.platform !== 'win32', 'junctions are available on Windows');
});

await test('rules: 400 KB limit, read-only file, conflict, encodings, line endings', async () => {
  const s = sandbox();
  const P = s.project;
  const f = path.join(P, 'AGENTS.md');
  const LIMIT = 400 * 1024;
  // exactly at the limit is fine, one byte over is not (bytes, not characters)
  let r = await call('writeText', { path: f, cwd: P, text: 'x'.repeat(LIMIT) }, s.o);
  ok(r.ok && r.bytes === LIMIT, `exactly 400 KB is saved (${r.error})`);
  r = await call('writeText', { path: f, cwd: P, text: 'x'.repeat(LIMIT + 1) }, s.o);
  ok(r.ok === false && /400 KB/.test(r.error), 'one byte more is refused');
  r = await call('writeText', { path: f, cwd: P, text: 'é'.repeat(LIMIT / 2 + 1) }, s.o);
  ok(r.ok === false && /400 KB/.test(r.error), 'the limit counts bytes: 200 KB + 1 of two-byte characters is refused');
  eq(fs.statSync(f).size, LIMIT, 'the file on disk is still the 400 KB one');
  eq((await call('readText', { path: f, cwd: P }, s.o)).ok, true, 'a file of exactly 400 KB opens');
  fs.writeFileSync(f, 'y'.repeat(LIMIT + 1));
  r = await call('readText', { path: f, cwd: P }, s.o);
  ok(r.ok === false && /larger than 400 KB/.test(r.error) && !('text' in r), 'a larger file is not opened (and not loaded into the window)');
  const big = await call('instructions', { cwd: P }, s.o);
  eq(big.files.find(x => x.scope === 'project').bytes, LIMIT + 1, 'but it is listed with its size');
  // read-only
  fs.writeFileSync(f, '# read only\n');
  fs.chmodSync(f, 0o444);
  eq((await call('instructions', { cwd: P }, s.o)).files.find(x => x.scope === 'project').readOnly, true, 'the list says the file is read-only');
  const ro = await call('readText', { path: f, cwd: P }, s.o);
  eq([ro.ok, ro.text, ro.readOnly], [true, '# read only\n', true], 'a read-only file can be read');
  r = await call('writeText', { path: f, cwd: P, text: '# changed\n', baseMtime: ro.mtime }, s.o);
  ok(r.ok === false && /read-only/.test(r.error), `saving a read-only file fails with a reason a person understands: ${r.error}`);
  eq(raw(f), '# read only\n', 'the read-only file is unchanged');
  ok(!fs.readdirSync(P).some(x => /\.tmp-/.test(x)), 'no temp file left next to it');
  // the leftover backup must not stay read-only and block later saves
  fs.chmodSync(f, 0o666);
  r = await call('writeText', { path: f, cwd: P, text: '# now writable\n' }, s.o);
  ok(r.ok, `after the read-only flag is removed, saving works: ${r.error}`);
  r = await call('writeText', { path: f, cwd: P, text: '# and again\n' }, s.o);
  ok(r.ok, `and again: ${r.error}`);
  eq(raw(f), '# and again\n', 'saved');
  // conflict: changed on disk since it was opened
  const open = await call('readText', { path: f, cwd: P }, s.o);
  await sleep(30);
  fs.writeFileSync(f, '# edited in another editor\n');
  r = await call('writeText', { path: f, cwd: P, text: '# mine\n', baseMtime: open.mtime }, s.o);
  eq([r.ok, r.conflict], [false, true], 'a file changed elsewhere is not overwritten');
  eq(raw(f), '# edited in another editor\n', 'the other edit is intact');
  r = await call('writeText', { path: f, cwd: P, text: '# mine\n' }, s.o);
  ok(r.ok, 'an explicit overwrite (no time stamp) is possible');
  // conflict: the file did not exist when the editor opened, and exists now
  const g = path.join(s.home, 'AGENTS.md');
  const fresh = await call('readText', { path: g }, s.o);
  eq([fresh.ok, fresh.exists, fresh.mtime], [true, false, null], 'a missing file opens empty');
  fs.writeFileSync(g, '# created by zot meanwhile\n');
  r = await call('writeText', { path: g, text: '# mine\n', baseMtime: null }, s.o);
  eq([r.ok, r.conflict], [false, true], 'a file created meanwhile is not overwritten');
  eq(raw(g), '# created by zot meanwhile\n', 'intact');
  // deleted meanwhile: saving recreates it
  const o2 = await call('readText', { path: g }, s.o);
  fs.unlinkSync(g);
  r = await call('writeText', { path: g, text: '# back\n', baseMtime: o2.mtime }, s.o);
  ok(r.ok && raw(g) === '# back\n', 'a file deleted meanwhile is written again');
  // encodings
  fs.writeFileSync(f, Buffer.concat([Buffer.from('# caf'), Buffer.from([0xe9]), Buffer.from(' latin-1\n')]));
  r = await call('readText', { path: f, cwd: P }, s.o);
  ok(r.ok === false && r.notText === true && /UTF-8/.test(r.error), 'a file that is not UTF-8 is not opened for editing (saving would damage it)');
  fs.writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# sixteen\n', 'utf16le')]));
  eq((await call('readText', { path: f, cwd: P }, s.o)).ok, false, 'UTF-16 is not opened either');
  fs.writeFileSync(f, '\uFEFF# bom ünï 🚀\r\nline two\r\n');
  r = await call('readText', { path: f, cwd: P }, s.o);
  eq([r.ok, r.text], [true, '# bom ünï 🚀\r\nline two\r\n'], 'UTF-8 with a BOM and CRLF reads exactly, without the BOM');
  r = await call('writeText', { path: f, cwd: P, text: '# crlf kept\r\nline\r\n' }, s.o);
  ok(r.ok && raw(f) === '# crlf kept\r\nline\r\n', 'text is written byte for byte, CRLF included');
  eq((await call('writeText', { path: f, cwd: P, text: 'nul\u0000inside' }, s.o)).ok, false, 'NUL characters are refused');
  r = await call('writeText', { path: f, cwd: P, text: '' }, s.o);
  ok(r.ok && fs.statSync(f).size === 0, 'an empty text can be saved (zot then skips the file)');
  eq(s.audits.filter(a => a.action === 'rules.write').every(a => typeof a.detail.path === 'string' && !('text' in a.detail)), true, 'saves are audited with the path only');
});

await test('rules: the list for global, ancestors and project (first of AGENTS.md / AGENTS.MD)', async () => {
  const s = sandbox();
  const deep = path.join(s.project, 'a', 'b');
  fs.mkdirSync(deep, { recursive: true });
  write(path.join(s.home, 'AGENTS.md'), 'g');
  write(path.join(s.project, 'AGENTS.md'), 'p-level');
  write(path.join(s.project, 'a', 'AGENTS.md'), '');
  const r = await call('instructions', { cwd: deep }, s.o);
  eq(r.files.map(f => [f.scope, path.relative(s.root, f.path).replace(/\\/g, '/'), f.exists, f.bytes]), [['global', 'zothome/AGENTS.md', true, 1], ['ancestor', 'work/proj/AGENTS.md', true, 7], ['ancestor', 'work/proj/a/AGENTS.md', true, 0], ['project', 'work/proj/a/b/AGENTS.md', false, 0]], 'global, then existing ancestors from the root down, then the project');
  ok(r.files.every(f => typeof f.writable === 'boolean' && typeof f.readOnly === 'boolean'), 'shape');
  // an ancestor that does not exist cannot be created through Studio
  eq((await call('writeText', { path: path.join(s.root, 'work', 'AGENTS.md'), cwd: deep, text: 'x' }, s.o)).ok, false, 'no new files in folders above the project');
  ok(!fs.existsSync(path.join(s.root, 'work', 'AGENTS.md')), 'not created');
});

/* ====================================================================== skills */
await test('skills: awkward folders and files never break discovery', async () => {
  const s = sandbox();
  const gz = path.join(s.home, 'skills');
  write(path.join(s.project, '.agents', 'skills'), 'a file where a folder should be');
  write(path.join(s.userHome, '.claude'), 'a file where .claude should be');
  write(path.join(gz, 'good', 'SKILL.md'), '---\nname: good\ndescription: Works.\n---\nbody\n');
  write(path.join(gz, 'no-front', 'SKILL.md'), '# heading only\n');
  write(path.join(gz, 'unclosed', 'SKILL.md'), '---\nname: unclosed\ndescription: never closed\n');
  write(path.join(gz, 'empty', 'SKILL.md'), '');
  write(path.join(gz, 'tabs', 'SKILL.md'), '---\nname:\ttabbed\ndescription:\t"quoted: with colon"   # comment\n---\n');
  write(path.join(gz, 'weird-yaml', 'SKILL.md'), '---\n: nokey\nnot yaml at all {{{\ndescription: |\n  line one\n\n  line two\n   - not a list\nallowed-tools:\n  - read\n  - bash\n---\n');
  fs.mkdirSync(path.join(gz, 'latin1'), { recursive: true });
  fs.writeFileSync(path.join(gz, 'latin1', 'SKILL.md'), Buffer.concat([Buffer.from('---\nname: latin1\ndescription: caf'), Buffer.from([0xe9, 0xff, 0xfe, 0x00]), Buffer.from(' x\n---\n'), Buffer.from([0xc3, 0x28])]));
  fs.mkdirSync(path.join(gz, 'binary'), { recursive: true });
  fs.writeFileSync(path.join(gz, 'binary', 'SKILL.md'), crypto.randomBytes(4096));
  fs.mkdirSync(path.join(gz, 'skill-md-is-a-folder', 'SKILL.md'), { recursive: true });
  write(path.join(gz, 'lower', 'skill.md'), '---\nname: lower\ndescription: wrong case of the file name\n---\n');
  write(path.join(gz, 'huge', 'SKILL.md'), `---\nname: huge\ndescription: big body\n---\n${'x'.repeat(300 * 1024)}`);
  write(path.join(gz, 'SKILL.md'), '---\nname: root-skill\ndescription: Sits directly in the skills folder.\n---\n');
  try { fs.symlinkSync(gz, path.join(gz, 'loop'), 'junction'); fs.symlinkSync(path.join(s.root, 'nowhere'), path.join(gz, 'dangling'), 'junction'); fs.mkdirSync(path.join(gz, 'a', 'b'), { recursive: true }); fs.symlinkSync(path.join(gz, 'a'), path.join(gz, 'a', 'b', 'up'), 'junction'); } catch { /* links unavailable */ }
  const t0 = Date.now();
  const r = await call('skills', { cwd: s.project }, s.o);
  ok(r.ok, r.error);
  ok(Date.now() - t0 < 5000, `discovery with loops finished in ${Date.now() - t0} ms`);
  const names = r.skills.map(k => k.name).sort();
  // skills.md: only files named exactly SKILL.md are read, so skill.md in the folder "lower" is not a skill
  eq(names, ['binary', 'empty', 'good', 'huge', 'latin1', 'no-front', 'root-skill', 'tabbed', 'unclosed', 'weird-yaml'].sort(), 'every SKILL.md is listed exactly once; skill.md, loops and broken links are skipped');
  const get = (nm) => r.skills.find(k => k.name === nm);
  eq([get('good').valid, get('no-front').valid, get('unclosed').valid, get('empty').valid, get('binary').valid], [true, false, false, false, false], 'files without a usable description are marked');
  eq(get('tabbed').description, 'quoted: with colon', 'quotes and comments in the header');
  eq(get('weird-yaml').description, 'line one line two - not a list', 'a block description is joined into one line');
  ok(typeof get('latin1').description === 'string' && get('latin1').description.startsWith('caf'), 'a non-UTF-8 header is read as far as possible');
  ok(r.skills.every(k => typeof k.name === 'string' && typeof k.description === 'string' && typeof k.path === 'string' && typeof k.enabled === 'boolean'), 'shape');
  // reading
  const h = await call('readSkill', { path: get('huge').path, cwd: s.project }, s.o);
  ok(h.ok && h.truncated === true && h.text.length === 200 * 1024 && h.bytes > 300 * 1024, 'a big file is cut at 200 KB and says so');
  const b = await call('readSkill', { path: get('binary').path, cwd: s.project }, s.o);
  ok(b.ok && typeof b.text === 'string', 'a binary file comes back as (garbled) text, never as an error that breaks the sheet');
  eq((await call('readSkill', { path: path.join(gz, 'skill-md-is-a-folder', 'SKILL.md'), cwd: s.project }, s.o)).ok, false, 'a folder named SKILL.md is not a skill');
  eq((await call('readSkill', { path: path.join(s.home, 'auth.json'), cwd: s.project }, s.o)).ok, false, 'only discovered skills can be read');
  // the skill directly in the skills folder is excluded as a file, its neighbours stay on
  ok((await call('setSkillEnabled', { path: get('root-skill').path, enabled: false, cwd: s.project }, s.o)).ok);
  eq(readJ(path.join(s.home, 'config.json')).skill_exclude, [get('root-skill').path], 'excluded by file path, not by the whole skills folder');
  const r2 = await call('skills', { cwd: s.project }, s.o);
  eq(r2.skills.filter(k => !k.enabled).map(k => k.name), ['root-skill'], 'only that one is off');
});

await test('skills: 60 skills, duplicates in documented order, exclude round trip', async () => {
  const s = sandbox();
  const roots = [path.join(s.project, '.zot', 'skills'), path.join(s.home, 'skills'), path.join(s.project, '.claude', 'skills'), path.join(s.userHome, '.claude', 'skills'), path.join(s.project, '.agents', 'skills'), path.join(s.userHome, '.agents', 'skills')];
  const tags = ['project/zot', 'global/zot', 'project/claude', 'global/claude', 'project/agents', 'global/agents'];
  roots.forEach((r, i) => write(path.join(r, 'dupe', 'SKILL.md'), `---\nname: dupe\ndescription: from ${tags[i]}\n---\n`));
  for (let i = 0; i < 54; i++) write(path.join(roots[i % 6], `s${String(i).padStart(2, '0')}`, 'SKILL.md'), `---\nname: s${String(i).padStart(2, '0')}\ndescription: skill ${i}\n---\n`);
  const cf = path.join(s.home, 'config.json');
  writeJson(cf, { theme: 'dark', skill_exclude: ['~/not/there', 'relative/x'] });
  let r = await call('skills', { cwd: s.project }, s.o);
  eq(r.skills.length, 60, '60 found');
  const d = r.skills.filter(k => k.name === 'dupe');
  eq(d.map(k => `${k.scope}/${k.flavour}`), tags, 'discovery order: project zot, global zot, project claude, global claude, project agents, global agents');
  eq(d.map(k => !!k.shadowedBy), [false, true, true, true, true, true], 'the first one wins, the other five are marked as overridden');
  ok(d.slice(1).every(k => k.shadowedBy === d[0].path), 'each says which file wins');
  // switching the winner off lets the next one win (documented: excluding lets a lower-priority copy win)
  ok((await call('setSkillEnabled', { path: d[0].path, enabled: false, cwd: s.project }, s.o)).ok);
  eq(readJ(cf), { theme: 'dark', skill_exclude: ['~/not/there', 'relative/x', d[0].dir] }, 'the skill folder is appended to skill_exclude, other entries and keys kept');
  r = await call('skills', { cwd: s.project }, s.o);
  const d2 = r.skills.filter(k => k.name === 'dupe');
  eq([d2[0].enabled, d2[0].excludedBy, !!d2[1].shadowedBy, d2[2].shadowedBy], [false, d[0].dir, false, d2[1].path], 'now the global zot copy wins');
  ok((await call('setSkillEnabled', { path: d[0].path, enabled: false, cwd: s.project }, s.o)).ok, 'switching off twice is fine');
  eq(readJ(cf).skill_exclude.length, 3, 'no duplicate entry');
  ok((await call('setSkillEnabled', { path: d[0].path, enabled: true, cwd: s.project }, s.o)).ok);
  eq(readJ(cf), { theme: 'dark', skill_exclude: ['~/not/there', 'relative/x'] }, 'switching on removes exactly that entry');
  // an entry written by hand with ~ and forward slashes is recognised and removed
  const gc = r.skills.find(k => k.name === 's03');
  writeJson(cf, { skill_exclude: ['~/.claude/skills/s03'] });
  r = await call('skills', { cwd: s.project }, s.o);
  eq(r.skills.find(k => k.name === 's03').enabled, false, '~/ entry excludes the skill');
  ok((await call('setSkillEnabled', { path: gc.path, enabled: true, cwd: s.project }, s.o)).ok);
  eq(readJ(cf).skill_exclude, [], 'and switching on removes the hand-written entry');
  // a folder-wide entry cannot be undone for one skill: clear message
  writeJson(cf, { skill_exclude: ['~/.claude/skills'] });
  const no = await call('setSkillEnabled', { path: gc.path, enabled: true, cwd: s.project }, s.o);
  ok(no.ok === false && /whole folder/.test(no.error), 'a folder-wide exclusion is explained instead of silently failing');
  eq(readJ(cf).skill_exclude, ['~/.claude/skills'], 'config untouched');
  // 10 toggles fired at once
  writeJson(cf, { skill_exclude: [] });
  const ten = r.skills.filter(k => /^s[0-9]+$/.test(k.name)).slice(0, 10);
  ok((await Promise.all(ten.map(k => call('setSkillEnabled', { path: k.path, enabled: false, cwd: s.project }, s.o)))).every(x => x.ok), 'ten parallel switches');
  eq(readJ(cf).skill_exclude.length, 10, 'all ten landed');
});

/* ====================================================================== data and backup */
await test('backup: 2000 session files, complete and identical, credentials never copied', async () => {
  const s = sandbox();
  const sess = path.join(s.home, 'sessions');
  for (let d = 0; d < 20; d++) { const dir = path.join(sess, `dir-${d}`); fs.mkdirSync(dir, { recursive: true }); for (let i = 0; i < 100; i++) fs.writeFileSync(path.join(dir, `chat-${i}.jsonl`), `{"type":"meta","n":${d * 100 + i}}\n{"type":"message","text":"${'x'.repeat(d + i)}"}\n`); }
  write(path.join(sess, 'dir-0', 'chat-0.jsonl.lock'), 'lock');
  write(path.join(sess, 'index.json'), '{"i":1}');
  write(path.join(sess, 'deep', 'a', 'b', 'c', 'd.jsonl'), 'deep');
  write(path.join(sess, 'ünï 🚀 name.jsonl'), 'unicode name');
  write(path.join(sess, 'empty.jsonl'), '');
  // credentials in every place a copy could pick them up
  writeJson(path.join(s.home, 'auth.json'), { a: SECRET }); writeJson(path.join(s.home, 'mcp-auth.json'), { a: SECRET });
  write(path.join(sess, 'auth.json'), SECRET); write(path.join(sess, 'dir-1', 'mcp-auth.json'), SECRET); write(path.join(sess, 'dir-1', 'AUTH.JSON.bak'), SECRET); write(path.join(sess, 'Auth.Json'), SECRET);
  writeJson(path.join(s.userData, 'auth.json'), { a: SECRET }); writeJson(path.join(s.userData, 'mcp-auth.json'), { a: SECRET }); write(path.join(s.userData, 'auth.json.studio-bak'), SECRET);
  writeJson(path.join(s.userData, 'studio-state.json'), { settings: { 'tools.blocked': ['bash'] }, projects: [1, 2] });
  writeJson(path.join(s.userData, 'other.json'), { keep: true });
  write(path.join(s.userData, 'audit.log'), '{"action":"x"}\n');
  write(path.join(s.userData, 'Cache', 'data.bin'), 'cache');
  const info = await call('dataInfo', {}, s.o);
  const diskFiles = tree(sess);
  const diskBytes = diskFiles.reduce((a, f) => a + fs.statSync(path.join(sess, f)).size, 0);
  eq([info.sessionCount, info.sessionBytes, info.sessionsTruncated], [diskFiles.filter(f => /\.jsonl$/i.test(f)).length, diskBytes, false], 'the numbers shown match the disk exactly');
  const t0 = Date.now();
  const b = await call('backupNow', {}, s.o);
  ok(b.ok, b.error);
  print(`   backup of ${b.files} files took ${Date.now() - t0} ms`);
  const want = diskFiles.filter(f => !/^(mcp-)?auth\.json/i.test(path.basename(f)));
  const got = tree(path.join(b.folder, 'sessions'));
  eq(got, want, 'the same list of files (minus credential files)');
  for (const f of want) if (sha(path.join(sess, f)) !== sha(path.join(b.folder, 'sessions', f))) throw new Error(`content differs: ${f}`);
  eq(tree(path.join(b.folder, 'studio')), ['other.json', 'studio-state.json'], "Studio's state files");
  eq(readJ(path.join(b.folder, 'studio', 'studio-state.json')), { settings: { 'tools.blocked': ['bash'] }, projects: [1, 2] }, 'state content');
  for (const f of tree(b.folder)) ok(!fs.readFileSync(path.join(b.folder, f)).includes('ZZSECRETZZ'), `marker found in the backup: ${f}`);
  ok(!tree(b.folder).some(f => /auth\.json/i.test(f)), 'no auth file under any spelling');
  // auth.json and Auth.Json are one file on Windows, so three credential files sit below sessions
  eq([b.files, b.failed, b.skipped], [want.length + 2, 0, tree(sess).filter(f => /^(mcp-)?auth\.json/i.test(path.basename(f))).length], 'counts: copied, failed, skipped');
  eq(readJ(path.join(b.folder, 'backup.json')).files, b.files, 'backup.json describes the backup');
  const i2 = await call('dataInfo', {}, s.o);
  eq([i2.backups.length, i2.backups[0].files, i2.backups[0].bytes], [1, b.files, b.bytes], 'the list shows it with its size');
  eq(s.audits.map(a => a.action), ['data.backup'], 'audited');
});

await test('backup: keeps the newest 10, never deletes anything else', async () => {
  const s = sandbox();
  write(path.join(s.home, 'sessions', 'a.jsonl'), 'a');
  const bdir = path.join(s.userData, 'backups');
  write(path.join(bdir, 'my-notes', 'keep.txt'), 'mine'); write(path.join(bdir, 'readme.txt'), 'mine');
  write(path.join(bdir, '2020-01-01T00-00-00-000Z.partial', 'x'), 'a crashed backup');
  write(path.join(bdir, '2020-01-01T00-00-00-000Zx', 'x'), 'looks similar');
  write(path.join(bdir, '2019-12-31T00-00-00-000Z'), 'a FILE with a backup name');
  const made = [];
  for (let i = 0; i < 13; i++) { const b = await call('backupNow', {}, s.o); ok(b.ok, b.error); made.push(path.basename(b.folder)); }
  eq(new Set(made).size, 13, 'thirteen distinct backups, even when made within the same millisecond');
  const left = fs.readdirSync(bdir).sort();
  const ours = left.filter(f => /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(f) && fs.statSync(path.join(bdir, f)).isDirectory());
  eq(ours, [...made].sort().slice(3), 'exactly the newest ten are kept');
  ok(['my-notes', 'readme.txt', '2020-01-01T00-00-00-000Z.partial', '2020-01-01T00-00-00-000Zx', '2019-12-31T00-00-00-000Z'].every(f => left.includes(f)), 'everything Studio did not create is still there');
  eq((await call('dataInfo', {}, s.o)).backups.length, 10, 'ten listed');
});

await test('backup: unusable target, running chat, files that vanish or cannot be read', async () => {
  // the backups folder is a file (stands for a full or read-only target)
  const s = sandbox();
  write(path.join(s.home, 'sessions', 'a.jsonl'), 'a');
  write(path.join(s.userData, 'backups'), 'I am a file');
  const r = await call('backupNow', {}, s.o);
  ok(r.ok === false && /is a file, not a folder/.test(r.error), `clear error: ${r.error}`);
  eq(raw(path.join(s.userData, 'backups')), 'I am a file', 'the file in the way is untouched');
  const i = await call('dataInfo', {}, s.o);
  eq([i.ok, i.backups], [true, []], 'the section still loads');
  eq(s.audits.length, 0, 'a failed backup is not logged as done');
  // the Studio data folder itself is a file
  const s1 = sandbox();
  fs.rmSync(s1.userData, { recursive: true }); fs.writeFileSync(s1.userData, 'x');
  const r1 = await call('backupNow', {}, s1.o);
  ok(r1.ok === false && typeof r1.error === 'string', `no crash when the data folder is unusable: ${r1.error}`);
  // a read-only backups folder: on Windows the read-only flag of a folder does not stop writes, so this is only checked elsewhere
  // a chat that is being written while the backup runs
  const s2 = sandbox();
  const live = path.join(s2.home, 'sessions', 'live.jsonl');
  write(live, '');
  for (let k = 0; k < 300; k++) write(path.join(s2.home, 'sessions', 'd', `c${k}.jsonl`), 'x'.repeat(2000));
  let stop = false; let lines = 0;
  const writer = (async () => { while (!stop) { fs.appendFileSync(live, JSON.stringify({ type: 'message', n: lines++, pad: 'p'.repeat(500) }) + '\n'); await sleep(1); } })();
  const b = await call('backupNow', {}, s2.o);
  stop = true; await writer;
  ok(b.ok && b.failed === 0, `backup during a running chat: ${b.error || ''} failed=${b.failed}`);
  const copy = raw(path.join(b.folder, 'sessions', 'live.jsonl'));
  ok(raw(live).startsWith(copy), 'the copy of the growing file is a clean prefix of it (nothing garbled)');
  eq(tree(path.join(b.folder, 'sessions')).length, 301, 'all other chats are there');
  // a session folder that disappears mid-way and a file that is locked for reading
  const s3 = sandbox();
  for (let k = 0; k < 50; k++) write(path.join(s3.home, 'sessions', `c${k}.jsonl`), 'x');
  const locked = path.join(s3.home, 'sessions', 'locked.jsonl');
  write(locked, 'locked');
  const b3p = call('backupNow', {}, s3.o);
  try { fs.rmSync(path.join(s3.home, 'sessions', 'c49.jsonl')); } catch { /* already copied */ }
  const b3 = await b3p;
  ok(b3.ok, `a file that vanishes during the backup does not fail it: ${b3.error}`);
  ok(tree(path.join(b3.folder, 'sessions')).length >= 50, 'the rest is there');
  // no sessions folder at all
  const s4 = sandbox();
  const b4 = await call('backupNow', {}, s4.o);
  eq([b4.ok, b4.files], [true, 0], 'a fresh install backs up cleanly');
  // sessions is a file
  const s5 = sandbox();
  write(path.join(s5.home, 'sessions'), 'not a folder');
  const b5 = await call('backupNow', {}, s5.o);
  eq([b5.ok, b5.files], [true, 0], 'sessions being a file is survived');
  eq((await call('dataInfo', {}, s5.o)).sessionCount, 0, 'and counted as nothing');
  // links inside sessions are not followed out of the folder
  const s6 = sandbox();
  write(path.join(s6.root, 'outside', 'private.txt'), `private ${SECRET}`);
  write(path.join(s6.home, 'sessions', 'a.jsonl'), 'a');
  let linked = false;
  try { fs.symlinkSync(path.join(s6.root, 'outside'), path.join(s6.home, 'sessions', 'link-out'), 'junction'); linked = true; } catch { /* no junctions */ }
  const b6 = await call('backupNow', {}, s6.o);
  ok(b6.ok, b6.error);
  if (linked) ok(!tree(b6.folder).some(f => /private\.txt/.test(f)), 'a link out of the sessions folder is not followed');
});

// b4 second tester: a chat over 500 MB or one that cannot be read was left out silently (only `skipped`/`failed`
// counters, and the window said "Backup created"). The result now names what is NOT in the backup.
await test('backup: chats that are left out (over 500 MB, unreadable) are named in the result and in backup.json', async () => {
  const { execFileSync } = await import('node:child_process');
  const s = sandbox();
  const sess = path.join(s.home, 'sessions');
  write(path.join(sess, 'ok.jsonl'), 'fine');
  const huge = path.join(sess, 'p1', 'huge chat.jsonl');
  write(huge, '');
  fs.truncateSync(huge, 501 * 1024 * 1024); // size only, nothing is written
  const denied = path.join(sess, 'p2', 'locked.jsonl');
  write(denied, 'secret work');
  let deny = false;
  try { execFileSync('icacls', [denied, '/deny', `${os.userInfo().username}:(R)`], { windowsHide: true, stdio: 'ignore', timeout: 10000 }); deny = true; } catch { /* icacls not available */ }
  try {
    const b = await call('backupNow', {}, s.o);
    ok(b.ok, b.error);
    eq(b.tooBig, 1, 'one file too large');
    ok(b.notCopied.includes(path.join('p1', 'huge chat.jsonl')), `the large one is named: ${JSON.stringify(b.notCopied)}`);
    if (deny) { eq(b.failed, 1, 'one file unreadable'); ok(b.notCopied.includes(path.join('p2', 'locked.jsonl')), 'the unreadable one is named'); }
    else print('   icacls not available: the unreadable case was not run');
    const meta = readJ(path.join(b.folder, 'backup.json'));
    eq([meta.tooBig, meta.notCopied], [1, b.notCopied], 'backup.json records what is missing, so it is known later too');
    ok(fs.existsSync(path.join(b.folder, 'sessions', 'ok.jsonl')) && !fs.existsSync(path.join(b.folder, 'sessions', 'p1', 'huge chat.jsonl')), 'the rest is copied');
    ok(!JSON.stringify(b).includes('secret work'), 'only names, never content');
  } finally {
    if (deny) try { execFileSync('icacls', [denied, '/remove:d', os.userInfo().username], { windowsHide: true, stdio: 'ignore', timeout: 10000 }); } catch { /* cleanup below */ }
    fs.rmSync(huge, { force: true });
  }
});

await test('backup: one 300 MB session file', async () => {
  const s = sandbox();
  const big = path.join(s.home, 'sessions', 'big', 'huge.jsonl');
  fs.mkdirSync(path.dirname(big), { recursive: true });
  const fd = fs.openSync(big, 'w');
  const chunk = Buffer.alloc(4 * 1024 * 1024, '{"type":"message","pad":"' + 'y'.repeat(200) + '"}\n');
  for (let i = 0; i < 75; i++) fs.writeSync(fd, chunk);
  fs.closeSync(fd);
  write(path.join(s.home, 'sessions', 'small.jsonl'), 'small');
  const size = fs.statSync(big).size;
  eq(size, 300 * 1024 * 1024, '300 MB on disk');
  const info = await call('dataInfo', {}, s.o);
  eq([info.sessionCount, info.sessionBytes], [2, size + 5], 'counted');
  const t0 = Date.now();
  const mem0 = process.memoryUsage().rss;
  const b = await call('backupNow', {}, s.o);
  ok(b.ok && b.failed === 0 && b.skipped === 0, `${b.error || ''} failed=${b.failed} skipped=${b.skipped}`);
  print(`   300 MB backup took ${Date.now() - t0} ms, memory grew by ${Math.round((process.memoryUsage().rss - mem0) / 1048576)} MB`);
  eq(fs.statSync(path.join(b.folder, 'sessions', 'big', 'huge.jsonl')).size, size, 'the copy has the full size');
  const h = (f) => new Promise((res, rej) => { const x = crypto.createHash('sha1'); fs.createReadStream(f).on('data', d => x.update(d)).on('end', () => res(x.digest('hex'))).on('error', rej); });
  eq(await h(path.join(b.folder, 'sessions', 'big', 'huge.jsonl')), await h(big), 'and the same content');
  ok(process.memoryUsage().rss - mem0 < 200 * 1048576, 'the file is not loaded into memory');
  eq(b.bytes, size + 5, 'bytes reported');
  fs.rmSync(path.join(s.userData, 'backups'), { recursive: true, force: true });
  fs.rmSync(big, { force: true });
});

await test('activity log: 50 000 entries, garbage, huge lines', async () => {
  const s = sandbox();
  const f = path.join(s.userData, 'audit.log');
  const fd = fs.openSync(f, 'w');
  let buf = '';
  for (let i = 0; i < 50000; i++) {
    buf += JSON.stringify({ time: new Date(1790000000000 + i * 1000).toISOString(), user: i % 7 === 0 ? 'other-user' : 'me', action: i % 5 === 0 ? 'git.push' : 'auth.signOut', detail: { n: i, branch: 'main' } }) + '\n';
    if (i % 1000 === 500) buf += 'garbage line\n{ half\n\n\u0000\u0001\n[1,2]\n';
    if (buf.length > 1 << 20) { fs.writeSync(fd, buf); buf = ''; }
  }
  fs.writeSync(fd, buf); fs.closeSync(fd);
  const t0 = Date.now();
  const a = await call('audit', { limit: 200 }, s.o);
  const ms = Date.now() - t0;
  ok(a.ok && a.entries.length === 200, `200 newest of 50 000 (${a.error || a.entries.length})`);
  ok(ms < 1500, `read in ${ms} ms`);
  eq(JSON.parse(a.entries[0].detail).n, 49999, 'newest first');
  eq(JSON.parse(a.entries[199].detail).n, 49800, 'in order, nothing skipped');
  eq((await call('audit', { limit: 1000 }, s.o)).entries.length, 1000, 'at most 1000');
  eq((await call('audit', { limit: 999999 }, s.o)).entries.length, 1000, 'a huge limit is capped');
  eq((await call('audit', { limit: 0 }, s.o)).entries.length, 1, 'limit 0 becomes 1');
  eq((await call('audit', { limit: -5 }, s.o)).entries.length, 1, 'a negative limit becomes 1');
  eq(typeof a.user, 'string', 'the Windows user is reported');
  eq(a.user, os.userInfo().username, 'and it is the real one');
  eq([a.entries[0].user, a.entries.find(e => JSON.parse(e.detail).n === 49994).user], ['me', 'other-user'], 'the user stored with each line is shown');
  // one enormous line at the end, then a line without a newline
  fs.appendFileSync(f, JSON.stringify({ time: 'x', action: 'big', detail: 'z'.repeat(3 * 1024 * 1024) }) + '\n');
  fs.appendFileSync(f, JSON.stringify({ time: '2027-01-01T00:00:00.000Z', action: 'last.one', detail: { ok: true } }));
  const b = await call('audit', { limit: 5 }, s.o);
  ok(b.ok && b.entries[0].action === 'last.one', `a 3 MB line does not hide what comes after it (${b.entries.map(e => e.action).join(',')})`);
  ok(b.entries.every(e => e.detail.length <= 600 && e.action.length <= 120), 'long values are cut for the window');
  // html in a log line is data
  fs.writeFileSync(f, JSON.stringify({ time: '2027-01-01T00:00:00.000Z', user: '<img src=x onerror=alert(1)>', action: '<script>x</script>', detail: '<b>bold</b>' }) + '\n');
  const c = await call('audit', {}, s.o);
  eq([c.entries[0].user, c.entries[0].action, c.entries[0].detail], ['<img src=x onerror=alert(1)>', '<script>x</script>', '<b>bold</b>'], 'markup in the log is passed on as text (the window renders it as text)');
  // unreadable log: the log is a folder
  fs.rmSync(f); fs.mkdirSync(f);
  const d = await call('audit', {}, s.o);
  ok(d.ok === false && typeof d.error === 'string', 'a log that cannot be read is a clear error');
});

/* ====================================================================== read-only and odd config files */
// b4 second tester: a number JavaScript cannot hold exactly (an id or a timestamp in nanoseconds that somebody, or a
// newer zot, put into config.json / mcp.json) was rewritten as 1.2345678901234568e+22 on the next Settings change.
await test('config: numbers that cannot be written back exactly make every writer refuse, the file stays byte-identical', async () => {
  for (const lit of ['12345678901234567890123', '1.0000000000000001', '-98765432109876543210', '123456789012345678e3']) {
    const s = sandbox();
    const f = path.join(s.home, 'config.json');
    const text = `{\n  "provider": "anthropic",\n  "future_id": ${lit}\n}\n`;
    write(f, text);
    const r = await call('setConfig', { patch: { show_reasoning: true } }, s.o);
    ok(r.ok === false && r.lossy === true && r.error.includes(lit.slice(0, 15)), `${lit}: refused with a reason (${r.error})`);
    eq(raw(f), text, `${lit}: byte-identical`);
    ok(!fs.existsSync(`${f}.studio-bak`), `${lit}: no backup or temp file`);
    // reading still works, and the section can show everything
    ok((await call('getConfig', {}, s.o)).ok, 'getConfig still works');
    // mcp.json goes through the same writer
    const m = path.join(s.home, 'mcp.json');
    const mt = `{"mcpServers":{"a":{"command":"x","timeoutNs":${lit}}}}`;
    write(m, mt);
    eq((await call('mcpSet', { scope: 'user', name: 'a', enabled: false }, s.o)).ok, false, 'mcpSet refuses too');
    eq(raw(m), mt, 'mcp.json byte-identical');
  }
  // numbers that ARE exact are no reason to refuse
  for (const lit of ['9007199254740991', '0.1', '1e21', '-0', '3.14159265358979', '100000000000000000000', '1.5e-7', '0.30000000000000004']) {
    eq(cfg.lossyNumbers(`{"a":${lit}}`), [], `${lit} is written back as it is`);
  }
  eq(cfg.lossyNumbers('{"s":"12345678901234567890123 inside a string"}'), [], 'digits inside a string are not numbers');
  const t0 = Date.now();
  cfg.lossyNumbers(JSON.stringify({ big: 'x'.repeat(20 * 1024 * 1024), n: 1 }));
  ok(Date.now() - t0 < 2000, `a 20 MB file is scanned in ${Date.now() - t0} ms`);
});

await test('config: read-only or locked files fail with a clear message and stay intact', async () => {
  const s = sandbox();
  const f = path.join(s.home, 'config.json');
  writeJson(f, { theme: 'dark' });
  fs.chmodSync(f, 0o444);
  const r = await call('setConfig', { patch: { show_reasoning: true } }, s.o);
  ok(r.ok === false && /read-only/.test(r.error), `clear message: ${r.error}`);
  eq(readJ(f), { theme: 'dark' }, 'file intact');
  ok(!fs.readdirSync(s.home).some(x => /\.tmp-/.test(x)), 'no temp file left');
  eq((await call('getConfig', {}, s.o)).config.show_reasoning, false, 'reading still works');
  fs.chmodSync(f, 0o666);
  ok((await call('setConfig', { patch: { show_reasoning: true } }, s.o)).ok, 'works again once the flag is gone');
  // config.json is a folder
  const s2 = sandbox();
  fs.mkdirSync(path.join(s2.home, 'config.json'));
  const g = await call('getConfig', {}, s2.o);
  ok(g.ok === false && typeof g.error === 'string', 'a folder named config.json is a clear error');
  eq((await call('setConfig', { patch: { show_reasoning: true } }, s2.o)).ok, false, 'and is not written');
  ok(fs.statSync(path.join(s2.home, 'config.json')).isDirectory(), 'left alone');
  // values of the wrong type in the file read as defaults and are replaced only when that key is set
  const s3 = sandbox();
  writeJson(path.join(s3.home, 'config.json'), { shell_timeout_seconds: 'soon', jail_by_default: 'yes', disabled_providers: 'google', auto_compact_threshold: 77, provider: 5, model: ['x'], skill_exclude: { a: 1 } });
  const c = await call('getConfig', {}, s3.o);
  eq([c.config.shell_timeout_seconds, c.config.jail_by_default, c.config.disabled_providers, c.config.auto_compact_threshold, c.config.provider, c.config.model, c.config.skill_exclude], [0, false, [], 85, 'anthropic', '', []], 'wrong types read as the documented defaults');
  ok((await call('setConfig', { patch: { jail_by_default: true } }, s3.o)).ok);
  eq(readJ(path.join(s3.home, 'config.json')), { shell_timeout_seconds: 'soon', jail_by_default: true, disabled_providers: 'google', auto_compact_threshold: 77, provider: 5, model: ['x'], skill_exclude: { a: 1 } }, 'only the key that was set changes; odd values of other keys are not "repaired" behind the back');
});

await test('safety: nothing leaked, every temp file removed', async () => {
  eq(leaks, [], 'leaks');
  ok(!fs.existsSync(path.join(TMP, 'env-default-home')), 'no call fell back to a default home');
});

cfg.dispose();
let cleaned = false;
for (let i = 0; i < 6 && !cleaned; i++) {
  try {
    // read-only files and junctions are made removable first
    const fix = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isSymbolicLink()) { try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch { /* next round */ } } } else if (e.isDirectory()) fix(p); else { try { fs.chmodSync(p, 0o666); } catch { /* ignore */ } } } };
    if (fs.existsSync(TMP)) fix(TMP);
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    cleaned = !fs.existsSync(TMP);
  } catch { await sleep(200); }
}
if (!cleaned) print(`note: could not remove ${TMP}`);
for (const f of failed) print(`FAILED: ${f}`);
print(`SUMMARY ${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
