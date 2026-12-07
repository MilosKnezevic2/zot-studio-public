// Basic on-page SEO checks for the pages of a local site. Reads the HTML only; changes nothing.
const TIMEOUT = 8000;
const MAX_HTML = 3 * 1024 * 1024;
const MAX_HOPS = 5;

// Only the person's own machine and local network: this check is for the site they are building.
const LOCAL_HOST = /^(localhost|[\w-]+\.localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|\[::1\])$/i;

/** `{ ok, origin }` or `{ ok: false, error }`. Only http(s) addresses of this computer or the local network pass. */
function parseBase(baseUrl) {
  let u;
  try { u = new URL(String(baseUrl)); } catch { return { ok: false, error: 'The site address is not valid.' }; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) return { ok: false, error: 'The site address is not valid.' };
  if (u.username || u.password) return { ok: false, error: 'The site address is not valid.' };
  if (!LOCAL_HOST.test(u.hostname)) return { ok: false, error: 'Only a site on this computer or your local network can be checked.' };
  return { ok: true, origin: u.origin };
}

// Reads at most MAX_HTML bytes, then lets go of the connection (a page that never ends must not fill the memory).
async function readCapped(res) {
  if (!res.body || typeof res.body.getReader !== 'function') return { text: (await res.text()).slice(0, MAX_HTML), truncated: false };
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.byteLength;
    if (size >= MAX_HTML) { truncated = true; try { await reader.cancel(); } catch { /* already closed */ } break; }
  }
  return { text: Buffer.concat(parts.map(p => Buffer.from(p.buffer, p.byteOffset, p.byteLength))).subarray(0, MAX_HTML).toString('utf8'), truncated };
}

