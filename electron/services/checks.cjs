'use strict';
// After a task: the project's own check commands (lint, tests, type check, build) and the AI tester.
//
// Checks: the commands the person wrote under Settings, This project. Each runs in the project folder with a time
// limit, one after another, and its last output lines are kept. Nothing here runs a command that was not written by
// the person in Settings.
//
// Tester: a separate zot run with a long testing brief. It may read and run things (tests, curl against the dev
// server, the database client) but must not change the project: write and edit are not given to it, and its prompt
// forbids changes through the shell. Its report ends with a machine readable verdict line.

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

let ctx = null;
const jobs = new Map(); // key -> { kind, child, stopped }
const MAX_OUT = 12000;
const CHECK_TIMEOUT_MS = 10 * 60 * 1000;
const REVIEW_TIMEOUT_MS = 25 * 60 * 1000;
const isWin = process.platform === 'win32';
const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);

function killTree(pid) {
  return new Promise(resolve => {
    if (!pid) return resolve(false);
    if (isWin) { const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); k.on('close', c => resolve(c === 0)); k.on('error', () => resolve(false)); }
    else { try { process.kill(-pid, 'SIGKILL'); resolve(true); } catch { try { process.kill(pid, 'SIGKILL'); resolve(true); } catch { resolve(false); } } }
  });
}
const tail = (s, n = MAX_OUT) => (s.length > n ? '…' + s.slice(s.length - n) : s);
const stripAnsi = (s) => String(s).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
// Tokens and keys that a tool prints are hidden before anything leaves this service.
const SECRET_RE = /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-(proj-)?[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abprs]-[A-Za-z0-9-]{10,}|sk_live_[A-Za-z0-9]{16,})/g;
const mask = (s) => String(s).replace(SECRET_RE, (m) => m.slice(0, 4) + '***');

function projectOf(projectId) {
  const p = ctx && ctx.state ? (ctx.state().projects || []).find(x => x.id === projectId) : null;
  return p && !p.archived ? p : null;
}
function inside(child, parent) {
  const n = (x) => path.resolve(x).replace(/[\\/]+$/, '').toLowerCase();
  const c = n(child), p = n(parent);
  return c === p || c.startsWith(p + path.sep);
}

/* ---------------------------------------------------------------- checks */
function runOne(cmd, cwd, key) {
  return new Promise(resolve => {
    const t0 = Date.now();
    let out = '';
    let child;
    try {
      child = isWin
        // The command line goes to cmd.exe exactly as typed (the way npm runs scripts): quotes inside it survive.
        ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + cmd + '"'], { cwd, windowsHide: true, windowsVerbatimArguments: true, env: { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' } })
        : spawn('/bin/sh', ['-c', cmd], { cwd, detached: true, env: { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' } });
    } catch (e) { return resolve({ code: -1, ms: 0, out: errText(e) }); }
    const job = jobs.get(key);
    if (job) job.child = child;
    const add = (d) => { out = tail(out + stripAnsi(d), MAX_OUT * 2); };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const timer = setTimeout(() => { add('\n[Studio stopped it after ' + Math.round(CHECK_TIMEOUT_MS / 60000) + ' minutes]\n'); killTree(child.pid); }, CHECK_TIMEOUT_MS);
    child.on('error', (e) => add('\n' + errText(e)));
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code == null ? -1 : code, ms: Date.now() - t0, out: mask(tail(out.trim())) }); });
  });
}

async function runChecks({ projectId, cwd, chatKey }) {
  const p = projectOf(projectId);
  if (!p) return fail('That project no longer exists.');
  const list = Array.isArray(p.settings && p.settings.checks) ? p.settings.checks : [];
  if (!list.length) return fail('This project has no checks yet. Add them in Settings, This project.', { none: true });
  // The checks run where the chat works (a site in a subfolder), but never outside the project.
  const dir = typeof cwd === 'string' && cwd && inside(cwd, p.path) ? path.resolve(cwd) : p.path;
  const key = 'checks:' + (chatKey || projectId);
  if (jobs.has(key)) return fail('The checks are already running.', { busy: true });
  const job = { kind: 'checks', stopped: false };
  jobs.set(key, job);
  const results = [];
  try {
    ctx.emit('checks:progress', { chatKey, projectId, done: 0, total: list.length });
    for (const c of list) {
      if (job.stopped) { results.push({ name: c.name || c.cmd, cmd: c.cmd, skipped: true }); continue; }
      ctx.emit('checks:progress', { chatKey, projectId, done: results.length, total: list.length, current: c.name || c.cmd });
      const r = await runOne(c.cmd, dir, key);
      results.push({ name: c.name || c.cmd, cmd: c.cmd, ok: r.code === 0, code: r.code, ms: r.ms, out: r.out });
    }
  } finally { jobs.delete(key); }
  const res = { ok: true, chatKey, projectId, cwd: dir, at: new Date().toISOString(), passed: results.every(r => r.ok || r.skipped) && !job.stopped, stopped: job.stopped, results };
  ctx.emit('checks:done', res);
  if (ctx.audit) ctx.audit('checks.run', { project: p.name, passed: res.passed, count: results.length });
  return res;
}

