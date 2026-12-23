// @ts-check
// Unit tests for the brand: the app icon made by tools/make-icon.mjs from build/logo.png, and the blue accent of the
// default themes in src/ui/mockup.css (WCAG AA contrast). Reads files only, writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..', '..');

let pass = 0, total = 0; /** @type {string[]} */ const failed = [];
/** @param {unknown} v @param {string} [w] */
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
/** @param {string} name @param {() => Promise<void>} fn */
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + (e instanceof Error ? e.message : e) + ']'); } }

// Decodes the PNGs make-icon.mjs writes (8-bit RGBA, filter "none" on every row).
/** @param {Buffer} buf */
function readPNG(buf) {
  ok(buf.readUInt32BE(0) === 0x89504e47, 'PNG signature');
  let pos = 8, w = 0, h = 0; /** @type {Buffer[]} */ const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), name = buf.toString('ascii', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (name === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ok(data[8] === 8 && data[9] === 6, 'RGBA 8-bit'); }
    if (name === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  ok(raw.length === (w * 4 + 1) * h, 'pixel data size');
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) { ok(raw[y * (w * 4 + 1)] === 0, 'filter none'); raw.copy(px, y * w * 4, y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)); }
  return { w, h, at: (/** @type {number} */ x, /** @type {number} */ y) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)] };
}

/** @param {Buffer} buf */
function icoEntries(buf) {
  ok(buf.readUInt16LE(2) === 1, 'ICO type');
  /** @type {{ size: number, png: ReturnType<typeof readPNG> }[]} */
  const out = [];
  for (let i = 0; i < buf.readUInt16LE(4); i++) {
    const e = 6 + 16 * i, len = buf.readUInt32LE(e + 8), off = buf.readUInt32LE(e + 12);
    out.push({ size: buf[e] || 256, png: readPNG(buf.subarray(off, off + len)) });
  }
  return out;
}

// The icon is the blue logo: transparent corners, an opaque navy tile, a bright blue Z in the middle.
/** @param {{ w: number, h: number, at: (x: number, y: number) => number[] }} p @param {string} label */
function looksLikeLogo(p, label) {
  const c = p.at(0, 0), mid = p.at(p.w >> 1, p.h >> 1), edge = p.at(p.w >> 1, Math.round(p.h * 0.1));
  ok(c[3] === 0, label + ' corner is transparent ' + c);
  ok(edge[3] === 255 && edge[2] > edge[0] && edge[2] > edge[1], label + ' tile is opaque blue ' + edge);
  ok(mid[3] === 255 && mid[2] > 180 && mid[2] > mid[0] + 80, label + ' middle is the bright Z ' + mid);
}

await test('BR01 icon.ico holds every Windows size from 16 to 256 and each entry is the logo', async () => {
  const entries = icoEntries(fs.readFileSync(path.join(root, 'build', 'icon.ico')));
  const sizes = entries.map(e => e.size);
  for (const s of [16, 20, 24, 32, 40, 48, 64, 128, 256]) ok(sizes.includes(s), 'size ' + s + ' in ' + sizes);
  for (const e of entries) { ok(e.png.w === e.size && e.png.h === e.size, 'entry ' + e.size + ' is ' + e.png.w); looksLikeLogo(e.png, e.size + 'px'); }
});

await test('BR02 icon.png (window icon) is 512x512 and the logo; the source logo is in build/', async () => {
  const p = readPNG(fs.readFileSync(path.join(root, 'build', 'icon.png')));
  ok(p.w === 512 && p.h === 512, 'size ' + p.w);
  looksLikeLogo(p, '512px');
  ok(fs.statSync(path.join(root, 'build', 'logo.png')).size > 10000, 'build/logo.png present');
});

await test('BR03 electron-builder and the windows use those icons', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  ok(pkg.build.win.icon === 'build/icon.ico', 'win.icon');
  ok(pkg.build.files.includes('build/icon.png'), 'icon.png packed');
  ok(!pkg.build.files.some((/** @type {string} */ f) => /logo\.png/.test(f)), 'the large source logo is not packed');
  const main = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf8');
  ok((main.match(/'build', 'icon\.png'/g) || []).length >= 2, 'main and Preview Lab window icons');
});

