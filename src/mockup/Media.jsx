import '../ui/media.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Search, Copy, MessageSquare, ChevronLeft, ChevronRight,
  Download, FolderOpen, ImageOff,
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/* Demo data                                                           */
/* ------------------------------------------------------------------ */

const GROUPS = ['Today', 'Yesterday', 'This week', 'Older'];

// t = sortable recency key (higher = newer); variant picks the thumbnail look.
const MEDIA = [
  { id: 'm1', kind: 'screenshot', variant: 'phone', name: 'maple-mobile-390.png', chatId: 'maple', projectId: 'clinics', from: 'zot', size: '412 KB', date: 'Today 10:41', group: 'Today', w: 390, h: 844, hue: 192, t: 118 },
  { id: 'm2', kind: 'screenshot', variant: 'desktop', name: 'maple-desktop-1440.png', chatId: 'maple', projectId: 'clinics', from: 'zot', size: '1.2 MB', date: 'Today 10:38', group: 'Today', w: 1440, h: 900, hue: 192, t: 117 },
  { id: 'm3', kind: 'image', variant: 'logo', name: 'logo-maple.svg', chatId: 'maple', projectId: 'clinics', from: 'you', size: '8 KB', date: 'Today 10:02', group: 'Today', w: 512, h: 512, hue: 196, t: 116 },
  { id: 'm4', kind: 'screenshot', variant: 'dialog', name: 'wifi-error-dialog.png', chatId: 'loose-1', projectId: null, from: 'you', size: '186 KB', date: 'Today 09:15', group: 'Today', w: 1280, h: 800, hue: 228, t: 115 },
  { id: 'm5', kind: 'image', variant: 'banner', name: 'og-image-1200x630.jpg', chatId: 'maple-seo', projectId: 'clinics', from: 'zot', size: '248 KB', date: 'Today 08:50', group: 'Today', w: 1200, h: 630, hue: 200, t: 114 },
  { id: 'm6', kind: 'pdf', variant: 'doc', name: 'lighthouse-report.pdf', chatId: 'maple-seo', projectId: 'clinics', from: 'zot', size: '2.4 MB', date: 'Yesterday 17:22', group: 'Yesterday', w: null, h: null, pages: 14, hue: 200, t: 98 },
  { id: 'm7', kind: 'screenshot', variant: 'phone', name: 'maple-seo-mobile.png', chatId: 'maple-seo', projectId: 'clinics', from: 'zot', size: '388 KB', date: 'Yesterday 17:05', group: 'Yesterday', w: 390, h: 844, hue: 205, t: 97 },
  { id: 'm8', kind: 'screenshot', variant: 'app', name: 'harbor-ticket-231.png', chatId: 'harbor', projectId: 'clinics', from: 'you', size: '524 KB', date: 'Yesterday 14:31', group: 'Yesterday', w: 1440, h: 900, hue: 158, t: 96 },
  { id: 'm9', kind: 'screenshot', variant: 'phone', name: 'harbor-booking-mobile.png', chatId: 'harbor', projectId: 'clinics', from: 'zot', size: '402 KB', date: 'Yesterday 11:12', group: 'Yesterday', w: 390, h: 844, hue: 162, t: 95 },
  { id: 'm10', kind: 'screenshot', variant: 'desktop', name: 'birch-original-home.png', chatId: 'birch', projectId: 'clinics', from: 'you', size: '1.6 MB', date: 'Wed 15:40', group: 'This week', w: 1440, h: 900, hue: 30, t: 78 },
  { id: 'm11', kind: 'screenshot', variant: 'desktop', name: 'birch-redesign-home.png', chatId: 'birch', projectId: 'clinics', from: 'zot', size: '1.4 MB', date: 'Wed 16:55', group: 'This week', w: 1440, h: 900, hue: 172, t: 79 },
  { id: 'm12', kind: 'image', variant: 'photo', name: 'birch-practice-exterior.jpg', chatId: 'birch', projectId: 'clinics', from: 'you', size: '3.1 MB', date: 'Wed 15:41', group: 'This week', w: 1600, h: 1067, hue: 205, t: 77 },
  { id: 'm13', kind: 'image', variant: 'board', name: 'responsive-board.png', chatId: 'studio-1', projectId: 'studio', from: 'zot', size: '2.2 MB', date: 'Tue 11:20', group: 'This week', w: 1600, h: 1200, hue: 84, t: 76 },
  { id: 'm14', kind: 'file', variant: 'doc', name: 'design-tokens.json', chatId: 'studio-1', projectId: 'studio', from: 'zot', size: '14 KB', date: 'Mon 09:12', group: 'This week', w: null, h: null, hue: 84, t: 74 },
  { id: 'm15', kind: 'image', variant: 'desktop', name: 'title-hero-variants.png', chatId: 'titles', projectId: 'clinics', from: 'zot', size: '960 KB', date: 'Mon 10:03', group: 'This week', w: 1440, h: 900, hue: 250, t: 75 },
  { id: 'm16', kind: 'screenshot', variant: 'desktop', name: 'steel-product-grid.png', chatId: 'steel-1', projectId: 'steel', from: 'zot', size: '870 KB', date: 'Oct 21', group: 'Older', w: 1440, h: 900, hue: 22, t: 40 },
  { id: 'm17', kind: 'pdf', variant: 'doc', name: 'steel-spec-sheet.pdf', chatId: 'steel-1', projectId: 'steel', from: 'you', size: '640 KB', date: 'Oct 21', group: 'Older', w: null, h: null, pages: 3, hue: 22, t: 39 },
  { id: 'm18', kind: 'image', variant: 'logo', name: 'studio-icon-dark.png', chatId: 'studio-1', projectId: 'studio', from: 'you', size: '64 KB', date: 'Oct 18', group: 'Older', w: 1024, h: 1024, hue: 84, dark: true, t: 38 },
];