/* ---------------------------------------------------------------- tester */
const FOCUS = {
  database: 'Database: schema and migrations match the code, constraints and indexes for every lookup and foreign key, no N+1 queries, transactions where several writes must succeed together, safe parameterised queries, what happens with empty, huge and concurrent data, backups and seed data do not leak real data.',
  security: 'Security: OWASP Top 10. Injection (SQL, command, template), XSS (stored, reflected, DOM), CSRF on every state-changing request, authentication and session handling, authorisation on every route and object (IDOR), secrets in code or in the client bundle, security headers (CSP, HSTS, X-Content-Type-Options, frame-ancestors), cookie flags, file upload validation (type, size, path), rate limiting on login and forms, dependency vulnerabilities (npm audit or the equivalent), error pages that leak stack traces.',
  api: 'API: every endpoint validates its input and returns correct status codes, errors have a consistent shape, pagination and limits exist, idempotency where retries can happen, CORS is not wider than needed, contracts match what the front end sends.',
  performance: 'Performance: Core Web Vitals (LCP under 2.5 s, INP under 200 ms, CLS under 0.1), image sizes and formats (AVIF/WebP, width/height or aspect-ratio, lazy below the fold), font loading, JavaScript and CSS weight, caching headers, compression, server response time, database query time.',
  tests: 'Automated tests: run the existing test suites and report real failures. Judge coverage of the risky paths (payments, auth, data writes). Do not write new test files.',
  accessibility: 'Accessibility beyond the basics: keyboard-only use of every interactive element, focus order and visible focus, screen reader names and roles, forms with labels and error messages tied to fields, reduced motion, colour contrast in every state, zoom to 200 % and 400 % without loss.',
  i18n: 'Languages: every visible text is translated where the site is multilingual, hreflang and lang attributes, dates, numbers and currencies in the local format, no text baked into images, long words in German or Bosnian do not break the layout.',
  payments: 'Payments: amounts are computed on the server, currency and rounding are correct, webhooks are verified and idempotent, failed and cancelled payments leave a consistent state, no card data touches the server.',
  auth: 'Sign-in: password storage (bcrypt/argon2), reset flow with expiring single-use tokens, session expiry and logout, brute force protection, OAuth state and redirect checks, admin areas are not reachable without the right role.',
};
const FOCUS_IDS = Object.keys(FOCUS);

