// b3 probe (not a test): do pages that never finish loading (/site/hang) use up the connections of the page
// checker's session, so that later pages of the same site no longer load? 7 one-page scans of /site/hang
// (each gives up after 15 s), then a normal page. Crafted server on 4887 (it opens 4887-4893).
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false);
  const p = await B.project('craft', 4887);
  await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4887 });
  await B.waitReady(p.id, 20000);
  const O = 'http://localhost:4887';
  const one = async (path) => { const t0 = Date.now(); const r = await B.inv('site:scan', { id: 'b3-pool', baseUrl: O, startPath: path, widths: [393], maxPages: 1 }); return (r.ok ? 'ok' : 'FAILED ' + String(r.error).slice(0, 90)) + ' in ' + (Date.now() - t0) + ' ms'; };
  const out = ['before: /site/about ' + await one('/site/about')];
  // 7 hanging pages at the same time (two run at once, the others wait)
  const hangs = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(i => B.inv('site:scan', { id: 'b3-hang' + i, baseUrl: O, startPath: '/site/hang?i=' + i, widths: [393], maxPages: 1 })));
  out.push('7 hang scans: ' + hangs.map(h => (h.ok ? 'ok' : 'failed')).join(','));
  out.push('after: /site/about ' + await one('/site/about'));
  out.push('after: /site/team ' + await one('/site/team'));
  await B.stopAll();
  return out.join('\n');
})()
// ---
(async () => T.sum())()
