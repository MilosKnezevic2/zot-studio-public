// Event hub: every subscriber is called, a throwing one never stops the others. No Electron.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { createEvents } = require('../../../electron/api/events.cjs');

let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
const logs = [];
try {
  const ev = createEvents({ log: (...a) => logs.push(a.join(' ')) });
  ev.emit('x:none', {});
  ok('E01 emit with no subscribers does nothing', logs.length === 0);

  const got = [];
  ev.subscribe((c, p) => got.push(['a', c, p]));
  ev.subscribe(() => { throw new Error('boom'); });
  const off3 = ev.subscribe((c, p) => got.push(['c', c, p]));
  ev.emit('t:1', { v: 1 });
  ok('E02 first and third receive although the second throws', got.length === 2 && got[0][0] === 'a' && got[1][0] === 'c' && got[1][2].v === 1, JSON.stringify(got));
  ok('E03 the throw is logged', logs.length === 1 && logs[0].includes('t:1'), JSON.stringify(logs));
  ev.emit('t:1', {});
  ok('E04 the same channel is logged once per minute', logs.length === 1, logs.length);
  ev.emit('t:2', {});
  ok('E05 another channel is logged separately', logs.length === 2);

  off3();
  got.length = 0;
  ev.emit('t:3', {});
  ok('E06 unsubscribe works', got.length === 1 && got[0][0] === 'a');
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + (e && e.stack || e)); }

console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
