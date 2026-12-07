'use strict';
// Headless tests for electron/services/sitecheck.cjs. Run through tools\tests\unit\sitecheck.bat.
// Parts (SITECHECK_PART): site | repeat | fixtures | control. Every part exits by itself within 50 s.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..', '..', '..');
const PART = (process.env.SITECHECK_PART || 'site').toLowerCase();
const LOG = process.env.SITECHECK_LOG || path.join(__dirname, 'sitecheck.log');
const FIX = path.join(__dirname, 'fixtures-site');
const T0 = Date.now();

app.setPath('userData', path.join(os.tmpdir(), 'zot-studio-sitecheck-test', PART));
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.on('window-all-closed', () => { /* the test decides when to exit */ });

function log(line) {
  try { fs.appendFileSync(LOG, line + '\n'); } catch { /* ignore */ }
  try { console.log(line); } catch { /* ignore */ }
}
let passed = 0;
let failedN = 0;
function check(name, cond, details) {
  if (cond) { passed++; log('PASS ' + name); } else { failedN++; log('FAIL ' + name + ' [' + String(details === undefined ? '' : details).slice(0, 600) + ']'); }
}
let exiting = false;
function finishAll(extra) {
  if (exiting) return;
  exiting = true;
  if (extra) log(extra);
  log(`SUMMARY ${passed}/${passed + failedN} passed (part ${PART}, ${((Date.now() - T0) / 1000).toFixed(1)} s)`);
  app.exit(failedN ? 1 : 0);
}
// Hard stop: a test run never stays behind.
setTimeout(() => { failedN++; finishAll('FAIL watchdog [the part did not finish within 47 s]'); }, 47000);
process.on('uncaughtException', (e) => { failedN++; log('FAIL uncaught [' + (e && e.stack || e) + ']'); });
process.on('unhandledRejection', (e) => { failedN++; log('FAIL unhandled rejection [' + (e && e.stack || e) + ']'); });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const WIDTHS = [360, 393, 430, 768, 1024, 1440];
const SITE_PATHS = ['/', '/services', '/team', '/emergency', '/contact'];

// ---------- watching windows: none may ever be visible or focused ----------
const seenWindows = new Set();
let visibleSeen = 0;
let focusedSeen = 0;
let maxWindows = 0;
function watchWindows() {
  app.on('browser-window-created', (_e, w) => {
    seenWindows.add(w.id);
    w.on('show', () => { visibleSeen++; });
    w.on('focus', () => { focusedSeen++; });
  });
  setInterval(() => {
    const all = BrowserWindow.getAllWindows();
    if (all.length > maxWindows) maxWindows = all.length;
    for (const w of all) {
      try { if (w.isVisible()) visibleSeen++; if (w.isFocused()) focusedSeen++; } catch { /* destroyed */ }
    }
  }, 40);
}

// ---------- servers ----------
function listen(handler) {
  return new Promise((resolve, reject) => {
    const hits = [];
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent(String(req.url).split('?')[0]);
      hits.push(p);
      try { handler(req, res, p); } catch (e) { try { res.writeHead(500); res.end(String(e)); } catch { /* sent */ } }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, origin: 'http://127.0.0.1:' + port, hits, count: (p) => hits.filter(h => h === p).length });
    });
  });
}
const html = (res, body, status = 200) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(body); };

async function fakeSiteServer(variant) {
  const { fakeSiteHtml, SITE_PAGES } = await import(pathToFileURL(path.join(ROOT, 'src', 'mockup', 'fakeSite.js')).href);
  const pages = new Map();
  for (const pg of SITE_PAGES) {
    // The demo site navigates with data-route + href="#": turn those into real links so crawling works.
    const body = fakeSiteHtml({ variant, page: pg.route }).replace(/data-route="([^"]*)" href="#"/g, (_m, r) => `href="${r || '/'}"`);
    pages.set(pg.route || '/', body);
  }
  return listen((req, res, p) => {
    const key = p.length > 1 ? p.replace(/\/+$/, '') : p;
    if (pages.has(key)) return html(res, pages.get(key));
    html(res, '<!doctype html><title>Not found</title><h1>Not found</h1>', 404);
  });
}

