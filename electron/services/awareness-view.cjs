// @ts-check
'use strict';
// What the person sees in Studio (awareness feature 4): the last `awareness:view` report of the main window and of the
// Preview Lab window, and the lines zot gets from them. With split view the main window also reports its panes
// (at most 3): each pane gets one line for every run, whatever its project; the preview, diff, layout and console lines
// keep describing the focused pane's project and are only given to a run in that project.

/** @typedef {{ projectCwd: string, chatKey: string|null, title: string, focused: boolean, visible: boolean }} PaneView */

const MAX_PANES = 3;
/** @param {unknown} v @param {number} n */
const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
/** @param {any} x @returns {PaneView} */
const paneOf = (x) => ({
  projectCwd: s(x.projectCwd, 600),
  chatKey: typeof x.chatKey === 'string' && x.chatKey ? x.chatKey.slice(0, 600) : null,
  title: s(x.title, 120),
  focused: x.focused === true,
  visible: x.visible !== false,
});
/** @param {string} p */
const baseName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;

/** @param {{ inside: (child: string, parent: string) => boolean, clip: (s: unknown, n: number) => string }} h */
function createViews({ inside, clip }) {
  /** @type {{ main: any, lab: any }} */
  const views = { main: null, lab: null }; // last report of each window, with its time

  /** Stores the report and returns what was kept (awareness.cjs checks it for new console errors). @param {any} p */
  function setView(p) {
    const src = p && p.source === 'lab' ? 'lab' : 'main';
    /** @type {any} */
    const v = { at: Date.now(), projectCwd: s(p.projectCwd, 600), chatKey: s(p.chatKey, 600) };
    if (p.preview && typeof p.preview === 'object') v.preview = { open: !!p.preview.open, url: s(p.preview.url, 400), path: s(p.preview.path, 300), width: +p.preview.width || 0, height: +p.preview.height || 0, device: s(p.preview.device, 80) };
    if (Array.isArray(p.problems)) v.problems = p.problems.slice(0, 30).map((/** @type {any} */ x) => ({ path: s(x && x.path, 200), label: s(x && x.label, 120), msg: s(x && x.msg, 240), widths: Array.isArray(x && x.widths) ? x.widths.filter(Number.isFinite).slice(0, 12) : [], sel: s(x && x.sel, 160) }));
    if (Array.isArray(p.console)) v.console = p.console.slice(-20).map((/** @type {any} */ x) => ({ level: x && x.level === 'error' ? 'error' : 'warning', text: s(x && x.text, 300), url: s(x && x.url, 200), line: +(x && x.line) || 0, at: s(x && x.at, 40) }));
    if (p.changes && typeof p.changes === 'object') v.changes = { file: s(p.changes.file, 400) };
    if (Array.isArray(p.panes)) v.panes = p.panes.filter((/** @type {any} */ x) => x && typeof x === 'object').slice(0, MAX_PANES).map(paneOf);
    views[src] = v;
    return v;
  }

  /** @param {PaneView[]} panes @returns {string[]} */
  function paneLines(panes) {
    return panes.map((p, i) => {
      const what = p.chatKey ? `chat "${clip(p.title || 'Chat', 60)}"` : 'new chat';
      const where = p.projectCwd ? `in ${baseName(p.projectCwd)} (${p.projectCwd})` : 'with no project';
      return `- Main window, pane ${i + 1} of ${panes.length}${p.focused ? ' (focused)' : ''}${p.visible ? '' : ' (not on screen)'}: ${what} ${where}`;
    });
  }

  /** @param {{ path: string }|null} here @param {number} now @returns {string[]} */
  function viewLines(here, now) {
    /** @type {string[]} */
    const L = [];
    for (const src of /** @type {const} */ (['main', 'lab'])) {
      const v = views[src];
      if (!v || now - v.at > 30 * 60e3) continue;
      const split = src === 'main' && Array.isArray(v.panes) && v.panes.length > 1;
      if (split) L.push(...paneLines(v.panes));
      if (here && v.projectCwd && !inside(v.projectCwd, here.path) && !inside(here.path, v.projectCwd)) continue;
      const where = src === 'lab' ? 'Preview Lab window' : split ? 'Main window, focused pane' : 'Main window';
      if (v.preview && v.preview.open) L.push(`- ${where}: preview of ${v.preview.path || v.preview.url || '/'} at ${v.preview.width}x${v.preview.height}${v.preview.device ? ` (${v.preview.device})` : ''}${v.preview.url ? `, ${v.preview.url}` : ''}`);
      if (v.changes && v.changes.file) L.push(`- ${where}: looking at the diff of ${v.changes.file}`);
      if (v.problems && v.problems.length) {
        L.push(`- Layout problems Studio measured (${v.problems.length}; the person may mean these):`);
        for (const x of v.problems.slice(0, 10)) L.push(`  - ${x.path || '/'} -> ${x.label}${x.msg ? `: ${x.msg}` : ''}${x.widths.length ? ` (${x.widths.join(', ')} px)` : ''}${x.sel ? ` [${x.sel}]` : ''}`);
      }
      if (v.console && v.console.length) {
        L.push(`- Browser console of that page (${v.console.length}, newest last):`);
        for (const x of v.console.slice(-8)) L.push(`  - ${x.level}: ${x.text}${x.url ? ` (${x.url.split('/').pop()}:${x.line})` : ''}`);
      }
    }
    return L;
  }

  return { setView, viewLines, views };
}

module.exports = { createViews };