/** @param {string} hex */
const lum = hex => {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
/** @param {string} a @param {string} b */
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** @param {string} css @param {string} selector @returns {Record<string, string>} */
function themeVars(css, selector) {
  const block = css.slice(css.indexOf(selector)).split('}')[0];
  /** @type {Record<string, string>} */
  const vars = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)) vars[m[1]] = m[2].toLowerCase();
  return vars;
}

await test('BR04 the default dark and light themes use the logo blue and pass WCAG AA', async () => {
  const css = fs.readFileSync(path.join(root, 'src', 'ui', 'mockup.css'), 'utf8');
  ok(!/c6f24e|198,\s*242,\s*78/i.test(css), 'no lime left in mockup.css');
  for (const [sel, accent] of [[":root, [data-theme='dark']", '#2e64ff'], ["[data-theme='light']", '#1f54fc']]) {
    const v = themeVars(css, sel);
    ok(v['--accent'] === accent, sel + ' accent ' + v['--accent']);
    for (const bg of ['--bg', '--panel', '--surface', '--raised']) {
      ok(contrast(v['--accent-text'], v[bg]) >= 4.5, `${sel} accent-text on ${bg}: ${contrast(v['--accent-text'], v[bg]).toFixed(2)}`);
      ok(contrast(v['--accent'], v[bg]) >= 3, `${sel} accent on ${bg}: ${contrast(v['--accent'], v[bg]).toFixed(2)}`);
    }
    ok(contrast(v['--accent-ink'], v['--accent']) >= 4.5, `${sel} ink on accent: ${contrast(v['--accent-ink'], v['--accent']).toFixed(2)}`);
  }
  const themes = fs.readFileSync(path.join(root, 'src', 'ui', 'themes.js'), 'utf8');
  ok(!/c6f24e|Lime/.test(themes), 'no lime theme swatch or name');
});

await test('BR05 brand.css: the logo look for the default themes is readable and the logo is shown', async () => {
  const css = fs.readFileSync(path.join(root, 'src', 'ui', 'brand.css'), 'utf8');
  const base = fs.readFileSync(path.join(root, 'src', 'ui', 'mockup.css'), 'utf8');
  for (const [skin, base1] of [['graphite', ":root, [data-theme='dark']"], ['paper', "[data-theme='light']"]]) {
    const v = { ...themeVars(base, base1), ...themeVars(css, `[data-skin='${skin}'] {`) };
    for (const bg of ['--bg', '--side', '--panel', '--surface', '--raised']) {
      for (const fg of ['--text', '--text-2', '--muted', '--accent-text']) {
        ok(contrast(v[fg], v[bg]) >= 4.5, `${skin} ${fg} on ${bg}: ${contrast(v[fg], v[bg]).toFixed(2)}`);
      }
    }
    const grad = (css.slice(css.indexOf(`[data-skin='${skin}'] {`)).match(/--accent-fill:\s*linear-gradient\(([^;]+)\);/) || [])[1] || '';
    const stops = grad.match(/#[0-9a-f]{6}/gi) || [];
    ok(stops.length >= 2, skin + ' has a gradient fill');
    for (const s of stops) ok(contrast('#ffffff', s) >= 4.5, `${skin} white on gradient stop ${s}: ${contrast('#ffffff', s).toFixed(2)}`);
  }
  ok(/\.brand-mark, span\.zs-about-mark \{[^}]*url\('\.\/zot-logo\.png'\)/.test(css), 'sidebar, Lab and About marks show the logo');
  ok(/\.newchat h1::before \{[^}]*zot-logo\.png/.test(css), 'new-chat screen shows the logo');
  const logo = readPNG(fs.readFileSync(path.join(root, 'src', 'ui', 'zot-logo.png')));
  ok(logo.w === 96 && logo.h === 96, 'zot-logo.png is 96x96');
  looksLikeLogo(logo, 'ui logo');
  ok(/import '\.\/ui\/brand\.css';/.test(fs.readFileSync(path.join(root, 'src', 'main.jsx'), 'utf8')), 'brand.css is loaded');
  ok(/root\.dataset\.skin = t\.id/.test(fs.readFileSync(path.join(root, 'src', 'ui', 'themes.js'), 'utf8')), 'themes.js sets data-skin');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed`);
process.exit(failed.length ? 1 : 0);
