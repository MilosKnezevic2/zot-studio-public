// @ts-check
// src/app/ink.js, the pure part (InkTrail): which letters of an answer are hot, for how long, and in what order. The
// painting is checked in the app (a22-motion). No Electron, no waiting: the time is passed in.
import { InkTrail, STAGES } from '../../../src/app/ink.js';

let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + JSON.stringify(info) + ']' : ''}`); };
/** @param {InkTrail} t @param {number} now */
const show = (t, now) => t.runs(now).map((r) => `${r.from}-${r.to}:${r.stage}`).join(' ');

{
  const t = new InkTrail();
  t.grow(10, 1000);
  ok('I01 a short piece is written letter by letter, 14 ms each', t.births.length === 10 && t.births[0] === 1014 && t.births[9] === 1140, t.births);
  ok('I02 letters that are not written yet are at stage 0, the first ones are hottest', show(t, 1060) === '0-4:1 4-10:0', show(t, 1060));
  ok('I03 a letter goes through every stage in order', [1014, 1014 + 130, 1014 + 300, 1014 + 480, 1014 + 680].every((at, i) => t.runs(at)[0].stage === i + 1), [1014, 1144, 1314, 1494, 1694].map((x) => show(t, x)));
  ok('I04 it is still in the trail just before 900 ms and gone at 900 ms', t.cool(1913) && t.base === 0 && t.cool(1914) && Number(t.base) === 1, t.base);
  ok('I05 when the last letter is cool the trail is empty and nothing is painted', t.cool(1140 + 900) === false && t.base === 10 && t.runs(3000).length === 0 && t.length === 10);
}
{
  const t = new InkTrail();
  t.grow(500, 0);
  ok('I06 a long piece is written within 340 ms, not slower', Math.abs(t.births[499] - 340) < 0.01, t.births[499]);
}
{
  const t = new InkTrail();
  t.grow(20, 0);
  t.grow(30, 50);
  ok('I07 the next piece waits for the one before, so words never overtake each other', t.births[20] > t.births[19] && t.births.every((b, i) => i === 0 || b >= t.births[i - 1]), t.births);
  t.grow(30, 60);
  ok('I08 an update without new letters changes nothing', t.births.length === 30);
}
{
  const t = new InkTrail();
  t.grow(12, 0); t.grow(9, 20);
  ok('I09 a shorter text (markdown read again) drops the letters at the end', t.length === 9 && t.births.length === 9);
  t.cool(2000); t.grow(4, 2000);
  ok('I10 also when those letters were cool already', t.length === 4 && t.base === 4 && t.births.length === 0, [t.base, t.births.length]);
  t.grow(6, 2100);
  ok('I11 and new letters after that are hot again', show(t, 2115) === '4-5:1 5-6:0', show(t, 2115));
}
{
  const t = new InkTrail();
  t.base = 5000; t.grow(5003, 100);
  const r = t.runs(150);
  ok('I12 in a long answer only the new letters are in the trail', r.length === 1 && r[0].from === 5000 && r[0].to === 5003 && r[0].stage === 1, r);
}
{
  const t = new InkTrail();
  let bad = '';
  for (let i = 1, len = 0, now = 0; i <= 400; i++) {
    len += (i * 7) % 45; now += (i * 13) % 90; t.grow(len, now); t.cool(now);
    const r = t.runs(now);
    if (t.length !== len) bad = `length ${t.length} != ${len}`;
    if (r.length && (r[0].from !== t.base || r[r.length - 1].to !== len || r.some((x, k) => k > 0 && (x.from !== r[k - 1].to || x.stage >= r[k - 1].stage)))) bad = show(t, now);
    if (r.length > STAGES.length) bad = 'too many runs ' + r.length;
  }
  ok('I13 400 uneven pieces: the runs touch, get hotter towards the end, and are never more than the colours', !bad, bad);
}
{
  // a fast model: 40 letters every 20 ms (2 ms per letter). The words may never fall behind and stay unseen.
  const t = new InkTrail();
  let late = 0, back = false;
  for (let i = 1; i <= 200; i++) { t.cool(i * 20); t.grow(i * 40, i * 20); late = Math.max(late, t.births[t.births.length - 1] - i * 20); back = back || t.births.some((b, k) => k > 0 && b < t.births[k - 1]); }
  ok('I14 however fast the text comes, every letter is written within 340 ms', late <= 340.01 && !back, late);
}
console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
