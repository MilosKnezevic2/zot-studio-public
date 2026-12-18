// @ts-check
// Shapes every channel schema is built from (zod). Written once here so the rules cannot drift apart.
'use strict';
const path = require('path');
const { z } = require('zod');
const { IS_WIN } = require('../zot.cjs');

// A plain local path: no NUL, no device or \\?\ namespace, no network share, absolute. Returns the resolved path or ''.
/** @param {unknown} p @returns {string} */
function safeLocalPath(p) {
  if (typeof p !== 'string' || !p || p.length > 1000 || /[\0\r\n]/.test(p)) return '';
  if (IS_WIN) {
    if (/^[\\/]{2}/.test(p)) return ''; // \\server\share, \\?\, \\.\
    if (!/^[a-zA-Z]:[\\/]/.test(p)) return '';
    if (/(^|[\\/])(con|prn|aux|nul|com\d|lpt\d)(\.[^\\/]*)?([\\/]|$)/i.test(p)) return '';
  } else if (!p.startsWith('/')) return '';
  return path.resolve(p);
}

const absPath = z.string().min(1).max(1000).refine((p) => safeLocalPath(p) !== '', { message: 'not a local absolute path' });
const id = z.string().min(1).max(80).regex(/^[A-Za-z0-9._-]+$/);

/** @param {number} max */
const text = (max) => z.string().max(max);
const shortText = text(200);
// run:start had no length cap before Phase 2A (a paste of any size went to zot through stdin); this cap is far above a real paste.
const prompt = text(10000000);
// What zot is asked to use (App.jsx sends undefined, null or '' when no model is chosen yet); the handlers check the format.
const modelField = shortText.nullable().optional();
/**
 * @template {import('zod').ZodType} T
 * @param {T} item
 * @param {number} max
 */
const list = (item, max) => z.array(item).max(max);
// Wider than absPath on purpose: a project folder or a dropped file may be on a network share (\\server\share), and
// run:start and chats:attach accept any absolute path there today. Device paths (\\?\, \\.\) and line breaks are refused.
const anyAbsPath = z.string().min(1).max(1000)
  .refine((p) => !/[\0\r\n]/.test(p) && !/^[\\/]{2}[?.][\\/]/.test(p) && path.isAbsolute(p), { message: 'not an absolute path' });
// Only the shape: that the file is inside the sessions folder is checked in store.cjs (isSessionKey, a string comparison
// made before any disk access), where that folder is known. Built on anyAbsPath: the zot home (ZOT_HOME, %LOCALAPPDATA%)
// may be on a network share, and every saved chat is keyed by its session file.
const sessionFile = anyAbsPath.refine((p) => p.toLowerCase().endsWith('.jsonl'), { message: 'not a .jsonl file' });
// An attachment as chats:attach returns it (store.cjs mediaEntry) and drafts keep it (main.cjs cleanDraft). Loose: a record
// an older Studio left in localStorage may carry other fields, and the handlers read only these.
const attachment = z.looseObject({
  id: text(4000).optional(), file: text(4000).optional(), url: text(4000).optional(), name: text(4000).optional(),
  kind: text(4000).optional(), from: text(4000).optional(), time: text(4000).optional(), bytes: z.number().optional(),
});

module.exports = { z, safeLocalPath, absPath, sessionFile, id, text, shortText, prompt, modelField, list, anyAbsPath, attachment };
