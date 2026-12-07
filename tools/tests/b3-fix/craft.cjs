// Crafted pages with known answers for the b3 tests (preview, page checker, SEO check).
// Listens on PORT .. PORT+6. The offset is the "variant": it only changes robots.txt / sitemap.xml / protocol.
//   0 no robots, no sitemap    1 good robots + sitemap (urlset)   2 robots and sitemap answer 200 with an HTML page
//   3 sitemap index, robots that blocks everything   4 both answer 500   5 both never answer   6 https, self-signed
const http = require('http');
const https = require('https');
const path = require('path');
const base = Number(process.env.PORT || 3000);
const hits = {};
const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const CSS = '*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#111;background:#fff}.back,.nav a{display:block;padding:14px 12px;min-height:48px}.pad{padding:12px}';

function doc(title, body, o = {}) {
  return '<!doctype html><html' + (o.lang === false ? '' : ' lang="' + (o.lang || 'en') + '"') + (o.dir ? ' dir="' + o.dir + '"' : '') + '><head><meta charset="utf-8">'
    + (o.viewport === false ? '' : '<meta name="viewport" content="width=device-width,initial-scale=1">')
    + (title === null ? '' : '<title>' + title + '</title>') + '<style>' + CSS + (o.css || '') + '</style>' + (o.head || '') + '</head><body>' + body + '</body></html>';
}
const back = (to) => '<a class="back" href="' + to + '">Back to the list</a>';
const list = (root, names) => '<nav class="nav">' + names.map((n) => '<a href="' + root + n + '">' + n + '</a>').join('') + '</nav>';

/* ------------------------------------------------------------ /d/ : one page per checker rule, plus its fixed twin */
const D = {
  overflow: '<div class="wide" style="width:500px;height:40px;background:#c33"></div>',
  'overflow-ok': '<div class="wide" style="width:500px;max-width:100%;height:40px;background:#3a3"></div>',
  break: '<h1 style="word-break:break-all;font-size:24px;margin:0">Internationalization of responsibilities</h1>',
  'break-ok': '<h1 style="font-size:24px;margin:0">Internationalization of responsibilities</h1>',
  toobig: '<h2 style="font-size:72px;line-height:1.1;margin:0">Big launch sale ends on Friday night for everyone</h2>',
  'toobig-ok': '<h2 style="font-size:28px;line-height:1.1;margin:0">Big launch sale ends on Friday night for everyone</h2>',
  tap: '<div class="pad"><button style="width:30px;height:30px;padding:0;font-size:16px">Go</button></div>',
  'tap-ok': '<div class="pad"><button style="width:48px;height:48px;padding:0;font-size:16px">Go</button></div>',
  small: '<p class="pad" style="font-size:10px;margin:0">Tiny legal text nobody can read</p>',
  'small-ok': '<p class="pad" style="font-size:14px;margin:0">Tiny legal text nobody can read</p>',
  zoom: '<div class="pad"><input type="email" placeholder="Email" style="font-size:14px;height:48px;width:240px"></div>',
  'zoom-ok': '<div class="pad"><input type="email" placeholder="Email" style="font-size:16px;height:48px;width:240px"></div>',
  alt: '<div class="pad"><img src="' + GIF + '" width="120" height="80"></div>',
  'alt-ok': '<div class="pad"><img src="' + GIF + '" width="120" height="80" alt="A red box"></div>',
};

