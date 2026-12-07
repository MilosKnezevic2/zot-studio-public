// b1 group G, kill part 2 of 2: the next start after the app tree was killed while two answers were streaming.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  const k = (await T.inv('ui:get', { key: 'b1kill' })).value;
  T.ok('the first start got as far as the kill (two chats, two runs)', !!k && k.sessions === 2 && k.pids.length === 2, T.j(k));
  if (!k) return '';
  T.ok('the app starts clean: no crash screen, nothing running', !T.q('.crash') && (await T.inv('run:list')).runs.length === 0);
  // the drafts first, before anything is typed
  await T.until(() => T.q('.newchat'), 4000); await T.sleep(300);
  T.known('Electron Local Storage (limitation, see report)', 'a draft typed less than a second before the app was killed is kept (Local Storage is written to disk a few seconds late)', T.q('.composer textarea').value === 'draft typed before the kill', T.q('.composer textarea').value);
  await T.newChat(null);
  T.ok('a draft typed seconds before the kill survived', T.q('.composer textarea').value === 'old draft typed long before the kill', T.q('.composer textarea').value);
  await T.openGroup('Killed');
  await T.until(async () => (await T.chats()).length === 2, 8000);
  const chats = await T.chats();
  T.ok('both chats are listed once each', chats.length === 2 && T.rows('Killed') === 2, T.j(chats.map(c => c.title)));
  T.ok('no session file was added or lost', (await T.sess()).length === k.sessions);
  T.ok('the cut-off new chat is named after its first message', chats.some(c => c.title.startsWith('new chat cut off by the kill')), T.j(chats.map(c => c.title)));
  await T.open('finished before the kill');
  T.ok('chat 1 opens with its answer and the cut-off question', !!(await T.until(() => /Fake answer to: finished before the kill/.test(T.threadText()) && /follow-up cut off by the kill/.test(T.threadText()), 5000)), T.threadText().slice(0, 200));
  T.ok('chat 1 is not shown as still working', !T.running() && !T.q('.live-chip'));
  T.ok('chat 1 can go on', await T.ask('after the kill one', /Fake answer to: after the kill one/));
  await T.open('new chat cut off');
  T.ok('chat 2 opens and shows its question', !!(await T.until(() => /new chat cut off by the kill/.test(T.threadText()), 5000)) && !T.running());
  T.ok('chat 2 can go on in its own session', await T.ask('after the kill two', /Fake answer to: after the kill two/) && (await T.sess()).length === k.sessions);
  await T.sleep(700);
  const d = await T.inv('chats:load', { key: (await T.chats()).find(c => c.title.startsWith('new chat cut off')).key });
  T.ok('chat 2 holds its two questions in order', T.j(d.messages.filter(m => m.role === 'user').map(m => m.blocks[0].text.slice(0, 20))) === T.j(['new chat cut off by ', 'after the kill two']), T.j(d.messages.map(m => m.role)));
  await T.newChat(null);
  T.ok('that draft is still there after all that', T.q('.composer textarea').value === 'old draft typed long before the kill', T.q('.composer textarea').value);
  await T.stateOk('after the kill');
  T.health('after kill');
  return T.sum();
})()
