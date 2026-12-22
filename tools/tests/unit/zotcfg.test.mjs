// Unit tests for electron/services/zotcfg.cjs. Plain node, no framework:  node tools/tests/unit/zotcfg.test.mjs
// Everything runs against temp folders. The real ZOT_HOME is never read or written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zotcfg-test-'));
const REAL_HOME = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'state'), 'zot');

// Belt and braces: even a call that forgot the home override would land in the temp folder.
process.env.ZOT_HOME = path.join(TMP, 'env-default-home');
delete process.env.XDG_STATE_HOME;

const require = createRequire(import.meta.url);
const cfg = require(path.join(here, '..', '..', '..', 'electron', 'services', 'zotcfg.cjs'));

const SECRET = 'ZZSECRETZZ';            // every fake credential contains this marker
const leaks = [];
const seenResults = [];
const realLog = console.log.bind(console);
const print = (...a) => {
  const line = a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  if (line.includes(SECRET)) leaks.push(`printed: ${line.slice(0, 80)}`);
  realLog(line.split(SECRET).join('<REDACTED>'));
};
console.log = print;
console.error = print;
console.warn = print;

// Every backend result goes through here, so the "no secret in any result" check covers all of them.
async function call(name, payload, o) {
  const r = await cfg[name](payload, o);
  let text = '';
  try { text = JSON.stringify(r); } catch { text = String(r); }
  seenResults.push(name);
  if (text.includes(SECRET)) leaks.push(`result of ${name}`);
  return r;
}

let pass = 0;
let total = 0;
const failed = [];
async function test(name, fn) {
  total++;
  try { await fn(); pass++; print(`PASS ${name}`); }
  catch (e) { failed.push(name); print(`FAIL ${name} [${String((e && e.message) || e).split(SECRET).join('<REDACTED>')}]`); }
}
const eq = (a, b, what) => { const x = JSON.stringify(a); const y = JSON.stringify(b); if (x !== y) throw new Error(`${what || 'value'}: expected ${y}, got ${x}`); };
const ok = (v, what) => { if (!v) throw new Error(what || 'expected a truthy value'); };

let n = 0;
function sandbox() {
  const root = path.join(TMP, `s${++n}`);
  const home = path.join(root, 'zothome');
  const userHome = path.join(root, 'user');
  const userData = path.join(root, 'userdata');
  const project = path.join(root, 'work', 'proj');
  for (const d of [home, userHome, userData, project]) fs.mkdirSync(d, { recursive: true });
  const audits = [];
  const events = [];
  const store = new Map();
  const o = {
    home, userHome, userData, env: {}, testing: true,
    audit: (action, detail) => audits.push({ action, detail }),
    emit: (channel, payload) => events.push({ channel, payload }),
    settings: { get: (k, d) => (store.has(k) ? store.get(k) : d), set: (k, v) => { store.set(k, v); } },
    zotPath: process.execPath, zotPrefixArgs: [FAKE_ZOT],
  };
  return { root, home, userHome, userData, project, o, audits, events, store };
}
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const writeJson = (file, obj) => write(file, JSON.stringify(obj, null, 2) + '\n');
const readRaw = (file) => fs.readFileSync(file, 'utf8');
const readJ = (file) => JSON.parse(readRaw(file));
const skill = (dir, front, body = '# body\n') => write(path.join(dir, 'SKILL.md'), `---\n${front}\n---\n\n${body}`);
function link(target, at) {
  try { fs.symlinkSync(target, at, 'junction'); return true; } catch { return false; }
}

// A tiny stand-in for zot. It records what it received (argv, stdin, whether the key showed up in its environment).
const FAKE_ZOT = path.join(TMP, 'fake-zot.cjs');
fs.writeFileSync(FAKE_ZOT, `
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  const home = process.env.ZOT_HOME;
  const envHasInput = input.length > 0 && Object.values(process.env).some(v => String(v).includes(input));
  fs.writeFileSync(path.join(home, 'fake-zot-record.json'), JSON.stringify({ args, input, envHasInput, home }));
  if (args[0] === '--version') { console.log('zot 9.9.9 (test, 2026-01-01)'); return; }
  if (args[0] === '--list-models-json') {
    const n = (() => { try { return +fs.readFileSync(path.join(home, 'calls.txt'), 'utf8') || 0; } catch { return 0; } })();
    fs.writeFileSync(path.join(home, 'calls.txt'), String(n + 1));
    console.log(JSON.stringify([
      { provider: 'anthropic', id: 'm-one', name: 'Model One', reasoning: true, context_window: 200000, max_output: 8000, source: 'catalog' },
      { provider: 'my-co', id: 'm-two', name: '', reasoning: false, context_window: 32768, max_output: 4096, source: 'live' },
      { bogus: true }, 'junk',
    ]));
    return;
  }
  if (args[0] === 'auth' && args[1] === 'set') {
    if (args[2] === 'echo-provider') { console.error('validation failed for key ' + input + ' (401)'); process.exit(1); }
    if (args[2] === 'bad-provider') { console.error('unknown provider'); process.exit(2); }
    console.log('saved'); return;
  }
  process.exit(3);
});
`);

/* ====================================================================== tolerant reading */
await test('read: missing files give defaults and no error', async () => {
  const s = sandbox();
  const c = await call('getConfig', {}, s.o);
  ok(c.ok && c.exists === false, 'missing config is ok');
  eq(c.config, { provider: 'anthropic', model: '', auto_compact_threshold: 85, jail_by_default: false, powershell_enabled: false, show_reasoning: false,
    shell_timeout_seconds: 0, disabled_providers: [], hide_speculative_models: false, skill_exclude: [], compaction_mode: 'side' }, 'documented defaults');
  const p = await call('providers', {}, s.o);
  ok(p.ok && p.providers.length > 40 && p.providers.every(x => x.connected === false), 'nothing connected');
  const m = await call('mcp', { cwd: s.project }, s.o);
  eq([m.ok, m.servers, m.invalidFiles], [true, [], []], 'empty mcp view');
  ok(!fs.existsSync(path.join(s.home, 'config.json')), 'reading must not create files');
});

await test('read: a BOM and an empty file are accepted', async () => {
  const s = sandbox();
  write(path.join(s.home, 'config.json'), '\uFEFF{ "provider": "openai", "model": "gpt-x", "auto_compact_threshold": 70 }');
  const c = await call('getConfig', {}, s.o);
  eq([c.ok, c.config.provider, c.config.model, c.config.auto_compact_threshold], [true, 'openai', 'gpt-x', 70], 'BOM config');
  write(path.join(s.home, 'mcp.json'), '  \n');
  const m = await call('mcp', {}, s.o);
  eq([m.ok, m.servers.length, m.invalidFiles.length], [true, 0, 0], 'empty mcp.json');
});

await test('read: invalid JSON is reported and never overwritten', async () => {
  const s = sandbox();
  const broken = `{ "provider": "anthropic", "note": "${SECRET}-in-broken-file" `;
  for (const f of ['config.json', 'auth.json', 'mcp.json']) write(path.join(s.home, f), broken);
  write(path.join(s.project, '.zot', 'mcp.json'), '[1, 2]');
  const g = await call('getConfig', {}, s.o);
  eq([g.ok, g.invalid], [false, true], 'getConfig reports invalid');
  const r1 = await call('setConfig', { patch: { show_reasoning: true } }, s.o);
  eq([r1.ok, r1.invalid], [false, true], 'setConfig refuses');
  const r2 = await call('signOut', { provider: 'anthropic' }, s.o);
  eq([r2.ok, r2.invalid], [false, true], 'signOut refuses');
  const r3 = await call('mcpAdd', { scope: 'user', name: 'x', transport: 'stdio', command: 'npx x' }, s.o);
  eq([r3.ok, r3.invalid], [false, true], 'mcpAdd refuses');
  const r4 = await call('mcpSet', { scope: 'project', cwd: s.project, name: 'x', enabled: false }, s.o);
  eq(r4.ok, false, 'mcpSet on an array file refuses');
  const r5 = await call('mcpRemove', { scope: 'user', name: 'x' }, s.o);
  eq(r5.ok, false, 'mcpRemove refuses');
  const sk = await call('setSkillEnabled', { path: path.join(s.home, 'skills', 'a', 'SKILL.md'), enabled: false }, s.o);
  eq(sk.ok, false, 'setSkillEnabled refuses');
  const m = await call('mcp', { cwd: s.project }, s.o);
  eq([m.ok, m.invalidFiles.length], [true, 2], 'both invalid mcp files are listed');
  ok(m.invalidFiles.every(f => typeof f.file === 'string' && typeof f.error === 'string'), 'invalidFiles shape');
  const p = await call('providers', {}, s.o);
  eq([p.ok, p.authInvalid], [true, true], 'providers flags the broken auth file');
  for (const f of ['config.json', 'auth.json', 'mcp.json']) eq(readRaw(path.join(s.home, f)), broken, `${f} is byte-identical`);
  eq(readRaw(path.join(s.project, '.zot', 'mcp.json')), '[1, 2]', 'project mcp.json untouched');
  ok(fs.readdirSync(s.home).every(f => !/tmp-|studio-bak/.test(f)), 'no temp or backup files appear');
});

/* ====================================================================== atomic writes */
await test('write: unknown keys kept, 2 spaces, trailing newline, one backup, no temp file', async () => {
  const s = sandbox();
  const file = path.join(s.home, 'config.json');
  const original = '{"provider":"anthropic","theme":"dark","quick_model_shortcuts":[{"a":1}],"nested":{"keep":[1,2,3]},"reasoning":"high"}';
  write(file, original);
  const r = await call('setConfig', { patch: { show_reasoning: true, shell_timeout_seconds: 120 } }, s.o);
  ok(r.ok, r.error);
  const text = readRaw(file);
  const j = JSON.parse(text);
  eq([j.theme, j.quick_model_shortcuts, j.nested, j.reasoning, j.provider], ['dark', [{ a: 1 }], { keep: [1, 2, 3] }, 'high', 'anthropic'], 'unknown keys survive');
  eq([j.show_reasoning, j.shell_timeout_seconds], [true, 120], 'new values');
  ok(text.endsWith('}\n') && !text.endsWith('\n\n'), 'exactly one trailing newline');
  ok(text.includes('\n  "theme": "dark"'), '2-space indentation');
  eq(Object.keys(j).slice(0, 5), ['provider', 'theme', 'quick_model_shortcuts', 'nested', 'reasoning'], 'key order kept');
  eq(readRaw(`${file}.studio-bak`), original, 'backup holds the content from before the first change');
  await call('setConfig', { patch: { show_reasoning: false } }, s.o);
  eq(readRaw(`${file}.studio-bak`), original, 'backup is one generation: not replaced by the second write');
  ok(fs.readdirSync(s.home).every(f => !f.includes('.tmp-')), 'temp file is gone');
  const before = fs.statSync(file).mtimeMs;
  await call('setConfig', { patch: { show_reasoning: false } }, s.o);
  eq(fs.statSync(file).mtimeMs, before, 'a no-op change does not rewrite the file');
});

await test('write: 20 parallel setConfig calls all land in valid JSON', async () => {
  const s = sandbox();
  const file = path.join(s.home, 'config.json');
  writeJson(file, { theme: 'dark' });
  const patches = [];
  for (let i = 0; i < 20; i++) {
    const kind = i % 4;
    patches.push(kind === 0 ? { shell_timeout_seconds: 100 + i } : kind === 1 ? { model: `model-${i}` } : kind === 2 ? { jail_by_default: i % 8 === 2 } : { show_reasoning: true, hide_speculative_models: true });
  }
  const results = await Promise.all(patches.map(p => call('setConfig', { patch: p }, s.o)));
  ok(results.every(r => r.ok), 'every call succeeded');
  const j = readJ(file);
  eq([j.theme, j.shell_timeout_seconds, j.model, j.jail_by_default, j.show_reasoning, j.hide_speculative_models], ['dark', 116, 'model-17', true, true, true], 'last writer per key, in call order');
  // Different keys from concurrent callers must never erase each other.
  const s2 = sandbox();
  const keys = ['show_reasoning', 'jail_by_default', 'powershell_enabled', 'hide_speculative_models'];
  const many = [];
  for (let i = 0; i < 20; i++) many.push(i < 4 ? { [keys[i]]: true } : { disabled_providers: [`p${i}`] });
  ok((await Promise.all(many.map(p => call('setConfig', { patch: p }, s2.o)))).every(r => r.ok), 'second batch ok');
  const j2 = readJ(path.join(s2.home, 'config.json'));
  eq([...keys.map(k => j2[k]), j2.disabled_providers], [true, true, true, true, ['p19']], 'all changes present');
  ok(fs.readdirSync(s2.home).every(f => !f.includes('.tmp-')), 'no temp file left');
});

