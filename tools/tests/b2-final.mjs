// Final verification for b2: every b2 test file 3 times in a row on the final code. Start it hidden through
// b2-run.mjs. Two app runs at a time (the machine is shared). Results: tools\tests\out\b2-final.log, one line per run,
// and every run's own log copied to tools\tests\out\final\<name>-<round>.log.
// Usage: node tools\tests\b2-final.mjs
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const out = path.join(here, 'out');
const keep = path.join(out, 'final');
fs.mkdirSync(keep, { recursive: true });
const log = (s) => fs.appendFileSync(path.join(out, 'b2-final.log'), new Date().toISOString().slice(11, 19) + ' ' + s + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APPS = [['b2-a-destroy', 'team'], ['b2-b-team', 'team'], ['b2-c-states', 'none'], ['b2-d-changes', 'team'], ['b2-e-branches', 'branches'], ['b2-f-prs', 'team'], ['b2-g-safety', 'team'], ['b2-h-busy', 'team']];
const summary = (file) => { try { const m = /SUMMARY (\d+)\/(\d+) passed[^\n]*/.exec(fs.readFileSync(file, 'utf8')); return m ? m[0] : null; } catch (_) { return null; } };

function bat(args) {
  const r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', ...args], { cwd: repo, windowsHide: true, encoding: 'utf8', timeout: 300000 });
  return String(r.stdout || '') + String(r.stderr || '');
}
async function app(name, kind, round) {
  if (kind === 'branches') {
    // the 300-branch fixture is built first (about a minute), then the app starts on it
    const work = path.join(process.env.TEMP, 'zot-studio-test', 'work-' + name);
    const r = spawnSync(process.execPath, [path.join(here, 'b2-fixture.mjs'), work, 'branches'], { cwd: repo, windowsHide: true, encoding: 'utf8', timeout: 300000 });
    if (!/b2-fixture ok/.test(r.stdout || '')) { log('FIXTURE FAILED ' + name + ' ' + (r.stdout + r.stderr).slice(0, 300)); return false; }
    kind = 'ready';
  }
  const file = path.join(out, name + '.log');
  try { fs.rmSync(file, { force: true }); } catch (_) { /* fine */ }
  const started = bat(['tools\\tests\\b2-bg.bat', name, kind]);
  if (!/started/.test(started)) { log('NOT STARTED ' + name + ' round ' + round + ': ' + started.trim().slice(0, 300)); return false; }
  const t0 = Date.now();
  while (Date.now() - t0 < 330000) {
    await sleep(3000);
    const s = summary(file);
    if (s && /\[shot\] saved/.test(fs.readFileSync(file, 'utf8'))) {
      fs.copyFileSync(file, path.join(keep, name + '-' + round + '.log'));
      log(name + ' round ' + round + ': ' + s + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
      return /, 0 failed/.test(s);
    }
  }
  log(name + ' round ' + round + ': NO SUMMARY after 330 s');
  return false;
}
async function unit(round) {
  const file = path.join(out, 'b2-final-unit-' + round + '.log');
  const r = spawnSync(process.execPath, [path.join(here, 'unit', 'git2.test.mjs')], { cwd: repo, windowsHide: true, encoding: 'utf8', timeout: 900000 });
  fs.writeFileSync(file, String(r.stdout || '') + String(r.stderr || ''));
  log('unit git2.test.mjs round ' + round + ': ' + (summary(file) || 'NO SUMMARY'));
  const c = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'consoles.ps1')], { windowsHide: true, encoding: 'utf8', timeout: 60000 });
  log('consoles after unit round ' + round + ': ' + String(c.stdout || '').trim().split('\n')[0]);
}

log('=== final 3x run started');
for (let round = 1; round <= 3; round++) {
  await unit(round);
  for (let i = 0; i < APPS.length; i += 2) {
    await Promise.all(APPS.slice(i, i + 2).map(([n, k]) => app(n, k, round)));
  }
}
log('=== final 3x run done');
