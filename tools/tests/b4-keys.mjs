// Read-only: for every Studio setting key and every config.json key Studio writes, lists the files and lines outside
// Settings.jsx / zotcfg.cjs that mention it (= who consumes it). Used for the "every setting key" table of the report.
import fs from 'fs';
import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const studio = ['quality.responsive', 'quality.seo', 'quality.a11y', 'quality.blockCommitOnFail', 'git.confirmPushDefault', 'git.confirmMerge', 'git.protectedBranches', 'git.branchPattern', 'tools.blocked', 'run.noMcp', 'dev.autoStart', 'dev.lan', 'notify.finished', 'notify.failed', 'notify.onlyWhenUnfocused', 'data.crashRecovery', 'data.backupFolder', 'data.autoBackup', 'data.keepBackups'];
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (!/node_modules|mockup/.test(e.name)) walk(f); } else if (/\.(cjs|js|jsx|mjs)$/.test(e.name)) files.push(f); } };
walk(path.join(root, 'src')); walk(path.join(root, 'electron'));
const texts = files.map(f => [path.relative(root, f), fs.readFileSync(f, 'utf8').split(/\r?\n/)]);
for (const k of studio) {
  console.log(`== ${k}`);
  for (const [f, lines] of texts) lines.forEach((l, i) => { if (l.includes(`'${k}'`) || l.includes(`"${k}"`) || l.includes(`\`${k}\``)) console.log(`   ${f}:${i + 1}: ${l.trim().slice(0, 220)}`); });
}
