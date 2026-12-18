// Unit tests for tools/release-plan.mjs: the version rules of a stable and a beta release, the "higher than the newest"
// check and the exact gh commands that publish each kind. Runs nothing: release.mjs is only read as text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(here, '..', '..');
const P = await import(pathToFileURL(path.join(tools, 'release-plan.mjs')).href);

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

const REPO = 'MilosKnezevic2/zot-studio-public';
const base = { repo: REPO, exe: 'release\\Zot-Studio-Setup-X.exe', yml: 'release\\latest.yml', notes: 'What changed', target: 'abc1234' };

await test('RP01 a stable release needs a plain version, a beta needs X.Y.Z-beta.N', async () => {
  for (const v of ['1.5.0', '10.0.12']) { eq(P.versionProblem(v, false), '', v); ok(P.versionProblem(v, true), v + ' is no beta'); }
  for (const v of ['1.5.0-beta.1', '1.5.0-beta.12']) { eq(P.versionProblem(v, true), '', v); ok(/--beta/.test(P.versionProblem(v, false)), v + ' needs --beta'); }
  for (const v of ['1.5', '1.5.0-rc.1', '1.5.0-beta', '1.5.0-beta.1.2', 'v1.5.0', '1.5.0-Beta.1', '', undefined]) {
    ok(P.versionProblem(v, false) && P.versionProblem(v, true), 'refused: ' + v);
  }
});
await test('RP02 the newest published version is the higher of the stable release and the beta pointer', async () => {
  eq(P.newestPublished('1.4.1', '1.5.0-beta.2'), '1.5.0-beta.2');
  eq(P.newestPublished('1.5.0', '1.5.0-beta.3'), '1.5.0');
  eq(P.newestPublished('v1.4.1', ''), '1.4.1', 'tag with v');
  eq(P.newestPublished('', '1.5.0-beta.1'), '1.5.0-beta.1', 'only a beta');
  eq(P.newestPublished('', ''), '', 'nothing published');
  eq(P.newestPublished('1.4.1', 'garbage'), '1.4.1', 'an unreadable pointer is left out');
});
await test('RP02b a stable release compares with stable only: a hotfix 1.4.2 is allowed while 1.5.0-beta.2 is out', async () => {
  eq(P.newestPublished('1.4.1', '1.5.0-beta.2', { stable: true }), '1.4.1', 'the beta pointer is left out for stable');
  eq(P.higherProblem('1.4.2', P.newestPublished('1.4.1', '1.5.0-beta.2', { stable: true })), '', 'hotfix 1.4.2 allowed');
  ok(/already published/.test(P.higherProblem('1.4.1', P.newestPublished('v1.4.1', '1.5.0-beta.2', { stable: true }))), 'same stable refused');
  eq(P.newestPublished('', '1.5.0-beta.1', { stable: true }), '', 'only a beta out: the first stable compares with nothing');
  eq(P.newestPublished('1.4.1', '1.5.0-beta.2'), '1.5.0-beta.2', 'a beta still compares with both');
});
await test('RP03 a release must be higher than the newest published one, beta or stable', async () => {
  eq(P.higherProblem('1.5.0-beta.1', '1.4.1'), '');
  eq(P.higherProblem('1.5.0-beta.10', '1.5.0-beta.9'), '', 'beta.10 after beta.9');
  eq(P.higherProblem('1.5.0', '1.5.0-beta.3'), '', 'the release after its betas');
  eq(P.higherProblem('1.4.1', ''), '', 'first release');
  for (const [v, n] of [['1.5.0-beta.2', '1.5.0-beta.2'], ['1.5.0-beta.1', '1.5.0'], ['1.4.2', '1.5.0-beta.1'], ['1.4.1', '1.4.1']]) {
    ok(/already published/.test(P.higherProblem(v, n)) && P.higherProblem(v, n).includes(n), `${v} after ${n}`);
  }
});
await test('RP04 stable: one gh release create, marked latest', async () => {
  eq(P.publishCommands({ ...base, version: '1.5.0', beta: false }), [
    ['gh', 'release', 'create', 'v1.5.0', base.exe, base.yml, '--repo', REPO, '--title', 'Zot Studio 1.5.0', '--notes', 'What changed', '--target', 'abc1234', '--latest'],
  ]);
});
await test('RP05 beta: a pre-release that is never latest, the pointer created once, its latest.yml replaced', async () => {
  const beta = ['gh', 'release', 'create', 'v1.5.0-beta.1', base.exe, base.yml, '--repo', REPO, '--title', 'Zot Studio 1.5.0-beta.1', '--notes', 'What changed', '--target', 'abc1234', '--prerelease', '--latest=false'];
  const upload = ['gh', 'release', 'upload', 'channel-beta', base.yml, '--repo', REPO, '--clobber'];
  const first = P.publishCommands({ ...base, version: '1.5.0-beta.1', beta: true, pointerExists: false });
  eq(first.length, 3, 'three commands');
  eq(first[0], beta, 'the beta release');
  eq(first[1].slice(0, 6), ['gh', 'release', 'create', 'channel-beta', '--repo', REPO], 'the pointer release');
  ok(first[1].includes('--prerelease') && first[1].includes('--latest=false'), 'the pointer is a pre-release, never latest');
  eq(first[1][first[1].indexOf('--notes') + 1], P.POINTER_NOTES, 'pointer body');
  eq(first[2], upload, 'the signed latest.yml goes to the pointer');
  eq(P.publishCommands({ ...base, version: '1.5.0-beta.2', beta: true, pointerExists: true }).map(c => c.slice(0, 4).join(' ')),
    ['gh release create v1.5.0-beta.2', 'gh release upload channel-beta'], 'pointer exists: not created again');
  // The yml uploaded under the pointer is release\latest.yml, so its asset is named latest.yml (what Studio reads).
  eq(path.win32.basename(first[2][4]), 'latest.yml');
});
await test('RP06 the pointer body says it is a pointer, not a download, in plain English without em dashes', async () => {
  ok(/pointer/i.test(P.POINTER_NOTES) && /not a download/i.test(P.POINTER_NOTES), P.POINTER_NOTES);
  ok(!/[–—]/.test(P.POINTER_NOTES), 'no em or en dash');
});
await test('RP07 --dry-run prints each command, quoted so it can be read and copied', async () => {
  const lines = P.publishCommands({ ...base, notes: 'Two words\nand a line', version: '1.5.0-beta.1', beta: true, pointerExists: false }).map(P.showCommand);
  eq(lines[0], 'gh release create v1.5.0-beta.1 release\\Zot-Studio-Setup-X.exe release\\latest.yml --repo MilosKnezevic2/zot-studio-public --title "Zot Studio 1.5.0-beta.1" --notes "Two words\\nand a line" --target abc1234 --prerelease --latest=false');
  eq(lines[2], 'gh release upload channel-beta release\\latest.yml --repo MilosKnezevic2/zot-studio-public --clobber');
  ok(lines[1].startsWith('gh release create channel-beta --repo MilosKnezevic2/zot-studio-public --title "Beta channel" --notes "'), lines[1]);
});
await test('RP08 release.mjs uses these rules: --beta, the version check before the build, and dry run only prints', async () => {
  const src = fs.readFileSync(path.join(tools, 'release.mjs'), 'utf8');
  const at = (re) => { const m = re.exec(src); ok(m, 'missing ' + re); return m.index; };
  ok(/flag\('--beta'\)/.test(src), '--beta flag');
  const vp = at(/versionProblem\(/), hp = at(/higherProblem\(/), build = at(/npm run dist/), run = at(/publishCommands\(/);
  ok(vp < build && hp < build, 'version rules before the build');
  ok(build < run, 'commands after the build');
  ok(/flag\('--dry-run'\)[^\n]*showCommand/.test(src) || /if \(flag\('--dry-run'\)\)[\s\S]{0,400}showCommand/.test(src), 'dry run prints the commands');
  ok(!/'--latest'\]/.test(src.replace(/publishCommands[\s\S]*/, '')), 'no hand-written gh release create left');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
process.exit(failed.length ? 1 : 0);
