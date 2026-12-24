// Makes the public repository's source match this repository's committed HEAD, minus internal files.
// Used by tools/release.mjs before a release, so the release tag points at the code the installer was built from.
// The copy is scanned first: a line that matches tools/public-denylist.txt (real names, private paths; that file is
// never published) or looks like a secret stops everything, and nothing is committed or pushed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Internal notes and tooling that stay private.
// docs/TESTING.md and docs/superpowers are working notes for coding agents; docs/TESTS.md is the public guide.
// tools/archive holds one-off scripts from earlier test rounds: history, not part of the project.
export const EXCLUDE = ['CLAUDE.md', 'docs/HANDOFF.md', 'docs/TESTING.md', 'docs/superpowers', 'docs/test-reports', 'docs/test-scopes', 'tools/COMMIT_MSG', 'tools/public-denylist.txt', 'tools/archive'];
// Shapes of real secrets. Test fixtures use obviously fake values (abcdef..., SECRET...), which these do not match.
const SECRETS = [
  /sk-ant-[A-Za-z0-9_-]{20,}/, /\bghp_(?!abcdef)[A-Za-z0-9]{36}\b/, /\bgithub_pat_(?!11ABCDEFG)[A-Za-z0-9_]{40,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bxox[bp]-[0-9A-Za-z-]{20,}/, /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];

const run = (cmd, args, o = {}) => {
  const r = spawnSync(cmd, args, { encoding: o.input ? undefined : 'utf8', windowsHide: true, maxBuffer: 512 * 1024 * 1024, ...o });
  if (r.error) throw r.error;
  return r;
};
const git = (cwd, args, o = {}) => {
  const r = run('git', ['-C', cwd, ...args], o);
  if (r.status !== 0 && !o.allowFail) throw new Error(`git ${args.slice(0, 2).join(' ')} failed: ${String(r.stderr || '').trim().slice(0, 300)}`);
  return r;
};
// Windows' own tar: Git's GNU tar reads "C:\..." as a remote host.
const tarExe = () => (process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar');

// One regex per line, case-insensitive; empty lines and lines starting with # are ignored.
export function readDenylist(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => new RegExp(l, 'i'));
}

function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (!rel && e.name === '.git') continue;
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r)); else if (e.isFile()) out.push(r);
  }
  return out;
}

// Every hit as "file:line: pattern". Binary files (a NUL byte early on) are skipped; lock files hold only package data.
export function scan(dir, denylist) {
  const hits = [];
  for (const f of walk(dir)) {
    if (/(^|\/)package-lock\.json$/.test(f)) continue;
    const buf = fs.readFileSync(path.join(dir, f));
    if (buf.subarray(0, 8000).includes(0)) continue;
    const lines = buf.toString('utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const re of denylist) if (re.test(line)) hits.push(`${f}:${i + 1}: matches ${re.source}`);
      for (const re of SECRETS) if (re.test(line)) hits.push(`${f}:${i + 1}: looks like a secret (${re.source.slice(0, 20)})`);
    });
  }
  return hits;
}

// src: this repository; remote: the public repository URL (a local bare repo in tests).
// Returns { ok, sha, changed, files, hits }. Nothing is committed or pushed when ok is false or push is false.
export function syncPublic({ src, remote, branch = 'main', message, author, denylist, push = true, keep = false }) {
  if (!author || !author.name || !author.email) throw new Error('an author name and email are needed');
  const dirty = git(src, ['status', '--porcelain']).stdout.trim();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-public-sync-'));
  try {
    git(tmp, ['clone', '--quiet', remote, '.']);
    const hasHead = git(tmp, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allowFail: true }).status === 0;
    if (!hasHead) git(tmp, ['checkout', '--quiet', '-b', branch]);
    // Everything tracked goes, then HEAD of this repository comes in: deleted files disappear from the copy too.
    const tracked = git(tmp, ['ls-files', '-z']).stdout.split('\0').filter(Boolean);
    for (const f of tracked) fs.rmSync(path.join(tmp, f), { force: true });
    const archive = git(src, ['archive', '--format=tar', 'HEAD'], { encoding: 'buffer' }).stdout;
    const x = run(tarExe(), ['-x', '-f', '-', '-C', tmp], { input: archive });
    if (x.status !== 0) throw new Error('unpacking the export failed: ' + String(x.stderr || '').slice(0, 200));
    for (const e of EXCLUDE) fs.rmSync(path.join(tmp, e), { force: true, recursive: true });
    const hits = scan(tmp, denylist || []);
    if (hits.length) return { ok: false, hits, dirtySource: !!dirty };
    // -f: only files committed here are in this folder, and an ignore rule of this computer (a global "build/") must not
    // drop one without a word, as it did with the app icons.
    git(tmp, ['add', '-A', '-f']);
    const files = git(tmp, ['status', '--porcelain']).stdout.split(/\r?\n/).filter(Boolean);
    if (files.length) {
      // GIT_AUTHOR_* / GIT_COMMITTER_* in the environment beat user.name and user.email: set them too, or a variable on
      // the release computer (a private email) would end up in the public history.
      const who = { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email };
      git(tmp, ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', message || 'Update'], { env: { ...process.env, ...who } });
    }
    const sha = hasHead || files.length ? git(tmp, ['rev-parse', 'HEAD']).stdout.trim() : '';
    if (push && files.length) git(tmp, ['push', '--quiet', 'origin', `HEAD:${branch}`]);
    return { ok: true, sha, changed: files.length > 0, files, hits: [], pushed: !!(push && files.length), dirtySource: !!dirty, dir: keep ? tmp : undefined };
  } finally {
    if (!keep) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ } }
  }
}
