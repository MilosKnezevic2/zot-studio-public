// @ts-check
// Input schemas of the drafts:* channels (main.cjs registerDrafts). Shape only; the handlers keep their own checks.
'use strict';
const { z, list, prompt, attachment } = require('./api/shapes.cjs');

// main.cjs validDraftKey: the composer's own keys, zs.draft.<chat> and zs.atts.<chat> (a chat may be a session file path).
const draftKey = z.string().min(1).max(2000).regex(/^zs\.(draft|atts)\./);
// The handler cuts text at 200 000 characters and answers cut: true, so a longer draft is not refused here; the cap is the
// one of a message (run:start): a longer text could not be sent either. A list keeps at most 50 records (cleanDraft).
const draftValue = z.union([prompt, list(attachment, 50)]);
// The handler reads at most 500 keys.
const keys = list(draftKey, 500);

/** @type {Record<string, { input: import('zod').ZodType }>} */
module.exports = {
  'drafts:get': { input: z.strictObject({ keys: keys.optional() }) },
  'drafts:set': { input: z.strictObject({ key: draftKey, value: draftValue }) },
  'drafts:del': { input: z.strictObject({ key: draftKey.optional(), keys: keys.optional() }) },
};