await test('config: validation table', async () => {
  const s = sandbox();
  const file = path.join(s.home, 'config.json');
  writeJson(file, { theme: 'dark' });
  const bad = [
    ['provider', 5], ['provider', 'Has Space'], ['provider', ''], ['provider', 'UPPER'], ['provider', 'a'.repeat(62)],
    ['model', ''], ['model', 7], ['model', 'a\nb'], ['model', 'x'.repeat(201)],
    ['auto_compact_threshold', 75], ['auto_compact_threshold', '85'], ['auto_compact_threshold', -1], ['auto_compact_threshold', 100], ['auto_compact_threshold', 85.5],
    ['jail_by_default', 'true'], ['jail_by_default', 1], ['powershell_enabled', null], ['show_reasoning', 0], ['hide_speculative_models', 'no'],
    ['shell_timeout_seconds', -1], ['shell_timeout_seconds', 1.5], ['shell_timeout_seconds', '120'], ['shell_timeout_seconds', 9223372037], ['shell_timeout_seconds', Infinity],
    ['disabled_providers', 'anthropic'], ['disabled_providers', [1]], ['disabled_providers', ['Bad Id']],
    ['skill_exclude', 'x'], ['skill_exclude', ['']], ['skill_exclude', [3]],
    ['compaction_mode', 'inplace'], ['compaction_mode', ''], ['compaction_mode', true],
    ['theme', 'light'], ['http_proxy', 'http://x'], ['__proto__x', 1],
  ];
  for (const [k, v] of bad) {
    const r = await call('setConfig', { patch: { [k]: v } }, s.o);
    ok(r.ok === false && typeof r.error === 'string' && r.error.length > 5, `${k}=${JSON.stringify(v)} must be rejected`);
  }
  // One bad key rejects the whole patch.
  eq((await call('setConfig', { patch: { show_reasoning: true, auto_compact_threshold: 12 } }, s.o)).ok, false, 'mixed patch rejected');
  for (const p of [null, {}, { patch: {} }, { patch: [] }, { patch: 'x' }]) eq((await call('setConfig', p, s.o)).ok, false, 'empty patch rejected');
  eq(readJ(file), { theme: 'dark' }, 'nothing was written by rejected patches');
  const good = [
    ['provider', 'openai-codex'], ['provider', 'llama.cpp'], ['model', 'vendor/model:free'], ['auto_compact_threshold', 0], ['auto_compact_threshold', 70], ['auto_compact_threshold', 90],
    ['shell_timeout_seconds', 0], ['shell_timeout_seconds', 9223372036], ['disabled_providers', ['google-vertex', 'xai']], ['disabled_providers', []],
    ['skill_exclude', ['~/.claude/skills/synced']], ['compaction_mode', 'in_place'], ['compaction_mode', 'side'], ['jail_by_default', true],
  ];
  for (const [k, v] of good) {
    const r = await call('setConfig', { patch: { [k]: v } }, s.o);
    ok(r.ok, `${k}=${JSON.stringify(v)} must be accepted: ${r.error}`);
    eq(r.config[k], v, `${k} returned`);
  }
  const j = readJ(file);
  eq([j.theme, j.compaction_mode, j.shell_timeout_seconds], ['dark', 'side', 9223372036], 'only the listed keys were written');
  // Junk already in the file falls back to the documented default when read.
  writeJson(file, { auto_compact_threshold: 33, shell_timeout_seconds: 'x', disabled_providers: 'no', compaction_mode: 'weird' });
  const c = (await call('getConfig', {}, s.o)).config;
  eq([c.auto_compact_threshold, c.shell_timeout_seconds, c.disabled_providers, c.compaction_mode], [85, 0, [], 'side'], 'junk values read as defaults');
});

/* ====================================================================== providers */
const AUTH = () => ({
  anthropic: { oauth: { access_token: `${SECRET}-a1`, refresh_token: `${SECRET}-a2`, token_type: 'Bearer', expiry: '2027-01-01T00:00:00Z', scope: 's', client_id: `${SECRET}-cid` } },
  openai: { api_key: `${SECRET}-openai-key`, oauth: { access_token: `${SECRET}-o1`, id_token: `${SECRET}-o2`, account_id: `${SECRET}-acct` } },
  google: { api_key: `${SECRET}-google` },
  deepseek: {},
  kimi: {},
  github_copilot: { oauth: { access_token: `${SECRET}-gh` } },
  xai: { api_key_command: { program: 'op', args: ['read', `op://${SECRET}/path`], timeout_ms: 1000 } },
  lmstudio: { base_url: `http://localhost:1234/?k=${SECRET}`, api_key: `${SECRET}-lm` },
  some_future_field: `${SECRET}-future`,
  additional_api_key_creds: {
    openrouter: { api_key: `${SECRET}-or` },
    mistral: { api_key_command: { program: 'secret-tool', args: [`${SECRET}-arg`] } },
    'my-company': { api_key: `${SECRET}-custom` },
    groq: { api_key: '' },
  },
});

await test('providers: connected state for every credential shape, with no secret in any result', async () => {
  const s = sandbox();
  writeJson(path.join(s.home, 'auth.json'), AUTH());
  writeJson(path.join(s.home, 'models.json'), { providers: {
    'my-company': { baseUrl: `https://user:${SECRET}@llm.example.com/v1?token=${SECRET}`, api: 'openai', models: [{ id: 'a' }] },
    'keyless': { baseUrl: 'http://127.0.0.1:9/v1', auth: 'none' },
    'env-co': { baseUrl: 'http://127.0.0.1:8/v1' },
    anthropic: { models: [{ id: 'override' }] },
    'Bad Name': { baseUrl: 'x' },
  } });
  s.o.env = { DEEPSEEK_API_KEY: `${SECRET}-env`, ENV_CO_API_KEY: `${SECRET}-env2`, AWS_PROFILE: 'p', CLOUDFLARE_API_KEY: `${SECRET}-cf`, GROQ_API_KEY: '   ' };
  const r = await call('providers', {}, s.o);
  ok(r.ok, r.error);
  const get = (kind, id) => r.providers.find(x => x.kind === kind && x.id === id);
  const st = (kind, id) => { const x = get(kind, id); ok(x, `${kind}:${id} is in the catalogue`); return [x.connected, x.via]; };
  eq(st('subscription', 'anthropic'), [true, 'oauth'], 'Claude subscription (oauth object)');
  eq(st('subscription', 'openai-codex'), [true, 'oauth'], 'ChatGPT subscription lives in the openai entry');
  eq(st('subscription', 'github-copilot'), [true, 'oauth'], 'Copilot is stored as github_copilot');
  eq(st('subscription', 'kimi'), [false, null], 'an empty entry is not a sign-in');
  eq(st('subscription', 'xai'), [false, null], 'a command-backed key is not a subscription');
  eq(st('key', 'anthropic'), [false, null], 'an OAuth entry is not an API key');
  eq(st('key', 'openai'), [true, 'key'], 'top-level api_key');
  eq(st('key', 'google'), [true, 'key'], 'google api_key');
  eq(st('key', 'xai'), [true, 'command'], 'api_key_command');
  eq(st('key', 'deepseek'), [true, 'env'], 'environment variable');
  eq(st('key', 'openrouter'), [true, 'key'], 'additional_api_key_creds key');
  eq(st('key', 'mistral'), [true, 'command'], 'additional_api_key_creds command');
  eq(st('key', 'groq'), [false, null], 'empty key and blank env do not count');
  eq(st('key', 'cerebras'), [false, null], 'untouched provider');
  eq(st('local', 'lmstudio'), [true, null], 'registered LM Studio server');
  eq(st('local', 'ollama'), [false, null], 'ollama needs no sign-in');
  eq(st('cloud', 'amazon-bedrock'), [true, 'env'], 'bedrock via AWS_PROFILE');
  eq(st('cloud', 'cloudflare-workers-ai'), [false, null], 'cloudflare needs every variable');
  eq(get('cloud', 'cloudflare-workers-ai').missing, ['CLOUDFLARE_ACCOUNT_ID'], 'missing variable is named');
  eq(st('custom', 'my-company'), [true, 'key'], 'custom provider with stored key');
  eq(st('custom', 'keyless'), [true, null], 'auth none');
  eq(st('custom', 'env-co'), [true, 'env'], 'derived env var');
  eq(get('custom', 'env-co').env, 'ENV_CO_API_KEY', 'derived env name');
  ok(!r.providers.some(x => x.id === 'Bad Name'), 'invalid custom ids are skipped');
  eq(r.providers.filter(x => x.kind === 'custom').length, 3, 'built-in ids in models.json are not custom');
  eq(get('custom', 'my-company').baseUrl, 'https://llm.example.com/v1?token=***', 'url credentials and query values are masked');
  eq(get('key', 'anthropic').env, 'ANTHROPIC_API_KEY', 'env name');
  for (const id of ['anthropic', 'openai-codex', 'kimi', 'xai', 'github-copilot']) ok(get('subscription', id), `subscription ${id}`);
  for (const id of ['ollama', 'lmstudio', 'llama.cpp']) ok(get('local', id) && get('local', id).steps.length > 1, `local ${id} has steps`);
  for (const id of ['amazon-bedrock', 'google-vertex', 'cloudflare-workers-ai', 'cloudflare-ai-gateway', 'azure-openai-responses']) ok(get('cloud', id) && get('cloud', id).steps.length > 0, `cloud ${id} has steps`);
  for (const x of r.providers) {
    ok(['subscription', 'key', 'local', 'cloud', 'custom'].includes(x.kind) && typeof x.connected === 'boolean' && typeof x.name === 'string' && typeof x.note === 'string', `shape of ${x.id}`);
    ok([null, 'oauth', 'key', 'command', 'env'].includes(x.via), `via of ${x.id}`);
  }
  eq(new Set(r.providers.map(x => `${x.kind}:${x.id}`)).size, r.providers.length, 'no duplicate rows');
  ok(!JSON.stringify(r).includes(SECRET), 'no secret in the providers result');
  eq(Object.values(cfg.credShape(AUTH().anthropic)).every(v => typeof v === 'boolean'), true, 'credShape yields booleans only');
});

