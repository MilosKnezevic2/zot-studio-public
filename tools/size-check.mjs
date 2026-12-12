// Size ratchet: a source file may not grow past 400 lines, and a file that is already larger (listed in
// tools/size-baseline.json) may not grow at all. Rule and reason: docs/ENGINEERING.md, section 2.
// Usage: node tools/size-check.mjs [--update] [--root <dir>]
//   prints one line per violation and exits 1 if there is any.
//   --update lowers baseline entries of files that shrank and drops entries now at or under the limit.
//   It never raises an entry and never adds a file: a file that must grow is split first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMIT = 400;
const BASELINE = path.join('tools', 'size-baseline.json');

// Counted: electron/**/*.{cjs,js}, src/**/*.{js,jsx}, tools/*.{mjs,cjs} (top level of tools only).
const ROOTS = [
  { dir: 'electron', deep: true, ext: /\.(cjs|js)$/ },
  { dir: 'src', deep: true, ext: /\.(js|jsx)$/ },
  { dir: 'tools', deep: false, ext: /\.(mjs|cjs)$/ },
];
// Never counted, at any depth: dependencies, build output and temporary builds.
const SKIP_DIR = (name) => name === 'node_modules' || name === 'dist' || name === 'release' || name.startsWith('.tmp-');
// Git-ignored local scripts in tools/ (see .gitignore): they are not in the repository, so they must not fail the
// check. tools/tests/** and tools/archive/** are never reached because only the top level of tools/ is read.
const LOCAL_ONLY = [/^tools\/recon[^/]*\.mjs$/, /^tools\/cut-panels\.mjs$/];
const skipFile = (rel) => rel.endsWith('.test.mjs') || LOCAL_ONLY.some(r => r.test(rel));

export function listFiles(root) {
  const out = [];
  const walk = (rel, deep, ext) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = rel + '/' + e.name;
      if (e.isDirectory()) { if (deep && !SKIP_DIR(e.name)) walk(r, deep, ext); }
      else if (e.isFile() && ext.test(e.name) && !skipFile(r)) out.push(r);
    }
  };
  for (const { dir, deep, ext } of ROOTS) walk(dir, deep, ext);
  return out.sort();
}

export const countLines = (file) => fs.readFileSync(file, 'utf8').split('\n').length;

// baseline: { "<relative/posix/path>": allowedLines }. A baseline file that no longer exists counts as 0 lines.
export function checkSizes({ root, baseline = {}, limit = LIMIT }) {
  const grown = [], tooBig = [], shrunk = [];
  const files = listFiles(root);
  const seen = new Set(files);
  for (const file of files) {
    const lines = countLines(path.join(root, file));
    const allowed = baseline[file];
    if (allowed === undefined) { if (lines > limit) tooBig.push({ file, lines }); }
    else if (lines > allowed) grown.push({ file, lines, allowed });
    else if (lines < allowed) shrunk.push({ file, lines, allowed });
  }
  for (const [file, allowed] of Object.entries(baseline)) if (!seen.has(file)) shrunk.push({ file, lines: 0, allowed });
  shrunk.sort((a, b) => a.file.localeCompare(b.file));
  return { ok: grown.length === 0 && tooBig.length === 0, grown, tooBig, shrunk };
}

// The new baseline after --update: shrunk entries lowered, entries at or under the limit removed, nothing raised.
export function updatedBaseline(baseline, result, limit = LIMIT) {
  const next = { ...baseline };
  for (const s of result.shrunk) next[s.file] = s.lines;
  for (const [file, lines] of Object.entries(next)) if (lines <= limit) delete next[file];
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
}

function main(argv) {
  const i = argv.indexOf('--root');
  const root = i >= 0 ? path.resolve(argv[i + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const file = path.join(root, BASELINE);
  const baseline = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const r = checkSizes({ root, baseline, limit: LIMIT });
  for (const g of r.grown) console.log(`GROWN ${g.file} ${g.lines} > ${g.allowed}`);
  for (const t of r.tooBig) console.log(`TOO BIG ${t.file} ${t.lines} > ${LIMIT}`);
  if (argv.includes('--update')) {
    fs.writeFileSync(file, JSON.stringify(updatedBaseline(baseline, r), null, 2) + '\n');
    console.log(`size: baseline updated (${r.shrunk.length} entr${r.shrunk.length === 1 ? 'y' : 'ies'} lowered or removed)`);
  } else if (r.shrunk.length) {
    console.log(`size: ${r.shrunk.length} file(s) shrank; run "npm run size -- --update" to lower the baseline`);
  }
  if (!r.ok) {
    console.log('size: a file grew. Move a coherent part into its own file first (docs/ENGINEERING.md, section 2).');
    return 1;
  }
  console.log('size: ok');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
