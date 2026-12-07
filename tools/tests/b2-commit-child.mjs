// Helper for git2.test.mjs: a second "app instance" (its own process) that commits in a repository at a given moment.
// Usage: node b2-commit-child.mjs <repo> <file> <startAtMs> <count>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const git = require(path.resolve(here, '..', '..', 'electron', 'services', 'git.cjs'));
const [repo, file, startAt, count] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const wait = Number(startAt) - Date.now();
if (wait > 0) await sleep(wait);
const results = [];
for (let i = 0; i < (Number(count) || 1); i++) {
  fs.writeFileSync(path.join(repo, file + '-' + i + '.txt'), 'from ' + file + ' round ' + i + '\n');
  const t0 = Date.now();
  const r = await git.commit({ cwd: repo, message: file + ' commit ' + i });
  results.push({ ok: !!r.ok, error: r.error || null, detail: r.ok ? null : String(r.detail || '').slice(0, 400), locked: !!r.locked, nothing: !!r.nothingToCommit, ms: Date.now() - t0 });
}
console.log(JSON.stringify(results));
