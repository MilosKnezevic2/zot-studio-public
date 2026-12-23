// @ts-check
// src/app/motion.css (the motion while zot works): keyframes move only transform and opacity, every animation and
// transition sits inside the no-preference block (so reduced motion keeps none), keyframe names are zc-*, transitions
// move only transform or opacity, and the pulse length matches PULSE_MS in src/ui/ui.jsx. No Electron.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const css = fs.readFileSync(path.join(root, 'src', 'app', 'motion.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const ui = fs.readFileSync(path.join(root, 'src', 'ui', 'ui.jsx'), 'utf8');
let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };

/** @typedef {{ ctx: string[], prop: string, value: string }} Decl  one declaration and its blocks, outermost first */
/** @param {string} text @returns {Decl[]} */
function declarations(text) {
  /** @type {Decl[]} */
  const out = [];
  /** @type {string[]} */
  const stack = [];
  let buf = '';
  for (const ch of text) {
    if (ch === '{') { stack.push(buf.trim().replace(/\s+/g, ' ')); buf = ''; continue; }
    if (ch !== ';' && ch !== '}') { buf += ch; continue; }
    const d = buf.trim();
    const i = d.indexOf(':');
    if (i > 0 && stack.length) out.push({ ctx: stack.slice(), prop: d.slice(0, i).trim().toLowerCase(), value: d.slice(i + 1).trim() });
    buf = '';
    if (ch === '}') stack.pop();
  }
  return out;
}
/** Commas outside parentheses only. @param {string} v */
function splitTop(v) {
  /** @type {string[]} */
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of v) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

const NOPREF = '@media (prefers-reduced-motion: no-preference)';
const REDUCE = '@media (prefers-reduced-motion: reduce)';
const decls = declarations(css);
/** @param {Decl} d */
const inKeyframes = (d) => d.ctx[0].startsWith('@keyframes');
/** @param {Decl} d */
const where = (d) => `${d.ctx.join(' > ')} { ${d.prop}: ${d.value} }`;

const kf = decls.filter(inKeyframes);
const kfBad = kf.filter((d) => !['transform', 'opacity', 'animation-timing-function'].includes(d.prop));
ok('M01 keyframes move only transform and opacity', kf.length > 0 && kfBad.length === 0, kfBad.map(where).join(' | '));
const names = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
ok('M02 every keyframe name starts with zc-', names.length > 0 && names.every((x) => /^zc-/.test(x)), names.join());
const moving = decls.filter((d) => !inKeyframes(d) && /^(animation|animation-name|transition|transition-property)$/.test(d.prop) && d.value !== 'none');
const outside = moving.filter((d) => d.ctx[0] !== NOPREF);
ok('M03 every animation and transition is inside the no-preference block', moving.length > 0 && outside.length === 0, outside.map(where).join(' | '));
const trans = moving.filter((d) => d.prop.startsWith('transition'));
const transBad = trans.filter((d) => !splitTop(d.value).every((p) => /^(transform|opacity)\b/.test(p)));
ok('M04 transitions move only transform or opacity', trans.length > 0 && transBad.length === 0, transBad.map(where).join(' | '));
const red = decls.filter((d) => d.ctx[0] === REDUCE);
ok('M05 the reduce block only stops the old spinners', red.length === 1 && red[0].ctx[1] === '.spin' && red[0].prop === 'animation' && red[0].value === 'none', red.map(where).join(' | '));
const anim = moving.filter((d) => d.prop === 'animation');
const animBad = anim.filter((d) => !splitTop(d.value).every((p) => names.some((nm) => p.split(/\s+/).includes(nm))));
ok('M06 every animation uses a zc- keyframe of this file', anim.length > 0 && animBad.length === 0, animBad.map(where).join(' | '));
ok('M07 no will-change (layers exist only while something moves)', !decls.some((d) => d.prop === 'will-change'));
const cycle = /--zc-cycle:\s*(\d+(?:\.\d+)?)s/.exec(css), pulse = /PULSE_MS = (\d+)/.exec(ui);
ok('M08 the pulse in motion.css and in ui.jsx is the same', !!cycle && !!pulse && Number(cycle[1]) * 1000 === Number(pulse[1]), `${cycle && cycle[1]}s / ${pulse && pulse[1]}ms`);
const loops = anim.filter((d) => /\binfinite\b/.test(d.value)).map((d) => d.value.split(/\s+/)[0]).sort().join();
ok('M09 the only loops are the spark, the light and the caret', loops === 'zc-caret,zc-line,zc-spark', loops);


/** CSS specificity of one selector, as [ids, classes, types]. :is/:not/:has count their most specific argument.
 * @param {string} sel @returns {number[]} */
