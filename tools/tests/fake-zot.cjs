// Scripted stand-in for the zot CLI, used only by automated tests (never spends tokens).
// Behaviour is chosen by words in the prompt: [slow] [fail] [tools] [crash] [garbage] [big]
// More (b1 tests): [echo]<markdown> answers with exactly that markdown, [args] answers with the arguments and the
// full prompt it received, [stream:MS:LABEL] streams LABEL-0 LABEL-1 ... for MS milliseconds, [think:MS] waits while
// thinking, [toolhang:MS] waits inside a tool call, [linger:MS] stays alive after the answer, [image] returns a
// tool result with a picture, [b1fs]{json} does a file operation inside %TEMP%\zot-studio-test (no session written).
// More (b4 settings tests): `auth set <provider> --stdin` writes the key from stdin into ZOT_HOME\auth.json the way
// zot does (trims, refuses empty / line breaks / NUL; a key containing REJECTME is refused and echoed on stderr).
// FAKE_ZOT_MODELS=<n> makes --list-models-json return n models, FAKE_ZOT_MODELS_FAIL=<n> lets its first n calls fail,
// and disabled_providers / hide_speculative_models of config.json are honoured. Every chat run appends its argv to
// ZOT_HOME\fake-argv.jsonl.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const has = (n) => args.includes(n);
if (has('--version')) { console.log('zot 9.9.9-fake (test)'); process.exit(0); }
const home = process.env.ZOT_HOME || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'zot');
if (has('--list-models-json')) {
  let list = [{ provider: 'anthropic', id: 'claude-test-1', name: 'Claude Test 1', reasoning: true, context_window: 200000, max_output: 8000, source: 'catalog' }, { provider: 'google', id: 'gemini-test-flash', name: 'Gemini Test Flash', reasoning: false, context_window: 1000000, max_output: 8000, source: 'catalog' }];
  const failN = +(process.env.FAKE_ZOT_MODELS_FAIL || 0);
  const many = +(process.env.FAKE_ZOT_MODELS || 0);
  // ZOT_HOME\fake-models-fail.flag: every listing fails while the file exists (deterministic, unlike a call count,
  // when the app merges two listings that overlap in time).
  if (fs.existsSync(path.join(home, 'fake-models-fail.flag'))) { process.stderr.write('fake: the model catalog could not be loaded (test)\n'); process.exit(1); }
  if (failN > 0) {
    const cf = path.join(home, 'fake-models-calls.txt');
    let n = 0;
    try { n = +fs.readFileSync(cf, 'utf8') || 0; } catch { /* first call */ }
    try { fs.writeFileSync(cf, String(n + 1)); } catch { /* read-only home */ }
    if (n < failN) { process.stderr.write('fake: the model catalog could not be loaded (test)\n'); process.exit(1); }
  }
  if (many > 2) {
    const provs = ['anthropic', 'google', 'openai', 'openrouter', 'deepseek', 'mistral', 'groq', 'xai', 'ollama', 'my-company'];
    for (let i = list.length; i < many; i++) {
      const p = provs[i % provs.length];
      const long = i % 97 === 0;
      list.push({ provider: p, id: `${p}-model-${i}${long ? '-' + 'x'.repeat(90) : ''}`, name: `Model ${i} of ${p}${long ? ' with a very long display name that has to be cut off somewhere in the list' : ''}`, reasoning: i % 2 === 0, context_window: 32768 * (1 + (i % 30)), max_output: 4096, source: i % 11 === 0 ? 'speculative' : 'catalog' });
    }
  }
  if (failN > 0 || many > 2 || process.env.FAKE_ZOT_MODELS_CONFIG) {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
      if (Array.isArray(c.disabled_providers)) list = list.filter(m => !c.disabled_providers.includes(m.provider));
      if (c.hide_speculative_models === true) list = list.filter(m => m.source !== 'speculative');
    } catch { /* no or broken config: full list */ }
  }
  console.log(JSON.stringify(list));
  process.exit(0);
}

const cwd = flag('--cwd') || process.cwd();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');

