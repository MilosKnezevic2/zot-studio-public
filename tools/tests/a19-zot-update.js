// a19: zot updates itself. A chat is working while a new zot is found: Settings, About says it waits; when the chat ends
// the update goes in, one toast says so, and the next chat works. Scripted zot.exe and release server: zot-fakes.mjs.
// Run: tools\tests\app-bg.bat a19-zot-update
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
  const out = [];
  window.__done = []; window.__exits = [];
  window.zot.on('zotUpdate:done', (p) => window.__done.push(p));
  window.zot.on('run:exit', (p) => window.__exits.push(p));
  const st = await window.zot.invoke('zotUpdate:status', {});
  out.push(T.ok('the update is on by default', st.ok && st.enabled && st.on, JSON.stringify(st)));
  const bad = await window.zot.invoke('zotUpdate:status', { x: 1 });
  out.push(T.ok('a payload that does not fit the schema is refused', bad.ok === false && bad.invalid === true, JSON.stringify(bad)));
  const folder = (await window.zot.invoke('app:pickFolder', {})).path;
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: folder, git: false });
  out.push(T.ok('setup: project added', !!(add && add.ok), JSON.stringify(add).slice(0, 160)));
  const newIn = () => T.qa('.pgroup .node-more').find(b => b.title === 'New chat in this project' && b.closest('.pgroup').textContent.includes('work-a19-zot-update'));
  await T.until(newIn, 8000); T.click(newIn());
  // Without a model nothing is sent, and the list of models comes late on a busy computer.
  await T.until(() => T.q('.composer') && T.q('.composer').textContent.includes('Claude Test 1'), 30000);
  await T.sleep(1200);
  T.type(T.q('.composer textarea'), 'Long one [slow]'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  // Wait for zot's first words: while the message is still being prepared no zot runs yet, and an update may go in.
  out.push(T.ok('a long chat is working', !!(await T.until(() => T.q('.send.stop') && T.qa('.amsg').some(m => /tick 1/.test(m.textContent)), 20000)), ''));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.click('.side-foot .ibtn[title=Settings]');
  await T.until(() => T.q('.zs-win'), 6000);
  const about = T.qa('.zs-nav-i').find(b => b.textContent.trim() === 'About');
  if (about) about.click();
  const row = () => T.qa('.zs-win .zs-row').find(r => r.textContent.includes('Keep zot up to date'));
  await T.until(row, 8000);
  const sw = () => row().querySelector('button, input');
  T.click(sw());
  out.push(T.ok('switched off, the line says so', !!(await T.until(() => /Off\. zot stays/.test(row().textContent), 8000)), row().textContent));
  T.click(sw());
  out.push(T.ok('switched on, the new zot waits for the chat', !!(await T.until(() => /zot 0\.6\.0 is ready/.test(row().textContent), 20000)), row().textContent));
  out.push(T.ok('the chat is still working and nothing was installed', window.__done.length === 0 && window.__exits.length === 0, JSON.stringify([window.__done, window.__exits])));
  // The slow chat takes 30 s, longer on a busy computer: its end and the update after it are waited for one by one.
  await T.until(() => window.__exits.length, 70000);
  const t0 = Date.now();
  const toast = await T.until(() => /zot updated to 0\.6\.0/.test(document.body.textContent), 20000);
  out.push('INFO update shown ' + (Date.now() - t0) + ' ms after the chat ended');
  out.push(T.ok('after the chat ended a toast says zot was updated', !!toast, ''));
  out.push(T.ok('it went in after the chat ended with code 0', window.__done.length === 1 && window.__exits.length === 1 && window.__exits[0].code === 0, JSON.stringify([window.__done, window.__exits.length])));
  out.push(T.ok('the line shows the newest version', !!(await T.until(() => /You have the newest zot \(0\.6\.0\), updated on/.test(row().textContent), 8000)), row().textContent));
  out.push(T.health('about'));
  for (let i = 0; i < 3 && T.q('.zs-win'); i++) { T.key('Escape', {}, document.activeElement || T.q('.zs-win')); await T.sleep(300); }
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.type(T.q('.composer textarea'), 'Hello after the update'); await T.sleep(200);
  T.key('Enter', {}, T.q('.composer textarea'));
  const last = await T.until(() => T.qa('.amsg').find(m => /Fake answer to: Hello after the update/.test(m.textContent)), 20000);
  out.push(T.ok('the next message gets its answer', !!last, ''));
  out.push(T.health('chat'));
  return out.join('\n');
})()
// ---
(async () => T.sum())()
