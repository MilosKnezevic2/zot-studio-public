// b5: a draft typed 400 ms before the app is killed survives (b1 bug 29). One step file, two starts on the same profile
// (driver b5-draftkill.mjs): the first start types and waits to be killed, the second checks.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const done = (await window.zot.invoke('ui:get', { key: 'b5draftkill' })).value;
  if (!done) {
    // First start: an old draft in another chat, then the new-chat draft typed just before the kill.
    const ta = T.q('.composer textarea');
    T.type(ta, 'b5 draft typed 400 ms before the kill');
    await window.zot.invoke('ui:set', { key: 'b5draftkill', value: Date.now() });
    await T.sleep(400);
    console.error('[b5draft] READY-TO-KILL');
    await T.sleep(60000);
    return 'FAIL not killed';
  }
  // Second start: the draft is back, from drafts.json (localStorage may not have reached the disk before the kill).
  await T.sleep(800);
  const v = T.q('.composer textarea').value;
  const out = [T.ok('the draft typed 400 ms before the kill is back after the restart', v === 'b5 draft typed 400 ms before the kill', JSON.stringify(v))];
  const d = await window.zot.invoke('drafts:get', {});
  out.push(T.ok('it is in drafts.json in the main process', d.ok && d.exists && Object.values(d.drafts).includes('b5 draft typed 400 ms before the kill'), JSON.stringify(d).slice(0, 200)));
  // Sending clears it in both places, so a sent message never comes back as a draft.
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => T.qa('.amsg').some(a => /Fake answer/.test(a.textContent)) && !T.q('.send.stop'), 15000);
  await T.sleep(700);
  const d2 = await window.zot.invoke('drafts:get', {});
  out.push(T.ok('sending the draft removes it from drafts.json', d2.ok && !Object.values(d2.drafts).some(x => x === 'b5 draft typed 400 ms before the kill'), JSON.stringify(d2.drafts).slice(0, 200)));
  out.push(T.health('after the kill'));
  return out.join('\n') + '\n' + T.sum();
})()
