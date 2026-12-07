// Layout checks that run INSIDE the checked page (ported from src/mockup/audit.js).
// This file is ONE function expression and nothing else: sitecheck.cjs reads it as text and runs
//   '(' + source + ')(' + JSON.stringify({ touch }) + ')'
// in the page. Plain browser JS, no imports, no trailing semicolon, never throws.
// Returns { layoutW, overflow, issues: [{ type, sev, label, sel, path, msg, amount, count }], partial }
// or the same empty shape plus { failed: message }.
function zotAuditPage(opts) {
  var empty = function () {
    return { layoutW: 0, overflow: 0, issues: [], culprits: [], taps: [], smallText: 0, zoomInputs: 0, noAlt: 0, partial: false, ms: 0 };
  };
  try {
    opts = opts || {};
    var touch = opts.touch !== false;
    var mark = !!opts.mark;
    var TAP_MIN = 44;
    var TEXT_MIN = 12;
    var CAP = opts.cap > 0 ? opts.cap : 8000;          // candidates looked at per rule
    var BUDGET = opts.budgetMs > 0 ? opts.budgetMs : 1500; // total time for all rules
    var ISSUE_MAX = 400;                                // different problems kept per page and width

    var doc = document;
    var win = window;
    var root = doc.documentElement;
    var body = doc.body;
    if (!root || !body) return empty();
    var cw = root.clientWidth;
    if (!cw) return empty();
    var vh = win.innerHeight || root.clientHeight || 0;
    var sx = win.scrollX || 0;
    var sy = win.scrollY || 0;
    var t0 = performance.now();
    var partial = false;
    var ticks = 0;
    var late = function () { return (++ticks & 63) === 0 && performance.now() - t0 > BUDGET; };
    var issues;
    var pageW = cw; // how far to the right the page can be scrolled (set below)

    // ---------- labels (same wording as the mockup) ----------
    var clip = function (s, n) {
      n = n || 34;
      var t = String(s || '').replace(/\s+/g, ' ').trim();
      return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
    };
    var classOf = function (el) { var c = el.getAttribute('class'); return typeof c === 'string' ? c : ''; };
    var textOf = function (el) {
      var tag = el.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        var lab = el.closest('label');
        var own = lab ? Array.prototype.filter.call(lab.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.textContent; }).join(' ') : '';
        return clip(own || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '');
      }
      var aria = el.getAttribute('aria-label');
      if (aria) return clip(aria);
      var head = /^h[1-6]$/.test(tag) ? null : el.querySelector && el.querySelector('h1,h2,h3,h4,h5,h6');
      return clip((head || el).textContent || el.getAttribute('alt') || '');
    };
    var kindOf = function (el) {
      var tag = el.tagName.toLowerCase();
      var cls = ' ' + classOf(el) + ' ';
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
    };
    var selectorOf = function (el) {
      var cls = classOf(el).trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
    };
    // A path that finds the same element again after the page is reloaded.
    var cssPath = function (el) {
      var parts = [];
      var e = el;
      while (e && e.nodeType === 1 && e.tagName.toLowerCase() !== 'body' && parts.length < 24) {
        var tag = e.tagName.toLowerCase();
        var i = 1, s = e;
        while ((s = s.previousElementSibling)) if (s.tagName === e.tagName) i++;
        parts.unshift(tag + ':nth-of-type(' + i + ')');
        e = e.parentElement;
      }
      return 'body > ' + parts.join(' > ');
    };
    var labelOf = function (el) {
      var kind = kindOf(el);
      var text = textOf(el);
      return text && kind !== 'Grid' && kind !== 'Block' ? kind + ' “' + text + '”' : kind + ' ' + selectorOf(el);
    };

    // ---------- what a person can actually see ----------
    var styles = new Map();
    var cs = function (el) {
      var s = styles.get(el);
      if (!s) { s = win.getComputedStyle(el); styles.set(el, s); }
      return s;
    };
    // Facts inherited from the ancestors, computed once per element.
    //   gone:    display none or opacity 0 somewhere up the tree
    //   aria:    aria-hidden="true" somewhere up the tree
    //   fixed:   the nearest position: fixed ancestor (or the element itself)
    //   clipped: inside a "visually hidden" box (the 1px clip pattern used for skip links)
    var ROOT_INFO = { gone: false, aria: false, fixed: null, clipped: false };
    var infos = new Map();
    var info = function (el) {
      var chain = [];
      var e = el;
      var base = ROOT_INFO;
      while (e && e !== root && e.nodeType === 1) {
        var c = infos.get(e);
        if (c) { base = c; break; }
        chain.push(e);
        e = e.parentElement;
      }
      for (var i = chain.length - 1; i >= 0; i--) {
        var x = chain[i];
        var s = cs(x);
        var abs = s.position === 'absolute' || s.position === 'fixed';
        var clipBox = abs && (
          (s.clip && s.clip !== 'auto') ||
          (s.clipPath && /inset\(\s*(50|100)%/.test(s.clipPath)) ||
          (s.overflowX === 'hidden' && (s.width === '1px' || s.height === '1px' || s.width === '0px' || s.height === '0px')));
        // A collapsed box that cuts off its content (closed accordion panel: height 0 or max-height 0 with overflow hidden).
        var shut = s.display !== 'inline' && s.display !== 'contents' && (
          (/hidden|clip/.test(s.overflowY) && x.clientHeight <= 1 && x.scrollHeight > 1) ||
          (/hidden|clip/.test(s.overflowX) && x.clientWidth <= 1 && x.scrollWidth > 1));
        base = {
          gone: base.gone || shut || s.display === 'none' || parseFloat(s.opacity) === 0,
          aria: base.aria || x.getAttribute('aria-hidden') === 'true',
          fixed: s.position === 'fixed' ? x : base.fixed,
          clipped: base.clipped || !!clipBox,
        };
        infos.set(x, base);
      }
      return base;
    };
    // True when the element is not something a visitor sees or can tap right now:
    // hidden, fully transparent, a closed off-canvas menu, or a visually hidden skip link.
    var unseen = function (el, r) {
      if (cs(el).visibility !== 'visible') return true;
      var i = info(el);
      if (i.gone || i.clipped) return true;
      if (r.right + sx <= 0 || r.bottom + sy <= 0) return true; // parked far off to the left or top
      if (r.left + sx >= pageW - 0.5) return true; // parked past the right edge, where the page cannot be scrolled to
      // Inside a closed <details>, or skipped by content-visibility: laid out, but not drawn.
      try { if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return true; } catch (e) { /* older engine */ }
      if (i.fixed) {
        if (i.aria) return true;
        var fr = i.fixed === el ? r : i.fixed.getBoundingClientRect();
        if (fr.right <= 0 || fr.left >= cw || fr.bottom <= 0 || (vh && fr.top >= vh)) return true;
      }
      return false;
    };

    // ---------- collecting problems ----------
    // overflow-x: hidden on the page itself (html, or body when html has none) means nobody can scroll sideways:
    // what sticks out is cut off, which is how off-canvas menus are usually parked.
    var pageOx = cs(root).overflowX;
    if (pageOx === 'visible') pageOx = cs(body).overflowX;
    var pageClips = pageOx === 'hidden' || pageOx === 'clip';
    var overflow = pageClips ? 0 : Math.max(0, root.scrollWidth - cw);
    issues = [];
    pageW = cw + overflow;
    var seen = new Map();
    var marks = [];
    var push = function (el, type, sev, msg, amount) {
      var label = labelOf(el);
      var key = type + '|' + label;
      var prev = seen.get(key);
      if (prev) {
        prev.count++;
        if (amount > prev.amount) { prev.amount = amount; prev.msg = msg; }
        return prev;
      }
      if (issues.length >= ISSUE_MAX) { partial = true; return null; }
      var it = { type: type, sev: sev, label: label, sel: selectorOf(el), path: cssPath(el), msg: msg, amount: amount || 0, count: 1 };
      seen.set(key, it);
      issues.push(it);
      return it;
    };
    // Runs fn on up to CAP elements; stops early (partial) when the page is huge or time is up.
    var each = function (selector, fn) {
      var list = doc.querySelectorAll(selector);
      var n = list.length;
      if (n > CAP) { n = CAP; partial = true; }
      for (var i = 0; i < n; i++) {
        if (late()) { partial = true; return; }
        fn(list[i]);
      }
    };

    // 1. What makes the page scroll sideways: the outermost elements that stick out.
    //    Not followed: position: fixed boxes (they never make the page scroll) and anything inside a
    //    box that clips or scrolls its own content (carousels with overflow-x: auto / scroll).
    var culprits = [];
    var EDGE = 0.5; // the page scrolls by whole pixels: anything that sticks out by half a pixel or more counts
    if (overflow > 0) {
      var roots = [];
      var spill = null; // deepest box whose own content (a long word, a wide table cell) sticks out
      var stack = Array.prototype.slice.call(body.children).reverse();
      var visited = 0;
      while (stack.length) {
        var e = stack.pop();
        if (++visited > CAP || late()) { partial = true; break; }
        var s = cs(e);
        if (s.display === 'none' || s.position === 'fixed') continue;
        var r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right + sx > cw + EDGE) { roots.push({ e: e, r: r }); continue; }
        if (s.overflowX !== 'visible' && r.right + sx <= cw + EDGE) continue;
        if (s.overflowX === 'visible' && e.scrollWidth > e.clientWidth + EDGE && r.left + sx + e.scrollWidth > cw + EDGE && (!spill || spill.e.contains(e))) {
          spill = { e: e, by: Math.round(r.left + sx + e.scrollWidth - cw) };
        }
        for (var k = e.children.length - 1; k >= 0; k--) stack.push(e.children[k]);
      }
      var byParent = new Map();
      roots.forEach(function (o) {
        var p = o.e.parentElement;
        if (!byParent.has(p)) byParent.set(p, []);
        byParent.get(p).push(o);
      });
      byParent.forEach(function (kids, parent) {
        var disp = parent && parent !== body ? cs(parent).display : '';
        var container = kids.length > 1 || /grid|flex/.test(disp);
        var target = container && parent && parent !== body ? parent : kids[0].e;
        var maxRight = 0;
        kids.forEach(function (o) { if (o.r.right + sx > maxRight) maxRight = o.r.right + sx; });
        var by = Math.round(maxRight - cw);
        var tr = target.getBoundingClientRect();
        var msg = target !== kids[0].e
          ? 'content is ' + by + 'px wider than the screen'
          : tr.width > cw ? 'is ' + Math.round(tr.width) + 'px wide on a ' + cw + 'px screen' : 'sticks out ' + by + 'px past the right edge';
        var it = push(target, 'overflow', 'error', msg, by);
        if (it && it.count === 1) culprits.push({ label: it.label, by: by });
        if (mark) (target !== kids[0].e ? kids.map(function (o) { return o.e; }) : [target]).forEach(function (x) { marks.push([x, 'overflow']); });
      });
      if (!culprits.length && spill) {
        var sp = push(spill.e, 'overflow', 'error', 'has content that sticks out ' + spill.by + 'px past the right edge', spill.by);
        if (sp) culprits.push({ label: sp.label, by: spill.by });
      }
      if (!culprits.length) {
        issues.push({ type: 'overflow', sev: 'error', label: 'Page', sel: 'html', path: 'body', msg: 'scrolls sideways by ' + overflow + 'px', amount: overflow, count: 1 });
        culprits.push({ label: 'Page', by: overflow });
      }
    }

    // 2. Headings that break badly.
    each('h1,h2,h3', function (e) {
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height || unseen(e, r)) return;
      var st = cs(e);
      var fs = parseFloat(st.fontSize) || 16;
      var lh = parseFloat(st.lineHeight) || fs * 1.2;
      var lines = Math.round(r.height / lh);
      if (st.wordBreak === 'break-all' && lines > 1) push(e, 'break', 'error', 'breaks in the middle of words (word-break: break-all)', lines);
      else if (lines >= 5) push(e, 'toobig', 'warn', 'is too large here: ' + Math.round(fs) + 'px text wraps onto ' + lines + ' lines', lines);
    });

    // 3. Things that are too small to tap.
    //    A link inside a sentence is exempt (WCAG 2.5.8, inline exception); standalone links are not.
    var taps = [];
    if (touch) {
      var prose = new Map();
      var hasProse = function (block) {
        var v = prose.get(block);
        if (v !== undefined) return v;
        var letters = 0, nodes = 0;
        var walker = doc.createTreeWalker(block, 4 /* NodeFilter.SHOW_TEXT */);
        var n;
        while (letters < 3 && nodes++ < 300 && (n = walker.nextNode())) {
          var p = n.parentElement;
          if (!p || p.closest('a,button,[role=button]')) continue;
          var m = n.textContent.match(/[\p{L}\p{N}]/gu);
          if (m) letters += m.length;
        }
        v = letters >= 3;
        prose.set(block, v);
        return v;
      };
      var inlineInText = function (e) {
        if (e.tagName !== 'A' || cs(e).display !== 'inline') return false;
        if (e.getAttribute('role') === 'button' || /\sbtn[\s-]/.test(' ' + classOf(e) + ' ')) return false;
        var b = e.parentElement, hops = 0;
        while (b && b !== body && hops++ < 8 && /^(inline|contents)/.test(cs(b).display)) b = b.parentElement;
        return !!b && hasProse(b);
      };
      // A "stretched link": the link's ::before or ::after covers the whole card, and that is what gets tapped.
      var pseudoBig = function (e) {
        for (var k = 0; k < 2; k++) {
          var ps = win.getComputedStyle(e, k ? '::after' : '::before');
          if (!ps || ps.content === 'none' || ps.content === 'normal' || ps.position !== 'absolute') continue;
          if (parseFloat(ps.width) >= TAP_MIN && parseFloat(ps.height) >= TAP_MIN) return true;
        }
        return false;
      };
      each('a,button,input,select,textarea,[role=button]', function (e) {
        var type = (e.getAttribute('type') || '').toLowerCase();
        if (type === 'hidden') return;
        var r = e.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        var w = r.width, h = r.height;
        // A checkbox or radio button is tapped through its label.
        if ((type === 'checkbox' || type === 'radio') && e.labels && e.labels.length) {
          var lr = e.labels[0].getBoundingClientRect();
          w = Math.max(w, lr.width); h = Math.max(h, lr.height);
        }
        if (w >= TAP_MIN && h >= TAP_MIN) return;
        if (unseen(e, r) || inlineInText(e) || pseudoBig(e)) return;
        var size = Math.round(w) + '×' + Math.round(h);
        var it = push(e, 'tap', 'warn', 'is only ' + size + 'px, too small to tap (needs ' + TAP_MIN + '×' + TAP_MIN + ')', TAP_MIN - Math.min(w, h));
        if (it && it.count === 1) taps.push({ label: it.label, size: size });
        if (mark) marks.push([e, 'tap']);
      });
    }

    // 4. Text that is too small to read.
    var smallText = 0;
    each('p,li,a,span,small,dd,dt,td,label,div', function (e) {
      var has = false;
      for (var n = e.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.textContent.trim()) { has = true; break; }
      if (!has) return;
      var fs = parseFloat(cs(e).fontSize);
      if (!(fs < TEXT_MIN)) return;
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height || unseen(e, r)) return;
      smallText++;
      push(e, 'small', 'warn', 'is ' + Math.round(fs * 10) / 10 + 'px, too small to read (needs ' + TEXT_MIN + 'px)', TEXT_MIN - fs);
    });

    // 5. iPhone zooms the page when a field with small text gets focus (text-like fields only).
    var zoomInputs = 0;
    var NO_ZOOM = { hidden: 1, checkbox: 1, radio: 1, range: 1, color: 1, file: 1, button: 1, submit: 1, reset: 1, image: 1 };
    each('input,select,textarea', function (e) {
      if (NO_ZOOM[(e.getAttribute('type') || '').toLowerCase()]) return;
      var fs = parseFloat(cs(e).fontSize);
      if (!(fs < 16)) return;
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height || unseen(e, r)) return;
      zoomInputs++;
      if (touch) push(e, 'zoom', 'warn', 'uses ' + Math.round(fs) + 'px text: iPhone zooms the whole page when it is tapped (needs 16px)', 16 - fs);
    });

    // 6. Images without a text alternative.
    var noAlt = 0;
    each('img:not([alt])', function (e) {
      if (e.getAttribute('role') === 'presentation' || e.getAttribute('role') === 'none') return;
      var st = cs(e);
      if (st.display === 'none' || info(e).aria) return;
      noAlt++;
      push(e, 'alt', 'warn', 'has no alt text', 1);
    });

    if (mark) {
      Array.prototype.forEach.call(doc.querySelectorAll('[data-zs]'), function (x) { x.removeAttribute('data-zs'); });
      marks.forEach(function (m) { if (!m[0].hasAttribute('data-zs')) m[0].setAttribute('data-zs', m[1]); });
    }

    return {
      layoutW: cw, overflow: overflow, issues: issues, culprits: culprits.slice(0, 8), taps: taps.slice(0, 50),
      smallText: smallText, zoomInputs: zoomInputs, noAlt: noAlt, partial: partial, ms: Math.round(performance.now() - t0),
    };
  } catch (err) {
    var out = empty();
    out.failed = String((err && err.message) || err);
    return out;
  }
}
