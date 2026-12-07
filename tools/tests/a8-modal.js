// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000);
  const out = [];
  const opener = T.q('.side-btn.icon');
  opener.focus();
  T.click(opener);
  const m = await T.until(() => T.q('.modal'), 4000);
  await T.sleep(150);
  out.push(T.ok('new project dialog is a labelled dialog', !!m && m.getAttribute('role') === 'dialog' && m.getAttribute('aria-modal') === 'true' && !!document.getElementById(m.getAttribute('aria-labelledby')), m && m.outerHTML.slice(0, 120)));
  out.push(T.ok('focus moved into the dialog', m && m.contains(document.activeElement), document.activeElement && document.activeElement.className));
  // Tab 40 times: focus must never leave the dialog.
  let left = 0;
  for (let i = 0; i < 40; i++) { T.key('Tab', { shiftKey: i % 7 === 6 }, document.activeElement || document.body); await T.sleep(10); if (!T.q('.modal').contains(document.activeElement)) left++; }
  out.push(T.ok('Tab stays inside the dialog', left === 0, left));
  T.key('Escape', {}, document.activeElement);
  await T.sleep(250);
  out.push(T.ok('Esc closes it', !T.q('.modal')));
  out.push(T.ok('focus returns to the button that opened it', document.activeElement === opener, document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  out.push(T.health('after dialog'));
  return out.join('\n');
})()
// ---
(async () => {
  // Two quick actions: both messages stay readable, nothing replaces the other.
  const out = [];
  out.push(T.ok('test hook present', typeof window.__zsToast === 'function'));
  window.__zsToast('First message'); await T.sleep(40);
  window.__zsToast('Second message'); await T.sleep(150);
  const msgs = T.qa('.toasts .toast').map(t => t.textContent.trim());
  out.push(T.ok('two quick messages both stay on screen', msgs.length === 2 && /First/.test(msgs[0]) && /Second/.test(msgs[1]), JSON.stringify(msgs)));
  window.__zsToast('Second message'); await T.sleep(80);
  out.push(T.ok('the same message is not shown twice', T.qa('.toasts .toast').length === 2, T.qa('.toasts .toast').length));
  for (let i = 0; i < 8; i++) window.__zsToast('Message ' + i);
  await T.sleep(150);
  const last = T.qa('.toasts .toast').map(t => t.textContent.trim());
  out.push(T.ok('never more than three, the newest kept', last.length === 3 && /Message 7/.test(last[2]), JSON.stringify(last)));
  window.__zsToast('x'.repeat(2000)); await T.sleep(150);
  out.push(T.ok('a very long message stays inside the window', T.noHScroll() && T.qa('.toasts .toast').every(t => t.getBoundingClientRect().right <= innerWidth + 1), T.over()));
  await T.sleep(4600);
  out.push(T.ok('messages go away by themselves', T.qa('.toasts .toast').length === 0, T.qa('.toasts .toast').length));
  out.push(T.health('after messages'));
  T.click(T.q('.side-foot .ibtn[title^=Switch]')); await T.sleep(100);
  return out.join('\n') + '\n' + T.sum();
})()
