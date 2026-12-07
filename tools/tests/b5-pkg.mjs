// b5 group I: what ships. Lists release\win-unpacked\resources\app.asar, checks the build config, and searches dist,
// the asar and .tmp-b5 for things that must not ship (tests, tools, docs, .env, source maps, demo data, secrets, paths
// of this computer). Read-only. node tools\tests\b5-pkg.mjs
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + String(info).slice(0, 500) + ']' : '')); };
const info = (s) => console.log('[info] ' + s);

const asar = require(path.join(ROOT, 'node_modules', '@electron', 'asar'));
const asarFile = path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const b = pkg.build || {};

// ---- build config (from package.json, also applies to the next build)
ok('build: asar packing is on', b.asar === true, b.asar);
ok('build: files list excludes source maps and the mockup page', (b.files || []).includes('!**/*.map') && (b.files || []).includes('!dist/mockup.html'), JSON.stringify(b.files));
ok('build: only electron/, dist/, the icon and package.json are packed', (b.files || []).filter(f => !f.startsWith('!')).every(f => /^(electron\/\*\*\/\*|dist\/\*\*\/\*|build\/icon\.png|package\.json)$/.test(f)), JSON.stringify(b.files));
ok('build: per-user install, uninstall keeps the person\'s data', b.nsis && b.nsis.perMachine === false && b.nsis.deleteAppDataOnUninstall === false, JSON.stringify(b.nsis));
info(`build: electronFuses ${b.electronFuses ? JSON.stringify(b.electronFuses) : 'not set (RunAsNode, NodeOptions, inspect arguments stay enabled; see report)'}`);
info(`build: code signing ${b.win && (b.win.certificateFile || b.win.signtoolOptions || b.win.azureSignOptions) ? 'configured' : 'not configured (the installer is unsigned; SmartScreen will warn)'}`);