await test('signOut: removes only the chosen provider, keeps the rest byte-for-byte equal in meaning', async () => {
  const s = sandbox();
  const file = path.join(s.home, 'auth.json');
  writeJson(file, AUTH());
  const r1 = await call('signOut', { provider: 'google' }, s.o);
  eq([r1.ok, r1.removed], [true, true], 'google removed');
  let j = readJ(file);
  const want = AUTH(); delete want.google;
  eq(j, want, 'only google is gone');
  const r2 = await call('signOut', { provider: 'openrouter' }, s.o);
  ok(r2.ok && r2.removed, 'openrouter removed');
  j = readJ(file);
  delete want.additional_api_key_creds.openrouter;
  eq(j, want, 'only the openrouter entry under additional_api_key_creds is gone');
  // Same provider id in both places: both go.
  const both = AUTH(); both.mistral = { api_key: `${SECRET}-top` };
  writeJson(file, both);
  await call('signOut', { provider: 'mistral' }, s.o);
  j = readJ(file);
  ok(!('mistral' in j) && !('mistral' in j.additional_api_key_creds) && 'my-company' in j.additional_api_key_creds, 'top-level and additional entry removed');
  // github-copilot is stored with an underscore.
  await call('signOut', { provider: 'github-copilot' }, s.o);
  ok(!('github_copilot' in readJ(file)), 'github_copilot entry removed');
  // A shared entry: the ChatGPT sign-in goes, the OpenAI key stays, and the other way round.
  writeJson(file, AUTH());
  await call('signOut', { provider: 'openai-codex' }, s.o);
  j = readJ(file);
  eq(Object.keys(j.openai), ['api_key'], 'ChatGPT sign-out keeps the OpenAI key');
  writeJson(file, AUTH());
  await call('signOut', { provider: 'openai' }, s.o);
  j = readJ(file);
  eq(Object.keys(j.openai), ['oauth'], 'removing the OpenAI key keeps the ChatGPT sign-in');
  eq(j.anthropic, AUTH().anthropic, 'other providers untouched');
  // Unknown provider and missing file are harmless.
  const before = readRaw(file);
  const r3 = await call('signOut', { provider: 'not-there' }, s.o);
  eq([r3.ok, r3.removed], [true, false], 'unknown provider is a no-op');
  eq(readRaw(file), before, 'file unchanged by a no-op');
  const s2 = sandbox();
  eq((await call('signOut', { provider: 'anthropic' }, s2.o)).ok, true, 'missing auth.json is ok');
  ok(!fs.existsSync(path.join(s2.home, 'auth.json')), 'sign-out never creates auth.json');
  for (const bad of ['', 'Bad Id', '../x', 'a b', 5, null, 'additional_api_key_creds '.trim().toUpperCase()]) eq((await call('signOut', { provider: bad }, s.o)).ok, false, `provider ${JSON.stringify(bad)} rejected`);
  ok(!fs.existsSync(`${file}.studio-bak`), 'no backup copy of removed credentials stays on disk');
  ok(readRaw(file).endsWith('}\n') && readRaw(file).includes('\n  "anthropic"'), 'formatting conventions');
  eq(s.audits.filter(a => a.action === 'auth.signOut').length >= 6, true, 'audited');
  ok(s.audits.every(a => !JSON.stringify(a).includes(SECRET)), 'audit details carry no secret');
  // A sign-out must not disconnect the env-based key silently: the caller is told.
  s.o.env = { GOOGLE_API_KEY: 'x' };
  writeJson(file, AUTH());
  eq((await call('signOut', { provider: 'google' }, s.o)).envStill, 'GOOGLE_API_KEY', 'env variable still set is reported by name');
});

await test('setKey: validation, key only on stdin, masked errors', async () => {
  const s = sandbox();
  const rec = path.join(s.home, 'fake-zot-record.json');
  const key = `sk-${SECRET}-0123456789`;
  const badKeys = ['', '   ', 'short', 'has space-in-it', 'line\nbreak-key', 'tab\tkey-12345', `nul\u0000key-12345`, 'x'.repeat(4097), 12345678, null, undefined, ' leading-space-key', 'trailing-space-key '];
  for (const k of badKeys) {
    const r = await call('setKey', { provider: 'openai', key: k }, s.o);
    ok(r.ok === false && r.error, `key ${JSON.stringify(String(k).slice(0, 12))} must be rejected`);
  }
  for (const p of ['', 'Open AI', 'OPENAI', '-x', 'a/b', '..', 'x'.repeat(62), '--stdin', 7, null]) {
    const r = await call('setKey', { provider: p, key }, s.o);
    eq(r.ok, false, `provider ${JSON.stringify(p)} rejected`);
  }
  ok(!fs.existsSync(rec), 'zot was never started for invalid input');
  eq(s.audits.length, 0, 'nothing audited for invalid input');
  const r = await call('setKey', { provider: 'openai', key }, s.o);
  eq(r, { ok: true }, 'success shape');
  const got = JSON.parse(readRaw(rec));
  eq(got.args, ['auth', 'set', 'openai', '--stdin'], 'fixed argument list');
  ok(!got.args.join(' ').includes(key), 'key is not in argv');
  eq(got.input, key, 'key arrived on stdin, exactly');
  eq(got.envHasInput, false, 'key is not in the environment');
  eq(path.resolve(got.home), path.resolve(s.home), 'child ran against the temp ZOT_HOME');
  eq(s.audits, [{ action: 'auth.setKey', detail: { provider: 'openai' } }], 'audited without the key');
  // zot fails and echoes the key: the message comes back masked.
  const e = await call('setKey', { provider: 'echo-provider', key }, s.o);
  eq(e.ok, false, 'failure reported');
  ok(e.error.includes('validation failed') && e.error.includes('***') && !e.error.includes(key) && !e.error.includes(SECRET), 'message kept, key masked');
  const e2 = await call('setKey', { provider: 'bad-provider', key }, s.o);
  eq([e2.ok, e2.error], [false, 'unknown provider'], "zot's own message is passed on");
  eq(s.audits.length, 1, 'failures are not audited as success');
  // Boundaries.
  eq((await call('setKey', { provider: 'a', key: '12345678' }, s.o)).ok, true, '8 characters accepted');
  eq((await call('setKey', { provider: 'a.b_c-d', key: 'k'.repeat(4096) }, s.o)).ok, true, '4096 characters accepted');
  // zot missing.
  const miss = await call('setKey', { provider: 'openai', key }, { ...s.o, zotPath: path.join(s.root, 'no-such-zot.exe'), zotPrefixArgs: [] });
  eq([miss.ok, miss.notFound], [false, true], 'missing zot is a clear error');
  ok(!JSON.stringify(miss).includes(SECRET), 'no key in the not-found error');
  eq(cfg.maskSecret(`bad ${key} and again ${key}`, key), 'bad *** and again ***', 'maskSecret replaces every occurrence');
});

await test('overview and models: version, parsing, 5 minute cache, zot missing', async () => {
  const s = sandbox();
  const v = await call('overview', {}, s.o);
  eq([v.ok, v.zot.found, v.zot.version, v.gh, path.resolve(v.home)], [true, true, '9.9.9', null, path.resolve(s.home)], 'overview');
  const m1 = await call('models', {}, s.o);
  ok(m1.ok, m1.error);
  eq(m1.models, [
    { provider: 'anthropic', id: 'm-one', name: 'Model One', reasoning: true, context_window: 200000, max_output: 8000, source: 'catalog' },
    { provider: 'my-co', id: 'm-two', name: 'm-two', reasoning: false, context_window: 32768, max_output: 4096, source: 'live' },
  ], 'garbage rows dropped, empty name falls back to the id');
  await call('models', {}, s.o);
  eq(readRaw(path.join(s.home, 'calls.txt')), '1', 'second call is served from the cache');
  await call('models', { refresh: true }, s.o);
  eq(readRaw(path.join(s.home, 'calls.txt')), '2', 'refresh runs zot again');
  const [a, b] = await Promise.all([call('models', { refresh: true }, s.o), call('models', { refresh: true }, s.o)]);
  ok(a.ok && b.ok, 'parallel refreshes resolve');
  eq(readRaw(path.join(s.home, 'calls.txt')), '3', 'parallel refreshes share one zot run');
  const none = { ...s.o, zotPath: path.join(s.root, 'missing', 'zot.exe'), zotPrefixArgs: [] };
  const v2 = await call('overview', {}, none);
  eq([v2.ok, v2.zot.found, v2.zot.version], [true, false, null], 'overview reports a missing zot');
  const m2 = await call('models', {}, none);
  eq([m2.ok, m2.notFound], [false, true], 'models reports a missing zot');
});

await test('login: testing mode opens nothing, watcher emits cfg:authChanged, dispose stops it', async () => {
  const s = sandbox();
  const o = { ...s.o, pollMs: 60, watchMs: 20000 };
  eq((await call('login', { provider: 'openai' }, o)).ok, false, 'a key-only provider has no subscription sign-in');
  eq((await call('login', { provider: 'x; rm -rf' }, o)).ok, false, 'unknown provider rejected');
  const r = await call('login', { provider: 'anthropic' }, o);
  eq(r, { ok: true, opened: false }, 'testing: nothing is opened');
  await new Promise(res => setTimeout(res, 250));
  eq(s.events.length, 0, 'no event while nothing changes');
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { oauth: { access_token: `${SECRET}-new` } } });
  const until = Date.now() + 5000;
  while (!s.events.length && Date.now() < until) await new Promise(res => setTimeout(res, 40));
  eq(s.events[0], { channel: 'cfg:authChanged', payload: { provider: 'anthropic' } }, 'event emitted once the sign-in appears');
  ok(!JSON.stringify(s.events).includes(SECRET), 'event carries no secret');
  cfg.dispose();
  const count = s.events.length;
  writeJson(path.join(s.home, 'auth.json'), {});
  await new Promise(res => setTimeout(res, 300));
  eq(s.events.length, count, 'no events after dispose');
  await call('login', { provider: 'kimi' }, o);
  eq((await call('loginCancel', {}, o)).ok, true, 'cancel stops the watcher');
  writeJson(path.join(s.home, 'auth.json'), { kimi: { oauth: { access_token: `${SECRET}-k` } } });
  await new Promise(res => setTimeout(res, 300));
  eq(s.events.length, count, 'no events after cancel');
});

