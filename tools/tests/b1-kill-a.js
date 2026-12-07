// b1 group G, kill part 1 of 2: started by tools\tests\b1-kill.bat, which kills the whole app tree (only this
// profile's main process) while two answers are streaming:
//   chat 1 is finished and then gets a follow-up that is cut off;
//   chat 2 is a NEW chat whose very first answer is cut off (Studio never hears that it ended);
//   a draft waits in the new-chat box.
// Part 2 (b1-kill-b, same profile) checks the next start.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  await T.mkproj(T.work, 'Killed'); await T.until(() => T.pgroup('Killed'), 6000); await T.openGroup('Killed');
  // a draft typed well before the kill (the window has had time to write it to disk)
  await T.newChat(null); T.type(T.q('.composer textarea'), 'old draft typed long before the kill'); await T.sleep(80);
  await T.newChat('Killed'); T.ok('chat 1 answered', await T.ask('finished before the kill', /Fake answer to: finished before the kill/)); await T.sleep(900);
  await T.send('follow-up cut off by the kill [stream:120000:kfu]');
  T.ok('chat 1: the follow-up is streaming', !!(await T.until(() => /kfu-5/.test(T.threadText()), 8000)));
  await T.newChat('Killed'); await T.send('new chat cut off by the kill [stream:120000:knew]');
  T.ok('chat 2: its first answer is streaming', !!(await T.until(() => /knew-5/.test(T.threadText()), 8000)));
  await T.sleep(7000);
  // a draft typed less than a second before the kill
  await T.newChat('Killed'); T.type(T.q('.composer textarea'), 'draft typed before the kill'); await T.sleep(300);
  const runs = (await T.inv('run:list')).runs;
  T.ok('two runs', runs.length === 2, runs.length);
  await T.inv('ui:set', { key: 'b1kill', value: { at: Date.now(), pids: runs.map(r => r.pid), sessions: (await T.sess()).length } });
  await T.sleep(500);
  // the kill helper waits for this line in the log
  return 'B1-READY-TO-KILL zot pid ' + runs.map(r => r.pid).join(' ');
})()
// ---
(async () => {
  // only reached when the kill did not happen
  await T.sleep(60000);
  return 'FAIL the app was not killed';
})()