function bigPage() {
  const rows = [];
  for (let i = 0; i < 4000; i++) {
    rows.push(`<div class="row"><a href="/inline">Item ${i}</a><span>Detail ${i}</span><small>note</small><em>x</em></div>`);
  }
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Big page</title>' +
    '<style>body{font:16px system-ui;margin:20px}.row{display:flex;gap:8px}small{font-size:10px}</style></head><body><h1>Big page</h1>' + rows.join('') + '</body></html>';
}

async function fixtureServers() {
  const other = await listen((req, res) => html(res, '<!doctype html><title>Other website</title><h1>Other</h1><a href="/deeper">deeper</a>'));
  const read = (name) => fs.readFileSync(path.join(FIX, name), 'utf8').replace(/__OTHER__/g, other.origin);
  const simple = (title) => read('simple.html').replace(/__TITLE__/g, title);
  const big = bigPage();
  const hanging = new Set();
  const main = await listen((req, res, p) => {
    const key = p.length > 1 ? p.replace(/\/+$/, '') : p;
    switch (key) {
      case '/': return html(res, read('index.html'));
      case '/alert': return html(res, read('alert.html'));
      case '/clickloop': return html(res, read('clickloop.html'));
      case '/hang': return html(res, read('hang.html'));
      case '/carousel': return html(res, read('carousel.html'));
      case '/inline': return html(res, read('inline.html'));
      case '/jsaway': return html(res, read('jsaway.html'));
      case '/big': return html(res, big);
      case '/slow': return void setTimeout(() => html(res, simple('Slow page')), 2000);
      case '/from-sitemap': return html(res, simple('From the sitemap'));
      case '/only-from-hang': return html(res, simple('Only from hang'));
      case '/popup-same': return html(res, simple('Popup'));
      case '/never.png': hanging.add(res); return; // never answers
      case '/away': res.writeHead(302, { location: other.origin + '/landed' }); return res.end();
      case '/download':
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="report.bin"' });
        return res.end(Buffer.alloc(2048, 1));
      case '/sitemap.xml':
        res.writeHead(200, { 'content-type': 'application/xml' });
        return res.end('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          `<url><loc>${main.origin}/inline</loc></url><url><loc>${main.origin}/from-sitemap/</loc></url>` +
          `<url><loc>${other.origin}/from-other-sitemap</loc></url><url><loc>${main.origin}/files/brochure.pdf</loc></url>` +
          `<url><loc>${main.origin}/api/list</loc></url></urlset>`);
      default: return html(res, '<!doctype html><title>Not found</title><h1>Not found</h1>', 404);
    }
  });
  return { main, other };
}

async function freePort() {
  const s = await listen((req, res) => res.end('x'));
  await new Promise(r => s.server.close(r));
  return s.port;
}

const errors = (r) => r.issues.filter(i => i.sev === 'error');
const find = (r, p, type, pred) => r.issues.find(i => i.path === p && i.type === type && (!pred || pred(i)));
const brief = (r) => JSON.stringify({ ok: r.ok, error: r.error, cancelled: r.cancelled, pages: r.pages.map(p => p.path), failed: r.failed, issues: r.issues.length, ms: r.ms });
const line = (i) => `${i.path} -> ${i.label} ${i.msg} (at ${i.widths.join(', ')} px) [${i.sel}]`;

