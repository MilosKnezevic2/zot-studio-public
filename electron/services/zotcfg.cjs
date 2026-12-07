'use strict';
// Settings backend of Zot Studio (channels cfg:*).
// Reads and edits zot's own files under ZOT_HOME plus Studio's own settings.
// Rules that hold for the whole file:
//   - no credential value is ever returned, logged or kept: auth.json is reduced to booleans right after parsing
//   - an invalid JSON file is reported and never overwritten
//   - writes are atomic (tmp file + rename), serialised per file, and keep everything they do not own
//   - every exported function catches its own errors and resolves { ok: false, error }

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => typeof v === 'string' && v.length > 0;
const emsg = (e) => String((e && e.message) || e);
const fail = (error, extra) => ({ ok: false, error: String(error), ...(extra || {}) });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pkey = (p) => { const r = path.resolve(String(p)); return IS_WIN ? r.toLowerCase() : r; };
const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

/* ------------------------------------------------------------------ options */
function defaultHome(env) {
  const e = env || process.env;
  if (e.ZOT_HOME) return e.ZOT_HOME;
  if (e.XDG_STATE_HOME) return path.join(e.XDG_STATE_HOME, 'zot');
  if (IS_WIN) return path.join(e.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'zot');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'zot');
  return path.join(os.homedir(), '.local', 'state', 'zot');
}

// Every public function takes (payload, options). Options: home (ZOT_HOME override), userHome, userData,
// zotPath, zotPrefixArgs (tests: run a script through node), env (for provider detection), testing,
// emit, audit, settings { get, set }, openPath.
function opts(o) {
  o = isObj(o) ? o : {};
  const env = isObj(o.env) ? o.env : process.env;
  return {
    home: path.resolve(o.home || defaultHome(process.env)),
    userHome: path.resolve(o.userHome || os.homedir()),
    userData: o.userData ? path.resolve(o.userData) : null,
    logsDir: str(o.logsDir) ? path.resolve(o.logsDir) : null,
    zotPath: str(o.zotPath) ? o.zotPath : 'zot',
    zotPrefixArgs: Array.isArray(o.zotPrefixArgs) ? o.zotPrefixArgs.map(String) : [],
    runAsNode: !!o.runAsNode,
    env,
    testing: !!o.testing,
    emit: typeof o.emit === 'function' ? o.emit : () => {},
    audit: typeof o.audit === 'function' ? o.audit : () => {},
    settings: o.settings && typeof o.settings.get === 'function' ? o.settings : null,
    openPath: typeof o.openPath === 'function' ? o.openPath : null,
    watchMs: Number.isFinite(o.watchMs) ? o.watchMs : 10 * 60 * 1000,
    pollMs: Number.isFinite(o.pollMs) ? o.pollMs : 1000,
    // tests only: a stand-in for fetch (the limits check). Never set by the app.
    fetch: typeof o.fetch === 'function' ? o.fetch : null,
    // Restore: the main process merges a backup's Studio state and drafts into the live ones; notices are window banners.
    restoreState: typeof o.restoreState === 'function' ? o.restoreState : null,
    restoreDrafts: typeof o.restoreDrafts === 'function' ? o.restoreDrafts : null,
    notice: typeof o.notice === 'function' ? o.notice : null,
    clearNotice: typeof o.clearNotice === 'function' ? o.clearNotice : null,
    machine: str(o.machine) ? o.machine : null,
  };
}

function fromCtx(ctx) {
  ctx = ctx || {};
  const p = ctx.paths || {};
  let zotPath = 'zot';
  try { if (typeof ctx.zotPath === 'function') zotPath = ctx.zotPath() || 'zot'; } catch { /* keep default */ }
  const testing = !!ctx.testing;
  // Automated runs use the scripted stand-in: the app's own executable, started as plain node.
  // ZOT_STUDIO_NO_ZOT ("zot is not installed") wins, as in main.cjs and store.cjs: otherwise Settings kept using the
  // scripted zot in a nozot run, and the missing-zot states of Accounts and Models were never really exercised.
  const fake = testing && str(process.env.ZOT_STUDIO_FAKE_ZOT) && !process.env.ZOT_STUDIO_NO_ZOT ? process.env.ZOT_STUDIO_FAKE_ZOT : null;
  // A test run must never reach the real zot folder, even if the app forgot to hand over a path.
  const home = p.zotHome || (testing ? (process.env.ZOT_HOME || path.join(os.tmpdir(), 'zot-studio-test', 'zot-home')) : undefined);
  // The same goes for the person's own home folder (~/.claude/skills, ~/.agents/skills): an automated run gets an
  // empty stand-in inside its profile, so it neither lists nor depends on what is installed on this computer.
  const userHome = testing && !process.env.ZOT_STUDIO_REAL_HOME && p.userData ? path.join(p.userData, 'user-home') : p.home;
  return {
    home, userHome, userData: p.userData, logsDir: p.logs, testing,
    zotPath: fake ? process.execPath : zotPath, zotPrefixArgs: fake ? [fake] : [], runAsNode: !!fake,
    emit: typeof ctx.emit === 'function' ? (c, d) => { try { ctx.emit(c, d); } catch { /* window gone */ } } : undefined,
    audit: typeof ctx.audit === 'function' ? (a, d) => { try { ctx.audit(a, d); } catch { /* audit must never break an action */ } } : undefined,
    settings: ctx.settings, openPath: ctx.openPath,
    restoreState: ctx.restoreState, restoreDrafts: ctx.restoreDrafts, notice: ctx.notice, clearNotice: ctx.clearNotice,
  };
}

/* ------------------------------------------------------------------ tolerant JSON + atomic writes */
// The parser's own message can quote a piece of the file (a key from auth.json, for example), so it is never passed on.
function jsonProblem(text, e) {
  const m = /position (\d+)/.exec(emsg(e));
  if (!m) return 'it is not valid JSON';
  const line = text.slice(0, +m[1]).split('\n').length;
  return `it is not valid JSON (problem near line ${line})`;
}

async function readJson(file) {
  let raw;
  try { raw = await fsp.readFile(file, 'utf8'); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return { ok: true, exists: false, data: {} };
    return fail(`Could not read ${file} (${(e && e.code) || 'error'}).`, { file });
  }
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.trim()) return { ok: true, exists: true, data: {} };
  let data;
  try { data = JSON.parse(text); } catch (e) {
    return fail(`${file} was left untouched because ${jsonProblem(text, e)}. Fix or remove the file first.`, { invalid: true, file });
  }
  if (!isObj(data)) return fail(`${file} was left untouched because it does not contain a JSON object. Fix or remove the file first.`, { invalid: true, file });
  return { ok: true, exists: true, data, style: jsonStyle(text), lossy: lossyNumbers(text) };
}

// Numbers that JavaScript cannot hold exactly (more than ~16 significant digits, 12345678901234567890123,
// 1.0000000000000001): writing the file back would silently change them. Returns the first few such literals.
// A plain scanner, not a regex: it has to cope with 20 MB strings.
function lossyNumbers(text) {
  const norm = (t) => {
    const m = /^-?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
    if (!m) return t;
    let digits = (m[1] || '') + (m[2] || '');
    let exp = (m[3] ? +m[3] : 0) - (m[2] || '').length;
    const lead = digits.match(/^0*/)[0].length;
    digits = digits.slice(lead);
    const trail = digits.match(/0*$/)[0].length;
    if (trail) { digits = digits.slice(0, digits.length - trail); exp += trail; }
    return digits ? `${t[0] === '-' ? '-' : ''}${digits}e${exp}` : '0';
  };
  const out = [];
  for (let i = 0; i < text.length && out.length < 3; i++) {
    const c = text[i];
    if (c === '"') { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++; continue; }
    if (c === '-' || (c >= '0' && c <= '9')) {
      let j = i + 1;
      while (j < text.length && /[0-9.eE+-]/.test(text[j])) j++;
      const tok = text.slice(i, j);
      // only literals with many digits can lose anything; short ones are skipped quickly
      if (tok.replace(/[^0-9]/g, '').length > 15 && norm(tok) !== norm(String(Number(tok)))) out.push(tok.slice(0, 40));
      i = j - 1;
    }
  }
  return out;
}

// Indentation (spaces or a tab) and line endings of an existing JSON file. A one-line file gets the usual 2 spaces.
function jsonStyle(text) {
  const m = /\n([ \t]+)"/.exec(text);
  let indent = 2;
  if (m) indent = m[1].includes('\t') ? '\t' : Math.min(8, m[1].length);
  return { indent, eol: /\r\n/.test(text) ? '\r\n' : '\n' };
}

const queues = new Map();
function enqueue(file, job) {
  const k = pkey(file);
  const prev = queues.get(k) || Promise.resolve();
  const next = prev.then(job, job);
  const tail = next.catch(() => {});
  queues.set(k, tail);
  tail.then(() => { if (queues.get(k) === tail) queues.delete(k); });
  return next;
}

const backedUp = new Set(); // files that already got their one backup in this session

// Where the one backup copy of a file goes. Normally next to it. A file inside a project (.zot/mcp.json, a project or
// parent-folder AGENTS.md) gets its copy in ZOT_HOME\studio-backups instead: next to it, the copy would be picked up
// by "git add -A" (Studio's Commit) even when the person keeps the original out of Git, and .zot/mcp.json can hold
// tokens in headers or env values.
function backupPath(target, bakDir) {
  if (!bakDir) return `${target}.studio-bak`;
  const id = require('crypto').createHash('sha1').update(pkey(target)).digest('hex').slice(0, 12);
  return path.join(bakDir, `${id}-${path.basename(target)}.studio-bak`);
}

async function writeAtomic(file, text, mode, noBackup, bakDir) {
  let target = path.resolve(file);
  try { target = await fsp.realpath(target); } catch { /* new file */ }
  await fsp.mkdir(path.dirname(target), { recursive: true });
  let useMode = mode || 0o644;
  let existed = false;
  try { useMode = (await fsp.stat(target)).mode & 0o777; existed = true; } catch { /* new file */ }
  // A read-only file cannot be replaced: say so at once, before a backup or a temp file is left next to it.
  if (existed && (useMode & 0o200) === 0) throw Object.assign(new Error('read-only file'), { code: 'EPERM' });
  const k = pkey(target);
  if (!backedUp.has(k)) {
    if (existed && !noBackup) {
      const bak = backupPath(target, bakDir);
      // A backup left behind read-only (copied from a read-only original) must not block every later save.
      await fsp.chmod(bak, 0o666).catch(() => {});
      try {
        if (bakDir) await fsp.mkdir(bakDir, { recursive: true });
        await fsp.copyFile(target, bak);
        // The copy of a credential file must not be more readable than the original, but it stays replaceable.
        await fsp.chmod(bak, useMode | 0o200).catch(() => {});
      } catch { /* the backup is a convenience: saving goes on without it */ }
    }
    backedUp.add(k);
  }
  const tmp = `${target}.tmp-${process.pid}`;
  try {
    const fh = await fsp.open(tmp, 'w', useMode);
    try { await fh.writeFile(text, 'utf8'); await fh.sync().catch(() => {}); } finally { await fh.close(); }
    let last;
    for (let i = 0; i < 8; i++) {
      try { await fsp.rename(tmp, target); last = null; break; } catch (e) {
        last = e;
        if (!e || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) break;
        await sleep(30 * (i + 1));
      }
    }
    if (last) throw last;
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {});
    throw e;
  }
}

// Read-modify-write of one JSON file. mutate(data) edits in place; returning { ok: false } aborts without writing.
function updateJson(file, mutate, o) {
  o = o || {};
  return enqueue(file, async () => {
    const r = await readJson(file);
    if (!r.ok) return r;
    if (!r.exists && o.mustExist) return { ok: true, changed: false, missing: true };
    const before = JSON.stringify(r.data);
    const res = await mutate(r.data);
    if (res && res.ok === false) return res;
    const changed = JSON.stringify(r.data) !== before;
    if (changed && r.lossy && r.lossy.length) {
      return fail(`${file} was left untouched: it contains the number ${r.lossy[0]}, which Studio cannot write back exactly. Change this setting in a text editor, or in zot itself.`, { lossy: true, file });
    }
    if (changed) {
      // Keep the look of a file somebody formatted by hand: its indentation and its line endings.
      const style = r.style || { indent: 2, eol: '\n' };
      let text = JSON.stringify(r.data, null, style.indent) + '\n';
      if (style.eol === '\r\n') text = text.replace(/\n/g, '\r\n');
      await writeAtomic(file, text, o.mode, o.noBackup, o.bakDir);
    }
    return { ok: true, changed, ...(res || {}) };
  }).catch(e => fail(saveProblem(file, e)));
}

// Why a file could not be written, in words a person can act on.
function saveProblem(file, e) {
  const code = (e && e.code) || '';
  if (code === 'EPERM' || code === 'EACCES' || code === 'EROFS') return `Could not save ${file}: the file is read-only or you are not allowed to change it (${code}).`;
  if (code === 'EBUSY') return `Could not save ${file}: another program has the file open (EBUSY). Close it there and try again.`;
  if (code === 'ENOSPC') return `Could not save ${file}: the disk is full (ENOSPC).`;
  return `Could not save ${file}: ${code || emsg(e)}`;
}

function writeTextAtomic(file, text, bakDir) {
  return enqueue(file, () => writeAtomic(file, text, undefined, false, bakDir)).then(() => ({ ok: true }), e => fail(saveProblem(file, e)));
}
// Files outside ZOT_HOME (inside a project or above it) keep their backup in ZOT_HOME\studio-backups.
const bakDirFor = (file, o) => (within(pkey(file), pkey(o.home)) ? undefined : path.join(o.home, 'studio-backups'));