function testerBrief({ project, site, focus, devUrl, changedNote }) {
  const extra = focus.filter(f => FOCUS[f]).map(f => '- ' + FOCUS[f]).join('\n');
  return [
    'You are the senior QA engineer and security tester for this project. Another agent has just finished a task in it. Your job is to find what is broken, unsafe or below a world-class standard before a client sees it. You do not fix anything.',
    '',
    'Hard rules:',
    '- Do not change the project. Do not create, edit, move or delete files in it, do not commit, do not install or upgrade packages, do not run migrations or anything that writes to a real database. Read, run read-only commands, run the existing tests, and send requests to the running dev server only.',
    '- Temporary files go only into the system temp folder.',
    '- Never print secrets: if you find one, name the file and line and mask the value.',
    '- Be efficient: look at what changed and at what is risky for this kind of project, not at everything. Avoid screenshots unless a visual question cannot be answered any other way.',
    '',
    `Project folder: ${project}${site ? `\nThe site or app this chat works on: ${site}` : ''}${devUrl ? `\nRunning dev server: ${devUrl} (use it for real requests)` : '\nNo dev server is running. Do not start long-running servers yourself; judge from code and from tests you can run.'}`,
    changedNote ? `\nFiles changed in the working tree (from git):\n${changedNote}` : '',
    '',
    'Step 1. Work out what this project is (website, web app, API, CLI, library, mobile) and what matters most for it: read the package files, the README, the folder structure and the changed files. Say it in one or two sentences.',
    'Step 2. Test what matters. Pick from the areas below the ones that apply, deepest first on what is risky for this project. Areas the person asked for are required.',
    '',
    'Always, for every website or web app (world-class level, no exceptions):',
    '- Responsive: every page from 320 to 2560 px wide, no horizontal scroll, nothing clipped or overlapping, tap targets at least 44 px, readable text, form fields at least 16 px on phones, iOS Safari viewport and safe areas.',
    '- SEO: unique title and meta description per page, exactly one h1, logical heading order, canonical URL, lang attribute, Open Graph and Twitter tags, structured data where it fits, sitemap.xml and robots.txt that agree with each other, hreflang for multiple languages, no broken internal links, images with alt text, clean URLs, fast pages.',
    extra ? `\nRequired by the person for this project:\n${extra}` : '',
    '',
    'Other areas to consider when they apply: correctness of the feature that was just built (does it really do what was asked, edge cases, empty and error states), data handling, security basics, performance, accessibility, error handling and logging, configuration for production (environment variables, debug off), legal basics for EU sites (cookie consent before tracking, privacy page, imprint where required).',
    '',
    'Step 3. Report in English, short and concrete:',
    '## What this project is',
    '## Findings',
    'One line per finding, most severe first: [critical|high|medium|low] area: what is wrong, where (file:line or URL), how to reproduce, what to do. Only real findings you checked, no guesses presented as facts. If something could not be checked, say so under "Not checked".',
    '## Passed',
    'The important things you checked that are fine, in a few lines.',
    '## Not checked',
    '',
    'The very last line must be exactly one of these, with the real numbers:',
    'VERDICT: PASS critical=0 high=0 medium=N low=N',
    'VERDICT: FAIL critical=N high=N medium=N low=N',
    'FAIL when there is any critical or high finding.',
  ].filter(s => s !== '').join('\n');
}

function parseVerdict(text) {
  const m = /VERDICT:\s*(PASS|FAIL)\s+critical=(\d+)\s+high=(\d+)\s+medium=(\d+)\s+low=(\d+)/i.exec(String(text || ''));
  if (!m) return null;
  return { pass: m[1].toUpperCase() === 'PASS', critical: +m[2], high: +m[3], medium: +m[4], low: +m[5] };
}

function gitChanged(cwd) {
  return new Promise(resolve => {
    let out = '';
    let p;
    try { p = spawn('git', ['-c', 'core.quotepath=false', 'status', '--porcelain'], { cwd, windowsHide: true }); } catch { return resolve(''); }
    p.stdout.on('data', d => { out += d; });
    p.on('error', () => resolve(''));
    p.on('close', () => resolve(out.split(/\r?\n/).filter(Boolean).slice(0, 60).join('\n')));
  });
}

