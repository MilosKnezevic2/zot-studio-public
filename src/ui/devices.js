// Viewport library. CSS pixel sizes (portrait for phones/tablets).
export const deviceLibrary = [
  {
    group: 'Phones', items: [
      { id: 'galaxy-s24', name: 'Galaxy S24', w: 360, h: 780, kind: 'phone', note: 'most common Android width' },
      { id: 'iphone-se', name: 'iPhone SE', w: 375, h: 667, kind: 'phone', note: 'smallest current iPhone' },
      { id: 'iphone-13-mini', name: 'iPhone 13 mini', w: 375, h: 812, kind: 'phone' },
      { id: 'iphone-15', name: 'iPhone 15 / 16', w: 393, h: 852, kind: 'phone', note: 'most common iPhone' },
      { id: 'iphone-16-pro', name: 'iPhone 16 Pro', w: 402, h: 874, kind: 'phone' },
      { id: 'pixel-8', name: 'Pixel 8', w: 412, h: 915, kind: 'phone' },
      { id: 'galaxy-s24-ultra', name: 'Galaxy S24 Ultra', w: 412, h: 891, kind: 'phone' },
      { id: 'iphone-15-plus', name: 'iPhone 15 Plus / Pro Max', w: 430, h: 932, kind: 'phone' },
      { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', w: 440, h: 956, kind: 'phone' },
      { id: 'galaxy-fold', name: 'Galaxy Z Fold (cover)', w: 344, h: 882, kind: 'phone', note: 'narrowest in use' },
    ],
  },
  {
    group: 'Tablets', items: [
      { id: 'ipad-mini', name: 'iPad mini', w: 744, h: 1133, kind: 'tablet' },
      { id: 'tablet-768', name: 'iPad (classic)', w: 768, h: 1024, kind: 'tablet', note: 'the classic tablet breakpoint' },
      { id: 'galaxy-tab-s9', name: 'Galaxy Tab S9', w: 800, h: 1280, kind: 'tablet' },
      { id: 'ipad-air', name: 'iPad Air 11″', w: 820, h: 1180, kind: 'tablet' },
      { id: 'ipad-pro-11', name: 'iPad Pro 11″', w: 834, h: 1210, kind: 'tablet' },
      { id: 'ipad-pro-13', name: 'iPad Pro 13″', w: 1032, h: 1376, kind: 'tablet' },
    ],
  },
  {
    group: 'Laptops', items: [
      { id: 'laptop-1280', name: 'Laptop 1280', w: 1280, h: 800, kind: 'laptop' },
      { id: 'laptop-1366', name: 'Laptop 1366', w: 1366, h: 768, kind: 'laptop', note: 'most common budget laptop' },
      { id: 'laptop-1440', name: 'MacBook Air 13″', w: 1440, h: 900, kind: 'laptop' },
      { id: 'laptop-1536', name: 'Laptop 1536 (125% scaling)', w: 1536, h: 864, kind: 'laptop', note: 'common on Windows' },
    ],
  },
  {
    group: 'Desktops', items: [
      { id: 'desktop-1920', name: 'Full HD', w: 1920, h: 1080, kind: 'desktop', note: 'most common desktop' },
      { id: 'desktop-2560', name: 'QHD 27″', w: 2560, h: 1440, kind: 'desktop' },
    ],
  },
  {
    group: 'Popular widths (by traffic)', items: [360, 375, 390, 393, 412, 414, 430, 768, 1280, 1366, 1440, 1536, 1920]
      .map(w => ({ id: `w-${w}`, name: `${w} px`, w, h: w < 600 ? 800 : w < 1100 ? 1024 : 900, kind: w < 600 ? 'phone' : w < 1100 ? 'tablet' : w < 1700 ? 'laptop' : 'desktop', widthOnly: true })),
  },
  {
    group: 'Framework breakpoints', items: [
      { id: 'tw-sm', name: 'Tailwind sm', w: 640, h: 900, kind: 'tablet', note: '≥640' },
      { id: 'tw-md', name: 'Tailwind md', w: 768, h: 1024, kind: 'tablet', note: '≥768' },
      { id: 'tw-lg', name: 'Tailwind lg', w: 1024, h: 800, kind: 'laptop', note: '≥1024' },
      { id: 'tw-xl', name: 'Tailwind xl', w: 1280, h: 800, kind: 'laptop', note: '≥1280' },
      { id: 'tw-2xl', name: 'Tailwind 2xl', w: 1536, h: 900, kind: 'desktop', note: '≥1536' },
      { id: 'bs-md', name: 'Bootstrap md', w: 768, h: 1024, kind: 'tablet', note: '≥768' },
      { id: 'bs-lg', name: 'Bootstrap lg', w: 992, h: 800, kind: 'laptop', note: '≥992' },
      { id: 'bs-xl', name: 'Bootstrap xl', w: 1200, h: 800, kind: 'laptop', note: '≥1200' },
    ],
  },
];

export const allDevices = deviceLibrary.flatMap(g => g.items);
export const DEFAULT_MY_DEVICES = ['galaxy-s24', 'iphone-15', 'iphone-15-plus', 'ipad-air', 'laptop-1366', 'desktop-1920'];

const KINDS = ['phone', 'tablet', 'laptop', 'desktop'];
// Whatever is in storage (older version, hand-edited, half-written), only well-formed devices come out.
export function cleanDevices(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const d of list) {
    if (!d || typeof d !== 'object') continue;
    const w = Math.round(+d.w), h = Math.round(+d.h);
    if (!(w >= 200 && w <= 4000)) continue;
    const id = String(d.id || `custom-${w}`);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ ...d, id, name: String(d.name || `${w} px`).slice(0, 40), w, h: h >= 200 && h <= 4000 ? h : 900, kind: KINDS.includes(d.kind) ? d.kind : (w < 600 ? 'phone' : w < 1100 ? 'tablet' : w < 1700 ? 'laptop' : 'desktop') });
    if (out.length >= 24) break;
  }
  return out;
}
export const defaultDevices = () => DEFAULT_MY_DEVICES.map(id => allDevices.find(d => d.id === id)).filter(Boolean);
export function loadMyDevices() {
  try {
    const saved = cleanDevices(JSON.parse(localStorage.getItem('zs.myDevices') || 'null'));
    if (saved.length) return saved;
  } catch { /* ignore */ }
  return defaultDevices();
}
export function saveMyDevices(list) { try { localStorage.setItem('zs.myDevices', JSON.stringify(cleanDevices(list))); } catch { /* storage full or blocked */ } }
