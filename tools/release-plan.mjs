// What a release is and which gh commands publish it. Pure functions used by tools/release.mjs, kept apart so they are
// tested without gh or the network (tools/tests/unit/release-plan.test.mjs).
// Decision 6: a beta is a normal signed release vX.Y.Z-beta.N marked as pre-release. The fixed pre-release
// "channel-beta" holds one file, the signed latest.yml of the newest beta; Studio on the beta channel reads it next to
// the stable latest.yml and takes the higher version (electron/services/updates.cjs).
import { createRequire } from 'node:module';

const { cmpVersion } = createRequire(import.meta.url)('../electron/services/update-feed.cjs');

export const POINTER_TAG = 'channel-beta';
export const POINTER_NOTES = 'This is a pointer, not a download. It holds the latest.yml of the newest beta version, so that '
  + 'Zot Studio on the beta channel can find it. To install Zot Studio, download the installer from the latest release.';

// A reason the version is refused, or ''. Stable: 1.5.0. Beta (--beta): 1.5.0-beta.1.
export function versionProblem(version, beta) {
  const v = typeof version === 'string' ? version : '';
  if (beta) return /^\d+\.\d+\.\d+-beta\.\d+$/.test(v) ? '' : `--beta needs a version like 1.5.0-beta.1 in package.json, not "${v}".`;
  return /^\d+\.\d+\.\d+$/.test(v) ? '' : `package.json says "${v}". A stable release needs a version like 1.5.0; a beta (1.5.0-beta.1) needs --beta.`;
}

// The newest published version a release must beat. A beta: the higher of the newest stable release (its tag) and the
// beta pointer's version. A stable release ({ stable: true }): the stable release only, so a hotfix (1.4.2) can go out
// while a newer beta (1.5.0-beta.2) is published; beta copies take the higher of both and stay on the beta.
// '' when nothing (readable) is published.
export function newestPublished(stableTag, betaVersion, { stable = false } = {}) {
  const s = String(stableTag || '').replace(/^v/, '');
  const b = stable ? '' : String(betaVersion || '');
  const sOk = cmpVersion(s, '0.0.0') !== null, bOk = cmpVersion(b, '0.0.0') !== null;
  if (sOk && bOk) return cmpVersion(b, s) === 1 ? b : s;
  return sOk ? s : bOk ? b : '';
}

// A reason the version is not higher than the newest published one, or ''.
export function higherProblem(version, newest) {
  if (!newest || cmpVersion(version, newest) === 1) return '';
  return `package.json says ${version}, but ${newest} is already published. Raise "version" first.`;
}

// The gh commands, in order. The installer and latest.yml go into release v<version>. A beta is a pre-release that never
// becomes "latest" (so the stable latest.yml stays what stable copies read); then the pointer release is created once and
// its latest.yml replaced by this beta's signed one (yml is release\latest.yml, so the asset keeps the name latest.yml).
export function publishCommands({ repo, version, beta, exe, yml, notes, target, pointerExists }) {
  const tag = 'v' + version;
  const create = ['gh', 'release', 'create', tag, exe, yml, '--repo', repo, '--title', `Zot Studio ${version}`, '--notes', notes, '--target', target];
  if (!beta) return [[...create, '--latest']];
  const out = [[...create, '--prerelease', '--latest=false']];
  if (!pointerExists) out.push(['gh', 'release', 'create', POINTER_TAG, '--repo', repo, '--title', 'Beta channel', '--notes', POINTER_NOTES, '--target', target, '--prerelease', '--latest=false']);
  out.push(['gh', 'release', 'upload', POINTER_TAG, yml, '--repo', repo, '--clobber']);
  return out;
}

// One command as a readable line for --dry-run: arguments with spaces, quotes or line breaks are quoted.
export const showCommand = (args) => args.map(a => (/^[\w.\\/:=@#-]+$/.test(String(a)) ? String(a) : JSON.stringify(String(a)))).join(' ');
