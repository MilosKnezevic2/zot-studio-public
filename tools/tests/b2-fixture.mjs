// Builds the repositories an in-app b2 run works on, BEFORE the app starts. Called from tools\tests\b2-*.env.bat.
// Usage: node tools\tests\b2-fixture.mjs <work folder> <kind>
//   kind team   : <work> = my clone of a local bare origin (<work>-remote\origin.git) + a teammate clone (<work>-remote\ana)
// Every remote is a folder under %TEMP%\zot-studio-test. The script refuses to run anywhere else. Only local git.
// Never reads or writes the person's .gitconfig: GIT_CONFIG_GLOBAL points at a file of its own.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [work, kind] = process.argv.slice(2);
const ROOT = path.join(fs.realpathSync.native(os.tmpdir()), 'zot-studio-test');
const inside = (p) => path.resolve(p).toLowerCase().startsWith(ROOT.toLowerCase() + path.sep);
if (!work || !inside(work)) { console.log('b2-fixture: refusing, not inside ' + ROOT + ': ' + work); process.exit(2); }
const side = work + '-remote';
fs.rmSync(side, { recursive: true, force: true });
fs.mkdirSync(side, { recursive: true });
const cfg = path.join(side, 'global.gitconfig');
fs.writeFileSync(cfg, '');
const env = { ...process.env, GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL']) delete env[k];
const g = (cwd, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const w = (dir, rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const who = (dir, name) => { g(dir, 'config', 'user.name', name); g(dir, 'config', 'user.email', name.toLowerCase().replace(/\W+/g, '.') + '@example.com'); g(dir, 'config', 'core.autocrlf', 'false'); };

const origin = path.join(side, 'origin.git');
fs.mkdirSync(origin);
g(origin, 'init', '-q', '--bare', '-b', 'main');
// the work folder becomes my repository: always built from nothing (it is inside the test area, checked above)
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
fs.mkdirSync(work, { recursive: true });
g(work, 'init', '-q', '-b', 'main');
who(work, 'Me Myself');
w(work, 'README.md', '# Team site\n');
w(work, 'src/app.js', Array.from({ length: 20 }, (_, i) => 'line ' + (i + 1)).join('\n') + '\n');
w(work, 'src/style.css', 'body { color: black; }\n');
w(work, 'docs/notes.txt', 'notes\n');
w(work, '.gitignore', 'ignored/\n*.log\n');
g(work, 'add', '-A');
g(work, 'commit', '-q', '-m', 'Initial site');
g(work, 'remote', 'add', 'origin', origin);
g(work, 'push', '-q', '-u', 'origin', 'main');
g(work, 'remote', 'set-head', 'origin', 'main');
const ana = path.join(side, 'ana');
g(side, 'clone', '-q', '--', origin, ana);
who(ana, 'Ana Teammate');
if (kind === 'branches') {
  // 300 branches: 150 local (some pushed), 150 only online, with spread-out dates and some long names
  const base = Date.parse('2026-01-01T10:00:00Z');
  for (let k = 0; k < 150; k++) {
    const name = (k % 10 === 0 ? 'feature/' + 'very-long-branch-name-'.repeat(4) : k % 3 === 0 ? 'fix/' : 'feat/') + 'b' + String(k).padStart(3, '0');
    const date = new Date(base + k * 3600 * 1000 * 7).toISOString();
    g(ana, 'checkout', '-q', '-b', 'remote-' + name, 'main');
    w(ana, 'r/' + k + '.txt', 'remote ' + k + '\n');
    execFileSync('git', ['add', '-A'], { cwd: ana, env, windowsHide: true });
    execFileSync('git', ['commit', '-q', '-m', 'remote work ' + k], { cwd: ana, env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, windowsHide: true });
  }
  g(ana, 'checkout', '-q', 'main');
  g(ana, 'push', '-q', 'origin', '--all');
  for (let k = 0; k < 150; k++) {
    const name = 'local/b' + String(k).padStart(3, '0');
    const date = new Date(base + (k * 7 + 3) * 3600 * 1000).toISOString();
    g(work, 'checkout', '-q', '-b', name, 'main');
    w(work, 'l/' + k + '.txt', 'local ' + k + '\n');
    execFileSync('git', ['add', '-A'], { cwd: work, env, windowsHide: true });
    execFileSync('git', ['commit', '-q', '-m', 'local work ' + k], { cwd: work, env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, windowsHide: true });
  }
  g(work, 'checkout', '-q', 'main');
  g(work, 'fetch', '-q', 'origin');
}
// prove that every address of both clones is a local folder inside the test area
for (const d of [work, ana]) for (const extra of [[], ['--push']]) {
  const u = g(d, 'remote', 'get-url', ...extra, 'origin');
  if (!inside(u) || /:\/\//.test(u)) { console.log('b2-fixture: origin is not local: ' + u); process.exit(3); }
}
fs.writeFileSync(path.join(side, 'fixture.json'), JSON.stringify({ work, origin, ana, cfg, kind }, null, 1));
console.log('b2-fixture ok: ' + kind + ' origin=' + origin);
