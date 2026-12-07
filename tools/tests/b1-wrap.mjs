// Builds tools\tests\out\<run>.steps.js for a b1 test:  node tools\tests\b1-wrap.mjs <steps name> <run name>
// lib.js + b1-lib.js become the first step (so they are loaded again after a 'reload'), and every step is run
// through T.guard: a step that throws is counted as a FAIL instead of vanishing from the summary.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const [steps, run] = process.argv.slice(2);
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8').replace(/\r\n/g, '\n');
const chunks = read(steps + '.js').split(/^\/\/ ---$/m).map(c => c.trim()).filter((c, i) => i > 0 || /\S/.test(c.replace(/^\/\/.*$/gm, '')));
const body = chunks.map((c) => {
  const code = c.replace(/^(\/\/.*\n)+/, '');
  if (/^\(async \(\) => \{/.test(code) && /\}\)\(\)$/.test(code)) return 'T.guard(' + code.slice(1, -3) + ')';
  return code;
});
fs.mkdirSync(path.join(here, 'out'), { recursive: true });
fs.writeFileSync(path.join(here, 'out', run + '.steps.js'), [read('lib.js').trim() + '\n' + read('b1-lib.js').trim(), ...body].join('\n// ---\n') + '\n');