/* ------------------------------------------------------------------ running zot */
function runProc(file, args, o) {
  o = o || {};
  const max = o.max || 16 * 1024 * 1024;
  return new Promise(resolve => {
    let child;
    let done = false;
    let out = '';
    let err = '';
    let timer = null;
    const fin = (r) => { if (done) return; done = true; clearTimeout(timer); resolve({ stdout: out, stderr: err, ...r }); };
    try {
      child = spawn(file, args, { windowsHide: true, cwd: o.cwd, env: o.env || process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { fin({ code: null, error: emsg(e), notFound: !!e && (e.code === 'ENOENT' || e.code === 'EINVAL') }); return; }
    timer = setTimeout(() => { try { child.kill(); } catch { /* already gone */ } fin({ code: null, timedOut: true, error: 'timed out' }); }, o.timeout || 10000);
    child.on('error', e => fin({ code: null, error: emsg(e), notFound: !!e && e.code === 'ENOENT' }));
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => { if (out.length < max) out += d; });
    child.stderr.on('data', d => { if (err.length < 200000) err += d; });
    child.on('close', code => fin({ code }));
    child.stdin.on('error', () => {});
    try { child.stdin.end(o.input == null ? '' : o.input); } catch { /* child already closed stdin */ }
  });
}

const zotEnv = (o) => ({ ...process.env, ZOT_HOME: o.home, NO_COLOR: '1', ...(o.runAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}) });
const runZot = (o, args, extra) => runProc(o.zotPath, [...o.zotPrefixArgs, ...args], { env: zotEnv(o), cwd: fs.existsSync(o.userHome) ? o.userHome : undefined, ...(extra || {}) });
const stripAnsi = (s) => String(s || '').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
const NOT_FOUND = 'zot was not found. Choose where zot is installed in Settings, About.';

function whichZot(o) {
  const p = o.zotPath;
  if (path.isAbsolute(p)) return p;
  if (/[\\/]/.test(p)) return path.resolve(p);
  const exts = IS_WIN ? ['', ...String(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';')] : [''];
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const x of exts) {
      const full = path.join(dir, p + x);
      try { if (fs.statSync(full).isFile()) return full; } catch { /* next */ }
    }
  }
  return p;
}

async function overview(_p, o) {
  o = opts(o);
  const r = await runZot(o, ['--version'], { timeout: 10000 });
  const text = stripAnsi(r.stdout || r.stderr).trim();
  const m = /(\d+\.\d+\.\d+[^\s)]*)/.exec(text);
  const found = !r.notFound && !r.timedOut && r.code === 0 && !!text;
  return {
    ok: true,
    zot: { path: whichZot(o), found, version: found && m ? m[1] : null, detail: found ? text.split(/\r?\n/)[0].slice(0, 200) : (r.timedOut ? 'zot did not answer in 10 seconds.' : NOT_FOUND) },
    home: o.home,
    gh: null,
  };
}

const modelCache = new Map(); // key -> { at, models } | { pending }
async function models(p, o) {
  o = opts(o);
  const key = `${o.zotPath}|${o.zotPrefixArgs.join('|')}|${pkey(o.home)}`;
  const hit = modelCache.get(key);
  if (hit && hit.pending) return hit.pending;
  if (!(p && p.refresh) && hit && Date.now() - hit.at < 5 * 60 * 1000) return { ok: true, models: hit.models, cached: true };
  const pending = (async () => {
    const r = await runZot(o, ['--list-models-json'], { timeout: 30000 });
    if (r.notFound) return fail(NOT_FOUND, { notFound: true });
    if (r.timedOut) return fail('zot did not list its models in 30 seconds.');
    let arr;
    try { arr = JSON.parse(String(r.stdout).replace(/^\uFEFF/, '')); } catch { arr = null; }
    if (!Array.isArray(arr)) return fail(stripAnsi(r.stderr).trim().split(/\r?\n/)[0].slice(0, 300) || 'zot did not return a model list.');
    const list = [];
    for (const m of arr) {
      if (!isObj(m) || !str(m.provider) || !str(m.id)) continue;
      list.push({
        provider: m.provider, id: m.id, name: str(m.name) ? m.name : m.id, reasoning: !!m.reasoning,
        context_window: Number.isFinite(m.context_window) ? m.context_window : 0,
        max_output: Number.isFinite(m.max_output) ? m.max_output : 0,
        source: str(m.source) ? m.source : 'catalog',
      });
    }
    modelCache.set(key, { at: Date.now(), models: list });
    return { ok: true, models: list, cached: false };
  })().catch(e => fail(emsg(e)));
  modelCache.set(key, { pending });
  const res = await pending;
  if (modelCache.get(key) && modelCache.get(key).pending === pending) { if (hit && hit.models) modelCache.set(key, hit); else modelCache.delete(key); }
  return res;
}

/* ------------------------------------------------------------------ providers */
const PROVIDER_RE = /^[a-z0-9][a-z0-9._-]{0,60}$/;

const SUBSCRIPTIONS = [
  { id: 'anthropic', name: 'Claude', note: 'Claude Pro or Max subscription.' },
  { id: 'openai-codex', name: 'ChatGPT', note: 'ChatGPT Plus or Pro (Codex). Separate from the OpenAI API key.' },
  { id: 'github-copilot', name: 'GitHub Copilot', note: 'GitHub Copilot subscription. Models depend on your plan and organisation policy.' },
  { id: 'kimi', name: 'Kimi', note: 'Kimi subscription.' },
  { id: 'xai', name: 'xAI', note: 'SuperGrok or X Premium.' },
];

