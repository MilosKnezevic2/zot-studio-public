// Layout checks that run inside a same-origin preview document, plus a scanner that walks every page
// of the site at every saved device width. Pure DOM, no React. Nothing in here may throw to the caller.
import { fakeSiteHtml, SITE_PAGES, pagePath } from './fakeSite.js';

const TAP_MIN = 44;
const TEXT_MIN = 12;
const TOUCH_MAX_W = 1023; // widths up to this are treated as touch devices

const clip = (s, n = 34) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};

function textOf(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const lab = el.closest('label');
    const own = lab ? [...lab.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ') : '';
    return clip(own || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '');
  }
  const aria = el.getAttribute('aria-label');
  if (aria) return clip(aria);
  const head = /^h[1-6]$/.test(tag) ? null : el.querySelector && el.querySelector('h1,h2,h3,h4,h5,h6');
  return clip((head || el).textContent || el.getAttribute('alt') || '');
}

function kindOf(el) {
  const tag = el.tagName.toLowerCase();
  const cls = ' ' + (el.getAttribute('class') || '') + ' ';
  if (tag === 'button' || /\sbtn[\s-]/.test(cls) || el.getAttribute('role') === 'button') return 'Button';
  if (tag === 'a') return 'Link';
  if (/^h[1-6]$/.test(tag)) return 'Heading';
  if (tag === 'img' || tag === 'svg' || tag === 'picture' || tag === 'video') return 'Image';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return 'Field';
  if (tag === 'table') return 'Table';
  if (tag === 'nav') return 'Menu';
  if (/\scard\s/.test(cls)) return 'Card';
  if (/\sgrid\s/.test(cls)) return 'Grid';
  if (tag === 'p' || tag === 'span' || tag === 'li' || tag === 'small' || tag === 'td' || tag === 'dd' || tag === 'dt' || tag === 'label') return 'Text';
  return 'Block';
}

export function selectorOf(el) {
  const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
  return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
}

// A path that finds the same element again after the page is reloaded.
export function cssPath(el) {
  const parts = [];
  let e = el;
  while (e && e.nodeType === 1 && e.tagName.toLowerCase() !== 'body' && parts.length < 24) {
    const tag = e.tagName.toLowerCase();
    let i = 1, s = e;
    while ((s = s.previousElementSibling)) if (s.tagName === e.tagName) i++;
    parts.unshift(`${tag}:nth-of-type(${i})`);
    e = e.parentElement;
  }
  return 'body > ' + parts.join(' > ');
}

export function labelOf(el) {
  const kind = kindOf(el);
  const text = textOf(el);
  return text && kind !== 'Grid' && kind !== 'Block' ? `${kind} “${text}”` : `${kind} ${selectorOf(el)}`;
}

function isClipped(el, cw, win) {
  let p = el.parentElement;
  while (p && p !== el.ownerDocument.body) {
    const ox = win.getComputedStyle(p).overflowX;
    if (ox !== 'visible' && p.getBoundingClientRect().right <= cw + 1) return true;
    p = p.parentElement;
  }
  return false;
}

/**
 * Returns { layoutW, overflow, issues[] } plus the short lists the Lab side panel shows.
 * issue = { type, sev: 'error'|'warn', label, sel, path, msg, amount, count }
 */
