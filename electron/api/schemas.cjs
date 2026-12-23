// @ts-check
// Every schema map and the mode it runs in. main.cjs attaches the groups in this order; the api-channels test reads
// `schemas` to know which channels are covered. A new map starts in 'report' and is switched to 'enforce' only after the
// unit suite and all eight app tests show no SCHEMA MISMATCH line (plan Decision 4).
'use strict';

/** @typedef {Record<string, { input: import('zod').ZodType, remote?: 'no' | 'read' | 'write' }>} SchemaMap */
const store = require('../services/store.schema.cjs');
/** @type {Array<{ map: SchemaMap, mode: 'report' | 'enforce' }>} */
const groups = [
  { map: store.runChats, mode: 'enforce' },
  { map: require('../drafts.schema.cjs'), mode: 'enforce' },
  { map: store.projects, mode: 'enforce' },
  { map: require('../services/tasks.schema.cjs'), mode: 'enforce' },
  { map: require('../services/zotupdate.schema.cjs'), mode: 'enforce' },
  { map: require('../services/awareness.schema.cjs'), mode: 'report' },
];
/** @type {SchemaMap} */
const schemas = Object.assign({}, ...groups.map((g) => g.map));

module.exports = { groups, schemas };
