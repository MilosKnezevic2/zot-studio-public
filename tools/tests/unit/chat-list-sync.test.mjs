// @ts-check
// The window's chat list against the list from disk (src/app/chatListSync.js, used by App.jsx refreshChats): an older
// answer of chats:list never replaces a newer one, and a new chat counts as new (so it is never taken for deleted and its
// pane stays) until a list from disk includes it. Pure functions, no Electron, no window.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOD = pathToFileURL(path.join(here, '..', '..', '..', 'src', 'app', 'chatListSync.js')).href;
const LAY = pathToFileURL(path.join(here, '..', '..', '..', 'src', 'app', 'split', 'layout.js')).href;
let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };

try {
  const S = await import(MOD);
  const { chatGone } = await import(LAY);

  // Answers that arrive out of order: each one reads the disk anew, a later one may come back first.
  const g = S.listGate();
  const a = g.begin(), b = g.begin();
  ok('the newer answer is shown', g.accept(b) === true);
  ok('an older answer that arrives later is dropped', g.accept(a) === false);
  const c = g.begin();
  ok('a still newer answer is shown again', g.accept(c) === true);
  ok('the same answer is not shown twice', g.accept(c) === false);
  const g2 = S.listGate();
  ok('answers in order are all shown', [g2.begin(), g2.begin(), g2.begin()].every(x => g2.accept(x)));
  ok('two gates do not share their count', S.listGate().accept(1) === true);

  // A new chat after its first run: its session file is the key, it no longer runs.
  const sp = 'C:\\z\\sessions\\ab\\named-studio-1.jsonl';
  const fresh = { key: sp, sessionPath: sp, title: 'Hello', fresh: true, run: null, loaded: true, loading: false };
  const old = [{ key: 'C:\\z\\sessions\\ab\\other.jsonl', title: 'Other' }];
  // The list did not have it (an older answer, a failed call, the disk lagging): it stays new.
  ok('a new chat that the list does not have yet stays new', S.listPatches(old, { [sp]: fresh }).length === 0);
  ok('so it is not taken for deleted', chatGone(fresh, false, old.length) === false);
  // A list that has it: it stops counting as new, and from then on the usual rule applies.
  const p = S.listPatches([...old, { key: sp, title: 'Hello' }], { [sp]: fresh });
  ok('a list that has it ends "new"', p.length === 1 && p[0].key === sp && p[0].patch.fresh === false && !('title' in p[0].patch), JSON.stringify(p));
  const after = { ...fresh, ...p[0].patch };
  ok('then a later list without it means it was deleted', chatGone(after, false, 1) === true && chatGone(after, true, 2) === false);
  // A chat that runs again (or still runs) keeps "new" until the list after that run.
  ok('a running chat keeps "new"', S.listPatches([{ key: sp, title: 'Hello' }], { [sp]: { ...fresh, run: { runId: 'r1' } } }).length === 0);
  // A chat renamed on disk gets the new name; both changes come as one patch.
  const both = S.listPatches([{ key: sp, title: 'Renamed' }], { [sp]: fresh });
  ok('a rename and the end of "new" are one patch', both.length === 1 && both[0].patch.title === 'Renamed' && both[0].patch.fresh === false, JSON.stringify(both));
  ok('a rename alone', JSON.stringify(S.listPatches([{ key: sp, title: 'X' }], { [sp]: { ...fresh, fresh: false } })) === JSON.stringify([{ key: sp, patch: { title: 'X' } }]));
  ok('no title on disk keeps the window title', S.listPatches([{ key: sp }], { [sp]: { ...fresh, fresh: false } }).length === 0);
  ok('chats the window does not hold are skipped', S.listPatches([{ key: 'x', title: 'X' }], {}).length === 0);
  ok('an empty or missing list changes nothing', S.listPatches([], { [sp]: fresh }).length === 0 && S.listPatches(/** @type {any} */ (null), { [sp]: fresh }).length === 0);
  const frozen = Object.freeze({ [sp]: Object.freeze({ ...fresh }) });
  let threw = '';
  try { S.listPatches(Object.freeze([Object.freeze({ key: sp, title: 'Y' })]), frozen); } catch (e) { threw = String(e); }
  ok('the input is never changed', threw === '', threw);
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + (e instanceof Error ? e.stack : e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