// The API-key table of providers.md: [stored id, display name, environment variables].
const KEY_TABLE = [
  ['anthropic', 'Anthropic', 'ANTHROPIC_API_KEY'], ['openai', 'OpenAI', 'OPENAI_API_KEY'], ['openai-responses', 'OpenAI Responses', 'OPENAI_API_KEY'],
  ['google', 'Google Gemini', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'], ['openrouter', 'OpenRouter', 'OPENROUTER_API_KEY'], ['deepseek', 'DeepSeek', 'DEEPSEEK_API_KEY'],
  ['xai', 'xAI', 'XAI_API_KEY'], ['mistral', 'Mistral', 'MISTRAL_API_KEY'], ['groq', 'Groq', 'GROQ_API_KEY'], ['kimi', 'Kimi', 'KIMI_API_KEY', 'MOONSHOT_API_KEY'],
  ['moonshotai', 'Moonshot AI', 'MOONSHOT_API_KEY'], ['moonshotai-cn', 'Moonshot AI China', 'MOONSHOT_API_KEY'], ['cerebras', 'Cerebras', 'CEREBRAS_API_KEY'],
  ['together', 'Together AI', 'TOGETHER_API_KEY'], ['huggingface', 'Hugging Face', 'HF_TOKEN'], ['gondola', 'Gondola', 'GONDOLA_API_KEY'],
  ['yolo-auto', 'Yolo-Auto', 'YOLO_AUTO_API_KEY'], ['cheaperinference', 'Cheaper Inference', 'CHEAPER_INFERENCE_API_KEY'], ['opper', 'Opper', 'OPPER_API_KEY'],
  ['runcrate', 'Runcrate', 'RUNCRATE_API_KEY'], ['cloudgpu', 'CloudGPU', 'CLOUDGPU_API_KEY'], ['uberllm', 'UberLLM', 'UBERLLM_API_KEY'], ['zai', 'ZAI', 'ZAI_API_KEY'],
  ['xiaomi', 'Xiaomi MiMo', 'XIAOMI_API_KEY'], ['xiaomi-token-plan-ams', 'Xiaomi Token Plan Amsterdam', 'XIAOMI_TOKEN_PLAN_AMS_API_KEY'],
  ['xiaomi-token-plan-cn', 'Xiaomi Token Plan China', 'XIAOMI_TOKEN_PLAN_CN_API_KEY'], ['xiaomi-token-plan-sgp', 'Xiaomi Token Plan Singapore', 'XIAOMI_TOKEN_PLAN_SGP_API_KEY'],
  ['minimax', 'MiniMax', 'MINIMAX_API_KEY'], ['minimax-cn', 'MiniMax China', 'MINIMAX_CN_API_KEY', 'MINIMAX_API_KEY'], ['fireworks', 'Fireworks', 'FIREWORKS_API_KEY'],
  ['vercel-ai-gateway', 'Vercel AI Gateway', 'AI_GATEWAY_API_KEY'], ['opencode', 'OpenCode Zen', 'OPENCODE_API_KEY'], ['opencode-go', 'OpenCode Go', 'OPENCODE_API_KEY'],
  ['github-copilot', 'GitHub Copilot token', 'COPILOT_GITHUB_TOKEN', 'GITHUB_COPILOT_TOKEN'],
];

const LOCAL = [
  { id: 'ollama', name: 'Ollama', envs: [], note: 'Needs no sign-in. The Ollama server must be running and have the model installed.',
    steps: ['Start Ollama on this computer (it normally listens on http://localhost:11434).', 'Install a model, for example: ollama pull qwen3.5:4b', 'Pick the model under Models and defaults, or run: zot --provider ollama --model qwen3.5:4b'] },
  { id: 'lmstudio', name: 'LM Studio', envs: [], note: 'A server address has to be registered once in zot.',
    steps: ['Start the local server in LM Studio.', 'Open a terminal and run: zot', 'Type /login, choose api key, select LM Studio.', 'Enter the server URL, for example http://localhost:1234, then an optional API key.', 'Listing models does not load them. Loading depends on the auto-load setting of LM Studio.'] },
  { id: 'llama.cpp', name: 'llama.cpp', envs: ['LLAMA_BASE_URL'], note: 'Connects to a llama.cpp router (llama-server without a fixed model).',
    steps: ['Start the router: llama-server --models-dir ~/llama-models --no-models-autoload --jinja --host 127.0.0.1 --port 8080', 'Check it: curl http://127.0.0.1:8080/models must return JSON with a data array.', 'Open a terminal and run: zot', 'Type /login, choose api key, select llama.cpp.', 'Enter http://127.0.0.1:8080 (without /v1), then an optional key.', 'Alternative: set LLAMA_BASE_URL (and LLAMA_API_KEY) before starting Studio.'] },
];

const CLOUD = [
  { id: 'amazon-bedrock', name: 'Amazon Bedrock', envs: ['AWS_PROFILE', 'AWS_ACCESS_KEY_ID', 'AWS_BEARER_TOKEN_BEDROCK'], all: false, note: 'Uses your AWS credentials, not a pasted key.',
    steps: ['One of: AWS_PROFILE=your-profile', 'or: AWS_ACCESS_KEY_ID=... and AWS_SECRET_ACCESS_KEY=... (AWS_SESSION_TOKEN=... for temporary credentials)', 'or: AWS_BEARER_TOKEN_BEDROCK=bedrock-api-key-...', 'AWS_REGION=us-east-1'] },
  { id: 'google-vertex', name: 'Google Vertex AI', envs: ['GOOGLE_CLOUD_API_KEY'], all: true, note: 'Google Cloud API key or application-default credentials.',
    steps: ['GOOGLE_CLOUD_API_KEY=...', 'For service-account or application-default credentials set the standard Google variables of your deployment.'] },
  { id: 'cloudflare-workers-ai', name: 'Cloudflare Workers AI', envs: ['CLOUDFLARE_API_KEY', 'CLOUDFLARE_ACCOUNT_ID'], all: true, note: 'Cloudflare token plus account ID.',
    steps: ['CLOUDFLARE_API_KEY=...', 'CLOUDFLARE_ACCOUNT_ID=...'] },
  { id: 'cloudflare-ai-gateway', name: 'Cloudflare AI Gateway', envs: ['CLOUDFLARE_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_GATEWAY_ID'], all: true, note: 'Cloudflare token plus account and gateway IDs.',
    steps: ['CLOUDFLARE_API_KEY=...', 'CLOUDFLARE_ACCOUNT_ID=...', 'CLOUDFLARE_GATEWAY_ID=...'] },
  { id: 'azure-openai-responses', name: 'Azure OpenAI Responses', envs: ['AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_BASE_URL'], all: true, note: 'Azure resource URL plus key.',
    steps: ['AZURE_OPENAI_API_KEY=...', 'AZURE_OPENAI_BASE_URL=https://your-resource.openai.azure.com', 'AZURE_OPENAI_API_VERSION=v1 (optional, v1 is the default)', "AZURE_OPENAI_DEPLOYMENT_NAME_MAP='model-id=deployment-name' (only when deployment names differ)"] },
];

const BUILTIN_IDS = new Set([...SUBSCRIPTIONS.map(p => p.id), ...KEY_TABLE.map(p => p[0]), ...LOCAL.map(p => p.id), ...CLOUD.map(p => p.id)]);

// Where zot stores a provider inside auth.json. Dedicated top-level fields use underscores (github_copilot),
// and the ChatGPT subscription shares the "openai" entry with the OpenAI API key.
// OpenAI Responses has its own stored key (providers.md), so it must not be mixed up with the OpenAI entry.
const TOP_ALIAS = { 'openai-codex': 'openai' };
function storageKeys(id) {
  const set = new Set([id, id.replace(/-/g, '_')]);
  if (TOP_ALIAS[id]) set.add(TOP_ALIAS[id]);
  return [...set];
}

const OAUTH_FIELDS = ['access_token', 'refresh_token', 'oauth_token', 'id_token', 'token'];
const KEY_FIELDS = ['api_key', 'api_key_command'];

// Reduces one auth.json entry to booleans. Nothing else about the entry survives this function.
function credShape(entry) {
  const s = { oauth: false, key: false, command: false, other: false };
  if (typeof entry === 'string') { s.key = entry.length > 0; return s; }
  if (!isObj(entry)) return s;
  if (isObj(entry.oauth) && OAUTH_FIELDS.some(k => str(entry.oauth[k]))) s.oauth = true;
  if (OAUTH_FIELDS.some(k => str(entry[k]))) s.oauth = true;
  if (str(entry.api_key)) s.key = true;
  if (isObj(entry.api_key_command) && str(entry.api_key_command.program)) s.command = true;
  for (const k of Object.keys(entry)) {
    if (k === 'oauth' || KEY_FIELDS.includes(k) || OAUTH_FIELDS.includes(k)) continue;
    const v = entry[k];
    if (str(v) || (isObj(v) && Object.keys(v).length > 0)) s.other = true;
  }
  return s;
}

// -> { ok, top: { name: shape }, extra: { name: shape } } with booleans only. The parsed file is dropped here.
async function authShapes(o) {
  const r = await readJson(path.join(o.home, 'auth.json'));
  if (!r.ok) return { ok: false, error: r.error, invalid: !!r.invalid, top: {}, extra: {} };
  const top = {};
  const extra = {};
  for (const k of Object.keys(r.data)) {
    if (k === 'additional_api_key_creds') continue;
    top[k] = credShape(r.data[k]);
  }
  const add = r.data.additional_api_key_creds;
  if (isObj(add)) for (const k of Object.keys(add)) extra[k] = credShape(add[k]);
  r.data = null;
  return { ok: true, top, extra };
}

function shapeFor(shapes, id) {
  const s = { oauth: false, key: false, command: false, other: false };
  const add = (x) => { if (x) for (const k of Object.keys(s)) s[k] = s[k] || !!x[k]; };
  for (const k of storageKeys(id)) if (Object.prototype.hasOwnProperty.call(shapes.top, k)) add(shapes.top[k]);
  if (Object.prototype.hasOwnProperty.call(shapes.extra, id)) add(shapes.extra[id]);
  return s;
}

const envSet = (env, names) => names.filter(n => str(env[n]) && String(env[n]).trim().length > 0);
const customEnv = (id) => `${id.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;

// Well-known token formats (OpenAI/Anthropic sk-, GitHub, GitLab, Slack, AWS, Google, JWT, Hugging Face ...).
const TOKEN_PREFIX = /^(?:(?:sk|pk|rk)[-_]|(?:ghp|gho|ghu|ghs|ghr)_|github_pat_|glpat-|xox[abprs]-|(?:AKIA|ASIA)[A-Z0-9]{12}|AIza|ya29\.|eyJ[\w-]{8,}\.|(?:hf|r8|gsk|npm|shpat|dop_v1)_|(?:xai|pplx)-|SG\.)/;
// A word that is most likely a credential: a known token format, or a long run of letters AND digits without
// separators a path, a package name or a sentence would have. Masking too much only hides a harmless word.
function looksSecret(v) {
  if (typeof v !== 'string' || v.length < 16 || /^\$\{[^}]+\}$/.test(v)) return false;
  if (TOKEN_PREFIX.test(v)) return true;
  if (!/^[A-Za-z0-9_\-.=+/]+$/.test(v)) return false;
  // one unbroken run of 20+ letters and digits, with both in it (base64, hex, random ids); "server-filesystem-2024" has none
  return (v.match(/[A-Za-z0-9]{20,}/g) || []).some(r => (r.match(/\d/g) || []).length >= 3 && (r.match(/[A-Za-z]/g) || []).length >= 3);
}
function safeUrl(u) {
  if (typeof u !== 'string') return '';
  let s = u.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/i, '$1');
  // values in the query and in the fragment (#access_token=...)
  s = s.replace(/([?&#][^=&#\s]+=)([^&#\s]*)/g, (m, k, v) => (v === '' || /^\$\{[^}]+\}$/.test(v) ? m : `${k}***`));
  // a token used as a path segment (https://host/mcp/<token>/sse) or as the whole fragment
  s = s.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/?#\s]*)([^?#\s]*)/i, (m, origin, p) => origin + p.split('/').map(seg => (looksSecret(seg) ? '***' : seg)).join('/'));
  s = s.replace(/#([^=&#\s]+)$/, (m, f) => (looksSecret(f) ? '#***' : m));
  return s.slice(0, 500);
}

async function customProviders(o) {
  const r = await readJson(path.join(o.home, 'models.json'));
  if (!r.ok || !isObj(r.data.providers)) return [];
  const list = [];
  for (const id of Object.keys(r.data.providers)) {
    const p = r.data.providers[id];
    if (BUILTIN_IDS.has(id) || !isObj(p) || !PROVIDER_RE.test(id)) continue;
    list.push({ id, name: id, baseUrl: safeUrl(p.baseUrl), api: str(p.api) ? p.api : 'openai', noAuth: p.auth === 'none' });
  }
  return list;
}

async function providers(_p, o) {
  o = opts(o);
  const shapes = await authShapes(o);
  const out = [];
  for (const p of SUBSCRIPTIONS) {
    const s = shapeFor(shapes, p.id);
    // A dedicated entry that holds something which is not an API key counts as a stored sign-in.
    const connected = s.oauth || (s.other && !s.key && !s.command);
    out.push({ id: p.id, name: p.name, kind: 'subscription', connected, via: connected ? 'oauth' : null, env: null, note: p.note });
  }
  for (const [id, name, ...envs] of KEY_TABLE) {
    const s = shapeFor(shapes, id);
    const env = envSet(o.env, envs);
    const via = s.key ? 'key' : s.command ? 'command' : env.length ? 'env' : null;
    out.push({ id, name, kind: 'key', connected: !!via, via, env: envs[0], envs, note: via === 'env' ? `Set through ${env[0]}` : via === 'command' ? 'Key comes from a command in auth.json' : '' });
  }
  for (const p of LOCAL) {
    const s = shapeFor(shapes, p.id);
    const env = envSet(o.env, p.envs);
    const stored = s.key || s.command || s.other;
    const needsLogin = p.id !== 'ollama';
    out.push({ id: p.id, name: p.name, kind: 'local', connected: needsLogin && (stored || env.length > 0), via: needsLogin && !stored && env.length ? 'env' : null, env: p.envs[0] || null, envs: p.envs, note: p.note, steps: p.steps, needsLogin });
  }
  for (const p of CLOUD) {
    const env = envSet(o.env, p.envs);
    const connected = p.all ? env.length === p.envs.length : env.length > 0;
    const missing = p.all ? p.envs.filter(n => !env.includes(n)) : (connected ? [] : p.envs);
    out.push({ id: p.id, name: p.name, kind: 'cloud', connected, via: connected ? 'env' : null, env: p.envs[0], envs: p.envs, note: p.note, steps: p.steps, missing });
  }
  for (const c of await customProviders(o)) {
    const s = shapeFor(shapes, c.id);
    const envName = customEnv(c.id);
    const env = envSet(o.env, [envName]);
    const via = c.noAuth ? null : s.key ? 'key' : s.command ? 'command' : env.length ? 'env' : null;
    out.push({ id: c.id, name: c.name, kind: 'custom', connected: c.noAuth || !!via, via, env: envName, envs: [envName], note: c.noAuth ? 'No key needed for this endpoint' : (c.baseUrl || 'Defined in models.json'), baseUrl: c.baseUrl, api: c.api, noAuth: c.noAuth });
  }
  const res = { ok: true, providers: out, authFile: path.join(o.home, 'auth.json') };
  if (!shapes.ok) { res.authInvalid = !!shapes.invalid; res.authError = shapes.error; }
  return res;
}

function checkKey(key) {
  if (typeof key !== 'string' || key.length === 0) return 'Paste your key first.';
  if (/[\s\u0000]/.test(key)) return 'A key cannot contain spaces, line breaks or NUL characters.';
  // A key travels in an HTTP header, so anything outside plain printable characters can never be right
  // (typical cause: an invisible character or a typographic dash picked up while copying).
  if (/[^\x21-\x7e]/.test(key)) return 'A key can only contain plain letters, digits and symbols. Copy it again from the provider page.';
  if (key.length < 8) return 'That key is too short (8 characters at least). Check that you copied all of it.';
  if (key.length > 4096) return 'That key is too long (4096 characters at most).';
  return '';
}

function maskSecret(text, secret) {
  let s = stripAnsi(text);
  if (secret) s = s.split(secret).join('***');
  return s.replace(/\s+/g, ' ').trim().slice(0, 500);
}

async function setKey(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  if (typeof p.provider !== 'string' || !PROVIDER_RE.test(p.provider)) return fail('That provider name is not valid.');
  const bad = checkKey(p.key);
  if (bad) return fail(bad);
  const key = p.key;
  // The key travels on stdin only: never as an argument and never in the environment.
  const r = await runZot(o, ['auth', 'set', p.provider, '--stdin'], { timeout: 30000, input: key });
  if (r.notFound) return fail(NOT_FOUND, { notFound: true });
  if (r.timedOut) return fail('zot did not finish checking the key in 30 seconds. Nothing was changed.');
  if (r.code !== 0) return fail(maskSecret(r.stderr || r.stdout, key) || `zot refused the key (exit code ${r.code}).`);
  o.audit('auth.setKey', { provider: p.provider });
  return { ok: true };
}

async function signOut(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  const id = p.provider;
  if (typeof id !== 'string' || !PROVIDER_RE.test(id)) return fail('That provider name is not valid.');
  // The ChatGPT sign-in and the OpenAI key live in one entry, as do a Claude sign-in and an Anthropic key:
  // only the chosen half is removed.
  const part = p.kind === 'subscription' || id === 'openai-codex' ? 'oauth' : (p.kind === 'key' || id === 'openai' || id === 'openai-responses') ? 'key' : 'all';
  let removed = false;
  const strip = (holder, name) => {
    if (!Object.prototype.hasOwnProperty.call(holder, name)) return;
    const e = holder[name];
    if (part === 'all' || !isObj(e)) { delete holder[name]; removed = true; return; }
    const fields = part === 'oauth' ? ['oauth', ...OAUTH_FIELDS] : KEY_FIELDS;
    for (const f of fields) if (Object.prototype.hasOwnProperty.call(e, f)) { delete e[f]; removed = true; }
    if (part === 'oauth' && !KEY_FIELDS.some(f => Object.prototype.hasOwnProperty.call(e, f))) { delete holder[name]; removed = true; }
    else if (Object.keys(e).length === 0) delete holder[name];
  };
  const r = await updateJson(path.join(o.home, 'auth.json'), (data) => {
    for (const k of storageKeys(id)) if (k !== 'additional_api_key_creds') strip(data, k);
    if (isObj(data.additional_api_key_creds)) strip(data.additional_api_key_creds, id);
    // No .studio-bak for this file: a backup would keep the credential that was just removed on disk.
  }, { mustExist: true, mode: 0o600, noBackup: true });
  if (!r.ok) return r;
  o.audit('auth.signOut', { provider: id });
  const row = [...KEY_TABLE].find(x => x[0] === id);
  const envs = part === 'oauth' ? [] : envSet(o.env, row ? row.slice(2) : [customEnv(id)]);
  return { ok: true, removed, envStill: envs[0] || null };
}

/* ------------------------------------------------------------------ subscription sign-in (terminal + watcher) */
let watch = null; // { stop }

function stopWatch() {
  if (watch) { const w = watch; watch = null; w.stop(); }
}

async function connectedSet(o) {
  const r = await providers(null, o);
  return r.providers.filter(x => x.connected).map(x => `${x.kind}:${x.id}`).sort().join(',');
}

function startAuthWatch(o, provider) {
  stopWatch();
  let stopped = false;
  let busy = false;
  let last = null;
  let fsw = null;
  const check = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      const now = await connectedSet(o);
      if (stopped) return;
      if (last !== null && now !== last) o.emit('cfg:authChanged', { provider });
      last = now;
    } catch { /* next tick tries again */ } finally { busy = false; }
  };
  const poll = setInterval(check, Math.max(50, o.pollMs));
  const end = setTimeout(() => { if (watch === me) stopWatch(); }, o.watchMs);
  if (poll.unref) poll.unref();
  if (end.unref) end.unref();
  try {
    fsw = fs.watch(o.home, { persistent: false }, (_ev, name) => { if (!name || /^auth\.json/i.test(String(name))) check(); });
    fsw.on('error', () => { try { fsw.close(); } catch { /* ignore */ } fsw = null; });
  } catch { fsw = null; /* polling alone is enough */ }
  const me = { stop: () => { stopped = true; clearInterval(poll); clearTimeout(end); if (fsw) { try { fsw.close(); } catch { /* ignore */ } fsw = null; } } };
  watch = me;
  check();
  return me;
}

// The argument lists are fixed: nothing here comes from the renderer.
function openLoginTerminal(o) {
  return new Promise(resolve => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const cwd = fs.existsSync(o.userHome) ? o.userHome : undefined;
    const quiet = { detached: true, stdio: 'ignore', cwd };
    const second = () => {
      try {
        const c = IS_WIN
          ? spawn('cmd.exe', ['/c', 'start', 'zot sign-in', 'cmd', '/k', o.zotPath, '/login'], quiet)
          : spawn('x-terminal-emulator', ['-e', o.zotPath, '/login'], quiet);
        c.on('error', () => fin(false));
        c.on('spawn', () => fin(true));
        c.unref();
      } catch { fin(false); }
    };
    try {
      let c;
      if (IS_WIN) c = spawn('wt.exe', ['-d', o.userHome, o.zotPath, '/login'], quiet);
      else if (process.platform === 'darwin') c = spawn('osascript', ['-e', 'on run argv', '-e', 'tell application "Terminal" to do script (quoted form of (item 1 of argv)) & " /login"', '-e', 'tell application "Terminal" to activate', '-e', 'end run', o.zotPath], quiet);
      else { second(); return; }
      c.on('error', () => (IS_WIN ? second() : fin(false)));
      c.on('spawn', () => fin(true));
      c.unref();
    } catch { if (IS_WIN) second(); else fin(false); }
    setTimeout(() => fin(false), 5000).unref();
  });
}

async function login(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  if (!SUBSCRIPTIONS.some(x => x.id === p.provider)) return fail('This provider has no subscription sign-in.');
  startAuthWatch(o, p.provider);
  if (o.testing) return { ok: true, opened: false };
  const opened = await openLoginTerminal(o);
  if (!opened) { stopWatch(); return fail('Could not open a terminal window. Open a terminal yourself, run zot and type /login.'); }
  o.audit('auth.login', { provider: p.provider });
  return { ok: true, opened: true };
}

async function loginCancel() { stopWatch(); return { ok: true }; }
function dispose() { stopWatch(); for (const t of autoTimers) { clearTimeout(t); clearInterval(t); } autoTimers = []; }

/* ------------------------------------------------------------------ config.json */
const strList = (max, each, what) => (v) => (Array.isArray(v) && v.length <= max && v.every(x => typeof x === 'string' && each(x))) || what;
const CONFIG = {
  provider: { def: 'anthropic', check: v => (typeof v === 'string' && PROVIDER_RE.test(v)) || 'provider must be a provider id such as anthropic.' },
  model: { def: '', check: v => (typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v)) || 'model must be a model id of 1 to 200 characters.' },
  auto_compact_threshold: { def: 85, check: v => [0, 70, 80, 85, 90].includes(v) || 'auto_compact_threshold must be 0 (off), 70, 80, 85 or 90.' },
  jail_by_default: { def: false, check: v => typeof v === 'boolean' || 'jail_by_default must be true or false.' },
  powershell_enabled: { def: false, check: v => typeof v === 'boolean' || 'powershell_enabled must be true or false.' },
  show_reasoning: { def: false, check: v => typeof v === 'boolean' || 'show_reasoning must be true or false.' },
  shell_timeout_seconds: { def: 0, check: v => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 9223372036) || 'shell_timeout_seconds must be a whole number between 0 and 9223372036.' },
  disabled_providers: { def: [], check: strList(200, x => PROVIDER_RE.test(x), 'disabled_providers must be a list of provider ids.') },
  hide_speculative_models: { def: false, check: v => typeof v === 'boolean' || 'hide_speculative_models must be true or false.' },
  skill_exclude: { def: [], check: strList(500, x => x.length > 0 && x.length <= 1024 && !x.includes('\u0000'), 'skill_exclude must be a list of paths.') },
  compaction_mode: { def: 'side', check: v => v === 'side' || v === 'in_place' || 'compaction_mode must be side or in_place.' },
};
const cfgFile = (o) => path.join(o.home, 'config.json');
const clone = (v) => (Array.isArray(v) ? [...v] : v);

function pickConfig(data) {
  const out = {};
  for (const k of Object.keys(CONFIG)) {
    const v = data[k];
    out[k] = v !== undefined && v !== null && CONFIG[k].check(v) === true ? clone(v) : clone(CONFIG[k].def);
  }
  return out;
}

async function getConfig(_p, o) {
  o = opts(o);
  const r = await readJson(cfgFile(o));
  if (!r.ok) return r;
  return { ok: true, config: pickConfig(r.data), file: cfgFile(o), exists: r.exists };
}

async function setConfig(p, o) {
  o = opts(o);
  const patch = isObj(p) && isObj(p.patch) ? p.patch : null;
  if (!patch || Object.keys(patch).length === 0) return fail('Nothing to change.');
  for (const k of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(CONFIG, k)) return fail(`${k} is not a setting Studio can change.`);
    const c = CONFIG[k].check(patch[k]);
    if (c !== true) return fail(c);
  }
  const r = await updateJson(cfgFile(o), (data) => {
    for (const k of Object.keys(patch)) data[k] = Array.isArray(patch[k]) ? [...new Set(patch[k])] : patch[k];
    return { config: pickConfig(data) };
  });
  return r.ok ? { ok: true, config: r.config } : r;
}

/* ------------------------------------------------------------------ skills */
const SKILL_CAP = 2000;
const SKILL_DEPTH = 6;
const DIR_CAP = 20000;

// A project folder: an absolute path. Device namespaces (\\.\ and \\?\) are never a project.
function absDir(p) { return typeof p === 'string' && p.length > 0 && p.length < 2000 && !p.includes('\u0000') && path.isAbsolute(p) && !/^[\\/]{2}[.?][\\/]/.test(p) ? path.resolve(p) : null; }

function unquote(v) {
  v = v.trim();
  // a quoted value followed by a comment: "text"   # note
  const qc = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s+#.*$/.exec(v);
  if (qc) v = qc[1];
  if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) {
    const inner = v.slice(1, -1);
    return v[0] === '"' ? inner.replace(/\\(["\\])/g, '$1') : inner.replace(/''/g, "'");
  }
  return v.replace(/\s+#.*$/, '').trim();
}

// Hand-written reader for the few frontmatter fields zot uses. Not a YAML parser.
function parseFrontmatter(text) {
  const out = { name: '', description: '', disableModelInvocation: false, has: false };
  const src = String(text || '').replace(/^\uFEFF/, '');
  const lines = src.split(/\r?\n/);
  if (!lines.length || lines[0].trim() !== '---') return out;
  let end = -1;
  for (let i = 1; i < lines.length && i < 400; i++) if (lines[i].trim() === '---') { end = i; break; }
  if (end < 0) return out;
  out.has = true;
  for (let i = 1; i < end; i++) {
    const m = /^([A-Za-z][A-Za-z0-9_-]*)\s*:(.*)$/.exec(lines[i]);
    if (!m) continue;
    const key = m[1].toLowerCase();
    let val = m[2].trim();
    if (/^[>|][+-]?\d?$|^[>|]\d?[+-]?$/.test(val)) {
      const parts = [];
      while (i + 1 < end && (/^\s+\S/.test(lines[i + 1]) || lines[i + 1].trim() === '')) { i++; if (lines[i].trim()) parts.push(lines[i].trim()); }
      val = parts.join(' ');
    } else {
      val = unquote(val);
      const more = [];
      while (i + 1 < end && /^\s+\S/.test(lines[i + 1]) && !/^\s*-\s/.test(lines[i + 1])) { i++; more.push(lines[i].trim()); }
      if (more.length && key === 'description') val = [val, ...more].filter(Boolean).join(' ');
    }
    if (key === 'name') out.name = val.slice(0, 200);
    else if (key === 'description') out.description = val.slice(0, 2000);
    else if (key === 'disable-model-invocation') out.disableModelInvocation = /^(true|yes|on)$/i.test(val);
  }
  return out;
}

const pathName = (rel) => rel.split(/[\\/]+/).filter(Boolean).map(s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).filter(Boolean).join('-');

function skillRoots(cwd, o) {
  const roots = [];
  if (cwd) roots.push({ dir: path.join(cwd, '.zot', 'skills'), scope: 'project', flavour: 'zot' });
  roots.push({ dir: path.join(o.home, 'skills'), scope: 'global', flavour: 'zot' });
  if (cwd) roots.push({ dir: path.join(cwd, '.claude', 'skills'), scope: 'project', flavour: 'claude' });
  roots.push({ dir: path.join(o.userHome, '.claude', 'skills'), scope: 'global', flavour: 'claude' });
  if (cwd) roots.push({ dir: path.join(cwd, '.agents', 'skills'), scope: 'project', flavour: 'agents' });
  roots.push({ dir: path.join(o.userHome, '.agents', 'skills'), scope: 'global', flavour: 'agents' });
  return roots;
}

async function real(p) { try { return await fsp.realpath(p); } catch { return null; } }

async function walkSkills(root, st) {
  const visit = async (dir, rel, depth) => {
    if (st.files.length >= SKILL_CAP || st.dirs >= DIR_CAP) { st.truncated = true; return; }
    const rp = await real(dir);
    if (!rp) return;                      // a link that points at nothing
    const k = pkey(rp);
    if (st.seenDirs.has(k)) return;       // link cycle, or a folder reached twice
    st.seenDirs.add(k);
    st.dirs++;
    let ents;
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const realDirs = [];
    const links = [];
    for (const e of ents) {
      if (e.name === 'SKILL.md') {
        const file = path.join(dir, e.name);
        let stt;
        try { stt = await fsp.stat(file); } catch { continue; }
        if (!stt.isFile()) continue;
        const rf = (await real(file)) || file;
        if (st.seenFiles.has(pkey(rf))) continue;
        st.seenFiles.add(pkey(rf));
        if (st.files.length >= SKILL_CAP) { st.truncated = true; return; }
        st.files.push({ file, realFile: rf, dir, rel, bytes: stt.size, root });
        continue;
      }
      if (e.name.startsWith('.')) continue; // hidden entries are skipped while descending
      if (e.isDirectory()) realDirs.push(e.name);
      else if (e.isSymbolicLink()) links.push(e.name);
    }
    if (depth >= SKILL_DEPTH) return;
    for (const n of realDirs) await visit(path.join(dir, n), rel ? `${rel}/${n}` : n, depth + 1);
    for (const n of links) {
      const t = path.join(dir, n);
      let stt;
      try { stt = await fsp.stat(t); } catch { continue; }
      if (stt.isDirectory()) await visit(t, rel ? `${rel}/${n}` : n, depth + 1);
    }
  };
  await visit(root.dir, '', 0);
}

async function excludeKeys(list, cwd, o) {
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    let p = raw;
    if (p === '~') p = o.userHome;
    else if (p.startsWith('~/') || p.startsWith('~\\')) p = path.join(o.userHome, p.slice(2));
    else if (!path.isAbsolute(p)) p = path.resolve(cwd || o.userHome, p);
    const keys = new Set([pkey(p)]);
    const rp = await real(p);
    if (rp) keys.add(pkey(rp));
    out.push({ entry: raw, keys: [...keys] });
  }
  return out;
}

async function discoverSkills(cwd, o) {
  const cfg = await readJson(cfgFile(o));
  const excludeList = cfg.ok && Array.isArray(cfg.data.skill_exclude) ? cfg.data.skill_exclude : [];
  const ex = await excludeKeys(excludeList, cwd, o);
  const st = { files: [], seenDirs: new Set(), seenFiles: new Set(), dirs: 0, truncated: false };
  for (const root of skillRoots(cwd, o)) await walkSkills(root, st);
  const list = [];
  const winners = new Map();
  for (const f of st.files) {
    let fm = { name: '', description: '', disableModelInvocation: false, has: false };
    try {
      const fh = await fsp.open(f.file, 'r');
      try {
        const buf = Buffer.alloc(Math.min(f.bytes, 65536));
        const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
        fm = parseFrontmatter(buf.slice(0, bytesRead).toString('utf8'));
      } finally { await fh.close(); }
    } catch { /* unreadable: listed without a description */ }
    const name = fm.name || pathName(f.rel) || path.basename(f.dir).toLowerCase();
    const fk = [pkey(f.file), pkey(f.realFile)];
    const hit = ex.find(e => e.keys.some(k => fk.some(x => within(x, k))));
    const s = {
      name, description: fm.description, scope: f.root.scope, flavour: f.root.flavour, path: f.file, dir: f.dir, enabled: !hit,
      modelInvocation: !fm.disableModelInvocation, valid: fm.has && !!fm.description,
    };
    if (hit) s.excludedBy = hit.entry;
    else if (winners.has(name)) s.shadowedBy = winners.get(name);
    else winners.set(name, f.file);
    s._root = f.root.dir;
    list.push(s);
  }
  return { list, truncated: st.truncated, ex, configInvalid: cfg.ok ? null : cfg.error };
}

const publicSkill = (s) => { const c = { ...s }; delete c._root; return c; };

async function skills(p, o) {
  o = opts(o);
  const cwd = absDir(isObj(p) ? p.cwd : null);
  const d = await discoverSkills(cwd, o);
  const res = { ok: true, skills: d.list.map(publicSkill), truncated: d.truncated, globalDir: path.join(o.home, 'skills'), projectDir: cwd ? path.join(cwd, '.zot', 'skills') : null };
  if (d.configInvalid) res.configError = d.configInvalid;
  return res;
}

async function setSkillEnabled(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  if (typeof p.path !== 'string' || typeof p.enabled !== 'boolean') return fail('Choose a skill first.');
  const cwd = absDir(p.cwd);
  const d = await discoverSkills(cwd, o);
  if (d.configInvalid) return fail(d.configInvalid, { invalid: true });
  const want = pkey(p.path);
  const s = d.list.find(x => pkey(x.path) === want);
  if (!s) return fail('That skill was not found. Refresh the list and try again.');
  // A SKILL.md that sits directly in a skills folder is excluded as a file, so its neighbours stay on.
  const target = pkey(s.dir) === pkey(s._root) ? s.path : s.dir;
  const own = [pkey(s.dir), pkey(s.path)];
  for (const x of [await real(s.dir), await real(s.path)]) if (x) own.push(pkey(x));
  if (p.enabled) {
    const outer = d.ex.find(e => !e.keys.some(k => own.includes(k)) && e.keys.some(k => own.some(x => within(x, k))));
    if (outer) return fail(`This skill is switched off by the entry ${outer.entry} in skill_exclude, which covers a whole folder. Remove that entry in config.json to turn the folder back on.`);
  }
  const mine = new Set(d.ex.filter(e => e.keys.some(k => own.includes(k))).map(e => e.entry));
  const r = await updateJson(cfgFile(o), (data) => {
    const cur = Array.isArray(data.skill_exclude) ? data.skill_exclude.filter(x => typeof x === 'string') : [];
    if (p.enabled) {
      const next = cur.filter(x => !mine.has(x));
      if (next.length !== cur.length) data.skill_exclude = next;
    } else if (!cur.some(x => mine.has(x))) data.skill_exclude = [...cur, target];
  });
  return r.ok ? { ok: true, enabled: p.enabled } : r;
}

async function readSkill(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  if (typeof p.path !== 'string') return fail('Choose a skill first.');
  const d = await discoverSkills(absDir(p.cwd), o);
  const want = pkey(p.path);
  const s = d.list.find(x => pkey(x.path) === want);
  if (!s) return fail('Only the SKILL.md files of installed skills can be shown.');
  try {
    const max = 200 * 1024;
    const fh = await fsp.open(s.path, 'r');
    try {
      const size = (await fh.stat()).size;
      const buf = Buffer.alloc(Math.min(size, max));
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      return { ok: true, path: s.path, text: buf.slice(0, bytesRead).toString('utf8').replace(/^\uFEFF/, ''), bytes: size, truncated: size > max };
    } finally { await fh.close(); }
  } catch (e) { return fail(`Could not read the skill file (${(e && e.code) || 'error'}).`); }
}

/* ------------------------------------------------------------------ MCP */
const MCP_NAME = /^[A-Za-z0-9_-]{1,40}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const EXPOSURES = ['deferred', 'direct', 'hidden'];
const mcpNorm = (n) => String(n).replace(/[^A-Za-z0-9_]/g, '_');
const hasOwnDef = (e) => isObj(e) && ['command', 'url', 'type', 'transport'].some(k => e[k] !== undefined && e[k] !== null && e[k] !== '');

// Arguments are shown in the list, so a token passed as an argument is masked: "--api-key=VALUE" and "--token VALUE".
// A ${VARIABLE} reference is not a secret and stays readable.
const SECRET_WORD = /(key|token|secret|passw(or)?d|pwd|auth|credential|bearer)/i;
const isRef = (v) => /^\$\{[^}]+\}$/.test(v);
// Masks credentials inside one shown text (an argument, a command line): URLs anywhere, "Bearer X", header lines
// such as "X-Api-Key: X" (mcp-remote --header), "key": "X" in inline JSON, key=X pairs and token-looking words.
// ${VARIABLE} references are not secrets and stay readable.
function scrubText(s) {
  let t = String(s);
  t = t.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, m => safeUrl(m));
  t = t.replace(/\b(Bearer|Basic|Token)(\s+)([^\s"',;]+)/gi, (m, w, sp, v) => (isRef(v) ? m : `${w}${sp}***`));
  t = t.replace(/^([\w-]+)(\s*:\s*)(.+)$/, (m, k, sep, v) => {
    const rest = v.replace(/\$\{[^}]+\}/g, '').replace(/\b(Bearer|Basic|Token)\b/gi, '').replace(/\*\*\*/g, '').trim();
    return SECRET_WORD.test(k) && rest ? `${k}${sep}***` : m;
  });
  t = t.replace(/("[\w.-]*"\s*:\s*")([^"]*)(")/g, (m, a, v, b) => (SECRET_WORD.test(a) && v && !isRef(v) ? `${a}***${b}` : m));
  t = t.replace(/(^|[\s,;&?])([\w.-]+=)([^\s,;&]+)/g, (m, pre, k, v) => (SECRET_WORD.test(k) && !isRef(v) && v !== '***' ? `${pre}${k}***` : m));
  return t.split(/(\s+)/).map(w => (looksSecret(w) ? '***' : w)).join('');
}
function maskArgs(args) {
  const out = [];
  let hideNext = false;
  for (const a of args) {
    if (hideNext) {
      hideNext = false;
      if (!a.startsWith('-')) { out.push(isRef(a) ? a : '***'); continue; }
    }
    const eq = a.indexOf('=');
    // --api-key=VALUE and API_KEY=VALUE
    if (eq > 0 && /^-{0,2}[\w.-]+$/.test(a.slice(0, eq)) && SECRET_WORD.test(a.slice(0, eq))) {
      const v = a.slice(eq + 1);
      out.push(v === '' || isRef(v) ? a : `${a.slice(0, eq)}=***`);
      continue;
    }
    // "--token VALUE", and "Bearer VALUE" split into two arguments
    if ((/^--?[\w.-]+$/.test(a) && SECRET_WORD.test(a)) || /^(bearer|basic)$/i.test(a)) hideNext = true;
    out.push(scrubText(a));
  }
  return out;
}

function mcpFile(scope, cwd, o) {
  if (scope === 'user') return path.join(o.home, 'mcp.json');
  if (scope === 'project' && cwd) return path.join(cwd, '.zot', 'mcp.json');
  return null;
}

function mcpTransport(e) {
  const t = String(e.transport || e.type || '').toLowerCase();
  if (t === 'stdio') return 'stdio';
  if (t === 'sse') return 'sse';
  if (t === 'http' || t === 'streamable-http') return 'http';
  if (str(e.command)) return 'stdio';
  if (str(e.url)) return 'http';
  return null;
}

// Quote-aware word splitter, no shell expansion. A backslash is literal (Windows paths) except in front of a double quote.
function splitCommand(line) {
  const words = [];
  let cur = '';
  let has = false;
  let q = null;
  const s = String(line);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\' && q === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (c === q) q = null;
      else cur += c;
    } else if (c === '"' || c === "'") { q = c; has = true; }
    else if (c === '\\' && s[i + 1] === '"') { cur += '"'; i++; has = true; }
    else if (/\s/.test(c)) { if (has || cur) { words.push(cur); cur = ''; has = false; } }
    else cur += c;
  }
  if (q) return { ok: false, error: 'A quote in the command is never closed.' };
  if (has || cur) words.push(cur);
  return { ok: true, words };
}

async function mcp(p, o) {
  o = opts(o);
  const cwd = absDir(isObj(p) ? p.cwd : null);
  const files = [{ scope: 'user', file: mcpFile('user', cwd, o) }];
  if (cwd) files.push({ scope: 'project', file: mcpFile('project', cwd, o) });
  const invalidFiles = [];
  const maps = {};
  for (const f of files) {
    const r = await readJson(f.file);
    if (!r.ok) { invalidFiles.push({ file: f.file, error: r.error }); maps[f.scope] = {}; continue; }
    const m = r.data.mcpServers;
    if (m !== undefined && !isObj(m)) { invalidFiles.push({ file: f.file, error: `${f.file}: mcpServers must be an object.` }); maps[f.scope] = {}; continue; }
    maps[f.scope] = m || {};
    r.data = null;
  }
  const user = maps.user || {};
  const proj = maps.project || {};
  const names = [...new Set([...Object.keys(user), ...Object.keys(proj)])].sort();
  const byNorm = new Map();
  const servers = [];
  for (const name of names) {
    const u = isObj(user[name]) ? user[name] : null;
    const pr = isObj(proj[name]) ? proj[name] : null;
    const inUser = Object.prototype.hasOwnProperty.call(user, name);
    const inProj = Object.prototype.hasOwnProperty.call(proj, name);
    let def;
    let scope;
    let override = null;
    if (inProj && (hasOwnDef(pr) || !inUser)) { def = pr || {}; scope = 'project'; if (inUser) override = 'replace'; }
    else { def = u || {}; scope = 'user'; if (inProj) override = 'partial'; }
    const eff = { ...def };
    if (override === 'partial' && pr) for (const k of ['enabled', 'exposure', 'toolExposure']) if (pr[k] !== undefined) eff[k] = pr[k];
    const transport = mcpTransport(def);
    const row = {
      name, scope, file: scope === 'user' ? files[0].file : files[1].file, transport: transport || 'stdio',
      // A whole command line is sometimes put into "command": it is masked word by word like the arguments.
      command: typeof def.command === 'string' ? maskArgs(def.command.slice(0, 500).split(/\s+/).filter(Boolean)).join(' ') : '',
      args: Array.isArray(def.args) ? maskArgs(def.args.filter(a => typeof a === 'string' || typeof a === 'number').slice(0, 60).map(a => String(a).slice(0, 300))) : [],
      url: safeUrl(def.url),
      enabled: eff.enabled !== false,
      exposure: EXPOSURES.includes(eff.exposure) ? eff.exposure : 'deferred',
      envNames: isObj(def.env) ? Object.keys(def.env).slice(0, 100) : [],
      headerNames: isObj(def.headers) ? Object.keys(def.headers).slice(0, 100) : [],
      overridden: !!override, override, overrideFile: override ? files[1].file : null,
      // Where a change has to be written to take effect.
      editScope: override === 'partial' ? 'project' : scope,
      oauth: isObj(def.oauth),
    };
    if (!MCP_NAME.test(name) && !/^[A-Za-z0-9_-]+$/.test(name)) row.problem = 'The name may only contain letters, digits, underscores and hyphens.';
    else if (!transport) row.problem = 'This entry has neither a command nor a URL.';
    else if (transport === 'stdio' && !str(def.command)) row.problem = 'This entry has no command.';
    else if (transport !== 'stdio' && !str(def.url)) row.problem = 'This entry has no URL.';
    const n = mcpNorm(name);
    if (byNorm.has(n)) { row.conflictWith = byNorm.get(n); row.problem = `Skipped by zot: the name collides with ${byNorm.get(n)}.`; } else byNorm.set(n, name);
    servers.push(row);
  }
  return { ok: true, servers, invalidFiles, userFile: files[0].file, projectFile: cwd ? files[1].file : null };
}

function mcpTarget(p, o) {
  p = isObj(p) ? p : {};
  if (p.scope !== 'user' && p.scope !== 'project') return { error: 'Choose where the server is saved: for you or for this project.' };
  const cwd = absDir(p.cwd);
  if (p.scope === 'project' && !cwd) return { error: 'Open a project first to save a server for the project.' };
  return { file: mcpFile(p.scope, cwd, o), cwd };
}

async function mcpAdd(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  const t = mcpTarget(p, o);
  if (t.error) return fail(t.error);
  const name = typeof p.name === 'string' ? p.name.trim() : '';
  if (!MCP_NAME.test(name)) return fail('Use letters, digits, dashes and underscores only for the name (40 at most).');
  const transport = p.transport;
  if (!['stdio', 'http', 'sse'].includes(transport)) return fail('Choose a local command or a remote URL.');
  const exposure = p.exposure === undefined || p.exposure === null || p.exposure === '' ? 'deferred' : p.exposure;
  if (!EXPOSURES.includes(exposure)) return fail('Tool exposure must be deferred, direct or hidden.');
  const entry = {};
  if (transport === 'stdio') {
    if (typeof p.command !== 'string' || !p.command.trim()) return fail('Enter the command that starts the server.');
    if (p.command.length > 2000 || /[\u0000\r\n]/.test(p.command)) return fail('The command must be one line of at most 2000 characters.');
    if (p.tokenEnvVar) return fail('A bearer token variable only applies to URL servers.');
    const w = splitCommand(p.command);
    if (!w.ok) return fail(w.error);
    if (!w.words.length || !w.words[0]) return fail('Enter the command that starts the server.');
    entry.command = w.words[0];
    if (w.words.length > 1) entry.args = w.words.slice(1);
  } else {
    const url = typeof p.url === 'string' ? p.url.trim() : '';
    if (!url) return fail('Enter the server URL.');
    let u = null;
    try { u = new URL(url); } catch { u = null; }
    if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:') || url.length > 2000 || /\s/.test(url)) return fail('Use a full address that starts with http:// or https://');
    if (u.username || u.password) return fail('Do not put a user name or password in the URL. Use an environment variable for the token instead.');
    entry.url = url;
    if (transport === 'sse') entry.transport = 'sse';
    if (p.tokenEnvVar !== undefined && p.tokenEnvVar !== null && p.tokenEnvVar !== '') {
      if (typeof p.tokenEnvVar !== 'string' || !ENV_NAME.test(p.tokenEnvVar)) return fail('Enter the NAME of an environment variable (letters, digits and underscores), not the token itself.');
      entry.headers = { Authorization: `Bearer \${${p.tokenEnvVar}}` };
    }
  }
  if (exposure !== 'deferred') entry.exposure = exposure;
  // Names are checked against both files: zot skips a name that normalises to an existing one.
  const view = await mcp({ cwd: t.cwd }, o);
  const clash = view.servers.find(s => mcpNorm(s.name) === mcpNorm(name));
  if (clash) return fail(clash.name === name ? 'A server with this name already exists.' : `This name collides with the existing server ${clash.name} (dashes and underscores count as the same).`);
  const r = await updateJson(t.file, (data) => {
    if (data.mcpServers === undefined) data.mcpServers = {};
    if (!isObj(data.mcpServers)) return fail(`${t.file}: mcpServers must be an object. Nothing was changed.`, { invalid: true });
    if (Object.keys(data.mcpServers).some(k => mcpNorm(k) === mcpNorm(name))) return fail('A server with this name already exists.');
    data.mcpServers[name] = entry;
  }, { bakDir: bakDirFor(t.file, o) });
  if (!r.ok) return r;
  o.audit('mcp.add', { name, scope: p.scope, transport });
  return { ok: true, name, file: t.file };
}

async function mcpSet(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  const t = mcpTarget(p, o);
  if (t.error) return fail(t.error);
  if (typeof p.name !== 'string' || !p.name) return fail('Choose a server first.');
  const patch = {};
  if (p.enabled !== undefined) { if (typeof p.enabled !== 'boolean') return fail('enabled must be true or false.'); patch.enabled = p.enabled; }
  if (p.exposure !== undefined) { if (!EXPOSURES.includes(p.exposure)) return fail('Tool exposure must be deferred, direct or hidden.'); patch.exposure = p.exposure; }
  if (!Object.keys(patch).length) return fail('Nothing to change.');
  let inUser = false;
  if (p.scope === 'project') {
    const u = await readJson(mcpFile('user', t.cwd, o));
    inUser = u.ok && isObj(u.data.mcpServers) && Object.prototype.hasOwnProperty.call(u.data.mcpServers, p.name);
  }
  const r = await updateJson(t.file, (data) => {
    if (data.mcpServers === undefined) data.mcpServers = {};
    if (!isObj(data.mcpServers)) return fail(`${t.file}: mcpServers must be an object. Nothing was changed.`, { invalid: true });
    const has = Object.prototype.hasOwnProperty.call(data.mcpServers, p.name);
    if (!has) {
      // A project file may hold a partial override of a user server; anything else has to exist already.
      if (!(p.scope === 'project' && inUser)) return fail('That server no longer exists. Refresh the list.');
      data.mcpServers[p.name] = {};
    }
    if (!isObj(data.mcpServers[p.name])) return fail('That entry is not valid and cannot be changed here.');
    Object.assign(data.mcpServers[p.name], patch);
  }, { bakDir: bakDirFor(t.file, o) });
  if (!r.ok) return r;
  return { ok: true, name: p.name, file: t.file };
}

async function mcpRemove(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  const t = mcpTarget(p, o);
  if (t.error) return fail(t.error);
  if (typeof p.name !== 'string' || !p.name) return fail('Choose a server first.');
  let removed = false;
  const r = await updateJson(t.file, (data) => {
    if (isObj(data.mcpServers) && Object.prototype.hasOwnProperty.call(data.mcpServers, p.name)) { delete data.mcpServers[p.name]; removed = true; }
  }, { mustExist: true, bakDir: bakDirFor(t.file, o) });
  if (!r.ok) return r;
  if (!removed) return fail('That server no longer exists. Refresh the list.');
  o.audit('mcp.remove', { name: p.name, scope: p.scope });
  return { ok: true, name: p.name, file: t.file };
}

/* ------------------------------------------------------------------ AGENTS.md */
const TEXT_MAX = 400 * 1024;

async function agentsFiles(cwd, o) {
  const dirs = [{ scope: 'global', dir: o.home }];
  if (cwd) {
    const root = path.parse(cwd).root;
    const parts = cwd.slice(root.length).split(/[\\/]+/).filter(Boolean);
    let cur = root;
    const chain = [root];
    for (const part of parts) { cur = path.join(cur, part); chain.push(cur); }
    chain.forEach((d, i) => dirs.push({ scope: i === chain.length - 1 ? 'project' : 'ancestor', dir: d }));
  }
  const seen = new Set();
  const list = [];
  for (const d of dirs) {
    // zot reads the first of AGENTS.md or AGENTS.MD in a folder.
    let file = path.join(d.dir, 'AGENTS.md');
    let st = null;
    for (const n of ['AGENTS.md', 'AGENTS.MD']) {
      try { const s = await fsp.stat(path.join(d.dir, n)); if (s.isFile()) { st = s; file = path.join(d.dir, n); break; } } catch { /* next */ }
    }
    const k = pkey(file);
    if (seen.has(k)) continue;
    seen.add(k);
    if (d.scope === 'ancestor' && !st) continue; // only files that exist are loaded from folders above the project
    list.push({ scope: d.scope, path: file, exists: !!st, bytes: st ? st.size : 0, mtime: st ? st.mtime.toISOString() : null,
      writable: d.scope !== 'ancestor' || !!st, readOnly: !!st && (st.mode & 0o200) === 0, links: st ? st.nlink : 0 });
  }
  return list;
}

async function instructions(p, o) {
  o = opts(o);
  const cwd = absDir(isObj(p) ? p.cwd : null);
  return { ok: true, files: await agentsFiles(cwd, o) };
}

async function allowedText(p, o, write) {
  if (!isObj(p) || typeof p.path !== 'string' || !p.path || p.path.includes('\u0000')) return { error: 'Choose a file first.' };
  const list = await agentsFiles(absDir(p.cwd), o);
  const want = pkey(p.path);
  const f = list.find(x => pkey(x.path) === want);
  if (!f || !/^agents\.md$/i.test(path.basename(f.path))) return { error: 'Only the AGENTS.md files zot loads can be opened here.' };
  if (write && !f.writable) return { error: 'Studio only creates AGENTS.md for you (global) or in the project folder.' };
  if (f.exists) {
    // A link named AGENTS.md must not become a way to read or replace some other file.
    const rp = await real(f.path);
    if (!rp || !/^agents\.md$/i.test(path.basename(rp))) return { error: 'This AGENTS.md is a link to another file and cannot be opened here.' };
    // A hard link is the same file under a second name (it could be auth.json): its content is not shown either.
    if (f.links > 1) return { error: 'This AGENTS.md is a hard link: the same file also exists under another name, so it cannot be opened here. Edit it in your own editor.' };
  }
  return { file: f };
}

async function readText(p, o) {
  o = opts(o);
  const a = await allowedText(p, o, false);
  if (a.error) return fail(a.error);
  if (!a.file.exists) return { ok: true, path: a.file.path, text: '', exists: false, mtime: null };
  if (a.file.bytes > TEXT_MAX) return fail('This file is larger than 400 KB. Edit it in your editor instead.');
  let buf;
  try { buf = await fsp.readFile(a.file.path); } catch (e) { return fail(`Could not read the file (${(e && e.code) || 'error'}).`); }
  // Saving goes out as UTF-8. A file in another encoding would come back with its special characters destroyed,
  // so it is not opened for editing at all.
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return fail('This file is not saved as UTF-8 text, so Studio cannot edit it without damaging it. Open it in your own editor instead.', { notText: true }); }
  if (text.includes('\u0000')) return fail('This file is not plain text, so Studio cannot edit it. Open it in your own editor instead.', { notText: true });
  return { ok: true, path: a.file.path, text: text.replace(/^\uFEFF/, ''), exists: true, mtime: a.file.mtime, readOnly: !!a.file.readOnly };
}

async function writeText(p, o) {
  o = opts(o);
  const a = await allowedText(p, o, true);
  if (a.error) return fail(a.error);
  if (typeof p.text !== 'string') return fail('There is no text to save.');
  if (Buffer.byteLength(p.text, 'utf8') > TEXT_MAX) return fail('The text is larger than 400 KB. Keep instructions short.');
  if (p.text.includes('\u0000')) return fail('The text contains characters that cannot be saved.');
  // Someone else changed the file since it was opened: do not silently overwrite their work.
  if (typeof p.baseMtime === 'string' && a.file.exists && a.file.mtime !== p.baseMtime) return fail('The file was changed outside Studio since you opened it. Copy your text, reopen the file and try again.', { conflict: true });
  // baseMtime null = the editor was opened for a file that did not exist yet. If it exists now, somebody else created it.
  if (p.baseMtime === null && a.file.exists && a.file.bytes > 0) return fail('This file was created outside Studio while you were writing. Copy your text, reopen the file and try again.', { conflict: true });
  const r = await writeTextAtomic(a.file.path, p.text, bakDirFor(a.file.path, o));
  if (!r.ok) return r;
  let st = null;
  try { st = await fsp.stat(a.file.path); } catch { /* keep null */ }
  o.audit('rules.write', { path: a.file.path });
  return { ok: true, path: a.file.path, bytes: st ? st.size : 0, mtime: st ? st.mtime.toISOString() : null };
}

/* ------------------------------------------------------------------ Studio's own settings */
const TOOL_NAME = /^[a-z0-9_-]{1,64}$/;
const isBool = v => typeof v === 'boolean';
const STUDIO = {
  'quality.responsive': [true, isBool], 'quality.seo': [true, isBool], 'quality.a11y': [true, isBool], 'quality.blockCommitOnFail': [false, isBool],
  'git.confirmPushDefault': [true, isBool], 'git.confirmMerge': [true, isBool],
  'git.protectedBranches': [['main', 'master'], v => Array.isArray(v) && v.length <= 50 && v.every(x => typeof x === 'string' && x.length > 0 && x.length <= 100 && !/[\s\u0000-\u001f]/.test(x))],
  'git.branchPattern': ['', v => typeof v === 'string' && v.length <= 120 && !/[\s\u0000-\u001f]/.test(v)],
  'tools.blocked': [[], v => Array.isArray(v) && v.length <= 50 && v.every(x => typeof x === 'string' && TOOL_NAME.test(x))],
  'run.noMcp': [false, isBool], 'dev.autoStart': [false, isBool], 'dev.lan': [true, isBool],
  'notify.finished': [true, isBool], 'notify.failed': [true, isBool], 'notify.onlyWhenUnfocused': [true, isBool],
  'budget.task': [0, v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000],
  'run.codemode': [false, isBool], 'run.maxSteps': [0, v => Number.isInteger(v) && v >= 0 && v <= 100000],
  'review.auto': [false, isBool], 'git.secretGuard': [true, isBool], 'context.awareness': [true, isBool], 'context.alerts': [true, isBool],
  'prompts': [[], v => Array.isArray(v) && v.length <= 200 && v.every(p => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim() && p.name.length <= 80 && typeof p.text === 'string' && p.text.length <= 20000 && (p.id === undefined || (typeof p.id === 'string' && p.id.length <= 40)))],
  'data.crashRecovery': [true, isBool],
  'data.backupFolder': ['', v => typeof v === 'string' && v.length <= 500 && !/[\u0000-\u001f]/.test(v) && (v === '' || path.isAbsolute(v))],
  'data.autoBackup': [true, isBool], 'data.keepBackups': [10, v => Number.isInteger(v) && v >= 1 && v <= 100],
};

async function studioGet(_p, o) {
  o = opts(o);
  if (!o.settings) return fail('Studio settings are not available.');
  const settings = {};
  for (const k of Object.keys(STUDIO)) {
    const [def, check] = STUDIO[k];
    let v;
    try { v = await o.settings.get(k, def); } catch { v = def; }
    settings[k] = v !== undefined && v !== null && check(v) ? clone(v) : clone(def);
  }
  return { ok: true, settings };
}

async function studioSet(p, o) {
  o = opts(o);
  if (!o.settings || typeof o.settings.set !== 'function') return fail('Studio settings are not available.');
  const patch = isObj(p) && isObj(p.patch) ? p.patch : null;
  if (!patch || !Object.keys(patch).length) return fail('Nothing to change.');
  for (const k of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(STUDIO, k)) return fail(`${k} is not a Studio setting.`);
    if (!STUDIO[k][1](patch[k])) return fail(`${k} has a value that is not allowed.`);
  }
  for (const k of Object.keys(patch)) await o.settings.set(k, Array.isArray(patch[k]) ? [...new Set(patch[k])] : patch[k]);
  return studioGet(null, o);
}

/* ------------------------------------------------------------------ data, backups, audit */
const BACKUP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
const NEVER_COPY = /^(mcp-)?auth\.json/i;
const BIG = 500 * 1024 * 1024;
const KEEP_DEFAULT = 10;
const DAY = 24 * 60 * 60 * 1000;
const MAX_STATE = 50 * 1024 * 1024;

async function measure(dir, cap) {
  const res = { files: 0, bytes: 0, sessions: 0, truncated: false };
  const stack = [dir];
  let seen = 0;
  while (stack.length) {
    const d = stack.pop();
    let ents;
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (++seen > cap) { res.truncated = true; return res; }
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) {
        try { res.bytes += (await fsp.stat(full)).size; res.files++; if (/\.jsonl$/i.test(e.name)) res.sessions++; } catch { /* vanished */ }
      }
    }
  }
  return res;
}

async function listBackups(dir) {
  let ents;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of ents) {
    if (!e.isDirectory() || !BACKUP_RE.test(e.name)) continue;
    const file = path.join(dir, e.name);
    let bytes = null;
    let files = null;
    try {
      const m = JSON.parse(await fsp.readFile(path.join(file, 'backup.json'), 'utf8'));
      if (Number.isFinite(m.bytes)) bytes = m.bytes;
      if (Number.isFinite(m.files)) files = m.files;
    } catch { /* measured below */ }
    if (bytes === null) { const m = await measure(file, 50000); bytes = m.bytes; files = m.files; }
    const t = e.name.replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1:$2:$3.$4Z');
    out.push({ file, name: e.name, bytes, files, time: t });
  }
  out.sort((a, b) => (a.name < b.name ? 1 : -1));
  return out;
}

async function dataInfo(_p, o) {
  o = opts(o);
  if (!o.userData) return fail('The Studio data folder is not known.');
  const sessionsDir = path.join(o.home, 'sessions');
  const m = await measure(sessionsDir, 200000);
  const t = backupTarget(o);
  return {
    ok: true, sessionsDir, sessionCount: m.sessions, sessionBytes: m.bytes, sessionsTruncated: m.truncated, studioDir: o.userData,
    backupsDir: t.dir, folder: t.chosen, machine: machineName(o), auto: setting(o, 'data.autoBackup', true), keep: keepCount(o),
    backups: await allBackups(o), lastAuto,
  };
}

/* backups: where, how many, which ones */
const setting = (o, k, def) => { try { return o.settings ? o.settings.get(k, def) : def; } catch { return def; } };
// The computer's name names its subfolder in a chosen folder, so several computers can share one synced folder
// (OneDrive, Google Drive) without removing each other's backups.
function machineName(o) { return String((o && o.machine) || os.hostname() || 'this-computer').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'this-computer'; }
const SHARED_SUB = 'Zot Studio backups';
function backupTarget(o) {
  const v = setting(o, 'data.backupFolder', '');
  const chosen = typeof v === 'string' && v.trim() && path.isAbsolute(v.trim()) ? path.resolve(v.trim()) : '';
  if (chosen) return { dir: path.join(chosen, SHARED_SUB, machineName(o)), chosen, root: path.join(chosen, SHARED_SUB) };
  return { dir: path.join(o.userData, 'backups'), chosen: '', root: null };
}
function keepCount(o) { const n = setting(o, 'data.keepBackups', KEEP_DEFAULT); return Number.isInteger(n) && n >= 1 && n <= 100 ? n : KEEP_DEFAULT; }
// A backup folder inside what is backed up would copy itself into itself.
function badBackupPlace(dir, o) {
  for (const inner of [path.join(o.home, 'sessions'), o.userData && path.join(o.userData, 'media')].filter(Boolean)) {
    if (within(pkey(dir), pkey(inner))) return `The backup folder cannot be inside ${inner}: the backup would copy itself.`;
  }
  return '';
}
// Every backup that can be restored: this computer's, Studio's own folder, and other computers' in the chosen folder.
async function allBackups(o) {
  const t = backupTarget(o);
  const me = machineName(o);
  const out = [];
  const seen = new Set();
  const add = async (dir, machine, mine) => {
    if (seen.has(pkey(dir))) return;
    seen.add(pkey(dir));
    for (const b of await listBackups(dir)) out.push({ ...b, machine, mine });
  };
  await add(t.dir, me, true);
  if (o.userData) await add(path.join(o.userData, 'backups'), me, !t.chosen);
  if (t.root) {
    let ents = [];
    try { ents = await fsp.readdir(t.root, { withFileTypes: true }); } catch { /* not there yet */ }
    for (const e of ents) if (e.isDirectory() && e.name !== me) await add(path.join(t.root, e.name), e.name, false);
  }
  out.sort((a, b) => (a.name < b.name ? 1 : -1));
  return out;
}

// Copies one file without ever blocking the program that writes it. fs.copyFile (CopyFileW on Windows) opens the
// source without write sharing: zot appending a line to a chat at that moment would fail with EBUSY and lose it.
// A read stream opens the file with full sharing, so zot keeps writing and the copy is a clean prefix of the file.
function copyShared(from, to) {
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(from);
    const ws = fs.createWriteStream(to);
    let done = false;
    const end = (e) => { if (done) return; done = true; if (e) { rs.destroy(); ws.destroy(); reject(e); } else resolve(); };
    rs.on('error', end);
    ws.on('error', end);
    ws.on('finish', () => end());
    rs.pipe(ws);
  });
}

async function copyTree(src, dst, stat) {
  let ents;
  try { ents = await fsp.readdir(src, { withFileTypes: true }); } catch { return; }
  await fsp.mkdir(dst, { recursive: true });
  for (const e of ents) {
    const from = path.join(src, e.name);
    const to = path.join(dst, e.name);
    if (e.isDirectory()) await copyTree(from, to, stat);
    else if (e.isFile()) {
      if (NEVER_COPY.test(e.name)) { stat.skipped++; continue; }
      try {
        const s = await fsp.stat(from);
        if (s.size > BIG) { stat.skipped++; stat.tooBig++; if (stat.bigNames.length < 20) stat.bigNames.push(path.relative(stat.root, from)); continue; }
        await copyShared(from, to);
        stat.files++; stat.bytes += s.size;
      } catch { stat.failed++; if (stat.failedNames.length < 20) stat.failedNames.push(path.relative(stat.root, from)); }
    }
    // links are not followed: a backup never leaves the folders it was asked to copy
  }
}

let backupRunning = null;
function backupNow(p, o) {
  o = opts(o);
  // protect: a backup that must survive the clean-up below (the one a restore is about to read).
  const protect = isObj(p) && typeof p.protect === 'string' ? pkey(p.protect) : '';
  if (!o.userData) return Promise.resolve(fail('The Studio data folder is not known.'));
  if (backupRunning) return backupRunning;
  const job = (async () => {
    const t = backupTarget(o);
    const dir = t.dir;
    if (t.chosen) {
      // A chosen folder that is gone (a USB disk, a cloud folder not set up on this computer) is never created anew.
      let st = null;
      try { st = await fsp.stat(t.chosen); } catch { /* checked below */ }
      if (!st || !st.isDirectory()) return fail(`The backup folder cannot be reached: ${t.chosen}. Connect it, or choose another folder in Settings, Data & backup.`, { unreachable: true });
    }
    const bad = badBackupPlace(dir, o);
    if (bad) return fail(bad);
    try { await fsp.mkdir(dir, { recursive: true }); } catch (e) {
      const code = (e && e.code) || 'error';
      return fail(code === 'EEXIST' || code === 'ENOTDIR' ? `The backup could not be written: ${dir} is a file, not a folder. Move or rename that file and try again.` : `The backups folder could not be created (${code}): ${dir}`);
    }
    let at = Date.now();
    let name;
    for (;;) {
      name = new Date(at).toISOString().replace(/:/g, '-').replace('.', '-');
      if (!fs.existsSync(path.join(dir, name)) && !fs.existsSync(path.join(dir, `${name}.partial`))) break;
      at++;
    }
    const tmp = path.join(dir, `${name}.partial`);
    // Names (relative to the sessions folder) of what could not be copied, so the person learns WHICH chat is missing.
    const stat = { files: 0, bytes: 0, skipped: 0, tooBig: 0, failed: 0, bigNames: [], failedNames: [], root: path.join(o.home, 'sessions') };
    try {
      await fsp.mkdir(tmp, { recursive: true });
      await copyTree(path.join(o.home, 'sessions'), path.join(tmp, 'sessions'), stat);
      // Attachments (pictures and files sent in chats) live in Studio's media folder.
      stat.root = o.userData;
      await copyTree(path.join(o.userData, 'media'), path.join(tmp, 'media'), stat);
      // Studio's own state: the top-level .json files of its data folder (never a credential file).
      let ents = [];
      try { ents = await fsp.readdir(o.userData, { withFileTypes: true }); } catch { /* nothing to copy */ }
      for (const e of ents) {
        if (!e.isFile() || !/\.json$/i.test(e.name) || NEVER_COPY.test(e.name)) continue;
        try {
          const s = await fsp.stat(path.join(o.userData, e.name));
          if (s.size > BIG) { stat.skipped++; stat.tooBig++; if (stat.bigNames.length < 20) stat.bigNames.push(`studio/${e.name}`); continue; }
          await fsp.mkdir(path.join(tmp, 'studio'), { recursive: true });
          await copyShared(path.join(o.userData, e.name), path.join(tmp, 'studio', e.name));
          stat.files++; stat.bytes += s.size;
        } catch { stat.failed++; if (stat.failedNames.length < 20) stat.failedNames.push(`studio/${e.name}`); }
      }
      await fsp.writeFile(path.join(tmp, 'backup.json'), JSON.stringify({ time: new Date(at).toISOString(), files: stat.files, bytes: stat.bytes, skipped: stat.skipped, failed: stat.failed, tooBig: stat.tooBig, notCopied: [...stat.bigNames, ...stat.failedNames] }, null, 2) + '\n');
      await fsp.rename(tmp, path.join(dir, name));
    } catch (e) {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
      const code = (e && e.code) || '';
      return fail(code === 'ENOSPC' ? 'The backup could not be written: the disk is full.' : code === 'EPERM' || code === 'EACCES' || code === 'EROFS' ? `The backup could not be written: Studio is not allowed to write to ${dir} (${code}).` : `The backup could not be written (${code || emsg(e)}).`);
    }
    // Keep the newest few (Settings). Only folders this function created (by name pattern) are ever removed, and only
    // in this computer's own folder.
    const all = await listBackups(dir);
    const removed = [];
    for (const b of all.slice(keepCount(o)).filter(x => pkey(x.file) !== protect)) { try { await fsp.rm(b.file, { recursive: true, force: true }); removed.push(b.name); } catch { /* next time */ } }
    o.audit('data.backup', { folder: path.join(dir, name), files: stat.files });
    // tooBig/failed: chats that are NOT in this backup. The window has to say so, a plain "Backup created" would mislead.
    return { ok: true, folder: path.join(dir, name), files: stat.files, bytes: stat.bytes, skipped: stat.skipped, failed: stat.failed, tooBig: stat.tooBig, notCopied: [...stat.bigNames, ...stat.failedNames], removed };
  })().catch(e => fail(emsg(e)));
  backupRunning = job;
  job.then(() => { if (backupRunning === job) backupRunning = null; });
  return job;
}

// The backup folder: chosen once (a OneDrive or Google Drive folder keeps the backups off this disk), checked here.
async function setBackupFolder(p, o) {
  o = opts(o);
  if (!o.settings || typeof o.settings.set !== 'function') return fail('Studio settings are not available.');
  const raw = isObj(p) && typeof p.path === 'string' ? p.path.trim() : '';
  if (!raw) { o.settings.set('data.backupFolder', ''); return { ok: true, folder: '' }; }
  if (!path.isAbsolute(raw) || raw.length > 500 || /[\u0000-\u001f]/.test(raw)) return fail('Choose a full folder path.');
  const dir = path.resolve(raw);
  let st = null;
  try { st = await fsp.stat(dir); } catch { /* checked below */ }
  if (!st || !st.isDirectory()) return fail(`That folder does not exist: ${dir}`);
  const bad = badBackupPlace(path.join(dir, SHARED_SUB), o);
  if (bad) return fail(bad);
  // Writable? A test file that is removed at once.
  const probe = path.join(dir, `.zot-studio-write-test-${process.pid}`);
  try { await fsp.writeFile(probe, 'x'); await fsp.rm(probe, { force: true }); } catch (e) { return fail(`Studio cannot write to that folder (${(e && e.code) || 'error'}): ${dir}`); }
  o.settings.set('data.backupFolder', dir);
  o.audit('data.backupFolder', { folder: dir });
  return { ok: true, folder: dir, backupsDir: backupTarget(o).dir };
}

// Copies what is missing, never replaces a file that is there. Returns counts.
async function copyMissing(src, dst, stat) {
  let ents;
  try { ents = await fsp.readdir(src, { withFileTypes: true }); } catch { return; }
  await fsp.mkdir(dst, { recursive: true });
  for (const e of ents) {
    const from = path.join(src, e.name);
    const to = path.join(dst, e.name);
    if (e.isDirectory()) await copyMissing(from, to, stat);
    else if (e.isFile()) {
      if (NEVER_COPY.test(e.name)) continue;
      try { await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL); stat.added++; } catch (err) { if (err && err.code === 'EEXIST') stat.kept++; else stat.failed++; }
    }
  }
}
async function readJsonCapped(file) {
  try { const st = await fsp.stat(file); if (st.size > MAX_STATE) return { tooBig: true }; return { v: JSON.parse(await fsp.readFile(file, 'utf8')) }; } catch (e) { return { missing: e && e.code === 'ENOENT', bad: !(e && e.code === 'ENOENT') }; }
}

// Restore adds what is missing and never overwrites: chats, attachments, projects, titles, settings and drafts that
// exist here stay as they are. A fresh backup of the current state is made first, so even a restore can be undone.
let restoreRunning = null;
function restoreBackup(p, o) {
  o = opts(o);
  if (!o.userData) return Promise.resolve(fail('The Studio data folder is not known.'));
  if (!o.restoreState) return Promise.resolve(fail('Restoring is not available.'));
  if (restoreRunning) return Promise.resolve(fail('A restore is already running.'));
  const job = (async () => {
    const want = isObj(p) && typeof p.file === 'string' ? p.file : '';
    const b = (await allBackups(o)).find(x => pkey(x.file) === pkey(want));
    if (!b) return fail('That backup is not in the list any more. Look at the list again.');
    const safety = await backupNow({ protect: b.file }, o);
    if (!safety.ok) return fail('Nothing was restored: a backup of the current state has to be made first, and it failed: ' + safety.error);
    if (!fs.existsSync(b.file)) return fail('That backup was removed meanwhile. Nothing was restored.');
    const chats = { added: 0, kept: 0, failed: 0 };
    const media = { added: 0, kept: 0, failed: 0 };
    await copyMissing(path.join(b.file, 'sessions'), path.join(o.home, 'sessions'), chats);
    await copyMissing(path.join(b.file, 'media'), path.join(o.userData, 'media'), media);
    let stateRes = { projects: 0, entries: 0 };
    const st = await readJsonCapped(path.join(b.file, 'studio', 'studio-state.json'));
    if (st.v) stateRes = await o.restoreState(st.v) || stateRes;
    let draftsAdded = 0;
    const dr = await readJsonCapped(path.join(b.file, 'studio', 'drafts.json'));
    if (dr.v && o.restoreDrafts) draftsAdded = (await o.restoreDrafts(dr.v)) || 0;
    o.audit('data.restore', { from: b.file, chats: chats.added, projects: stateRes.projects });
    return {
      ok: true, from: b.file, safety: safety.folder,
      chatsAdded: chats.added, chatsKept: chats.kept, mediaAdded: media.added, failed: chats.failed + media.failed,
      projectsAdded: stateRes.projects, entriesAdded: stateRes.entries, draftsAdded,
      stateMissing: !st.v, stateUnreadable: !!(st.bad || st.tooBig),
    };
  })().catch(e => fail(emsg(e)));
  restoreRunning = job;
  job.then(() => { if (restoreRunning === job) restoreRunning = null; });
  return job;
}

// Daily backup while Studio runs: checked shortly after start and every hour; it backs up when this computer's
// newest backup is a day old. A failure stays visible as a banner until a backup works again.
let lastAuto = null;
let autoTimers = [];
async function autoBackupTick(_p, o) {
  o = opts(o);
  if (!o.userData) return { ok: true, skipped: 'no data folder' };
  if (!setting(o, 'data.autoBackup', true)) return { ok: true, skipped: 'off' };
  const mine = await listBackups(backupTarget(o).dir);
  const newest = mine[0] ? Date.parse(mine[0].time) : 0;
  if (newest && Date.now() - newest < DAY) return { ok: true, skipped: 'recent', newest: mine[0].time };
  const r = await backupNow({}, o);
  lastAuto = { at: new Date().toISOString(), ok: !!r.ok, error: r.ok ? undefined : r.error, folder: r.folder, files: r.files };
  if (r.ok) { if (o.clearNotice) o.clearNotice('backup'); } else if (o.notice) o.notice('backup', 'warn', `The automatic backup did not work: ${r.error} Settings, Data & backup shows the details.`);
  o.emit('data:backup', lastAuto);
  return r;
}
function startAutoBackup(ctx) {
  if (ctx && ctx.testing && !process.env.ZOT_STUDIO_TEST_AUTOBACKUP) return;
  const tick = () => { autoBackupTick({}, fromCtx(ctx)).catch(() => {}); };
  const first = setTimeout(tick, ctx && ctx.testing ? 1500 : 2 * 60 * 1000);
  const every = setInterval(tick, 60 * 60 * 1000);
  for (const t of [first, every]) if (t.unref) t.unref();
  autoTimers = [first, every];
}

async function openFolder(p, o) {
  o = opts(o);
  p = isObj(p) ? p : {};
  let dir = null;
  let create = false;
  if (p.which === 'sessions') dir = path.join(o.home, 'sessions');
  else if (p.which === 'zotHome') dir = o.home;
  else if (p.which === 'logs') dir = o.logsDir || path.join(o.home, 'logs'); // Studio's own log folder when the app provides one
  else if (p.which === 'studio') dir = o.userData;
  else if (p.which === 'backups') { dir = o.userData ? backupTarget(o).dir : null; create = true; }
  else if (p.which === 'skills') { dir = path.join(o.home, 'skills'); create = true; }
  else if (p.which === 'skill') {
    // Only the folder of a discovered skill can be opened.
    const d = await discoverSkills(absDir(p.cwd), o);
    const s = typeof p.path === 'string' ? d.list.find(x => pkey(x.path) === pkey(p.path)) : null;
    dir = s ? s.dir : null;
  }
  if (!dir) return fail('That folder is not known.');
  if (o.testing) return { ok: true, path: dir, opened: false };
  try {
    if (create) await fsp.mkdir(dir, { recursive: true });
    if (!fs.existsSync(dir)) return fail(`This folder does not exist yet: ${dir}`);
    if (!o.openPath) return fail('Opening folders is not available.');
    const r = await o.openPath(dir);
    if (typeof r === 'string' && r) return fail(r);
    return { ok: true, path: dir, opened: true };
  } catch (e) { return fail(emsg(e)); }
}

async function audit(p, o) {
  o = opts(o);
  if (!o.userData) return fail('The Studio data folder is not known.');
  const limit = Math.max(1, Math.min(1000, Number.isInteger(p && p.limit) ? p.limit : 200));
  const file = path.join(o.userData, 'audit.log');
  let user = '';
  try { user = os.userInfo().username; } catch { /* unknown */ }
  let text = '';
  try {
    const fh = await fsp.open(file, 'r');
    try {
      const fst = await fh.stat();
      if (!fst.isFile()) return fail('The activity log cannot be read: audit.log is not a file.');
      const size = fst.size;
      const len = Math.min(size, 1024 * 1024);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, size - len);
      text = buf.toString('utf8');
      if (size > len) text = text.slice(text.indexOf('\n') + 1);
    } finally { await fh.close(); }
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, entries: [], user, file };
    return fail(`Could not read the activity log (${(e && e.code) || 'error'}).`);
  }
  const entries = [];
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0 && entries.length < limit; i--) {
    const line = lines[i].trim();
    if (!line || line[0] !== '{') continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (!isObj(j)) continue;
    const action = [j.action, j.event, j.type].find(str);
    if (!action) continue;
    const time = [j.time, j.ts, j.at, j.date].find(v => str(v) || Number.isFinite(v));
    let detail = j.detail !== undefined ? j.detail : j.details !== undefined ? j.details : j.data;
    if (detail !== undefined && typeof detail !== 'string') { try { detail = JSON.stringify(detail); } catch { detail = ''; } }
    entries.push({ time: time === undefined ? null : (typeof time === 'number' ? new Date(time).toISOString() : time), user: str(j.user) ? j.user : str(j.who) ? j.who : user, action: String(action).slice(0, 120), detail: String(detail === undefined ? '' : detail).slice(0, 600) });
  }
  return { ok: true, entries, user, file };
}

/* ------------------------------------------------------------------ subscription limits */
// How much of the plan's rolling limits (5 hours, 7 days) is used, for the subscriptions zot is signed in to.
// Read with the sign-in zot already holds in auth.json. These are read-only status calls: they cost no tokens and
// change nothing. The token never leaves this function: it is not returned, logged or kept.
const LIMITS_TTL = 60 * 1000;
let limitsCache = null; // { at, home, result }
const pctOf = (v) => (Number.isFinite(+v) ? Math.max(0, Math.min(100, Math.round(+v))) : null);
const isoOf = (v) => { if (typeof v === 'number') return new Date(v * (v < 1e12 ? 1000 : 1)).toISOString(); const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
async function getJson(url, headers, timeoutMs, fetchFn) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchFn(url, { headers, signal: ctl.signal });
    const text = await r.text();
    let body = null; try { body = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, body };
  } catch (e) { return { status: 0, error: ctl.signal.aborted ? 'timeout' : 'network' }; } finally { clearTimeout(t); }
}
const whyNot = (r) => (r.status === 401 || r.status === 403 ? 'The sign-in has expired. Send one message with this provider (zot renews it), or sign in again in Settings.' : r.error === 'timeout' ? 'The provider did not answer in time.' : r.status === 0 ? 'No internet connection to the provider.' : `The provider answered with error ${r.status}.`);

// Anthropic (Claude Pro / Max). The windows are named by Anthropic; unknown extra fields are ignored.
function claudeWindows(j) {
  const out = [];
  if (j && j.five_hour && pctOf(j.five_hour.utilization) !== null) out.push({ id: '5h', label: '5-hour limit', percent: pctOf(j.five_hour.utilization), resetsAt: isoOf(j.five_hour.resets_at) });
  if (j && j.seven_day && pctOf(j.seven_day.utilization) !== null) out.push({ id: 'week', label: 'Weekly limit, all models', percent: pctOf(j.seven_day.utilization), resetsAt: isoOf(j.seven_day.resets_at) });
  for (const [k, name] of [['seven_day_opus', 'Opus'], ['seven_day_sonnet', 'Sonnet']]) {
    if (j && j[k] && pctOf(j[k].utilization) !== null) out.push({ id: k, label: `Weekly limit, ${name}`, percent: pctOf(j[k].utilization), resetsAt: isoOf(j[k].resets_at) });
  }
  // Newer accounts list their limits in `limits`, including per-model ones ("Weekly limit, Fable").
  for (const l of (j && Array.isArray(j.limits) ? j.limits : [])) {
    if (!l || pctOf(l.percent) === null || l.kind === 'weekly_all') continue;
    const model = l.scope && l.scope.model && typeof l.scope.model.display_name === 'string' ? l.scope.model.display_name.slice(0, 40) : '';
    const base = l.group === 'weekly' ? 'Weekly limit' : /five|5h|session/i.test(`${l.group} ${l.kind}`) ? '5-hour limit' : 'Limit';
    const label = model ? `${base}, ${model}` : base;
    if (out.some(w => w.label === label)) continue;
    out.push({ id: `${l.kind}-${model}`.slice(0, 60), label, percent: pctOf(l.percent), resetsAt: isoOf(l.resets_at), active: !!l.is_active });
  }
  return out;
}
// OpenAI (ChatGPT Plus / Pro through Codex).
function chatgptWindows(j) {
  const out = [];
  const rl = j && j.rate_limit;
  for (const w of [rl && rl.primary_window, rl && rl.secondary_window]) {
    if (!w || pctOf(w.used_percent) === null) continue;
    const secs = +w.limit_window_seconds;
    const label = secs >= 6 * 86400 ? 'Weekly limit' : secs > 0 && secs <= 6 * 3600 ? `${Math.round(secs / 3600)}-hour limit` : 'Limit';
    out.push({ id: label, label, percent: pctOf(w.used_percent), resetsAt: isoOf(w.reset_at) });
  }
  return out;
}

async function limits(p, o) {
  o = opts(o);
  const refresh = !!(p && p.refresh);
  if (!refresh && limitsCache && limitsCache.home === o.home && Date.now() - limitsCache.at < LIMITS_TTL) return limitsCache.result;
  // Automated runs never call a provider. A test can hand in a prepared answer through ZOT_STUDIO_TEST_LIMITS (a JSON file).
  if (o.testing && !o.fetch) {
    const f = process.env.ZOT_STUDIO_TEST_LIMITS;
    if (f) { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return { ok: true, accounts: Array.isArray(j.accounts) ? j.accounts : [], at: new Date().toISOString() }; } catch { /* fall through */ } }
    return { ok: true, accounts: [], testing: true };
  }
  const fetchFn = o.fetch || globalThis.fetch;
  const r = await readJson(path.join(o.home, 'auth.json'));
  if (!r.ok) return fail('auth.json could not be read, so the limits cannot be checked.');
  const auth = r.data;
  const accounts = [];
  const jobs = [];
  const ant = isObj(auth.anthropic) && isObj(auth.anthropic.oauth) && str(auth.anthropic.oauth.access_token) ? auth.anthropic.oauth.access_token : null;
  if (ant) {
    jobs.push(getJson('https://api.anthropic.com/api/oauth/usage', { Authorization: `Bearer ${ant}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'zot-studio' }, 10000, fetchFn).then((x) => {
      if (x.status === 200 && isObj(x.body)) accounts.push({ provider: 'anthropic', name: 'Claude', windows: claudeWindows(x.body) });
      else accounts.push({ provider: 'anthropic', name: 'Claude', windows: [], error: whyNot(x) });
    }));
  }
  const oa = isObj(auth.openai) && isObj(auth.openai.oauth) && str(auth.openai.oauth.access_token) ? auth.openai.oauth : null;
  if (oa) {
    const h = { Authorization: `Bearer ${oa.access_token}`, 'User-Agent': 'zot-studio' };
    if (str(oa.account_id)) h['ChatGPT-Account-Id'] = oa.account_id;
    jobs.push(getJson('https://chatgpt.com/backend-api/wham/usage', h, 10000, fetchFn).then((x) => {
      if (x.status === 200 && isObj(x.body)) accounts.push({ provider: 'openai-codex', name: 'ChatGPT', plan: str(x.body.plan_type) ? x.body.plan_type.slice(0, 20) : '', windows: chatgptWindows(x.body) });
      else accounts.push({ provider: 'openai-codex', name: 'ChatGPT', windows: [], error: whyNot(x) });
    }));
  }
  await Promise.all(jobs);
  accounts.sort((a, b) => a.name.localeCompare(b.name));
  const result = { ok: true, accounts, at: new Date().toISOString() };
  limitsCache = { at: Date.now(), home: o.home, result };
  return result;
}

