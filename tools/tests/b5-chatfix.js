// b5: two App.jsx bugs reported by b1. (18) the header keeps the old title after an open chat is renamed;
// (19) a message refused by the six-run limit and sent again via "Edit and send again" is shown twice.
// Run: tools\tests\app-bg.bat b5-chatfix
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  const send = async (text, wait = true) => { const ta = T.q('.composer textarea'); T.type(ta, text); await T.sleep(100); T.key('Enter', {}, ta); if (wait) return T.until(() => T.qa('.amsg').some(a => a.textContent.includes('Fake answer to: ' + text.slice(0, 20))) && !T.q('.send.stop'), 15000); return true; };
  // (18) A chat, opened, renamed in the sidebar (the same channel the sidebar's rename uses), then the header.
  await send('original title of this chat');
  await T.until(() => (T.q('.hc-cur') || {}).textContent === 'original title of this chat', 5000);
  out.push(T.ok('18 setup: the header shows the chat title', (T.q('.hc-cur') || {}).textContent === 'original title of this chat', (T.q('.hc-cur') || {}).textContent));
  const key = ((await window.zot.invoke('chats:list', {})).chats || [])[0].key;
  // Rename through the sidebar menu like a person: More -> Rename, type, Enter.
  const node = T.qa('.side .node').find(n => /original title of this chat/.test(n.textContent));
  const more = node && node.querySelector('.node-more');
  if (more) more.click();
  const ren = await T.until(() => T.qa('.pop .mi').find(b => /Rename/.test(b.textContent)), 2000);
  if (ren) ren.click();
  const inp = await T.until(() => T.q('.side .node input'), 2000);
  if (inp) { T.type(inp, 'Renamed in the sidebar'); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
  else await window.zot.invoke('chats:setMeta', { key, patch: { title: 'Renamed in the sidebar' } });
  const head = await T.until(() => (T.q('.hc-cur') || {}).textContent === 'Renamed in the sidebar', 4000);
  out.push(T.ok('18: the header shows the new name of the open chat', !!head, (T.q('.hc-cur') || {}).textContent + (inp ? '' : ' (renamed through the channel)')));
  // Renamed from outside (another window, a second copy): the header follows too.
  await window.zot.invoke('chats:setMeta', { key, patch: { title: 'Renamed elsewhere' } });
  const head2 = await T.until(() => (T.q('.hc-cur') || {}).textContent === 'Renamed elsewhere', 4000);
  out.push(T.ok('18: a rename from outside the window reaches the header', !!head2, (T.q('.hc-cur') || {}).textContent));
  window.__send = send;
  return out.join('\n');
})()
// ---
(async () => {
  // (19) Six runs fill the limit; the seventh message (a new chat) is refused, then sent again with "Edit and send again".
  const out = [];
  const info = await window.zot.invoke('app:info', {});
  for (let i = 0; i < 6; i++) await window.zot.invoke('run:start', { runId: 'b5lim' + i + 'xxxxxxx', chatKey: 'new:b5lim' + i, prompt: `[stream:6000:lm${i}] limit ${i}`, cwd: info.home });
  T.key('n', { ctrlKey: true }, window); await T.sleep(300);
  await window.__send('the refused one', false);
  const card = await T.until(() => T.q('.umsg.failed'), 6000);
  out.push(T.ok('19 setup: the seventh is refused and kept as not delivered', !!card && /the refused one/.test(card.textContent), T.qa('.umsg').length));
  for (let i = 0; i < 60; i++) { const l = await window.zot.invoke('run:list', {}); if (!l.runs.length) break; await T.sleep(300); }
  T.click(T.text('.umsg.failed .link', 'Edit and send again')); await T.sleep(200);
  out.push(T.ok('19: "Edit and send again" puts the text back', T.q('.composer textarea').value === 'the refused one', T.q('.composer textarea').value));
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => /Fake answer to: the refused one/.test(T.q('.thread') ? T.q('.thread').textContent : '') && !T.q('.send.stop'), 12000);
  await T.sleep(800);
  const bubbles = T.qa('.umsg').filter(m => /the refused one/.test(m.textContent));
  out.push(T.ok('19: the message is shown once, not twice, after it went through', bubbles.length === 1 && !T.q('.umsg.failed'), bubbles.length + ' bubbles, failed=' + !!T.q('.umsg.failed')));
  // A different text sent after a failure keeps the failed one (it really was not delivered).
  for (let i = 0; i < 6; i++) await window.zot.invoke('run:start', { runId: 'b5lim2' + i + 'xxxxxx', chatKey: 'new:b5lim2' + i, prompt: `[stream:6000:lz${i}] limit ${i}`, cwd: info.home });
  await window.__send('refused again', false);
  await T.until(() => T.qa('.umsg.failed').some(m => /refused again/.test(m.textContent)), 6000);
  for (let i = 0; i < 60; i++) { const l = await window.zot.invoke('run:list', {}); if (!l.runs.length) break; await T.sleep(300); }
  await window.__send('something else');
  out.push(T.ok('19: a different message does not remove a failed one (it was really not sent)', T.qa('.umsg.failed').some(m => /refused again/.test(m.textContent)), T.qa('.umsg').map(m => m.className).join(',')));
  out.push(T.health('end'));
  return out.join('\n') + '\n' + T.sum();
})()
