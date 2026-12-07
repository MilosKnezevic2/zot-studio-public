// b1 group H: several people at once. The same steps run in three windows (profiles) at the same time:
//   b1-pa and b1-pb share ONE zot folder (home-b1-shared) and ONE project folder (work-b1-same);
//   b1-pc has its own zot folder and its own project folder.
// Every window writes chats at the same time as the others, then checks what it sees.
// Started by tools\tests\b1-people.bat. Who am I is read from the profile folder name.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  const me = /app-b1-(p[abc])/.exec(T.info.userData)[1];
  window.__me = me; window.__shared = me !== 'pc';
  T.ok(`${me}: works in ${T.work}`, me === 'pc' ? /work-b1-pc$/.test(T.work) : /work-b1-same$/.test(T.work) && /home-b1-shared$/.test(T.info.zotHome), T.info.zotHome);
  const p = await T.mkproj(T.work, 'Shared site');
  T.ok(`${me}: the project folder is added`, !!p && !!(await T.until(() => T.pgroup('Shared site'), 6000)));
  await T.openGroup('Shared site');
  // start together: wait for the others' marker files (max 40 s), so the chats really run at the same time
  const flag = (who) => `${T.work}\\..\\b1-people-ready-${who}.txt`;
  await T.fs({ op: 'write', path: flag(me), text: String(Date.now()) });
  const others = ['pa', 'pb', 'pc'].filter(x => x !== me);
  const t0 = Date.now();
  while (Date.now() - t0 < 40000) { const s = await Promise.all(others.map(o => T.fs({ op: 'stat', path: flag(o) }))); if (s.every(x => x.exists)) break; await T.sleep(500); }
  T.ok(`${me}: the other two windows are running too`, (await Promise.all(others.map(o => T.fs({ op: 'stat', path: flag(o) })))).every(x => x.exists));
  return '';
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  const me = window.__me;
  // three chats each, two of them streaming at the same time as the other windows' chats
  await T.newChat('Shared site'); await T.send(`${me} first [stream:3000:${me}x]`);
  await T.until(() => new RegExp(`${me}x-2`).test(T.threadText()), 6000);
  await T.newChat('Shared site'); await T.send(`${me} second [stream:3000:${me}y]`);
  await T.noRuns(20000); await T.sleep(800);
  await T.newChat('Shared site');
  T.ok(`${me}: a third chat`, await T.ask(`${me} third`, new RegExp(`Fake answer to: ${me} third`)));
  await T.open(`${me} first`);
  T.ok(`${me}: a follow-up in the first chat`, await T.ask(`${me} first follow-up`, new RegExp(`Fake answer to: ${me} first follow-up`)));
  await T.noRuns(15000); await T.sleep(1500);
  const mine = (await T.chats()).filter(c => c.title.startsWith(me + ' '));
  T.ok(`${me}: my three chats, each its own session`, mine.length === 3 && new Set(mine.map(c => c.key)).size === 3, mine.map(c => c.title).join('|'));
  for (const c of mine) {
    const d = await T.inv('chats:load', { key: c.key });
    const txt = T.j(d.messages, 1e6);
    const foreign = ['pa', 'pb', 'pc'].filter(x => x !== me).some(o => txt.includes(`${o} first`) || txt.includes(`${o}x-`) || txt.includes(`${o}y-`) || txt.includes(`${o} third`));
    T.ok(`${me}: "${c.title.slice(0, 20)}" holds only my own messages`, d.ok && !foreign && d.messages.filter(m => m.role === 'user').every(m => m.blocks[0].text.startsWith(me + ' ')), txt.slice(0, 200));
  }
  await T.fs({ op: 'write', path: `${T.work}\\..\\b1-people-done-${me}.txt`, text: String(Date.now()) });
  return '';
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  const me = window.__me;
  const others = ['pa', 'pb', 'pc'].filter(x => x !== me);
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) { const s = await Promise.all(others.map(o => T.fs({ op: 'stat', path: `${T.work}\\..\\b1-people-done-${o}.txt` }))); if (s.every(x => x.exists)) break; await T.sleep(500); }
  await T.sleep(2500); // the session watcher reports new files after about 1.2 s
  const all = await T.chats();
  const by = (who) => all.filter(c => c.title.startsWith(who + ' '));
  if (window.__shared) {
    const other = me === 'pa' ? 'pb' : 'pa';
    T.ok(`${me}: I see the three chats of ${other} (same zot folder, same project folder)`, by(other).length === 3, by(other).map(c => c.title).join('|'));
    T.ok(`${me}: they are listed under the same project`, by(other).every(c => c.projectId === all.find(x => x.title.startsWith(me + ' ')).projectId));
    T.ok(`${me}: their rows show in my sidebar without a restart`, !!(await T.until(() => T.rows('Shared site') === 6, 8000)), T.rows('Shared site'));
    T.ok(`${me}: I do not see the third person (other folders)`, by('pc').length === 0);
    await T.open(`${other} first`);
    T.ok(`${me}: a chat of ${other} opens with its whole history`, !!(await T.until(() => new RegExp(`Fake answer to: ${other} first follow-up`).test(T.threadText()), 5000)));
    const files = await T.sess();
    T.ok(`${me}: six session files, no collision, no half-written line`, files.length === 6, files.join('|'));
    const broken = [];
    for (const c of all) { const r = await T.fs({ op: 'read', path: c.key, max: 2e6 }); for (const l of r.text.split('\n').filter(Boolean)) { try { JSON.parse(l); } catch { broken.push(c.title); break; } } }
    T.ok(`${me}: every line of every session file is valid`, broken.length === 0, broken.join('|'));
  } else {
    T.ok('pc: I see only my own three chats', all.length === 3 && by('pc').length === 3, all.map(c => c.title).join('|'));
    T.ok('pc: my sidebar has three rows', T.rows('Shared site') === 3);
  }
  await T.stateOk('at the end');
  T.health('people');
  return T.sum();
})()