// ---- the packed app
const exists = fs.existsSync(asarFile);
ok('a packed build exists to inspect', exists, asarFile);
const ageH = exists ? (Date.now() - fs.statSync(asarFile).mtimeMs) / 3600000 : -1;
info(`app.asar is ${exists ? (fs.statSync(asarFile).size / 1e6).toFixed(1) + ' MB, built ' + ageH.toFixed(1) + ' h ago' : 'missing'}`);
let list = [];
if (exists) list = asar.listPackage(asarFile).map(f => f.replace(/\\/g, '/'));
const has = (re) => list.filter(f => re.test(f));
ok('asar: no tests or tools', has(/^\/(tools|tests?)\//i).length === 0, has(/^\/(tools|tests?)\//i).slice(0, 5).join(','));
ok('asar: no docs', has(/^\/docs\//i).length === 0, has(/^\/docs\//i).slice(0, 5).join(','));
ok('asar: no .env, .git, .tmp, release or node_modules dev tools', has(/(^|\/)(\.env[^/]*|\.git|\.tmp-[^/]+|release)(\/|$)/i).length === 0 && has(/^\/node_modules\/(electron|electron-builder|vite|@vitejs)\//).length === 0, has(/(^|\/)(\.env|\.git|\.tmp-|release)/i).slice(0, 5).join(','));
ok('asar: no source maps', has(/\.map$/).length === 0, has(/\.map$/).slice(0, 5).join(','));
ok('asar: no mockup page', has(/\/dist\/mockup\.html$/).length === 0, has(/mockup\.html/).join(','));
ok('asar: no src/ (the renderer ships only as dist)', has(/^\/src\//).length === 0, has(/^\/src\//).slice(0, 3).join(','));
for (const need of ['/package.json', '/electron/main.cjs', '/electron/preload.cjs', '/electron/zot.cjs', '/dist/index.html', '/build/icon.png', ...['store', 'git', 'github', 'devserver', 'sitecheck', 'seo', 'zotcfg'].map(s => `/electron/services/${s}.cjs`)]) {
  ok('asar contains ' + need, list.includes(need), '');
}
const audit = fs.existsSync(path.join(ROOT, 'electron', 'services', 'audit-inject.js'));
if (audit) ok('asar contains electron/services/audit-inject.js (sitecheck needs it)', list.includes('/electron/services/audit-inject.js'), '');
const assets = has(/^\/dist\/assets\//);
info(`asar: ${list.length} entries, ${assets.length} dist assets: ${assets.map(a => path.basename(a)).filter(a => /\.js$/.test(a)).join(', ')}`);
// The mockup bundle carries demo data; it should not ship when its page does not.
const mockJs = assets.filter(a => /mockup-[\w-]+\.js$/.test(a));
ok('asar: the demo data bundle of the mockup is not shipped', mockJs.length === 0, mockJs.join(','));

// ---- secrets and paths of this computer in what ships
const user = process.env.USERNAME || '';
const needles = [
  ['user name / home path', new RegExp(`(C:[\\\\/]+Users[\\\\/]+${user}|${user}\\b)`, 'i')],
  ['email address', /[\w.+-]+@(gmail|outlook|hotmail|yahoo|icloud|proton|live)\.\w+/i],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ['OpenAI / Anthropic key', /\bsk-(ant-)?[A-Za-z0-9_-]{30,}/],
  ['Google key', /\bAIza[0-9A-Za-z_-]{30,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
function scanText(label, name, text, hits) {
  for (const [what, re] of needles) { const m = re.exec(text); if (m) hits.push(`${label}${name}: ${what} "${text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 20).replace(/\s+/g, ' ')}"`); }
}
function scanDir(dir, label) {
  const hits = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|cjs|html|css|json|txt|md)$/.test(e.name)) scanText(label, path.relative(dir, p), fs.readFileSync(p, 'utf8'), hits); } };
  if (fs.existsSync(dir)) walk(dir);
  return hits;
}
// The mockup page and its bundle hold demo data and are never packed (build.files): they are left out of this check,
// and reported separately below.
const shipsFromDist = (name) => !/^mockup\.html$|assets[\\/]mockup-[\w-]+\.js$|\.map$/.test(name);
const hitsDistAll = scanDir(path.join(ROOT, 'dist'), 'dist/');
const hitsDist = hitsDistAll.filter(h => shipsFromDist(h.slice(5).split(':')[0]));
ok('dist (the files that ship): no secret, email or path of this computer', hitsDist.length === 0, hitsDist.slice(0, 6).join(' | '));
const hitsNewAll = scanDir(path.join(ROOT, '.tmp-b5'), '.tmp-b5/');
const hitsNew = hitsNewAll.filter(h => shipsFromDist(h.slice(8).split(':')[0]));
ok('fresh build (.tmp-b5, the files that ship): no secret, email or path of this computer', hitsNew.length === 0, hitsNew.slice(0, 6).join(' | '));
const demo = [...hitsDistAll, ...hitsNewAll].filter(h => !hitsDist.includes(h) && !hitsNew.includes(h));
info(`demo data of the mockup (not shipped) holds ${demo.length} hit(s), e.g. ${demo[0] || '-'}`);
// Nothing that ships may load the mockup bundle.
// The app page of a fresh build (.tmp-b5) when there is one, otherwise the lead's dist.
const idxFile = ['.tmp-b5', 'dist'].map(d => path.join(ROOT, d, 'index.html')).find(f => fs.existsSync(f));
const idx = idxFile ? fs.readFileSync(idxFile, 'utf8') : '';
ok('the app page does not load the mockup bundle', !!idx && !/mockup-/.test(idx), (idxFile ? path.relative(ROOT, idxFile) + ': ' : 'no index.html found ') + (idx.match(/assets\/[\w-]+\.js/g) || []).join(','));
ok('build: the mockup bundle is excluded from the package', (b.files || []).some(f => /^!dist\/assets\/mockup-\*\.js$/.test(f)), JSON.stringify(b.files));
const hitsAsar = [];
let scanned = 0, unreadable = 0;
const inAsar = (f) => f.slice(1).split('/').join(path.sep);
for (const f of list) {
  if (!/\.(js|cjs|html|css|json|txt|md)$/.test(f) || f.startsWith('/node_modules/')) continue;
  let t = '';
  try { t = asar.extractFile(asarFile, inAsar(f)).toString('utf8'); scanned++; } catch { unreadable++; continue; }
  scanText('asar', f, t, hitsAsar);
}
// The scan must really have read the files: a scan that read nothing would pass for the wrong reason.
ok('asar: the secret scan really read the app files', scanned > 15 && unreadable === 0, `${scanned} read, ${unreadable} unreadable`);
ok('asar: no secret, email or path of this computer', hitsAsar.length === 0, hitsAsar.slice(0, 6).join(' | '));
// The package.json that ships: author is fine (public), but no scripts that reveal local paths.
if (list.includes('/package.json')) {
  const shipped = JSON.parse(asar.extractFile(asarFile, inAsar('/package.json')).toString('utf8'));
  info(`shipped package.json: name=${shipped.name} version=${shipped.version} author=${shipped.author} keys=${Object.keys(shipped).join(',')}`);
}
// The shipped main.cjs must be the current one (otherwise the installer misses the fixes).
if (list.includes('/electron/main.cjs')) {
  const shippedMain = asar.extractFile(asarFile, inAsar('/electron/main.cjs')).toString('utf8');
  const cur = fs.readFileSync(path.join(ROOT, 'electron', 'main.cjs'), 'utf8');
  info(`shipped electron/main.cjs ${shippedMain === cur ? 'matches' : 'is OLDER than'} the current source (${shippedMain.length} vs ${cur.length} chars): the installer must be rebuilt by the lead`);
}
// Test mode in a packed build: one environment variable switches it on (documented risk).
const mainSrc = fs.readFileSync(path.join(ROOT, 'electron', 'main.cjs'), 'utf8');
info(`test mode switch: ${/const TESTING = !!process\.env\.ZOT_STUDIO_SHOT;/.test(mainSrc) ? 'ZOT_STUDIO_SHOT alone, also in a packed build' : 'guarded'}`);
console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
