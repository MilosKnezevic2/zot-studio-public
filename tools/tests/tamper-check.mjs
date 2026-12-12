// Tamper check for the packaged app (fuses EnableEmbeddedAsarIntegrityValidation + OnlyLoadAppFromAsar, see
// tools/after-pack.cjs). Copies release\win-unpacked to %TEMP%\zot-studio-test\tamper and starts the copy hidden with the
// app-test variables (throwaway profile, scripted zot) three times:
//   0. unchanged: the app must start and print its SUMMARY line (proves this harness sees a running app);
//   1. one byte changed inside electron/main.cjs as stored in app.asar (offset read from the asar header);
//   2. one byte changed inside the asar header.
// Cases 1 and 2 must end the process within 20 s with no SUMMARY line. Exit codes and times are printed.
// Limit (measured 2026-12-11): Electron checks a file's hash only when that file is read, so a change in a file that is
// never read is not refused at start; files in app.asar.unpacked are not covered at all.
// Usage: node tools/tests/tamper-check.mjs [folder with Zot Studio.exe]   (default release\win-unpacked)
// Build first: npm run dist:dir. No network, no visible window; the copy is deleted at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const SRC = path.resolve(process.argv[2] || path.join(root, 'release', 'win-unpacked'));
const BASE = path.join(os.tmpdir(), 'zot-studio-test');
const DIR = path.join(BASE, 'tamper');
const PROFILE = 'app-tamper';
const WORK = path.join(BASE, 'work-tamper');
const OUT = path.join(here, 'out');
const STEPS = path.join(OUT, 'tamper.steps.js');
const LIMIT_MS = 20000;

let pass = 0, total = 0;
const ok = (name, v, info) => { total++; if (v) pass++; console.log((v ? 'PASS ' : 'FAIL ') + name + (!v && info ? ' [' + String(info).slice(0, 300) + ']' : '')); return v; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// app.asar layout: uint32 4, uint32 header pickle size, then the pickle: uint32 payload size, uint32 JSON length, JSON.
// File data starts right after the header pickle; a file's "offset" in the JSON counts from there.
function readHeader(asar) {
  const fd = fs.openSync(asar, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    const pickleSize = head.readUInt32LE(4), jsonLen = head.readUInt32LE(12);
    const json = Buffer.alloc(jsonLen);
    fs.readSync(fd, json, 0, jsonLen, 16);
    return { header: JSON.parse(json.toString('utf8')), jsonStart: 16, jsonLen, dataStart: 8 + pickleSize };
  } finally { fs.closeSync(fd); }
}
function entry(header, rel) {
  let n = header;
  for (const part of rel.split('/')) { n = n && n.files && n.files[part]; }
  return n;
}
function readAt(file, pos, len) {
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b; } finally { fs.closeSync(fd); }
}
// Flips the lowest bit of one byte; calling it again restores the byte.
function flip(file, pos) {
  const fd = fs.openSync(file, 'r+');
  try { const b = Buffer.alloc(1); fs.readSync(fd, b, 0, 1, pos); const was = b[0]; b[0] ^= 1; fs.writeSync(fd, b, 0, 1, pos); return [was, b[0]]; } finally { fs.closeSync(fd); }
}
async function removeDir(d) {
  // The app's helper processes may hold files for a moment after the main process ended.
  for (let i = 0; i < 20; i++) { try { fs.rmSync(d, { recursive: true, force: true }); return true; } catch { await sleep(500); } }
  return !fs.existsSync(d);
}

function run(exe, tag) {
  return new Promise((resolve) => {
    fs.rmSync(path.join(BASE, PROFILE), { recursive: true, force: true });
    const env = {
      ...process.env,
      ZOT_STUDIO_SHOT: path.join(OUT, `tamper-${tag}.png`), ZOT_STUDIO_SHOT_JS: STEPS, ZOT_STUDIO_PROFILE: PROFILE,
      ZOT_STUDIO_TEST_HIDDEN: '1', ZOT_STUDIO_TEST_TIMEOUT: '60000', ZOT_STUDIO_TEST_FOLDER: WORK,
      ZOT_STUDIO_FAKE_ZOT: path.join(here, 'fake-zot.cjs'), ZOT_STUDIO_SHOT_WAIT: '1500', ZOT_STUDIO_SHOT_STEP: '200',
    };
    for (const k of ['ZOT_STUDIO_DIST', 'ZOT_STUDIO_LAB_SHOT', 'ZOT_STUDIO_MOCKUP', 'ZOT_STUDIO_NO_ZOT', 'ZOT_STUDIO_REAL_HOME', 'ZOT_HOME',
      'ZOT_STUDIO_ALLOW_LOCAL_GIT', 'ZOT_STUDIO_ALLOW_LIVE', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE',
      'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'OPENROUTER_API_KEY', 'GITHUB_TOKEN', 'GH_TOKEN']) delete env[k];
    const t0 = Date.now();
    const p = spawn(exe, [], { env, cwd: DIR, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { out += d; });
    p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { out += d; });
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      // Only the process this script started, with its children.
      spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
    }, LIMIT_MS);
    p.on('close', (code, signal) => { done = true; clearTimeout(timer); resolve({ code, signal, ms: Date.now() - t0, out, timedOut: Date.now() - t0 >= LIMIT_MS }); });
    p.on('error', (e) => { done = true; clearTimeout(timer); resolve({ code: null, ms: Date.now() - t0, out: 'spawn error: ' + e.message, timedOut: false }); });
  });
}
const firstLine = (out, re) => (String(out).split(/\r?\n/).find(l => re.test(l)) || '').trim();
const hex = (c) => (typeof c === 'number' ? '0x' + (c >>> 0).toString(16).toUpperCase().padStart(8, '0') : String(c));

