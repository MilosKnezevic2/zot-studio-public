// Theme = base (dark|light, picks the neutral/semantic defaults in mockup.css) + overrides.
const dark = (bg, side, panel, surface, raised, sunken) => ({ '--bg': bg, '--side': side, '--panel': panel, '--surface': surface, '--raised': raised, '--sunken': sunken });
const accent = (a, ink, text, soft) => ({ '--accent': a, '--accent-ink': ink, '--accent-text': text, '--accent-soft': soft });

export const THEMES = [
  { id: 'graphite', name: 'Graphite Lime', base: 'dark', swatch: ['#0b0c0e', '#15181b', '#c6f24e'], vars: {} },
  { id: 'midnight', name: 'Midnight Blue', base: 'dark', swatch: ['#0a0d14', '#131826', '#6ea8ff'],
    vars: { ...dark('#0a0d14', '#0c1019', '#0f131d', '#131826', '#182033', '#090c13'), ...accent('#6ea8ff', '#06101f', '#8dbbff', 'rgba(110,168,255,.13)') } },
  { id: 'ember', name: 'Ember', base: 'dark', swatch: ['#100d0b', '#1c1613', '#ff8a4c'],
    vars: { ...dark('#100d0b', '#130f0d', '#17120f', '#1c1613', '#231b17', '#0e0b09'), ...accent('#ff8a4c', '#1a0d05', '#ffa26e', 'rgba(255,138,76,.13)') } },
  { id: 'aurora', name: 'Aurora Violet', base: 'dark', swatch: ['#0c0b13', '#16141f', '#b794ff'],
    vars: { ...dark('#0c0b13', '#0f0d17', '#12101b', '#16141f', '#1c1928', '#0a0910'), ...accent('#b794ff', '#140a26', '#c9afff', 'rgba(183,148,255,.14)') } },
  { id: 'deepsea', name: 'Deep Sea', base: 'dark', swatch: ['#081012', '#101c1f', '#3de0c8'],
    vars: { ...dark('#081012', '#0a1315', '#0d181b', '#101c1f', '#152428', '#070e10'), ...accent('#3de0c8', '#04201c', '#5fe9d4', 'rgba(61,224,200,.12)') } },
  { id: 'mono', name: 'Mono', base: 'dark', swatch: ['#0c0c0c', '#171717', '#f2f2f2'],
    vars: { ...dark('#0c0c0c', '#0f0f0f', '#131313', '#171717', '#1d1d1d', '#0a0a0a'), ...accent('#f2f2f2', '#111111', '#ffffff', 'rgba(255,255,255,.1)') } },
  { id: 'paper', name: 'Paper', base: 'light', swatch: ['#f7f7f5', '#ffffff', '#c6f24e'], vars: {} },
  { id: 'sky', name: 'Sky', base: 'light', swatch: ['#f4f7fb', '#ffffff', '#2563eb'],
    vars: { ...dark('#f4f7fb', '#eaf0f7', '#f9fbfd', '#ffffff', '#ffffff', '#eef3f9'), ...accent('#2563eb', '#ffffff', '#1d4ed8', 'rgba(37,99,235,.1)') } },
  { id: 'sand', name: 'Sand', base: 'light', swatch: ['#f6f2ea', '#fffdf8', '#e2622b'],
    vars: { ...dark('#f6f2ea', '#efe9de', '#faf7f1', '#fffdf8', '#fffdf8', '#f1ece1'), ...accent('#e2622b', '#ffffff', '#b8461a', 'rgba(226,98,43,.12)') } },
];

const ALL_KEYS = ['--bg', '--side', '--panel', '--surface', '--raised', '--sunken', '--accent', '--accent-ink', '--accent-text', '--accent-soft'];

export function getTheme(id) { return THEMES.find(t => t.id === id) || THEMES[0]; }
export function savedThemeId() { try { return getTheme(localStorage.getItem('zs.themeId')).id; } catch { return 'graphite'; } }

export function applyTheme(id) {
  const t = getTheme(id);
  const root = document.documentElement;
  root.dataset.theme = t.base;
  for (const k of ALL_KEYS) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  try { localStorage.setItem('zs.themeId', t.id); } catch { /* storage blocked */ }
  try {
    if (window.zot && window.zot.setTheme) {
      const p = window.zot.setTheme({ base: t.base, color: t.swatch[0], symbol: t.base === 'dark' ? '#a3a8ae' : '#4d535a' });
      if (p && p.catch) p.catch(() => {});
    }
  } catch { /* window chrome is cosmetic */ }
  return t;
}