// ---------- part: site (the demo site before and after the fix) ----------
async function partSite(sc) {
  const before = await fakeSiteServer('before');
  const after = await fakeSiteServer('after');
  const events = [];
  const rb = await sc.scan({ id: 'before', baseUrl: before.origin, widths: WIDTHS }, { onProgress: (e) => events.push(e) });
  log(`INFO before scan: ${rb.ms} ms, ${rb.pages.length} pages x ${rb.widths.length} widths, ${rb.issues.length} issues`);
  for (const i of rb.issues) log('INFO   ' + i.sev + ' ' + line(i));

  check('before: scan completes', rb.ok === true && rb.cancelled === false && !rb.error, brief(rb));
  check('before: result shape', Array.isArray(rb.issues) && Array.isArray(rb.pages) && Array.isArray(rb.failed) && typeof rb.ms === 'number' && rb.pagesTruncated === false && JSON.stringify(rb.widths) === JSON.stringify(WIDTHS), brief(rb));
  check('before: pages are the 5 pages exactly once, in order', JSON.stringify(rb.pages.map(p => p.path)) === JSON.stringify(SITE_PATHS), JSON.stringify(rb.pages));
  check('before: nothing failed', rb.failed.length === 0, JSON.stringify(rb.failed));
  check('before: every page was requested exactly once', SITE_PATHS.every(p => before.count(p) === 1), JSON.stringify(before.hits));
  check('before: pages have title and status', rb.pages.every(p => p.status === 200 && /Maple Street Dental/.test(p.title)) && /^Team/.test((rb.pages[2] || {}).title || ''), JSON.stringify(rb.pages));

  const o1 = find(rb, '/', 'overflow');
  const o2 = find(rb, '/services', 'overflow');
  check('before: overflow on /', !!o1 && o1.sev === 'error' && o1.widths.includes(360), JSON.stringify(o1));
  check('before: overflow on /services', !!o2 && o2.sev === 'error' && o2.widths.includes(360), JSON.stringify(o2));
  check('before: overflow names the services grid', !!o1 && /services/.test(o1.label + o1.sel) && /wider than the screen/.test(o1.msg), JSON.stringify(o1));
  const btn = find(rb, '/team', 'overflow', i => /^Button/.test(i.label));
  // Measured: the button itself is narrower than 360px but its right edge is 18px past the screen, so the
  // audit words it as sticking out (the mockup's audit uses the same rule: 'is Npx wide' only when wider than the screen).
  check('before: too-wide button on /team at 360', !!btn && btn.sev === 'error' && btn.widths.includes(360) && /free first consultation/.test(btn.label) && /a:nth-of-type\(1\)$/.test(btn.sitePath), JSON.stringify(btn));
  check('before: the button sticks out past the 360 screen only', !!btn && btn.amount > 0 && /sticks out \d+px past the right edge|is \d+px wide on a \d+px screen/.test(btn.msg) && JSON.stringify(btn.widths) === '[360]', JSON.stringify(btn));
  const brk = rb.issues.filter(i => i.type === 'break');
  check('before: heading breaks mid-word', brk.length > 0 && brk.every(i => i.sev === 'error' && /^Heading/.test(i.label) && SITE_PATHS.includes(i.path)) && brk.some(i => i.widths.includes(360)), JSON.stringify(brk.map(line)));
  const brkL = find(rb, '/services', 'break', i => /interdisciplinary/.test(i.label));
  check('before: the long heading breaks on /services at 360', !!brkL && brkL.widths.includes(360), JSON.stringify(brkL));
  const taps = rb.issues.filter(i => i.type === 'tap');
  check('before: small tap targets', taps.length > 0 && taps.some(i => i.widths.includes(360)) && taps.every(i => i.sev === 'warn' && /too small to tap/.test(i.msg)), JSON.stringify(taps.map(line)));
  check('before: tap targets only at touch widths', taps.every(i => i.widths.every(w => w <= 1023)), JSON.stringify(taps.map(i => i.widths)));
  check('before: tap target on /team has the right path', !!find(rb, '/team', 'tap', i => i.widths.includes(360)), JSON.stringify(taps.filter(i => i.path === '/team').map(line)));
  const small = rb.issues.filter(i => i.type === 'small');
  check('before: 11px text', small.length > 0 && small.some(i => /is 11px/.test(i.msg) && i.widths.includes(360)), JSON.stringify(small.map(line)));
  check('before: 11px text is reported on every page', SITE_PATHS.every(p => !!find(rb, p, 'small', i => /is 11px/.test(i.msg))), JSON.stringify(small.map(i => i.path)));
  const zoom = find(rb, '/contact', 'zoom');
  check('before: iPhone zoom field on /contact', !!zoom && zoom.widths.includes(360) && /^Field/.test(zoom.label) && /14px/.test(zoom.msg), JSON.stringify(zoom));
  check('before: zoom fields only on /contact', rb.issues.filter(i => i.type === 'zoom').every(i => i.path === '/contact'), '');

  check('before: issue fields', rb.issues.every(i => i.id === i.path + '|' + i.type + '|' + i.label && i.route === i.path && typeof i.title === 'string' && i.title
    && /^body/.test(i.sitePath) && i.sel && i.msg && typeof i.amount === 'number' && i.count >= 1 && i.widths.length > 0 && i.widths.includes(i.worstW)
    && i.widths.every(w => WIDTHS.includes(w)) && new Set(i.widths).size === i.widths.length), JSON.stringify(rb.issues.find(i => !/^body/.test(i.sitePath))));
  check('before: issue ids are unique', new Set(rb.issues.map(i => i.id)).size === rb.issues.length, '');
  let sorted = true;
  for (let k = 1; k < rb.issues.length; k++) {
    const a = rb.issues[k - 1], b = rb.issues[k];
    const pa = SITE_PATHS.indexOf(a.path), pb = SITE_PATHS.indexOf(b.path);
    if (pa > pb || (pa === pb && a.sev !== 'error' && b.sev === 'error')) sorted = false;
  }
  check('before: sorted by page order, errors first', sorted, rb.issues.map(i => i.path + ':' + i.sev).join(' '));
  let mono = events.length > 0;
  for (let k = 1; k < events.length; k++) if (events[k].done < events[k - 1].done) mono = false;
  const last = events[events.length - 1] || {};
  check('before: progress events', mono && events.every(e => e.id === 'before' && e.total > 0 && e.done <= e.total && typeof e.path === 'string') && last.done === last.total && last.total === 30, JSON.stringify(events.slice(-3)));
  check('before: scan took under 15 s', rb.ms < 15000, rb.ms);

  const ra = await sc.scan({ id: 'after', baseUrl: after.origin + '/', widths: WIDTHS });
  log(`INFO after scan: ${ra.ms} ms, ${ra.issues.length} issues (${errors(ra).length} errors)`);
  for (const i of ra.issues) log('INFO   ' + i.sev + ' ' + line(i));
  check('after: scan completes', ra.ok === true && !ra.cancelled && ra.failed.length === 0, brief(ra));
  check('after: zero issues with sev error', errors(ra).length === 0, JSON.stringify(errors(ra).map(line)));
  check('after: pages are the 5 pages exactly once', JSON.stringify(ra.pages.map(p => p.path)) === JSON.stringify(SITE_PATHS), JSON.stringify(ra.pages));
  check('after: no overflow, break, zoom or 11px text', ra.issues.every(i => !['overflow', 'break', 'zoom', 'small'].includes(i.type)), JSON.stringify(ra.issues.map(line)));

  // A start path and a page limit.
  const rl = await sc.scan({ id: 'limit', baseUrl: before.origin, widths: [360], maxPages: 2, startPath: '/team/' });
  check('limit: maxPages cuts the list and says so', rl.ok && rl.pages.length === 2 && rl.pagesTruncated === true && rl.pages[0].path === '/team', brief(rl));
  check('site: the window is reused, never more than one', maxWindows === 1, maxWindows);
}