/* ====================================================================== skills */
await test('skills: discovery order, precedence, duplicates, block scalars, hidden dirs, depth, link loop', async () => {
  const s = sandbox();
  const P = s.project;
  const dirs = {
    pz: path.join(P, '.zot', 'skills'), gz: path.join(s.home, 'skills'), pc: path.join(P, '.claude', 'skills'),
    gc: path.join(s.userHome, '.claude', 'skills'), pa: path.join(P, '.agents', 'skills'), ga: path.join(s.userHome, '.agents', 'skills'),
  };
  for (const [k, d] of Object.entries(dirs)) skill(path.join(d, 'dup'), `name: dup\ndescription: from ${k}`);
  skill(path.join(dirs.pz, 'folded'), 'name: folded\ndescription: >-\n  First line\n  second line\n\n  third line\nallowed-tools: [read, bash]');
  skill(path.join(dirs.gz, 'literal'), 'description: |\n  Literal one\n  literal two\nname: literal\ndisable-model-invocation: true');
  skill(path.join(dirs.gz, 'quoted'), 'name: "quoted-name"\ndescription: \'It\'\'s: quoted # not a comment\'');
  skill(path.join(dirs.gz, 'plain'), 'description: Plain text  # trailing comment\npermissions:\n  bash: ["git diff*"]');
  skill(path.join(dirs.gz, 'Nested Dir', 'Deep_One'), 'description: no name here');
  skill(path.join(dirs.gz, '.trash', 'hidden'), 'name: hidden-skill\ndescription: must not be found');
  skill(path.join(dirs.gz, 'ok', '.git', 'x'), 'name: hidden-two\ndescription: must not be found');
  write(path.join(dirs.gz, 'notskill', 'skill.md.txt'), 'x');
  write(path.join(dirs.gz, 'nofront', 'SKILL.md'), '# no frontmatter\n');
  skill(path.join(dirs.gz, 'd1', 'd2', 'd3', 'd4', 'd5', 'd6'), 'name: depth-six\ndescription: at the limit');
  skill(path.join(dirs.gz, 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'), 'name: depth-seven\ndescription: too deep');
  const looped = link(dirs.gz, path.join(dirs.gz, 'd1', 'loop'));
  const outside = path.join(s.root, 'checkout', 'linked-skill');
  skill(outside, 'name: linked\ndescription: lives elsewhere');
  const linked = link(outside, path.join(dirs.gc, 'linked'));
  link(path.join(s.root, 'nowhere'), path.join(dirs.gc, 'dangling'));
  // The project folder is also reachable as a global folder alias: a file must be listed once.
  const started = Date.now();
  const r = await call('skills', { cwd: P }, s.o);
  ok(r.ok, r.error);
  ok(Date.now() - started < 15000, 'scan finishes quickly despite the link loop');
  const by = (name) => r.skills.filter(x => x.name === name);
  const dups = by('dup');
  eq(dups.map(x => `${x.scope}/${x.flavour}`), ['project/zot', 'global/zot', 'project/claude', 'global/claude', 'project/agents', 'global/agents'], 'documented priority order');
  eq(dups[0].shadowedBy, undefined, 'the first one wins');
  ok(dups.slice(1).every(x => x.shadowedBy === dups[0].path), 'the others are marked as shadowed by the winner');
  eq(dups[0].description, 'from pz', 'winner description');
  eq(by('folded')[0].description, 'First line second line third line', 'folded block joined with spaces');
  eq([by('literal')[0].description, by('literal')[0].modelInvocation], ['Literal one literal two', false], 'literal block and disable-model-invocation');
  eq(by('quoted-name')[0].description, "It's: quoted # not a comment", 'quoted scalars');
  eq(by('plain')[0].description, 'Plain text', 'trailing comment stripped, name from the folder');
  eq(by('nested-dir-deep-one').length, 1, 'path-derived kebab-case name for nested folders');
  eq(by('hidden-skill').length + by('hidden-two').length, 0, 'hidden folders are skipped');
  eq([by('nofront').length, by('nofront')[0].valid, by('nofront')[0].description], [1, false, ''], 'a file without frontmatter is listed as invalid');
  eq([by('depth-six').length, by('depth-seven').length], [1, 0], 'depth cap of 6');
  if (linked) eq([by('linked').length, by('linked')[0].flavour], [1, 'claude'], 'a linked skill folder is followed');
  if (looped) eq(by('literal').length, 1, 'the loop does not produce duplicates');
  eq(new Set(r.skills.map(x => x.path.toLowerCase())).size, r.skills.length, 'every file listed once');
  for (const x of r.skills) ok(path.basename(x.path) === 'SKILL.md' && x.dir === path.dirname(x.path) && typeof x.enabled === 'boolean' && ['project', 'global'].includes(x.scope) && ['zot', 'claude', 'agents'].includes(x.flavour), `shape of ${x.name}`);
  ok(!JSON.stringify(r).includes('_root'), 'internal fields are not returned');
  const g = await call('skills', {}, s.o);
  ok(g.skills.every(x => x.scope === 'global') && g.skills.some(x => x.name === 'dup' && !x.shadowedBy), 'without a project only global folders are read');
  eq(cfg.parseFrontmatter('no frontmatter').has, false, 'parseFrontmatter without a header');
  eq(cfg.parseFrontmatter('---\nname: a\ndescription: |+\n  x\n\n  y\n---').description, 'x y', 'keep-chomping indicator');
  eq(cfg.parseFrontmatter('\uFEFF---\r\nname: crlf\r\ndescription: win\r\n---\r\n').name, 'crlf', 'BOM and CRLF');
});

await test('skills: file cap of 2000', async () => {
  const s = sandbox();
  const base = path.join(s.home, 'skills');
  for (let i = 0; i < 2010; i++) write(path.join(base, `s${String(i).padStart(4, '0')}`, 'SKILL.md'), `---\nname: s${i}\ndescription: d\n---\n`);
  const r = await call('skills', {}, s.o);
  eq([r.ok, r.skills.length, r.truncated], [true, 2000, true], 'capped and flagged');
});

await test('skills: enable and disable round trip through skill_exclude, readSkill allow-list', async () => {
  const s = sandbox();
  const cfile = path.join(s.home, 'config.json');
  writeJson(cfile, { theme: 'dark', skill_exclude: ['~/.claude/skills/synced', ''] });
  const a = path.join(s.home, 'skills', 'alpha');
  const b = path.join(s.project, '.zot', 'skills', 'alpha');
  skill(a, 'name: alpha\ndescription: global alpha', 'GLOBAL BODY\n');
  skill(b, 'name: alpha\ndescription: project alpha');
  skill(path.join(s.userHome, '.claude', 'skills', 'synced', 'one'), 'name: one\ndescription: synced one');
  write(path.join(s.home, 'skills', 'SKILL.md'), '---\nname: rootskill\ndescription: sits in the root\n---\n');
  const list = async () => (await call('skills', { cwd: s.project }, s.o)).skills;
  let l = await list();
  const find = (ll, p) => ll.find(x => x.path === path.join(p, 'SKILL.md'));
  eq([find(l, b).enabled, find(l, b).shadowedBy, find(l, a).shadowedBy], [true, undefined, path.join(b, 'SKILL.md')], 'project copy wins');
  const one = l.find(x => x.name === 'one');
  eq([one.enabled, one.excludedBy], [false, '~/.claude/skills/synced'], 'home-relative exclusion of a whole tree');
  // Disable the winner: the lower-priority copy takes over.
  const off = await call('setSkillEnabled', { path: find(l, b).path, enabled: false, cwd: s.project }, s.o);
  ok(off.ok, off.error);
  eq(readJ(cfile).skill_exclude, ['~/.claude/skills/synced', '', b], 'the skill folder is appended, other entries stay');
  eq(readJ(cfile).theme, 'dark', 'unknown keys kept');
  l = await list();
  eq([find(l, b).enabled, find(l, a).enabled, find(l, a).shadowedBy], [false, true, undefined], 'excluded copy lets the global one win');
  await call('setSkillEnabled', { path: find(l, b).path, enabled: false, cwd: s.project }, s.o);
  eq(readJ(cfile).skill_exclude.length, 3, 'disabling twice adds nothing');
  const on = await call('setSkillEnabled', { path: find(l, b).path, enabled: true, cwd: s.project }, s.o);
  ok(on.ok, on.error);
  eq(readJ(cfile).skill_exclude, ['~/.claude/skills/synced', ''], 'round trip restores the list');
  l = await list();
  eq(find(l, b).enabled, true, 'enabled again');
  // A skill inside an excluded tree cannot be switched on alone: clear message, nothing written.
  const tree = await call('setSkillEnabled', { path: one.path, enabled: true, cwd: s.project }, s.o);
  ok(tree.ok === false && tree.error.includes('~/.claude/skills/synced'), 'tree exclusion explained');
  // A SKILL.md directly in the skills folder is excluded as a file, not as the whole folder.
  const rootSkill = l.find(x => x.name === 'rootskill');
  await call('setSkillEnabled', { path: rootSkill.path, enabled: false, cwd: s.project }, s.o);
  eq(readJ(cfile).skill_exclude[2], rootSkill.path, 'file path stored for a root-level skill');
  l = await list();
  eq([l.find(x => x.name === 'rootskill').enabled, find(l, a).enabled], [false, true], 'neighbours stay on');
  // Unknown paths are refused.
  for (const p of [path.join(s.home, 'auth.json'), path.join(a, '..', '..', 'auth.json'), 'SKILL.md', '', 5]) eq((await call('setSkillEnabled', { path: p, enabled: false, cwd: s.project }, s.o)).ok, false, `setSkillEnabled refuses ${p}`);
  eq((await call('setSkillEnabled', { path: find(l, a).path, enabled: 'yes' }, s.o)).ok, false, 'enabled must be boolean');
  // readSkill
  const rd = await call('readSkill', { path: find(l, a).path, cwd: s.project }, s.o);
  ok(rd.ok && rd.text.includes('GLOBAL BODY') && rd.truncated === false, 'reads a discovered skill');
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { api_key: `${SECRET}-x` } });
  write(path.join(s.root, 'elsewhere', 'SKILL.md'), `---\nname: x\ndescription: ${SECRET}\n---\n`);
  for (const p of [path.join(s.home, 'auth.json'), path.join(a, '..', '..', 'auth.json'), path.join(s.root, 'elsewhere', 'SKILL.md'), path.join(a, 'SKILL.md', '..', '..', '..', 'config.json'), '', null]) {
    const x = await call('readSkill', { path: p, cwd: s.project }, s.o);
    eq(x.ok, false, `readSkill refuses ${p}`);
  }
  write(path.join(s.home, 'skills', 'big', 'SKILL.md'), `---\nname: big\ndescription: big\n---\n${'x'.repeat(300 * 1024)}`);
  const big = await call('readSkill', { path: path.join(s.home, 'skills', 'big', 'SKILL.md') }, s.o);
  eq([big.ok, big.truncated, Buffer.byteLength(big.text) <= 200 * 1024], [true, true, true], '200 KB cap');
});

/* ====================================================================== MCP */
await test('mcp: merge rules, partial project override, conflicts, names only', async () => {
  const s = sandbox();
  const uf = path.join(s.home, 'mcp.json');
  const pf = path.join(s.project, '.zot', 'mcp.json');
  writeJson(uf, { mcpServers: {
    filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '.'], env: { FS_TOKEN: `${SECRET}-env`, OTHER: '${OTHER}' }, cwd: 'sub' },
    docs: { url: `https://docs.example.com/mcp?key=${SECRET}`, headers: { Authorization: `Bearer ${SECRET}-hdr`, 'X-Org': `${SECRET}-org` }, exposure: 'direct', oauth: { clientSecret: `${SECRET}-oauth` } },
    replaced: { command: 'old-cmd', env: { OLD: `${SECRET}-old` }, enabled: false },
    partial: { command: 'keep-cmd', args: ['a'], env: { KEEP: `${SECRET}-keep` }, exposure: 'direct' },
    legacy: { type: 'sse', url: 'http://localhost:9/sse' },
    explicit: { transport: 'streamable-http', url: 'http://localhost:8/mcp' },
    'my-server': { command: 'one' },
    my_server: { command: 'two' },
    broken: { enabled: true },
    off: { command: 'x', enabled: false, exposure: 'hidden' },
  }, somethingElse: 1 });
  writeJson(pf, { mcpServers: {
    replaced: { url: 'https://new.example.com/mcp' },
    partial: { enabled: false, exposure: 'hidden' },
    projonly: { command: 'proj-cmd', args: ['--flag', 'two words'] },
  } });
  const r = await call('mcp', { cwd: s.project }, s.o);
  ok(r.ok, r.error);
  const g = (nm) => r.servers.find(x => x.name === nm);
  eq(r.servers.map(x => x.name), ['broken', 'docs', 'explicit', 'filesystem', 'legacy', 'my-server', 'my_server', 'off', 'partial', 'projonly', 'replaced'], 'all names, sorted');
  eq([g('filesystem').scope, g('filesystem').transport, g('filesystem').command, g('filesystem').args, g('filesystem').envNames, g('filesystem').enabled, g('filesystem').exposure, g('filesystem').overridden],
    ['user', 'stdio', 'npx', ['-y', '@modelcontextprotocol/server-filesystem', '.'], ['FS_TOKEN', 'OTHER'], true, 'deferred', false], 'stdio server');
  eq([g('docs').transport, g('docs').headerNames, g('docs').exposure, g('docs').url], ['http', ['Authorization', 'X-Org'], 'direct', 'https://docs.example.com/mcp?key=***'], 'http server: header names only, query value masked');
  eq([g('legacy').transport, g('explicit').transport], ['sse', 'http'], 'explicit transports');
  // A project entry with its own url replaces the user entry completely.
  eq([g('replaced').scope, g('replaced').file, g('replaced').transport, g('replaced').url, g('replaced').command, g('replaced').envNames, g('replaced').enabled, g('replaced').overridden, g('replaced').override],
    ['project', pf, 'http', 'https://new.example.com/mcp', '', [], true, true, 'replace'], 'replace override');
  // A project entry without command/url/type/transport only changes enabled and exposure.
  eq([g('partial').scope, g('partial').file, g('partial').command, g('partial').args, g('partial').envNames, g('partial').enabled, g('partial').exposure, g('partial').overridden, g('partial').override, g('partial').editScope],
    ['user', uf, 'keep-cmd', ['a'], ['KEEP'], false, 'hidden', true, 'partial', 'project'], 'partial override keeps the user definition');
  eq([g('projonly').scope, g('projonly').args, g('projonly').overridden], ['project', ['--flag', 'two words'], false], 'project-only server');
  eq([g('my-server').problem, g('my_server').conflictWith], [undefined, 'my-server'], 'the later name in lexical order is the skipped one');
  ok(g('broken').problem, 'an entry without command or url is flagged');
  eq([g('off').enabled, g('off').exposure], [false, 'hidden'], 'disabled server');
  for (const x of r.servers) ok(['user', 'project'].includes(x.scope) && ['stdio', 'http', 'sse'].includes(x.transport) && Array.isArray(x.args) && Array.isArray(x.envNames) && Array.isArray(x.headerNames) && typeof x.overridden === 'boolean' && !('env' in x) && !('headers' in x), `shape of ${x.name}`);
  ok(!JSON.stringify(r).includes(SECRET), 'no env or header value in the result');
  const u = await call('mcp', {}, s.o);
  eq([u.servers.length, u.projectFile, u.servers.find(x => x.name === 'partial').enabled], [10, null, true], 'without a project only the user file counts');
});

