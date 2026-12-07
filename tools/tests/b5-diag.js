// b5 regression for the three bugs the first b5 diagnosis found (bugs 1, 9, 10 in docs/test-reports/b5.md):
// a BigInt through ui:set stopped every later save; the window could be navigated to a local file that then had the
// bridge; a file dropped anywhere replaced the app. Run: tools\tests\app-bg.bat b5-diag
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 10000);
  const out = [];
  out.push(T.ok('no Node in the page', typeof require === 'undefined' && typeof process === 'undefined' && typeof Buffer === 'undefined', ''));
  out.push(T.ok('window.zot is frozen', Object.isFrozen(window.zot), ''));
  // Bug 1: a BigInt reached the state; every later save failed.
  const big = await window.zot.invoke('ui:set', { key: 'b5big', value: 10n }).catch(e => ({ ok: false, error: e.message }));
  await window.zot.invoke('ui:set', { key: 'b5after', value: 1 });
  const st = await window.zot.invoke('test:stateInfo', {});
  out.push(T.ok('bug 1: after a BigInt, saves still work', st.ok && st.saveFails === 0, JSON.stringify({ big, saveFails: st.saveFails })));
  out.push(T.ok('bug 1: the later value is saved', (await window.zot.invoke('ui:get', { key: 'b5after' })).value === 1, ''));
  // Bug 10: drag and drop outside the composer.
  const ev = {};
  for (const type of ['dragover', 'drop']) { const e = new DragEvent(type, { bubbles: true, cancelable: true }); document.body.dispatchEvent(e); ev[type] = e.defaultPrevented; }
  out.push(T.ok('bug 10: a drop outside the composer is refused', ev.dragover && ev.drop, JSON.stringify(ev)));
  window.__alive = 1;
  return out.join('\n');
})()
// ---
(() => { location.href = 'file:///C:/Windows/win.ini'; return 'wait:1500'; })()
// ---
(() => [T.ok('bug 9: the window cannot be navigated to a local file', /index\.html/.test(location.href) && window.__alive === 1 && !/16-bit/.test(document.body.innerText), location.href), T.health('end'), T.sum()].join('\n'))()
