// packed-smoke: the packaged Zot Studio.exe (fuses on, see tools/after-pack.cjs) starts, loads its window from
// app.asar, reports the version in package.json and runs in the throwaway test profile. Run:
// npm run dist:dir, then tools\tests\packed-smoke.bat. The part before this file sets window.WANT_VERSION.
// ---
(async () => {
  const out = [];
  const loaded = await T.until(() => T.q('.side') && T.q('.composer textarea'), 20000);
  out.push(T.ok('the window loaded (sidebar and message box)', !!loaded, loaded ? '' : document.body.innerText.slice(0, 160)));
  out.push(T.ok('the page comes from inside app.asar', /\/resources\/app\.asar\/dist\/index\.html$/i.test(decodeURIComponent(location.pathname)), location.href.slice(-80)));
  const info = await window.zot.invoke('app:info', {});
  out.push(T.ok('app:info returns the package version', !!info && info.ok === true && !!window.WANT_VERSION && info.version === window.WANT_VERSION, JSON.stringify({ v: info && info.version, want: window.WANT_VERSION })));
  out.push(T.ok('app:info says packaged and test mode', !!info && info.packaged === true && info.testing === true, JSON.stringify({ packaged: info && info.packaged, testing: info && info.testing })));
  const ud = String((info && info.userData) || '').replace(/\//g, '\\').toLowerCase();
  out.push(T.ok('the profile is the throwaway test profile', ud.endsWith('\\zot-studio-test\\app-packed-smoke'), info && info.userData));
  out.push(T.health('packaged start'));
  return out.join('\n');
})()
// ---
(async () => T.sum())()
