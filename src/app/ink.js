// @ts-check
// Ink: the words zot writes arrive hot, in the logo's light, and cool down to the text colour in about a second.
// Done with the CSS Custom Highlight API: the answer's HTML is never touched, only colours are painted over ranges of
// its text (::highlight(zc-ink-0..5) in light.css). Selecting, copying and searching see plain text.
// InkTrail is the pure part (unit/ink.test.mjs); startInk paints it. Nothing is painted in a hidden window, in a pane
// without focus, or when motion is off (--zc-motion in light.css).

/** Age in ms at which a letter moves to the next colour: 0 = not written yet, 1 = hottest, ... 5 = almost cool. */
export const STAGES = [0, 130, 300, 480, 680, 900];
const COLD = STAGES[STAGES.length - 1];
const SWEEP = 340;      // everything that has arrived is written out within this long, however fast it comes
const PER_LETTER = 14;  // and never slower than this per letter
const OPENED = 160;     // an answer that is already longer than this when it comes on screen starts cool

export class InkTrail {
  constructor() {
    this.base = 0; // letters before this one are cool
    /** @type {number[]} when each letter after base is written, in ms; never goes down */
    this.births = [];
  }

  get length() { return this.base + this.births.length; }

  /** The answer is now `len` letters long. @param {number} len @param {number} now */
  grow(len, now) {
    if (len < this.length) { // the markdown was read again and got shorter ("**bo" became "bo")
      this.births.length = Math.max(0, len - this.base);
      this.base = Math.min(this.base, len);
      return;
    }
    const add = len - this.length;
    if (!add) return;
    // letters that still wait are planned again together with the new ones, so a fast model never leaves words unseen
    let k = this.births.length;
    while (k > 0 && this.births[k - 1] > now) k--;
    const step = Math.min(PER_LETTER, SWEEP / (this.births.length - k + add));
    this.births.length = k;
    for (let i = 1; this.length < len; i++) this.births.push(now + i * step);
  }

  /** Letters that have cooled leave the trail. @param {number} now @returns {boolean} true while something is hot */
  cool(now) {
    let k = 0;
    while (k < this.births.length && now - this.births[k] >= COLD) k++;
    if (k) { this.births.splice(0, k); this.base += k; }
    return this.births.length > 0;
  }

  /** Runs of letters with one colour, oldest first. @param {number} now @returns {{ from: number, to: number, stage: number }[]} */
  runs(now) {
    /** @type {{ from: number, to: number, stage: number }[]} */
    const out = [];
    this.births.forEach((b, i) => {
      const age = now - b;
      let stage = 0;
      if (age >= 0) { stage = 1; while (stage < STAGES.length - 1 && age >= STAGES[stage]) stage++; }
      const at = this.base + i, last = out[out.length - 1];
      if (last && last.stage === stage) last.to = at + 1; else out.push({ from: at, to: at + 1, stage });
    });
    return out;
  }
}

/** @type {Highlight[] | null} */
let shelf = null;
function highlights() {
  if (!shelf) shelf = STAGES.map((_, i) => { const h = new Highlight(); CSS.highlights.set('zc-ink-' + i, h); return h; });
  return shelf;
}
/** @param {Element} el */
const allowed = (el) => !document.hidden && typeof Highlight === 'function' && !!CSS.highlights
  && getComputedStyle(document.documentElement).getPropertyValue('--zc-motion').trim() === '1'
  && !el.closest('.panes.multi .pane:not(.focused)');

/** The trail of an answer that just left the screen, for the finished answer that takes its place in the same moment.
 * @type {{ trail: InkTrail, at: number } | null} */
let handover = null;

/** Paints the ink of one answer. A finished answer (live = false) gets one only when it takes over from a live one.
 * @param {Element} el @param {boolean} live @returns {{ update: () => void, stop: () => void } | null} */
export function startInk(el, live) {
  const now = performance.now(), len = (el.textContent || '').length;
  let trail = new InkTrail();
  if (live) {
    if (len > OPENED) trail.base = len;
  } else {
    if (!handover || now - handover.at > 250 || Math.abs(len - handover.trail.length) > 80) return null;
    trail = handover.trail;
    trail.base = Math.max(0, trail.base + len - trail.length);
  }
  handover = null;
  /** @type {[Highlight, AbstractRange][]} */
  let mine = [];
  let raf = 0, painted = 0;
  const wipe = () => { for (const [h, r] of mine) h.delete(r); mine = []; };
  const paint = () => {
    wipe();
    const t = performance.now();
    if (!trail.cool(t)) return;
    const hl = highlights(), runs = trail.runs(t);
    // from the last text node back, so a long answer costs no more than its last words
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let end = trail.length, r = runs.length - 1;
    for (let n = walk.lastChild(); n && r >= 0; n = walk.previousNode()) {
      const size = (n.nodeValue || '').length, start = end - size;
      while (r >= 0 && runs[r].to > start) {
        const from = Math.max(runs[r].from, start) - start, to = Math.min(runs[r].to, end) - start;
        if (to > from) {
          const range = new StaticRange({ startContainer: n, startOffset: from, endContainer: n, endOffset: to });
          hl[runs[r].stage].add(range); mine.push([hl[runs[r].stage], range]);
        }
        if (runs[r].from < start) break; // the rest of this run is in the text node before
        r--;
      }
      end = start;
    }
  };
  const tick = () => {
    raf = 0;
    const t = performance.now();
    if (t - painted > 30) { painted = t; paint(); } // about 30 times a second is enough for a colour
    if (trail.births.length) raf = requestAnimationFrame(tick);
  };
  const run = () => { painted = performance.now(); paint(); if (!raf && trail.births.length) raf = requestAnimationFrame(tick); };
  const update = () => {
    const size = (el.textContent || '').length;
    if (allowed(el)) trail.grow(size, performance.now()); else { trail.births = []; trail.base = size; }
    run();
  };
  update();
  return {
    update,
    stop: () => { wipe(); cancelAnimationFrame(raf); if (live && trail.births.length) handover = { trail, at: performance.now() }; },
  };
}
