// Unit tests for tools/changelog.mjs: reading one version's notes out of CHANGELOG.md and choosing the release notes.
// Pure functions only; release.mjs itself is never started (it needs gh and the network).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(here, '..', '..');
const C = await import(pathToFileURL(path.join(tools, 'changelog.mjs')).href);

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

const SAMPLE = [
  '# Changelog', '', 'Intro line.', '',
  '## Unreleased', '', '- next thing', '',
  '## 1.5.0 - 2026-12-20', '', '- first', '- second', '',
  '## 1.5.0-beta.1 - 2026-12-15', '', '- beta only', '',
  '## 1.4.1 - 2026-12-11', '', '- last one', '',
].join('\n');

await test('C01 a dated heading matches its version and the body is trimmed', async () => {
  eq(C.notesFor('1.5.0', SAMPLE), '- first\n- second');
  eq(C.notesFor('1.4.1', SAMPLE), '- last one', 'last section of the file');
});
await test('C02 1.5.0 does not match 1.5.0-beta.1 and the other way round', async () => {
  eq(C.notesFor('1.5.0-beta.1', SAMPLE), '- beta only');
  eq(C.notesFor('1.5.0-beta', SAMPLE), null);
  eq(C.notesFor('1.5', SAMPLE), null);
  eq(C.notesFor('1.5.0', '## 1.5.0-beta.1 - 2026-12-15\n\n- only beta\n'), null);
});
await test('C03 missing or empty sections give null; Unreleased is a heading like any other', async () => {
  eq(C.notesFor('9.9.9', SAMPLE), null);
  eq(C.notesFor('1.0.0', '## 1.0.0 - 2026-01-01\n\n## 0.9.0 - 2025-01-01\n\n- x\n'), null);
  eq(C.notesFor('1.0.0', '## 1.0.0 - 2026-01-01\n   \n'), null);
  eq(C.notesFor('Unreleased', SAMPLE), '- next thing');
});
await test('C04 a heading without a date matches; a version is not a regex; CRLF files work', async () => {
  eq(C.notesFor('2.0.0', '## 2.0.0\n\n- a\n'), '- a');
  eq(C.notesFor('1.5.0', '## 1x5y0 - 2026-01-01\n\n- wrong\n'), null);
  eq(C.notesFor('1.5.0', '## 1.5.0 - 2026-12-20\r\n\r\n- a\r\n- b\r\n\r\n## 1.4.1\r\n- c\r\n'), '- a\n- b');
  eq(C.notesFor('1.5.0', '### 1.5.0\n- deeper heading\n'), null);
});
await test('C05 chooseNotes: --notes wins, else the changelog, else a named error', async () => {
  eq(C.chooseNotes('1.5.0', 'by hand', SAMPLE), { notes: 'by hand' });
  eq(C.chooseNotes('1.5.0', undefined, SAMPLE), { notes: '- first\n- second' });
  eq(C.chooseNotes('1.5.0', '', SAMPLE), { notes: '- first\n- second' }, 'empty --notes counts as none');
  const e = C.chooseNotes('1.6.0', undefined, SAMPLE);
  eq(e, { error: 'CHANGELOG.md has no "## 1.6.0" section. Add one, or pass --notes.' });
  ok(C.chooseNotes('1.6.0', undefined, null).error.includes('"## 1.6.0"'), 'unreadable changelog');
});
await test('C06 release.mjs gets its notes from chooseNotes before anything is built', async () => {
  const src = fs.readFileSync(path.join(tools, 'release.mjs'), 'utf8');
  const at = (re) => { const m = re.exec(src); ok(m, 'missing ' + re); return m.index; };
  ok(at(/chooseNotes\(/) < at(/npm run dist/), 'notes are chosen before the build');
  ok(at(/chooseNotes\(/) < at(/syncPublic\(/), 'notes are chosen before the public copy is touched');
});
await test('C07 the real CHANGELOG.md passes checkChangelog and has every version since the start', async () => {
  const text = fs.readFileSync(path.join(tools, '..', 'CHANGELOG.md'), 'utf8');
  eq(C.checkChangelog(text), [], 'problems');
  ok([...text.matchAll(/^## \d/gm)].length >= 10, 'at least 10 versions');
  ok(!/C:\\Users|[A-Z]:\\/.test(text), 'no local paths');
});
// What the releases of Task 7 make: README's steps move Unreleased into a dated section (a beta first, then 1.5.0).
await test('C08 checkChangelog accepts a dated beta on top of an empty Unreleased, no Unreleased, and a long section', async () => {
  const head = '# Changelog\n\nIntro.\n\n';
  const old = '## 1.4.1 - 2026-12-11\n\n- last one\n';
  const beta = head + '## Unreleased\n\n## 1.5.0-beta.1 - 2026-12-12\n\n- a\n- b\n\n' + old;
  eq(C.checkChangelog(beta), [], 'beta on an empty Unreleased');
  eq(C.notesFor('1.5.0-beta.1', beta), '- a\n- b', 'the beta has its notes');
  eq(C.notesFor('1.5.0', beta), null, '1.5.0 is not the beta');
  eq(C.checkChangelog(head + '## 1.5.0-beta.1 - 2026-12-12\n\n- a\n\n' + old), [], 'no Unreleased at all');
  const seven = Array.from({ length: 7 }, (_, i) => `- change ${i + 1}`).join('\n');
  const stable = head + '## Unreleased\n\n## 1.5.0 - 2026-12-20\n\n' + seven + '\n\n## 1.5.0-beta.1 - 2026-12-12\n\n- a\n\n' + old;
  eq(C.checkChangelog(stable), [], 'a 7-bullet 1.5.0 above its beta');
  eq(C.notesFor('1.5.0', stable), seven, '1.5.0 has its own notes');
  eq(C.notesFor('1.5.0-beta.1', stable), '- a', 'the beta keeps its notes');
});
await test('C09 checkChangelog names what is wrong', async () => {
  const has = (text, re) => { const p = C.checkChangelog(text); ok(p.some(x => re.test(x)), `${re} in ${JSON.stringify(p)}`); };
  has('## 1.5.0\n\n- no date\n', /heading format: 1\.5\.0$/);
  has('## 1.5.0-beta.1\n\n- no date\n', /heading format/);
  has('## 1.5.0-rc.1 - 2026-12-12\n\n- not a beta\n', /heading format/);
  has('## 1.5.0 - 2026-12-20\n\n## 1.4.1 - 2026-12-11\n\n- x\n', /no lines: 1\.5\.0/);
  has('## 1.4.1 - 2026-12-11\n\n- x\n\n## 1.5.0 - 2026-12-20\n\n- y\n', /not descending at 1\.5\.0/);
  has('## 1.5.0-beta.1 - 2026-12-12\n\n- x\n\n## 1.5.0 - 2026-12-20\n\n- y\n', /not descending at 1\.5\.0$/);
  has('## 1.5.0 - 2026-12-20\n\n- x\n\n## 1.5.0 - 2026-12-20\n\n- y\n', /not descending/);
  has('## 1.5.0 - 2026-12-20\n\n- x\n\n## Unreleased\n\n- y\n', /Unreleased must be the first/);
  eq(C.checkChangelog(null).length, 1, 'no text');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
process.exit(failed.length ? 1 : 0);