await test('mcp: add validation, name normalisation conflict, secrets never written', async () => {
  const s = sandbox();
  const uf = path.join(s.home, 'mcp.json');
  writeJson(uf, { mcpServers: { 'my-server': { command: 'one', custom: { keep: true } } }, top: 'keep' });
  const base = { scope: 'user', transport: 'stdio', command: 'npx -y pkg', exposure: 'deferred' };
  const before = readRaw(uf);
  const bad = [
    [{ ...base, name: '' }, 'empty name'], [{ ...base, name: 'has space' }, 'space'], [{ ...base, name: 'a'.repeat(41) }, 'too long'], [{ ...base, name: 'dot.name' }, 'dot'], [{ ...base, name: 'ü' }, 'non-ascii'],
    [{ ...base, name: 'my-server' }, 'duplicate'], [{ ...base, name: 'my_server' }, 'normalisation conflict'],
    [{ ...base, name: 'ok', scope: 'team' }, 'bad scope'], [{ ...base, name: 'ok', scope: 'project' }, 'project scope without cwd'], [{ ...base, name: 'ok', scope: 'project', cwd: 'relative\\path' }, 'relative cwd'],
    [{ ...base, name: 'ok', transport: 'pipe' }, 'bad transport'], [{ ...base, name: 'ok', command: '' }, 'empty command'], [{ ...base, name: 'ok', command: '   ' }, 'blank command'],
    [{ ...base, name: 'ok', command: 'npx "unclosed' }, 'unclosed quote'], [{ ...base, name: 'ok', command: 'a\nb' }, 'newline in command'], [{ ...base, name: 'ok', exposure: 'public' }, 'bad exposure'],
    [{ ...base, name: 'ok', tokenEnvVar: 'TOKEN' }, 'token on stdio'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: '' }, 'empty url'], [{ scope: 'user', name: 'ok', transport: 'http', url: 'ftp://x/y' }, 'ftp'], [{ scope: 'user', name: 'ok', transport: 'http', url: 'file:///c:/x' }, 'file url'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: 'javascript:alert(1)' }, 'javascript url'], [{ scope: 'user', name: 'ok', transport: 'http', url: 'not a url' }, 'not a url'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: `https://u:${SECRET}@x.example/mcp` }, 'credentials in url'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: 'https://x.example/mcp', tokenEnvVar: `sk-${SECRET}-pasted-token` }, 'pasted token instead of a name'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: 'https://x.example/mcp', tokenEnvVar: '1BAD' }, 'env name starting with a digit'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: 'https://x.example/mcp', tokenEnvVar: 'HAS SPACE' }, 'env name with a space'],
    [{ scope: 'user', name: 'ok', transport: 'http', url: 'https://x.example/mcp', tokenEnvVar: '${X}' }, 'env reference syntax instead of a name'],
  ];
  for (const [p, what] of bad) {
    const r = await call('mcpAdd', p, s.o);
    ok(r.ok === false && r.error, `${what} must be rejected`);
  }
  eq(readRaw(uf), before, 'rejected adds wrote nothing');
  ok(!readRaw(uf).includes(SECRET), 'a pasted secret never reaches the file');
  const a = await call('mcpAdd', { scope: 'user', name: 'cmd', transport: 'stdio', command: '  "C:\\Program Files\\node\\node.exe"  server.js --root \'a b\' --empty "" plain\\path "say \\"hi\\""  ', exposure: 'direct' }, s.o);
  ok(a.ok, a.error);
  let j = readJ(uf);
  eq(j.mcpServers.cmd, { command: 'C:\\Program Files\\node\\node.exe', args: ['server.js', '--root', 'a b', '--empty', '', 'plain\\path', 'say "hi"'], exposure: 'direct' }, 'quote-aware split, no shell');
  const h = await call('mcpAdd', { scope: 'user', name: 'remote', transport: 'http', url: 'https://x.example/mcp', tokenEnvVar: 'DOCS_TOKEN' }, s.o);
  ok(h.ok, h.error);
  j = readJ(uf);
  eq(j.mcpServers.remote, { url: 'https://x.example/mcp', headers: { Authorization: 'Bearer ${DOCS_TOKEN}' } }, 'token stored as a ${VARIABLE} reference, deferred exposure left implicit');
  const e = await call('mcpAdd', { scope: 'user', name: 'events', transport: 'sse', url: 'http://localhost:7/sse', exposure: 'hidden' }, s.o);
  ok(e.ok, e.error);
  j = readJ(uf);
  eq(j.mcpServers.events, { url: 'http://localhost:7/sse', transport: 'sse', exposure: 'hidden' }, 'sse entry');
  eq([j.top, j.mcpServers['my-server']], ['keep', { command: 'one', custom: { keep: true } }], 'other entries and unknown fields untouched');
  // A project add is checked against the user file too.
  const c = await call('mcpAdd', { scope: 'project', cwd: s.project, name: 'my_server', transport: 'stdio', command: 'x' }, s.o);
  eq(c.ok, false, 'project name colliding with a user server is rejected');
  const p = await call('mcpAdd', { scope: 'project', cwd: s.project, name: 'proj', transport: 'stdio', command: 'x' }, s.o);
  ok(p.ok && fs.existsSync(path.join(s.project, '.zot', 'mcp.json')), 'project file is created with its folder');
  eq(readJ(path.join(s.project, '.zot', 'mcp.json')), { mcpServers: { proj: { command: 'x' } } }, 'project file content');
  eq(s.audits.filter(x => x.action === 'mcp.add').length, 4, 'adds are audited');
  eq(cfg.splitCommand('a  b').words, ['a', 'b'], 'splitter collapses whitespace');
  eq(cfg.splitCommand('$(rm -rf x) `id` ; && | > out %PATH% $HOME').words, ['$(rm', '-rf', 'x)', '`id`', ';', '&&', '|', '>', 'out', '%PATH%', '$HOME'], 'shell syntax stays literal text');
});

await test('mcp: set and remove round trip keeps unknown fields', async () => {
  const s = sandbox();
  const uf = path.join(s.home, 'mcp.json');
  const pf = path.join(s.project, '.zot', 'mcp.json');
  const entry = { command: 'npx', args: ['-y', 'x'], env: { TOKEN: `${SECRET}-t` }, connectTimeout: 5, toolExposure: { 'issue_*': 'deferred' }, oauth: { clientId: 'c', scopes: ['read'] }, futureField: { a: [1, 2] } };
  writeJson(uf, { $schema: 'x', mcpServers: { one: entry, two: { url: 'https://two.example/mcp', headers: { Authorization: `Bearer ${SECRET}` } } }, extra: [1] });
  const r1 = await call('mcpSet', { scope: 'user', name: 'one', enabled: false }, s.o);
  ok(r1.ok, r1.error);
  let j = readJ(uf);
  eq(j.mcpServers.one, { ...entry, enabled: false }, 'only enabled was added');
  await call('mcpSet', { scope: 'user', name: 'one', exposure: 'direct', enabled: true }, s.o);
  j = readJ(uf);
  eq(j.mcpServers.one, { ...entry, enabled: true, exposure: 'direct' }, 'both fields changed, everything else kept');
  eq([j.$schema, j.extra, j.mcpServers.two.headers.Authorization], ['x', [1], `Bearer ${SECRET}`], 'other servers and top-level keys kept');
  for (const p of [{ scope: 'user', name: 'one' }, { scope: 'user', name: 'one', enabled: 'no' }, { scope: 'user', name: 'one', exposure: 'loud' }, { scope: 'user', name: 'ghost', enabled: false }, { scope: 'user', name: '', enabled: false }, { scope: 'nope', name: 'one', enabled: false }]) {
    eq((await call('mcpSet', p, s.o)).ok, false, `mcpSet rejects ${JSON.stringify(p)}`);
  }
  ok(!('ghost' in readJ(uf).mcpServers), 'no entry is invented in the user file');
  // Turning a user server off for one project stores a partial override in the project file.
  const r2 = await call('mcpSet', { scope: 'project', cwd: s.project, name: 'two', enabled: false }, s.o);
  ok(r2.ok, r2.error);
  eq(readJ(pf), { mcpServers: { two: { enabled: false } } }, 'partial override written to the project file');
  let v = (await call('mcp', { cwd: s.project }, s.o)).servers.find(x => x.name === 'two');
  eq([v.enabled, v.override, v.scope, v.url], [false, 'partial', 'user', 'https://two.example/mcp'], 'merged view shows the override');
  eq((await call('mcp', {}, s.o)).servers.find(x => x.name === 'two').enabled, true, 'the user setting itself is unchanged');
  eq((await call('mcpSet', { scope: 'project', cwd: s.project, name: 'ghost', enabled: false }, s.o)).ok, false, 'no override for a server that does not exist');
  // Removing the override restores inheritance.
  const r3 = await call('mcpRemove', { scope: 'project', cwd: s.project, name: 'two' }, s.o);
  ok(r3.ok, r3.error);
  v = (await call('mcp', { cwd: s.project }, s.o)).servers.find(x => x.name === 'two');
  eq([v.enabled, v.overridden], [true, false], 'override removed');
  const r4 = await call('mcpRemove', { scope: 'user', name: 'one' }, s.o);
  ok(r4.ok, r4.error);
  j = readJ(uf);
  eq([Object.keys(j.mcpServers), j.$schema, j.extra], [['two'], 'x', [1]], 'only the chosen server was removed');
  eq((await call('mcpRemove', { scope: 'user', name: 'one' }, s.o)).ok, false, 'removing twice reports that it is gone');
  eq((await call('mcpRemove', { scope: 'user', name: '__proto__' }, s.o)).ok, false, 'odd names are harmless');
  ok(readRaw(uf).endsWith('}\n') && readRaw(uf).includes('\n  "mcpServers": {\n    "two": {'), 'formatting conventions');
  ok(fs.existsSync(`${uf}.studio-bak`), 'mcp.json got its backup');
});