// The tester is zot itself, with a separate throwaway session, read-only tools and the brief above.
async function runReview({ projectId, cwd, chatKey, devUrl, provider, model }) {
  const p = projectOf(projectId);
  if (!p) return fail('That project no longer exists.');
  const dir = typeof cwd === 'string' && cwd && inside(cwd, p.path) ? path.resolve(cwd) : p.path;
  const key = 'review:' + (chatKey || projectId);
  if (jobs.has(key)) return fail('The tester is already running.', { busy: true });
  const s = p.settings || {};
  const focus = (Array.isArray(s.reviewFocus) ? s.reviewFocus : []).filter(f => FOCUS_IDS.includes(f));
  const rm = s.reviewModel && s.reviewModel.provider && s.reviewModel.model ? s.reviewModel : (provider && model ? { provider, model } : null);
  const changedNote = await gitChanged(dir);
  const brief = testerBrief({ project: p.path, site: dir !== p.path ? dir : '', focus, devUrl: typeof devUrl === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/i.test(devUrl) ? devUrl : '', changedNote });
  const cfg = await readZotCfg();
  const tools = ['read', 'glob', 'bash', ...(cfg.powershell_enabled ? ['powershell'] : [])];
  const args = ['--json', '--no-session', '--cwd', dir, '--tools', tools.join(','), '--append-system-prompt', 'You are a read-only tester in this run. You must not modify the project in any way.'];
  if (rm) args.push('--provider', rm.provider, '--model', rm.model);
  const job = { kind: 'review', stopped: false, child: null };
  jobs.set(key, job);
  ctx.emit('review:progress', { chatKey, projectId, status: 'started' });
  const t0 = Date.now();
  const res = await new Promise(resolve => {
    let child;
    try { child = spawnZot(args, { cwd: dir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', ZOT_STUDIO: '1' } }); } catch (e) { return resolve(fail('zot could not be started: ' + errText(e))); }
    job.child = child;
    let buf = '', text = '', err = '', cost = 0, steps = 0, lastTool = '';
    const timer = setTimeout(() => { job.timedOut = true; killTree(child.pid); }, REVIEW_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === 'text_delta') text += ev.delta || '';
        else if (ev.type === 'assistant_message') text += '\n\n';
        else if (ev.type === 'tool_call') { steps++; lastTool = ev.name || ''; ctx.emit('review:progress', { chatKey, projectId, status: 'working', steps, tool: lastTool }); }
        else if (ev.type === 'usage' && ev.cumulative && typeof ev.cumulative.cost_usd === 'number') cost = ev.cumulative.cost_usd;
      }
      if (buf.length > 8 * 1024 * 1024) buf = '';
    });
    child.stderr.on('data', d => { err = (err + d).slice(-3000); });
    child.stdin.on('error', () => {});
    child.on('error', e => resolve(fail(e.code === 'ENOENT' ? 'zot was not found on this computer.' : errText(e))));
    child.on('close', code => {
      clearTimeout(timer);
      // Only the final answer counts: the text after the last tool step is the report.
      const parts = text.split(/\n\n(?=## What this project is)/);
      const report = mask((parts.length > 1 ? '## What this project is' + parts.slice(1).join('\n\n') : text).trim()).slice(-60000);
      if (job.stopped) return resolve({ ok: false, stopped: true, error: 'The tester was stopped.', report, cost });
      if (job.timedOut) return resolve({ ok: false, error: `The tester stopped after ${Math.round(REVIEW_TIMEOUT_MS / 60000)} minutes.`, report, cost });
      if (code !== 0 && !report) return resolve(fail((err.trim().split('\n').pop() || 'The tester stopped with a problem.').slice(0, 300), { cost }));
      resolve({ ok: true, report, verdict: parseVerdict(report), cost, steps, ms: Date.now() - t0 });
    });
    try { child.stdin.end(brief); } catch { /* close reports it */ }
  });
  jobs.delete(key);
  const out = { ...res, chatKey, projectId, cwd: dir, at: new Date().toISOString(), focus, model: rm };
  ctx.emit('review:done', out);
  if (ctx.audit) ctx.audit('review.run', { project: p.name, ok: !!res.ok, verdict: res.verdict ? (res.verdict.pass ? 'pass' : 'fail') : 'none' });
  return out;
}

function spawnZot(args, opts) {
  const fake = ctx.testing && process.env.ZOT_STUDIO_FAKE_ZOT && !process.env.ZOT_STUDIO_NO_ZOT ? process.env.ZOT_STUDIO_FAKE_ZOT : '';
  if (fake) return spawn(process.execPath, [fake, ...args], { ...opts, env: { ...opts.env, ELECTRON_RUN_AS_NODE: '1' } });
  return spawn(ctx.zotPath(), args, opts);
}
async function readZotCfg() {
  try { return JSON.parse((await fsp.readFile(path.join(ctx.paths.zotHome, 'config.json'), 'utf8')).replace(/^\uFEFF/, '')) || {}; } catch { return {}; }
}

async function stop({ chatKey, projectId, kind }) {
  let n = 0;
  for (const [k, j] of jobs) {
    if ((kind && j.kind !== kind) || !(k.endsWith(':' + (chatKey || projectId)))) continue;
    j.stopped = true;
    if (j.child && j.child.pid) { await killTree(j.child.pid); n++; }
  }
  return { ok: true, stopped: n };
}

function register(handle, c) {
  ctx = c;
  const safe = (fn) => async (p) => { try { return await fn(p && typeof p === 'object' ? p : {}); } catch (e) { return fail(errText(e)); } };
  handle('checks:run', safe(runChecks));
  handle('review:run', safe(runReview));
  handle('checks:stop', safe(stop));
  handle('review:focusList', async () => ({ ok: true, focus: FOCUS_IDS }));
}
async function stopAll() { for (const j of jobs.values()) { j.stopped = true; if (j.child && j.child.pid) await killTree(j.child.pid); } }

module.exports = { register, stopAll, runChecks, runReview, testerBrief, parseVerdict, FOCUS_IDS, mask, _setCtx: (x) => { ctx = x; } };
