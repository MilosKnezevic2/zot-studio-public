// @ts-check
// Pure readers for the files Studio writes itself next to the state (drafts.json, backup.json, the awareness journal).
// No fs here: the callers read and parse, these functions only decide what a parsed value means. A file without a
// version field is an old file (version 0 or 1, same shape). A version higher than the one this Studio writes is read
// with the known fields only, so a newer Studio's file is never rejected and never trusted for fields we do not know.
'use strict';

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** @param {any} j */
const versionOf = (j) => (isObj(j) && typeof j.version === 'number' && Number.isFinite(j.version) ? j.version : 0);

/**
 * drafts.json: `{ version?: 1, drafts: { key: { v, at } } }`. Key and value rules stay with the caller (validDraftKey,
 * cleanDraft). Returns null when the file is not a drafts object, so the caller keeps it aside like before.
 * @param {any} json
 * @returns {{ drafts: Record<string, any>, version: number } | null}
 */
function readDrafts(json) {
  if (!isObj(json) || !isObj(json.drafts)) return null;
  return { drafts: json.drafts, version: versionOf(json) };
}

/**
 * backup.json of one backup: how many files and bytes it holds. A field that is not a finite number is null, and the
 * caller then measures the folder.
 * @param {any} json
 * @returns {{ files: number | null, bytes: number | null, version: number }}
 */
function readBackupInfo(json) {
  if (!isObj(json)) return { files: null, bytes: null, version: 0 };
  return {
    files: Number.isFinite(json.files) ? json.files : null,
    bytes: Number.isFinite(json.bytes) ? json.bytes : null,
    version: versionOf({ version: json.version }),
  };
}

const JOURNAL_FIELDS = ['t', 'task', 'files', 'outcome', 'summary', 'chat', 'ms'];
const JOURNAL_VERSION = 1;

/**
 * One line of the project journal. Lines written before versions existed have no `v` (read as 0). A line from a newer
 * Studio (`v` above 1) keeps only the fields known here. A line that is not a JSON object gives null (skipped).
 * @param {string} line
 * @returns {Record<string, any> | null}
 */
function readJournalLine(line) {
  let j;
  try { j = JSON.parse(line); } catch { return null; }
  if (!isObj(j)) return null;
  const v = typeof j.v === 'number' && Number.isFinite(j.v) ? j.v : 0;
  if (v <= JOURNAL_VERSION) return { ...j, v };
  /** @type {Record<string, any>} */
  const out = { v };
  for (const k of JOURNAL_FIELDS) if (k in j) out[k] = j[k];
  return out;
}

module.exports = { readDrafts, readBackupInfo, readJournalLine, JOURNAL_VERSION };