/* ------------------------------------------------------------ /fp/ : common patterns that must NOT be reported */
const cards = (n) => Array.from({ length: n }, (_, i) => '<div style="flex:0 0 280px;height:160px;background:#eee;margin-right:12px;padding:12px">Card ' + (i + 1) + '<br><button style="min-width:48px;min-height:48px">Open</button></div>').join('');
const para = 'The quick brown fox jumps over the lazy dog and keeps running through the quiet forest until the evening comes. ';
const FP = {
  carousel: { body: '<h1 class="pad">Carousel</h1><div style="display:flex;overflow-x:auto;padding:12px">' + cards(8) + '</div>' },
  'carousel-snap': { body: '<h1 class="pad">Snap carousel</h1><div style="display:flex;overflow-x:scroll;scroll-snap-type:x mandatory">' + cards(8) + '</div>' },
  'carousel-hidden': { body: '<h1 class="pad">Slider</h1><div style="overflow:hidden"><div style="display:flex;width:2400px;transform:translateX(-300px)">' + cards(8) + '</div></div>' },
  sticky: { body: '<header style="position:sticky;top:0;background:#fff;border-bottom:1px solid #ccc;padding:0 12px;display:flex;align-items:center;height:56px"><b>Brand</b><span style="flex:1"></span><button style="width:48px;height:48px">Menu</button></header><main class="pad">' + ('<p>' + para + '</p>').repeat(30) + '</main>' },
  'fixed-header': { body: '<header style="position:fixed;top:0;left:0;right:0;background:#fff;height:56px;padding:0 12px;display:flex;align-items:center"><b>Brand</b></header><main class="pad" style="padding-top:70px">' + ('<p>' + para + '</p>').repeat(10) + '</main>' },
  'offcanvas-fixed': { body: '<nav id="menu" style="position:fixed;top:0;left:0;width:280px;height:100%;background:#222;transform:translateX(-100%)"><a href="/fp/" style="color:#fff;font-size:11px">Small link in a closed menu</a><button style="width:20px;height:20px">x</button></nav><main class="pad"><h1>Off canvas, fixed</h1><p>' + para + '</p></main>' },
  'offcanvas-right': { body: '<nav id="menu" style="position:fixed;top:0;right:-300px;width:280px;height:100%;background:#222"><a href="/fp/" style="color:#fff;font-size:11px">Small link in a closed menu</a></nav><main class="pad"><h1>Off canvas, fixed right</h1><p>' + para + '</p></main>' },
  'offcanvas-abs': { css: 'html,body{overflow-x:hidden}', body: '<div style="position:relative"><nav id="menu" style="position:absolute;top:0;right:-300px;width:280px;height:400px;background:#222"><a href="/fp/" style="color:#fff;font-size:11px">Small link in a closed menu</a><button style="width:20px;height:20px">x</button></nav><main class="pad"><h1>Off canvas, absolute</h1><p>' + para + '</p></main></div>' },
  'offcanvas-left': { body: '<nav id="menu" style="position:absolute;top:0;left:-300px;width:280px;height:400px;background:#222"><a href="/fp/" style="color:#fff;font-size:11px">Small link in a closed menu</a><button style="width:20px;height:20px">x</button></nav><main class="pad"><h1>Off canvas, absolute left</h1><p>' + para + '</p></main>' },
  modal: { body: '<main class="pad"><h1>Modals</h1><p>' + para + '</p></main><div style="display:none"><button style="width:20px;height:20px">x</button><p style="font-size:9px">hidden small</p></div><div style="visibility:hidden;position:fixed;inset:0"><button style="width:20px;height:20px">x</button><p style="font-size:9px">hidden small</p></div><div style="opacity:0;pointer-events:none;position:fixed;inset:0"><button style="width:20px;height:20px">x</button><p style="font-size:9px">hidden small</p></div><dialog><button style="width:20px;height:20px">x</button><p style="font-size:9px">in a closed dialog</p></dialog>' },
  table: { body: '<main class="pad"><h1>Table</h1><div style="overflow-x:auto"><table style="width:900px;border-collapse:collapse"><tr>' + '<th style="padding:8px;white-space:nowrap">Column name</th>'.repeat(8) + '</tr><tr>' + '<td style="padding:8px">value</td>'.repeat(8) + '</tr></table></div></main>' },
  srtext: { css: '.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.vh{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}', body: '<a class="sr-only" href="#main">Skip to content</a><main id="main" class="pad"><h1>Hidden text</h1><p>' + para + '</p><button style="width:48px;height:48px"><span class="sr-only" style="font-size:8px">Close the dialog</span>x</button><span class="vh" style="font-size:8px">Only for screen readers</span></main>' },
  iconbtn: { body: '<main class="pad"><h1>Icon buttons</h1><button aria-label="Search" style="padding:14px;border:0;background:#eee;line-height:0"><svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg></button> <a href="/fp/" aria-label="Home" style="display:inline-block;padding:10px;line-height:0"><svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg></a></main>' },
  inline: { body: '<main class="pad"><h1>Inline links</h1><p>Read the <a href="/fp/">documentation</a> before you start, or <span>ask in <a href="/fp/">the forum</a></span>.</p><ul><li>See also the <a href="/fp/">changelog</a> for details.</li></ul><p><em>Note: <a href="/fp/">terms</a> apply.</em></p></main>' },
  select: { body: '<main class="pad"><h1>Select</h1><label style="display:block">Country<br><select style="font-size:16px;height:48px;min-width:200px"><option>Croatia</option><option>Germany</option></select></label><label style="display:block;margin-top:12px">Message<br><textarea style="font-size:16px;width:100%;height:96px"></textarea></label></main>' },
  checkbox: { body: '<main class="pad"><h1>Checkbox</h1><label style="display:flex;align-items:center;gap:8px;min-height:48px;min-width:200px"><input type="checkbox"> Send me news</label><label style="display:flex;align-items:center;gap:8px;min-height:48px;min-width:200px"><input type="radio" name="r"> Option one</label><input type="hidden" name="h" value="1"></main>' },
  rtl: { dir: 'rtl', lang: 'ar', body: '<main class="pad"><h1>مرحبا بالعالم</h1><p>هذا نص تجريبي لصفحة من اليمين إلى اليسار. اقرأ <a href="/fp/">المستندات</a> قبل البدء.</p><button style="min-width:48px;min-height:48px">موافق</button></main>' },
  transform: { body: '<main class="pad" style="overflow:hidden"><h1>Transforms</h1><div style="width:600px;height:100px;background:#ddd;transform:scale(.5);transform-origin:0 0">Scaled down box</div><div style="width:120px;height:120px;background:#ccd;transform:rotate(8deg);margin:30px">Rotated</div><button style="width:96px;height:96px;transform:scale(.5);transform-origin:0 0;font-size:24px">OK</button></main>' },
  'scale-fit': { body: '<h1 class="pad">Scaled to fit</h1><div style="width:300px;height:100px;overflow:hidden"><div style="width:600px;height:200px;background:#ddd;transform:scale(.5);transform-origin:0 0">Scaled preview</div></div>' },
  zoomcss: { body: '<main class="pad" style="zoom:.8"><h1>CSS zoom</h1><p style="font-size:16px">' + para + '</p><button style="width:60px;height:60px">OK</button></main>' },
  long: { body: '<main class="pad"><h1>Long page</h1>' + Array.from({ length: 3000 }, (_, i) => '<p>Paragraph ' + i + '. ' + para + '<a href="/fp/">inline link</a> in the text.</p>').join('') + '</main>' },
  accordion: { body: '<main class="pad"><h1>Accordion</h1><button style="display:block;width:100%;min-height:48px;text-align:left">Section one</button><div style="height:0;overflow:hidden"><p style="font-size:10px">Collapsed small text</p><button style="width:20px;height:20px">x</button><a href="/fp/">collapsed link</a></div><button style="display:block;width:100%;min-height:48px;text-align:left">Section two</button><div style="max-height:0;overflow:hidden"><p style="font-size:10px">Collapsed small text two</p><button style="width:20px;height:20px">y</button></div><details><summary style="min-height:48px">More</summary><p style="font-size:10px">closed details</p><button style="width:20px;height:20px">z</button></details></main>' },
  ellipsis: { body: '<main class="pad"><h1>Ellipsis</h1><p style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + para.repeat(4) + '</p><div style="display:flex;min-width:0"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0">' + para.repeat(4) + '</span></div></main>' },
  negmargin: { body: '<div style="padding:0 15px;overflow:hidden"><div style="margin:0 -15px;display:flex;flex-wrap:wrap"><div style="flex:0 0 100%;padding:0 15px"><h1>Grid row with negative margins</h1><p>' + para + '</p></div></div></div>' },
  'hero-decor': { body: '<section style="position:relative;overflow:hidden;padding:40px 12px"><div aria-hidden="true" style="position:absolute;right:-120px;top:-60px;width:300px;height:300px;border-radius:50%;background:#fde"></div><h1>Hero with a decoration</h1><p>' + para + '</p></section>' },
  stretched: { css: '.card{position:relative;padding:16px;border:1px solid #ccc;min-height:120px}.card a::after{content:"";position:absolute;inset:0}', body: '<main class="pad"><h1>Stretched link</h1><div class="card"><h2 style="font-size:18px;margin:0"><a href="/fp/">Card title</a></h2><p>The whole card is the link.</p></div></main>' },
  fontzero: { body: '<main class="pad"><h1>Font size zero</h1><div style="font-size:0"><span style="display:inline-block;font-size:16px;width:50%">Left</span> <span style="display:inline-block;font-size:16px;width:50%">Right</span></div></main>' },
  marquee: { body: '<h1 class="pad">Ticker</h1><div style="overflow:hidden;white-space:nowrap"><div style="display:inline-block;padding-left:100%;animation:none">' + para.repeat(3) + '</div></div>' },
  prewrap: { body: '<main class="pad"><h1>Code</h1><pre style="overflow:auto;background:#f4f4f4;padding:12px">const veryLongLine = "' + 'x'.repeat(400) + '";</pre></main>' },
  'img-fluid': { body: '<main class="pad"><h1>Fluid image</h1><img alt="Wide photo" src="' + GIF + '" width="1600" height="400" style="max-width:100%;height:auto"><img alt="" src="' + GIF + '" width="10" height="10"><img src="' + GIF + '" role="presentation" width="10" height="10"><span aria-hidden="true"><img src="' + GIF + '" width="10" height="10"></span></main>' },
  'offcanvas-body': { css: 'body{overflow-x:hidden}', body: '<div style="position:relative"><nav id="menu" style="position:absolute;top:0;right:-300px;width:280px;height:400px;background:#222"><a href="/fp/" style="color:#fff;font-size:11px">Small link in a closed menu</a><button style="width:20px;height:20px">x</button></nav><main class="pad"><h1>Off canvas, body clips</h1><p>' + para + '</p></main></div>' },
  'details-open': { body: '<main class="pad"><h1>Open details</h1><details open><summary style="min-height:48px">More</summary><p>Shown text.</p><button style="min-width:48px;min-height:48px">ok</button></details></main>' },
};

/* ------------------------------------------------------------ /j/ : judgment calls. These ARE reported, on purpose. */
const J = {
  disabled: '<main class="pad"><h1>Disabled</h1><button disabled style="width:30px;height:30px;padding:0">No</button><p>' + para + '</p></main>',
  vw100: '<div class="bleed" style="width:100vw;background:#eef;padding:12px"><h1>Full bleed with 100vw</h1></div><main class="pad">' + ('<p>' + para + '</p>').repeat(40) + '</main>',
  'hidden-img': '<main class="pad"><h1>Image in a closed dialog</h1><p>' + para + '</p></main><div style="display:none"><img src="' + GIF + '"></div>',
  'accordion-open': '<main class="pad"><h1>Open accordion</h1><div style="height:auto;overflow:hidden"><p style="font-size:10px">Open small text</p><button style="width:20px;height:20px">x</button></div><details open><summary style="min-height:48px">More</summary><button style="width:20px;height:20px">z</button></details></main>',
  'offcanvas-open': '<nav id="menu" style="position:fixed;top:0;left:0;width:280px;height:100%;background:#222"><button style="width:20px;height:20px">x</button></nav><main class="pad"><h1>Open menu</h1></main>',
  'slide-wide': '<h1 class="pad">Wide without clipping</h1><div style="display:flex">' + cards(8) + '</div>',
  'one-px': '<div class="wide" style="width:calc(100% + 1px);height:40px;background:#c33"></div><p class="pad">One pixel too wide.</p>',
};

/* ------------------------------------------------------------ /seo/ : one page per SEO check */
const GOOD_TITLE = 'A perfectly fine page title';
const GOOD_DESC = 'This description is long enough to pass the check because it has more than fifty characters.';
const seoHead = (o = {}) => (o.desc === false ? '' : '<meta name="description" content="' + (o.desc || GOOD_DESC) + '">')
  + (o.canonical === false ? '' : '<link rel="canonical" href="' + (o.canonical === '' ? '' : 'http://localhost/seo/x') + '">')
  + (o.og === false ? '' : '<meta property="og:title" content="T"><meta property="og:description" content="D">' + (o.og === 'noimage' ? '' : '<meta property="og:image" content="/i.png">'))
  + (o.robots ? '<meta name="robots" content="' + o.robots + '">' : '')
  + (o.schema === false ? '' : '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"}</script>');
const seoDoc = (o = {}) => doc(o.title === undefined ? GOOD_TITLE + (o.n ? ' ' + o.n : '') : o.title, (o.h1 === undefined ? '<h1>One heading</h1>' : o.h1) + '<p>Text.</p>' + (o.body || ''), { head: seoHead(o), lang: o.lang, viewport: o.viewport });
const SEO = {
  good: {}, good2: { n: 'two' },
  'title-missing': { title: null }, 'title-empty': { title: '' }, 'title-short': { title: 'Too short' }, 'title-9': { title: '123456789' }, 'title-10': { title: '1234567890' },
  'title-65': { title: 'x'.repeat(65) }, 'title-66': { title: 'x'.repeat(66) }, 'title-entity': { title: 'Fish &amp; chips &#39;n&#39; more' },
  'desc-missing': { desc: false }, 'desc-49': { desc: 'd'.repeat(49) }, 'desc-50': { desc: 'd'.repeat(50) }, 'desc-165': { desc: 'd'.repeat(165) }, 'desc-166': { desc: 'd'.repeat(166) },
  'h1-none': { h1: '<h2>No main heading</h2>' }, 'h1-two': { h1: '<h1>One</h1><h1>Two</h1>' }, 'h1-empty': { h1: '<h1> </h1>' }, 'h1-nested': { h1: '<h1 class="a"><span>Nested <b>heading</b></span></h1>' },
  'lang-missing': { lang: false }, 'canonical-missing': { canonical: false }, 'canonical-empty': { canonical: '' },
  'viewport-missing': { viewport: false }, 'og-missing': { og: false }, 'og-noimage': { og: 'noimage' },
  'alt-missing': { body: '<img src="a.png"><img src="b.png" alt="b"><img src="c.png" alt="">' }, 'alt-ok': { body: '<img src="b.png" alt="b"><img src="c.png" alt=""><img alt src="d.png">' },
  noindex: { robots: 'noindex, nofollow' }, 'index-ok': { robots: 'index, follow' }, 'schema-missing': { schema: false },
  dup1: { title: 'The very same title twice' }, dup2: { title: 'The very same title twice' },
};

/* ------------------------------------------------------------ server */
function send(res, status, body, headers) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store' }, headers || {}));
  res.end(buf);
}

