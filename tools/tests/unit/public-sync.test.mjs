// Unit tests for tools/public-sync.mjs: a throwaway "private" repository and a local bare repository as the public
// remote, all in %TEMP%. No network, no GitHub.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const S = await import(pathToFileURL(path.join(here, '..', '..', 'public-sync.mjs')).href);
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'pubsync-'));
const g = (cwd, ...a) => { const r = spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8', windowsHide: true }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const author = { name: 'Test Person', email: '1+test@users.noreply.github.com' };
// Git identity variables (CI sets them, a person may too) must never replace the given author in the public history.
Object.assign(process.env, { GIT_AUTHOR_NAME: 'Env Person', GIT_AUTHOR_EMAIL: 'private@example.com', GIT_COMMITTER_NAME: 'Env Person', GIT_COMMITTER_EMAIL: 'private@example.com' });
const deny = [/acme-real-client/i, /users[\\/]+someone[\\/]/i];

let pass = 0, total = 0; const failed = [];
const ok = (v, w) => { if (!v) throw new Error(w || 'expected true'); };
const eq = (a, b, w) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${w || 'value'}: expected ${y}, got ${x}`); };
async function test(name, fn) { total++; try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { failed.push(name); console.log('FAIL ' + name + ' [' + e.message + ']'); } }

const src = path.join(ROOT, 'private');
const bare = path.join(ROOT, 'public.git');
const put = (rel, text) => { const f = path.join(src, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const commit = (m) => { g(src, 'add', '-A'); g(src, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', m); };
const publicFiles = () => { const d = path.join(ROOT, 'check-' + Date.now()); g(ROOT, 'clone', '-q', bare, d); const l = g(d, 'ls-files').split('\n').filter(Boolean).sort(); return { l, d }; };

fs.mkdirSync(src); g(src, 'init', '-q', '-b', 'main');
put('README.md', '# App\n'); put('src/a.js', 'export const a = 1;\n'); put('CLAUDE.md', 'internal notes about acme-real-client\n');
put('docs/HANDOFF.md', 'internal\n'); put('docs/TESTING.md', 'agent notes\n'); put('docs/superpowers/plans/p.md', 'plan\n'); put('tools/archive/b1-old.bat', 'echo old\n'); put('docs/test-reports/b1.md', 'internal\n'); put('docs/CONTRACT.md', 'public contract\n');
put('tools/COMMIT_MSG', 'msg\n'); put('tools/public-denylist.txt', 'acme-real-client\n'); put('tools/old.bat', 'echo old\n');
put('img.bin', Buffer.from([0, 1, 2, 0x61, 0x63, 0x6d, 0x65]).toString('latin1'));
commit('first');
spawnSync('git', ['init', '-q', '--bare', '-b', 'main', bare], { windowsHide: true });

await test('P01 first sync: internal files stay out, the rest is committed and pushed by the given author', async () => {
  const r = S.syncPublic({ src, remote: bare, message: 'Version 1.0.0', author, denylist: deny });
  ok(r.ok && r.changed && r.pushed && /^[0-9a-f]{40}$/.test(r.sha), JSON.stringify(r));
  const { l, d } = publicFiles();
  eq(l, ['README.md', 'docs/CONTRACT.md', 'img.bin', 'src/a.js', 'tools/old.bat'], 'public files');
  eq(g(d, 'log', '-1', '--format=%an <%ae>|%s'), 'Test Person <1+test@users.noreply.github.com>|Version 1.0.0', 'author and message');
  eq(g(d, 'rev-parse', 'HEAD'), r.sha, 'returned sha is the pushed commit');
});
await test('P02 nothing changed: no new commit, same sha', async () => {
  const before = g(bare, 'rev-parse', 'main');
  const r = S.syncPublic({ src, remote: bare, message: 'again', author, denylist: deny });
  ok(r.ok && !r.changed && !r.pushed && r.sha === before, JSON.stringify(r));
  eq(g(bare, 'rev-list', '--count', 'main'), '1', 'still one commit');
});
await test('P03 a changed, an added and a deleted file all reach the public copy', async () => {
  put('src/a.js', 'export const a = 2;\n'); put('src/b.js', 'export const b = 1;\n'); fs.rmSync(path.join(src, 'tools', 'old.bat')); commit('second');
  const r = S.syncPublic({ src, remote: bare, message: 'Version 1.1.0', author, denylist: deny });
  ok(r.ok && r.changed && r.files.length === 3, JSON.stringify(r.files));
  const { l, d } = publicFiles();
  eq(l, ['README.md', 'docs/CONTRACT.md', 'img.bin', 'src/a.js', 'src/b.js'], 'files');
  eq(fs.readFileSync(path.join(d, 'src', 'a.js'), 'utf8').replace(/\r/g, ''), 'export const a = 2;\n', 'new content (line endings depend on the checkout)');
});
await test('P04 a denylisted line or a secret stops it: nothing committed, nothing pushed, every hit named', async () => {
  const before = g(bare, 'rev-parse', 'main');
  put('src/c.js', '// built for Acme-Real-Client\nconst p = "C:\\\\Users\\\\someone\\\\x";\nconst k = "ghp_' + 'Q'.repeat(36) + '";\n'); commit('leak');
  const r = S.syncPublic({ src, remote: bare, message: 'Version 1.2.0', author, denylist: deny });
  ok(!r.ok && r.hits.length === 3, JSON.stringify(r.hits));
  ok(r.hits[0].startsWith('src/c.js:1:') && r.hits[1].startsWith('src/c.js:2:') && /secret/.test(r.hits[2]), JSON.stringify(r.hits));
  eq(g(bare, 'rev-parse', 'main'), before, 'public repo unchanged');
  // The fake test tokens of the real test suite are not secrets.
  fs.rmSync(path.join(src, 'src', 'c.js')); put('src/c.js', 'const t = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";\n'); commit('fake token');
  const r2 = S.syncPublic({ src, remote: bare, message: 'x', author, denylist: deny, push: false });
  ok(r2.ok, JSON.stringify(r2.hits));
});
await test('P05 push: false checks and commits locally only', async () => {
  const before = g(bare, 'rev-parse', 'main');
  const r = S.syncPublic({ src, remote: bare, message: 'dry', author, denylist: deny, push: false });
  ok(r.ok && r.changed && !r.pushed, JSON.stringify(r));
  eq(g(bare, 'rev-parse', 'main'), before, 'nothing pushed');
});
// This file is public: it never spells out a denylisted name or path itself.
await test('P06 the real denylist reads, every plain entry catches itself in any case, the owner name is allowed', async () => {
  const file = path.join(here, '..', '..', 'public-denylist.txt');
  // The denylist is private: the public copy of this repository does not have it, and there is nothing to check.
  if (!fs.existsSync(file)) { console.log('  (no tools/public-denylist.txt here: public copy, nothing to check)'); ok(S.EXCLUDE.includes('tools/public-denylist.txt'), 'the denylist is never published'); return; }
  const list = S.readDenylist(file);
  ok(list.length >= 10 && list.every(r => r instanceof RegExp && r.flags.includes('i')), String(list.length));
  const words = list.map(r => r.source).filter(w => /^[\w-]+$/.test(w));
  ok(words.length >= 10 && words.every(w => list.some(r => r.test('x ' + w.toUpperCase() + ' y'))), words.length + ' plain entries');
  ok(!list.some(r => r.test('Copyright (c) 2026 Milos Knezevic')) && !list.some(r => r.test('github.com/MilosKnezevic2/zot-studio-public')), 'the owner name and the public repo are allowed');
  ok(S.EXCLUDE.includes('tools/public-denylist.txt') && S.EXCLUDE.includes('CLAUDE.md'), 'the denylist itself is never published');
});
await test('P07 no author: refused before anything happens', async () => {
  let err = ''; try { S.syncPublic({ src, remote: bare, message: 'x', author: { name: 'x' }, denylist: deny }); } catch (e) { err = e.message; }
  ok(/author/.test(err), err);
});
// The owner's global ignore file has "build/": git add skipped the app icons, and they were missing in public from 1.6.0-beta.1 on.
await test('P08 ignore rules of this computer keep no tracked file out of the public copy', async () => {
  fs.rmSync(path.join(src, 'src', 'c.js')); put('build/icon.ico', 'icon'); g(src, 'add', '-f', 'build/icon.ico'); commit('icon');
  const ignore = path.join(ROOT, 'global-ignore'); fs.writeFileSync(ignore, 'build/\n*.js\n');
  const vars = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.excludesFile', GIT_CONFIG_VALUE_0: ignore };
  Object.assign(process.env, vars);
  try {
    put('src/new.js', 'export const n = 1;\n'); g(src, 'add', '-f', 'src/new.js'); g(src, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'new');
    const r = S.syncPublic({ src, remote: bare, message: 'Version 1.3.0', author, denylist: deny });
    ok(r.ok && r.pushed, JSON.stringify(r));
  } finally { for (const k of Object.keys(vars)) delete process.env[k]; }
  const { l } = publicFiles();
  eq(l, ['README.md', 'build/icon.ico', 'docs/CONTRACT.md', 'img.bin', 'src/a.js', 'src/b.js', 'src/new.js'], 'files');
});

console.log(`SUMMARY ${pass}/${total} passed, ${total - pass} failed${failed.length ? ': ' + failed.join('; ') : ''}`);
try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* temp */ }
process.exit(failed.length ? 1 : 0);