/* ------------------------------------------------------------------ IPC */
const CHANNELS = {
  'cfg:overview': overview, 'cfg:providers': providers, 'cfg:setKey': setKey, 'cfg:signOut': signOut, 'cfg:login': login, 'cfg:loginCancel': loginCancel,
  'cfg:models': models, 'cfg:getConfig': getConfig, 'cfg:setConfig': setConfig,
  'cfg:skills': skills, 'cfg:setSkillEnabled': setSkillEnabled, 'cfg:readSkill': readSkill,
  'cfg:mcp': mcp, 'cfg:mcpAdd': mcpAdd, 'cfg:mcpSet': mcpSet, 'cfg:mcpRemove': mcpRemove,
  'cfg:instructions': instructions, 'cfg:readText': readText, 'cfg:writeText': writeText,
  'cfg:studioGet': studioGet, 'cfg:studioSet': studioSet,
  'cfg:dataInfo': dataInfo, 'cfg:backupNow': backupNow, 'cfg:restoreBackup': restoreBackup, 'cfg:setBackupFolder': setBackupFolder, 'cfg:openFolder': openFolder, 'cfg:audit': audit,
  'cfg:limits': limits,
};

function register(handle, ctx) {
  for (const ch of Object.keys(CHANNELS)) {
    const fn = CHANNELS[ch];
    handle(ch, async (payload) => {
      try { return await fn(isObj(payload) ? payload : {}, fromCtx(ctx)); } catch (e) { return fail(emsg(e)); }
    });
  }
  startAutoBackup(ctx);
}

module.exports = {
  register, dispose, CHANNELS,
  overview, providers, setKey, signOut, login, loginCancel, models, getConfig, setConfig,
  skills, setSkillEnabled, readSkill, mcp, mcpAdd, mcpSet, mcpRemove,
  instructions, readText, writeText, studioGet, studioSet, dataInfo, backupNow, restoreBackup, setBackupFolder, autoBackupTick, allBackups, machineName, openFolder, audit, limits,
  // helpers, exported for tests
  readJson, updateJson, parseFrontmatter, splitCommand, checkKey, maskSecret, defaultHome, credShape, maskArgs, jsonStyle, safeUrl, scrubText, looksSecret, lossyNumbers, claudeWindows, chatgptWindows,
};
