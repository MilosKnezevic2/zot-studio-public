// Reads release notes out of CHANGELOG.md. A version's notes are the text under its "## <version>" heading, up to the
// next "## " heading. Used by tools/release.mjs; pure functions, so they are tested without gh or the network.
import { createRequire } from 'node:module';
const { cmpVersion } = createRequire(import.meta.url)('../electron/services/update-feed.cjs');

// The body under "## <version>" (optionally followed by " - date"), trimmed; null when there is no such heading or it is empty.
export function notesFor(version, text) {
  if (typeof version !== 'string' || !version || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  const heading = /^## (\S+)(?:\s.*)?$/;
  const start = lines.findIndex(l => { const m = heading.exec(l); return m && m[1] === version; });
  if (start < 0) return null;
  const body = [];
  for (let i = start + 1; i < lines.length && !/^## /.test(lines[i]); i++) body.push(lines[i]);
  return body.join('\n').trim() || null;
}

// The format every release keeps: "## Unreleased" (may be empty or missing) first, then "## X.Y.Z - YYYY-MM-DD" or
// "## X.Y.Z-beta.N - YYYY-MM-DD" headings, each with at least one "- " line, newest first by the updater's own compare.
// -> a list of problems, empty when the file is fine.
export function checkChangelog(text) {
  if (typeof text !== 'string') return ['CHANGELOG.md could not be read.'];
  const heads = [...text.matchAll(/^## (.*?)\r?$/gm)].map(m => m[1]);
  const out = [];
  let prev = null;
  heads.forEach((h, i) => {
    if (h === 'Unreleased') { if (i > 0) out.push('Unreleased must be the first section.'); return; }
    const m = /^(\d+\.\d+\.\d+(?:-beta\.\d+)?) - \d{4}-\d{2}-\d{2}$/.exec(h);
    if (!m) { out.push('heading format: ' + h); return; }
    const body = notesFor(m[1], text) || '';
    if (!body.split('\n').some(l => l.startsWith('- '))) out.push('no lines: ' + m[1]);
    if (prev && cmpVersion(m[1], prev) !== -1) out.push(`not descending at ${m[1]}`);
    prev = m[1];
  });
  return out;
}

// The notes of a release: --notes if given, else the changelog section. { notes } or { error } naming the missing heading.
export function chooseNotes(version, given, changelogText) {
  if (given) return { notes: given };
  const n = notesFor(version, changelogText);
  if (n) return { notes: n };
  return { error: `CHANGELOG.md has no "## ${version}" section. Add one, or pass --notes.` };
}
