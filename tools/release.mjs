// Publishes a new Zot Studio version as a GitHub release of the public repository. Every installed Studio finds it
// within about 5 minutes, downloads it and installs it by itself when it is idle (see electron/services/updates.cjs).
// Usage: node tools/release.mjs [--notes "what changed"] [--skip-build] [--dry-run]
// Before: raise "version" in package.json and commit. Studio only installs a HIGHER version than it has.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'MilosKnezevic2/zot-studio-public';
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const die = (m) => { console.error('release: ' + m); process.exit(1); };
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { cwd: root, encoding: 'utf8', windowsHide: true, ...o });

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const tag = 'v' + version;
const notes = val('--notes') || `Zot Studio ${version}`;
const cmp = (a, b) => { const x = a.split(/[.-]/).map(Number), y = b.split(/[.-]/).map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1; return 0; };

if (sh('gh', ['--version']).status !== 0) die('the GitHub CLI (gh) is missing. Install it and run gh auth login.');
const dirty = sh('git', ['status', '--porcelain']).stdout.trim();
if (dirty && !flag('--dry-run')) die('there are uncommitted changes. Commit first, so the release matches the code in git.');

// The newest published release must be lower than this one.
const latest = sh('gh', ['release', 'view', '--repo', REPO, '--json', 'tagName', '--jq', '.tagName']);
const prev = latest.status === 0 ? latest.stdout.trim().replace(/^v/, '') : '';
if (prev && cmp(version, prev) <= 0) die(`package.json says ${version}, but ${prev} is already published. Raise "version" first.`);
console.log(`release: ${prev ? prev + ' -> ' : ''}${version} on ${REPO}`);

if (!flag('--skip-build')) {
  console.log('release: building the installer (npm run dist)...');
  const b = sh(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm run dist'], { stdio: 'inherit' });
  if (b.status !== 0) die('the build failed.');
}
const yml = path.join(root, 'release', 'latest.yml');
if (!fs.existsSync(yml)) die('release\\latest.yml is missing. The build did not finish.');
const text = fs.readFileSync(yml, 'utf8');
const ymlVersion = (/^version:\s*(.+)$/m.exec(text) || [])[1];
const exe = ((/^path:\s*(.+)$/m.exec(text) || [])[1] || '').trim().replace(/^['"]|['"]$/g, '');
if (ymlVersion !== version) die(`release\\latest.yml is for ${ymlVersion}, not ${version}. Build again.`);
if (!exe || !fs.existsSync(path.join(root, 'release', exe))) die(`release\\${exe || '<installer>'} is missing. Build again.`);

if (flag('--dry-run')) { console.log(`release: dry run, would upload release\\${exe} and release\\latest.yml as ${tag}.`); process.exit(0); }
// The installer first and latest.yml in the same release: Studio reads latest.yml only from a finished release.
const r = sh('gh', ['release', 'create', tag, path.join('release', exe), path.join('release', 'latest.yml'), '--repo', REPO, '--title', `Zot Studio ${version}`, '--notes', notes, '--latest'], { stdio: 'inherit' });
if (r.status !== 0) die('gh release create failed. Nothing was published if the tag does not exist; check https://github.com/' + REPO + '/releases.');
console.log(`release: published ${tag}. Installed copies pick it up within about 5 minutes.`);
