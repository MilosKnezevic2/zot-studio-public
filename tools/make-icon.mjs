// Builds the Zot Studio app icon from the logo, with zero npm dependencies.
//   node tools/make-icon.mjs
// Reads build/logo.png (the owner's logo: 8-bit RGBA, square, transparent around the tile).
// Writes build/icon.png (512x512, window icon), build/icon.ico (PNG entries 256..16, installer and taskbar)
// and src/ui/zot-logo.png (96x96, the logo inside the app).
import { deflateSync, inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'build');
const SOURCE = join(outDir, 'logo.png');
const MARGIN = 0.02;      // transparent margin around the tile, per side
const ICO_SIZES = [256, 128, 64, 48, 40, 32, 24, 20, 16];

// ---------- PNG decoder (8-bit RGBA or RGB, non-interlaced) ----------
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, type = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const name = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (name === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); type = data[9];
      if (data[8] !== 8 || (type !== 6 && type !== 2) || data[12] !== 0) throw new Error('logo must be 8-bit RGB(A), not interlaced');
    } else if (name === 'IDAT') idat.push(data);
    else if (name === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i];
      const a = i >= bpp ? px[dst + i - bpp] : 0;
      const b = y > 0 ? px[dst - stride + i] : 0;
      const c = y > 0 && i >= bpp ? px[dst - stride + i - bpp] : 0;
      let v;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + b;
      else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      } else throw new Error('bad PNG filter ' + f);
      px[dst + i] = v & 255;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += bpp) {
    rgba[i * 4] = px[j]; rgba[i * 4 + 1] = px[j + 1]; rgba[i * 4 + 2] = px[j + 2];
    rgba[i * 4 + 3] = bpp === 4 ? px[j + 3] : 255;
  }
  return { width, height, rgba };
}

// ---------- crop to the tile, premultiplied float image ----------
function cropSquare(img) {
  const { width, height, rgba } = img;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (rgba[(y * width + x) * 4 + 3] > 16) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  if (x1 < 0) throw new Error('logo is empty');
  const side = Math.ceil(Math.max(x1 - x0 + 1, y1 - y0 + 1) / (1 - 2 * MARGIN));
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
  const ox = Math.round(cx - side / 2), oy = Math.round(cy - side / 2);
  // Premultiplied RGBA floats; outside the source is transparent. The tile is drawn with alpha ~251-253:
  // make it fully opaque so the icon does not let the taskbar shine through.
  const out = new Float32Array(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const sx = ox + x, sy = oy + y;
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
    const s = (sy * width + sx) * 4, d = (y * side + x) * 4;
    let a = rgba[s + 3] / 255;
    if (a >= 0.94) a = 1;
    out[d] = rgba[s] / 255 * a; out[d + 1] = rgba[s + 1] / 255 * a; out[d + 2] = rgba[s + 2] / 255 * a; out[d + 3] = a;
  }
  return { side, px: out };
}

// ---------- area-average downscale (exact pixel footprint) ----------
function resize(src, size) {
  const { side, px } = src;
  const scale = side / size;
  const out = new Float32Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const fy0 = y * scale, fy1 = fy0 + scale;
    for (let x = 0; x < size; x++) {
      const fx0 = x * scale, fx1 = fx0 + scale;
      let r = 0, g = 0, b = 0, a = 0, w = 0;
      for (let sy = Math.floor(fy0); sy < Math.ceil(fy1); sy++) {
        const wy = Math.min(fy1, sy + 1) - Math.max(fy0, sy);
        for (let sx = Math.floor(fx0); sx < Math.ceil(fx1); sx++) {
          const wx = Math.min(fx1, sx + 1) - Math.max(fx0, sx);
          const k = wx * wy, i = (sy * side + sx) * 4;
          r += px[i] * k; g += px[i + 1] * k; b += px[i + 2] * k; a += px[i + 3] * k; w += k;
        }
      }
      const o = (y * size + x) * 4;
      out[o] = r / w; out[o + 1] = g / w; out[o + 2] = b / w; out[o + 3] = a / w;
    }
  }
  return out;
}

// Light unsharp mask (colour only) for the small sizes, so the Z stays crisp at 16-48 px.
function sharpen(px, size, amount) {
  const out = new Float32Array(px.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4;
    out[o + 3] = px[o + 3]; // alpha stays as is: a sharpened edge would get a dark ring
    for (let c = 0; c < 3; c++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || xx < 0 || yy >= size || xx >= size) continue;
        sum += px[(yy * size + xx) * 4 + c]; n++;
      }
      out[o + c] = Math.min(1, Math.max(0, px[o + c] + amount * (px[o + c] - sum / n)));
    }
    if (out[o + 3] <= 0) { out[o] = out[o + 1] = out[o + 2] = 0; continue; }
    for (let c = 0; c < 3; c++) out[o + c] = Math.min(out[o + c], out[o + 3]);
  }
  return out;
}

function toRGBA8(px, size) {
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const a = px[i * 4 + 3];
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(Math.min(1, px[i * 4 + c] / a) * 255);
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

function render(src, size) {
  let px = resize(src, size);
  if (size <= 48) px = sharpen(px, size, size <= 24 ? 0.6 : 0.4);
  return toRGBA8(px, size);
}

// ---------- PNG encoder ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePNG(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // colour type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- ICO container (PNG-compressed entries) ----------
function encodeICO(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, png } of images) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size; // width (0 = 256)
    e[1] = size >= 256 ? 0 : size; // height
    e[2] = 0;                      // palette colours
    e[3] = 0;                      // reserved
    e.writeUInt16LE(1, 4);         // planes
    e.writeUInt16LE(32, 6);        // bits per pixel
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

// ---------- main ----------
const src = cropSquare(decodePNG(readFileSync(SOURCE)));
console.log(`build/logo.png  cropped to ${src.side}x${src.side}`);

const big = encodePNG(render(src, 512), 512);
writeFileSync(join(outDir, 'icon.png'), big);
console.log(`build/icon.png  512x512  ${big.length} bytes`);

const images = ICO_SIZES.map((size) => ({ size, png: encodePNG(render(src, size), size) }));
const ico = encodeICO(images);
writeFileSync(join(outDir, 'icon.ico'), ico);
console.log(`build/icon.ico  ${ICO_SIZES.join('/')}  ${ico.length} bytes`);
for (const { size, png } of images) console.log(`  ${size}x${size}: ${png.length} bytes`);

// The logo inside the app (sidebar, Preview Lab, About): 96 px is sharp up to 48 css px at 2x display scale.
const ui = encodePNG(render(src, 96), 96);
writeFileSync(join(root, 'src', 'ui', 'zot-logo.png'), ui);
console.log(`src/ui/zot-logo.png  96x96  ${ui.length} bytes`);
