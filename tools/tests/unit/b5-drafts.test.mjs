// b5: drafts kept by the main process (drafts.json). Runs the real electron/main.cjs through b5-host.cjs.
// node tools\tests\unit\b5-drafts.test.mjs
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { spawn, execFileSync } from 'child_process';

const HERE = import.meta.dirname;
const TEST_ROOT = path.join(os.tmpdir(), 'zot-studio-test');
let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined && (!cond || info !== '') ? ' [' + String(info).slice(0, 300) + ']' : '')); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function host(profile, script, timeoutMs = 30000) {
  const sf = path.join(TEST_ROOT, profile + '.script.json');
  fs.writeFileSync(sf, JSON.stringify(script));
  const p = spawn(process.execPath, [path.join(HERE, 'b5-host.cjs'), profile, sf], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.stderr.on('data', d => { out += d; });
  const done = new Promise(resolve => {
    const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, timeoutMs);
    p.on('close', () => {
      clearTimeout(t);
      const calls = out.split(/\r?\n/).filter(l => l.startsWith('CALL ')).map(l => { const m = /^CALL (\S+) (.*)$/.exec(l); try { return JSON.parse(m[2]); } catch { return m[2]; } });
      resolve({ out, calls });
    });
  });
  return { p, done };
}
const run = (profile, script, ms) => host(profile, script, ms).done;
const dir = (p) => path.join(TEST_ROOT, p);
const readDrafts = (p) => { try { return JSON.parse(fs.readFileSync(path.join(dir(p), 'drafts.json'), 'utf8')); } catch { return null; } };

