'use strict';
// Per-version snapshot of Studio's state file. At the first start of a new Studio version, before anything is saved,
// the file that start loaded is copied to studio-state.before-<version>.json, so data that a new version damaged can
// be put back by hand. The newest 3 are kept. Errors are only logged: this never stops Studio from starting, and it
// never writes to the state file or its .bak.
const fs = require('fs');
const path = require('path');

const KEEP = 3;
const PREFIX = 'studio-state.before-';

// chosen: the candidate the state was loaded from ({ buf, json }); version: the running Studio version.
// Returns the snapshot file, or '' when none was written.
function snapshotState({ dir, version, chosen, log }) {
  const say = (...a) => { try { if (log) log(...a); } catch { /* logging never breaks a start */ } };
  if (!chosen || !Buffer.isBuffer(chosen.buf) || !chosen.json || typeof version !== 'string' || !version) return '';
  if (chosen.json.appVersion === version) return '';
  const file = path.join(dir, `${PREFIX}${version.replace(/[^\w.+-]/g, '_').slice(0, 40)}.json`);
  let written = '';
  try {
    // The first snapshot of a version is the real "before": a later start of the same version never replaces it.
    let st = null;
    try { st = fs.lstatSync(file); } catch { /* not there yet */ }
    if (st && st.isFile()) return '';
    const tmp = `${file}.tmp-${process.pid}`;
    try { fs.writeFileSync(tmp, chosen.buf); fs.renameSync(tmp, file); written = file; } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* never written */ }
      throw e;
    }
  } catch (e) { say('the state snapshot could not be written', file, e); }
  prune(dir, say);
  return written;
}

// Only this step's own files are removed: snapshots beyond the newest 3, and temporary files a kill left behind.
function prune(dir, say) {
  try {
    const own = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() && e.name.startsWith(PREFIX));
    for (const e of own) if (/\.json\.tmp-\d+$/.test(e.name)) { try { fs.unlinkSync(path.join(dir, e.name)); } catch { /* in use */ } }
    const snaps = own.filter(e => e.name.endsWith('.json')).map(e => {
      const f = path.join(dir, e.name);
      let t = 0;
      try { t = fs.statSync(f).mtimeMs; } catch { /* gone */ }
      return { f, t };
    });
    snaps.sort((a, b) => b.t - a.t || (a.f < b.f ? 1 : -1));
    for (const s of snaps.slice(KEEP)) { try { fs.unlinkSync(s.f); } catch (e) { say('an old state snapshot could not be removed', s.f, e); } }
  } catch (e) { say('old state snapshots could not be cleaned up', e); }
}

module.exports = { snapshotState, KEEP, PREFIX };
