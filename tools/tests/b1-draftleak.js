// b1: minimal reproduction of "text pushed into the composer leaks into every other chat and overwrites its draft".
// Run with the fixed window: b1-bg.bat b1-draftleak    With the window as the lead built it: b1-bg.bat b1-draftleak-orig - - - b1-draftleak
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe);
  if (!safe) return '';
  await T.mkproj(T.work, 'One'); await T.mkproj(T.extra + '\\two', 'Two');
  await T.until(() => T.pgroup('Two'), 6000); await T.openGroup('One'); await T.openGroup('Two');
  const ta = () => T.q('.composer textarea');
  // two chats, each with its own unsent draft
  await T.newChat('One'); T.ok('chat A answered', await T.ask('chat A', /Fake answer to: chat A/)); await T.sleep(900);
  T.type(ta(), 'draft of A: invoice for client A'); await T.sleep(80);
  await T.newChat('Two'); T.ok('chat B answered', await T.ask('chat B', /Fake answer to: chat B/)); await T.sleep(900);
  T.type(ta(), 'draft of B: secret of client B'); await T.sleep(80);
  // chat C fails, and the person presses "Edit and send again" (this pushes text into the composer)
  await T.mkproj(T.extra + '\\three', 'Three'); await T.until(() => T.pgroup('Three'), 6000); await T.openGroup('Three');
  await T.newChat('Three'); T.ok('chat C answered', await T.ask('chat C', /Fake answer to: chat C/)); await T.sleep(900);
  await T.fs({ op: 'rm', path: T.extra + '\\three' });
  await T.send('message C that is refused');
  T.ok('the message of chat C is refused (its folder is gone)', !!(await T.until(() => T.q('.umsg.failed') && !T.running(), 8000)));
  T.click(T.text('.umsg.failed .link', 'Edit and send again')); await T.sleep(250);
  T.ok('the pushed text is in chat C', ta().value === 'message C that is refused', ta().value);
  // now simply look at the other chats
  await T.open('chat A'); const a = ta().value, aStored = localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('zs.draft.') && k.includes('named-') && localStorage.getItem(k).includes('client A')) || 'none');
  T.ok('chat A still shows its own draft', a === 'draft of A: invoice for client A', a);
  await T.open('chat B'); const b = ta().value;
  T.ok('chat B still shows its own draft', b === 'draft of B: secret of client B', b);
  await T.newChat('Two'); const n = ta().value;
  T.ok('a new chat in another project starts empty', n === '', n);
  const drafts = Object.keys(localStorage).filter(k => k.startsWith('zs.draft.')).map(k => JSON.parse(localStorage.getItem(k)));
  T.ok('the saved drafts of A and B were not overwritten', drafts.includes('draft of A: invoice for client A') && drafts.includes('draft of B: secret of client B'), T.j(drafts));
  T.ok('the pushed text is saved once (for chat C only)', drafts.filter(d => d === 'message C that is refused').length <= 1, T.j(drafts));
  void aStored;
  // a starter pushes text too
  await T.newChat('One'); T.click(T.text('.starter', 'Fix a ticket')); await T.sleep(200);
  T.ok('a starter fills the new chat', ta().value.startsWith('Fix this ticket:'), ta().value);
  T.type(ta(), ''); await T.sleep(60);
  await T.open('chat A'); T.ok('and does not reach chat A', ta().value === 'draft of A: invoice for client A', ta().value);
  T.health('end');
  return T.sum();
})()