// ---------- part: repeat (same input, same output) ----------
async function partRepeat(sc) {
  const before = await fakeSiteServer('before');
  const runs = [];
  for (let k = 0; k < 5; k++) {
    const r = await sc.scan({ id: 'rep', baseUrl: before.origin, widths: WIDTHS });
    runs.push(r);
    log(`INFO repeat ${k + 1}: ${r.ms} ms, ${r.pages.length} pages x ${r.widths.length} widths, ${r.issues.length} issues`);
  }
  const sig = (r) => JSON.stringify(r.issues.map(i => i.id));
  const full = (r) => JSON.stringify(r.issues.map(i => [i.id, i.widths, i.worstW, i.msg, i.count, i.sitePath]));
  check('repeat: 5 scans all complete', runs.every(r => r.ok && !r.cancelled && r.pages.length === 5 && r.failed.length === 0), runs.map(brief).join(' '));
  check('repeat: identical issue ids each time', runs.every(r => sig(r) === sig(runs[0])) && runs[0].issues.length > 0, runs.map(r => r.issues.length).join(','));
  check('repeat: identical widths and messages each time', runs.every(r => full(r) === full(runs[0])), '');
  check('repeat: every scan under 15 s', runs.every(r => r.ms < 15000), runs.map(r => r.ms).join(','));
  check('repeat: every page requested exactly 5 times', SITE_PATHS.every(p => before.count(p) === 5), JSON.stringify(SITE_PATHS.map(p => before.count(p))));
  check('repeat: one window, reused', seenWindows.size === 1 && maxWindows === 1, `${seenWindows.size} created, max ${maxWindows}`);
  log('INFO repeat times ms: ' + runs.map(r => r.ms).join(', ') + ' (5 pages x 6 widths)');

  // Parked window goes away when idle.
  sc.setIdleMs(300);
  const r = await sc.scan({ id: 'idle', baseUrl: before.origin, widths: [360], maxPages: 1 });
  const had = BrowserWindow.getAllWindows().length;
  await sleep(900);
  check('idle: the hidden window is destroyed when idle', r.ok && had === 1 && BrowserWindow.getAllWindows().length === 0 && sc.windowCount() === 0, `${had} -> ${BrowserWindow.getAllWindows().length}`);
  sc.setIdleMs(60000);
}

