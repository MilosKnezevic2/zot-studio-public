// b3 D1: the page checker (site:scan) against crafted pages with KNOWN answers, common patterns that must not be
// reported, and a crawl with every kind of link. The crafted server is tools\tests\b3-fix\craft.cjs.
// Run: tools\tests\b3-bg.bat b3-d1-checker      Ports 4870-4876 (craft), 4880-4886 (second copy).
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false); // scans are started by the test, one at a time
  return B.step('boot', async () => {
    const p = window.__craft = await B.project('craft', 4870);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4870 });
    B.ok('crafted server started', r.ok && !!(await B.waitReady(p.id, 20000)), r);
    window.__O = 'http://localhost:4870';
    window.__scan = (o) => B.inv('site:scan', Object.assign({ id: 'b3-d', baseUrl: window.__O, widths: [360, 1280], maxPages: 80 }, o));
    window.__brief = (i) => `${i.path} | ${i.type} | ${i.sev} | ${i.label} | ${i.msg} | ${i.widths.join(',')}` + (i.count > 1 ? ` | x${i.count}` : '');
  });
})()
// ---
(async () => B.step('every rule, exact answers', async () => {
  const r = await window.__scan({ startPath: '/d/' });
  B.ok('scan finished', r.ok && !r.cancelled && !r.pagesTruncated, r.error);
  B.ok('all 15 pages were checked (the list and 14 cases)', r.pages.length === 15 && r.failed.length === 0, [r.pages.map(p => p.path), r.failed]);
  B.ok('widths reported back', r.widths.join() === '360,1280', r.widths);
  const WANT = [
    '/d/overflow | overflow | error | Block div.wide | is 500px wide on a 360px screen | 360',
    '/d/break | break | error | Heading “Internationalization of responsib…” | breaks in the middle of words (word-break: break-all) | 360',
    '/d/toobig | toobig | warn | Heading “Big launch sale ends on Friday ni…” | is too large here: 72px text wraps onto LINES lines | 360',
    '/d/tap | tap | warn | Button “Go” | is only 30×30px, too small to tap (needs 44×44) | 360',
    '/d/small | small | warn | Text “Tiny legal text nobody can read” | is 10px, too small to read (needs 12px) | 360,1280',
    '/d/zoom | zoom | warn | Field “Email” | uses 14px text: iPhone zooms the whole page when it is tapped (needs 16px) | 360',
    '/d/alt | alt | warn | Image img | has no alt text | 360,1280',
  ];
  const got = r.issues.map(window.__brief).map(s => s.replace(/wraps onto \d+ lines/, 'wraps onto LINES lines'));
  for (const w of WANT) B.ok('reported: ' + w.split(' | ').slice(0, 4).join(' · '), got.includes(w), got.filter(g => g.startsWith(w.split(' | ')[0] + ' |')));
  B.ok('nothing else is reported: the seven fixed pages and the list are clean', got.length === WANT.length, got.filter(g => !WANT.includes(g)));
  const by = Object.fromEntries(r.issues.map(i => [i.type, i]));
  B.ok('overflow: amount is the 140 px that stick out, worst width 360', by.overflow && by.overflow.amount === 140 && by.overflow.worstW === 360, by.overflow);
  B.ok('toobig: the line count is 5 or more', by.toobig && by.toobig.amount >= 5, by.toobig && by.toobig.amount);
  B.ok('every issue carries a CSS path to the element', r.issues.every(i => /^body > .+:nth-of-type\(\d+\)$/.test(i.sitePath)), r.issues.map(i => i.sitePath));
  B.ok('and a short selector', by.overflow.sel === 'div.wide' && by.tap.sel === 'button' && by.alt.sel === 'img', r.issues.map(i => i.sel));
  B.ok('issues are grouped by page in visiting order, layout breaks first', r.issues.map(i => i.path).join() === [...r.issues].sort((a, b) => r.pages.findIndex(p => p.path === a.path) - r.pages.findIndex(p => p.path === b.path)).map(i => i.path).join());
  B.ok('page titles are read', r.pages.find(p => p.path === '/d/tap').title === 'Case tap' && r.pages[0].title === 'Checker cases', r.pages.slice(0, 3));
  window.__dIssues = r.issues;
  // one width only: a touch width reports touch rules, a desktop width does not
  const d = await window.__scan({ startPath: '/d/tap', maxPages: 1, widths: [1280] });
  B.ok('desktop width alone: no tap or zoom warnings', d.ok && d.issues.length === 0, d.issues.map(window.__brief));
  const many = await window.__scan({ startPath: '/d/overflow', maxPages: 1, widths: [320, 360, 393, 430, 499, 500, 501, 768] });
  const ov = many.issues.find(i => i.type === 'overflow');
  B.ok('overflow is listed for exactly the widths below 500, on the same element also when it is 1 px', !!ov && ov.widths.join() === '320,360,393,430,499' && ov.worstW === 320 && ov.amount === 180 && many.issues.length === 1, many.issues.map(window.__brief));
}))()
// ---
(async () => B.step('patterns that must not be reported', async () => {
  const r = await window.__scan({ startPath: '/fp/', widths: [360, 768, 1280] });
  B.ok('scan finished', r.ok && !r.cancelled, r.error);
  const names = r.pages.map(p => p.path.replace('/fp/', '')).filter(n => n !== '/fp');
  B.ok('all pattern pages were checked (the list and 32 patterns)', r.pages.length === 33 && r.failed.length === 0, [r.pages.length, r.failed]);
  const fp = r.issues.map(window.__brief);
  window.__fp = fp;
  for (const n of names) {
    const mine = fp.filter(f => f.startsWith('/fp/' + n + ' |'));
    B.ok('clean: ' + n, mine.length === 0, mine);
  }
  const long = r.pages.find(p => p.path === '/fp/long');
  B.ok('the very long page (3000 paragraphs) was checked completely and in time', !!long && !long.partial && long.auditMs < 1500, long);
  B.note('scan of 33 pattern pages at 3 widths took ' + r.ms + ' ms');
}))()
// ---
(async () => B.step('judgment calls: reported on purpose', async () => {
  const r = await window.__scan({ startPath: '/j/', widths: [360, 1280] });
  B.ok('scan finished, 8 pages', r.ok && r.pages.length === 8 && r.failed.length === 0, [r.error, r.pages.length, r.failed]);
  const got = r.issues.map(window.__brief);
  const WANT = [
    '/j/disabled | tap | warn | Button “No” | is only 30×30px, too small to tap (needs 44×44) | 360',
    '/j/vw100 | overflow | error | Block div.bleed | is 1280px wide on a 1265px screen | 1280',
    '/j/hidden-img | alt | warn | Image img | has no alt text | 360,1280',
    '/j/accordion-open | tap | warn | Button “x” | is only 20×20px, too small to tap (needs 44×44) | 360',
    '/j/accordion-open | tap | warn | Button “z” | is only 20×20px, too small to tap (needs 44×44) | 360',
    '/j/accordion-open | small | warn | Text “Open small text” | is 10px, too small to read (needs 12px) | 360,1280',
    '/j/offcanvas-open | tap | warn | Button “x” | is only 20×20px, too small to tap (needs 44×44) | 360',
    '/j/slide-wide | overflow | error | Block div | content is 1964px wider than the screen | 360,1280', // 8 cards of 280 + 12 margin: the last card ends at 2324; 2324 - 360
    '/j/one-px | overflow | error | Block div.wide | is 361px wide on a 360px screen | 360,1280',
  ];
  for (const w of WANT) B.ok('reported: ' + w.split(' | ').slice(0, 4).join(' · '), got.includes(w), got.filter(g => g.startsWith(w.split(' | ')[0] + ' |')));
  B.ok('and nothing else', got.length === WANT.length, got.filter(g => !WANT.includes(g)));
}))()
// ---
(async () => B.step('crawl: links, files, redirects, errors', async () => {
  const t0 = Date.now();
  const r = await window.__scan({ id: 'b3-crawl', startPath: '/site/', widths: [393] });
  B.ok('scan finished', r.ok && !r.cancelled, r.error);
  const pages = r.pages.map(p => p.path);
  const failed = Object.fromEntries(r.failed.map(f => [f.path, f.msg]));
  window.__crawl = { pages, failed, ms: Date.now() - t0 };
  const has = (p) => pages.includes(p);
  B.ok('the start page', pages[0] === '/site', pages);
  B.ok('relative link with a trailing slash and the same page without it are one page', pages.filter(p => /^\/site\/about\/?$/.test(p)).length === 1 && has('/site/about'), pages);
  B.ok('./ and ../ links are resolved', pages.filter(p => /^\/site\/team\/?$/.test(p)).length === 1 && has('/site/team'), pages);
  B.ok('two links that differ only by query string are one page', pages.filter(p => p.startsWith('/site/q')).length === 1 && has('/site/q'), pages);
  B.ok('hash links do not create pages', !pages.some(p => p.includes('#')) && pages.filter(p => p === '/site').length === 1, pages);
  B.ok('a deep page', has('/site/deep/a/b'), pages);
  B.ok('links to files are not opened as pages (pdf, json)', !has('/site/files/doc.pdf') && !has('/site/data.json') && !('/site/files/doc.pdf' in failed) && !('/site/data.json' in failed), [pages, failed]);
  B.ok('/api links are skipped', !has('/api/thing') && !('/api/thing' in failed));
  B.ok('a link with the download attribute is not followed', !has('/site/dl-attr') && !('/site/dl-attr' in failed));
  B.ok('a download without a file extension is reported as a download, nothing is saved', failed['/site/noext-download'] === 'This address is a file download, not a page.', failed['/site/noext-download']);
  B.ok('plain text without an extension is not a page and not an error', !has('/site/text') && !('/site/text' in failed), failed['/site/text']);
  B.ok('a redirect inside the site is followed and listed under its real address', has('/site/target') && !has('/site/redir') && !('/site/redir' in failed), [pages, failed]);
  B.ok('a script redirect is followed too', has('/site/target2') && !has('/site/jsredir'), [pages, failed['/site/jsredir']]);
  B.ok('a redirect to another origin is not followed, and says so', /redirects to another website \(http:\/\/127\.0\.0\.1:4870\)/.test(failed['/site/redir-out'] || ''), failed['/site/redir-out']);
  B.ok('the 404 page is reported with its status', failed['/site/missing'] === 'The page answered with error 404.' && r.failed.find(f => f.path === '/site/missing').status === 404, r.failed.find(f => f.path === '/site/missing'));
  B.ok('the 500 page is reported with its status', failed['/site/boom'] === 'The page answered with error 500.', failed['/site/boom']);
  B.ok('a page that never finishes loading gives up after 15 s with a clear message', failed['/site/hang'] === 'The page did not finish loading within 15 seconds.', failed['/site/hang']);
  B.ok('external and other-origin links were never visited', !pages.some(p => /ok|example/.test(p)) && !Object.keys(failed).some(p => /^\/ok|example/.test(p)), [pages, Object.keys(failed)]);
  const hit = async (k) => B.title(4870, '/__hit/' + encodeURIComponent(k));
  B.ok('the other origin (127.0.0.1) received no request for a page', (await hit('127.0.0.1:4870/ok')) === 'hits:0' && (await hit('localhost:4870/site/missing')) === 'hits:1', [await hit('127.0.0.1:4870/ok'), await hit('localhost:4870/site/missing')]);
  B.ok('the download link was requested once and not retried', (await hit('localhost:4870/site/noext-download')) === 'hits:1', await hit('localhost:4870/site/noext-download'));
  B.ok('mailto, tel and javascript links cause nothing', !Object.keys(failed).some(p => /mailto|tel|javascript/.test(p)));
  B.ok('the scan went on after every failure: the good pages have no issues', r.issues.length === 0, r.issues.map(window.__brief));
  B.ok('expected set of pages, nothing more', pages.slice().sort().join() === ['/site', '/site/about', '/site/deep/a/b', '/site/q', '/site/target', '/site/target2', '/site/team'].join(), pages);
  B.ok('expected set of failures, nothing more', Object.keys(failed).sort().join() === ['/site/boom', '/site/hang', '/site/missing', '/site/noext-download', '/site/redir-out'].join(), failed);
  B.note('crawl took ' + r.ms + ' ms');
}))()
// ---
(async () => B.step('sitemap, page limit, bad targets', async () => {
  // variant 1 (port 4871) has a sitemap.xml with pages that no link points to
  const r = await window.__scan({ id: 'b3-sm', baseUrl: 'http://localhost:4871', startPath: '/site/about', widths: [393] });
  const pages = r.pages.map(p => p.path);
  B.ok('pages known only from sitemap.xml are checked after the crawled ones', r.ok && pages.includes('/site/only-sitemap') && pages.includes('/site/cdata-page') && pages.indexOf('/site/only-sitemap') > pages.indexOf('/site'), pages);
  B.ok('sitemap entries that are files or other sites are ignored', !pages.some(p => /pdf|elsewhere/.test(p)) && !r.failed.some(f => /pdf|elsewhere/.test(f.path)), [pages, r.failed]);
  // variants where the sitemap is an HTML page, an index, an error, or never answers: the crawl is unaffected
  for (const [v, what] of [[2, 'an HTML page instead of a sitemap'], [3, 'a sitemap index'], [4, 'a sitemap that answers 500'], [5, 'a sitemap that never answers']]) {
    const t0 = Date.now();
    const x = await window.__scan({ id: 'b3-sm' + v, baseUrl: 'http://localhost:' + (4870 + v), startPath: '/d/tap-ok', widths: [393], maxPages: 3 });
    B.ok(`${what}: the scan still works`, x.ok && x.pages.length === 3 && Date.now() - t0 < 12000, [x.error, x.pages.map(p => p.path), Date.now() - t0]);
  }
  // page limit
  const lim = await window.__scan({ startPath: '/fp/', widths: [393], maxPages: 5 });
  B.ok('maxPages 5: five pages, and the result says the site has more', lim.ok && lim.pages.length + lim.failed.length === 5 && lim.pagesTruncated === true, [lim.pages.length, lim.pagesTruncated]);
  const one = await window.__scan({ startPath: '/d/small', widths: [393], maxPages: 1 });
  B.ok('maxPages 1: only the start page', one.ok && one.pages.length === 1 && one.pages[0].path === '/d/small' && one.issues.length === 1, one.pages);
  const all = await window.__scan({ startPath: '/d/', widths: [393], maxPages: 15 });
  B.ok('a limit that is exactly the number of pages is not "truncated"', all.ok && all.pages.length === 15 && all.pagesTruncated === false, [all.pages.length, all.pagesTruncated]);
  // refused targets
  const bad = await Promise.all([
    ['file:///C:/Windows/win.ini', {}], ['javascript:alert(1)', {}], ['chrome://settings', {}], ['data:text/html,<h1>x</h1>', {}], ['about:blank', {}], ['ftp://localhost/x', {}], ['', {}], [null, {}], [42, {}], ['http://', {}],
    [window.__O, { startPath: '//127.0.0.1:4870/ok' }], [window.__O, { startPath: 'http://127.0.0.1:4870/ok' }], [window.__O, { startPath: '\\\\server\\share' }], [window.__O, { startPath: 'ok' }],
    [window.__O, { widths: [] }], [window.__O, { widths: [10, 99999, 'x'] }], [window.__O, { widths: 'wide' }],
  ].map(([baseUrl, o], i) => B.inv('site:scan', Object.assign({ id: 'b3-bad' + i, baseUrl, widths: [393], maxPages: 1 }, o))));
  B.ok('non-http targets, foreign start pages and bad widths are refused with a message', bad.every(b => b.ok === false && typeof b.error === 'string' && b.error.length > 10 && b.pages.length === 0), bad.map(b => b.ok + ':' + String(b.error).slice(0, 50)));
  const dead = await B.inv('site:scan', { id: 'b3-dead', baseUrl: 'http://localhost:4899', widths: [393] });
  B.ok('nothing listening: a clear message that names the address', dead.ok === false && /Nothing answers at http:\/\/localhost:4899 \(connection refused\)\. Is the dev server running\?/.test(dead.error), dead.error);
  const https = await B.inv('site:scan', { id: 'b3-tls', baseUrl: 'https://localhost:4876', widths: [393], maxPages: 2, startPath: '/d/small' });
  B.ok('a local https server with a self-signed certificate can be checked', https.ok && https.pages.length === 2 && https.issues.some(i => i.type === 'small'), [https.error, https.failed]);
  const start404 = await window.__scan({ startPath: '/site/missing', widths: [393] });
  B.ok('a start page that answers 404 ends the scan with that reason', start404.ok === false && /answered with error 404/.test(start404.error), start404.error);
}))()
// ---
(async () => B.step('cancel and two scans at once', async () => {
  const p2 = window.__craft2 = await B.project('craft2', 4880);
  const r = await B.inv('dev:start', { id: p2.id, cwd: p2.path, port: 4880 });
  B.ok('second crafted server started', r.ok && !!(await B.waitReady(p2.id, 20000)), r);
  // cancel mid-scan
  const prog = [];
  const off = window.zot.on('site:progress', (p) => prog.push(p));
  const t0 = Date.now();
  const running = window.__scan({ id: 'b3-cancel', startPath: '/fp/', widths: [360, 393, 430, 768, 1024, 1280] });
  await T.until(() => prog.filter(p => p.id === 'b3-cancel').length >= 4, 15000);
  const c = await B.inv('site:cancel', { id: 'b3-cancel' });
  const res = await running;
  const took = Date.now() - t0;
  B.ok('cancel is accepted', c.ok && c.cancelled === true, c);
  B.ok('the scan ends at once and says it was cancelled', res.cancelled === true && res.ok === true && took < 12000, [res.cancelled, took]);
  B.ok('it had only checked a few pages', res.pages.length < 33, res.pages.length);
  const n = prog.filter(p => p.id === 'b3-cancel').length;
  await T.sleep(1500);
  B.ok('no progress events after the cancel', prog.filter(p => p.id === 'b3-cancel').length === n, [n, prog.filter(p => p.id === 'b3-cancel').length]);
  B.ok('progress events carry done, total and the page', prog.filter(p => p.id === 'b3-cancel').every(p => p.total > 0 && p.done >= 0 && p.done <= p.total && typeof p.path === 'string'), prog.slice(0, 3));
  B.ok('cancelling again, or an unknown scan, is harmless', (await B.inv('site:cancel', { id: 'b3-cancel' })).cancelled === false && (await B.inv('site:cancel', { id: 'nope' })).ok && (await B.inv('site:cancel', {})).ok);
  const after = await window.__scan({ startPath: '/d/tap', widths: [360], maxPages: 1 });
  B.ok('a scan right after a cancel works', after.ok && after.issues.length === 1 && after.issues[0].type === 'tap', after.issues.map(window.__brief));
  // two projects at the same time
  prog.length = 0;
  const [a, b] = await Promise.all([
    window.__scan({ id: 'b3-two-a', startPath: '/d/' }),
    B.inv('site:scan', { id: 'b3-two-b', baseUrl: 'http://localhost:4880', widths: [360, 1280], maxPages: 80, startPath: '/d/' }),
  ]);
  B.ok('two scans at once both finish', a.ok && b.ok && a.pages.length === 15 && b.pages.length === 15, [a.error, b.error, a.pages.length, b.pages.length]);
  B.ok('both find the same seven problems', a.issues.map(window.__brief).join('\n') === b.issues.map(window.__brief).join('\n') && a.issues.length === 7, [a.issues.length, b.issues.length]);
  const ids = new Set(prog.map(p => p.id));
  B.ok('progress of each scan is reported under its own id', ids.has('b3-two-a') && ids.has('b3-two-b') && ids.size === 2, [...ids]);
  const mono = (id) => { const d = prog.filter(p => p.id === id).map(p => p.done / p.total); return d.every((v, i) => i === 0 || v >= d[i - 1] - 0.34); };
  B.ok('progress does not jump back wildly', mono('b3-two-a') && mono('b3-two-b'));
  // a third and a fourth at once: they wait their turn (two run at a time) and still finish
  const four = await Promise.all([1, 2, 3, 4].map(i => window.__scan({ id: 'b3-four-' + i, startPath: '/d/', widths: [360], maxPages: 4 })));
  B.ok('four scans at once: all finish with the same pages', four.every(x => x.ok && x.pages.length === 4), four.map(x => x.pages.length + ':' + x.error));
  // the same id again replaces the running scan
  const first = window.__scan({ id: 'b3-same', startPath: '/fp/', widths: [360, 768, 1280] });
  await T.sleep(700);
  const second = await window.__scan({ id: 'b3-same', startPath: '/d/tap', widths: [360], maxPages: 1 });
  const f = await first;
  B.ok('a new scan with the same id replaces the old one', f.cancelled === true && second.ok && !second.cancelled && second.pages.length === 1, [f.cancelled, second.pages.length]);
  off();
  await B.inv('dev:stop', { id: p2.id });
}))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