function spec(sel) {
  let a = 0, b = 0, c = 0, i = 0;
  const word = () => { while (i < sel.length && /[\w-]/.test(sel[i])) i++; };
  while (i < sel.length) {
    const ch = sel[i];
    if (ch === '#') { a++; i++; word(); } else if (ch === '.') { b++; i++; word(); } else if (ch === '[') { b++; i = sel.indexOf(']', i) + 1; } else if (ch === ':' && sel[i + 1] === ':') { c++; i += 2; word(); } else if (ch === ':') {
      const st = ++i; word();
      const name = sel.slice(st, i);
      if (sel[i] !== '(') { b++; continue; }
      let depth = 0, j = i;
      for (; j < sel.length; j++) { if (sel[j] === '(') depth++; else if (sel[j] === ')' && --depth === 0) break; }
      const inner = sel.slice(i + 1, j);
      i = j + 1;
      if (name === 'where') continue;
      if (['is', 'not', 'has'].includes(name)) { const best = splitTop(inner).map(spec).sort(cmpSpec).pop() || [0, 0, 0]; a += best[0]; b += best[1]; c += best[2]; } else b++;
    } else if (/[a-zA-Z]/.test(ch)) { c++; i++; word(); } else i++;
  }
  return [a, b, c];
}
/** @param {number[]} x @param {number[]} y */
const cmpSpec = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
const motionDecls = decls.filter((d) => d.ctx[0] === NOPREF);
const carets = motionDecls.filter((d) => d.prop === 'animation' && /zc-caret/.test(d.value)).flatMap((d) => splitTop(d.ctx[1]));
const quiet = motionDecls.filter((d) => d.prop === 'animation' && d.value === 'none' && /\.pane:not\(\.focused\)/.test(d.ctx[1]) && /::after/.test(d.ctx[1]));
const loud = carets.filter((c) => !quiet.some((q) => cmpSpec(spec(q.ctx[1]), spec(c)) > 0));
ok('M10 in a pane without focus the caret rule wins over every caret selector', carets.length >= 4 && quiet.length === 1 && loud.length === 0, loud.join(' | ') + ' vs ' + quiet.map((q) => spec(q.ctx[1]).join(',')).join());
const ignite = motionDecls.filter((d) => d.prop === 'animation' && /zc-ignite/.test(d.value)).flatMap((d) => splitTop(d.ctx[1]));
ok('M11 a paused mark never lights up (every ignite selector excludes .paused or needs .relit)', ignite.length > 0 && ignite.every((x) => /:not\(\.paused\)|\.relit/.test(x)), ignite.join(' | '));
const hiddenOff = motionDecls.filter((d) => /\.pane:not\(\.focused\)/.test(d.ctx[1]) && d.prop === 'display' && d.value === 'none');
ok('M12 a pane without focus hides with visibility, so a one-shot does not play again on focus', hiddenOff.length === 0, hiddenOff.map(where).join(' | '));
const forced = decls.filter((d) => d.ctx[0] === '@media (forced-colors: active)');
const fill = forced.find((d) => /\.zm::before/.test(d.ctx[1]) && d.prop === 'background');
const gone = forced.find((d) => d.prop === 'display' && d.value === 'none');
ok('M13 Windows contrast themes: the Z keeps a system colour and nothing is drawn over it', !!fill && /^(CanvasText|ButtonText|Highlight)$/.test(fill.value) && !!gone && ['.zm > i', '.zm > b', '.zl'].every((x) => splitTop(gone.ctx[1]).includes(x)), forced.map(where).join(' | '));

// M14: contrast of the mark (WCAG non-text 3:1) against the window and the sidebar, in every theme of themes.js
const themesJs = fs.readFileSync(path.join(root, 'src', 'ui', 'themes.js'), 'utf8');
const brand = fs.readFileSync(path.join(root, 'src', 'ui', 'brand.css'), 'utf8');
const mock = fs.readFileSync(path.join(root, 'src', 'ui', 'mockup.css'), 'utf8');
/** @param {string} h */
const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
/** @param {number} v */
const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** @param {number[]} c */
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
/** @param {number[]} x @param {number[]} y */
const ratio = (x, y) => { const p = lum(x), q = lum(y); return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };
/** @param {string} fg @param {string} bg @param {number} alpha */
const over = (fg, bg, alpha) => { const f = rgb(fg), g = rgb(bg); return ratio(f.map((v, k) => v * alpha + g[k] * (1 - alpha)), g); };
/** @param {string} text @param {string} sel @param {string} prop */
const varIn = (text, sel, prop) => { const blk = text.slice(text.indexOf(sel)); const m = new RegExp(prop + ':\\s*([^;]+);').exec(blk.slice(0, blk.indexOf('}'))); return m ? m[1].trim() : ''; };
const track = Number(varIn(css, '.node-st .zm', '--zc-track'));
const warn = { dark: varIn(mock, ":root, [data-theme='dark']", '--warn'), light: varIn(mock, "[data-theme='light']", '--warn') };
const themes = [...themesJs.matchAll(/id: '(\w+)'[^\n]*base: '(\w+)'[^\n]*?(?:\n\s*)?vars: \{([^}]*)\}/g)];
/** @type {string[]} */
const low = [];
for (const [, id, base, vars] of themes) {
  const dk = /dark\('(#\w+)', '(#\w+)'/.exec(vars), ac = /accent\('#\w+', '#\w+', '(#\w+)'/.exec(vars);
  const sel = "[data-skin='" + id + "']";
  const bgs = dk ? [dk[1], dk[2]] : [varIn(brand, sel, '--bg'), varIn(brand, sel, '--side')];
  const fills = ac ? [ac[1]] : [...varIn(css, sel, '--zc-fill').matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
  for (const bg of bgs) {
    for (const f of fills) {
      if (over(f, bg, track) < 3) low.push(id + ' resting ' + f + ' on ' + bg + ' ' + over(f, bg, track).toFixed(2));
      if (over(f, bg, 1) < 3) low.push(id + ' still ' + f + ' on ' + bg + ' ' + over(f, bg, 1).toFixed(2));
    }
    const w = base === 'light' ? warn.light : warn.dark;
    if (over(w, bg, 1) < 3) low.push(id + ' paused ' + w + ' on ' + bg + ' ' + over(w, bg, 1).toFixed(2));
  }
  if (!fills.length || bgs.some((x) => !/^#[0-9a-f]{6}$/i.test(x))) low.push(id + ' colours not found');
}
ok('M14 a mark on its own keeps 3:1 contrast in every theme (resting, still, paused)', themes.length === 9 && track > 0 && low.length === 0, `${themes.length} themes, track ${track}: ${low.join(' | ')}`);
console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
