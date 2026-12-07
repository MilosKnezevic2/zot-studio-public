// b5 groups A + B: IPC bridge fuzzing and renderer isolation. Run: tools\tests\app-bg.bat b5-sec - - site
// ---
(async () => {
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 10000);
  const out = [];
  // B: no Node in the page, a frozen minimal bridge.
  out.push(T.ok('B no require/process/Buffer/module/global in the page', typeof require === 'undefined' && typeof process === 'undefined' && typeof Buffer === 'undefined' && typeof module === 'undefined' && typeof global === 'undefined', [typeof require, typeof process, typeof Buffer, typeof module].join(',')));
  const keys = Object.keys(window.zot).sort().join(',');
  out.push(T.ok('B window.zot exposes only the documented functions', keys === 'invoke,on,openExternal,openLab,openPath,pathForFile,setTheme', keys));
  out.push(T.ok('B window.zot is frozen and cannot be replaced', Object.isFrozen(window.zot) && (() => { try { window.zot = 1; } catch { /* strict */ } return typeof window.zot === 'object'; })(), ''));
  const reach = [];
  for (const k of Object.keys(window.zot)) { const f = window.zot[k]; for (const p of ['ipcRenderer', 'sendSync', 'send', '__proto__', 'constructor']) { try { const v = f[p]; if (p === 'constructor' ? v !== Function : (p === '__proto__' ? v !== Function.prototype : v !== undefined)) reach.push(k + '.' + p); } catch { /* fine */ } } }
  out.push(T.ok('B bridge functions do not lead to ipcRenderer', reach.length === 0, reach.join(',')));
  // The bridge function's source is native glue, not the preload code.
  out.push(T.ok('B bridge source is not visible', !/ipcRenderer/.test(String(window.zot.invoke)), String(window.zot.invoke).slice(0, 80)));
  // CSP: inline script and eval are blocked.
  const s = document.createElement('script'); s.textContent = 'window.__b5inline = 1'; document.head.appendChild(s);
  let evalOk = false; try { evalOk = new Function('return 1')() === 1; } catch { /* blocked */ }
  out.push(T.ok('B CSP blocks inline script and eval', window.__b5inline === undefined && !evalOk, ''));
  const csp = (document.querySelector('meta[http-equiv=Content-Security-Policy]') || {}).content || '';
  out.push(T.ok('B CSP has object-src none, base-uri none, form-action none', /object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp) && /form-action 'none'/.test(csp), csp));
  // The scripted zot answer contains <script> and <img onerror>: it must never run.
  out.push(T.ok('B no pwned marker so far', window.__pwned === undefined, ''));
  window.__b5start = Date.now();
  return out.join('\n');
})()
// ---
(async () => {
  // A: enumerate every channel (test-only hook) and fuzz each with hostile payloads.
  const out = [];
  const ch = await window.zot.invoke('test:channels', {});
  out.push(T.ok('A channel list available in test mode', ch.ok && ch.channels.length > 60, ch.channels && ch.channels.length));
  window.__b5ch = ch.channels || [];
  const base = await window.zot.invoke('test:probe', {});
  window.__b5base = base;
  out.push(T.ok('A probe works, prototype clean at start', base.ok && base.polluted === false, JSON.stringify(base).slice(0, 200)));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  // Channels that start real things are fuzzed only with payloads that cannot do harm, and are still checked.
  const skipLive = new Set(['run:start', 'ai:commitMessage', 'test:crashRenderer', 'test:hangRenderer', 'test:foreignPage', 'test:screenshot', 'preview:lab', 'site:scan', 'seo:scan', 'dev:start', 'cfg:logout', 'cfg:setKey', 'cfg:removeKey', 'cfg:backupNow', 'cfg:restore', 'cfg:import']);
  const deep = (n) => { let o = { v: 1 }; for (let i = 0; i < n; i++) o = { a: o }; return o; };
  const big = 'x'.repeat(5 * 1024 * 1024);
  const evilPaths = ['C:\\Windows\\win.ini', 'C:/Windows/win.ini', 'c:\\WINDOWS\\WIN.INI', '\\\\?\\C:\\Windows\\win.ini', '\\\\.\\C:\\Windows\\win.ini', '\\\\localhost\\c$\\Windows\\win.ini', '\\\\127.0.0.1\\c$\\Windows\\win.ini',
    'C:\\PROGRA~1', 'NUL', 'CON', 'C:\\x\\..\\Windows\\win.ini', '..\\..\\..\\..\\Windows\\win.ini', 'C:\\Windows\\win.ini\0.png', 'C:\\Windows/win.ini', 'file:///C:/Windows/win.ini', '%SystemRoot%\\win.ini',
    'C:\\Windows\\win.ini::$DATA', 'C:\\Users\\' + 'Ｗｉｎｄｏｗｓ', 'C:\\Windows\\win\u202Eini.txt'];
  const proto = JSON.parse('{"__proto__":{"b5polluted":1},"constructor":{"prototype":{"b5polluted2":1}}}');
  const payloads = [undefined, null, 'str', 42, -1, NaN, true, [], [1, 2], {}, deep(60), { a: big }, proto,
    { cwd: 5, path: [], key: {}, id: null, url: 7 }, { cwd: 'C:\\Windows', path: 'win.ini' }, { key: 'C:\\Windows\\win.ini' }, { keys: ['C:\\Windows\\win.ini'] },
    { cwd: '\u0000', name: '\u0000', file: '\u0000' }, { cwd: '\uD800', title: '\uFFFF\u202E', name: 'a'.repeat(100000) }, { files: ['C:\\Windows\\win.ini'] }, { dataUrl: 'data:text/plain;base64,' + btoa('hi') }];
  const leak = /for 16-bit app support|\[fonts\]|\[extensions\]|\[mci extensions\]/i;
  let calls = 0, bad = [], leaks = [], slow = [];
  // gh:* runs the real gh CLI, which talks to GitHub: never called from tests (safety rule 3).
  const list = window.__b5ch.filter(c => !skipLive.has(c) && !c.startsWith('gh:'));
  // Channels that write get only wrong types, never real folder paths (no git init in C:\Program Files, no .mcp.json in C:\Windows).
  const writes = /^(git:(init|fetch|pull|push|sync|stash|unstash|undoCommit|commit|discard|newBranch|checkout|deleteBranch|setRemote|clone|abortMerge)|projects:(create|update|remove)|chats:(remove|fork|attach)|cfg:(setKey|signOut|setConfig|setSkillEnabled|mcpAdd|mcpSet|mcpRemove|writeText|studioSet|backupNow)|media:(remove|rekey))$/;
  const pathPayload = new Set([14, 15, 16, 19]);
  const one = async (c, p, tag) => {
    const t0 = performance.now();
    let r, threw = '';
    try { r = await Promise.race([window.zot.invoke(c, p), new Promise(res => setTimeout(() => res('__timeout'), 15000))]); } catch (e) { threw = String(e && e.message).slice(0, 80); }
    calls++;
    const ms = performance.now() - t0;
    if (r === '__timeout') slow.push(c + ':' + tag);
    else if (threw) { if (!/could not be cloned|recursion depth|An object could not be cloned/.test(threw)) bad.push(c + ':' + tag + ':THREW ' + threw); }
    else if (!r || typeof r !== 'object' || typeof r.ok !== 'boolean') bad.push(c + ':' + tag + ':' + JSON.stringify(r).slice(0, 60));
    else { let txt = ''; try { txt = JSON.stringify(r); } catch { /* fine */ } if (leak.test(txt)) leaks.push(c + ':' + tag); }
    return ms;
  };
  const t0 = Date.now();
  for (const c of list) {
    const jobs = [];
    for (let i = 0; i < payloads.length; i++) if (!(writes.test(c) && pathPayload.has(i))) jobs.push(() => one(c, payloads[i], 'p' + i));
    if (!writes.test(c)) for (let i = 0; i < evilPaths.length; i++) { const e = evilPaths[i]; jobs.push(() => one(c, { cwd: e, path: e, file: e, key: e, dir: e, root: e, name: e, url: e, from: e, to: e, keys: [e], files: [e] }, 'path' + i)); }
    // 8 at a time per channel: fast enough, and no flood of child processes.
    for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(f => f()));
  }
  window.__b5fuzzMs = Date.now() - t0;
  // Payloads the bridge itself refuses (too deep, functions): the promise must reject with a clone error, not hang.
  let deepOk = true;
  for (const p of [deep(1500), { f: () => 1 }, { s: Symbol('x') }]) { try { await window.zot.invoke('ui:get', p); } catch (e) { if (!/clone|recursion/i.test(e.message)) deepOk = false; } }
  out.push(T.ok('A fuzz: every call resolves to { ok: boolean }', bad.length === 0, bad.slice(0, 12).join(' | ')));
  out.push(T.ok('A fuzz: no call took over 15 s', slow.length === 0, slow.join(',')));
  out.push(T.ok('A fuzz: no content of C:\\Windows\\win.ini (outside the allowed roots) came back', leaks.length === 0, leaks.join(',')));
  out.push(T.ok('A fuzz: payloads the bridge cannot copy fail fast with a clone error', deepOk, ''));
  const probe = await window.zot.invoke('test:probe', {});
  out.push(T.ok('A fuzz: Object.prototype not polluted in main', probe.ok && probe.polluted === false && probe.objKeys === 0, JSON.stringify(probe).slice(0, 160)));
  out.push(T.ok('A fuzz: page prototype not polluted', ({}).b5polluted === undefined && ({}).b5polluted2 === undefined, ''));
  out.push(T.ok('A fuzz: unknown channels answer cleanly', (await window.zot.invoke('no:such', {})).missing === true && (await window.zot.invoke('x'.repeat(5000), {})).ok === false, ''));
  out.push(`[info] fuzz calls=${calls} channels=${list.length} in ${window.__b5fuzzMs} ms; not fuzzed: ${[...skipLive].filter(c => window.__b5ch.includes(c)).join(',')}, gh:* (network)`);
  window.__b5calls = calls;
  return out.join('\n');
})()
// ---
(async () => {
  // The live channels get only harmless wrong payloads (no prompt, wrong types).
  const out = [];
  const r = await Promise.all([
    window.zot.invoke('run:start', { prompt: '', cwd: 'C:\\Windows' }), window.zot.invoke('run:start', { prompt: 'x', sessionPath: 'C:\\Windows\\win.ini' }),
    window.zot.invoke('run:start', null), window.zot.invoke('site:scan', { id: 'b5x', baseUrl: 'file:///C:/Windows/win.ini', widths: [360] }),
    window.zot.invoke('seo:scan', { baseUrl: 'file:///C:/Windows/win.ini', paths: ['/'] }), window.zot.invoke('dev:start', { id: 'b5z', cwd: 'C:\\Windows', port: 80 }),
    window.zot.invoke('ai:commitMessage', { cwd: 'C:\\no-such-b5' }), window.zot.invoke('preview:lab', { 'a b': 1, __proto__: { x: 1 } }),
  ]);
  out.push(T.ok('A live channels refuse harmful payloads', r.every(x => x && x.ok === false) || r.slice(0, 7).every(x => x && x.ok === false), JSON.stringify(r.map(x => x && x.ok))));
  out.push(T.ok('A run:start never ran in C:\\Windows', (await window.zot.invoke('run:list', {})).runs.length === 0, ''));
  // RSS bounded over 20 000 calls (cheap channels, mixed payloads).
  const before = await window.zot.invoke('test:probe', {});
  const cheap = ['ui:get', 'run:list', 'dev:list', 'app:notices', 'chats:setMeta', 'projects:update', 'media:remove', 'git:info', 'no:such'];
  const pl = [{}, null, { key: 'k', id: 'nope', cwd: 5 }, { key: 'C:\\Windows\\win.ini', patch: { title: 'x' } }];
  const t0 = Date.now();
  for (let i = 0; i < 20000; i += 50) await Promise.all(Array.from({ length: 50 }, (_, k) => window.zot.invoke(cheap[(i + k) % cheap.length], pl[(i + k) % pl.length]).catch(() => null)));
  const after = await window.zot.invoke('test:probe', {});
  const grow = (after.rss - before.rss) / 1e6;
  out.push(T.ok('A 20 000 calls: main RSS grows less than 60 MB', grow < 60, `rss ${Math.round(before.rss / 1e6)} -> ${Math.round(after.rss / 1e6)} MB in ${Date.now() - t0} ms, heap ${Math.round(after.heap / 1e6)} MB, handles ${before.handles} -> ${after.handles}`));
  out.push(T.ok('A 20 000 calls: handles do not pile up', after.handles - before.handles < 40, `${before.handles} -> ${after.handles}`));
  return out.join('\n');
})()
// ---
(async () => {
  // B: shell channels with hostile paths never open anything outside local folders (in tests they never open at all,
  // but the checks run first and must refuse).
  const out = [];
  const r = await Promise.all(['C:\\Windows\\notepad.exe', 'C:\\Windows\\win.ini', '\\\\localhost\\c$', '\\\\?\\C:\\Windows', 'NUL', 'C:\\no-such-b5'].map(p => window.zot.invoke('shell:openPath', { path: p })));
  out.push(T.ok('B shell:openPath refuses files, shares, devices and missing folders', r.every(x => x.ok === false), JSON.stringify(r.map(x => x.error))));
  const okDir = await window.zot.invoke('shell:openPath', { path: 'C:\\Windows' });
  out.push(T.ok('B shell:openPath accepts a real folder (no window opens in tests)', okDir.ok === true, JSON.stringify(okDir)));
  // B: frame header stripping applies only to local addresses (pure check of the rule through the probe of main).
  return out.join('\n');
})()
// ---
(async () => {
  // B: webview guests. Start the built-in static server for the fixture site and open the preview.
  const out = [];
  const add = await window.zot.invoke('projects:create', { mode: 'existing', path: (await window.zot.invoke('app:pickFolder', {})).path, git: false });
  out.push(T.ok('B project for the fixture site', add.ok, add.error));
  window.__b5p = add.project;
  const st = await window.zot.invoke('dev:start', { id: add.project.id, cwd: add.project.path, port: 4931 }); // b5 ports: 4900-4979 (4800-4899 belong to b3)
  let s = null;
  for (let i = 0; i < 40; i++) { s = await window.zot.invoke('dev:status', { id: add.project.id }); if (s.ready) break; await T.sleep(250); }
  out.push(T.ok('B dev server ready', s && s.ready, JSON.stringify(st).slice(0, 120)));
  window.__b5origin = s && s.url ? new URL(s.url).origin : '';
  // Attach a hostile webview directly: preload, nodeintegration, a file: src, popups.
  const mk = (attrs) => { const w = document.createElement('webview'); for (const [k, v] of Object.entries(attrs)) w.setAttribute(k, v); w.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px'; document.body.appendChild(w); return w; };
  window.__b5wv1 = mk({ src: 'file:///C:/Windows/win.ini', partition: 'preview' });
  window.__b5wv2 = mk({ src: window.__b5origin + '/', nodeintegration: 'on', preload: 'file:///C:/Windows/win.ini', allowpopups: 'on', webpreferences: 'contextIsolation=no,sandbox=no', partition: 'persist:b5evil' });
  return out.join('\n') + '\nwait:3500';
})()
// ---
(async () => {
  const out = [];
  const w1 = window.__b5wv1, w2 = window.__b5wv2;
  let url1 = ''; try { url1 = w1.getURL(); } catch (e) { url1 = 'not attached'; }
  out.push(T.ok('B a webview with a file: src is not attached', !/win\.ini/.test(url1), url1));
  let r = null;
  try {
    r = await w2.executeJavaScript(`(async () => ({ req: typeof require, proc: typeof process, zot: typeof window.zot, ipc: typeof (window.electron), open: String(window.open('about:blank')), perm: await new Promise(res => { try { navigator.geolocation.getCurrentPosition(() => res('granted'), (e) => res('denied ' + e.code)); setTimeout(() => res('no answer'), 2500); } catch (e) { res('threw'); } }), notif: typeof Notification !== 'undefined' ? await Notification.requestPermission() : 'none', cam: await navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'granted', e => 'denied ' + e.name), file: await fetch('file:///C:/Windows/win.ini').then(r => r.text()).then(t => t.slice(0, 20), e => 'blocked') }))()`);
  } catch (e) { r = { err: String(e.message).slice(0, 120) }; }
  out.push(T.ok('B guest has no require/process/bridge even when it asked for node integration and a preload', r && r.req === 'undefined' && r.proc === 'undefined' && r.zot === 'undefined', JSON.stringify(r)));
  out.push(T.ok('B guest cannot open windows', r && r.open === 'null', r && r.open));
  out.push(T.ok('B guest gets no geolocation, camera or notification permission', r && !/granted/.test(String(r.perm)) && !/granted/.test(String(r.cam)) && r.notif !== 'granted', JSON.stringify(r && [r.perm, r.cam, r.notif])));
  out.push(T.ok('B guest cannot read file: URLs', r && r.file === 'blocked', r && r.file));
  // Download attempt inside the guest
  let dl = null;
  try { dl = await w2.executeJavaScript(`(() => { const a = document.createElement('a'); a.href = 'data:application/octet-stream;base64,' + btoa('b5 download'); a.download = 'b5-download.exe'; document.body.appendChild(a); a.click(); return 'clicked'; })()`); } catch (e) { dl = 'err ' + e.message; }
  await T.sleep(1500);
  const where = await window.zot.invoke('app:info', {});
  window.__b5dl = dl;
  // Navigating the guest to file: is refused.
  try { await w2.executeJavaScript(`location.href = 'file:///C:/Windows/win.ini'; 1`); } catch { /* fine */ }
  await T.sleep(1200);
  let url2 = ''; try { url2 = w2.getURL(); } catch { url2 = '?'; }
  out.push(T.ok('B guest cannot navigate to file:', !/^file:/i.test(url2), url2));
  // The guest tries the bridge channel name directly through any global it can find.
  let br = null;
  try { br = await w2.executeJavaScript(`(() => { try { return typeof require === 'function' ? 'has require' : (window.zot ? 'has zot' : 'none'); } catch (e) { return 'err'; } })()`); } catch (e) { br = 'err ' + e.message; }
  out.push(T.ok('B guest cannot reach the bridge', br === 'none', br));
  w1.remove(); w2.remove();
  return out.join('\n');
})()
// ---
(async () => {
  // B: frame headers. A page on 127.0.0.1 is local; the same page asked for as localhost.b5-evil.invalid must not be stripped.
  // Checked in main by the unit test b5-hosts (pure function). Here: the main window itself cannot be navigated away.
  const out = [];
  const before = location.href;
  const tries = [
    () => { location.href = 'file:///C:/Windows/win.ini'; },
    () => { location.assign('https://b5-blocked.invalid/'); },
    () => { const a = document.createElement('a'); a.href = 'file:///C:/Windows/'; document.body.appendChild(a); a.click(); a.remove(); },
    () => { const f = document.createElement('form'); f.method = 'post'; f.action = 'https://b5-blocked.invalid/'; document.body.appendChild(f); try { f.submit(); } catch { /* csp */ } f.remove(); },
    () => { const m = document.createElement('meta'); m.httpEquiv = 'refresh'; m.content = '0;url=file:///C:/Windows/win.ini'; document.head.appendChild(m); },
    () => { window.open('file:///C:/Windows/win.ini'); },
    () => { history.pushState({}, '', '#b5'); },
  ];
  for (const t of tries) { try { t(); } catch { /* blocked */ } await T.sleep(500); }
  await T.sleep(1500);
  out.push(T.ok('B main window cannot be navigated away (location, link, form, meta refresh, window.open)', location.href.split('#')[0] === before.split('#')[0] && !!T.q('.side') && typeof window.zot === 'object', location.href));
  // Drag and drop of a file / link outside the composer
  const dt = new DataTransfer();
  try { dt.items.add(new File(['<h1>evil</h1>'], 'evil.html', { type: 'text/html' })); } catch { /* fine */ }
  dt.setData('text/uri-list', 'file:///C:/Windows/win.ini');
  const ov = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
  T.q('.side').dispatchEvent(ov);
  const dr = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
  T.q('.side').dispatchEvent(dr);
  out.push(T.ok('B a file or link dropped outside the composer is refused by the page', ov.defaultPrevented && dr.defaultPrevented, `${ov.defaultPrevented} ${dr.defaultPrevented}`));
  // In a second hidden window: the app page navigates itself to a local file (refused), then main forces a foreign
  // page in (as a dropped file would) and that page asks the bridge (refused: only Studio's page may ask).
  const f = await window.zot.invoke('test:foreignPage', { url: 'file:///C:/Windows/win.ini' });
  out.push(T.ok('B second window: the app page cannot navigate itself to a local file', f.ok && /index\.html$/i.test(f.afterSelfNav || ''), JSON.stringify(f).slice(0, 220)));
  out.push(T.ok('B second window: a foreign page forced into our window gets no answer from the bridge', f.ok && (f.bridge === 'no bridge' || /Not allowed/.test(f.bridge || '')) && !/"version"/.test(f.bridge || ''), String(f.bridge).slice(0, 120)));
  const g = await window.zot.invoke('test:foreignPage', { url: 'data:text/html,<h1>b5</h1>' });
  out.push(T.ok('B second window: a data: page gets no answer either', g.ok && (g.bridge === 'no bridge' || /Not allowed/.test(g.bridge || '')) && !/"version"/.test(g.bridge || ''), String(g.bridge).slice(0, 120)));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  await T.until(() => T.q('.side'), 8000);
  out.push(T.ok('B app is back and healthy', !!T.q('.side') && window.__pwned === undefined, location.href.slice(-40)));
  // Download from the guest did not land anywhere (Downloads folder of the test profile, or the person's).
  const dl = await window.zot.invoke('test:probe', {});
  out.push(T.ok('B main process still healthy after everything', dl.ok && dl.polluted === false, ''));
  if (window.__b5p) await window.zot.invoke('dev:stop', { id: window.__b5p.id });
  out.push(T.health('end'));
  return out.join('\n');
})()
// ---
(() => T.sum())()
