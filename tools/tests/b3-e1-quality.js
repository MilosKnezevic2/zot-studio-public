// b3 E1: page checker and SEO check THROUGH THE APP: the automatic re-check after the scripted zot finishes a task,
// the quality card under the chat (Responsive + SEO basics), SEO results on crafted pages with known answers, robots /
// sitemap variants, refused targets, and the false-positive hunt on the real Vite / Next / Astro starter pages.
// Run: tools\tests\b3-bg.bat b3-e1-quality     Ports 4840-4846 (craft; shared with b3-a1, never run both at once), 4879 (fixme), 4887-4889 (vite / next / astro starter).
// ---
(async () => {
  await B.boot();
  return B.step('boot', async () => {
    await B.setting('quality.responsive', true);
    await B.setting('quality.seo', true);
    await B.setting('dev.autoStart', false);
    window.__fix = await B.project('fixme', 4879);
    window.__craft = await B.project('craft', 4840);
    B.ok('projects ready', !!window.__fix.id && !!window.__craft.id);
  });
})()
// ---
(async () => B.step('re-check after zot finishes a task', async () => {
  const p = window.__fix;
  await B.select(p);
  const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4879 });
  B.ok('fixme server ready', r.ok && !!(await B.waitReady(p.id, 15000)), r);
  await B.openPreview();
  // the automatic check runs as soon as the server is ready
  const first = await T.until(() => T.qa('.problems .pb-row').length >= 1 && !/checking/i.test(T.q('.problems-h').textContent) ? 1 : 0, 30000);
  const rows = () => T.qa('.problems .pb-row').map(r => r.textContent.replace(/\s+/g, ' ').trim());
  B.ok('the broken page is reported: the 900 px block, at every phone width', !!first && rows().some(t => /div\.wide is 900px wide on a 360px screen/.test(t)), rows());
  // a task: the scripted zot writes the fixed page
  const done = await B.send('fix the layout [b3copy b3/fixed.txt index.html]');
  // proof that the file really changed: the server now sends the fixed page
  B.ok('the scripted zot ran and finished, and the page on the server is the fixed one', !!done && (await B.title(4879, '/')) === 'Fix me' && (await B.inv('site:scan', { id: 'b3-e1-proof', baseUrl: 'http://localhost:4879', widths: [360], maxPages: 1 })).issues.length === 0, T.qa('.amsg').map(m => m.textContent.slice(0, 80)));
  const t0 = Date.now();
  const st = await T.until(() => (/checking/i.test(T.q('.problems-h').textContent) ? 'checking' : null), 6000);
  B.ok('a new check starts by itself after the task', st === 'checking', T.q('.problems-h').textContent);
  const clean = await T.until(() => !/checking/i.test(T.q('.problems-h').textContent) && T.qa('.problems .pb-row').length === 0 ? 1 : 0, 30000);
  B.note('re-check finished ' + (Date.now() - t0) + ' ms after the task');
  B.ok('and the problem is gone from the list', !!clean, rows());
  // the quality card under the answer
  const card = await T.until(() => T.q('.qcard'), 6000);
  B.ok('the quality card is under the answer', !!card);
  const resp = card && T.qa('.qrow', card)[0];
  B.ok('Responsive says: no problems, Pass', !!resp && /no problems/.test(resp.textContent) && /Pass/.test(resp.textContent), resp && resp.textContent);
  // SEO basics: one click runs it
  const seoRow = card && T.qa('.qrow', card)[1];
  T.click(seoRow);
  const seoDone = await T.until(() => (/checks passed on/.test(seoRow.textContent) ? 1 : 0), 20000);
  B.ok('SEO basics runs on click and shows a score', !!seoDone && /\d+/.test((T.q('.q-score', card) || {}).textContent || ''), seoRow.textContent);
  const det = T.q('.q-detail', card);
  const lines = det ? T.qa('.q-li', det).map(x => x.textContent.trim()) : [];
  // fixme: title "Fix me" (6 characters, too short), lang, viewport, one h1; no description, canonical, og, schema,
  // robots, sitemap. Exactly these seven fail:
  const WANT_SEO = ['site robots.txt: not found', 'site sitemap.xml: not found', '/ Page title: 6 characters, aim for 10 to 65', '/ Meta description: missing', '/ Canonical address: no canonical link', '/ Social sharing tags: og:title, og:description or og:image is missing', '/ Structured data: no JSON-LD found'];
  B.ok('exactly the seven failed SEO checks are listed, with their page', lines.join('|') === WANT_SEO.join('|'), lines);
  B.ok('passed checks are not listed (lang, viewport, h1, alt, index)', !lines.some(l => /Language|Mobile viewport|main heading|alt text|indexed/.test(l)), lines);
  B.ok('the score matches: 5 of 12 checks passed = 42', /5 of 12 checks passed on 1 page/.test(seoRow.textContent) && (T.q('.q-score', card) || {}).textContent === '42', seoRow.textContent);
  B.ok('"Ask zot to fix" is offered', !!B.btn('Ask zot to fix', det));
  T.click(B.btn('Ask zot to fix', det)); await T.sleep(300);
  const ta = T.q('.composer textarea');
  B.ok('it puts the SEO problems into the message box, nothing is sent', !!ta && /Fix these SEO problems/.test(ta.value) && /Meta description: missing/.test(ta.value) && !T.q('.send.stop'), ta && ta.value.slice(0, 160));
  T.type(ta, '');
  await B.inv('dev:stop', { id: p.id });
  // put the fixture back
  B.ok('the fixture is put back by the scripted zot', !!(await B.send('restore [b3copy b3/orig.txt index.html]')));
}))()
// ---
(async () => B.step('SEO: every check with a known answer', async () => {
  const p = window.__craft;
  const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4840 });
  B.ok('craft server ready', r.ok && !!(await B.waitReady(p.id, 20000)), r);
  const O = 'http://localhost:4841'; // variant 1: good robots.txt and sitemap.xml
  const cases = {
    good: {}, 'title-missing': { title: 'missing' }, 'title-empty': { title: 'missing' }, 'title-9': { title: '9 characters' }, 'title-10': {}, 'title-65': {}, 'title-66': { title: '66 characters' },
    'title-entity': {}, 'desc-missing': { description: 'missing' }, 'desc-49': { description: '49 characters' }, 'desc-50': {}, 'desc-165': {}, 'desc-166': { description: '166 characters' },
    'h1-none': { h1: 'no h1' }, 'h1-two': { h1: '2 h1 headings' }, 'h1-empty': { h1: 'no h1' }, 'h1-nested': {},
    'lang-missing': { lang: 'no lang' }, 'canonical-missing': { canonical: 'no canonical' }, 'canonical-empty': { canonical: 'no canonical' },
    'viewport-missing': { viewport: 'no viewport' }, 'og-missing': { og: 'missing' }, 'og-noimage': { og: 'missing' },
    'alt-missing': { alt: '1 of 3 images' }, 'alt-ok': {}, noindex: { index: 'noindex' }, 'index-ok': {}, 'schema-missing': { schema: 'no JSON-LD' }, nohead: { canonical: 'x', og: 'x', schema: 'x' },
  };
  const paths = Object.keys(cases).map(k => '/seo/' + k);
  const res = await B.inv('seo:scan', { baseUrl: O, paths });
  B.ok('the SEO check ran on 29 pages', res.ok && res.pages.length === 29 && res.failed.length === 0, [res.error, res.pages && res.pages.length, res.failed]);
  if (!res.ok) return;
  const wrong = [];
  for (const [k, want] of Object.entries(cases)) {
    const pg = res.pages.find(x => x.path === '/seo/' + k);
    if (!pg) { wrong.push(k + ': missing'); continue; }
    for (const c of pg.checks) {
      const w = want[c.id];
      const shouldFail = w !== undefined;
      if (c.ok === shouldFail) wrong.push(`${k}/${c.id}: ok=${c.ok} ${c.detail}`);
      else if (shouldFail && w !== 'x' && !String(c.detail).includes(w)) wrong.push(`${k}/${c.id}: detail "${c.detail}" lacks "${w}"`);
    }
  }
  B.ok('every page check gives exactly the known answer (29 pages x 10 checks)', wrong.length === 0, wrong);
  B.ok('entities in the title are decoded (Fish & chips \'n\' more)', res.pages.find(x => x.path === '/seo/title-entity').title === "Fish & chips 'n' more", res.pages.find(x => x.path === '/seo/title-entity').title);
  const site = Object.fromEntries(res.site.map(s => [s.id, s]));
  B.ok('good robots.txt and sitemap.xml pass', site.robots.ok && site.sitemap.ok, res.site);
  // most crafted pages share "A perfectly fine page title" on purpose: that must be reported
  B.ok('pages that share one title are reported', !!site['unique-title'] && site['unique-title'].ok === false && /same title on \/seo\/good, /.test(site['unique-title'].detail), site['unique-title']);
  const dup = await B.inv('seo:scan', { baseUrl: O, paths: ['/seo/dup1', '/seo/dup2', '/seo/good'] });
  B.ok('duplicate titles: "same title on /seo/dup1, /seo/dup2"', dup.ok && dup.site.find(s => s.id === 'unique-title').ok === false && /same title on \/seo\/dup1, \/seo\/dup2/.test(dup.site.find(s => s.id === 'unique-title').detail), dup.site);
  const all = [...res.site, ...res.pages.flatMap(x => x.checks)];
  B.ok('score = passed / all checks, rounded', res.total === all.length && res.passed === all.filter(c => c.ok).length && res.score === Math.round(res.passed / res.total * 100), [res.score, res.passed, res.total]);
  // robots / sitemap variants
  const v = async (port) => (await B.inv('seo:scan', { baseUrl: 'http://localhost:' + port, paths: ['/seo/good'] }));
  const v0 = await v(4840), v2 = await v(4842), v3 = await v(4843), v4 = await v(4844);
  const s = (x, id) => x.site.find(c => c.id === id);
  B.ok('no robots.txt / sitemap.xml: both "not found"', !s(v0, 'robots').ok && s(v0, 'robots').detail === 'not found' && s(v0, 'sitemap').detail === 'not found', v0.site);
  B.ok('an app that answers every address with its HTML page: both fail ("does not look like")', !s(v2, 'robots').ok && /does not look like a robots file/.test(s(v2, 'robots').detail) && /does not look like a sitemap/.test(s(v2, 'sitemap').detail), v2.site);
  B.ok('robots.txt with Disallow: / for everyone fails and says why; a sitemap index passes', !s(v3, 'robots').ok && /stay away from every page/.test(s(v3, 'robots').detail) && s(v3, 'sitemap').ok, v3.site);
  B.ok('robots and sitemap that answer 500: "answered 500"', s(v4, 'robots').detail === 'answered 500' && s(v4, 'sitemap').detail === 'answered 500', v4.site);
  const t0 = Date.now(); const v5 = await v(4845); const ms = Date.now() - t0;
  B.ok('robots and sitemap that never answer: "took too long", within the 8 s limit', s(v5, 'robots').detail === 'took too long to answer' && ms < 12000, [v5.site, ms]);
  // pages that are not pages, and broken answers
  const odd = await B.inv('seo:scan', { baseUrl: O, paths: ['/seo/json', '/seo/image', '/seo/404', '/seo/500', '/seo/redir', '/seo/redir-out', '/seo/redir-loop', '/seo/notype', '/seo/good'] });
  const f = Object.fromEntries((odd.failed || []).map(x => [x.path, x.msg]));
  B.ok('JSON and an image are "not a web page"', f['/seo/json'] === 'is not a web page' && f['/seo/image'] === 'is not a web page', f);
  B.ok('404 and 500 are named', f['/seo/404'] === 'answered 404' && f['/seo/500'] === 'answered 500', f);
  B.ok('a redirect inside the site is followed and scored', !f['/seo/redir'] && odd.pages.some(x => x.path === '/seo/redir' && x.title === 'A perfectly fine page title'), odd.pages.map(x => x.path));
  B.ok('a redirect to another origin is not followed', /redirects to another website/.test(f['/seo/redir-out'] || ''), f['/seo/redir-out']);
  B.ok('a redirect loop ends with "redirects too many times"', f['/seo/redir-loop'] === 'redirects too many times', f['/seo/redir-loop']);
  B.ok('a page without a content type is read as HTML', odd.pages.some(x => x.path === '/seo/notype'), odd.pages.map(x => x.path));
  const t1 = Date.now();
  const big = await B.inv('seo:scan', { baseUrl: O, paths: ['/seo/huge', '/seo/endless'] });
  const bigMs = Date.now() - t1;
  const hp = big.pages ? big.pages.find(x => x.path === '/seo/huge') : null;
  B.ok('a 6 MB page and an endless page: read up to 3 MB, marked truncated, the second h1 past 3 MB not seen', big.ok && !!hp && hp.truncated === true && hp.checks.find(c => c.id === 'h1').ok && big.pages.length === 2 && bigMs < 12000, [big.error, big.failed, bigMs, hp && hp.truncated]);
  // refused targets
  const bad = await Promise.all(['https://example.com', 'http://8.8.8.8', 'file:///C:/Windows/win.ini', 'ftp://localhost/', 'javascript:alert(1)', 'http://user:pw@localhost:4841', '', null].map(u => B.inv('seo:scan', { baseUrl: u, paths: ['/'] })));
  B.ok('internet sites, file:, ftp:, javascript:, credentials and empty addresses are refused', bad.every(b => b.ok === false && typeof b.error === 'string'), bad.map(b => b.error));
  const badPaths = await B.inv('seo:scan', { baseUrl: O, paths: ['//example.com/x', 'http://example.com/', '\\\\server\\share', 'relative'] });
  B.ok('paths that would leave the site are dropped', badPaths.ok === false && badPaths.error === 'No pages to check.', badPaths);
  await B.inv('dev:stop', { id: p.id });
}))()
// ---
(async () => B.step('starter pages: no false alarms', async () => {
  const out = {};
  for (const [name, port] of [['vite-starter', 4887], ['next-starter', 4888], ['astro-starter', 4889]]) {
    const p = await B.project(name, port);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port });
    const st = await B.waitReady(p.id, 60000);
    if (!r.ok || !st) {
      // The installed Astro needs a newer Node.js than this computer has (22.18): that is the fixture, not Studio.
      // What Studio must do then: say so plainly and leave nothing running.
      const env = /Node\.js v[\d.]+ is not supported|upgrade Node\.js/.test(JSON.stringify(r));
      B.ok(name + (env ? ': cannot run on this Node.js; Studio shows the reason from the log and nothing keeps running' : ' started'), env && r.ok === false && /upgrade Node\.js/.test(r.error) && !(await B.listening(port)), r);
      if (env) B.note(name + ' NOT VERIFIED: ' + r.error);
      continue;
    }
    const origin = st.url;
    // wait for the first compile (Next compiles on the first request)
    await B.title(st.port, '/');
    const scan = await B.inv('site:scan', { id: 'b3-st-' + name, baseUrl: origin, widths: [360, 393, 430, 820, 1366, 1920], maxPages: 20 });
    const seo = await B.inv('seo:scan', { baseUrl: origin, paths: (scan.pages || []).map(x => x.path).slice(0, 10) });
    out[name] = { pages: (scan.pages || []).map(x => x.path), failed: scan.failed, issues: (scan.issues || []).map(window.__brief || (i => `${i.path} | ${i.type} | ${i.label} | ${i.msg} | ${i.widths.join(',')}`)), seo: seo.ok ? { score: seo.score, fails: [...seo.site, ...seo.pages.flatMap(x => x.checks)].filter(c => !c.ok).map(c => c.id + ': ' + c.detail) } : seo.error };
    B.note(name + ' ' + JSON.stringify(out[name]));
    B.ok(name + ': the scan finished', scan.ok && !scan.cancelled && (scan.pages || []).length >= 1, scan.error);
    await B.inv('dev:stop', { id: p.id });
    await B.waitStopped(p.id);
  }
  window.__starters = out;
}))()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