const FALLBACK_CHATS = {
  maple: 'Maple Dental – mobile fixes',
  'maple-seo': 'Maple – SEO pass',
  harbor: 'Harbor booking bugs',
  birch: 'Birch redesign',
  titles: 'Hero title variants',
  'studio-1': 'Studio design system',
  'steel-1': 'Steel shop product pages',
  'loose-1': 'Wi-Fi error on laptop',
};
const FALLBACK_PROJECTS = { clinics: 'Clinics', studio: 'Zot Studio', steel: 'Steelworks Ltd' };

const KIND_LABEL = { screenshot: 'Screenshot', image: 'Image', pdf: 'PDF document', file: 'File' };

function sizeToBytes(s) {
  const m = /([\d.]+)\s*(KB|MB|GB|B)/i.exec(s || '');
  if (!m) return 0;
  const mult = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[m[2].toUpperCase()];
  return parseFloat(m[1]) * mult;
}

/* ------------------------------------------------------------------ */
/* Thumbnails: inline SVG data URIs                                     */
/* ------------------------------------------------------------------ */

const H = (h) => ((Math.round(h) % 360) + 360) % 360;
const hsl = (h, s, l, a) => (a == null ? `hsl(${H(h)},${s}%,${l}%)` : `hsla(${H(h)},${s}%,${l}%,${a})`);
const rect = (x, y, w, h, rx, fill, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const circ = (cx, cy, r, fill, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${extra}/>`;
const grad = (id, a, b, vertical = false) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

function svgUri(vw, vh, body, defs = '', ow = vw, oh = vh) {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${ow}" height="${oh}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
}

function browserChrome(hue, W) {
  return (
    rect(0, 0, W, 44, 0, hsl(hue, 8, 91)) +
    circ(26, 22, 6, '#ff5f57') + circ(46, 22, 6, '#febc2e') + circ(66, 22, 6, '#28c840') +
    rect(W / 2 - 340, 11, 680, 22, 11, '#fff')
  );
}

function phoneThumb(hue) {
  const W = 390, Ht = 844;
  const ink = hsl(hue, 25, 20), mute = hsl(hue, 12, 74), acc = hsl(hue, 58, 42);
  const card = (x) =>
    rect(x, 592, 175, 200, 16, '#fff', `stroke="${hsl(hue, 20, 88)}" stroke-width="2"`) +
    rect(x + 12, 604, 151, 96, 10, hsl(hue, 40, 91)) +
    rect(x + 14, 718, 120, 12, 6, ink) +
    rect(x + 14, 742, 140, 8, 4, mute) + rect(x + 14, 758, 100, 8, 4, mute);
  const defs = grad('g', hsl(hue, 55, 82), hsl(hue + 30, 50, 68)) +
    `<clipPath id="c"><rect x="16" y="116" width="358" height="230" rx="18"/></clipPath>`;
  const body =
    rect(0, 0, W, Ht, 0, hsl(hue, 30, 97)) +
    rect(26, 16, 40, 10, 5, hsl(hue, 20, 30)) + rect(316, 16, 14, 10, 3, hsl(hue, 20, 30)) + rect(336, 16, 28, 10, 3, hsl(hue, 20, 30)) +
    rect(0, 40, W, 60, 0, '#fff') +
    circ(40, 70, 14, acc) + rect(62, 63, 90, 14, 7, ink) +
    rect(334, 61, 24, 3, 2, ink) + rect(334, 69, 24, 3, 2, ink) + rect(334, 77, 24, 3, 2, ink) +
    `<g clip-path="url(#c)">` + rect(16, 116, 358, 230, 0, 'url(#g)') +
    circ(310, 172, 26, '#fff', 'fill-opacity=".6"') +
    `<polygon points="16,346 120,236 200,300 262,256 374,346" fill="#fff" fill-opacity=".45"/></g>` +
    rect(24, 372, 280, 22, 6, ink) + rect(24, 404, 210, 22, 6, ink) +
    rect(24, 446, 330, 10, 5, mute) + rect(24, 466, 310, 10, 5, mute) + rect(24, 486, 240, 10, 5, mute) +
    rect(24, 516, 170, 46, 23, acc) + rect(54, 535, 110, 8, 4, '#fff', 'fill-opacity=".85"') +
    card(16) + card(199) +
    rect(135, 826, 120, 5, 3, ink, 'fill-opacity=".3"');
  return svgUri(W, Ht, body, defs);
}

function desktopThumb(hue) {
  const W = 1440, Ht = 900;
  const ink = hsl(hue, 25, 18), mute = hsl(hue, 12, 76), acc = hsl(hue, 58, 42);
  const card = (x) =>
    rect(x, 610, 384, 230, 20, '#fff', `stroke="${hsl(hue, 20, 89)}" stroke-width="2"`) +
    circ(x + 46, 662, 22, hsl(hue, 50, 91)) +
    rect(x + 24, 706, 200, 16, 8, ink) +
    rect(x + 24, 738, 320, 10, 5, mute) + rect(x + 24, 758, 280, 10, 5, mute) + rect(x + 24, 778, 220, 10, 5, mute);
  const defs = grad('g', hsl(hue, 55, 82), hsl(hue + 35, 50, 66)) +
    `<clipPath id="c"><rect x="780" y="168" width="564" height="380" rx="28"/></clipPath>`;
  const body =
    rect(0, 0, W, Ht, 0, hsl(hue, 25, 97)) +
    browserChrome(hue, W) +
    rect(0, 44, W, 76, 0, '#fff') +
    circ(96, 82, 14, acc) + rect(120, 74, 120, 16, 8, ink) +
    [820, 900, 980, 1060].map((x) => rect(x, 77, 56, 10, 5, mute)).join('') +
    rect(1180, 64, 180, 36, 18, acc) +
    rect(96, 200, 560, 46, 10, ink) + rect(96, 262, 440, 46, 10, ink) +
    rect(96, 340, 520, 14, 7, mute) + rect(96, 366, 480, 14, 7, mute) + rect(96, 392, 380, 14, 7, mute) +
    rect(96, 440, 200, 54, 27, acc) +
    rect(312, 440, 180, 54, 27, '#fff', `stroke="${hsl(hue, 20, 82)}" stroke-width="2"`) +
    `<g clip-path="url(#c)">` + rect(780, 168, 564, 380, 0, 'url(#g)') +
    circ(1236, 252, 40, '#fff', 'fill-opacity=".55"') +
    `<polygon points="780,548 1000,360 1120,470 1200,410 1344,548" fill="#fff" fill-opacity=".4"/></g>` +
    card(96) + card(528) + card(960);
  return svgUri(W, Ht, body, defs);
}

function appThumb(hue) {
  const W = 1440, Ht = 900;
  const ink = hsl(hue, 20, 20), mute = hsl(hue, 10, 76);
  const dots = [hsl(140, 50, 46), hsl(38, 90, 52), hsl(0, 68, 58), hsl(140, 50, 46), hsl(210, 60, 55), hsl(38, 90, 52), hsl(140, 50, 46)];
  let rows = '';
  dots.forEach((d, i) => {
    const y = 170 + i * 66;
    const sel = i === 1;
    rows +=
      rect(300, y, 1100, 54, 12, sel ? hsl(hue, 50, 96) : '#fff',
        `stroke="${sel ? hsl(hue, 55, 50) : hsl(hue, 15, 89)}" stroke-width="2"`) +
      circ(330, y + 27, 7, d) +
      rect(354, y + 15, 300 + ((i * 73) % 160), 12, 6, ink) +
      rect(354, y + 34, 180 + ((i * 41) % 90), 8, 4, mute) +
      rect(1170, y + 19, 96, 16, 8, hsl(hue + i * 25, 50, 90)) +
      circ(1364, y + 27, 13, hsl(hue + i * 40, 35, 78));
  });
  const side = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const y = 100 + i * 42;
    return (i === 2 ? rect(14, y - 13, 232, 36, 10, hsl(hue, 50, 87)) : '') +
      rect(32, y - 2, 14, 14, 4, i === 2 ? hsl(hue, 55, 40) : mute) +
      rect(58, y, 110 + ((i * 37) % 70), 10, 5, i === 2 ? ink : hsl(hue, 10, 60));
  }).join('');
  const body =
    rect(0, 0, W, Ht, 0, hsl(hue, 20, 98)) +
    browserChrome(hue, W) +
    rect(0, 44, 260, Ht - 44, 0, hsl(hue, 15, 94)) + side +
    rect(300, 84, 300, 24, 8, ink) +
    rect(300, 124, 80, 24, 12, hsl(hue, 50, 88)) + rect(390, 124, 80, 24, 12, hsl(hue, 10, 92)) + rect(480, 124, 80, 24, 12, hsl(hue, 10, 92)) +
    rect(1260, 80, 140, 34, 10, hsl(hue, 58, 40)) +
    rows;
  return svgUri(W, Ht, body);
}

function dialogThumb(hue) {
  const W = 1280, Ht = 800;
  const ink = hsl(hue, 20, 18), mute = hsl(hue, 10, 74);
  const body =
    rect(0, 0, W, Ht, 0, hsl(hue, 25, 86)) +
    rect(0, Ht - 56, W, 56, 0, hsl(hue, 20, 22)) +
    [0, 1, 2, 3, 4].map((i) => rect(540 + i * 44, Ht - 44, 32, 32, 8, hsl(hue + i * 50, 40, 60))).join('') +
    rect(80, 80, 620, 420, 14, '#fff', 'fill-opacity=".7"') +
    rect(760, 140, 440, 300, 14, '#fff', 'fill-opacity=".55"') +
    rect(0, 0, W, Ht, 0, 'rgba(15,18,25,.42)') +
    rect(380, 242, 520, 300, 18, 'rgba(0,0,0,.22)') +
    rect(380, 230, 520, 300, 18, '#fff') +
    circ(440, 296, 26, hsl(0, 80, 95)) +
    rect(437, 280, 6, 20, 3, hsl(0, 68, 54)) + circ(440, 309, 3.6, hsl(0, 68, 54)) +
    rect(484, 282, 240, 18, 6, ink) +
    rect(484, 318, 360, 10, 5, mute) + rect(484, 338, 320, 10, 5, mute) + rect(484, 358, 210, 10, 5, mute) +
    rect(484, 392, 380, 36, 8, hsl(hue, 10, 96), `stroke="${hsl(hue, 10, 88)}" stroke-width="2"`) +
    rect(500, 405, 180, 10, 5, hsl(hue, 10, 62)) +
    rect(636, 462, 120, 44, 10, hsl(hue, 10, 94)) +
    rect(768, 462, 112, 44, 10, hsl(hue, 58, 44));
  return svgUri(W, Ht, body);
}

function logoThumb(hue, dark) {
  const S = 512;
  const defs = grad('g', hsl(hue, 62, 52), hsl(hue + 28, 60, 38));
  const body =
    rect(0, 0, S, S, 0, dark ? hsl(hue, 18, 13) : hsl(hue, 30, 96)) +
    (dark ? circ(256, 230, 150, hsl(hue, 60, 50), 'fill-opacity=".12"') : '') +
    rect(176, 134, 160, 160, 42, 'url(#g)') +
    circ(256, 214, 44, 'none', 'stroke="#fff" stroke-width="18"') +
    circ(286, 184, 10, '#fff') +
    rect(176, 336, 160, 20, 10, dark ? hsl(hue, 15, 88) : hsl(hue, 25, 20)) +
    rect(206, 370, 100, 10, 5, dark ? hsl(hue, 10, 45) : hsl(hue, 12, 74));
  return svgUri(S, S, body, defs);
}

function bannerThumb(hue) {
  const W = 1200, Ht = 630;
  const defs = grad('g', hsl(hue, 45, 16), hsl(hue + 35, 50, 30));
  const body =
    rect(0, 0, W, Ht, 0, 'url(#g)') +
    circ(980, 300, 230, '#fff', 'fill-opacity=".05"') +
    circ(1040, 250, 130, '#fff', 'fill-opacity=".07"') +
    rect(820, 190, 280, 210, 22, '#fff', 'fill-opacity=".1" stroke="#fff" stroke-opacity=".22" stroke-width="2"') +
    rect(846, 216, 228, 100, 12, hsl(hue, 60, 70), 'fill-opacity=".55"') +
    rect(846, 334, 160, 12, 6, '#fff', 'fill-opacity=".7"') + rect(846, 358, 110, 10, 5, '#fff', 'fill-opacity=".4"') +
    rect(80, 92, 168, 32, 16, hsl(hue + 60, 70, 70)) +
    rect(80, 170, 620, 52, 12, '#fff') + rect(80, 240, 500, 52, 12, '#fff') +
    rect(80, 332, 460, 14, 7, '#fff', 'fill-opacity=".55"') + rect(80, 360, 400, 14, 7, '#fff', 'fill-opacity=".55"') +
    circ(100, 540, 20, '#fff') + rect(132, 532, 140, 16, 8, '#fff', 'fill-opacity=".8"');
  return svgUri(W, Ht, body, defs);
}

function miniPage(x, y, w, h, hue) {
  const ink = hsl(hue, 20, 25), mute = hsl(hue, 10, 80);
  const hb = Math.max(14, h * 0.07);
  return (
    rect(x, y, w, h, 6, hsl(hue, 25, 97)) +
    rect(x, y, w, hb, 0, '#fff') +
    circ(x + hb * 0.8, y + hb / 2, hb * 0.28, hsl(hue, 58, 44)) +
    rect(x + w * 0.06, y + hb + h * 0.08, w * 0.6, h * 0.05, 4, ink) +
    rect(x + w * 0.06, y + hb + h * 0.16, w * 0.45, h * 0.05, 4, ink) +
    rect(x + w * 0.06, y + hb + h * 0.26, w * 0.7, h * 0.025, 3, mute) +
    rect(x + w * 0.06, y + hb + h * 0.31, w * 0.62, h * 0.025, 3, mute) +
    rect(x + w * 0.06, y + hb + h * 0.4, w * 0.88, h * 0.4, 10, hsl(hue, 45, 86))
  );
}

function boardThumb(hue) {
  const W = 1600, Ht = 1200;
  const frame = (x, y, w, h, r, pad) =>
    rect(x, y, w, h, r, hsl(hue, 10, 20)) + miniPage(x + pad, y + pad, w - pad * 2, h - pad * 2, hue);
  const note = (x, i) =>
    rect(x, 800, 240, 170, 14, hsl(hue + i * 45, 70, 88)) +
    rect(x + 22, 830, 150, 12, 6, hsl(hue + i * 45, 30, 35)) +
    rect(x + 22, 858, 190, 9, 5, hsl(hue + i * 45, 25, 60)) +
    rect(x + 22, 878, 160, 9, 5, hsl(hue + i * 45, 25, 60));
  const body =
    rect(0, 0, W, Ht, 0, hsl(hue, 12, 94)) +
    rect(80, 70, 320, 26, 8, hsl(hue, 20, 22)) + rect(80, 110, 220, 12, 6, hsl(hue, 10, 70)) +
    frame(80, 170, 820, 540, 20, 14) +
    frame(950, 230, 330, 480, 28, 14) +
    frame(1320, 330, 200, 380, 30, 10) +
    note(80, 0) + note(350, 1) + note(620, 2) + note(890, 3);
  return svgUri(W, Ht, body);
}

function photoThumb(hue) {
  const W = 1600, Ht = 1067;
  const defs = grad('g', hsl(hue + 10, 60, 78), hsl(hue + 40, 60, 93), true);
  const body =
    rect(0, 0, W, Ht, 0, 'url(#g)') +
    circ(1150, 330, 90, hsl(42, 90, 90), 'fill-opacity=".9"') +
    `<polygon points="0,760 300,470 560,700 860,420 1200,720 1600,520 1600,1067 0,1067" fill="${hsl(hue, 22, 64)}"/>` +
    `<polygon points="0,900 380,690 700,880 1000,740 1600,960 1600,1067 0,1067" fill="${hsl(hue, 28, 38)}"/>` +
    rect(560, 640, 420, 260, 6, hsl(30, 25, 92)) +
    `<polygon points="540,650 770,520 1000,650" fill="${hsl(hue, 25, 30)}"/>` +
    rect(610, 700, 90, 70, 4, hsl(hue, 40, 72)) + rect(840, 700, 90, 70, 4, hsl(hue, 40, 72)) +
    rect(735, 780, 70, 120, 4, hsl(25, 35, 38));
  return svgUri(W, Ht, body, defs);
}

const EXT_COLOR = { pdf: [0, 66, 52], json: [42, 85, 42], txt: [220, 15, 50] };

function docThumb(item) {
  const hue = item.hue;
  const ext = (item.name.split('.').pop() || 'file').toLowerCase();
  const [eh, es, el] = EXT_COLOR[ext] || [hue, 50, 45];
  const mute = hsl(hue, 12, 82);
  let lines;
  if (ext === 'json') {
    const cols = [hsl(280, 45, 60), hsl(200, 60, 50), hsl(140, 45, 45), hsl(30, 70, 55)];
    lines = [0, 1, 2, 3, 4, 5].map((i) => {
      const ind = i === 0 || i === 5 ? 0 : 10;
      return rect(160 + ind, 102 + i * 13, 22, 6, 3, cols[i % 4]) +
        rect(186 + ind, 102 + i * 13, 26 + ((i * 17) % 30), 6, 3, mute);
    }).join('');
  } else {
    lines =
      rect(160, 100, 52, 8, 4, hsl(hue, 20, 35)) +
      [0, 1, 2].map((i) => circ(170 + i * 26, 130, 9, 'none', `stroke="${hsl(140, 50, 45)}" stroke-width="3"`)).join('') +
      rect(160, 150, 80, 6, 3, mute) + rect(160, 162, 70, 6, 3, mute);
  }
  const body =
    rect(0, 0, 400, 300, 0, hsl(hue, 18, 95)) +
    `<path d="M146 54a12 12 0 0 1 12-12h64l38 38v118a12 12 0 0 1-12 12h-90a12 12 0 0 1-12-12z" fill="#fff" stroke="${hsl(hue, 15, 84)}" stroke-width="2"/>` +
    `<path d="M222 42v26a12 12 0 0 0 12 12h26z" fill="${hsl(hue, 15, 88)}"/>` +
    lines +
    rect(124, 172, 64, 28, 8, hsl(eh, es, el)) +
    `<text x="156" y="191" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="13" font-weight="700" letter-spacing=".5" fill="#fff">${ext.toUpperCase().slice(0, 4)}</text>`;
  return svgUri(400, 300, body, '', 800, 600);
}

export function thumbFor(item) {
  const hue = item.hue ?? 210;
  switch (item.variant) {
    case 'phone': return phoneThumb(hue);
    case 'app': return appThumb(hue);
    case 'dialog': return dialogThumb(hue);
    case 'logo': return logoThumb(hue, item.dark);
    case 'banner': return bannerThumb(hue);
    case 'board': return boardThumb(hue);
    case 'photo': return photoThumb(hue);
    case 'doc': return docThumb(item);
    default:
      if (item.kind === 'pdf' || item.kind === 'file') return docThumb(item);
      if (item.h > item.w) return phoneThumb(hue);
      return desktopThumb(hue);
  }
}

const THUMBS = Object.fromEntries(MEDIA.map((m) => [m.id, thumbFor(m)]));

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const KIND_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'screenshot', label: 'Screenshots' },
  { id: 'image', label: 'Images' },
  { id: 'file', label: 'Files' },
];

// Media always belongs to one project (or to the loose "No project" chats). Never mixed.
const projectOf = (m, chatById) => { const c = chatById[m.chatId]; return c ? c.project ?? null : m.projectId; };
export function mediaCountFor(projectId, chats = []) {
  const byId = Object.fromEntries(chats.map((c) => [c.id, c]));
  const want = projectId ?? null;
  return MEDIA.filter((m) => (byId[m.chatId] || !chats.length) && projectOf(m, byId) === want).length;
}

export default function MediaLibrary({ project = null, projects = [], chats = [], onOpenChat, onClose, toast }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const scope = project ? project.id : null;
  const [sort, setSort] = useState('new');
  const [openId, setOpenId] = useState(null);

  const say = (msg) => toast?.(msg);

  const chatById = useMemo(() => Object.fromEntries(chats.map((c) => [c.id, c])), [chats]);
  const projById = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p])), [projects]);

  // Enrich items with chat title + resolved project (host data wins over demo fallback).
  const items = useMemo(() => MEDIA.filter((m) => chatById[m.chatId] && projectOf(m, chatById) === scope).map((m) => {
    const chat = chatById[m.chatId];
    const projectId = chat ? chat.project ?? null : m.projectId;
    const p = projectId ? projById[projectId] : null;
    return {
      ...m,
      projectId,
      chatTitle: chat?.title || FALLBACK_CHATS[m.chatId] || 'Untitled chat',
      projectName: projectId ? (p?.name || FALLBACK_PROJECTS[projectId] || projectId) : null,
      projectHue: p?.hue ?? m.hue,
      bytes: sizeToBytes(m.size),
    };
  }), [chatById, projById, scope]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((m) => {
      if (kind === 'screenshot' && m.kind !== 'screenshot') return false;
      if (kind === 'image' && m.kind !== 'image') return false;
      if (kind === 'file' && m.kind !== 'file' && m.kind !== 'pdf') return false;
      if (needle && !m.name.toLowerCase().includes(needle) && !m.chatTitle.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [items, q, kind]);

  // Sections in display order; `flat` drives lightbox navigation.
  const sections = useMemo(() => {
    if (sort === 'size') {
      const list = [...filtered].sort((a, b) => b.bytes - a.bytes);
      return list.length ? [{ title: 'Largest first', items: list }] : [];
    }
    return GROUPS.map((g) => ({
      title: g,
      items: filtered.filter((m) => m.group === g).sort((a, b) => b.t - a.t),
    })).filter((s) => s.items.length);
  }, [filtered, sort]);
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  const openIndex = openId ? flat.findIndex((m) => m.id === openId) : -1;

  const showInChat = (m) => {
    setOpenId(null);
    onOpenChat?.(m.chatId);
    onClose?.();
  };

  const clearFilters = () => { setQ(''); setKind('all'); };
  const filtering = q || kind !== 'all';

  return (
    <div className="md-root">
      <header className="md-head">
        <div className="md-title">
          Media
          <span className="md-scope" title="Only files from chats of this project are shown">
            {project ? <><i style={{ background: `hsl(${project.hue ?? 200} 60% 52%)` }} />{project.name}</> : 'No project'}
          </span>
          <span className="md-count">
            {filtering ? `${filtered.length} of ${items.length}` : items.length}
          </span>
        </div>

        <label className="md-search">
          <Search size={14} aria-hidden="true" />
          <input
            className="md-input"
            type="search"
            placeholder="Search files or chats"
            aria-label="Search media"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>

        <div className="md-seg" role="group" aria-label="Media type">
          {KIND_FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={kind === f.id} onClick={() => setKind(f.id)}>
              {f.label}
            </button>
          ))}
        </div>

        <select className="md-select" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="new">Newest</option>
          <option value="size">Largest</option>
        </select>

        <div className="md-spacer" />
        <button type="button" className="ibtn sm md-close" aria-label="Close media library" title="Close" onClick={() => onClose?.()}>
          <X size={16} />
        </button>
      </header>

      <div className="md-body">
        {sections.length === 0 ? (
          <div className="md-empty">
            <div className="md-empty-ico"><ImageOff size={22} /></div>
            <div className="md-empty-title">{items.length ? 'No media matches' : 'No media here yet'}</div>
            <div className="md-empty-sub">{items.length ? 'Try another search term or type.' : `Images and files sent in chats of ${project ? project.name : 'chats without a project'} will show up here.`}</div>
            {filtering && <button type="button" className="btn sm" onClick={clearFilters}>Clear filters</button>}
          </div>
        ) : (
          sections.map((s) => (
            <section className="md-group" key={s.title}>
              <h3 className="md-group-title">{s.title}<span>{s.items.length}</span></h3>
              <div className="md-grid">
                {s.items.map((m) => (
                  <MediaCard
                    key={m.id}
                    item={m}
                    onOpen={() => setOpenId(m.id)}
                    onCopy={() => say('Copied')}
                    onShow={() => showInChat(m)}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      {openIndex >= 0 && (
        <Lightbox
          items={flat}
          index={openIndex}
          onIndex={(i) => setOpenId(flat[i].id)}
          onDismiss={() => setOpenId(null)}
          onShow={showInChat}
          say={say}
        />
      )}
    </div>
  );
}

function isPortrait(m) {
  return m.w && m.h && m.h > m.w;
}

function MediaCard({ item, onOpen, onCopy, onShow }) {
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  return (
    <div
      className="md-card"
      role="button"
      tabIndex={0}
      aria-label={`Open ${item.name}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
      }}
    >
      <div className={'md-thumb' + (isPortrait(item) ? ' portrait' : '')}>
        <img src={THUMBS[item.id]} alt="" draggable={false} loading="lazy" />
        {item.from === 'zot' && <span className="md-badge">zot</span>}
        <div className="md-actions">
          <button type="button" className="md-act" title="Copy" aria-label={`Copy ${item.name}`} onClick={stop(onCopy)}>
            <Copy size={13} />
          </button>
          <button type="button" className="md-act" title="Show in chat" aria-label={`Show ${item.name} in chat`} onClick={stop(onShow)}>
            <MessageSquare size={13} />
          </button>
        </div>
      </div>
      <div className="md-name" title={item.name}>{item.name}</div>
      <div className="md-meta">{item.chatTitle} · {item.size}</div>
    </div>
  );
}

