// @ts-check
// Split view pane rules (src/app/split/layout.js): open, focus, close, the limit of 3, one pane per chat and one draft
// pane per project, rekey, prune, the visible slots for a width. Pure functions, no Electron, no window.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOD = pathToFileURL(path.join(here, '..', '..', '..', 'src', 'app', 'split', 'layout.js')).href;
let n = 0, fails = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [info] */
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
/** @param {any} o @returns {any} */
const freeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
const NO = { projectId: null, parent: null };
/** @param {string|null} projectId */
const dr = (projectId) => ({ projectId, parent: null });

try {
  const L = await import(MOD);
  ok('constants', L.MAX_PANES === 3 && L.PANE_MIN_W === 480);

  const s = L.single();
  ok('single has one pane main', s.panes.length === 1 && s.panes[0].id === 'main' && s.focus === 'main' && s.panes[0].chatKey === null && s.panes[0].draft.projectId === null);
  const s1 = L.single('c1', dr('p1'));
  ok('single keeps chat and draft', L.focusedPane(s1).chatKey === 'c1' && L.focusedPane(s1).draft.projectId === 'p1');

  // open a chat in a new pane
  let r = L.openChat(s1, 'c2', 'pane-1');
  ok('openChat adds after focused and focuses', r.result === 'opened' && r.layout.panes.map((/** @type {any} */ p) => p.id).join() === 'main,pane-1' && r.layout.focus === 'pane-1' && L.focusedPane(r.layout).chatKey === 'c2', JSON.stringify(r));
  let l2 = L.focusPane(r.layout, 'main');
  r = L.openChat(l2, 'c3', 'pane-2');
  ok('openChat inserts right after the focused pane', r.layout.panes.map((/** @type {any} */ p) => p.id).join() === 'main,pane-2,pane-1', r.layout.panes.map((/** @type {any} */ p) => p.id).join());
  const l3 = r.layout; // focus pane-2
  r = L.openChat(l3, 'c2', 'pane-9');
  ok('openChat existing focuses', r.result === 'focused' && r.layout.focus === 'pane-1' && r.layout.panes.length === 3);
  r = L.openChat(l3, 'c4', 'pane-9');
  ok('openChat fourth is full', r.result === 'full' && r.layout === l3);
  r = L.openChat(l3, 'c1', 'pane-9');
  ok('openChat existing while full focuses', r.result === 'focused' && r.layout.focus === 'main');

  // drafts
  r = L.openDraft(s1, dr('p2'), 'pane-1');
  ok('openDraft adds a draft pane', r.result === 'opened' && L.focusedPane(r.layout).chatKey === null && L.focusedPane(r.layout).draft.projectId === 'p2');
  const ld = L.focusPane(r.layout, 'main');
  r = L.openDraft(ld, { projectId: 'p2', parent: { key: 'x' } }, 'pane-2');
  ok('openDraft one per project', r.result === 'focused' && r.layout.panes.length === 2 && r.layout.focus === 'pane-1' && L.focusedPane(r.layout).draft.parent.key === 'x');
  const lNone = L.openDraft(L.single('c1'), NO, 'pane-1').layout;
  r = L.openDraft(L.focusPane(lNone, 'main'), NO, 'pane-2');
  ok('openDraft no-project draft counts as projectId null', r.result === 'focused' && r.layout.panes.length === 2 && r.layout.focus === 'pane-1');
  ok('paneOfDraft ignores chat panes', L.paneOfDraft(s1, 'p1') === null);
  ok('openDraft full', L.openDraft(l3, dr('p9'), 'pane-9').result === 'full');

  // setFocused / setFocusedDraft
  let x = L.setFocused(l3, { chatKey: 'c2' });
  ok('setFocused chat in other pane focuses it', x.focus === 'pane-1' && x.panes.find((/** @type {any} */ p) => p.id === 'main').chatKey === 'c1');
  x = L.setFocused(l3, { chatKey: 'c9' });
  ok('setFocused new chat replaces the focused pane', L.focusedPane(x).chatKey === 'c9' && x.panes.length === 3);
  x = L.setFocused(L.focusPane(l3, 'main'), { chatKey: null });
  ok('setFocused null makes a draft pane', L.focusedPane(x).chatKey === null && x.focus === 'main');
  const lDraft = L.openDraft(s1, dr('p2'), 'pane-1').layout; // main: c1, pane-1: draft p2 (focused)
  x = L.setFocusedDraft(L.focusPane(lDraft, 'main'), { projectId: 'p2', parent: null });
  ok('setFocusedDraft moves to the existing draft pane', x.focus === 'pane-1' && x.panes.find((/** @type {any} */ p) => p.id === 'main').chatKey === 'c1');
  x = L.setFocusedDraft(L.focusPane(lDraft, 'main'), dr('p3'));
  ok('setFocusedDraft sets the draft of the focused pane', x.focus === 'main' && L.focusedPane(x).draft.projectId === 'p3');

  // close
  ok('closePane single is no-op', L.closePane(s1, 'main') === s1);
  x = L.closePane(L.focusPane(l3, 'pane-2'), 'pane-2'); // order main,pane-2,pane-1
  ok('closePane focused goes left', x.focus === 'main' && x.panes.length === 2 && !x.mru.includes('pane-2'), JSON.stringify(x));
  x = L.closePane(L.focusPane(l3, 'main'), 'main');
  ok('closePane first goes right', x.focus === 'pane-2' && x.panes.length === 2, x.focus);
  x = L.closePane(l3, 'pane-1');
  ok('closePane keeps other panes chatKey', x.focus === 'pane-2' && x.panes.map((/** @type {any} */ p) => p.chatKey).join() === 'c1,c3');
  ok('closePane unknown id is no-op', L.closePane(l3, 'nope') === l3);

  // rekey
  const ln = L.openChat(L.single('new:a'), 'new:b', 'pane-1').layout;
  x = L.rekey(L.focusPane(ln, 'main'), 'new:b', 'C:\\s\\b.jsonl');
  ok('rekey touches unfocused panes', x.panes[1].chatKey === 'C:\\s\\b.jsonl' && x.panes[0].chatKey === 'new:a');

  // prune
  const alive = (/** @type {string[]} */ chats, /** @type {string[]} */ projs) => ({ chat: (/** @type {string} */ k) => chats.includes(k), project: (/** @type {string} */ id) => projs.includes(id) });
  x = L.prune(l3, alive(['c1', 'c2'], []));
  ok('prune removes dead chat pane', x.panes.length === 2 && !x.panes.some((/** @type {any} */ p) => p.chatKey === 'c3'));
  x = L.prune(lDraft, alive(['c1'], ['p1']));
  ok('prune removes removed-project draft pane', x.panes.length === 1 && x.focus === 'main');
  x = L.prune(lDraft, alive(['c1'], ['p2']));
  ok('prune keeps a live draft pane', x.panes.length === 2);
  x = L.prune(L.focusPane(l3, 'pane-2'), alive(['c1', 'c2'], []));
  ok('prune removes the focused pane and refocuses', x.panes.length === 2 && x.focus === 'main', x.focus);
  x = L.prune(l3, alive([], []));
  ok('prune never empties', x.panes.length === 1);
  ok('prune single untouched', L.prune(s1, alive([], [])) === s1);
  ok('prune with nothing dead returns the same layout', L.prune(l3, alive(['c1', 'c2', 'c3'], [])) === l3);

  // chatGone = App's dead-view rule
  const base = { sessionPath: 'C:\\s\\a.jsonl', run: null, loading: false, loaded: true, fresh: false };
  ok('chatGone matches App rule', L.chatGone(base, false, 3) === true && L.chatGone(base, true, 3) === false && L.chatGone(base, false, 0) === false
    && L.chatGone({ ...base, run: { runId: 'r' } }, false, 3) === false && L.chatGone({ ...base, fresh: true }, false, 3) === false
    && L.chatGone({ ...base, sessionPath: null }, false, 3) === false && L.chatGone(null, false, 3) === false);

  // width
  ok('slotCount', L.slotCount(959) === 1 && L.slotCount(960) === 2 && L.slotCount(1440) === 3 && L.slotCount(5000) === 3 && L.slotCount(0) === 1 && L.slotCount(NaN) === 1);
  // l3: order main,pane-2,pane-1; focus pane-2; mru main, pane-2, pane-1
  let v = L.visibleIds(l3, 2000);
  ok('visibleIds all fit', v.join() === 'main,pane-2,pane-1', v.join());
  const lm = L.focusPane(L.focusPane(l3, 'pane-1'), 'main'); // mru main, pane-1, pane-2
  v = L.visibleIds(lm, 1000);
  ok('visibleIds folds least recently focused', v.join() === 'main,pane-1', v.join());
  v = L.visibleIds(L.focusPane(l3, 'pane-1'), 100);
  ok('visibleIds keeps focused when width is tiny', v.join() === 'pane-1', v.join());

  // review fixes (2026-12-23)
  // The split button on a pane that already is the new chat of that project: nothing to open, the caller says so.
  const dh = L.single(null, dr('p1'));
  r = L.openDraft(dh, dr('p1'), 'pane-1');
  ok('openDraft on the focused draft pane of that project answers here', r.result === 'here' && r.layout === dh, JSON.stringify(r));
  const dh2 = L.openChat(dh, 'c1', 'pane-1').layout; // draft p1 in main, c1 focused
  r = L.openDraft(dh2, dr('p1'), 'pane-2');
  ok('openDraft with the draft in another pane still focuses it', r.result === 'focused' && r.layout.focus === 'main', JSON.stringify(r));
  // A sub-chat is made after three slow calls: it lands in the pane it was sent from, not in the pane focused by then.
  const sc = L.focusPane(L.openChat(L.single(null, dr('p1')), 'c9', 'pane-1').layout, 'pane-1');
  let sl = L.setChatIn(sc, 'main', 'sub1');
  ok('setChatIn fills the named pane and keeps the focus', sl.focus === 'pane-1' && sl.panes[0].chatKey === 'sub1' && sl.panes[1].chatKey === 'c9', JSON.stringify(sl));
  sl = L.setChatIn(sc, 'gone', 'sub1');
  ok('setChatIn falls back to the focused pane when the pane was closed', L.focusedPane(sl).chatKey === 'sub1' && sl.panes[0].chatKey === null, JSON.stringify(sl));
  sl = L.setChatIn(sc, 'main', 'c9');
  ok('setChatIn of a chat shown elsewhere focuses that pane', sl.focus === 'pane-1' && sl.panes[0].chatKey === null, JSON.stringify(sl));

  // purity
  const fz = freeze(L.openChat(L.openChat(L.single('a'), 'b', 'p1').layout, 'c', 'p2').layout);
  let threw = '';
  try {
    L.focusPane(fz, 'main'); L.setFocused(fz, { chatKey: 'z' }); L.setFocusedDraft(fz, dr('q')); L.closePane(fz, 'p1');
    L.rekey(fz, 'b', 'bb'); L.prune(fz, alive(['a'], [])); L.openChat(fz, 'd', 'p3'); L.openDraft(fz, dr('q'), 'p3'); L.setChatIn(fz, 'p1', 'x'); L.visibleIds(fz, 500);
  } catch (e) { threw = String(e); }
  ok('functions never mutate their input', threw === '', threw);
} catch (e) { fails++; n++; console.log('FAIL unexpected: ' + (e instanceof Error ? e.stack : e)); }
console.log(`SUMMARY ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