if (!fs.existsSync(path.join(SRC, 'Zot Studio.exe'))) { console.log('FAIL no Zot Studio.exe in ' + SRC + ' (run npm run dist:dir)'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(WORK, { recursive: true });
fs.writeFileSync(STEPS, fs.readFileSync(path.join(here, 'lib.js'), 'utf8') + '\n// ---\n(async () => T.ok(\'the app ran its steps\', true) + \'\\n\' + T.sum())()\n');
await removeDir(DIR);
fs.cpSync(SRC, DIR, { recursive: true });
const exe = path.join(DIR, 'Zot Studio.exe');
const asar = path.join(DIR, 'resources', 'app.asar');

try {
  const h = readHeader(asar);
  const main = entry(h.header, 'electron/main.cjs');
  const mainStart = main ? h.dataStart + Number(main.offset) : -1;
  const src = fs.readFileSync(path.join(root, 'electron', 'main.cjs'));
  ok('electron/main.cjs is found in the asar header at the offset that holds its bytes',
    !!main && !main.unpacked && main.size === src.length && readAt(asar, mainStart, 256).equals(src.subarray(0, 256)),
    main ? `offset ${mainStart}, size ${main.size} (source ${src.length})` : 'not in the header');
  console.log(`INFO electron/main.cjs in app.asar: ${main ? `offset ${mainStart}, size ${main.size}` : 'not found'}; header JSON ${h.jsonLen} bytes`);

  const r0 = await run(exe, 'unchanged');
  console.log(`INFO unchanged copy: exit code ${r0.code} (${hex(r0.code)}) after ${r0.ms} ms`);
  ok('the unchanged copy starts and prints its SUMMARY line', /SUMMARY 1\/1 passed/.test(r0.out), firstLine(r0.out, /SUMMARY|FATAL|Integrity/) || r0.out.slice(-200));

  const cases = [
    { tag: 'main', what: 'one byte inside electron/main.cjs', pos: main ? mainStart + Math.floor(main.size / 2) : -1 },
    { tag: 'header', what: 'one byte inside the asar header', pos: h.jsonStart + Math.floor(h.jsonLen / 2) },
  ];
  for (const c of cases) {
    if (c.pos < 0) { ok(c.what + ': refused', false, 'no offset'); continue; }
    const [was, now] = flip(asar, c.pos);
    const r = await run(exe, c.tag);
    flip(asar, c.pos);
    const why = firstLine(r.out, /Integrity|hash mismatch|FATAL/);
    console.log(`INFO ${c.what} (offset ${c.pos}, ${was} -> ${now}): exit code ${r.code} (${hex(r.code)}) after ${r.ms} ms${why ? ': ' + why.slice(0, 200) : ''}`);
    ok(`${c.what}: the process ends within ${LIMIT_MS / 1000} s`, !r.timedOut && r.ms < LIMIT_MS, `${r.ms} ms`);
    ok(`${c.what}: no SUMMARY line (the app never ran)`, !/SUMMARY/.test(r.out), firstLine(r.out, /SUMMARY/));
    ok(`${c.what}: Electron names the integrity check`, /integrity/i.test(r.out), r.out.slice(-200));
  }
} finally {
  const gone = await removeDir(DIR);
  await removeDir(path.join(BASE, PROFILE));
  await removeDir(WORK);
  for (const f of [STEPS, ...['unchanged', 'main', 'header'].map(t => path.join(OUT, `tamper-${t}.png`))]) fs.rmSync(f, { force: true });
  ok('the tamper copy is deleted', gone, DIR);
}
console.log(`SUMMARY ${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
