// @ts-check
// Input schema of the zotUpdate:* channel (zotupdate.cjs register). It only answers the state shown in Settings.
'use strict';
const { z } = require('../api/shapes.cjs');

/** @type {Record<string, { input: import('zod').ZodType }>} */
module.exports = { 'zotUpdate:status': { input: z.strictObject({}) } };
