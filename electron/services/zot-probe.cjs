// @ts-check
// Tries a new zot with one short made-up chat before it replaces the old one, so a zot that changed its output format
// never reaches the person's chats. A small server on 127.0.0.1 plays the AI model (zot's llama.cpp provider): it asks for
// one file to be read, then answers. No tokens, no network, and an empty zot home, so no sign-in, key or chat is involved.
// The answer is read with the same functions Studio reads real chats with (store.normalizeEvent, loadSession, indexSession).
// Not covered: Studio's zot extension (--ext) and the formats of the real AI providers.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const zot = require('../zot.cjs');
const { normalizeEvent } = require('./store.cjs');
const fsp = fs.promises;

const TIMEOUT_MS = 30 * 1000;
const MAX_BODY = 4 * 1024 * 1024;
const FILE_TEXT = 'zot studio probe file', ANSWER = 'zot studio probe answer', PROMPT = 'Read notes.txt';
// Nothing of the person's environment is passed on except what Windows programs need: no keys, tokens or proxies.
const KEEP_ENV = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'];

/** @param {http.ServerResponse} res @param {boolean} toolDone */
function answer(res, toolDone) {
  const send = (/** @type {object} */ o) => res.write(`data: ${JSON.stringify({ id: 'probe', object: 'chat.completion.chunk', model: 'probe', ...o })}\n\n`);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const call = { index: 0, id: 'call_1', type: 'function', function: { name: 'read', arguments: '{"path":"notes.txt"}' } };
  send({ choices: [{ index: 0, delta: { role: 'assistant', ...(toolDone ? { content: ANSWER } : { tool_calls: [call] }) } }] });
  send({ choices: [{ index: 0, delta: {}, finish_reason: toolDone ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  res.end('data: [DONE]\n\n');
}
/** @returns {Promise<http.Server>} */
function modelServer() {
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { body += d; if (body.length > MAX_BODY) req.destroy(); });
    req.on('error', () => {});
    req.on('end', () => {
      if (req.method === 'POST') return answer(res, /"role"\s*:\s*"tool"/.test(body));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'probe', object: 'model' }] }));
    });
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(server)); });
}

/** @param {any[]} blocks @param {string} type */
const textIn = (blocks, type) => (blocks || []).filter((b) => b.type === type).map((b) => b.text || '').join('');

// What the chat window and the run service read from the live output.
/** @param {string} stdout @returns {string} the problem, or '' */
function eventProblem(stdout) {
  /** @type {any[]} */
  const evs = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { evs.push(normalizeEvent(JSON.parse(line))); } catch { return 'its live output is not readable'; }
  }
  const of = (/** @type {string} */ t) => evs.filter((e) => e && e.type === t);
  if (!of('tool_call').some((e) => e.id && e.name === 'read' && e.args && e.args.path === 'notes.txt')) return 'its live output shows no tool step';
  if (!of('tool_result').some((e) => e.id && !e.isError && e.text.includes(FILE_TEXT))) return 'its live output shows no tool result';
  if (!of('text_delta').map((e) => e.delta).join('').includes(ANSWER)) return 'its live output shows no answer while it is written';
  if (!of('assistant_message').some((e) => textIn(e.blocks, 'text').includes(ANSWER))) return 'its live output shows no finished answer';
  if (!of('usage').some((e) => e.cumulative && typeof e.cumulative.cost_usd === 'number')) return 'its live output shows no costs';
  return '';
}
// What the chat list and a reopened chat read from the saved file.
/** @param {string} file @returns {Promise<string>} */
async function sessionProblem(file) {
  const entry = await zot.indexSession(file).catch(() => null);
  if (!entry || !entry.cwd || !entry.firstPrompt.includes(PROMPT)) return 'its saved chats do not show up in the list';
  const { messages } = await zot.loadSession(file);
  /** @param {string} role @param {(b: any) => boolean} fn */
  const has = (role, fn) => messages.some((/** @type {any} */ m) => m.role === role && m.blocks.some(fn));
  const good = has('user', (b) => b.type === 'text' && b.text.includes(PROMPT)) && has('assistant', (b) => b.type === 'tool_call' && b.name === 'read')
    && has('tool', (b) => b.type === 'tool_result' && b.text.includes(FILE_TEXT)) && has('assistant', (b) => b.type === 'text' && b.text.includes(ANSWER));
  return good ? '' : 'its saved chats cannot be read';
}

/**
 * @param {string} exe @param {{ root?: string, signal?: AbortSignal, timeoutMs?: number }} [o] root: where the temporary folder is made
 * @returns {Promise<string>} the problem, or ''
 */
async function probe(exe, { root = path.join(os.tmpdir(), 'zot-studio-update'), signal, timeoutMs = TIMEOUT_MS } = {}) {
  await fsp.mkdir(root, { recursive: true });
  const dir = await fsp.mkdtemp(path.join(root, 'zot-probe-'));
  const home = path.join(dir, 'home'), cwd = path.join(dir, 'project'), session = path.join(dir, 'session.jsonl');
  /** @type {http.Server | null} */
  let server = null;
  try {
    await fsp.mkdir(home); await fsp.mkdir(cwd);
    await fsp.writeFile(path.join(cwd, 'notes.txt'), FILE_TEXT + '\n');
    server = await modelServer();
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    /** @type {NodeJS.ProcessEnv} */
    const env = { ZOT_HOME: home, USERPROFILE: home, HOME: home, APPDATA: home, LOCALAPPDATA: home, NO_COLOR: '1', LLAMA_BASE_URL: `http://127.0.0.1:${port}` };
    for (const k of KEEP_ENV) if (process.env[k]) env[k] = process.env[k];
    const args = ['--json', '--show-reasoning', '--session', session, '--cwd', cwd, '--provider', 'llama.cpp', '--model', 'probe'];
    /** @type {{ err: any, stdout: string }} */
    const r = await new Promise((resolve) => {
      const child = execFile(exe, args, { cwd, env, signal, timeout: timeoutMs, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve({ err, stdout }));
      if (child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(PROMPT); }
    });
    if (r.err) return r.err.killed ? 'the test chat did not end in time' : 'the test chat ended with an error';
    return eventProblem(r.stdout) || await sessionProblem(session);
  } catch (e) {
    return `the test chat could not be made (${String(/** @type {any} */ (e).message || e).slice(0, 160)})`;
  } finally {
    if (server) { server.close(); server.closeAllConnections(); }
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

module.exports = { probe, KEEP_ENV };