(async () => {
  const prof = 'b5u-drafts';
  fs.rmSync(dir(prof), { recursive: true, force: true });
  fs.mkdirSync(dir(prof), { recursive: true });
  // 1. set, get, delete; refused keys and values; a normal quit writes the file.
  const r = await run(prof, { calls: [
    ['drafts:set', { key: 'zs.draft.new-none', value: 'hello draft' }],
    ['drafts:set', { key: 'zs.atts.C:\\s\\a.jsonl', value: [{ id: 'x', file: 'C:\\m\\a.png', name: 'a.png', kind: 'image', bytes: 3, evil: 'no' }] }],
    ['drafts:set', { key: 'zs.model', value: 'x' }],
    ['drafts:set', { key: '__proto__', value: 'x' }],
    ['drafts:set', { key: 'zs.draft.big', value: 'y'.repeat(250000) }],
    ['drafts:set', { key: 'zs.draft.obj', value: { a: 1 } }],
    ['drafts:get', {}],
    ['drafts:del', { key: 'zs.draft.big' }],
    ['drafts:get', { keys: ['zs.draft.new-none', 'zs.draft.big'] }],
  ], waitMs: 100 });
  const c = r.calls;
  ok('set accepts a text draft and a list of attachments', c[0].ok && c[1].ok, JSON.stringify(c.slice(0, 2)));
  ok('set refuses keys that are not drafts (zs.model, __proto__)', c[2].ok === false && c[3].ok === false, JSON.stringify(c.slice(2, 4)));
  ok('a draft over 200 000 characters is cut, not refused', c[4].ok && c[4].cut === true && c[6].drafts['zs.draft.big'].length === 200000, c[6].drafts && c[6].drafts['zs.draft.big'] && c[6].drafts['zs.draft.big'].length);
  ok('set refuses a value that is neither text nor a list', c[5].ok === false, JSON.stringify(c[5]));
  ok('attachment records keep only their known fields', JSON.stringify(c[6].drafts['zs.atts.C:\\s\\a.jsonl']) === JSON.stringify([{ id: 'x', file: 'C:\\m\\a.png', name: 'a.png', kind: 'image', bytes: 3 }]), JSON.stringify(c[6].drafts['zs.atts.C:\\s\\a.jsonl']));
  ok('del removes; get with keys returns only those that exist', c[7].removed === 1 && JSON.stringify(c[8].drafts) === JSON.stringify({ 'zs.draft.new-none': 'hello draft' }), JSON.stringify(c[8]));
  const f1 = readDrafts(prof);
  ok('a normal quit writes drafts.json', f1 && f1.drafts['zs.draft.new-none'].v === 'hello draft' && !f1.drafts['zs.draft.big'], JSON.stringify(f1).slice(0, 200));
  // 2. The next start reads it back (exists: true tells the window drafts.json is the truth).
  const r2 = await run(prof, { calls: [['drafts:get', {}]], waitMs: 50 });
  ok('the next start reads the drafts back', r2.calls[0].exists === true && r2.calls[0].drafts['zs.draft.new-none'] === 'hello draft', JSON.stringify(r2.calls[0]).slice(0, 200));
  // 3. Kill 400 ms after the last change: it is on disk (debounce 300 ms, atomic write).
  const kp = 'b5u-drafts-kill';
  fs.rmSync(dir(kp), { recursive: true, force: true });
  const h = host(kp, { calls: [['drafts:set', { key: 'zs.draft.new-none', value: 'typed just before the kill' }]], waitMs: 30000 });
  // Wait until the call was answered, then 400 ms (the write happens 300 ms after the change), then kill hard.
  let seen = '';
  h.p.stdout.on('data', d => { seen += d; });
  const t0 = Date.now();
  while (!/CALL drafts:set/.test(seen) && Date.now() - t0 < 15000) await sleep(5);
  ok('kill test: the draft was handed to the main process', /CALL drafts:set \{"ok":true/.test(seen), seen.slice(-200));
  await sleep(400);
  try { execFileSync('taskkill', ['/PID', String(h.p.pid), '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* gone */ }
  await h.done;
  const f3 = readDrafts(kp);
  ok('a draft set 400 ms before a hard kill is on disk', f3 && f3.drafts['zs.draft.new-none'] && f3.drafts['zs.draft.new-none'].v === 'typed just before the kill', JSON.stringify(f3));
  // 4. An unreadable drafts.json is kept aside byte for byte and the app still works.
  const bp = 'b5u-drafts-bad';
  fs.rmSync(dir(bp), { recursive: true, force: true });
  fs.mkdirSync(dir(bp), { recursive: true });
  const bad = Buffer.from('{"drafts": {"zs.draft.x": {"v": "half');
  fs.writeFileSync(path.join(dir(bp), 'drafts.json'), bad);
  const r4 = await run(bp, { calls: [['drafts:get', {}], ['drafts:set', { key: 'zs.draft.x', value: 'new text' }]], waitMs: 600 });
  const kept = fs.readdirSync(dir(bp)).filter(x => x.startsWith('drafts.kept-unreadable-'));
  ok('an unreadable drafts.json is kept aside byte for byte', kept.length === 1 && crypto.createHash('sha1').update(fs.readFileSync(path.join(dir(bp), kept[0]))).digest('hex') === crypto.createHash('sha1').update(bad).digest('hex'), kept.join(','));
  ok('and Studio goes on with new drafts', r4.calls[0].ok && r4.calls[1].ok && readDrafts(bp).drafts['zs.draft.x'].v === 'new text', JSON.stringify(r4.calls));
  // 5. The file stays under 5 MB: the oldest drafts go first.
  const cp = 'b5u-drafts-cap';
  fs.rmSync(dir(cp), { recursive: true, force: true });
  const calls = Array.from({ length: 40 }, (_, i) => ['drafts:set', { key: 'zs.draft.k' + String(i).padStart(2, '0'), value: String(i % 10).repeat(190000) }]);
  await run(cp, { calls, betweenMs: 3, waitMs: 400 }, 60000);
  const st = fs.statSync(path.join(dir(cp), 'drafts.json')).size;
  const f5 = readDrafts(cp);
  const keys = Object.keys(f5.drafts).sort();
  ok('drafts.json stays under 5 MB', st <= 5 * 1024 * 1024, st);
  ok('the newest drafts are kept, the oldest dropped', keys.includes('zs.draft.k39') && !keys.includes('zs.draft.k00') && keys.length < 40, keys.length + ' kept, first ' + keys[0]);
  for (const p of [prof, kp, bp, cp]) fs.rmSync(dir(p), { recursive: true, force: true });
  console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
})();
