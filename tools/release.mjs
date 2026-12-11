// Publishes a new Zot Studio version as a GitHub release of the public repository. Every installed Studio finds it
// within about 5 minutes, downloads it and installs it by itself when it is idle (see electron/services/updates.cjs).
// Usage: node tools/release.mjs [--notes "what changed"] [--skip-build] [--dry-run]
// Before: raise "version" in package.json and commit. Studio only installs a HIGHER version than it has.
// Order: the public source copy is checked first (tools/public-sync.mjs, denylist, secrets), then the installer is
// built, then the public repository gets this HEAD minus internal files, and the release tag points at that commit.
// --dry-run builds and checks everything but pushes and uploads nothing.
// Every release is signed with the release key (tools/update-key.mjs); installed Studios ignore unsigned releases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { syncPublic, readDenylist } from './public-sync.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'MilosKnezevic2/zot-studio-public';
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const die = (m) => { console.error('release: ' + m); process.exit(1); };
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { cwd: root, encoding: 'utf8', windowsHide: true, ...o });

// The release key: checked before anything is built, so a missing or wrong key stops the release at once.
const sig = createRequire(import.meta.url)(path.join(root, 'electron', 'services', 'update-sig.cjs'));
const keyFile = process.env.ZOT_STUDIO_SIGNING_KEY || path.join(os.homedir(), '.zot-studio', 'update-signing-key.pem');
if (!fs.existsSync(keyFile)) die(`the release signing key is missing (${keyFile}). Restore it from your copy; a new key would make every installed Studio refuse the update.`);
const keyPem = fs.readFileSync(keyFile, 'utf8');
try { if (sig.publicOf(keyPem) !== sig.PUBLIC_KEY) die(`${keyFile} is not the key whose public half is in electron/services/update-sig.cjs.`); } catch (e) { die(`${keyFile} cannot be read as a signing key: ${e.message}`); }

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
if (prev && cmp(version, prev) <= 0) {
  const why = `package.json says ${version}, but ${prev} is already published. Raise "version" first.`;
  if (!flag('--dry-run')) die(why);
  console.log('release: (dry run) ' + why);
}
console.log(`release: ${prev ? prev + ' -> ' : ''}${version} on ${REPO}`);

// The public copy is checked before the long build, so a forbidden line stops the release in seconds.
const denyFile = path.join(root, 'tools', 'public-denylist.txt');
if (!fs.existsSync(denyFile)) die('tools\\public-denylist.txt is missing. It lists what must never be published.');
const denylist = readDenylist(denyFile);
const me = sh('gh', ['api', 'user', '--jq', '(.id|tostring) + " " + .login']);
const [ghId, ghLogin] = me.stdout.trim().split(' ');
if (me.status !== 0 || !ghId || !ghLogin) die('gh api user failed. Run gh auth login.');
const author = { name: sh('git', ['config', 'user.name']).stdout.trim() || ghLogin, email: `${ghId}+${ghLogin}@users.noreply.github.com` };
const remote = `https://github.com/${REPO}.git`;
const message = `Version ${version}\n\n${notes}`;
const report = (r) => { console.error('release: the public copy contains lines that must not be published:'); for (const h of r.hits.slice(0, 40)) console.error('  ' + h); die(`${r.hits.length} line(s). Fix them (or tools\\public-denylist.txt if a line is fine) and commit.`); };
const pre = syncPublic({ src: root, remote, message, author, denylist, push: false });
if (!pre.ok) report(pre);
console.log(`release: public copy checked, ${pre.files.length} file(s) differ from the public repository.`);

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
// Sign only what was built here: the installer on disk must match latest.yml.
try { fs.writeFileSync(yml, sig.signLatestYml(text, fs.readFileSync(path.join(root, 'release', exe)), keyPem).text); } catch (e) { die(`latest.yml could not be signed: ${e.message}. Build again.`); }
console.log('release: latest.yml signed with the release key.');

if (flag('--dry-run')) {
  for (const l of pre.files.slice(0, 30)) console.log('  ' + l);
  console.log(`release: dry run, would push the public copy and upload release\\${exe} and release\\latest.yml as ${tag}.`);
  process.exit(0);
}
const pub = syncPublic({ src: root, remote, message, author, denylist, push: true });
if (!pub.ok) report(pub);
if (!pub.sha) die('the public repository has no commit to tag.');
console.log(`release: public source ${pub.changed ? 'updated to' : 'already at'} ${pub.sha.slice(0, 7)}.`);
// The installer first and latest.yml in the same release: Studio reads latest.yml only from a finished release.
const r = sh('gh', ['release', 'create', tag, path.join('release', exe), path.join('release', 'latest.yml'), '--repo', REPO, '--title', `Zot Studio ${version}`, '--notes', notes, '--target', pub.sha, '--latest'], { stdio: 'inherit' });
if (r.status !== 0) die('gh release create failed. Nothing was published if the tag does not exist; check https://github.com/' + REPO + '/releases.');
console.log(`release: published ${tag}. Installed copies pick it up within about 5 minutes.`);
