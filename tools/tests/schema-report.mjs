// @ts-check
// Counts the "SCHEMA MISMATCH <channel> ..." lines in every app test log and prints them per channel. Exit 1 when there is an
// unexpected one: a schema must not refuse a payload the real UI sends. Lines from deliberate bad payloads of the tests are
// listed in tools/tests/schema-expected.json ({ log, channel, issues, why }) and counted apart; a malformed list is exit 1 too.
// node tools/tests/schema-report.mjs [log folder] [expected list]   (defaults: tools/tests/out, tools/tests/schema-expected.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, 'out');
const listFile = process.argv[3] || path.join(here, 'schema-expected.json');

/** @typedef {{ log: string, channel: string, issues: string, why: string }} Expected */
/** @returns {Expected[]} */
function readExpected() {
  /** @type {unknown} */
  let list;
  try { list = JSON.parse(fs.readFileSync(listFile, 'utf8')); } catch (e) {
    throw new Error(`${listFile} cannot be read: ${/** @type {Error} */ (e).message}`);
  }
  if (!Array.isArray(list)) throw new Error(`${listFile} is not a list`);
  const keys = ['channel', 'issues', 'log', 'why'];
  list.forEach((e, i) => {
    const ok = e && typeof e === 'object' && !Array.isArray(e) && Object.keys(e).sort().join() === keys.join()
      && keys.every((k) => typeof e[k] === 'string' && e[k].trim() !== '');
    if (!ok) throw new Error(`${listFile} entry ${i} needs exactly the text fields ${keys.join(', ')}`);
  });
  return /** @type {Expected[]} */ (list);
}

/** @type {Expected[]} */
let expected;
try { expected = readExpected(); } catch (e) {
  console.log('SCHEMA REPORT FAILED ' + /** @type {Error} */ (e).message);
  process.exit(1);
}
/** @param {string} log @param {string} channel @param {string} issues */
const isExpected = (log, channel, issues) => expected.some((e) => e.log === log && e.channel === channel && e.issues === issues);

/** @typedef {Map<string, { count: number, files: Set<string>, sample: string }>} ByChannel */
/** @type {ByChannel} */
const unexpected = new Map();
/** @type {ByChannel} */
const known = new Map();
let files = 0;
for (const name of fs.existsSync(out) ? fs.readdirSync(out) : []) {
  if (!name.endsWith('.log')) continue;
  files++;
  for (const line of fs.readFileSync(path.join(out, name), 'utf8').split(/\r?\n/)) {
    const m = /SCHEMA MISMATCH (\S+) (.*)$/.exec(line);
    if (!m) continue;
    const by = isExpected(name, m[1], m[2].trim()) ? known : unexpected;
    const e = by.get(m[1]) || { count: 0, files: new Set(), sample: m[2] };
    e.count++; e.files.add(name);
    by.set(m[1], e);
  }
}
/** @param {ByChannel} by @param {string} label */
function print(by, label) {
  let total = 0;
  for (const [channel, e] of [...by].sort((a, b) => b[1].count - a[1].count)) {
    total += e.count;
    console.log(`${String(e.count).padStart(5)}  ${channel}  ${e.sample}  (${[...e.files].join(', ')})${label}`);
  }
  return total;
}
const total = print(unexpected, '');
const known1 = print(known, '  expected (deliberate test payload)');
console.log(`SUMMARY ${total} unexpected mismatch line(s) on ${unexpected.size} channel(s) in ${files} log file(s) (${known1} expected)`);
process.exit(total ? 1 : 0);