async function get(url, origin) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    let cur = url;
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const res = await fetch(cur, { signal: ctl.signal, redirect: 'manual', headers: { 'user-agent': 'ZotStudio-SEO-check' } });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (loc) {
        try { if (res.body) await res.body.cancel(); } catch { /* nothing to drop */ }
        let next;
        try { next = new URL(loc, cur); } catch { return { status: 0, text: '', error: 'redirects to an address that is not valid' }; }
        // A redirect is followed only inside the site that is being checked.
        if (origin && next.origin !== origin) return { status: 0, text: '', error: `redirects to another website (${next.origin.slice(0, 80)})` };
        cur = next.href;
        continue;
      }
      const body = await readCapped(res);
      return { status: res.status, text: body.text, truncated: body.truncated, type: res.headers.get('content-type') || '' };
    }
    return { status: 0, text: '', error: 'redirects too many times' };
  } catch (e) {
    return { status: 0, text: '', error: ctl.signal.aborted || (e && e.name === 'AbortError') ? 'took too long to answer' : 'could not be reached' };
  } finally { clearTimeout(t); try { ctl.abort(); } catch { /* done */ } }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s || '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
  if (e[0] !== '#') return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  try { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; } catch { return m; }
});
const strip = (s) => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// Every opening tag with this name as `{ tag, start, end }`. One pass over the text, also for broken markup
// (a regular expression here takes seconds on a page with thousands of unclosed tags). ">" inside a quoted value is fine.
function openTags(html, name, max) {
  const out = [];
  const re = new RegExp('<' + name + '(?=[\\s/>])', 'gi');
  let m;
  while ((m = re.exec(html)) && out.length < (max || 5000)) {
    let i = m.index + m[0].length, q = '', last = '', end = -1;
    for (; i < html.length; i++) {
      const ch = html[i];
      if (q) { if (ch === q) { q = ''; last = ch; } continue; }
      if ((ch === '"' || ch === "'") && last === '=') q = ch;
      else if (ch === '>') { end = i; break; }
      if (ch !== ' ' && ch !== '\n' && ch !== '\t' && ch !== '\r') last = ch;
    }
    if (end < 0) break; // never closed: the rest is not markup
    out.push({ tag: html.slice(m.index, end + 1), start: m.index, end: end + 1 });
    re.lastIndex = end + 1;
  }
  return out;
}
const tagsOf = (html, name) => openTags(html, name).map(t => t.tag);
// The content of every <name>...</name>, in order.
function contents(html, name, max) {
  const out = [];
  const close = new RegExp('</' + name + '\\s*>', 'gi');
  let from = 0;
  for (const t of openTags(html, name, max)) {
    if (t.start < from) continue; // inside the previous one
    close.lastIndex = t.end;
    const c = close.exec(html);
    if (!c) break;
    out.push(html.slice(t.end, c.index));
    from = c.index + c[0].length;
  }
  return out;
}
// The text without comments and without the content of scripts, styles and templates: that markup is not on the page.
function visibleMarkup(html) {
  const re = /<!--|<(script|style|template|noscript|textarea)(?=[\s/>])/gi;
  let out = '', pos = 0, m;
  while ((m = re.exec(html))) {
    const close = m[1] ? new RegExp('</' + m[1] + '\\s*>', 'gi') : /-->/g;
    close.lastIndex = m.index + m[0].length;
    const c = close.exec(html);
    out += html.slice(pos, m.index);
    if (!c) { pos = html.length; break; }
    pos = c.index + c[0].length;
    re.lastIndex = pos;
  }
  return out + html.slice(pos);
}
function stripComments(html) {
  let out = '', pos = 0;
  for (;;) {
    const a = html.indexOf('<!--', pos);
    if (a < 0) break;
    out += html.slice(pos, a);
    const b = html.indexOf('-->', a + 4);
    if (b < 0) { pos = html.length; break; }
    pos = b + 3;
  }
  return out + html.slice(pos);
}
/** The attributes of one tag as `{ name: value }` (names in lower case, first one wins, no value = ''). */
function attrs(tag) {
  const out = {};
  const body = String(tag || '').replace(/^<\/?[a-zA-Z][\w:-]*/, '').replace(/\/?>$/, '');
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  let guard = 0;
  while ((m = re.exec(body)) && guard++ < 200) {
    const k = m[1].toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return out;
}
const attr = (tag, name) => { const a = attrs(tag); return Object.prototype.hasOwnProperty.call(a, name) ? a[name] : ''; };
function meta(metas, key, val) { const t = metas.find(a => String(a[key] || '').trim().toLowerCase() === val); return t ? decode(t.content || '').trim() : ''; }

function checkPage(html, path) {
  html = String(html || '');
  const noComments = stripComments(html);
  const seen = visibleMarkup(html);
  const headIn = contents(noComments, 'head', 1)[0];
  const head = headIn === undefined ? noComments : headIn;
  const title = strip(contents(head, 'title', 1)[0]);
  const metas = tagsOf(head, 'meta').map(attrs);
  const desc = meta(metas, 'name', 'description');
  const h1 = contents(seen, 'h1').map(strip).filter(Boolean);
  const lang = attr(tagsOf(noComments, 'html')[0] || '', 'lang').trim();
  const canonical = tagsOf(head, 'link').map(attrs).find(l => /(^|\s)canonical(\s|$)/i.test(l.rel || ''));
  const viewport = meta(metas, 'name', 'viewport');
  const robots = meta(metas, 'name', 'robots');
  const imgs = tagsOf(seen, 'img').map(attrs);
  const noAlt = imgs.filter(i => !Object.prototype.hasOwnProperty.call(i, 'alt')).length;
  const jsonld = tagsOf(noComments, 'script').some(s => /^application\/ld\+json$/i.test(attr(s, 'type').trim()));
  // An app shell (Vite + React, Vue, ...): the server sends an empty page and scripts build it in the browser. Headings
  // made that way exist on screen but not in this HTML: say so instead of a bare "no h1" that looks plainly wrong.
  // (Only short bodies are looked at: stripping tags from megabytes of broken markup is slow and a shell is small.)
  const isShell = () => {
    const bodyIn = contents(seen, 'body', 1)[0];
    const b = bodyIn === undefined ? '' : bodyIn;
    if (!b || b.length > 4000) return false;
    return strip(b).length < 40 && tagsOf(noComments, 'script').some(s => /\bsrc\s*=/i.test(s));
  };
  const shell = !h1.length && isShell();
  const c = [];
  const add = (id, label, ok, detail) => c.push({ id, label, ok: !!ok, detail: ok ? '' : detail });
  add('title', 'Page title', title.length >= 10 && title.length <= 65, !title ? 'missing' : `${title.length} characters, aim for 10 to 65`);
  add('description', 'Meta description', desc.length >= 50 && desc.length <= 165, !desc ? 'missing' : `${desc.length} characters, aim for 50 to 165`);
  add('h1', 'Exactly one main heading (h1)', h1.length === 1, h1.length ? `${h1.length} h1 headings` : shell ? 'no h1 in the HTML the server sends (this page is built by JavaScript in the browser; search engines that do not run scripts see no heading)' : 'no h1');
  add('lang', 'Language set on the page', !!lang, 'the html tag has no lang attribute');
  add('canonical', 'Canonical address', !!canonical && !!String(canonical.href || '').trim(), 'no canonical link');
  add('viewport', 'Mobile viewport', /width\s*=\s*device-width/i.test(viewport), 'no viewport meta tag');
  add('og', 'Social sharing tags', !!meta(metas, 'property', 'og:title') && !!meta(metas, 'property', 'og:description') && !!meta(metas, 'property', 'og:image'), 'og:title, og:description or og:image is missing');
  add('alt', 'Images have alt text', noAlt === 0, `${noAlt} of ${imgs.length} images have no alt`);
  add('index', 'Page can be indexed', !/noindex|(^|[\s,])none([\s,]|$)/i.test(robots), 'robots meta says noindex');
  add('schema', 'Structured data', jsonld, 'no JSON-LD found');
  return { path, title, checks: c };
}

/** True when robots.txt tells every crawler to stay away from the whole site (`User-agent: *` + `Disallow: /`, no Allow). */
function robotsBlocksAll(text) {
  let agents = [], inRules = false, star = false, blocked = false, allowed = false;
  const close = () => { if (star && blocked && !allowed) return true; return false; };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (inRules) { if (close()) return true; agents = []; inRules = false; blocked = false; allowed = false; }
      agents.push(val);
      star = agents.includes('*');
    } else if (key === 'disallow' || key === 'allow') {
      inRules = true;
      if (key === 'disallow' && val === '/') blocked = true;
      if (key === 'allow' && val) allowed = true;
    }
  }
  return close();
}

