// Lead: lists every SUMMARY line in final-all.log whose failed count is not 0, and any NO SUMMARY line.
import fs from 'fs';
const t = fs.readFileSync(new URL('./out/final-all.log', import.meta.url), 'utf8');
const bad = t.split(/\r?\n/).filter((l) => /NO SUMMARY|FAIL/.test(l) || /(\d+)\/(\d+) passed/.test(l) && [...l.matchAll(/(\d+)\/(\d+) passed/g)].some((m) => m[1] !== m[2]));
console.log(bad.length ? bad.join('\n') : 'no failures in final-all.log');
console.log('lines:', t.split(/\r?\n/).length);
