// node tools/tests/mk.mjs <seed> <steps>  -> writes tools/tests/m<seed>.js from the monkey template
import fs from 'node:fs';
const [seed, steps = '500'] = process.argv.slice(2);
const t = fs.readFileSync('tools/tests/monkey.js', 'utf8').replaceAll('__SEED__', seed).replaceAll('__STEPS__', steps);
fs.writeFileSync(`tools/tests/m${seed}.js`, t);
console.log('wrote m' + seed);