function handler(variant, port) {
  return (req, res) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    const host = String(req.headers.host || '');
    const scheme = variant === 6 ? 'https' : 'http';
    const otherHost = /^localhost/i.test(host) ? '127.0.0.1' : 'localhost';
    const other = scheme + '://' + otherHost + ':' + port;
    hits[host + p] = (hits[host + p] || 0) + 1;
    const html = (b, h, s) => send(res, s || 200, b, h);

    if (p === '/__hits') return send(res, 200, JSON.stringify(hits), { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    if (p === '/favicon.ico') return send(res, 204, '');

    if (p === '/robots.txt' || p === '/sitemap.xml') {
      const robots = p === '/robots.txt';
      if (variant === 1 || variant === 6) {
        return robots ? send(res, 200, 'User-agent: *\nAllow: /\nSitemap: ' + scheme + '://' + host + '/sitemap.xml\n', { 'Content-Type': 'text/plain' })
          : send(res, 200, '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            + ['/site/only-sitemap', '/site/about', '/site/files/doc.pdf'].map((x) => '<url><loc>' + scheme + '://' + host + x + '</loc></url>').join('')
            + '<url><loc><![CDATA[' + scheme + '://' + host + '/site/cdata-page]]></loc></url><url><loc>http://example.invalid/elsewhere</loc></url></urlset>', { 'Content-Type': 'application/xml' });
      }
      if (variant === 2) return html(doc('Soft 404', '<h1>App shell</h1>'));
      if (variant === 3) return robots ? send(res, 200, 'User-Agent: *\nDisallow: /\n', { 'Content-Type': 'text/plain' }) : send(res, 200, '<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>' + scheme + '://' + host + '/sitemap-1.xml</loc></sitemap></sitemapindex>', { 'Content-Type': 'application/xml' });
      if (variant === 4) return html(doc('Server error', '<h1>500</h1>'), null, 500);
      if (variant === 5) return undefined; // never answers
      return html(doc('Not found', '<h1>404</h1>'), null, 404);
    }

    if (p === '/' || p === '/ok') return html(doc('Craft ok', '<h1 id="title">Craft ok</h1><p id="host">' + host + '</p>' + list('', ['/d/', '/fp/', '/site/', '/seo/good'])));

    /* ---- checker cases */
    if (p === '/d/' || p === '/d') return html(doc('Checker cases', '<h1 class="pad">Checker cases</h1>' + list('/d/', Object.keys(D))));
    if (p.startsWith('/d/') && D[p.slice(3)]) return html(doc('Case ' + p.slice(3), D[p.slice(3)] + back('/d/')));
    if (p === '/fp/' || p === '/fp') return html(doc('Pattern cases', '<h1 class="pad">Pattern cases</h1>' + list('/fp/', Object.keys(FP))));
    if (p === '/j/' || p === '/j') return html(doc('Judgment cases', '<h1 class="pad">Judgment cases</h1>' + list('/j/', Object.keys(J))));
    if (p.startsWith('/j/') && J[p.slice(3)]) return html(doc('Judgment ' + p.slice(3), J[p.slice(3)] + back('/j/')));
    if (p.startsWith('/__hit/')) return html(doc('hits:' + (hits[decodeURIComponent(p.slice(7))] || 0), '<h1>hits</h1>'));
    if (p.startsWith('/fp/') && FP[p.slice(4)]) { const f = FP[p.slice(4)]; return html(doc('Pattern ' + p.slice(4), f.body + back('/fp/'), { css: f.css, dir: f.dir, lang: f.lang })); }

    /* ---- crawl cases */
    if (p === '/site' || p === '/site/') {
      return html(doc('Site home', '<h1 class="pad" id="top">Site home</h1><nav class="nav">'
        + '<a href="about/">About (relative, trailing slash)</a><a href="/site/about">About again (no slash)</a><a href="./team">Team (dot relative)</a><a href="../site/team/">Team again (dot dot)</a>'
        + '<a href="/site/q?x=1">Query one</a><a href="/site/q?x=2">Query two</a><a href="#top">Hash only</a><a href="/site/#frag">Self with hash</a>'
        + '<a href="/site/files/doc.pdf">A pdf</a><a href="/site/data.json">A json file</a><a href="/site/noext-download">A download without extension</a><a href="/site/text">Plain text without extension</a>'
        + '<a href="' + other + '/ok?from=site">Other origin</a><a href="http://example.invalid/x">External site</a><a href="mailto:a@example.invalid">Mail</a><a href="tel:+123">Phone</a><a href="javascript:void(0)">Script link</a>'
        + '<a href="/site/redir">Redirect inside</a><a href="/site/redir-out">Redirect out</a><a href="/site/missing">Missing</a><a href="/site/boom">Server error</a><a href="/site/jsredir">Script redirect</a>'
        + '<a href="/api/thing">Api</a><a href="/site/deep/a/b/">Deep</a><a href="/site/hang">Never finishes</a><a download href="/site/dl-attr">Download attribute</a></nav>'));
    }
    const sitePages = { '/site/about': 'About', '/site/team': 'Team', '/site/q': 'Query page', '/site/target': 'Redirect target', '/site/target2': 'Script target', '/site/deep/a/b': 'Deep page', '/site/only-sitemap': 'Only in the sitemap', '/site/cdata-page': 'Cdata page', '/site/dl-attr': 'Should not be visited' };
    const key = p.length > 1 ? p.replace(/\/+$/, '') : p;
    if (sitePages[key]) return html(doc(sitePages[key], '<h1 class="pad">' + sitePages[key] + '</h1><p class="pad" id="q">' + u.search + '</p>' + back('/site/')));
    if (p === '/site/redir') return send(res, 302, '', { Location: '/site/target' });
    if (p === '/site/redir-out') return send(res, 302, '', { Location: other + '/ok?from=redir' });
    if (p === '/site/missing') return html(doc('Not found', '<h1 class="pad">404</h1>'), null, 404);
    if (p === '/site/boom') return html(doc('Server error', '<h1 class="pad">500</h1>'), null, 500);
    if (p === '/site/jsredir') return html(doc('Moving', '<h1 class="pad">Moving</h1><script>location.replace("/site/target2")</script>'));
    if (p === '/site/text') return send(res, 200, 'just text', { 'Content-Type': 'text/plain' });
    if (p === '/site/data.json' || p === '/api/thing') return send(res, 200, '{"a":1}', { 'Content-Type': 'application/json' });
    if (p === '/site/files/doc.pdf') return send(res, 200, '%PDF-1.4', { 'Content-Type': 'application/pdf' });
    if (p === '/site/noext-download' || p === '/h/attach') return send(res, 200, 'b3 download marker', { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="b3-dl-marker.bin"' });
    if (p === '/site/hang' || p === '/h/hang') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.write('<!doctype html><html lang="en"><head><title>Hanging</title></head><body><h1>Half a page'); return undefined; }
    if (p === '/h/slow') { setTimeout(() => html(doc('Slow page', '<h1 id="title">Slow page</h1>')), Math.min(20000, Number(u.searchParams.get('ms')) || 3000)); return undefined; }

    /* ---- SEO cases */
    if (p.startsWith('/seo/')) {
      const k = p.slice(5);
      if (SEO[k]) return html(seoDoc(SEO[k]));
      if (k === 'nohead') return html('<html lang="en"><title>' + GOOD_TITLE + ' nohead</title><meta name="description" content="' + GOOD_DESC + '"><meta name="viewport" content="width=device-width"><h1>Heading</h1></html>');
      if (k === 'json') return send(res, 200, '{"title":"not a page"}', { 'Content-Type': 'application/json' });
      if (k === 'image') return send(res, 200, Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64'), { 'Content-Type': 'image/gif' });
      if (k === 'notype') { res.writeHead(200, {}); return res.end(seoDoc({ n: 'notype' })); }
      if (k === '404') return html(seoDoc({ n: 'gone' }), null, 404);
      if (k === '500') return html(seoDoc({ n: 'broken' }), null, 500);
      if (k === 'hang') return undefined;
      if (k === 'redir') return send(res, 302, '', { Location: '/seo/good' });
      if (k === 'redir-out') return send(res, 302, '', { Location: other + '/seo/good2?from=seo-redir' });
      if (k === 'redir-loop') return send(res, 302, '', { Location: '/seo/redir-loop' });
      if (k === 'huge') { // the head is fine, then 6 MB of text with a second h1 at the very end (beyond the 3 MB that is read)
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.write(seoDoc({ n: 'huge' }).replace('</body></html>', ''));
        const chunk = '<p>' + 'x'.repeat(65000) + '</p>';
        let n = 0;
        const go = () => { while (n < 95) { n++; if (!res.write(chunk)) return res.once('drain', go); } res.end('<h1>Second heading far away</h1></body></html>'); };
        return go();
      }
      if (k === 'endless') { // never ends: 64 KB every 20 ms
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.write(seoDoc({ n: 'endless' }).replace('</body></html>', ''));
        const t = setInterval(() => { try { res.write('<p>' + 'y'.repeat(65000) + '</p>'); } catch (e) { clearInterval(t); } }, 20);
        res.on('close', () => clearInterval(t));
        return undefined;
      }
    }

    /* ---- preview cases */
    if (p.startsWith('/ov/')) {
      const k = p.slice(4);
      const box = k === 'w500' ? 'width:500px' : 'width:calc(100% + ' + (Number(k) || 0) + 'px)';
      return html(doc('Overflow ' + k, '<div id="box" style="' + box + ';height:60px;background:#c33"></div><p id="note" class="pad">overflow case ' + k + '</p>'));
    }
    if (p === '/bk') return html(doc('Breaks', '<div id="box" class="x"></div><p class="pad">Overflows below 400 and from 600 to 799.</p>', { css: '.x{height:60px;background:#39c}@media (max-width:399px){.x{width:calc(100% + 50px)}}@media (min-width:600px) and (max-width:799px){.x{width:calc(100% + 30px)}}@media (min-width:64em){.x{background:#3c9}}' }));
    if (p === '/h/xfo') return html(doc('Strict headers', '<h1 id="title">Strict headers</h1><p id="target" class="pad">Element to highlight</p><button style="width:20px;height:20px" id="tiny">x</button>'), { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'sha256-0'; frame-ancestors 'none'; script-src 'none'" });
    if (p === '/h/redirect-out') return send(res, 302, '', { Location: other + '/ok?from=preview' });
    if (p === '/h/redirect-in') return send(res, 302, '', { Location: '/ok?from=redirect-in' });
    if (p === '/h/escape') {
      return html(doc('Escape', '<h1 id="title">Escape</h1><script>'
        + 'var r={};try{r.topIsSelf=window.top===window}catch(e){r.topIsSelf="ERR "+e.message}try{r.parentIsSelf=window.parent===window}catch(e){r.parentIsSelf="ERR"}'
        + 'r.opener=String(window.opener);r.zot=typeof window.zot;r.require=typeof require;r.process=typeof process;r.module=typeof module;r.electron=typeof window.electron;r.ipc=typeof window.ipcRenderer;r.buffer=typeof Buffer;r.global=typeof global;'
        + 'try{window.top.postMessage({b3:"from-guest"},"*");r.posted=true}catch(e){r.posted="ERR "+e.message}try{window.parent.postMessage({b3:"from-guest-parent"},"*")}catch(e){}'
        + 'try{r.topHref=String(window.top.location.href)}catch(e){r.topHref="ERR"}try{r.frameElement=String(window.frameElement)}catch(e){r.frameElement="ERR"}'
        + 'window.__r=r;document.title="escape-done";</script>'));
    }
    if (p === '/h/perms') {
      return html(doc('Permissions', '<h1 id="title">Permissions</h1><script>'
        + 'var r={};window.__r=r;var left=3;var fin=function(){if(--left===0)document.title="perms-done"};'
        + 'try{navigator.geolocation.getCurrentPosition(function(){r.geo="GRANTED";fin()},function(e){r.geo="denied:"+e.code;fin()},{timeout:4000})}catch(e){r.geo="ERR "+e.message;fin()}'
        + 'try{Notification.requestPermission().then(function(v){r.notify=v;fin()},function(e){r.notify="ERR "+e.message;fin()})}catch(e){r.notify="ERR "+e.message;fin()}'
        + 'try{navigator.mediaDevices.getUserMedia({video:true,audio:true}).then(function(s){r.media="GRANTED";try{s.getTracks().forEach(function(t){t.stop()})}catch(e){}fin()},function(e){r.media=e.name;fin()})}catch(e){r.media="ERR "+e.message;fin()}'
        + 'setTimeout(function(){document.title="perms-done"},6000);</script>'));
    }
    if (p === '/h/popup') {
      return html(doc('Popups', '<h1 id="title">Popups</h1><a id="blank" class="back" target="_blank" href="/ok?from=blank">New tab link</a><script>'
        + 'var r={};window.__r=r;try{var w=window.open("/ok?from=open","_blank");r.open=w===null?"null":typeof w}catch(e){r.open="ERR "+e.message}'
        + 'try{var w2=window.open("/ok?from=open2","b3win","width=200,height=200");r.open2=w2===null?"null":typeof w2}catch(e){r.open2="ERR "+e.message}'
        + 'try{document.getElementById("blank").click();r.clicked=true}catch(e){r.clicked="ERR"}document.title="popup-done";</script>'));
    }
    if (p === '/h/download') return html(doc('Downloads', '<h1 id="title">Downloads</h1><a id="dl" class="back" href="/h/attach" download="b3-dl-marker.bin">Download</a><a id="nav" class="back" href="/h/attach">Attachment</a>'));
    if (p === '/h/dialogs') {
      return html(doc('Dialogs', '<h1 id="title">Dialogs</h1><p id="out"></p><script>'
        + 'window.__r={n:0};window.__dialogs=function(times){var r=window.__r;var t0=Date.now();for(var i=0;i<times;i++){alert("b3 alert "+i);r.confirm=confirm("b3 confirm");r.prompt=prompt("b3 prompt","x");r.n++}r.ms=Date.now()-t0;return r};'
        + (u.searchParams.get('auto') ? 'window.__dialogs(' + (Number(u.searchParams.get('auto')) || 1) + ');document.title="dialogs-done";' : '') + '</script>'));
    }
    if (p === '/h/unload') return html(doc('Unload guard', '<h1 id="title">Unload guard</h1><button id="b" class="back">Click me</button><script>window.__n=0;window.addEventListener("beforeunload",function(e){window.__n++;e.preventDefault();e.returnValue="stay";return "stay"});</script>'));
    // The old style: a handler property that returns a string. It also saves a draft, which must still happen when the page is left.
    if (p === '/h/unload2') return html(doc('Unload guard 2', '<h1 id="title">Unload guard 2</h1><button id="b" class="back">Click me</button><script>window.onbeforeunload=function(){try{localStorage.setItem("b3draft",String(Date.now()))}catch(e){}return "You have unsaved changes"};</script>'));
    // An endless loop in an inline script: the page never finishes loading (did-stop-loading never comes).
    if (p === '/h/loopnow') return html(doc('Loop while loading', '<h1 id="title">Loop while loading</h1><script>document.title="looping-now";for(;;){}</script><p>never</p>'));
    if (p === '/h/loop') return html(doc('Busy loop', '<h1 id="title">Busy loop</h1><script>setTimeout(function(){document.title="looping";setTimeout(function(){for(;;){}},50)},' + (Number(u.searchParams.get('after')) || 600) + ');</script>'));
    if (p === '/h/eat') return html(doc('Memory eater', '<h1 id="title">Memory eater</h1><script>window.__eat=function(){var a=[];for(;;){a.push(new Array(1e6).fill(1.5))}};</script>'));
    if (p === '/h/tiny') return html(doc('Tiny', '<p>frame ' + (u.searchParams.get('i') || '') + '</p>'));
    if (p === '/h/frames') return html(doc('Frames', '<h1 id="title">Frames</h1><div style="display:flex;flex-wrap:wrap">' + Array.from({ length: 200 }, (_, i) => '<iframe title="f' + i + '" src="/h/tiny?i=' + i + '" style="width:60px;height:40px;border:0"></iframe>').join('') + '</div><script>var n=0;var fr=document.querySelectorAll("iframe");for(var i=0;i<fr.length;i++)fr[i].addEventListener("load",function(){n++;window.__loaded=n;if(n===200)document.title="frames-done"});</script>'));
    if (p === '/h/big') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.write(doc('Big page', '<h1 id="title">Big page</h1>').replace('</body></html>', ''));
      const row = '<p>' + 'lorem ipsum dolor sit amet '.repeat(37) + '</p>\n'; // about 1 KB
      const block = row.repeat(1024); // about 1 MB
      let n = 0;
      const go = () => { while (n < 50) { n++; if (!res.write(block)) return res.once('drain', go); } res.end('<p id="end">end of the big page</p><script>document.title="big-done"</script></body></html>'); };
      return go();
    }
    return html(doc('Not found', '<h1 class="pad" id="title">Craft 404</h1>' + back('/')), null, 404);
  };
}

let tls = null;
try {
  const selfsigned = require(path.join(__dirname, '..', 'compound', 'node_modules', 'selfsigned'));
  const pems = selfsigned.generate([{ name: 'commonName', value: 'localhost' }], { days: 30, keySize: 2048 });
  tls = { key: pems.private, cert: pems.cert };
} catch (e) { console.log('no https variant: ' + e.message); }

let open = 0;
for (let v = 0; v <= 6; v++) {
  const port = base + v;
  if (v === 6 && !tls) continue;
  const srv = v === 6 ? https.createServer(tls, handler(v, port)) : http.createServer(handler(v, port));
  srv.on('error', (e) => { console.error('craft: port ' + port + ' failed: ' + e.message); process.exit(1); });
  srv.listen(port, () => { open++; if (open === (tls ? 7 : 6)) console.log('craft ready on http://localhost:' + base); });
}
