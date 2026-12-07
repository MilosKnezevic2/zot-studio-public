// b1 group G, part 1 of 2: builds up state, then the app quits normally. Part 2 (b1-restart-b, same profile, `keep`)
// checks that everything is still there after a full restart.
// Run: b1-bg.bat b1-restart-a - b1-restart   then   b1-bg.bat b1-restart-b keep b1-restart
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  const a = await T.mkproj(T.work, 'Keep A'); const b = await T.mkproj(T.extra + '\\keep b', 'Keep B Čaj');
  const c = await T.mkproj(T.extra + '\\archived', 'Keep C');
  T.ok('three projects', !!a && !!b && !!c && !!(await T.until(() => T.pgroup('Keep C'), 6000)));
  await T.openGroup('Keep A'); await T.openGroup('Keep B Čaj');
  await T.newChat('Keep A'); T.ok('chat one answered', await T.ask('restart chat one', /Fake answer to: restart chat one/)); await T.sleep(900);
  T.ok('a follow-up', await T.ask('restart follow-up', /Fake answer to: restart follow-up/)); await T.sleep(600);
  await T.newChat('Keep B Čaj'); T.ok('chat two answered', await T.ask('restart chat two', /Fake answer to: restart chat two/)); await T.sleep(900);
  // rename, pin, sub-chat
  await T.menu(T.node('restart chat two'), 'Rename'); const inp = await T.until(() => T.q('.node input'), 3000);
  T.type(inp, 'Renamed two ✓'); T.key('Enter', {}, inp); await T.sleep(500);
  await T.menu(T.node('restart chat one'), 'Pin to top'); await T.sleep(400);
  await T.menu(T.node('restart chat one'), 'New sub-chat'); await T.until(() => T.q('.nc-parent'), 3000);
  T.ok('a sub-chat answered', await T.ask('restart sub-chat', /Fake answer to: restart sub-chat/)); await T.sleep(900);
  // archive C
  T.click(T.pgroup('Keep C').querySelector('.phead .node-more[title=More]'));
  T.click(await T.until(() => T.qa('.pop .mi').find(m => /Archive project/.test(m.textContent)), 3000)); await T.sleep(500);
  // drafts: in a chat, in a new chat of B, without a project
  await T.open('Renamed two'); T.type(T.q('.composer textarea'), 'draft two kept over a restart'); await T.sleep(80);
  await T.newChat('Keep B Čaj'); T.type(T.q('.composer textarea'), 'draft for a new chat in B'); await T.sleep(80);
  await T.newChat(null); T.type(T.q('.composer textarea'), 'draft without a project'); await T.sleep(80);
  await T.open('restart chat one'); await T.sleep(300);
  const chats = await T.chats();
  const snap = { projects: (await T.projects()).map(p => [p.name, p.path, !!p.archived]).sort(), chats: chats.map(x => [x.title, x.pinned, x.parent ? (chats.find(y => y.key === x.parent) || {}).title : null, x.projectId ? 'p' : 'none']).sort(), sessions: (await T.sess()).length };
  await T.inv('ui:set', { key: 'b1snap', value: snap });
  T.ok('snapshot saved for the second start', snap.projects.length === 3 && snap.chats.length === 3 && snap.sessions === 3, T.j(snap));
  await T.stateOk('before the restart');
  T.health('before restart');
  return T.sum();
})()
