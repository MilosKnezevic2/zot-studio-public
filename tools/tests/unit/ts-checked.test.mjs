// @ts-check
// tools/ts-checked.json lists exactly the files that start with "// @ts-check" (tsc only checks those). No Electron.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SKIP = new Set(['node_modules', 'dist', 'archive', 'out']);
const EXT = /\.(cjs|mjs|js|jsx)$/;
let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };

/** First line only, so big files cost one small read. @param {string} file */
function firstLine(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(64);
    const len = fs.readSync(fd, buf, 0, 64, 0);
    return buf.toString('utf8', 0, len).replace(/^\uFEFF/, '').split(/\r?\n/)[0];
  } finally { fs.closeSync(fd); }
}

/** @param {string} dir @param {string[]} out */
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.startsWith('.tmp-')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXT.test(e.name)) out.push(path.relative(root, p).split(path.sep).join('/'));
  }
}

try {
  /** @type {string[]} */
  const list = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'ts-checked.json'), 'utf8'));
  ok('T01 the list is an array of strings', Array.isArray(list) && list.every((x) => typeof x === 'string'));
  ok('T02 the list is sorted', list.every((x, i) => i === 0 || list[i - 1] < x));
  ok('T03 no duplicates', new Set(list).size === list.length);
  const missing = list.filter((f) => !fs.existsSync(path.join(root, f)));
  ok('T04 every listed file exists', missing.length === 0, missing.join(', '));
  const noMark = list.filter((f) => fs.existsSync(path.join(root, f)) && firstLine(path.join(root, f)).trim() !== '// @ts-check');
  ok('T05 every listed file starts with // @ts-check', noMark.length === 0, noMark.join(', '));

  /** @type {string[]} */
  const found = [];
  for (const d of ['electron', 'src', 'tools']) walk(path.join(root, d), found);
  const marked = found.filter((f) => firstLine(path.join(root, f)).trim() === '// @ts-check');
  const unlisted = marked.filter((f) => !list.includes(f));
  ok('T06 every file that starts with // @ts-check is listed', unlisted.length === 0, unlisted.join(', '));
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + (e instanceof Error ? e.stack : e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