/* ====================================================================== instructions */
await test('instructions: the files zot loads, and the read/write allow-list', async () => {
  const s = sandbox();
  const P = s.project;
  write(path.join(s.home, 'AGENTS.md'), '# global\n');
  write(path.join(path.dirname(P), 'AGENTS.md'), '# ancestor\n');
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { api_key: `${SECRET}-agents` } });
  write(path.join(P, 'notes.md'), 'x');
  const r = await call('instructions', { cwd: P }, s.o);
  ok(r.ok, r.error);
  eq(r.files.map(f => [f.scope, f.exists]), [['global', true], ['ancestor', true], ['project', false]], 'global first, then existing ancestors, then the project');
  eq([r.files[0].path, r.files[0].bytes, typeof r.files[0].mtime, r.files[2].path, r.files[2].bytes, r.files[2].mtime], [path.join(s.home, 'AGENTS.md'), 9, 'string', path.join(P, 'AGENTS.md'), 0, null], 'shape');
  eq((await call('instructions', {}, s.o)).files.map(f => f.scope), ['global'], 'without a project only the global file');
  const refused = [
    path.join(s.home, 'auth.json'), path.join(s.home, 'config.json'), path.join(P, 'notes.md'), path.join(P, '..', '..', '..', 'zothome', 'auth.json'),
    `${P}\\..\\..\\..\\zothome\\auth.json`, path.join(s.home, 'AGENTS.md', '..', 'auth.json'), path.join(s.home, 'sub', 'AGENTS.md'), path.join(s.root, 'AGENTS.md'),
    path.join(P, 'sub', 'AGENTS.md'), path.join(s.home, 'AGENTS.md:stream'), 'AGENTS.md', '..\\..\\AGENTS.md', '', null, 7, `${path.join(s.home, 'AGENTS.md')}\u0000.txt`,
  ];
  for (const p of refused) {
    const a = await call('readText', { path: p, cwd: P }, s.o);
    eq(a.ok, false, `readText refuses ${p}`);
    const b = await call('writeText', { path: p, cwd: P, text: 'pwned' }, s.o);
    eq(b.ok, false, `writeText refuses ${p}`);
  }
  eq(readJ(path.join(s.home, 'auth.json')).anthropic.api_key, `${SECRET}-agents`, 'auth.json untouched');
  eq(readRaw(path.join(P, 'notes.md')), 'x', 'other files untouched');
  ok(!fs.existsSync(path.join(P, 'sub')), 'no folder was created by a refused write');
  // Without cwd the project file is not on the list either.
  eq((await call('readText', { path: path.join(P, 'AGENTS.md') }, s.o)).ok, false, 'project file refused when no project is given');
  const g = await call('readText', { path: path.join(s.home, 'AGENTS.md') }, s.o);
  eq([g.ok, g.text, g.exists], [true, '# global\n', true], 'reads the global file');
  const m = await call('readText', { path: path.join(P, 'AGENTS.md'), cwd: P }, s.o);
  eq([m.ok, m.text, m.exists], [true, '', false], 'a missing allowed file reads as empty');
  const w = await call('writeText', { path: path.join(P, 'AGENTS.md'), cwd: P, text: '# Project rules\n\n- ünïcode ok\n' }, s.o);
  ok(w.ok && w.bytes > 10 && typeof w.mtime === 'string', w.error);
  eq(readRaw(path.join(P, 'AGENTS.md')), '# Project rules\n\n- ünïcode ok\n', 'text written exactly');
  const anc = await call('writeText', { path: path.join(path.dirname(P), 'AGENTS.md'), cwd: P, text: '# ancestor v2\n' }, s.o);
  ok(anc.ok, 'an existing ancestor file can be edited');
  // a file outside ZOT_HOME keeps its backup in ZOT_HOME\studio-backups, never next to it (git add -A would pick it up)
  ok(!fs.existsSync(path.join(path.dirname(P), 'AGENTS.md.studio-bak')), 'no backup copy inside the project tree');
  const bks = fs.readdirSync(path.join(s.home, 'studio-backups'));
  eq(bks.length, 1, 'one backup in studio-backups');
  eq(readRaw(path.join(s.home, 'studio-backups', bks[0])), '# ancestor\n', 'one-generation backup of the previous text');
  // Global file in a ZOT_HOME that does not exist yet: the folder is created.
  const s2 = sandbox();
  fs.rmSync(s2.home, { recursive: true });
  const c = await call('writeText', { path: path.join(s2.home, 'AGENTS.md'), text: 'hi' }, s2.o);
  ok(c.ok && readRaw(path.join(s2.home, 'AGENTS.md')) === 'hi', 'parent folder created');
  eq((await call('writeText', { path: path.join(P, 'AGENTS.md'), cwd: P, text: 'x'.repeat(400 * 1024 + 1) }, s.o)).ok, false, 'more than 400 KB refused');
  eq((await call('writeText', { path: path.join(P, 'AGENTS.md'), cwd: P, text: 5 }, s.o)).ok, false, 'text must be a string');
  eq((await call('writeText', { path: path.join(P, 'AGENTS.md'), cwd: P, text: 'new', baseMtime: '2001-01-01T00:00:00.000Z' }, s.o)).conflict, true, 'a file changed elsewhere is not overwritten');
  eq(readRaw(path.join(P, 'AGENTS.md')), '# Project rules\n\n- ünïcode ok\n', 'still the saved text');
  // A link called AGENTS.md that points at another file is not followed.
  const s3 = sandbox();
  writeJson(path.join(s3.home, 'auth.json'), { openai: { api_key: `${SECRET}-link` } });
  let made = false;
  try { fs.symlinkSync(path.join(s3.home, 'auth.json'), path.join(s3.project, 'AGENTS.md'), 'file'); made = true; } catch { /* no symlink privilege on this machine */ }
  if (made) {
    eq((await call('readText', { path: path.join(s3.project, 'AGENTS.md'), cwd: s3.project }, s3.o)).ok, false, 'link to auth.json is not read');
    eq((await call('writeText', { path: path.join(s3.project, 'AGENTS.md'), cwd: s3.project, text: 'x' }, s3.o)).ok, false, 'link to auth.json is not written');
    eq(readJ(path.join(s3.home, 'auth.json')).openai.api_key, `${SECRET}-link`, 'target untouched');
  }
});

/* ====================================================================== studio settings */
await test('studio settings: defaults, validation, unknown keys rejected', async () => {
  const s = sandbox();
  const g = await call('studioGet', {}, s.o);
  eq(g, { ok: true, settings: {
    'quality.responsive': true, 'quality.seo': true, 'quality.a11y': true, 'quality.blockCommitOnFail': false, 'git.confirmPushDefault': true, 'git.confirmMerge': true,
    'git.protectedBranches': ['main', 'master'], 'git.branchPattern': '', 'tools.blocked': [], 'run.noMcp': false, 'dev.autoStart': false, 'dev.lan': true,
    'notify.finished': true, 'notify.failed': true, 'notify.onlyWhenUnfocused': true, 'budget.task': 0, 'run.codemode': false, 'run.maxSteps': 0, 'review.auto': false, 'git.secretGuard': true, 'context.awareness': true, 'context.alerts': true, 'prompts': [], 'data.crashRecovery': true, 'data.backupFolder': '', 'data.autoBackup': true, 'data.keepBackups': 10, 'update.channel': 'stable', 'zot.autoUpdate': true } }, 'defaults');
  const bad = [
    { 'quality.seo': 'yes' }, { 'git.protectedBranches': 'main' }, { 'git.protectedBranches': ['ok', 5] }, { 'git.protectedBranches': ['has space'] }, { 'git.branchPattern': 7 }, { 'git.branchPattern': 'a b' },
    { 'zot.autoUpdate': 'yes' }, { 'tools.blocked': ['Bad Tool'] }, { 'tools.blocked': 'bash' }, { 'run.noMcp': 1 }, { 'data.keepBackups': 0 }, { 'data.keepBackups': 1.5 }, { 'data.keepBackups': '7' }, { 'data.keepBackups': 101 }, { 'data.autoBackup': 1 }, { 'data.backupFolder': 'relative/x' }, { 'data.backupFolder': 5 }, { 'data.autoBackupDays': 7 }, { 'update.channel': 'nightly' }, { 'update.channel': true },
    { 'unknown.key': true }, { zotPath: 'evil.exe' }, { 'quality.seo': false, nope: 1 }, {}, null,
    { 'budget.task': -1 }, { 'run.maxSteps': 2.5 }, { 'prompts': [{ name: '', text: 'x' }] }, { 'prompts': 'x' }, { 'git.secretGuard': 'no' }, { 'context.awareness': 'yes' },
    { 'update.folder': 'C:\\x' }, // the shared update folder was replaced by GitHub Releases: the old key is unknown now
  ];
  for (const p of bad) eq((await call('studioSet', { patch: p }, s.o)).ok, false, `rejects ${JSON.stringify(p)}`);
  eq(s.store.size, 0, 'rejected patches store nothing, including the valid half of a mixed patch');
  const r = await call('studioSet', { patch: { 'quality.seo': false, 'git.protectedBranches': ['main', 'release/*', 'main'], 'tools.blocked': ['bash', 'powershell'], 'data.keepBackups': 3, 'git.branchPattern': 'feature/{slug}' } }, s.o);
  ok(r.ok, r.error);
  eq([r.settings['quality.seo'], r.settings['git.protectedBranches'], r.settings['tools.blocked'], r.settings['data.keepBackups'], r.settings['git.branchPattern'], r.settings['quality.a11y']],
    [false, ['main', 'release/*'], ['bash', 'powershell'], 3, 'feature/{slug}', true], 'stored and returned, duplicates removed');
  eq(s.store.get('tools.blocked'), ['bash', 'powershell'], 'persisted under the fixed key name');
  s.store.set('dev.lan', 'garbage');
  eq((await call('studioGet', {}, s.o)).settings['dev.lan'], true, 'a corrupt stored value reads as the default');
  eq((await call('studioGet', {}, { home: s.home })).ok, false, 'no settings store: clear error instead of a crash');
});

/* ====================================================================== data */
await test('data: info, backup excludes credentials, keeps the newest 10, audit log tolerant', async () => {
  const s = sandbox();
  const sess = path.join(s.home, 'sessions');
  write(path.join(sess, 'C--proj', 'a.jsonl'), '{"a":1}\n');
  write(path.join(sess, 'C--proj', 'b.jsonl'), '{"b":2}\n{"b":3}\n');
  write(path.join(sess, 'named', 'deep', 'c.jsonl'), 'x');
  write(path.join(sess, 'index.json'), '{}');
  write(path.join(sess, 'auth.json'), `{"k":"${SECRET}-in-sessions"}`);
  writeJson(path.join(s.home, 'auth.json'), { anthropic: { api_key: `${SECRET}-home` } });
  writeJson(path.join(s.home, 'mcp-auth.json'), { t: `${SECRET}-mcp` });
  writeJson(path.join(s.userData, 'studio-state.json'), { titles: { a: 'b' } });
  writeJson(path.join(s.userData, 'auth.json'), { t: `${SECRET}-ud` });
  writeJson(path.join(s.userData, 'mcp-auth.json'), { t: `${SECRET}-ud2` });
  write(path.join(s.userData, 'Cache', 'big.bin'), 'cache');
  const i = await call('dataInfo', {}, s.o);
  eq([i.ok, i.sessionsDir, i.sessionCount, i.sessionBytes > 20, i.studioDir, i.backupsDir, i.backups], [true, sess, 3, true, s.userData, path.join(s.userData, 'backups'), []], 'dataInfo');
  const b = await call('backupNow', {}, s.o);
  ok(b.ok, b.error);
  ok(b.folder.startsWith(path.join(s.userData, 'backups') + path.sep) && /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(path.basename(b.folder)), 'folder named by ISO date-time');
  const all = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else all.push(path.relative(b.folder, f).replace(/\\/g, '/')); } };
  walk(b.folder);
  eq(all.sort(), ['backup.json', 'sessions/C--proj/a.jsonl', 'sessions/C--proj/b.jsonl', 'sessions/index.json', 'sessions/named/deep/c.jsonl', 'studio/studio-state.json'], 'exactly the sessions and the Studio state');
  ok(all.every(f => !/auth\.json/i.test(f)), 'auth.json and mcp-auth.json are never copied');
  ok(all.every(f => !fs.readFileSync(path.join(b.folder, f), 'utf8').includes(SECRET)), 'no credential text anywhere in the backup');
  eq(readRaw(path.join(b.folder, 'sessions', 'C--proj', 'b.jsonl')), '{"b":2}\n{"b":3}\n', 'content copied exactly');
  eq([b.files, b.skipped >= 1], [5, true], 'counts');
  ok(fs.readdirSync(path.join(s.userData, 'backups')).every(f => !f.endsWith('.partial')), 'no partial folder left');
  // Older backups plus foreign folders: only the oldest of our own are removed.
  const bdir = path.join(s.userData, 'backups');
  for (let d = 1; d <= 12; d++) write(path.join(bdir, `2020-01-${String(d).padStart(2, '0')}T10-00-00-000Z`, 'sessions', 'x.jsonl'), 'old');
  write(path.join(bdir, 'my-own-folder', 'keep.txt'), 'mine');
  write(path.join(bdir, 'note.txt'), 'mine');
  const b2 = await call('backupNow', {}, s.o);
  ok(b2.ok, b2.error);
  const left = fs.readdirSync(bdir).sort();
  const ours = left.filter(f => /^\d{4}-/.test(f));
  eq(ours.length, 10, 'ten backups kept');
  ok(ours.includes(path.basename(b.folder)) && ours.includes(path.basename(b2.folder)), 'the newest are kept');
  eq(ours.slice(0, 8), ['2020-01-05', '2020-01-06', '2020-01-07', '2020-01-08', '2020-01-09', '2020-01-10', '2020-01-11', '2020-01-12'].map(d => `${d}T10-00-00-000Z`), 'the oldest four were removed');
  ok(left.includes('my-own-folder') && left.includes('note.txt'), 'folders Studio did not create are never deleted');
  eq(b2.removed.length, 4, 'removed backups are reported');
  const i2 = await call('dataInfo', {}, s.o);
  eq([i2.backups.length, i2.backups[0].file, typeof i2.backups[0].bytes, i2.backups[0].time.endsWith('Z'), i2.backups[9].name], [10, b2.folder, 'number', true, '2020-01-05T10-00-00-000Z'], 'backups listed newest first');
  const [p1, p2] = await Promise.all([call('backupNow', {}, s.o), call('backupNow', {}, s.o)]);
  eq(p1.folder, p2.folder, 'a double click makes one backup');
  // A ZOT_HOME without sessions still backs up cleanly.
  const s2 = sandbox();
  const e = await call('backupNow', {}, s2.o);
  eq([e.ok, e.files], [true, 0], 'empty backup is fine');
  eq((await call('dataInfo', {}, s2.o)).sessionCount, 0, 'no sessions');
  // openFolder in testing mode opens nothing.
  let opened = 0;
  const of = { ...s.o, openPath: () => { opened++; return ''; } };
  for (const w of ['sessions', 'studio', 'backups', 'zotHome', 'logs']) eq((await call('openFolder', { which: w }, of)).ok, true, `openFolder ${w}`);
  eq((await call('openFolder', { which: 'C:\\Windows' }, of)).ok, false, 'unknown folder names are refused');
  eq((await call('openFolder', { which: 'skill', path: path.join(s.home, 'auth.json') }, of)).ok, false, 'only discovered skill folders can be opened');
  eq(opened, 0, 'nothing is opened while testing');
  const live = await call('openFolder', { which: 'zotHome' }, { ...of, testing: false });
  eq([live.ok, live.opened, opened], [true, true, 1], 'outside tests the folder is handed to openPath');
  // audit log
  eq((await call('audit', { limit: 10 }, s2.o)).entries, [], 'no log yet: empty list');
  const lines = [
    JSON.stringify({ time: '2026-11-01T10:00:00.000Z', user: 'milos', action: 'git.push', detail: { branch: 'main' } }),
    'this is not json', '{ broken', '', '[1,2,3]', '"string"', JSON.stringify({ time: '2026-11-02T10:00:00.000Z', action: 'auth.signOut', detail: 'plain text' }),
    JSON.stringify({ noAction: true }), JSON.stringify({ ts: 1790000000000, event: 'auth.setKey', data: { provider: 'openai' } }),
  ];
  write(path.join(s.userData, 'audit.log'), lines.join('\r\n') + '\n');
  const a = await call('audit', { limit: 50 }, s.o);
  ok(a.ok, a.error);
  eq(a.entries.map(x => x.action), ['auth.setKey', 'auth.signOut', 'git.push'], 'newest first, garbage lines skipped');
  eq([a.entries[2].user, a.entries[2].detail, a.entries[1].detail, a.entries[0].detail, a.entries[0].time], ['milos', '{"branch":"main"}', 'plain text', '{"provider":"openai"}', new Date(1790000000000).toISOString()], 'fields normalised');
  ok(a.entries.every(x => typeof x.user === 'string' && typeof x.detail === 'string'), 'entry shape');
  eq((await call('audit', { limit: 2 }, s.o)).entries.length, 2, 'limit respected');
  eq((await call('audit', { limit: 'x' }, s.o)).entries.length, 3, 'a bad limit falls back to the default');
});

