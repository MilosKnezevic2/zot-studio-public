// b1 group G, part 2 of 2: same profile as b1-restart-a after a full restart of the app (not a reload).
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  const snap = (await T.inv('ui:get', { key: 'b1snap' })).value;
  T.ok('the first start left its snapshot', !!snap && Array.isArray(snap.chats), T.j(snap));
  if (!snap) return '';
  await T.until(async () => (await T.chats()).length >= 3, 8000);
  const chats = await T.chats();
  const now = { projects: (await T.projects()).map(p => [p.name, p.path, !!p.archived]).sort(), chats: chats.map(x => [x.title, x.pinned, x.parent ? (chats.find(y => y.key === x.parent) || {}).title : null, x.projectId ? 'p' : 'none']).sort(), sessions: (await T.sess()).length };
  T.ok('projects, names, folders and the archive are the same', T.j(now.projects) === T.j(snap.projects), T.j(now.projects));
  T.ok('chats, their names, pins and sub-chat links are the same', T.j(now.chats) === T.j(snap.chats), T.j(now.chats));
  T.ok('no session file was added or lost', now.sessions === snap.sessions, now.sessions);
  // the window shows it
  await T.openGroup('Keep A'); await T.openGroup('Keep B Čaj');
  const n1 = T.node('restart chat one');
  T.ok('the pinned chat is first in its project and shows the pin', !!n1 && T.qa('.node', T.pgroup('Keep A'))[0] === n1 && !!n1.querySelector('.node-t svg'));
  T.ok('the sub-chat is drawn under its parent', !!T.node('restart sub-chat') && getComputedStyle(T.node('restart sub-chat')).getPropertyValue('--d').trim() === '1');
  T.ok('the archived project is in the archive, not in the list', !T.pgroup('Keep C') && /Archive\s*1/.test(T.q('.archive-toggle').textContent), T.q('.archive-toggle').textContent);
  await T.open('restart chat one');
  T.ok('a chat opens with its whole history', !!(await T.until(() => /Fake answer to: restart chat one/.test(T.threadText()) && /Fake answer to: restart follow-up/.test(T.threadText()), 5000)));
  T.ok('and its draft box is empty (it had none)', T.q('.composer textarea').value === '');
  await T.open('Renamed two'); T.ok('the draft of a chat survived the restart', T.q('.composer textarea').value === 'draft two kept over a restart', T.q('.composer textarea').value);
  T.ok('the renamed chat shows its new name', /Renamed two ✓/.test(T.node('Renamed two').textContent));
  await T.newChat('Keep B Čaj'); T.ok('the draft of a new chat in B survived', T.q('.composer textarea').value === 'draft for a new chat in B', T.q('.composer textarea').value);
  await T.newChat(null); T.ok('the draft without a project survived', T.q('.composer textarea').value === 'draft without a project', T.q('.composer textarea').value);
  await T.newChat('Keep A'); T.ok('a new chat in A starts empty', T.q('.composer textarea').value === '');
  // it still works
  await T.open('restart chat one');
  T.ok('the old chat can go on after a restart, in the same session', await T.ask('after the restart', /Fake answer to: after the restart/) && (await T.sess()).length === snap.sessions);
  await T.sleep(700);
  const disk = await T.inv('chats:load', { key: (await T.chats()).find(c => c.title === 'restart chat one').key });
  T.ok('the session file holds all three questions in order', T.j(disk.messages.filter(m => m.role === 'user').map(m => m.blocks[0].text)) === T.j(['restart chat one', 'restart follow-up', 'after the restart']));
  T.ok('nothing was left running and nothing is running now', (await T.inv('run:list')).runs.length === 0);
  await T.stateOk('after the restart');
  T.health('after restart');
  return T.sum();
})()
