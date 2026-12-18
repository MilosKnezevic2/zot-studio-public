// Publishes a new Zot Studio version as a GitHub release of the public repository. Every installed Studio finds it
// within about 30 minutes (beta channel: 5), downloads it and installs it by itself when it is idle (electron/services/updates.cjs).
// Usage: node tools/release.mjs [--beta] [--notes "what changed" (default: the version's section of CHANGELOG.md)] [--skip-build] [--dry-run] [--skip-tests (only with --dry-run)]
// Before: raise "version" in package.json and commit. Studio only installs a HIGHER version than it has.
// --beta: the version must look like 1.5.0-beta.1. It is published as a pre-release and the pointer release
// "channel-beta" gets its signed latest.yml, so only Studios on the beta channel install it (tools/release-plan.mjs).
// Order: the public source copy is checked first (tools/public-sync.mjs, denylist, secrets), then the installer is
// built, then the public repository gets this HEAD minus internal files, and the release tag points at that commit.
// --dry-run builds and checks everything but pushes and uploads nothing; it prints the gh commands it would run.
// Before the build the checks run (npm run check: lint, file sizes, unit tests); a failing step ends the release.
// Every release is signed with the release key (tools/update-key.mjs); installed Studios ignore unsigned releases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { syncPublic, readDenylist } from './public-sync.mjs';
import { argsProblem, runChecks } from './release-gate.mjs';
import { chooseNotes } from './changelog.mjs';
import { versionProblem, newestPublished, higherProblem, publishCommands, showCommand, POINTER_TAG } from './release-plan.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'MilosKnezevic2/zot-studio-public';
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const die = (m) => { console.error('release: ' + m); process.exit(1); };
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { cwd: root, encoding: 'utf8', windowsHide: true, ...o });
const refused = argsProblem(args);
if (refused) die(refused);

// The release key: checked before anything is built, so a missing or wrong key stops the release at once.
const sig = createRequire(import.meta.url)(path.join(root, 'electron', 'services', 'update-sig.cjs'));
const keyFile = process.env.ZOT_STUDIO_SIGNING_KEY || path.join(os.homedir(), '.zot-studio', 'update-signing-key.pem');
if (!fs.existsSync(keyFile)) die(`the release signing key is missing (${keyFile}). Restore it from your copy; a new key would make every installed Studio refuse the update.`);
const keyPem = fs.readFileSync(keyFile, 'utf8');
try { if (sig.publicOf(keyPem) !== sig.PUBLIC_KEY) die(`${keyFile} is not the key whose public half is in electron/services/update-sig.cjs.`); } catch (e) { die(`${keyFile} cannot be read as a signing key: ${e.message}`); }

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const tag = 'v' + version;
const beta = flag('--beta');
const badVersion = versionProblem(version, beta);
if (badVersion) die(badVersion);
// Release notes: --notes, else the "## <version>" section of CHANGELOG.md; with neither the release stops here, before anything is built.
const changelogFile = path.join(root, 'CHANGELOG.md');
const chosen = chooseNotes(version, val('--notes'), fs.existsSync(changelogFile) ? fs.readFileSync(changelogFile, 'utf8') : null);
if (chosen.error) die(chosen.error);
const notes = chosen.notes;

if (sh('gh', ['--version']).status !== 0) die('the GitHub CLI (gh) is missing. Install it and run gh auth login.');
const dirty = sh('git', ['status', '--porcelain']).stdout.trim();
if (dirty && !flag('--dry-run')) die('there are uncommitted changes. Commit first, so the release matches the code in git.');

// The newest published version must be lower than this one: for a beta the higher of the stable release and the beta
// pointer, for a stable release the stable release only (release-plan.mjs newestPublished).
const latest = sh('gh', ['release', 'view', '--repo', REPO, '--json', 'tagName', '--jq', '.tagName']);
const pointer = sh('gh', ['release', 'view', POINTER_TAG, '--repo', REPO, '--json', 'tagName', '--jq', '.tagName']);
const pointerExists = pointer.status === 0;
if (beta && !pointerExists && !/not found/i.test(pointer.stderr || '')) die(`the ${POINTER_TAG} release could not be read: ${(pointer.stderr || '').trim().slice(0, 200)}`);
const pointerYml = pointerExists ? sh('gh', ['release', 'download', POINTER_TAG, '--repo', REPO, '--pattern', 'latest.yml', '--output', '-']) : null;
const betaPrev = pointerYml && pointerYml.status === 0 ? ((/^version:\s*(.+)$/m.exec(pointerYml.stdout) || [])[1] || '').trim() : '';
const prev = newestPublished(latest.status === 0 ? latest.stdout.trim() : '', betaPrev, { stable: !beta });
const notHigher = higherProblem(version, prev);
if (notHigher) {
  if (!flag('--dry-run')) die(notHigher);
  console.log('release: (dry run) ' + notHigher);
}
console.log(`release: ${prev ? prev + ' -> ' : ''}${version}${beta ? ' (beta)' : ''} on ${REPO}`);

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

if (flag('--skip-tests')) console.log('release: (dry run) checks skipped.');
else {
  console.log('release: running the checks (npm run check: lint, file sizes, unit tests)...');
  const c = runChecks((step) => sh(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm run ' + step], { stdio: 'inherit' }).status);
  if (!c.ok) die(c.error);
  console.log('release: checks passed.');
}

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

const plan = (target) => publishCommands({ repo: REPO, version, beta, exe: path.join('release', exe), yml: path.join('release', 'latest.yml'), notes, target, pointerExists });
if (flag('--dry-run')) {
  for (const l of pre.files.slice(0, 30)) console.log('  ' + l);
  console.log(`release: dry run, would push the public copy and upload release\\${exe} and release\\latest.yml as ${tag}${beta ? ' (pre-release) and point ' + POINTER_TAG + ' at it' : ''}:`);
  for (const c of plan('<public commit>')) console.log('  ' + showCommand(c));
  process.exit(0);
}
const pub = syncPublic({ src: root, remote, message, author, denylist, push: true });
if (!pub.ok) report(pub);
if (!pub.sha) die('the public repository has no commit to tag.');
console.log(`release: public source ${pub.changed ? 'updated to' : 'already at'} ${pub.sha.slice(0, 7)}.`);
// The installer first and latest.yml in the same release: Studio reads latest.yml only from a finished release. A beta's
// pointer is changed only after its release exists, so it never names an installer that is not there yet.
for (const c of plan(pub.sha)) {
  const r = sh(c[0], c.slice(1), { stdio: 'inherit' });
  if (r.status !== 0) die(`"${c.slice(0, 4).join(' ')}" failed. Check https://github.com/${REPO}/releases before you run it again.`);
}
console.log(`release: published ${tag}${beta ? ' as a beta' : ''}. Installed copies pick it up within about ${beta ? '5 minutes (beta channel only)' : '30 minutes'}.`);
