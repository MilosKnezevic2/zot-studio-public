// b3: electron/services/seo.cjs against crafted pages with known answers (tools\tests\b3-fix\craft.cjs).
//   node tools\tests\unit\b3-seo.test.mjs [--only <substring>] [--impl <other seo.cjs>]
// Starts the crafted server on ports 4830-4836 and stops it at the end. Localhost only.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (n) => (process.argv.includes(n) ? String(process.argv[process.argv.indexOf(n) + 1] || '') : '');
const seo = require(arg('--impl') ? path.resolve(arg('--impl')) : path.join(here, '..', '..', '..', 'electron', 'services', 'seo.cjs'));
const only = arg('--only').toLowerCase();
const BASE = 4830; // the crafted pages and the expected messages use this port: run one copy of this test at a time
const O = (v = 0) => 'http://localhost:' + (BASE + v);
const craftDir = path.join(os.tmpdir(), 'zot-studio-test', 'b3-projects', 'craft');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (a !== b) throw new Error((m || 'not equal') + ': got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b)); };
const failing = (page) => page.checks.filter((c) => !c.ok).map((c) => c.id).join(',');
const detail = (page, id) => (page.checks.find((c) => c.id === id) || {}).detail;
const one = async (p, v = 1) => { const r = await seo.scan({ baseUrl: O(v), paths: [p] }); assert(r.ok, p + ': ' + r.error); return r.pages[0]; };
const hits = async () => JSON.parse(await (await fetch(O() + '/__hits')).text());
const html = (head, body, tag = '<html lang="en">') => `<!doctype html>${tag}<head>${head}</head><body>${body}</body></html>`;
const GOOD_HEAD = '<title>A perfectly fine page title</title><meta name="description" content="This description is long enough to pass the check because it has more than fifty characters."><link rel="canonical" href="/x"><meta name="viewport" content="width=device-width"><meta property="og:title" content="T"><meta property="og:description" content="D"><meta property="og:image" content="/i.png"><script type="application/ld+json">{}</script>';
const fails = (h) => failing(seo.checkPage(h, '/'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ------------------------------------------------------------------ one crafted page per check

const CASES = {
  good: '', 'title-missing': 'title', 'title-empty': 'title', 'title-short': 'title', 'title-9': 'title', 'title-10': '', 'title-65': '', 'title-66': 'title', 'title-entity': '',
  'desc-missing': 'description', 'desc-49': 'description', 'desc-50': '', 'desc-165': '', 'desc-166': 'description',
  'h1-none': 'h1', 'h1-two': 'h1', 'h1-empty': 'h1', 'h1-nested': '', 'lang-missing': 'lang', 'canonical-missing': 'canonical', 'canonical-empty': 'canonical',
  'viewport-missing': 'viewport', 'og-missing': 'og', 'og-noimage': 'og', 'alt-missing': 'alt', 'alt-ok': '', noindex: 'index', 'index-ok': '', 'schema-missing': 'schema',
};
test('pages: every check fails on its crafted page and only there (' + Object.keys(CASES).length + ' pages)', async () => {
  const wrong = [];
  for (const [k, want] of Object.entries(CASES)) { const pg = await one('/seo/' + k); if (failing(pg) !== want) wrong.push(k + ' -> [' + failing(pg) + '] expected [' + want + ']'); }
  assert(!wrong.length, wrong.join(' ; '));
});

test('pages: an app shell (Vite + React) without h1 in its HTML says why, a real page without h1 does not', () => {
  const shell = seo.checkPage(html('<title>vite-starter</title><meta name="viewport" content="width=device-width">', '<div id="root"></div><script type="module" src="/src/main.jsx"></script>'), '/');
  const d = shell.checks.find((c) => c.id === 'h1');
  assert(!d.ok && /built by JavaScript in the browser/.test(d.detail), 'shell: ' + JSON.stringify(d));
  const plain = seo.checkPage(html(GOOD_HEAD, '<h2>A page with enough text in it to not be a shell at all</h2><script src="/x.js"></script>'), '/');
  eq(plain.checks.find((c) => c.id === 'h1').detail, 'no h1');
  const noScript = seo.checkPage(html(GOOD_HEAD, '<div id="root"></div>'), '/');
  eq(noScript.checks.find((c) => c.id === 'h1').detail, 'no h1');
});

test('pages: the details say what is wrong, with the right numbers', async () => {
  eq(detail(await one('/seo/title-missing'), 'title'), 'missing');
  eq(detail(await one('/seo/title-9'), 'title'), '9 characters, aim for 10 to 65');
  eq(detail(await one('/seo/title-66'), 'title'), '66 characters, aim for 10 to 65');
  eq(detail(await one('/seo/desc-49'), 'description'), '49 characters, aim for 50 to 165');
  eq(detail(await one('/seo/desc-166'), 'description'), '166 characters, aim for 50 to 165');
  eq(detail(await one('/seo/h1-none'), 'h1'), 'no h1');
  eq(detail(await one('/seo/h1-two'), 'h1'), '2 h1 headings');
  eq(detail(await one('/seo/alt-missing'), 'alt'), '1 of 3 images have no alt');
  const good = await one('/seo/good');
  assert(good.checks.length === 10 && good.checks.every((c) => c.ok && c.detail === ''), 'a passing check has no detail');
  eq(good.title, 'A perfectly fine page title');
});

test('pages: entities in the title are decoded before counting', async () => {
  const pg = await one('/seo/title-entity');
  eq(pg.title, "Fish & chips 'n' more");
});

// ------------------------------------------------------------------ parsing details (no server needed)

test('parse: attribute order, quotes and upper case do not matter', async () => {
  eq(fails(html(GOOD_HEAD, '<h1>x</h1>')), '', 'baseline');
  const alt = "<TITLE>A perfectly fine page title</TITLE><META CONTENT='This description is long enough to pass the check because it has more than fifty characters.' NAME='Description'><LINK HREF=/x REL=canonical><meta content=\"width=device-width, initial-scale=1\" name=viewport><meta content=T property='og:title'><meta content=D property=\"og:description\"><meta content=/i.png property=og:image><SCRIPT TYPE='application/ld+json'>{}</SCRIPT>";
  eq(fails(html(alt, '<H1>x</H1>', '<HTML LANG=en>')), '', 'reordered');
});

test('parse: data-alt, data-lang and data-content are not alt, lang and content', async () => {
  eq(fails(html(GOOD_HEAD, '<h1>x</h1><img src="a.png" data-alt="not an alt">')), 'alt', 'data-alt');
  eq(fails(html(GOOD_HEAD, '<h1>x</h1>', '<html data-lang="en">')), 'lang', 'data-lang');
  eq(fails(html(GOOD_HEAD.replace('name="description" content=', 'name="description" data-content="short" content='), '<h1>x</h1>')), '', 'data-content first');
  eq(fails(html(GOOD_HEAD, '<h1>x</h1><img alt src="a.png"><img src="b.png" alt>')), '', 'alt without a value is an (empty) alt');
});

test('parse: markup in comments, scripts and templates is not on the page', async () => {
  eq(fails(html(GOOD_HEAD, '<h1>Real</h1><!-- <h1>Old heading</h1> <img src="x.png"> -->')), '', 'comment');
  eq(fails(html(GOOD_HEAD, '<h1>Real</h1><script>var t = "<h1>In a string</h1><img src=x>";</script>')), '', 'script');
  eq(fails(html(GOOD_HEAD, '<h1>Real</h1><template><h1>Later</h1><img src="x.png"></template>')), '', 'template');
  eq(fails(html(GOOD_HEAD + '<!-- <meta name="robots" content="noindex"> -->', '<h1>Real</h1>')), '', 'commented noindex');
});

test('parse: ">" inside an attribute value does not cut the tag', async () => {
  eq(fails(html(GOOD_HEAD, '<h1>x</h1><img src="a.png" title="a > b" alt="fine">')), '');
  eq(fails(html(GOOD_HEAD.replace('more than fifty characters.', 'more than fifty characters -> really.'), '<h1>x</h1>')), '');
});

test('parse: robots "none" also means noindex; "index, follow" and other bots do not', async () => {
  eq(fails(html(GOOD_HEAD + '<meta name="robots" content="none">', '<h1>x</h1>')), 'index');
  eq(fails(html(GOOD_HEAD + '<meta name="ROBOTS" content="NOINDEX">', '<h1>x</h1>')), 'index');
  eq(fails(html(GOOD_HEAD + '<meta name="robots" content="index, follow, max-snippet:-1">', '<h1>x</h1>')), '');
});

test('parse: empty, huge and broken input never throws', async () => {
  for (const h of ['', null, undefined, 42, '<', '<html', '<head><title>', '<<<<>>>>', '<meta '.repeat(20000), '<h1>'.repeat(50000), '<img '.repeat(50000) + '>']) {
    const t0 = Date.now();
    const pg = seo.checkPage(h, '/');
    assert(pg.checks.length === 10, 'ten checks');
    assert(Date.now() - t0 < 3000, 'fast enough: ' + (Date.now() - t0) + ' ms for ' + String(h).slice(0, 12));
  }
});

// ------------------------------------------------------------------ what may be scanned

test('targets: anything that is not http or https is refused', async () => {
  for (const u of ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'ftp://localhost/x', 'data:text/html,<h1>x</h1>', 'chrome://settings', 'about:blank', 'localhost:4830', '//localhost:4830', '', '   ', null, undefined, 42, {}, [], 'http://', 'http:///x', 'ws://localhost:4830']) {
    const r = await seo.scan({ baseUrl: u, paths: ['/'] });
    assert(r.ok === false && typeof r.error === 'string' && r.error && !r.pages, 'refused ' + JSON.stringify(u) + ': ' + JSON.stringify(r).slice(0, 120));
  }
  for (const p of [null, undefined, 'x', 42]) { const r = await seo.scan(p); assert(r && r.ok === false, 'bad payload ' + JSON.stringify(p)); }
});

test('targets: addresses outside this computer and the local network are refused without any request', async () => {
  if (arg('--impl')) return 'skipped for --impl (an implementation without the check would go to the network)';
  for (const u of ['http://example.invalid', 'https://example.com', 'http://8.8.8.8', 'http://localhost.example.invalid', 'http://127.0.0.1.example.invalid', 'http://user:pw@localhost:4830', 'http://172.32.0.1', 'http://192.169.1.1', 'http://[2001:db8::1]', 'http://134744072', 'http://localhost.']) { // 134744072 is 8.8.8.8 written as one number
    const t0 = Date.now();
    const r = await seo.scan({ baseUrl: u, paths: ['/'] });
    assert(r.ok === false && /local network|not valid/.test(r.error), 'refused ' + u + ': ' + JSON.stringify(r).slice(0, 160));
    assert(Date.now() - t0 < 200, 'answered at once (no request): ' + u);
  }
  for (const u of ['http://localhost:4830', 'http://127.0.0.1:4830', 'http://[::1]:4830', 'http://LOCALHOST:4830/some/path?x=1']) eq(seo.parseBase(u).ok, true, u);
  for (const u of ['http://10.1.2.3', 'http://192.168.1.20:3000', 'http://172.16.0.1', 'http://172.31.255.255', 'http://app.localhost:3000']) eq(seo.parseBase(u).ok, true, u);
  return undefined;
});

test('paths: only site paths are read; duplicates once; 30 at most', async () => {
  const before = await hits();
  const r = await seo.scan({ baseUrl: O(1), paths: ['/seo/good', '/seo/good', 'seo/good2', '//127.0.0.1:4831/seo/good2', 'http://127.0.0.1:4831/seo/good2', '\\\\evil\\x', null, 7, {}] });
  assert(r.ok, r.error);
  eq(r.pages.map((p) => p.path).join(','), '/seo/good');
  const after = await hits();
  eq((after['127.0.0.1:4831/seo/good2'] || 0) - (before['127.0.0.1:4831/seo/good2'] || 0), 0, 'the other host was never asked');
  const many = await seo.scan({ baseUrl: O(1), paths: Array.from({ length: 45 }, (_, i) => '/seo/good?n=' + i) });
  eq(many.pages.length, 30, 'page cap');
  const none = await seo.scan({ baseUrl: O(1), paths: ['nope', 5] });
  assert(none.ok === false && /No pages/.test(none.error), 'nothing usable: ' + JSON.stringify(none));
  const dflt = await seo.scan({ baseUrl: O(1) });
  assert(dflt.ok && dflt.pages[0].path === '/', 'no paths means the start page');
});

// ------------------------------------------------------------------ answers that are not pages

test('non-pages: JSON, images, 404 and 500 are listed as failed, in the order asked', async () => {
  const r = await seo.scan({ baseUrl: O(1), paths: ['/seo/json', '/seo/good', '/seo/image', '/seo/404', '/seo/500', '/seo/notype'] });
  assert(r.ok, r.error);
  eq(r.pages.map((p) => p.path).join(','), '/seo/good,/seo/notype', 'a page without a content type is read as a page');
  eq(JSON.stringify(r.failed), JSON.stringify([{ path: '/seo/json', msg: 'is not a web page' }, { path: '/seo/image', msg: 'is not a web page' }, { path: '/seo/404', msg: 'answered 404' }, { path: '/seo/500', msg: 'answered 500' }]));
  const none = await seo.scan({ baseUrl: O(1), paths: ['/seo/404', '/seo/json'] });
  assert(none.ok === false && none.error === 'No page could be read (/seo/404 answered 404).', JSON.stringify(none));
});

test('nothing listens: a clear answer, quickly', async () => {
  const t0 = Date.now();
  const r = await seo.scan({ baseUrl: 'http://localhost:4839', paths: ['/'] });
  assert(r.ok === false && r.error === 'No page could be read (/ could not be reached).', JSON.stringify(r));
  assert(Date.now() - t0 < 4000, 'took ' + (Date.now() - t0) + ' ms');
});

test('redirects: followed inside the site, never to another address, loops end', async () => {
  const before = await hits();
  const r = await seo.scan({ baseUrl: O(1), paths: ['/seo/redir', '/seo/redir-out', '/seo/redir-loop'] });
  assert(r.ok, r.error);
  eq(r.pages.map((p) => p.path + '=' + p.title).join(','), '/seo/redir=A perfectly fine page title');
  const f = Object.fromEntries(r.failed.map((x) => [x.path, x.msg]));
  eq(f['/seo/redir-out'], 'redirects to another website (http://127.0.0.1:4831)');
  eq(f['/seo/redir-loop'], 'redirects too many times');
  const after = await hits();
  eq((after['127.0.0.1:4831/seo/good2'] || 0) - (before['127.0.0.1:4831/seo/good2'] || 0), 0, 'the other address was not requested');
});

test('huge page (6 MB): read up to 3 MB, checked, and marked as cut', async () => {
  const t0 = Date.now();
  const r = await seo.scan({ baseUrl: O(1), paths: ['/seo/huge'] });
  assert(r.ok, r.error);
  eq(failing(r.pages[0]), '', 'the second h1 lies beyond what is read');
  eq(r.pages[0].truncated, true);
  assert(Date.now() - t0 < 6000, 'took ' + (Date.now() - t0) + ' ms');
});

test('endless page: reading stops at 3 MB instead of waiting for the timeout', async () => {
  const m0 = process.memoryUsage().rss;
  const t0 = Date.now();
  const r = await seo.scan({ baseUrl: O(1), paths: ['/seo/endless'] });
  const ms = Date.now() - t0;
  assert(r.ok && r.pages[0].truncated === true && failing(r.pages[0]) === '', JSON.stringify(r).slice(0, 300));
  assert(ms < 7000, 'did not wait for the 8 s timeout: ' + ms + ' ms');
  assert(process.memoryUsage().rss - m0 < 80 * 1024 * 1024, 'memory stayed flat');
});

test('timeout: a page that never answers fails after 8 s, the others are still checked', async () => {
  const t0 = Date.now();
  const r = await seo.scan({ baseUrl: O(1), paths: ['/seo/hang', '/seo/good'] });
  const ms = Date.now() - t0;
  assert(r.ok && r.pages.length === 1, JSON.stringify(r).slice(0, 200));
  eq(JSON.stringify(r.failed), JSON.stringify([{ path: '/seo/hang', msg: 'took too long to answer' }]));
  assert(ms >= 7500 && ms < 11000, 'about 8 s: ' + ms);
});

// ------------------------------------------------------------------ robots.txt and sitemap.xml

test('site: robots.txt and sitemap.xml in every variation', async () => {
  const site = async (v) => { const r = await seo.scan({ baseUrl: O(v), paths: ['/seo/good'] }); assert(r.ok, 'variant ' + v + ': ' + r.error); return Object.fromEntries(r.site.map((s) => [s.id, (s.ok ? 'ok' : 'FAIL') + (s.detail ? ' ' + s.detail : '')])); };
  let s = await site(0);
  eq(s.robots, 'FAIL not found'); eq(s.sitemap, 'FAIL not found');
  s = await site(1);
  eq(s.robots, 'ok'); eq(s.sitemap, 'ok');
  s = await site(2); // the app answers every address with an HTML page
  eq(s.robots, 'FAIL does not look like a robots file'); eq(s.sitemap, 'FAIL does not look like a sitemap');
  s = await site(3);
  eq(s.sitemap, 'ok', 'a sitemap index counts');
  eq(s.robots, 'FAIL tells search engines to stay away from every page (Disallow: /)');
  s = await site(4);
  eq(s.robots, 'FAIL answered 500'); eq(s.sitemap, 'FAIL answered 500');
});

test('site: robots.txt and sitemap.xml that never answer', async () => {
  const t0 = Date.now();
  const r = await seo.scan({ baseUrl: O(5), paths: ['/seo/good'] });
  assert(r.ok, r.error);
  const s = Object.fromEntries(r.site.map((x) => [x.id, (x.ok ? 'ok' : 'FAIL') + ' ' + x.detail]));
  eq(s.robots, 'FAIL took too long to answer'); eq(s.sitemap, 'FAIL took too long to answer');
  assert(Date.now() - t0 < 11000, 'both waited for together: ' + (Date.now() - t0));
});

test('site: robots rules that block everything, and ones that do not', async () => {
  if (!seo.robotsBlocksAll) return 'skipped (not exported)';
  const yes = ['User-agent: *\nDisallow: /', 'user-agent:*\r\ndisallow:/\r\n', '# c\nUser-agent: Googlebot\nUser-agent: *\nDisallow: / # all', 'User-agent: a\nDisallow:\n\nUser-agent: *\nDisallow: /\n'];
  const no = ['User-agent: *\nDisallow:', 'User-agent: *\nDisallow: /admin', 'User-agent: *\nAllow: /\nDisallow: /', 'User-agent: BadBot\nDisallow: /', 'User-agent: *\nDisallow: /private/\nSitemap: http://x/sitemap.xml', '', 'Disallow: /'];
  for (const t of yes) eq(seo.robotsBlocksAll(t), true, JSON.stringify(t));
  for (const t of no) eq(seo.robotsBlocksAll(t), false, JSON.stringify(t));
  return undefined;
});

// ------------------------------------------------------------------ score

test('score: passed / total, rounded, over the site checks and every page check', async () => {
  const count = (r) => { const all = [...r.site, ...r.pages.flatMap((p) => p.checks)]; return [all.filter((c) => c.ok).length, all.length]; };
  const check = (r, passed, total, score) => {
    const [p, t] = count(r);
    eq(r.passed, passed, 'passed'); eq(r.total, total, 'total'); eq(p, passed, 'counted passed'); eq(t, total, 'counted total');
    eq(r.score, score, 'score'); eq(r.score, Math.round((passed / total) * 100), 'formula');
  };
  check(await seo.scan({ baseUrl: O(1), paths: ['/seo/good'] }), 12, 12, 100);            // 2 site + 10 page
  check(await seo.scan({ baseUrl: O(0), paths: ['/seo/good'] }), 10, 12, 83);             // no robots, no sitemap
  check(await seo.scan({ baseUrl: O(1), paths: ['/seo/good', '/seo/good2'] }), 23, 23, 100); // + "own title" check
  const dup = await seo.scan({ baseUrl: O(1), paths: ['/seo/dup1', '/seo/dup2'] });
  check(dup, 22, 23, 96);
  eq(dup.site.find((s) => s.id === 'unique-title').detail, 'same title on /seo/dup1, /seo/dup2');
  // 3 pages, each fails one check (27 of 30); robots and sitemap are missing; desc-missing and h1-none share a title: 0 of 3 site checks
  check(await seo.scan({ baseUrl: O(0), paths: ['/seo/title-missing', '/seo/desc-missing', '/seo/h1-none'] }), 27, 33, 82);
  // a page without a title is not "the same title" as another page without one
  const two = await seo.scan({ baseUrl: O(1), paths: ['/seo/title-missing', '/seo/title-empty'] });
  eq(two.site.find((s) => s.id === 'unique-title').ok, true, 'missing titles are not duplicates');
  check(two, 21, 23, 91);
  // pages that could not be read do not count, they are listed
  const mixed = await seo.scan({ baseUrl: O(1), paths: ['/seo/good', '/seo/404'] });
  check(mixed, 12, 12, 100);
  eq(mixed.failed.length, 1);
  const bad = seo.checkPage('<p>nothing</p>', '/');
  eq(bad.checks.filter((c) => c.ok).map((c) => c.id).join(','), 'alt,index', 'an empty page passes only the checks that have nothing to object to');
});

test('many at once: 30 pages and 3 scans in parallel give the same answers', async () => {
  const paths = Object.keys(CASES).map((k) => '/seo/' + k);
  const [a, b, c] = await Promise.all([seo.scan({ baseUrl: O(1), paths }), seo.scan({ baseUrl: O(1), paths }), seo.scan({ baseUrl: O(1), paths })]);
  assert(a.ok && b.ok && c.ok, 'all ok');
  eq(a.pages.length, paths.length);
  eq(JSON.stringify(a.pages), JSON.stringify(b.pages)); eq(JSON.stringify(a.pages), JSON.stringify(c.pages));
  eq(a.pages.map((p) => p.path).join(), paths.join(), 'order kept');
  for (const p of a.pages) eq(failing(p), CASES[p.path.slice(5)], p.path);
});

// ------------------------------------------------------------------ run

const child = spawn(process.execPath, ['server.cjs'], { cwd: craftDir, env: { ...process.env, PORT: String(BASE) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let up = false, childLog = '';
child.stdout.on('data', (d) => { childLog += d; if (/craft ready/.test(childLog)) up = true; });
child.stderr.on('data', (d) => { childLog += d; });
for (let i = 0; i < 80 && !up; i++) await sleep(100);
let passed = 0, failed = 0, skipped = 0;
if (!up) { failed++; console.log('FAIL crafted server did not start [' + childLog.slice(0, 300) + ']'); }
else {
  for (const t of tests) {
    if (only && !t.name.toLowerCase().includes(only)) continue;
    const t0 = Date.now();
    try {
      const note = await t.fn();
      if (typeof note === 'string') { skipped++; console.log('SKIP ' + t.name + ' [' + note + ']'); } else { passed++; console.log('PASS ' + t.name + ' (' + (Date.now() - t0) + ' ms)'); }
    } catch (e) { failed++; console.log('FAIL ' + t.name + ' [' + String(e && e.message).slice(0, 600) + ']'); }
  }
}
child.kill();
await new Promise((r) => { child.once('exit', r); setTimeout(r, 3000); });
console.log(`SUMMARY ${passed}/${passed + failed} passed, ${failed} failed` + (skipped ? `, ${skipped} skipped` : ''));
process.exit(failed ? 1 : 0);
