// @ts-check
// tools/tests/schema-report.mjs against a temp folder of fake logs (never tools/tests/out): expected lines only -> exit 0,
// one unexpected line -> exit 1, a malformed expected list -> exit 1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const script = path.join(import.meta.dirname, '..', 'schema-report.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-schema-report-'));
let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => {
  n++; if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`);
};
/** @param {string} logs @param {string} list */
const run = (logs, list) => {
  const r = spawnSync(process.execPath, [script, logs, list], { encoding: 'utf8', timeout: 30000 });
  return { code: r.status, out: r.stdout + r.stderr };
};
/** @param {string} f @param {string} s */
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

try {
  const logs = path.join(dir, 'logs');
  const list = path.join(dir, 'expected.json');
  write(path.join(logs, 'a14-work.log'), 'PASS x\r\n[main] SCHEMA MISMATCH projects:update patch.settings:unrecognized_keys\r\n'
    + '[main] SCHEMA MISMATCH projects:update patch.settings:unrecognized_keys\r\n');
  write(path.join(logs, 'a17-tasks-stress.log'), '[main] SCHEMA MISMATCH tasks:move to:invalid_type\n');
  write(path.join(logs, 'notes.txt'), '[main] SCHEMA MISMATCH tasks:add title:invalid_type\n');
  write(list, JSON.stringify([
    { log: 'a14-work.log', channel: 'projects:update', issues: 'patch.settings:unrecognized_keys', why: 'a14 setup: bad setting.' },
    { log: 'a17-tasks-stress.log', channel: 'tasks:move', issues: 'to:invalid_type', why: 'a17 S9: wrong input.' },
  ]));
  let r = run(logs, list);
  ok('R01 expected lines only: exit 0, 0 unexpected and 3 expected', r.code === 0
    && /SUMMARY 0 unexpected mismatch line\(s\) on 0 channel\(s\) in 2 log file\(s\) \(3 expected\)/.test(r.out)
    && /expected \(deliberate test payload\)/.test(r.out), r.out);

  // The same issues in another log, or other issues on the same channel, are not covered.
  write(path.join(logs, 'a16-tasks.log'), '[main] SCHEMA MISMATCH tasks:move to:invalid_type\n');
  write(path.join(logs, 'a17-tasks-stress.log'),
    '[main] SCHEMA MISMATCH tasks:move to:invalid_type\n[main] SCHEMA MISMATCH tasks:move id:invalid_type\n');
  r = run(logs, list);
  ok('R02 unexpected lines: exit 1, counted apart from the expected ones', r.code === 1
    && /SUMMARY 2 unexpected mismatch line\(s\) on 1 channel\(s\) in 3 log file\(s\) \(3 expected\)/.test(r.out), r.out);

  const bad = [
    ['not JSON', '{'], ['not a list', '{}'], ['a field missing', JSON.stringify([{ log: 'a.log', channel: 'c', issues: 'x:y' }])],
    ['an extra field', JSON.stringify([{ log: 'a.log', channel: 'c', issues: 'x:y', why: 'w', more: 1 }])],
    ['an empty why', JSON.stringify([{ log: 'a.log', channel: 'c', issues: 'x:y', why: ' ' }])],
  ];
  for (const [what, body] of bad) {
    write(list, body);
    r = run(path.join(dir, 'empty'), list);
    ok(`R03 malformed list (${what}): exit 1 with the reason`, r.code === 1 && /SCHEMA REPORT FAILED/.test(r.out), r.out);
  }
  r = run(path.join(dir, 'empty'), path.join(dir, 'missing.json'));
  ok('R04 missing list: exit 1', r.code === 1 && /cannot be read/.test(r.out), r.out);

  const realFile = path.join(import.meta.dirname, '..', 'schema-expected.json');
  const real = JSON.parse(fs.readFileSync(realFile, 'utf8'));
  ok('R05 the real list is valid and sorted', Array.isArray(real) && run(path.join(dir, 'empty'), realFile).code === 0
    && JSON.stringify(real) === JSON.stringify([...real].sort((a, b) => (a.log + a.channel).localeCompare(b.log + b.channel))));
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + ((e && /** @type {Error} */ (e).stack) || e)); }
fs.rmSync(dir, { recursive: true, force: true });
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
