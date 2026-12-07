// Renders the Zot Studio app icon with zero npm dependencies.
//   node tools/make-icon.mjs
// Outputs build/icon.png (512x512) and build/icon.ico (PNG-embedded 256/64/48/32/16).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'build');

// ---------- geometry (unit square 0..1) ----------
const PAD = 0.035;              // transparent margin around the tile
const TILE = 1 - 2 * PAD;
const RADIUS = 0.22 * TILE;     // ~22% corner radius

const C1 = [0xd4, 0xf7, 0x5c];  // top-left (lime, the app's accent)
const C2 = [0xa8, 0xe0, 0x2c];  // bottom-right
const INK = [0x0b, 0x0c, 0x0e]; // graphite letter

// "Z" made of three thick strokes.
const ZL = 0.27, ZR = 0.73;      // left/right extent
const BAR = 0.115;               // bar thickness
const TOP = 0.255, BOT = 0.745;  // outer top / bottom of the glyph
const DIAG = 0.175;              // horizontal width of the diagonal stroke

const topBar = [[ZL, TOP], [ZR, TOP], [ZR, TOP + BAR], [ZL, TOP + BAR]];
const botBar = [[ZL, BOT - BAR], [ZR, BOT - BAR], [ZR, BOT], [ZL, BOT]];
// Parallelogram running from the top bar's right end to the bottom bar's left end.
const diag = [
  [ZR - DIAG, TOP + BAR * 0.5],
  [ZR, TOP + BAR * 0.5],
  [ZL + DIAG, BOT - BAR * 0.5],
  [ZL, BOT - BAR * 0.5],
];
const zShapes = [topBar, botBar, diag];

function inConvex(poly, x, y) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross !== 0) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

function inZ(x, y) {
  for (const p of zShapes) if (inConvex(p, x, y)) return true;
  return false;
}

function inTile(x, y) {
  // signed distance to a rounded box
  const cx = 0.5, cy = 0.5, h = TILE / 2 - RADIUS;
  const qx = Math.abs(x - cx) - h;
  const qy = Math.abs(y - cy) - h;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  const d = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - RADIUS;
  return d <= 0;
}

// ---------- rasteriser (4x4 supersampling) ----------
function render(size) {
  const SS = 4;
  const n = SS * SS;
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      let bg = 0, z = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (pxi + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          if (inTile(x, y)) {
            bg++;
            if (inZ(x, y)) z++;
          }
        }
      }
      const o = (py * size + pxi) * 4;
      if (bg === 0) continue; // fully transparent
      const cx = (pxi + 0.5) / size, cy = (py + 0.5) / size;
      const t = Math.min(1, Math.max(0, ((cx - PAD) + (cy - PAD)) / (2 * TILE)));
      const k = z / bg; // share of white within covered area
      for (let c = 0; c < 3; c++) {
        const g = C1[c] + (C2[c] - C1[c]) * t;
        px[o + c] = Math.round(g + (INK[c] - g) * k);
      }
      px[o + 3] = Math.round((bg / n) * 255);
    }
  }
  return px;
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
mkdirSync(outDir, { recursive: true });

const big = encodePNG(render(512), 512);
writeFileSync(join(outDir, 'icon.png'), big);
console.log(`build/icon.png  512x512  ${big.length} bytes`);

const icoSizes = [256, 64, 48, 32, 16];
const images = icoSizes.map((size) => ({ size, png: encodePNG(render(size), size) }));
const ico = encodeICO(images);
writeFileSync(join(outDir, 'icon.ico'), ico);
console.log(`build/icon.ico  ${icoSizes.join('/')}  ${ico.length} bytes`);
for (const { size, png } of images) console.log(`  ${size}x${size}: ${png.length} bytes`);
