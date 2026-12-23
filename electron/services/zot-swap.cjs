// @ts-check
// Replaces zot.exe with a checked newer one and puts the old one back when the new one does not work. A small state file
// (<userData>/zot-update.json) is written before the first rename, so a swap that a crash or a power cut stopped is
// finished or undone at the next start.
// Windows locks a running exe against overwriting and deleting but allows renaming it (unit test S01 measures it), so a zot
// in a terminal keeps running from the renamed old file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const fsp = fs.promises;

/**
 * @typedef {{ exe: string, prev: string, from: string, to: string }} Swap
 * @typedef {{ swap: Swap | null, failed: Record<string, number>, last: { version: string, from: string, at: string } | null, checked?: string }} State
 * checked: the local day (YYYY-MM-DD) of the last check that reached the release
 * @typedef {(exe: string, version: string) => Promise<boolean>} Check does this exe start and report this version
 */

// Next to zot.exe, because only a rename inside one drive is atomic. The names are this module's own.
/** @param {string} exe */
const names = (exe) => ({ fresh: path.join(path.dirname(exe), 'zot.studio-new.exe'), prev: path.join(path.dirname(exe), 'zot.studio-prev.exe') });
const OWN_OLD = /^zot\.studio-old-\d+\.exe$/;

/** @param {string} file @returns {State} */
function readState(file) {
  /** @type {any} */
  let j = null;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet, or damaged: start clean */ }
  const s = j && typeof j === 'object' ? j : {};
  const w = s.swap, abs = (/** @type {unknown} */ p) => typeof p === 'string' && path.isAbsolute(p);
  // The swap entry names files that get renamed: only the pair this module writes is accepted, for a file named zot.exe.
  const good = w && typeof w === 'object' && abs(w.exe) && path.basename(w.exe).toLowerCase() === 'zot.exe' && w.prev === names(w.exe).prev && typeof w.from === 'string' && typeof w.to === 'string';
  /** @type {Record<string, number>} */
  const failed = {};
  if (s.failed && typeof s.failed === 'object') for (const [k, n] of Object.entries(s.failed).slice(-20)) if (typeof n === 'number') failed[k] = n;
  const l = s.last;
  const checked = typeof s.checked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.checked) ? s.checked : '';
  return { swap: good ? w : null, failed, last: l && typeof l.version === 'string' ? { version: l.version, from: String(l.from || ''), at: String(l.at || '') } : null, checked };
}
/** @param {string} file @param {State} state */
async function writeState(file, state) {
  const tmp = `${file}.tmp-${process.pid}`;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(tmp, JSON.stringify(state, null, 1), { flush: true });
  await rename(tmp, file);
}

// A virus scanner holds a new file for a moment: a few short tries.
/** @param {string} a @param {string} b */
async function rename(a, b) {
  for (let i = 0; ; i++) {
    try { await fsp.rename(a, b); return; } catch (e) {
      const code = /** @type {NodeJS.ErrnoException} */ (e).code || '';
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw e;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}
/** @param {string} f */
const there = (f) => fsp.access(f).then(() => true, () => false);
/** @param {string} f */
const remove = (f) => fsp.rm(f, { force: true }).catch(() => {});

// Makes room for the copy that is kept. One that still runs in a terminal cannot be deleted, only renamed; such files are
// removed at a later update.
/** @param {string} prev */
async function clearPrev(prev) {
  const dir = path.dirname(prev);
  for (const n of await fsp.readdir(dir).catch(() => /** @type {string[]} */ ([]))) if (OWN_OLD.test(n)) await remove(path.join(dir, n));
  try { await fsp.rm(prev, { force: true }); } catch { await rename(prev, path.join(dir, `zot.studio-old-${Date.now()}.exe`)); }
}

// The old exe goes back to its place. The new one is moved aside first and deleted.
/** @param {Swap} w */
async function rollback(w) {
  const { fresh } = names(w.exe);
  if (!(await there(w.prev))) throw new Error('the previous zot is missing');
  if (await there(w.exe)) { await remove(fresh); await rename(w.exe, fresh); }
  await rename(w.prev, w.exe);
  await remove(fresh);
}

/**
 * @param {{ exe: string, from: string, to: string, stateFile: string, check: Check }} o
 * @returns {Promise<{ ok: true } | { ok: false, error: string, rolledBack: boolean }>}
 */
async function swap({ exe, from, to, stateFile, check }) {
  const { fresh, prev } = names(exe);
  const state = readState(stateFile);
  const w = { exe, prev, from, to };
  let moved = false;
  try {
    await clearPrev(prev);
    await writeState(stateFile, { ...state, swap: w });
    await rename(exe, prev);
    moved = true;
    await rename(fresh, exe);
    // A busy computer can miss the time limit once: a second try before the new zot counts as broken.
    if (!(await check(exe, to)) && !(await check(exe, to))) throw new Error(`zot ${to} did not start`);
    state.failed = {};
    state.last = { version: to, from, at: new Date().toISOString() };
    // The new zot is in place and works: a state file that cannot be written now only means one more check at the next start.
    await writeState(stateFile, { ...state, swap: null }).catch(() => {});
    return { ok: true };
  } catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e).code || '';
    const why = ['EPERM', 'EACCES'].includes(code) ? `Studio may not change files in ${path.dirname(exe)}` : String(/** @type {any} */ (e).message || e).slice(0, 200);
    if (moved) {
      // The state file keeps the swap when this fails: recover() tries again.
      try { await rollback(w); } catch (e2) { return { ok: false, rolledBack: false, error: `${why}. The previous zot could not be put back yet: ${String(/** @type {any} */ (e2).message || e2).slice(0, 200)}` }; }
    }
    await writeState(stateFile, { ...state, swap: null }).catch(() => {});
    return { ok: false, rolledBack: moved, error: why };
  }
}

// At start, before anything asks for zot: a swap that stopped between the two renames left no zot.exe at all.
/** @param {string} stateFile */
function recoverSync(stateFile) {
  const w = readState(stateFile).swap;
  if (w && !fs.existsSync(w.exe) && fs.existsSync(w.prev)) fs.renameSync(w.prev, w.exe);
}
// Then the rest: the exe in place is asked for its version, and undone only when it does not answer. Any version is fine: the
// person may have installed another zot meanwhile.
/** @param {string} stateFile @param {(exe: string) => Promise<string>} versionOf @returns {Promise<'none' | 'kept' | 'rolledBack'>} */
async function recover(stateFile, versionOf) {
  const state = readState(stateFile), w = state.swap;
  if (!w) return 'none';
  let res = /** @type {'kept' | 'rolledBack'} */ ('kept');
  const now = (await versionOf(w.exe)) || (await versionOf(w.exe)); // a second try, as in swap()
  if (now === w.to) state.last = { version: w.to, from: w.from, at: new Date().toISOString() };
  else if (!now && (await there(w.prev))) { await rollback(w); res = 'rolledBack'; }
  await writeState(stateFile, { ...state, swap: null });
  return res;
}

module.exports = { names, readState, writeState, swap, recoverSync, recover, remove };
