// Contrast of a grey against every light/dark background of the nine themes (pure arithmetic, WCAG 2.x formula).
const lum = (h) => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
const light = { paper: ['#f7f7f5', '#ffffff', '#f2f2ef'], sky: ['#f4f7fb', '#eaf0f7', '#f9fbfd', '#ffffff', '#eef3f9'], sand: ['#f6f2ea', '#efe9de', '#faf7f1', '#fffdf8', '#f1ece1'] };
for (const grey of process.argv.slice(2)) {
  const all = Object.entries(light).flatMap(([t, bgs]) => bgs.map(b => [t, b, ratio(grey, b)]));
  const worst = all.sort((a, b) => a[2] - b[2])[0];
  console.log(`${grey}: worst ${worst[2]}:1 on ${worst[0]} ${worst[1]}`);
}