/* ---- test helper: file operations, only ever inside %TEMP%\zot-studio-test ---- */
const TEST_ROOT = path.join(os.tmpdir(), 'zot-studio-test');
const safeP = (p) => { const r = path.resolve(String(p || '')); if (!r.toLowerCase().startsWith(TEST_ROOT.toLowerCase() + path.sep)) throw new Error('outside the test folder: ' + r); return r; };
const sessDir = (dir) => path.join(home, 'sessions', crypto.createHash('sha1').update(String(dir).toLowerCase()).digest('hex').slice(0, 16));
function writeSession(o) {
  const dir = safeP(o.dir || sessDir(o.cwd));
  fs.mkdirSync(dir, { recursive: true });
  const id = o.id || crypto.randomUUID();
  const file = safeP(o.path || path.join(dir, `${o.name || 'b1-' + id.slice(0, 8)}.jsonl`));
  const t0 = Date.now() - (o.agoMs || 0);
  const fd = fs.openSync(file, 'w');
  const w = (obj) => fs.writeSync(fd, JSON.stringify(obj) + '\n');
  w({ type: 'meta', meta: { id, cwd: o.cwd, model: 'claude-test-1', provider: 'anthropic', started: new Date(t0).toISOString(), version: '9.9.9-fake', ...(o.title ? { title: o.title } : {}) } });
  const pad = o.pad ? ' ' + 'lorem ipsum '.repeat(Math.ceil(o.pad / 12)).slice(0, o.pad) : '';
  const n = o.messages || 1;
  for (let i = 0; i < n; i++) {
    const time = new Date(t0 + i * 1000).toISOString();
    w({ type: 'message', message: { role: 'user', content: [{ text: ((o.texts && o.texts[i]) || `${o.label || 'msg'} question ${i}`) + pad }], time } });
    w({ type: 'message', message: { role: 'assistant', content: [{ text: ((o.answers && o.answers[i]) || `${o.label || 'msg'} answer ${i}`) + pad }], time } });
  }
  const usage = { input_tokens: 10, output_tokens: 5, reasoning_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0.001 };
  w({ type: 'usage', usage, cumulative: usage });
  fs.closeSync(fd);
  return file;
}
async function b1fs(o) {
  const { execFileSync } = require('child_process');
  switch (o.op) {
    case 'mkdir': fs.mkdirSync(safeP(o.path), { recursive: true }); return { ok: true };
    case 'write': { const f = safeP(o.path); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, o.b64 ? Buffer.from(o.b64, 'base64') : String(o.text ?? '').repeat(o.repeat || 1)); return { ok: true, size: fs.statSync(f).size }; }
    case 'append': fs.appendFileSync(safeP(o.path), String(o.text ?? '')); return { ok: true };
    case 'rm': fs.rmSync(safeP(o.path), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); return { ok: true };
    case 'rename': fs.renameSync(safeP(o.from), safeP(o.to)); return { ok: true };
    case 'stat': { try { const s = fs.statSync(safeP(o.path)); return { ok: true, exists: true, size: s.size, dir: s.isDirectory() }; } catch { return { ok: true, exists: false }; } }
    case 'ls': { const root = safeP(o.path); const res = []; const walk = (d, rel) => { let items = []; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const it of items) { const r = rel ? rel + '/' + it.name : it.name; res.push(it.isDirectory() ? r + '/' : r); if (o.deep && it.isDirectory() && res.length < 5000) walk(path.join(d, it.name), r); } }; walk(root, ''); return { ok: true, items: res }; }
    case 'read': { const t = fs.readFileSync(safeP(o.path), 'utf8'); return { ok: true, size: t.length, text: t.slice(0, o.max || 20000) }; }
    case 'json': { try { const t = fs.readFileSync(safeP(o.path), 'utf8'); const v = JSON.parse(t); return { ok: true, valid: true, size: t.length, value: o.value === false ? undefined : v }; } catch (e) { return { ok: true, valid: false, error: String(e.message).slice(0, 200) }; } }
    case 'session': return { ok: true, path: writeSession(o) };
    case 'sessions': { const files = []; for (let i = 0; i < (o.count || 1); i++) files.push(writeSession({ ...o, id: undefined, name: `b1-${o.label || 'many'}-${String(i).padStart(4, '0')}`, texts: [`${o.label || 'many'} chat number ${i} ${o.extra || ''} needle${i}x`], agoMs: (o.agoMs || 0) + i * 60000 })); return { ok: true, count: files.length, first: files[0], last: files[files.length - 1] }; }
    // Appends message lines slowly, each one in two halves, the way a running zot writes while Studio reads.
    case 'slowappend': { const f = safeP(o.path); for (let i = 0; i < (o.count || 10); i++) { const line = JSON.stringify({ type: 'message', message: { role: i % 2 ? 'assistant' : 'user', content: [{ text: `${o.label || 'slow'} line ${i} ` + 'pad '.repeat(o.pad || 200) }], time: new Date().toISOString() } }) + '\n'; const cut = Math.floor(line.length / 2); fs.appendFileSync(f, line.slice(0, cut)); await sleep(o.everyMs || 40); fs.appendFileSync(f, line.slice(cut)); await sleep(o.everyMs || 40); } return { ok: true }; }
    case 'deny': execFileSync('icacls', [safeP(o.path), '/deny', `${process.env.USERNAME}:(OI)(CI)(WD,AD)`], { windowsHide: true, stdio: 'ignore' }); return { ok: true };
    case 'allow': execFileSync('icacls', [safeP(o.path), '/remove:d', String(process.env.USERNAME)], { windowsHide: true, stdio: 'ignore' }); return { ok: true };
    case 'sessdir': return { ok: true, path: sessDir(o.cwd), home };
    /* ---- b2 (git tests) ---- */
    case 'sleep': await new Promise((r) => setTimeout(r, Math.min(Number(o.ms) || 0, 5000))); return { ok: true };
    // plain git inside the test area, used by the b2 step files to play a teammate and to check results
    // independently of Studio. The repository and every remote it talks to must be folders inside the test area.
    case 'git': {
      const cwd = safeP(o.cwd);
      const args = (o.args || []).map(String);
      const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: safeP(o.cfg || path.join(cwd, '..', 'b2-global.gitconfig')), ...(o.env || {}) };
      if (!fs.existsSync(env.GIT_CONFIG_GLOBAL)) fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '');
      if (/^(push|pull|fetch|clone|ls-remote|remote)$/.test(args[0] || '')) {
        let urls = '';
        try { urls = execFileSync('git', ['config', '--get-regexp', '^(remote\\..*\\.(push)?url|url\\..*)$'], { cwd, env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* none */ }
        for (const line of urls.split(/\r?\n/).filter(Boolean)) { const u = line.slice(line.indexOf(' ') + 1); if (/:\/\/|^[^\\/]+@|::/.test(u) || !path.isAbsolute(u)) return { ok: false, error: 'b2: refusing, a remote is not a local folder: ' + u.replace(/\/\/[^/@]*@/, '//***@').replace(/\?.*$/, '?***') }; safeP(u); }
        if (args[0] === 'clone') for (const a of args.slice(1)) if (!a.startsWith('-')) safeP(path.resolve(cwd, a));
      }
      try { return { ok: true, out: execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env, encoding: 'utf8', windowsHide: true, input: o.input, timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 26 }).replace(/\r?\n$/, '') }; }
      catch (e) { return { ok: false, code: e.status, error: String(e.stderr || e.message).slice(0, 2000), out: String(e.stdout || '').slice(0, 2000) }; }
    }
    // sha1 of every file below a folder except .git (and except skip prefixes): a byte-for-byte picture
    case 'snap': {
      const root = safeP(o.path); const out = {}; const skip = (o.skip || []).map(String);
      const walk = (d, rel) => { for (const it of fs.readdirSync(d, { withFileTypes: true })) { if (it.name === '.git') continue; const r = rel ? rel + '/' + it.name : it.name; if (skip.some(s => r === s || r.startsWith(s + '/'))) continue; const f = path.join(d, it.name); if (it.isDirectory()) walk(f, r); else if (it.isFile()) out[r] = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } };
      walk(root, '');
      return { ok: true, files: out };
    }
    /* ---- b4 (settings tests) ---- */
    // several operations in one process; a failing one does not stop the rest
    case 'multi': { const results = []; for (const x of (o.ops || [])) { try { results.push(await b1fs(x)); } catch (e) { results.push({ ok: false, error: String((e && e.message) || e).slice(0, 300) }); } } return { ok: true, results }; }
    // every file below a folder as [relative path, size, sha1]
    case 'tree': {
      const root = safeP(o.path); const files = [];
      const walk = (d, rel) => {
        let items = []; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const it of items) {
          const r = rel ? rel + '/' + it.name : it.name; const f = path.join(d, it.name);
          if (it.isDirectory()) { walk(f, r); continue; }
          if (!it.isFile() || files.length >= 20000) continue;
          let size = -1, sha = '';
          try {
            size = fs.statSync(f).size;
            if (o.hash !== false) { const h = crypto.createHash('sha1'); const fd = fs.openSync(f, 'r'); const buf = Buffer.alloc(1 << 20); let n; try { while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); } sha = h.digest('hex'); }
          } catch { sha = 'unreadable'; }
          files.push([r, size, sha]);
        }
      };
      walk(root, '');
      return { ok: true, files };
    }
    // which files below a folder contain a text (as UTF-8 or UTF-16). skip = relative paths (forward slashes) to leave out
    case 'grep': {
      const root = safeP(o.path); const skip = new Set((o.skip || []).map(s => String(s).toLowerCase()));
      const n8 = Buffer.from(String(o.needle), 'utf8'), n16 = Buffer.from(String(o.needle), 'utf16le');
      const hits = [], unreadable = [], big = []; let scanned = 0;
      const walk = (d, rel) => {
        let items = []; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const it of items) {
          const r = rel ? rel + '/' + it.name : it.name; const f = path.join(d, it.name);
          if (skip.has(r.toLowerCase())) continue;
          if (it.isDirectory()) { walk(f, r); continue; }
          if (!it.isFile()) continue;
          try {
            if (fs.statSync(f).size > 64 * 1024 * 1024) { big.push(r); continue; }
            const b = fs.readFileSync(f); scanned++;
            if (b.includes(n8) || b.includes(n16)) hits.push(r);
          } catch { unreadable.push(r); }
        }
      };
      walk(root, '');
      return { ok: true, hits, unreadable, big, scanned };
    }
    case 'bulk': { const dir = safeP(o.dir); fs.mkdirSync(dir, { recursive: true }); for (let i = 0; i < (o.count || 1); i++) fs.writeFileSync(path.join(dir, `${o.prefix || 'f'}${String(i).padStart(5, '0')}${o.ext || '.txt'}`), String(o.text ?? '').replace(/\{i\}/g, String(i))); return { ok: true, count: o.count || 1 }; }
    case 'big': { const f = safeP(o.path); fs.mkdirSync(path.dirname(f), { recursive: true }); const fd = fs.openSync(f, 'w'); const chunk = Buffer.alloc(4 * 1024 * 1024, (String(o.line || '{"type":"pad","x":"') + 'y'.repeat(200) + '"}\n')); try { for (let i = 0; i < Math.ceil((o.mb || 1) / 4); i++) fs.writeSync(fd, chunk); } finally { fs.closeSync(fd); } return { ok: true, size: fs.statSync(f).size }; }
    case 'chmod': fs.chmodSync(safeP(o.path), o.readonly ? 0o444 : 0o666); return { ok: true };
    case 'link': fs.symlinkSync(safeP(o.target), safeP(o.at), o.type || 'junction'); return { ok: true };
    case 'lines': { const t = fs.readFileSync(safeP(o.path), 'utf8').split(/\r?\n/).filter(Boolean); return { ok: true, count: t.length, last: t.slice(-(o.last || 5)) }; }
    // a bare repository inside the test folder, used as a local "remote" (never the network)
    case 'gitbare': { const d = safeP(o.path); fs.mkdirSync(d, { recursive: true }); execFileSync('git', ['init', '--bare', '-q', d], { windowsHide: true, stdio: 'ignore', timeout: 10000 }); return { ok: true }; }
    // read-only git query inside the test folder (rev-list, branch); a fixed allow-list of subcommands
    case 'gitq': { if (!['rev-list', 'branch', 'log', 'for-each-ref'].includes(String(o.args && o.args[0]))) throw new Error('git subcommand not allowed'); const out = execFileSync('git', ['-C', safeP(o.path), ...o.args.map(String)], { windowsHide: true, encoding: 'utf8', timeout: 10000 }); return { ok: true, out: out.slice(0, 20000) }; }
    default: throw new Error('unknown op ' + o.op);
  }
}
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', async () => {
  if (args[0] === 'auth') {
    // zot auth set <provider> --stdin (providers.md): whitespace around the key is removed; empty keys, embedded
    // line breaks and NUL bytes are rejected; the key is never printed (except by the REJECTME test hook).
    const provider = args[2];
    if (args[1] !== 'set' || !provider || !has('--stdin')) { process.stderr.write('usage: zot auth set <provider> [--stdin]\n'); return process.exit(2); }
    const key = input.replace(/^\s+|\s+$/g, '');
    if (!key) { process.stderr.write('error: the key is empty\n'); return process.exit(1); }
    if (/[\r\n\u0000]/.test(key)) { process.stderr.write('error: the key contains a line break or a NUL byte\n'); return process.exit(1); }
    if (Buffer.byteLength(input) > 64 * 1024) { process.stderr.write('error: input is larger than 64 KiB\n'); return process.exit(1); }
    if (key.includes('REJECTME')) { process.stderr.write(`error: validation failed for key ${key} (401 unauthorized)\n`); return process.exit(1); }
    const file = path.join(home, 'auth.json');
    let data = {};
    try { data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
      if (e.code !== 'ENOENT') { process.stderr.write('error: auth.json is not valid JSON, nothing was changed\n'); return process.exit(1); }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    // Providers with a dedicated field live at the top level, all others under additional_api_key_creds.
    let holder = data;
    if (!['anthropic', 'openai', 'google', 'kimi', 'xai'].includes(provider)) {
      if (!data.additional_api_key_creds || typeof data.additional_api_key_creds !== 'object') data.additional_api_key_creds = {};
      holder = data.additional_api_key_creds;
    }
    const cur = holder[provider] && typeof holder[provider] === 'object' ? holder[provider] : {};
    delete cur.api_key_command; // a normal key replaces a command-backed one
    cur.api_key = key;
    holder[provider] = cur;
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(file + '.fake-tmp', JSON.stringify(data, null, 2) + '\n');
    fs.renameSync(file + '.fake-tmp', file);
    console.log(`saved the key for ${provider}`);
    return process.exit(0);
  }
  const prompt = input;
  if (has('--json') && !/\[b1fs\]/.test(prompt)) { try { fs.appendFileSync(path.join(home, 'fake-argv.jsonl'), JSON.stringify({ args, prompt: prompt.slice(0, 120) }) + '\n'); } catch { /* recording is optional */ } }
  if (!has('--json')) { // print mode (commit message)
    if (/\[fail\]/.test(prompt)) { process.stderr.write('fake: provider said no\n'); process.exit(1); }
    // b2: [slowmsg:MS] in a changed file makes the message take MS milliseconds; every call is counted in the zot home
    try { fs.appendFileSync(path.join(home, 'b2-commitmsg-calls.txt'), new Date().toISOString() + '\n'); } catch { /* counting is optional */ }
    const slow = /\[slowmsg:(\d+)\]/.exec(prompt);
    const say = () => { console.log('test: update files\n\nChanged by the fake agent.'); process.exit(0); };
    if (slow) { setTimeout(say, Math.min(+slow[1], 60000)); return; }
    say();
  }
  const fsop = /\[b1fs\]\s*(\{[\s\S]*\})\s*$/.exec(prompt);
  if (fsop) {
    let result;
    // @@M@@ stands for the b4 secret marker, so a test can write or search it without ever putting it in a prompt.
    try { result = await b1fs(JSON.parse(fsop[1].replace(/@@M@@/g, 'ZZSECRETZZ1234567890'))); } catch (e) { result = { ok: false, error: String((e && e.message) || e).slice(0, 400) }; }
    // ...and the marker never travels back into the app window either.
    if (JSON.stringify(result).includes('ZZSECRETZZ')) result = JSON.parse(JSON.stringify(result).replace(/ZZSECRETZZ1234567890/g, '@@M@@').replace(/ZZSECRETZZ/g, '@@m@@'));
    out({ type: 'b1fs', result });
    return process.stdout.write('', () => process.exit(0));
  }
  // Behaviour words count only in what the person typed. Studio appends a <studio-context> block that can quote other
  // chats' titles ("Plan the menu page [fail]"); a real zot does not react to those, so neither does this one.
  const ask = prompt.replace(/<studio-context[\s\S]*?(<\/studio-context>|$)/g, '');
  const num = (name) => { const m = new RegExp('\\[' + name + ':(\\d+)').exec(ask); return m ? +m[1] : 0; };
  // [mkweb]: creates a tiny static website (index.html) in its working folder, as a real zot does when asked for a site.
  // Only inside the test folder (safeP): a chat that ended up in the person's home folder must never get a file there.
  if (/\[mkweb\]/.test(ask)) { try { fs.writeFileSync(safeP(path.join(cwd, 'index.html')), '<!doctype html><title>Made by zot</title><h1>Made by zot</h1>\n'); } catch { /* reported by the test */ } }
  // [mkweb:NAME]: the same site in the subfolder NAME, and the write is recorded in the session like a real zot does
  // (so Studio can tell which site of the folder this chat works on). Also only inside the test folder.
  // [mkgen:NAME]: a generated site as a real chat made one: NAME/package.json with only build tools, NAME/tools/build.mjs
  // written with the write tool, and the built pages in NAME/site/index.html (made by a command, not by write).
  const mkGen = /\[mkgen:([\w-]{1,40})\]/.exec(ask);
  const mkSub = mkGen || /\[mkweb:([\w-]{1,40})\]/.exec(ask);
  let mkSubFile = null;
  if (mkGen) { try { const d = safeP(path.join(cwd, mkGen[1])); fs.mkdirSync(path.join(d, 'site'), { recursive: true }); fs.mkdirSync(path.join(d, 'tools'), { recursive: true }); fs.writeFileSync(path.join(d, 'package.json'), '{"name":"gen","private":true,"dependencies":{"sharp":"1"}}'); fs.writeFileSync(path.join(d, 'site', 'index.html'), `<!doctype html><title>${mkGen[1]}</title><h1>Generated ${mkGen[1]}</h1>\n`); mkSubFile = path.join(d, 'tools', 'build.mjs'); fs.writeFileSync(mkSubFile, '// build\n'); } catch { mkSubFile = null; } }
  else if (mkSub) { try { mkSubFile = safeP(path.join(cwd, mkSub[1], 'index.html')); fs.mkdirSync(path.dirname(mkSubFile), { recursive: true }); fs.writeFileSync(mkSubFile, `<!doctype html><title>${mkSub[1]}</title><h1>Site ${mkSub[1]}</h1>\n`); } catch { mkSubFile = null; } }
  // [mklater:NAME:MS]: a site (NAME/index.html, NAME may hold '/') that appears MS ms after this run ended, written by
  // another process: as if the person, another program or another tool made it. Only inside the test folder.
  for (const m of ask.matchAll(/\[mklater:([\w-]{1,40}(?:\/[\w-]{1,40}){0,3}):(\d{1,5})\]/g)) {
    try {
      const f = safeP(path.join(cwd, ...m[1].split('/'), 'index.html'));
      const code = `setTimeout(()=>{const fs=require('fs');fs.mkdirSync(${JSON.stringify(path.dirname(f))},{recursive:true});fs.writeFileSync(${JSON.stringify(f)},'<!doctype html><title>later</title><h1>Made later</h1>\\n')},${+m[2]})`;
      require('child_process').spawn(process.execPath, ['-e', code], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).unref();
    } catch { /* reported by the test */ }
  }
  let file = flag('--session');
  const alias = flag('-s') || flag('--session-name');
  if (!file) {
    const dir = path.join(home, 'sessions', crypto.createHash('sha1').update(cwd.toLowerCase()).digest('hex').slice(0, 16));
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, `named-${String(alias || 'x').toLowerCase()}.jsonl`);
  }
  const append = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  if (!fs.existsSync(file)) append({ type: 'meta', meta: { id: crypto.randomUUID(), cwd, model: flag('--model') || 'claude-test-1', provider: flag('--provider') || 'anthropic', started: new Date().toISOString(), version: '9.9.9-fake', alias } });
  const now = () => new Date().toISOString();
  append({ type: 'message', message: { role: 'user', content: [{ text: prompt }], time: now() } });
  out({ type: 'turn_start', step: 1 });
  out({ type: 'user_message', content: [{ type: 'text', text: prompt }], time: now() });
  if (/\[garbage\]/.test(ask)) process.stdout.write('this is not json {{{\n\n{"type":"unknown_future_event","x":1}\n');
  // [swapmodel]: zot does not know the asked model and uses its default, as the real zot does (stderr only, in two pieces).
  if (/\[swapmodel\]/.test(ask)) { process.stderr.write(`zot: model "${flag('--model') || 'x'}" is not in the active catalogue; using "claude-sonnet-`); await sleep(60); process.stderr.write('5-5" instead. Pick a different model with --model or /model.\n'); }
  if (/\[fail\]/.test(ask)) { process.stderr.write('error: 401 unauthorized: please login again\n'); out({ type: 'turn_end', stop: 'error', error: '401 unauthorized: please login again' }); out({ type: 'done' }); return process.exit(1); }
  // [plan]: the plan run of a task list calls propose_tasks the way Studio's extension does (one POST to the bridge),
  // with three tasks [plan-task 1..3]. Only when Studio started it as a plan run (ZOT_STUDIO_PLAN=1 and the bridge env).
  // [plan:N] proposes N tasks, [planwait:MS] thinks MS first, [plantwice] calls propose_tasks a second time (refused).
  if (/\[plan(:\d+)?\]/.test(ask) && process.env.ZOT_STUDIO_PLAN === '1' && process.env.ZOT_STUDIO_URL) {
    if (num('planwait')) await sleep(num('planwait'));
    const tasks = Array.from({ length: Math.min(num('plan') || 3, 200) }, (_, k) => ({ title: `Plan task ${k + 1}`, prompt: `Do part ${k + 1} of the plan.` }));
    out({ type: 'assistant_start' });
    out({ type: 'assistant_message', content: [{ type: 'text', text: 'I looked at the project. Here is the plan.' }, { type: 'tool_call', id: 'pt1', name: 'propose_tasks', args: { summary: 'A plan made by the fake zot', tasks } }], time: now() });
    const post = (summary, tasks) => new Promise(resolve => {
      const body = JSON.stringify({ token: process.env.ZOT_STUDIO_TOKEN, run: process.env.ZOT_STUDIO_RUN, op: 'plan', summary, tasks });
      const req = require('http').request(process.env.ZOT_STUDIO_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }, timeout: 8000 }, r => { let b = ''; r.setEncoding('utf8'); r.on('data', d => { b += d; }); r.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } }); });
      req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
      req.end(body);
    });
    const res = await post('A plan made by the fake zot', tasks);
    let text = (res && (res.text || res.error)) || 'Zot Studio could not be reached.';
    if (/\[plantwice\]/.test(ask)) { const again = await post('second', [{ title: 'Sneaked in', prompt: 'x' }]); text += ' SECOND: ' + ((again && (again.text || again.error)) || 'no answer'); }
    out({ type: 'tool_result', id: 'pt1', is_error: !(res && res.ok), content: [{ type: 'text', text }] });
    append({ type: 'message', message: { role: 'assistant', content: [{ text: 'Plan submitted: 3 tasks.' }], time: now() } });
    out({ type: 'assistant_message', content: [{ type: 'text', text: 'Plan submitted: 3 tasks.' }], time: now() });
    out({ type: 'turn_end', stop: 'end' }); out({ type: 'done' });
    return process.stdout.write('', () => process.exit(0));
  }
  out({ type: 'assistant_start' });
  out({ type: 'reasoning_delta', delta: 'Thinking about the request. ' });
  // [reason:N]: N long sentences of reasoning, streamed word by word (how a real model thinks out loud)
  for (let i = 0; i < num('reason'); i++) {
    for (const w of `Step ${i + 1}: now I check the header, the navigation and the footer of every page, then the responsive layout at 360, 768 and 1440 px, gjqpy descenders included.`.split(' ')) { out({ type: 'reasoning_delta', delta: w + ' ' }); await sleep(8); }
    // real reasoning comes in short paragraphs
    out({ type: 'reasoning_delta', delta: i % 2 ? '\n\n' : '\n' });
  }
  // [argstream:MS]: a write step whose arguments arrive in pieces and stay unfinished for MS (as the real zot streams them)
  if (num('argstream')) {
    out({ type: 'tool_use_start', id: 'as1', name: 'write' });
    const json = JSON.stringify({ path: 'C:\\Users\\someone\\Desktop\\Shop\\.tmp\\shots.bat', content: '@echo off\ncd /d C:\\x\nnode shots.mjs\n' });
    for (let i = 0; i < json.length - 20; i += 15) { out({ type: 'tool_use_args', id: 'as1', delta: json.slice(i, i + 15) }); await sleep(10); }
    out({ type: 'tool_use_start', id: 'as2', name: 'bash' });
    out({ type: 'tool_use_args', id: 'as2', delta: '{"command": "C:\\\\Users\\\\someone\\\\Desktop\\\\Shop\\\\.tmp\\\\shots.bat' });
    await sleep(num('argstream'));
  }
  if (num('think')) await sleep(num('think'));
  // [failafter:MS]: works for a while, then the provider refuses (the same 401 as [fail], only later).
  if (num('failafter')) { await sleep(num('failafter')); process.stderr.write('error: 401 unauthorized: please login again\n'); out({ type: 'turn_end', stop: 'error', error: '401 unauthorized: please login again' }); out({ type: 'done' }); return process.exit(1); }
  let pre = '';
  const stream = /\[stream:(\d+):([\w-]+)\]/.exec(ask);
  if (stream) { const end = Date.now() + +stream[1]; for (let i = 0; Date.now() < end; i++) { const d = `${stream[2]}-${i} `; pre += d; out({ type: 'text_delta', delta: d }); await sleep(50); } pre += '\n\n'; }
  if (num('toolhang')) {
    out({ type: 'tool_use_start', id: 'th1', name: 'bash' });
    out({ type: 'assistant_message', content: [{ type: 'text', text: 'Running a long command.' }, { type: 'tool_call', id: 'th1', name: 'bash', args: { command: 'sleep 999' } }], time: now() });
    out({ type: 'tool_call', id: 'th1', name: 'bash', args: { command: 'sleep 999' } });
    out({ type: 'tool_progress', id: 'th1', text: 'still going\n' });
    append({ type: 'message', message: { role: 'assistant', content: [{ text: 'Running a long command.' }, { id: 'th1', name: 'bash', arguments: { command: 'sleep 999' } }], time: now() } });
    await sleep(num('toolhang'));
    out({ type: 'tool_result', id: 'th1', is_error: false, content: [{ type: 'text', text: 'finally done' }] });
    append({ type: 'message', message: { role: 'tool', content: [{ call_id: 'th1', content: [{ text: 'finally done' }], is_error: false }], time: now() } });
    out({ type: 'assistant_start' });
  }
  if (/\[image\]/.test(ask)) {
    out({ type: 'tool_use_start', id: 'im1', name: 'screenshot' });
    out({ type: 'assistant_message', content: [{ type: 'text', text: 'Taking a picture.' }, { type: 'tool_call', id: 'im1', name: 'screenshot', args: { url: 'http://localhost/' } }], time: now() });
    out({ type: 'tool_call', id: 'im1', name: 'screenshot', args: { url: 'http://localhost/' } });
    out({ type: 'tool_result', id: 'im1', is_error: false, content: [{ type: 'text', text: 'picture taken' }, { type: 'image', mime_type: 'image/png', data: PNG_1PX }] });
    append({ type: 'message', message: { role: 'assistant', content: [{ text: 'Taking a picture.' }, { id: 'im1', name: 'screenshot', arguments: { url: 'http://localhost/' } }], time: now() } });
    append({ type: 'message', message: { role: 'tool', content: [{ call_id: 'im1', content: [{ text: 'picture taken' }, { mime_type: 'image/png', data: PNG_1PX }], is_error: false }], time: now() } });
    out({ type: 'assistant_start' });
  }
  if (mkSubFile) {
    out({ type: 'tool_call', id: 'mk1', name: 'write', args: { path: mkSubFile, content: '...' } });
    out({ type: 'tool_result', id: 'mk1', is_error: false, content: [{ type: 'text', text: 'wrote 1 line' }] });
    append({ type: 'message', message: { role: 'assistant', content: [{ text: 'Making the site.' }, { id: 'mk1', name: 'write', arguments: { path: mkSubFile, content: '...' } }], time: now() } });
    append({ type: 'message', message: { role: 'tool', content: [{ call_id: 'mk1', content: [{ text: 'wrote 1 line' }], is_error: false }], time: now() } });
    out({ type: 'assistant_start' });
  }
  if (/\[slow\]/.test(ask)) { for (let i = 0; i < 300; i++) { out({ type: 'text_delta', delta: `tick ${i} ` }); await sleep(100); } }
  if (/\[crash\]/.test(ask)) { out({ type: 'text_delta', delta: 'About to crash' }); await sleep(150); process.exit(137); }
  if (/\[tools\]/.test(ask)) {
    const target = path.join(cwd, 'fake-output.txt');
    out({ type: 'tool_use_start', id: 't1', name: 'write' });
    out({ type: 'assistant_message', content: [{ type: 'text', text: 'I will write a file.' }, { type: 'tool_call', id: 't1', name: 'write', args: { path: target, content: 'hello\nfrom\nfake zot\n' } }, { type: 'tool_call', id: 't2', name: 'bash', args: { command: 'echo done' } }], time: now() });
    out({ type: 'tool_call', id: 't1', name: 'write', args: { path: target, content: 'hello\nfrom\nfake zot\n' } });
    try { fs.writeFileSync(target, 'hello\nfrom\nfake zot\n'); } catch { /* read-only cwd */ }
    out({ type: 'tool_result', id: 't1', is_error: false, content: [{ type: 'text', text: 'wrote 3 lines' }] });
    if (num('toolsgap')) await sleep(num('toolsgap')); // [toolsgap:MS]: the failing step ends MS after the first one
    out({ type: 'tool_call', id: 't2', name: 'bash', args: { command: 'echo done' } });
    out({ type: 'tool_progress', id: 't2', text: 'done\n' });
    out({ type: 'tool_result', id: 't2', is_error: true, content: [{ type: 'text', text: 'exit status 1' }] });
    append({ type: 'message', message: { role: 'assistant', content: [{ text: 'I will write a file.' }, { id: 't1', name: 'write', arguments: { path: target, content: 'hello\nfrom\nfake zot\n' } }, { id: 't2', name: 'bash', arguments: { command: 'echo done' } }], time: now() } });
    append({ type: 'message', message: { role: 'tool', content: [{ call_id: 't1', content: [{ text: 'wrote 3 lines' }], is_error: false }, { call_id: 't2', content: [{ text: 'exit status 1' }], is_error: true }], time: now() } });
    out({ type: 'assistant_start' });
  }
  // [b3copy from to]: copies one file inside the project folder (how the b3 tests let "zot" edit a source file).
  const b3 = /\[b3copy ([\w./-]+) ([\w./-]+)\]/.exec(ask);
  if (b3 && !b3[1].includes('..') && !b3[2].includes('..') && !path.isAbsolute(b3[1]) && !path.isAbsolute(b3[2])) {
    // written, not copied: a copy keeps the old modification time on Windows and file watchers then ignore the change
    try { fs.writeFileSync(path.join(cwd, b3[2]), fs.readFileSync(path.join(cwd, b3[1]))); out({ type: 'text_delta', delta: 'copied. ' }); } catch (e) { out({ type: 'text_delta', delta: 'copy failed: ' + e.message + ' ' }); }
  }
  const big = /\[big\]/.test(ask);
  const echo = /\[echo\]([\s\S]*)$/.exec(ask);
  // The Studio tester brief: a short report with findings and the verdict line it asks for. It also says which
  // tools it was given and which focus areas came in, so the tests can check the brief.
  const tester = /senior QA engineer and security tester/.test(prompt);
  const answer = tester ? `## What this project is\nA small test site.\n\n## Findings\n- [high] security: form posts without a CSRF token, contact.html line 12, send the form from another origin, add a token.\n- [medium] seo: two pages share one title, /about and /team, give each its own title.\n- [low] responsive: footer links are 38 px tall on phones, footer.css line 4, raise to 44 px.\n\n## Passed\nNo horizontal scroll from 320 px. One h1 per page.\n\n## Not checked\nTOOLS ${flag('--tools') || 'all'} FOCUS ${['Database:', 'Security: OWASP', 'Payments:'].filter(s => prompt.includes(s)).join('|') || 'none'} DEV ${/Running dev server: http/.test(ask) ? 'yes' : 'no'}\n\nVERDICT: FAIL critical=0 high=1 medium=1 low=1`
    : echo ? pre + echo[1].replace(/\n*\[Attached files[\s\S]*$/, '').trim()
    : /\[args\]/.test(ask) ? pre + 'ARGS and PROMPT as zot received them:\n\n```json\n' + JSON.stringify({ args, cwd, prompt }, null, 1) + '\n```\n'
    : stream ? pre + `Fake answer to: ${prompt.replace(/\s+/g, ' ').slice(0, 60)}`
    : big ? ('# Big answer\n\n' + Array.from({ length: 400 }, (_, i) => `Line ${i} with some **bold** text and \`code\` and a [link](https://example.com).`).join('\n\n') + '\n\n```js\nconst x = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
    : `Fake answer to: ${prompt.replace(/\s+/g, ' ').slice(0, 60)}\n\n- one\n- two\n\n<script>window.__pwned = 1</script><img src=x onerror="window.__pwned=1">`;
  const fast = big || answer.length > 4000;
  const piece = answer.length > 40000 ? 2000 : 40;
  for (let i = stream ? pre.length : 0; i < answer.length; i += piece) { out({ type: 'text_delta', delta: answer.slice(i, i + piece) }); if (!fast) await sleep(8); }
  out({ type: 'assistant_message', content: [{ type: 'text', text: answer }], time: now() });
  append({ type: 'message', message: { role: 'assistant', content: [{ text: answer }], time: now() } });
  // [cost:N]: this answer costs N dollars (budget warnings).
  const costNow = num('cost') ? num('cost') : 0.0123;
  if (num('cost')) {
    // two steps, so a running total grows during the run
    out({ type: 'usage', input: 600, output: 100, reasoning: 0, cache_read: 0, cache_write: 0, cost_usd: costNow / 2, cumulative: { input: 600, output: 100, reasoning: 0, cache_read: 0, cache_write: 0, cost_usd: costNow / 2 } });
    await sleep(num('costwait') || 300);
  }
  const usage = { input_tokens: 1200, output_tokens: 300, reasoning_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: costNow };
  append({ type: 'usage', usage, cumulative: usage });
  out({ type: 'usage', input: 1200, output: 300, reasoning: 10, cache_read: 0, cache_write: 0, cost_usd: num('cost') ? costNow / 2 : costNow, cumulative: { input: 1200, output: 300, reasoning: 10, cache_read: 0, cache_write: 0, cost_usd: costNow } });
  out({ type: 'turn_end', stop: 'end_turn' });
  out({ type: 'done' });
  if (num('linger')) await sleep(num('linger'));
  process.exit(0);
});