// ---------- part: fixtures (hostile and awkward pages) ----------
async function partFixtures(sc) {
  const { main, other } = await fixtureServers();
  const seen = new Map(); // path -> time of the first progress event
  const r = await sc.scan({ id: 'fx', baseUrl: main.origin, widths: [360, 768, 1280] }, { onProgress: (e) => { if (!seen.has(e.path)) seen.set(e.path, Date.now()); } });
  log(`INFO fixtures scan: ${r.ms} ms, pages ${r.pages.map(p => p.path).join(' ')}`);
  for (const f of r.failed) log('INFO   failed ' + f.path + ': ' + f.msg);
  for (const i of r.issues.filter(x => x.path !== '/big')) log('INFO   ' + i.sev + ' ' + line(i));
  const page = (p) => r.pages.find(x => x.path === p);
  const fail = (p) => r.failed.find(x => x.path === p);
  const count = (p) => r.pages.filter(x => x.path === p).length;

  check('fixtures: the scan still completes', r.ok === true && r.cancelled === false, brief(r));
  check('fixtures: 404 page is in failed', !!fail('/missing') && /404/.test(fail('/missing').msg) && !page('/missing'), JSON.stringify(r.failed));
  check('fixtures: other-origin redirect is not followed', !!fail('/away') && /another website/.test(fail('/away').msg) && other.hits.length === 0, JSON.stringify([fail('/away'), other.hits]));
  check('fixtures: script that leaves the site is blocked', !!page('/jsaway') && other.count('/js-redirect') === 0, JSON.stringify(other.hits));
  check('fixtures: no popup reached any server', other.hits.length === 0 && main.count('/popup-same') === 0, JSON.stringify(other.hits));
  check('fixtures: alert page is checked, dialogs silenced before page scripts', !!page('/alert') && /quiet/.test(page('/alert').title), JSON.stringify(page('/alert')));
  check('fixtures: click-loop page does not matter', !!page('/clickloop') && !r.issues.some(i => i.path === '/clickloop'), JSON.stringify(r.issues.filter(i => i.path === '/clickloop').map(line)));
  const order = [...seen.keys()];
  const hangAt = seen.get('/hang');
  const nextAt = seen.get(order[order.indexOf('/hang') + 1]);
  const hangMs = nextAt - hangAt;
  log('INFO hanging page gave up after ' + hangMs + ' ms');
  check('fixtures: hanging page times out in under 20 s and the scan continues', !!fail('/hang') && /did not finish loading/.test(fail('/hang').msg) && hangMs > 14000 && hangMs < 20000 && order.indexOf('/hang') < order.length - 1, hangMs + ' ' + JSON.stringify(fail('/hang')));
  check('fixtures: pages after the hanging page are checked', !!page('/carousel') && !!page('/inline') && !!page('/slow'), JSON.stringify(r.pages.map(p => p.path)));
  check('fixtures: carousel is not reported as overflow', !!page('/carousel') && !r.issues.some(i => i.path === '/carousel' && i.type === 'overflow'), JSON.stringify(r.issues.filter(i => i.path === '/carousel').map(line)));
  check('fixtures: carousel page has no problems at all', !r.issues.some(i => i.path === '/carousel'), JSON.stringify(r.issues.filter(i => i.path === '/carousel').map(line)));
  const inl = r.issues.filter(i => i.path === '/inline');
  check('fixtures: inline text links are not tap targets', !!page('/inline') && !inl.some(i => /inline link/i.test(i.label)), JSON.stringify(inl.map(line)));
  check('fixtures: standalone link and small button are still reported', inl.some(i => i.type === 'tap' && /Standalone tiny link/.test(i.label)) && inl.some(i => i.type === 'tap' && /Tiny close button/.test(i.label)), JSON.stringify(inl.map(line)));
  check('fixtures: hidden menus, skip link and display:none are ignored', !inl.some(i => /menu|Skip|Gone|gonefield/i.test(i.label)) && inl.length === 2, JSON.stringify(inl.map(line)));
  const big = page('/big');
  check('fixtures: 20 000 element page finishes in under 2 s with partial flag', !!big && big.partial === true && big.auditMs < 2000, JSON.stringify(big));
  check('fixtures: big page still reports problems', r.issues.some(i => i.path === '/big' && i.type === 'small') && r.issues.filter(i => i.path === '/big').length <= 500, r.issues.filter(i => i.path === '/big').length);
  log('INFO big page: audit ' + (big && big.auditMs) + ' ms, ' + r.issues.filter(i => i.path === '/big').length + ' issues');
  check('fixtures: download link is blocked and reported', !!fail('/download') && /download/.test(fail('/download').msg) && !page('/download'), JSON.stringify(fail('/download')));
  check('fixtures: slow page (2 s) is checked', !!page('/slow') && page('/slow').title === 'Slow page', JSON.stringify(page('/slow')));
  check('fixtures: files, api, _next, assets, mailto are skipped', ['/files/report.pdf', '/files/archive.zip', '/api/users', '/_next/static/chunk.js', '/assets/logo', '/api/list', '/files/brochure.pdf'].every(p => main.count(p) === 0), JSON.stringify(main.hits));
  check('fixtures: /inline and /inline/ and /inline?x=1 are one page', count('/inline') === 1 && main.hits.filter(h => h.replace(/\/$/, '') === '/inline').length === 1, JSON.stringify(main.hits.filter(h => /inline/.test(h))));
  check('fixtures: sitemap page is added after the crawled pages', !!page('/from-sitemap') && r.pages[r.pages.length - 1].path === '/from-sitemap' && main.count('/sitemap.xml') === 1, JSON.stringify(r.pages.map(p => p.path)));
  check('fixtures: every path appears once', new Set(r.pages.map(p => p.path)).size === r.pages.length && new Set(r.failed.map(p => p.path)).size === r.failed.length && !r.pages.some(p => fail(p.path)), '');
  check('fixtures: start page is first and clean', r.pages[0].path === '/' && !r.issues.some(i => i.path === '/'), JSON.stringify(r.issues.filter(i => i.path === '/').map(line)));
  check('fixtures: failed list is exactly the four bad pages', JSON.stringify(r.failed.map(f => f.path).sort()) === JSON.stringify(['/away', '/download', '/hang', '/missing']), JSON.stringify(r.failed));
  check('fixtures: whole scan well inside the limit', r.ms < 40000, r.ms);
}