/* ====================================================================== backup folder, restore, daily backup */
await test('backup folder: chosen folder per computer, refused places, unreachable folder, keep count', async () => {
  const s = sandbox();
  s.o.machine = 'PC-ONE';
  write(path.join(s.home, 'sessions', 'p', 'a.jsonl'), '{"a":1}\n');
  write(path.join(s.home, 'sessions', 'auth.json'), JSON.stringify({ k: SECRET }));
  write(path.join(s.userData, 'media', 'm1.png'), 'png');
  const cloud = path.join(s.root, 'OneDrive');
  eq((await call('setBackupFolder', { path: path.join(s.root, 'nope') }, s.o)).ok, false, 'a folder that does not exist is refused');
  eq((await call('setBackupFolder', { path: 'relative' }, s.o)).ok, false, 'a relative path is refused');
  eq((await call('setBackupFolder', { path: path.join(s.home, 'sessions') }, s.o)).ok, false, 'a folder inside the chats is refused');
  eq(s.store.has('data.backupFolder'), false, 'nothing stored after refusals');
  fs.mkdirSync(cloud);
  const set = await call('setBackupFolder', { path: cloud }, s.o);
  eq([set.ok, set.folder, set.backupsDir], [true, cloud, path.join(cloud, 'Zot Studio backups', 'PC-ONE')], 'chosen folder stored, backups in a subfolder per computer');
  ok(fs.readdirSync(cloud).length === 0, 'the write test leaves nothing behind');
  const b = await call('backupNow', {}, s.o);
  ok(b.ok && b.folder.startsWith(set.backupsDir + path.sep), b.error || b.folder);
  ok(fs.existsSync(path.join(b.folder, 'media', 'm1.png')), 'attachments are in the backup');
  ok(!fs.existsSync(path.join(b.folder, 'sessions', 'auth.json')), 'auth.json is never copied');
  // Other computers' backups in the same synced folder are listed and never pruned here.
  const other = path.join(cloud, 'Zot Studio backups', 'PC-TWO');
  for (let d = 1; d <= 3; d++) write(path.join(other, `2020-02-0${d}T10-00-00-000Z`, 'sessions', 'x.jsonl'), 'two');
  for (let d = 1; d <= 3; d++) write(path.join(set.backupsDir, `2020-01-0${d}T10-00-00-000Z`, 'sessions', 'x.jsonl'), 'one');
  s.store.set('data.keepBackups', 2);
  const b2 = await call('backupNow', {}, s.o);
  ok(b2.ok, b2.error);
  eq(fs.readdirSync(set.backupsDir).length, 2, 'this computer keeps 2');
  eq(fs.readdirSync(other).length, 3, "another computer's backups are untouched");
  const info = await call('dataInfo', {}, s.o);
  eq([info.folder, info.machine, info.keep, info.auto], [cloud, 'PC-ONE', 2, true], 'dataInfo names folder, computer, keep and auto');
  eq(info.backups.filter(x => !x.mine).map(x => x.machine), ['PC-TWO', 'PC-TWO', 'PC-TWO'], 'other computer listed with its name');
  ok(info.backups.filter(x => x.mine).length === 2 && info.backups[0].file === b2.folder, 'own backups listed, newest first');
  // The folder disappears (a USB disk unplugged): a clear error, nothing created.
  fs.rmSync(cloud, { recursive: true, force: true });
  const gone = await call('backupNow', {}, s.o);
  eq([gone.ok, gone.unreachable, fs.existsSync(cloud)], [false, true, false], 'unreachable folder: error, never created anew');
  ok(/cannot be reached/.test(gone.error), gone.error);
  // Back to Studio's own folder.
  eq((await call('setBackupFolder', { path: '' }, s.o)).ok, true, 'empty path resets');
  eq((await call('dataInfo', {}, s.o)).backupsDir, path.join(s.userData, 'backups'), "Studio's own folder again");
});

await test('restore: adds what is missing, never replaces, makes a safety backup first', async () => {
  const s = sandbox();
  s.o.machine = 'NEW-PC';
  const states = [];
  const drafts = [];
  s.o.restoreState = (v) => { states.push(v); return { projects: 1, entries: 2 }; };
  s.o.restoreDrafts = (v) => { drafts.push(v); return 1; };
  const cloud = path.join(s.root, 'Drive');
  fs.mkdirSync(cloud);
  eq((await call('setBackupFolder', { path: cloud }, s.o)).ok, true, 'folder set');
  // A backup that came from the old computer.
  const old = path.join(cloud, 'Zot Studio backups', 'OLD-PC', '2026-01-01T10-00-00-000Z');
  write(path.join(old, 'sessions', 'p', 'kept.jsonl'), 'FROM BACKUP');
  write(path.join(old, 'sessions', 'p', 'new.jsonl'), 'restored chat');
  write(path.join(old, 'sessions', 'auth.json'), JSON.stringify({ k: SECRET }));
  write(path.join(old, 'media', 'pic.png'), 'pic');
  writeJson(path.join(old, 'studio', 'studio-state.json'), { version: 1, projects: [{ id: 'p1', path: 'C:\\work\\p1', name: 'p1' }] });
  writeJson(path.join(old, 'studio', 'drafts.json'), { version: 1, drafts: { 'zs.draft.x': { v: 'hi', at: 1 } } });
  writeJson(path.join(old, 'backup.json'), { files: 5, bytes: 50 });
  // What is already on this computer.
  write(path.join(s.home, 'sessions', 'p', 'kept.jsonl'), 'HERE');
  eq((await call('restoreBackup', { file: path.join(s.root, 'not-a-backup') }, s.o)).ok, false, 'a path that is not a listed backup is refused');
  const r = await call('restoreBackup', { file: old }, s.o);
  ok(r.ok, r.error);
  eq(readRaw(path.join(s.home, 'sessions', 'p', 'kept.jsonl')), 'HERE', 'an existing chat is never replaced');
  eq(readRaw(path.join(s.home, 'sessions', 'p', 'new.jsonl')), 'restored chat', 'a missing chat is added');
  ok(!fs.existsSync(path.join(s.home, 'sessions', 'auth.json')), 'auth.json is never restored');
  eq(readRaw(path.join(s.userData, 'media', 'pic.png')), 'pic', 'attachments restored');
  eq([r.chatsAdded, r.chatsKept, r.mediaAdded, r.projectsAdded, r.entriesAdded, r.draftsAdded, r.failed, r.stateMissing], [1, 1, 1, 1, 2, 1, 0, false], 'counts');
  eq([states.length, states[0].projects[0].id, drafts.length, Object.keys(drafts[0].drafts)], [1, 'p1', 1, ['zs.draft.x']], 'state and drafts handed to the app');
  ok(r.safety && r.safety.startsWith(path.join(cloud, 'Zot Studio backups', 'NEW-PC') + path.sep) && fs.existsSync(path.join(r.safety, 'sessions', 'p', 'kept.jsonl')), 'safety backup of the state before the restore');
  eq(readRaw(path.join(r.safety, 'sessions', 'p', 'kept.jsonl')), 'HERE', 'the safety backup holds the old state');
  ok(s.audits.some(a => a.action === 'data.restore'), 'restore audited');
  // Restoring one of this computer's own backups with keep = 1: the safety backup must not prune the source.
  s.store.set('data.keepBackups', 1);
  const own = r.safety;
  const r2 = await call('restoreBackup', { file: own }, s.o);
  ok(r2.ok && fs.existsSync(own), r2.error || 'source kept');
  eq([r2.chatsAdded, r2.chatsKept], [0, 1], 'nothing new to add from the safety backup');
  // No safety backup possible: nothing is restored.
  write(path.join(old, 'sessions', 'p', 'third.jsonl'), 'x');
  const gone = path.join(s.root, 'gone');
  s.store.set('data.backupFolder', gone);
  const r3 = await cfg.restoreBackup({ file: old }, s.o);
  eq(r3.ok, false, 'restore refused');
  s.store.set('data.backupFolder', cloud);
  const r4 = await call('restoreBackup', { file: old }, { ...s.o, restoreState: undefined });
  eq(r4.ok, false, 'no app hook: refused');
  ok(!fs.existsSync(path.join(s.home, 'sessions', 'p', 'third.jsonl')), 'nothing copied by refused restores');
});