function Lightbox({ items, index, onIndex, onDismiss, onShow, say }) {
  const item = items[index];
  const closeRef = useRef(null);
  const hasPrev = index > 0;
  const hasNext = index < items.length - 1;

  // Keep latest handlers for the stable key listener.
  const nav = useRef({});
  nav.current = { index, hasPrev, hasNext, onIndex, onDismiss };

  useEffect(() => {
    const prevFocus = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => {
      const n = nav.current;
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); n.onDismiss();
      } else if (e.key === 'ArrowLeft' && n.hasPrev) {
        e.preventDefault(); n.onIndex(n.index - 1);
      } else if (e.key === 'ArrowRight' && n.hasNext) {
        e.preventDefault(); n.onIndex(n.index + 1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, []);

  const isFile = item.kind === 'file' || item.kind === 'pdf';
  const dims = item.w && item.h
    ? `${item.w} × ${item.h}`
    : item.pages ? `${item.pages} pages` : '—';

  return createPortal(
    <div className="md-lb" role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="md-stage" onClick={(e) => { if (e.target === e.currentTarget) onDismiss(); }}>
        <div className="md-lb-top">
          <span>{index + 1} / {items.length}</span>
          <span className="md-lb-hint">← → to browse · Esc to close</span>
        </div>
        <img
          key={item.id}
          className={'md-lb-img' + (isFile ? ' doc' : '')}
          src={THUMBS[item.id]}
          alt={item.name}
          draggable={false}
        />
        <button type="button" className="md-nav prev" aria-label="Previous" disabled={!hasPrev} onClick={() => onIndex(index - 1)}>
          <ChevronLeft size={20} />
        </button>
        <button type="button" className="md-nav next" aria-label="Next" disabled={!hasNext} onClick={() => onIndex(index + 1)}>
          <ChevronRight size={20} />
        </button>
      </div>

      <aside className="md-side">
        <div className="md-side-head">
          <div className="md-side-name">{item.name}</div>
          <button ref={closeRef} type="button" className="ibtn sm" aria-label="Close preview" title="Close (Esc)" onClick={onDismiss}>
            <X size={16} />
          </button>
        </div>

        <dl className="md-info">
          <dt>Type</dt><dd>{KIND_LABEL[item.kind]}</dd>
          <dt>Size</dt><dd>{item.size}</dd>
          <dt>{item.pages ? 'Pages' : 'Dimensions'}</dt><dd className="md-num">{dims}</dd>
          <dt>Date</dt><dd>{item.date}</dd>
          <dt>From</dt>
          <dd>{item.from === 'zot' ? <><span className="md-badge inline">zot</span> generated</> : 'Sent by you'}</dd>
          <dt>Chat</dt>
          <dd><button type="button" className="md-link" onClick={() => onShow(item)}>{item.chatTitle}</button></dd>
          <dt>Project</dt>
          <dd>
            {item.projectName
              ? <span className="md-proj"><i style={{ background: `hsl(${item.projectHue} 60% 52%)` }} />{item.projectName}</span>
              : <span className="md-muted">No project</span>}
          </dd>
        </dl>

        <div className="md-side-actions">
          <button type="button" className="btn primary" onClick={() => onShow(item)}>
            <MessageSquare size={14} /> Show in chat
          </button>
          <button type="button" className="btn" onClick={() => say('Copied')}>
            <Copy size={14} /> {isFile ? 'Copy file' : 'Copy image'}
          </button>
          <button type="button" className="btn" onClick={() => say(`Saved ${item.name} to Downloads`)}>
            <Download size={14} /> Save as…
          </button>
          <button type="button" className="btn" onClick={() => say('Revealed in folder')}>
            <FolderOpen size={14} /> Reveal in folder
          </button>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
