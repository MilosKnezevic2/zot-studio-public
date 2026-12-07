// b5: preview finding 1 on its own: open and close 20 previews; the shared preview session keeps one download listener
// and Node warns about nothing. Run on the current code: app-bg.bat b5-listeners - - site (needs .tmp-b5).
// On the lead's committed main.cjs (b5-oldmain.bat b5-listeners site) the log shows "MaxListenersExceededWarning ... 11
// will-download listeners added to [Session]" (the bug); there test:probe does not exist, so the checks below fail.
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: (await window.zot.invoke('app:pickFolder', {})).path, git: false });
  await window.zot.invoke('dev:start', { id: add.project.id, cwd: add.project.path, port: 4964 }); // b5 ports 4900-4979
  for (let i = 0; i < 40; i++) { const s = await window.zot.invoke('dev:status', { id: add.project.id }); if (s.ready) break; await T.sleep(250); }
  for (let i = 0; i < 20; i++) {
    const w = document.createElement('webview'); w.setAttribute('partition', 'preview'); w.setAttribute('src', 'http://127.0.0.1:4964/?n=' + i);
    w.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px'; document.body.appendChild(w);
    await new Promise(r => { w.addEventListener('dom-ready', r, { once: true }); setTimeout(r, 8000); });
    w.remove();
  }
  await window.zot.invoke('dev:stop', { id: add.project.id });
  console.error('[b5listeners] 20 previews done');
  const p = await window.zot.invoke('test:probe', {});
  return [
    T.ok('20 previews: the shared preview session has one download listener', p.ok && p.previewDownloadListeners === 1, p.previewDownloadListeners),
    T.ok('20 previews: no MaxListenersExceededWarning', p.ok && !(p.warnings || []).some(w => /MaxListeners/.test(w)), JSON.stringify(p.warnings)),
    T.sum(),
  ].join('\n');
})()