export function audit(doc, { touch = true, mark = false } = {}) {
  const empty = { layoutW: 0, overflow: 0, issues: [], culprits: [], taps: [], smallText: 0, zoomInputs: 0, noAlt: 0 };
  try {
    if (!doc || !doc.body || !doc.defaultView) return empty;
    const win = doc.defaultView;
    const root = doc.documentElement;
    const cw = root.clientWidth;
    if (!cw) return empty;
    const overflow = Math.max(0, root.scrollWidth - cw);
    const issues = [];
    const seen = new Map();
    const push = (el, type, sev, msg, amount) => {
      const label = labelOf(el);
      const key = type + '|' + label;
      const prev = seen.get(key);
      if (prev) { prev.count++; if (amount > prev.amount) { prev.amount = amount; prev.msg = msg; } return prev; }
      const it = { type, sev, label, sel: selectorOf(el), path: cssPath(el), msg, amount: amount || 0, count: 1 };
      seen.set(key, it); issues.push(it);
      return it;
    };
    if (mark) doc.querySelectorAll('[data-zs]').forEach(e => e.removeAttribute('data-zs'));

    // 1. What makes the page scroll sideways: the outermost elements that stick out.
    const culprits = [];
    if (overflow > 0) {
      const out = new Set();
      const all = doc.body.querySelectorAll('*');
      for (const e of all) {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right > cw + 1) out.add(e);
      }
      const roots = [...out].filter(e => !out.has(e.parentElement) && !isClipped(e, cw, win));
      const byParent = new Map();
      for (const e of roots) { const p = e.parentElement; if (!byParent.has(p)) byParent.set(p, []); byParent.get(p).push(e); }
      for (const [parent, kids] of byParent) {
        const disp = parent && parent !== doc.body ? win.getComputedStyle(parent).display : '';
        const container = kids.length > 1 || /grid|flex/.test(disp);
        const target = container && parent && parent !== doc.body ? parent : kids[0];
        const by = Math.round(Math.max(...kids.map(k => k.getBoundingClientRect().right)) - cw);
        const tr = target.getBoundingClientRect();
        const msg = target !== kids[0]
          ? `content is ${by}px wider than the screen`
          : tr.width > cw ? `is ${Math.round(tr.width)}px wide on a ${cw}px screen` : `sticks out ${by}px past the right edge`;
        const it = push(target, 'overflow', 'error', msg, by);
        if (it.count === 1) culprits.push({ label: it.label, by });
        if (mark) (target !== kids[0] ? kids : [target]).forEach(k => k.setAttribute('data-zs', 'overflow'));
      }
      if (!culprits.length) {
        issues.push({ type: 'overflow', sev: 'error', label: 'Page', sel: 'html', path: 'body', msg: `scrolls sideways by ${overflow}px`, amount: overflow, count: 1 });
        culprits.push({ label: 'Page', by: overflow });
      }
    }

    // 2. Headings that break badly.
    doc.querySelectorAll('h1,h2,h3').forEach(e => {
      const cs = win.getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const fs = parseFloat(cs.fontSize) || 16;
      const lh = parseFloat(cs.lineHeight) || fs * 1.2;
      const lines = Math.round(r.height / lh);
      if (cs.wordBreak === 'break-all' && lines > 1) push(e, 'break', 'error', 'breaks in the middle of words (word-break: break-all)', lines);
      else if (lines >= 5) push(e, 'toobig', 'warn', `is too large here: ${Math.round(fs)}px text wraps onto ${lines} lines`, lines);
    });

    // 3. Things that are too small to tap.
    const taps = [];
    if (touch) {
      doc.querySelectorAll('a,button,input,select,textarea,[role=button]').forEach(e => {
        if (e.getAttribute('type') === 'hidden') return;
        const r = e.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        if (r.width >= TAP_MIN && r.height >= TAP_MIN) return;
        const size = `${Math.round(r.width)}×${Math.round(r.height)}`;
        const it = push(e, 'tap', 'warn', `is only ${size}px, too small to tap (needs ${TAP_MIN}×${TAP_MIN})`, TAP_MIN - Math.min(r.width, r.height));
        if (it.count === 1) taps.push({ label: it.label, size });
        if (mark && !e.hasAttribute('data-zs')) e.setAttribute('data-zs', 'tap');
      });
    }

    // 4. Text that is too small to read.
    let smallText = 0;
    doc.querySelectorAll('p,li,a,span,small,dd,dt,td,label,div').forEach(e => {
      if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
      const fs = parseFloat(win.getComputedStyle(e).fontSize);
      if (!(fs < TEXT_MIN)) return;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) return;
      smallText++;
      push(e, 'small', 'warn', `is ${Math.round(fs * 10) / 10}px, too small to read (needs ${TEXT_MIN}px)`, TEXT_MIN - fs);
    });

    // 5. iPhone zooms the page when a field with small text gets focus.
    let zoomInputs = 0;
    doc.querySelectorAll('input,select,textarea').forEach(e => {
      if (e.getAttribute('type') === 'hidden') return;
      const fs = parseFloat(win.getComputedStyle(e).fontSize);
      if (!(fs < 16)) return;
      zoomInputs++;
      if (touch) push(e, 'zoom', 'warn', `uses ${Math.round(fs)}px text: iPhone zooms the whole page when it is tapped (needs 16px)`, 16 - fs);
    });

    // 6. Images without a text alternative.
    const noAltEls = doc.querySelectorAll('img:not([alt])');
    noAltEls.forEach(e => push(e, 'alt', 'warn', 'has no alt text', 1));

    return { layoutW: cw, overflow, issues, culprits: culprits.slice(0, 8), taps, smallText, zoomInputs, noAlt: noAltEls.length };
  } catch (e) {
    return { ...empty, failed: String((e && e.message) || e) };
  }
}

