// @ts-check
// electron/owned-files.cjs: pure readers for drafts.json, backup.json and the journal lines, one fixture per old version
// of each file plus a damaged one. Fixtures hold generic data only.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'owned');

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => {
  n++; if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`);
};
/** @param {string} f */
const text = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
/** @param {string} f @returns {any} */
const parse = (f) => { try { return JSON.parse(text(f)); } catch { return undefined; } };

try {
  const { readDrafts, readBackupInfo, readJournalLine } = require('../../../electron/owned-files.cjs');

  const d0 = readDrafts(parse('drafts-nov.json'));
  ok('D01 drafts without a version: version 0, both drafts', d0 && d0.version === 0 && Object.keys(d0.drafts).length === 2, JSON.stringify(d0));
  const d1 = readDrafts(parse('drafts-v1.json'));
  ok('D02 drafts v1', d1 && d1.version === 1 && d1.drafts['zs.draft.chat1'].v === 'Fix the header');
  const d2 = readDrafts(parse('drafts-v2-future.json'));
  ok('D03 drafts of a newer version: known fields read, version reported', d2 && d2.version === 2 && Object.keys(d2.drafts).length === 1 && !('extra' in d2));
  ok('D04 damaged drafts file (parse fails) is undefined here, so the caller keeps it aside', parse('drafts-damaged.json') === undefined);
  ok('D05 not a drafts object gives null', readDrafts(null) === null && readDrafts([]) === null && readDrafts({}) === null && readDrafts({ drafts: [] }) === null && readDrafts({ drafts: 'x' }) === null);
  ok('D06 a non-numeric version counts as missing', readDrafts({ version: 'x', drafts: {} })?.version === 0);

  const b0 = readBackupInfo(parse('backup-nov.json'));
  ok('B01 backup.json without a version: files, bytes, version 0', b0.files === 42 && b0.bytes === 123456 && b0.version === 0, JSON.stringify(b0));
  const b1 = readBackupInfo(parse('backup-v1.json'));
  ok('B02 backup.json v1', b1.files === 7 && b1.bytes === 2048 && b1.version === 1);
  ok('B03 damaged backup.json (parse fails) is undefined here, the caller measures the folder', parse('backup-damaged.json') === undefined);
  const bn = readBackupInfo({ files: 'x', bytes: NaN });
  ok('B04 fields that are not finite numbers are null', bn.files === null && bn.bytes === null && bn.version === 0);
  const bh = readBackupInfo({ version: 9, files: 3, bytes: 5, other: 1 });
  ok('B05 a newer version keeps the known fields only', bh.files === 3 && bh.bytes === 5 && bh.version === 9 && !('other' in bh));
  ok('B06 null or a non-object gives empty info', readBackupInfo(null).bytes === null && readBackupInfo(5).files === null && readBackupInfo([]).version === 0);
  ok('B07 only bytes finite: files stays null (no measuring needed for bytes)', (() => { const r = readBackupInfo({ bytes: 10 }); return r.bytes === 10 && r.files === null; })());

  const lines = (/** @type {string} */ f) => text(f).split('\n').filter(Boolean);
  const j0 = readJournalLine(lines('journal-nov.jsonl')[0]);
  ok('J01 journal line without v reads as v 0, fields kept', j0 && j0.v === 0 && j0.task === 'Add a footer' && j0.ms === 4200 && j0.files.length === 1, JSON.stringify(j0));
  const j1 = readJournalLine(lines('journal-v1.jsonl')[0]);
  ok('J02 journal line v1', j1 && j1.v === 1 && j1.task === 'Fix the header' && j1.chat === null);
  const j2 = readJournalLine(lines('journal-v2-future.jsonl')[0]);
  ok('J03 journal line of a newer version: known fields only', j2 && j2.v === 2 && j2.task === 'Later task' && !('model' in j2) && !('cost' in j2), JSON.stringify(j2));
  ok('J04 damaged journal line is skipped', lines('journal-damaged.jsonl').every(l => readJournalLine(l) === null));
  ok('J05 lines that are not objects are skipped', ['5', '"x"', 'null', '[1]', '', 'true'].every(l => readJournalLine(l) === null));
  ok('J06 the reader does not change the parsed line', JSON.stringify(readJournalLine('{"v":1,"t":5}')) === '{"v":1,"t":5}');
} catch (e) {
  fails++; console.log('FAIL load', e && /** @type {any} */ (e).message);
}
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