async function scan(payload) {
  const { baseUrl, paths } = payload && typeof payload === 'object' ? payload : {};
  const base = parseBase(baseUrl);
  if (!base.ok) return base;
  const origin = base.origin;
  const list = [...new Set((Array.isArray(paths) && paths.length ? paths : ['/']).filter(p => typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\') && p.length <= 2000))].slice(0, 30);
  if (!list.length) return { ok: false, error: 'No pages to check.' };
  const pages = [];
  const failed = [];
  for (let i = 0; i < list.length; i += 4) {
    await Promise.all(list.slice(i, i + 4).map(async p => {
      const r = await get(origin + p, origin);
      if (r.status >= 200 && r.status < 300 && /html/i.test(r.type || 'html')) { const pg = checkPage(r.text, p); if (r.truncated) pg.truncated = true; pages.push(pg); }
      else failed.push({ path: p, msg: r.error || (r.status >= 200 && r.status < 300 ? 'is not a web page' : `answered ${r.status}`) });
    }));
  }
  failed.sort((a, b) => list.indexOf(a.path) - list.indexOf(b.path));
  if (!pages.length) return { ok: false, error: failed.length ? `No page could be read (${failed[0].path} ${failed[0].msg}).` : 'No pages to check.' };
  pages.sort((a, b) => list.indexOf(a.path) - list.indexOf(b.path));
  const site = [];
  const [robots, sitemap] = await Promise.all([get(origin + '/robots.txt', origin), get(origin + '/sitemap.xml', origin)]);
  const why = (r, shape) => (r.status === 200 ? shape : r.error ? r.error : r.status === 404 ? 'not found' : `answered ${r.status}`);
  // A robots file is plain text with rules; an app that answers every address with its HTML page does not have one.
  const robotsOk = robots.status === 200 && /^\s*user-agent\s*:/im.test(robots.text) && !/^\s*<(!doctype|html)/i.test(robots.text);
  const blocksAll = robotsOk && robotsBlocksAll(robots.text);
  site.push({ id: 'robots', label: 'robots.txt', ok: robotsOk && !blocksAll, detail: blocksAll ? 'tells search engines to stay away from every page (Disallow: /)' : why(robots, 'does not look like a robots file') });
  site.push({ id: 'sitemap', label: 'sitemap.xml', ok: sitemap.status === 200 && /<(urlset|sitemapindex)[\s>]/i.test(sitemap.text), detail: why(sitemap, 'does not look like a sitemap') });
  const dupe = (key, label) => {
    const seen = new Map();
    for (const p of pages) { const v = key(p); if (v) seen.set(v, [...(seen.get(v) || []), p.path]); }
    const d = [...seen.values()].filter(v => v.length > 1);
    site.push({ id: 'unique-' + label, label: `Every page has its own ${label}`, ok: d.length === 0, detail: d.length ? `same ${label} on ${d[0].slice(0, 3).join(', ')}` : '' });
  };
  if (pages.length > 1) dupe(p => p.title, 'title');
  for (const s of site) if (s.ok) s.detail = '';
  const all = [...site, ...pages.flatMap(p => p.checks)];
  const passed = all.filter(c => c.ok).length;
  return { ok: true, score: Math.round((passed / all.length) * 100), passed, total: all.length, pages, site, failed };
}

function register(handle) { handle('seo:scan', async (payload) => { try { return await scan(payload); } catch (e) { return { ok: false, error: 'The SEO check could not run: ' + String((e && e.message) || e).slice(0, 200) }; } }); }
module.exports = { register, scan, checkPage, parseBase, robotsBlocksAll };