await test('daily backup: off, recent, due, failure banner', async () => {
  const s = sandbox();
  s.o.machine = 'PC';
  const notes = [];
  s.o.notice = (id, level, text) => notes.push({ id, level, text });
  s.o.clearNotice = (id) => notes.push({ id, cleared: true });
  write(path.join(s.home, 'sessions', 'a.jsonl'), 'x');
  s.store.set('data.autoBackup', false);
  eq((await call('autoBackupTick', {}, s.o)).skipped, 'off', 'switched off: nothing');
  s.store.set('data.autoBackup', true);
  const bdir = path.join(s.userData, 'backups');
  write(path.join(bdir, new Date(Date.now() - 3600e3).toISOString().replace(/:/g, '-').replace('.', '-'), 'sessions', 'a.jsonl'), 'x');
  eq((await call('autoBackupTick', {}, s.o)).skipped, 'recent', 'a backup from an hour ago: nothing');
  fs.rmSync(bdir, { recursive: true, force: true });
  write(path.join(bdir, '2020-01-01T10-00-00-000Z', 'sessions', 'a.jsonl'), 'x');
  const r = await call('autoBackupTick', {}, s.o);
  ok(r.ok && r.folder, r.error);
  eq(fs.readdirSync(bdir).length, 2, 'a new backup next to the old one');
  ok(notes.some(n => n.id === 'backup' && n.cleared), 'a working backup clears the banner');
  ok(s.events.some(e => e.channel === 'data:backup' && e.payload.ok), 'data:backup emitted');
  eq((await call('dataInfo', {}, s.o)).lastAuto.ok, true, 'lastAuto shown in dataInfo');
  s.store.set('data.backupFolder', path.join(s.root, 'unplugged'));
  const f = await call('autoBackupTick', {}, s.o);
  eq(f.ok, false, 'unreachable folder fails');
  const n = notes.filter(x => !x.cleared).pop();
  ok(n && n.id === 'backup' && n.level === 'warn' && /automatic backup did not work/.test(n.text), JSON.stringify(n));
  eq((await call('dataInfo', {}, s.o)).lastAuto.ok, false, 'the failure is shown in Settings');
});

await test('backupForUpdate: marked with the version, at most once an hour, even with daily backups off; failure raises the banner', async () => {
  const s = sandbox();
  s.o.machine = 'PC';
  const notes = [];
  s.o.notice = (id, level, text) => notes.push({ id, level, text });
  s.o.clearNotice = (id) => notes.push({ id, cleared: true });
  write(path.join(s.home, 'sessions', 'p', 'a.jsonl'), 'chat');
  write(path.join(s.home, 'sessions', 'auth.json'), JSON.stringify({ k: SECRET }));
  writeJson(path.join(s.userData, 'studio-state.json'), { version: 2, projects: [] });
  s.store.set('data.autoBackup', false);
  const bdir = path.join(s.userData, 'backups');
  const r = await call('backupForUpdate', '1.5.0', s.o);
  ok(r.ok && r.folder && !r.skipped, r.error || JSON.stringify(r));
  eq(readJ(path.join(r.folder, 'backup.json')).reason, 'update 1.5.0', 'backup.json names the update');
  ok(fs.existsSync(path.join(r.folder, 'sessions', 'p', 'a.jsonl')) && fs.existsSync(path.join(r.folder, 'studio', 'studio-state.json')), 'chats and state copied');
  ok(!fs.existsSync(path.join(r.folder, 'sessions', 'auth.json')), 'auth.json is never copied');
  ok(notes.some(n => n.id === 'backup' && n.cleared), 'a working backup clears the banner');
  const again = await call('backupForUpdate', '1.5.0', s.o);
  eq([again.ok, again.skipped, fs.readdirSync(bdir).length], [true, 'recent', 1], 'a second call within 60 minutes is skipped');
  // A backup from 61 minutes ago is not recent: a new one is made.
  fs.rmSync(bdir, { recursive: true, force: true });
  write(path.join(bdir, new Date(Date.now() - 61 * 60e3).toISOString().replace(/:/g, '-').replace('.', '-'), 'sessions', 'x.jsonl'), 'x');
  const later = await call('backupForUpdate', '1.5.1', s.o);
  ok(later.ok && !later.skipped && fs.readdirSync(bdir).length === 2, JSON.stringify(later));
  eq(readJ(path.join(later.folder, 'backup.json')).reason, 'update 1.5.1', 'reason of the second backup');
  // An ordinary backup carries no reason.
  fs.rmSync(bdir, { recursive: true, force: true });
  const plain = await call('backupNow', {}, s.o);
  ok(plain.ok && readJ(path.join(plain.folder, 'backup.json')).reason === undefined, 'Back up now has no reason');
  // The window cannot set a reason: cfg:backupNow drops it.
  fs.rmSync(bdir, { recursive: true, force: true });
  const fromUi = await cfg.CHANNELS['cfg:backupNow']({ reason: 'update 9.9.9' }, s.o);
  ok(fromUi.ok && readJ(path.join(fromUi.folder, 'backup.json')).reason === undefined, 'cfg:backupNow writes no reason from the payload');
  const fromUi2 = await call('backupNow', { reason: 'made up' }, s.o);
  ok(fromUi2.ok && readJ(path.join(fromUi2.folder, 'backup.json')).reason === undefined, 'the exported backupNow drops it too');
  // The chosen folder is unplugged: ok false, the existing backup banner, nothing created.
  s.store.set('data.backupFolder', path.join(s.root, 'unplugged'));
  const f = await call('backupForUpdate', '1.5.2', s.o);
  eq([f.ok, f.unreachable], [false, true], 'unreachable folder fails');
  const n = notes.filter(x => !x.cleared).pop();
  ok(n && n.id === 'backup' && n.level === 'warn' && /did not work/.test(n.text), JSON.stringify(n));
  ok(!fs.existsSync(path.join(s.root, 'unplugged')), 'the folder is never created anew');
  // A notice hook that throws: still an answer ({ ok: false }), never a rejection; the same for the daily tick.
  s.o.notice = () => { throw new Error('notice is broken'); };
  s.store.set('data.autoBackup', true);
  const t = await call('backupForUpdate', '1.5.3', s.o);
  ok(t && t.ok === false && /notice is broken/.test(t.error), JSON.stringify(t));
  const t2 = await call('autoBackupTick', {}, s.o);
  ok(t2 && t2.ok === false && /notice is broken/.test(t2.error), JSON.stringify(t2));
});

await test('backup: .partial folders of this computer older than 6 hours are removed, nothing else; no state snapshots', async () => {
  const s = sandbox();
  s.o.machine = 'PC-ONE';
  write(path.join(s.home, 'sessions', 'p', 'a.jsonl'), 'chat');
  writeJson(path.join(s.userData, 'studio-state.json'), { version: 2, projects: [] });
  writeJson(path.join(s.userData, 'drafts.json'), {});
  for (const v of ['1.4.0', '1.4.1', '1.5.0']) writeJson(path.join(s.userData, `studio-state.before-${v}.json`), { version: 2 });
  const past = new Date(Date.now() - 7 * 3600e3);
  const make = (dir, name, old) => {
    const f = path.join(dir, name);
    write(path.join(f, 'sessions', 'x.jsonl'), 'cut');
    if (old) fs.utimesSync(f, past, past);
    return f;
  };
  const own = path.join(s.userData, 'backups');
  const stale = make(own, '2026-01-01T10-00-00-000Z.partial', true);
  const fresh = make(own, '2026-12-01T10-00-00-000Z.partial', false);
  const foreign = make(own, 'my-copy.partial', true);
  const b = await call('backupNow', {}, s.o);
  ok(b.ok, b.error);
  ok(!fs.existsSync(stale), 'a .partial older than 6 hours is removed');
  ok(fs.existsSync(fresh), 'a fresh .partial (a backup that may still run) is left alone');
  ok(fs.existsSync(foreign), 'a folder with a name Studio does not give is never removed');
  eq(fs.readdirSync(path.join(b.folder, 'studio')).sort(), ['drafts.json', 'studio-state.json'], 'studio-state.before-* are not copied');
  // A chosen folder: only this computer's subfolder is cleaned, never another computer's or Studio's own folder.
  const cloud = path.join(s.root, 'OneDrive');
  fs.mkdirSync(cloud);
  eq((await call('setBackupFolder', { path: cloud }, s.o)).ok, true, 'folder chosen');
  const mine = path.join(cloud, 'Zot Studio backups', 'PC-ONE');
  const other = make(path.join(cloud, 'Zot Studio backups', 'PC-TWO'), '2026-01-01T10-00-00-000Z.partial', true);
  const mineStale = make(mine, '2026-01-02T10-00-00-000Z.partial', true);
  const ownStale = make(own, '2026-01-03T10-00-00-000Z.partial', true);
  const b2 = await call('backupNow', {}, s.o);
  ok(b2.ok && b2.folder.startsWith(mine + path.sep), b2.error || b2.folder);
  ok(!fs.existsSync(mineStale), "this computer's stale .partial in the chosen folder is removed");
  ok(fs.existsSync(other), "another computer's .partial is never touched");
  ok(fs.existsSync(ownStale), 'Studio\'s own folder is not the folder this backup owns: left alone');
});

/* ====================================================================== wiring */
await test('register: every channel is wired, handlers never throw', async () => {
  const s = sandbox();
  const handlers = new Map();
  const ctx = {
    emit: () => {}, audit: () => { throw new Error('audit is broken'); }, testing: true,
    settings: s.o.settings, paths: { userData: s.userData, home: s.userHome, zotHome: s.home }, zotPath: () => path.join(s.root, 'no-zot.exe'), openPath: () => '',
  };
  cfg.register((ch, fn) => handlers.set(ch, fn), ctx);
  const want = ['cfg:overview', 'cfg:providers', 'cfg:setKey', 'cfg:signOut', 'cfg:login', 'cfg:models', 'cfg:getConfig', 'cfg:setConfig', 'cfg:skills', 'cfg:setSkillEnabled', 'cfg:readSkill',
    'cfg:mcp', 'cfg:mcpAdd', 'cfg:mcpSet', 'cfg:mcpRemove', 'cfg:instructions', 'cfg:readText', 'cfg:writeText', 'cfg:studioGet', 'cfg:studioSet', 'cfg:dataInfo', 'cfg:backupNow', 'cfg:setBackupFolder', 'cfg:restoreBackup', 'cfg:openFolder', 'cfg:audit'];
  for (const ch of want) ok(handlers.has(ch), `${ch} is registered`);
  for (const [ch, fn] of handlers) {
    for (const payload of [undefined, null, 'text', 42, [], { cwd: 5, path: {}, provider: [], patch: 'x', name: null, scope: 1, which: {}, limit: {} }]) {
      let r;
      try { r = await fn(payload); } catch (e) { throw new Error(`${ch} threw for ${JSON.stringify(payload)}: ${e.message}`); }
      ok(r && typeof r === 'object' && typeof r.ok === 'boolean', `${ch} returns { ok } for ${JSON.stringify(payload)}`);
      if (JSON.stringify(r).includes(SECRET)) leaks.push(`handler ${ch}`);
    }
  }
  writeJson(path.join(s.home, 'auth.json'), { google: { api_key: `${SECRET}-reg` } });
  const out = await handlers.get('cfg:signOut')({ provider: 'google' });
  eq(out.ok, true, 'a throwing audit hook does not break the action');
  cfg.dispose();
  eq(cfg.defaultHome({ ZOT_HOME: 'X:\\custom' }), 'X:\\custom', 'ZOT_HOME override wins');
});

await test('safety: no secret in any result or printed line, real ZOT_HOME untouched by path', async () => {
  eq(leaks, [], 'leaks');
  ok(seenResults.length > 300, `every result was scanned (${seenResults.length})`);
  for (const name of ['providers', 'signOut', 'setKey', 'mcp', 'mcpAdd', 'mcpSet', 'mcpRemove', 'readText', 'writeText', 'skills', 'readSkill', 'backupNow', 'dataInfo', 'setBackupFolder', 'restoreBackup', 'autoBackupTick', 'audit', 'login', 'getConfig', 'setConfig', 'models', 'overview', 'instructions', 'studioGet', 'studioSet', 'openFolder', 'setSkillEnabled', 'loginCancel']) ok(seenResults.includes(name), `${name} was exercised`);
  ok(!path.resolve(TMP).toLowerCase().startsWith(path.resolve(REAL_HOME).toLowerCase()), 'the temp folder is not inside the real ZOT_HOME');
  ok(!fs.existsSync(path.join(TMP, 'env-default-home')), 'no call fell back to a default home');
});

/* ====================================================================== done */
cfg.dispose();
let cleaned = false;
for (let i = 0; i < 5 && !cleaned; i++) {
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); cleaned = !fs.existsSync(TMP); } catch { await new Promise(r => setTimeout(r, 200)); }
}
if (!cleaned) print(`note: could not remove ${TMP}`);
for (const f of failed) print(`FAILED: ${f}`);
print(`SUMMARY ${pass}/${total} passed`);
process.exit(pass === total && cleaned ? 0 : 1);
