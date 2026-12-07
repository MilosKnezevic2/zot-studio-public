// Lead: scans every file git would commit (tracked + untracked, not ignored) for things that look like real credentials.
// Prints file:line and a masked preview. Test fixtures use obvious fake values; anything else must be looked at.
import { execFileSync } from 'child_process';
import fs from 'fs';
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const RE = /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,}|sk-ant-[A-Za-z0-9_-]{30,}|sk-(proj-)?[A-Za-z0-9]{40,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abprs]-[A-Za-z0-9-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/g;
let hits = 0;
for (const f of files) {
  let t;
  try { const s = fs.statSync(f); if (s.size > 5e6) continue; t = fs.readFileSync(f, 'utf8'); } catch { continue; }
  const lines = t.split(/\r?\n/);
  lines.forEach((l, i) => {
    for (const m of l.matchAll(RE)) { hits++; console.log(`${f}:${i + 1}: ${m[0].slice(0, 10)}...(${m[0].length} chars)  | ${l.trim().slice(0, 120)}`); }
  });
}
console.log(`files scanned: ${files.length}, hits: ${hits}`);
