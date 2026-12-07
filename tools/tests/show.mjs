// node tools/tests/show.mjs <name> [all]  : prints failures (or everything) from a test log
import fs from 'node:fs';
const [name, all] = process.argv.slice(2);
const lines = fs.readFileSync(`tools/tests/out/${name}.log`, 'utf8').split(/\r?\n/).filter(l => !/cache_util|disk_cache|gpu_disk_cache/.test(l) && l.trim());
let prev = '';
for (const l of lines) {
  if (all || /FAIL|ERR|SUMMARY|\[renderer\]|\[lab-renderer\]|\[main\]|failed/.test(l)) { if (!all && /ERR/.test(l)) console.log('   (after) ' + prev.slice(0, 200)); console.log(l.slice(0, 900)); }
  prev = l;
}
