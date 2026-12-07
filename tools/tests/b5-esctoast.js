// b5 diagnosis for b1-runs "one Esc only asks" (report item 37): with stacked toasts, the Esc warning is shown as the
// NEWEST toast while an older one is still on screen; b1's T.toast() reads only the first .toast.
// Run: tools\tests\app-bg.bat b5-esctoast   (needs the .tmp-b5 build: tools\tests\b5-build.bat)
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const ta = T.q('.composer textarea');
  T.type(ta, 'stop with escape [stream:20000:esc]'); await T.sleep(100); T.key('Enter', {}, ta);
  await T.until(() => T.q('.send.stop'), 8000); await T.sleep(500);
  if (window.__zsToast) window.__zsToast('Stopped'); // an older toast still on screen, as after b1's stop tests
  await T.sleep(200);
  T.key('Escape', {}, document.body); await T.sleep(250);
  const all = T.qa('.toast').map(t => t.textContent.trim());
  const out = [
    T.ok('the Esc warning is on screen (among the stacked toasts)', all.some(t => /Press Esc again/.test(t)), JSON.stringify(all)),
    T.ok('the newest toast is the Esc warning', /Press Esc again/.test(all[all.length - 1] || ''), JSON.stringify(all)),
  ];
  T.key('Escape', {}, document.body);
  out.push(T.ok('the second Esc stops zot', !!(await T.until(() => !T.q('.send.stop'), 8000)), ''));
  return out.join('\n') + '\n' + T.sum();
})()