// ---------- part: control (cancel, queue, bad input, crash) ----------
async function partControl(sc) {
  const before = await fakeSiteServer('before');
  const base = before.origin;

  // Bad targets.
  const bad = async (name, baseUrl, extra) => {
    const t = Date.now();
    const r = await sc.scan({ id: 'bad', baseUrl, widths: [360], ...(extra || {}) });
    check(name, r.ok === false && typeof r.error === 'string' && r.error.length > 10 && r.issues.length === 0 && Date.now() - t < 500, JSON.stringify(r));
    return r;
  };
  const rf = await bad('reject: file:///C:/Windows/win.ini', 'file:///C:/Windows/win.ini');
  check('reject: the file error is clear', /http and https/.test(rf.error), rf.error);
  await bad('reject: javascript:alert(1)', 'javascript:alert(1)');
  await bad('reject: data: address', 'data:text/html,<h1>x</h1>');
  await bad('reject: about:blank', 'about:blank');
  await bad('reject: chrome://gpu', 'chrome://gpu');
  await bad('reject: empty address', '');
  await bad('reject: missing payload', undefined);
  await bad('reject: start path that leaves the site', base, { startPath: '//evil.example/x' });
  await bad('reject: no usable widths', base, { widths: ['x', 5, 99999] });
  const rn = await sc.scan(null);
  check('reject: scan(null) resolves with an error', rn && rn.ok === false && !!rn.error, JSON.stringify(rn));
  check('reject: no window was created for rejected targets', seenWindows.size === 0 && BrowserWindow.getAllWindows().length === 0, seenWindows.size);
  log('INFO rejected file: -> ' + rf.error);

  // Closed port.
  const port = await freePort();
  let t = Date.now();
  const rc = await sc.scan({ id: 'closed', baseUrl: 'http://127.0.0.1:' + port, widths: WIDTHS });
  const closedMs = Date.now() - t;
  log(`INFO closed port: ${closedMs} ms -> ${rc.error}`);
  check('closed port: clear error quickly', rc.ok === false && /connection refused|Nothing answers/.test(rc.error || '') && closedMs < 5000 && rc.failed.length === 1 && rc.pages.length === 0, closedMs + ' ' + JSON.stringify(rc));
  check('closed port: no window left behind', BrowserWindow.getAllWindows().length === 0, BrowserWindow.getAllWindows().length);

  // Cancel during a scan.
  let started = false;
  const pc = sc.scan({ id: 'c1', baseUrl: base, widths: WIDTHS }, { onProgress: (e) => { if (e.done >= 3) started = true; } });
  for (let k = 0; k < 200 && !started; k++) await sleep(25);
  t = Date.now();
  const cres = sc.cancel('c1');
  const rcan = await pc;
  const cancelMs = Date.now() - t;
  const leftNow = BrowserWindow.getAllWindows().length;
  log(`INFO cancel resolved after ${cancelMs} ms`);
  check('cancel: resolves with cancelled: true in under 1.5 s', started && cres.ok && cres.cancelled === true && rcan.cancelled === true && cancelMs < 1500, cancelMs + ' ' + brief(rcan));
  check('cancel: leaves no window behind', leftNow === 0 && sc.windowCount() === 0, leftNow);
  check('cancel: partial results stay well-formed', rcan.ok === true && Array.isArray(rcan.issues) && rcan.pages.length < 5, brief(rcan));
  check('cancel: unknown id is harmless', sc.cancel('nope').cancelled === false && sc.cancel().cancelled === false && sc.cancel('c1').cancelled === false, '');

  // Two scans with the same id: the first resolves cancelled.
  const p1 = sc.scan({ id: 'same', baseUrl: base, widths: WIDTHS });
  await sleep(350);
  t = Date.now();
  const p2 = sc.scan({ id: 'same', baseUrl: base, widths: [360, 1440] });
  const r1 = await p1;
  const firstMs = Date.now() - t;
  const r2 = await p2;
  check('same id: the first resolves cancelled, quickly', r1.cancelled === true && firstMs < 1500, firstMs + ' ' + brief(r1));
  check('same id: the second completes', r2.ok && !r2.cancelled && r2.pages.length === 5 && r2.issues.length > 0, brief(r2));

  // Three at once: two run, one waits, all finish.
  maxWindows = 0;
  const three = await Promise.all(['t1', 't2', 't3'].map(id => sc.scan({ id, baseUrl: base, widths: [360, 768, 1440] })));
  const ids = three.map(r => JSON.stringify(r.issues.map(i => [i.id, i.widths])));
  check('three at once: all finish', three.every(r => r.ok && !r.cancelled && r.pages.length === 5 && r.failed.length === 0), three.map(brief).join(' '));
  check('three at once: all give the same answer', ids[0] === ids[1] && ids[1] === ids[2] && three[0].issues.length > 0, three.map(r => r.issues.length).join(','));
  check('three at once: at most 2 windows', maxWindows >= 1 && maxWindows <= 2, maxWindows);
  log('INFO three at once: ' + three.map(r => r.ms + ' ms').join(', ') + ', max windows ' + maxWindows);

  // A queued scan can be cancelled before it starts.
  const q = ['q1', 'q2', 'q3'].map(id => sc.scan({ id, baseUrl: base, widths: [360] }));
  t = Date.now();
  sc.cancel('q3');
  const q3 = await q[2];
  check('queue: a waiting scan cancels at once', q3.cancelled === true && Date.now() - t < 200, brief(q3));
  const q12 = await Promise.all(q.slice(0, 2));
  check('queue: the running scans are not disturbed', q12.every(r => r.ok && !r.cancelled && r.pages.length === 5), q12.map(brief).join(' '));

  // The renderer crashes in the middle: the page is recorded and the scan goes on.
  let crashed = false;
  const pk = sc.scan({ id: 'crash', baseUrl: base, widths: WIDTHS }, { onProgress: (e) => {
    if (!crashed && e.path === '/team' && e.done >= 13) {
      crashed = true;
      for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.forcefullyCrashRenderer(); } catch { /* gone */ } }
    }
  } });
  const rk = await pk;
  log('INFO crash: failed ' + JSON.stringify(rk.failed) + ', pages ' + rk.pages.map(p => p.path).join(' '));
  check('crash: the scan continues after a renderer crash', crashed && rk.ok && !rk.cancelled && rk.failed.length === 1 && rk.failed[0].path === '/team' && /crashed/.test(rk.failed[0].msg)
    && JSON.stringify(rk.pages.map(p => p.path)) === JSON.stringify(['/', '/services', '/emergency', '/contact']), brief(rk));
  check('crash: later pages still report problems', !!find(rk, '/contact', 'zoom'), '');

  // IPC registration.
  const handlers = {};
  const emitted = [];
  sc.register((ch, fn) => { handlers[ch] = fn; }, { emit: (ch, p) => emitted.push([ch, p]), testing: true });
  check('register: site:scan and site:cancel', typeof handlers['site:scan'] === 'function' && typeof handlers['site:cancel'] === 'function' && Object.keys(handlers).length === 2, Object.keys(handlers).join(','));
  const ri = await handlers['site:scan']({ id: 'ipc', baseUrl: base, widths: [360, 1440], maxPages: 2 });
  check('register: scan through the handler emits site:progress', ri.ok && ri.pages.length === 2 && ri.pagesTruncated === true && emitted.length > 0 && emitted.every(e => e[0] === 'site:progress' && e[1].id === 'ipc'), brief(ri) + ' ' + emitted.length);
  check('register: result survives structured clone (IPC)', (() => { try { return JSON.stringify(structuredClone(ri)) === JSON.stringify(ri); } catch { return false; } })(), '');
  const pi = handlers['site:scan']({ id: 'ipc2', baseUrl: base, widths: WIDTHS });
  await sleep(300);
  const ci = await handlers['site:cancel']({ id: 'ipc2' });
  const ri2 = await pi;
  check('register: cancel through the handler', ci.ok && ri2.cancelled === true, JSON.stringify(ci) + brief(ri2));
  const cn = await handlers['site:cancel'](undefined);
  check('register: cancel without payload does not throw', cn && cn.ok === true, JSON.stringify(cn));

  // Everything is cleaned up on demand (app quit path).
  const pd = sc.scan({ id: 'd1', baseUrl: base, widths: WIDTHS });
  await sleep(250);
  sc.dispose();
  const rd = await pd;
  check('dispose: cancels scans and destroys every window', rd.cancelled === true && BrowserWindow.getAllWindows().length === 0 && sc.windowCount() === 0, brief(rd));
}

app.whenReady().then(async () => {
  log(`--- sitecheck tests, part ${PART}, ${new Date().toISOString()}, electron ${process.versions.electron}`);
  watchWindows();
  try {
    const sc = require(path.join(ROOT, 'electron', 'services', 'sitecheck.cjs'));
    check('exports', ['register', 'scan', 'cancel'].every(k => typeof sc[k] === 'function'), Object.keys(sc).join(','));
    if (PART === 'site') await partSite(sc);
    else if (PART === 'repeat') await partRepeat(sc);
    else if (PART === 'fixtures') await partFixtures(sc);
    else if (PART === 'control') await partControl(sc);
    else check('known part', false, PART);
    await sleep(100);
    check('no window was ever visible', visibleSeen === 0, visibleSeen);
    check('no window was ever focused', focusedSeen === 0, focusedSeen);
    sc.dispose();
    check('no window is left at the end', BrowserWindow.getAllWindows().length === 0, BrowserWindow.getAllWindows().length);
  } catch (e) {
    check('test run did not throw', false, e && e.stack || e);
  }
  finishAll();
});