const raf = () => new Promise(r => requestAnimationFrame(() => r()));

function loadInto(frame, html, timeout = 4000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; reject(new Error('The page did not finish loading')); } }, timeout);
    frame.onload = () => { if (done) return; done = true; clearTimeout(t); resolve(); };
    frame.srcdoc = html;
  });
}

/**
 * Loads every page once and measures it at every width.
 * Returns merged issues: one row per (page, problem), with the list of widths where it happens.
 * `ctl.cancelled = true` stops it early.
 */
export async function scanSite({ variant = 'after', widths = [], base = '/', pages = SITE_PAGES, onProgress, ctl = {} }) {
  const ws = [...new Set(widths.map(w => Math.round(+w)).filter(w => w >= 200 && w <= 4000))].sort((a, b) => a - b);
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden;pointer-events:none';
  const frame = document.createElement('iframe');
  frame.setAttribute('tabindex', '-1');
  frame.style.cssText = 'border:0;height:900px;width:400px';
  host.appendChild(frame);
  document.body.appendChild(host);
  const merged = new Map();
  const failed = [];
  let step = 0;
  const total = Math.max(1, pages.length * Math.max(1, ws.length));
  try {
    for (const pg of pages) {
      if (ctl.cancelled) break;
      const path = pagePath(base, pg.route);
      try {
        await loadInto(frame, fakeSiteHtml({ variant, page: pg.route }));
      } catch (e) {
        failed.push({ route: pg.route, path, msg: String(e.message || e) });
        step += ws.length;
        continue;
      }
      for (const w of ws) {
        if (ctl.cancelled) break;
        frame.style.width = w + 'px';
        void frame.offsetWidth;
        const res = audit(frame.contentDocument, { touch: w <= TOUCH_MAX_W });
        for (const it of res.issues) {
          const key = pg.route + '|' + it.type + '|' + it.label;
          const prev = merged.get(key);
          if (prev) {
            prev.widths.push(w);
            if (it.amount > prev.amount) { prev.amount = it.amount; prev.msg = it.msg; prev.worstW = w; }
            prev.count = Math.max(prev.count, it.count);
          } else merged.set(key, { ...it, id: key, route: pg.route, path, title: pg.title, widths: [w], worstW: w, sitePath: it.path });
        }
        step++;
        if (onProgress) onProgress(step / total);
      }
      await raf();
    }
  } finally {
    host.remove();
  }
  const order = { overflow: 0, break: 1, toobig: 2, tap: 3, zoom: 4, small: 5, alt: 6 };
  const routeIdx = Object.fromEntries(pages.map((p, i) => [p.route, i]));
  const issues = [...merged.values()].sort((a, b) =>
    (routeIdx[a.route] - routeIdx[b.route]) || ((a.sev === 'error' ? 0 : 1) - (b.sev === 'error' ? 0 : 1)) || ((order[a.type] ?? 9) - (order[b.type] ?? 9)));
  return { issues, failed, pages: pages.length, widths: ws, cancelled: !!ctl.cancelled };
}

// "360, 393 px" or "360 to 430 px" when it is a run of every tested width.
export function widthsText(list, all) {
  const ws = [...list].sort((a, b) => a - b);
  if (!ws.length) return '';
  if (all && ws.length === all.length && ws.length > 2) return 'every size';
  if (ws.length > 3) return `${ws[0]} to ${ws[ws.length - 1]} px · ${ws.length} sizes`;
  return ws.join(', ') + ' px';
}

export function issuesAsText(issues) {
  return issues.map(i => `${i.path} -> ${i.label} ${i.msg} (at ${i.widths.join(', ')} px) [${i.sel}]`).join('\n');
}

export { SITE_PAGES, pagePath };
