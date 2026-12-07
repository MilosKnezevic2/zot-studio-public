// b3 A1: the dev server pill and its popover against real projects (Vite, Next.js, Astro, static, concurrently, monorepo,
// no node_modules). Everything is done by clicking and typing in the UI; the backend is only asked to verify.
// Run: tools\tests\b3-bg.bat b3-a1-dev      Ports 4840-4852. "Another program" (node hold.cjs) holds 4850 and 4851.
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false); // the automatic site check would load every page while we test the server
  return B.step('boot', async () => {
    B.ok('the QR decoder is loaded', typeof window.jsQR === 'function');
    B.ok('no dev pill without a project', !B.pill(), (T.q('.sbar') || {}).textContent);
  });
})()
// ---
(async () => B.step('detect', async () => {
  // name, port, framework label, command shown, title of the page it serves
  window.__types = [
    ['vite-react', 4840, 'Vite', 'npm run dev', 'B3 Vite React', 'vite', 5173],
    ['next-app', 4841, 'Next.js', 'npm run dev', 'B3 Next', 'next', 3000],
    ['astro-site', 4842, 'Astro', 'npm run dev', 'B3 Astro', 'astro', 4321],
    ['static30', 4843, 'Static site', 'Built-in static server', 'Static home', 'static', 8080],
    ['compound', 4844, '', 'npm run dev', 'B3 compound', 'unknown', 3000],
    ['mono-a', 4845, '', 'npm run dev', 'mono-a', 'unknown', 3000],
    ['mono-b', 4846, '', 'npm run dev', 'mono-b', 'unknown', 3000],
  ];
  window.__p = {};
  for (const [name, port, , cmd, , fw, defPort] of window.__types) {
    const p = await B.project(name, port);
    window.__p[name] = p;
    const d = p.detectedAtCreate;
    B.ok(`${name}: seen as a web project when it is added`, !!d && d.cmd === cmd && d.framework === fw && d.port === defPort, d);
  }
  window.__p.nomodules = await B.project('nomodules', 4847);
  await T.sleep(400);
  B.ok('all eight projects are in the sidebar', T.qa('.phead').length >= 8, T.qa('.phead').length);
}))()
// ---
(async () => B.step('popover per type', async () => {
  for (const [name, port, label, cmd] of window.__types) {
    const p = window.__p[name];
    await B.popFor(p);
    await T.until(() => (B.cmdIn() ? B.cmdIn().value : (T.q('.devp .devp-cmd') || {}).textContent), 4000);
    B.ok(`${name}: pill offers to start`, B.pillText() === 'Start dev server', B.pillText());
    B.ok(`${name}: popover says stopped`, B.head() === 'Dev server stopped', B.head());
    B.ok(`${name}: framework shown as "${label}"`, B.fw() === label, B.fw());
    const shown = B.cmdIn() ? B.cmdIn().value : (T.q('.devp .devp-cmd') || {}).textContent;
    B.ok(`${name}: command shown is "${cmd}"`, shown === cmd, shown);
    B.ok(`${name}: port field has the saved port`, B.portIn().value === String(port), B.portIn().value);
    const hint = (T.q('.devp .devp-row .pvx-hint') || {}).textContent || '';
    if (name === 'static30') B.ok('static: explains that no command is needed', /serves the files itself/.test(hint) && !B.cmdIn(), hint);
    else if (/^mono/.test(name)) B.ok(`${name}: says the app was found in apps/web`, /Found in apps\/web\/package\.json/.test(hint) && /node server\.js/.test(hint), hint);
    else B.ok(`${name}: shows what the script runs`, /Found in package\.json: npm run dev runs /.test(hint), hint);
    B.ok(`${name}: Start button names the port`, !!B.startBtn() && B.startBtn().textContent.trim() === 'Start on :' + port && !B.startBtn().disabled, (B.startBtn() || {}).textContent);
    B.ok(`${name}: log says not running`, B.logText() === 'Not running.', B.logText().slice(0, 80));
    B.ok(`${name}: popover fits in the window`, T.onScreen('.devp'), JSON.stringify(T.q('.devp').getBoundingClientRect()));
  }
  await B.closePop();
}))()
// ---
(async () => {
 window.__cycle = async (name) => {
  const [, port, , , title] = window.__types.find(t => t[0] === name);
  const p = window.__p[name];
  await B.popFor(p);
  T.click(B.startBtn());
  const st = await B.waitReady(p.id, 45000);
  B.ok(`${name}: becomes ready after Start`, !!st, st || await B.status(p.id));
  if (!st) { await B.inv('dev:stop', { id: p.id }); return; }
  B.ok(`${name}: runs on the port that was asked for`, st.port === port && st.url === 'http://localhost:' + port, st.url);
  await T.until(() => B.pillText() === 'localhost:' + port, 5000);
  B.ok(`${name}: pill shows the address with a green dot`, B.pillText() === 'localhost:' + port && !!T.q('.devdot.on', B.pill()), B.pillText());
  B.ok(`${name}: popover says running`, B.head() === 'Dev server running', B.head());
  const link = T.q('.devp .devp-urls .url-v');
  B.ok(`${name}: address row`, !!link && link.textContent === 'http://localhost:' + port + '/', link && link.textContent);
  B.ok(`${name}: Stop and Restart offered`, !!B.stopBtn() && !!B.restartBtn() && !B.startBtn(), T.qa('.devp .devp-actions .btn').map(b => b.textContent).join('|'));
  const got = await B.title(port);
  B.ok(`${name}: the real page is served ("${title}")`, got === title, got);
  const mine = await B.listening(port);
  B.ok(`${name}: the port is listed as a Studio server`, !!mine && mine.mine === true, mine);
  await T.until(() => /\S/.test(B.logText()) && B.logText() !== 'No output yet.', 4000);
  B.ok(`${name}: output shown without colour codes`, B.logText().length > 10 && !/\u001b|\[\d+m/.test(B.logText()), B.logText().slice(0, 200));
  const saved = await B.fresh(p.id);
  B.ok(`${name}: port remembered in the project`, saved.dev.port === port, saved.dev);
  T.click(B.stopBtn());
  const off = await B.waitStopped(p.id, 15000);
  B.ok(`${name}: stops`, !!off, off || await B.status(p.id));
  await T.until(() => B.pillText() === 'Start dev server', 5000);
  B.ok(`${name}: pill back to "Start dev server", dot off`, B.pillText() === 'Start dev server' && !!T.q('.devdot', B.pill()) && !T.q('.devdot.on', B.pill()), B.pillText());
  // Start comes back once the stop has fully finished (a moment after the status says stopped). Meanwhile, and after,
  // the popover must never claim that the project's own old server is "another program".
  let claimed = '';
  const back = await T.until(() => { if (/is used by/.test(B.warns())) claimed = B.warns(); return B.startBtn() && !B.startBtn().disabled ? 1 : 0; }, 4000);
  B.ok(`${name}: no "port is used" warning about its own server right after Stop`, !claimed && !/is used by/.test(B.warns()) && back === 1, [claimed || B.warns(), !!B.startBtn() && B.startBtn().disabled]);
  let gone = null;
  for (let i = 0; i < 20 && (gone = await B.listening(port)); i++) await T.sleep(250);
  B.ok(`${name}: port is free after Stop`, !gone, gone);
  B.ok(`${name}: log kept and ends with the stop note`, /\[studio\] Server stopped\.\s*$/.test(B.logText()), B.logText().slice(-120));
  await T.sleep(700);
  B.ok(`${name}: no error shown after a normal stop`, !B.warns(), B.warns());
 };
 return B.step('start + stop: vite, static', async () => { for (const name of ['vite-react', 'static30']) await window.__cycle(name); });
})()
// ---
(async () => B.step('start + stop: next', async () => { await window.__cycle('next-app'); }))()
// ---
(async () => B.step('start + stop: astro, compound', async () => { for (const n of ['astro-site', 'compound']) await window.__cycle(n); }))()
// ---
(async () => B.step('start + stop: monorepos', async () => { for (const n of ['mono-a', 'mono-b']) await window.__cycle(n); }))()
// ---
(async () => B.step('no node_modules', async () => {
  const p = window.__p.nomodules;
  await B.popFor(p);
  await T.until(() => B.pillText() === 'Install dependencies', 4000);
  B.ok('pill says "Install dependencies"', B.pillText() === 'Install dependencies', B.pillText());
  const box = T.q('.devp .pvx-install');
  B.ok('popover explains what to do, with the right command', !!box && /Dependencies are not installed/.test(box.textContent) && /npm install/.test(box.textContent), box && box.textContent);
  B.ok('offers a terminal and a re-check', !!B.btn('Open a terminal here', box) && !!B.btn('Check again', box));
  const start = B.startBtn();
  B.ok('start is still possible, but not the main action', !!start && /^Start anyway on :4847$/.test(start.textContent.trim()) && !start.classList.contains('primary'), start && start.textContent);
  T.click(start);
  await T.until(() => /Dependencies are not installed\. Run npm install first\./.test(B.warns()), 25000);
  B.ok('starting anyway ends with a plain message', /Dependencies are not installed\. Run npm install first\./.test(B.warns()), B.warns());
  const st = await B.status(p.id);
  B.ok('nothing is left running', st.running === false && !(await B.listening(4847)), st);
  B.ok('the output of the failed start is kept', /vite/i.test(B.logText()), B.logText().slice(-300));
  B.ok('pill still says "Install dependencies"', B.pillText() === 'Install dependencies', B.pillText());
  T.click(B.btn('Check again', T.q('.devp .pvx-install'))); await T.sleep(600);
  B.ok('"Check again" keeps the notice while node_modules is missing', !!T.q('.devp .pvx-install'));
  await B.closePop();
}))()
// ---
(async () => B.step('port field', async () => {
  const p = window.__p.static30;
  await B.popFor(p);
  const state = () => ({ v: B.portIn().value, bad: B.portIn().classList.contains('bad'), warn: B.warns(), dis: B.startBtn().disabled, txt: B.startBtn().textContent.trim() });
  const RANGE = /The port must be a number from 1024 to 65535\./;
  for (const v of ['80', '0', '1', '1023', '65536', '70000', '99999']) {
    await B.typePort(v);
    const s = state();
    B.ok(`port ${v} is refused`, s.dis && s.bad && RANGE.test(s.warn), s);
  }
  for (const v of ['1024', '4843', '65535']) {
    await B.typePort(v);
    const s = state();
    B.ok(`port ${v} is accepted`, !s.dis && !s.bad && !RANGE.test(s.warn) && s.txt === 'Start on :' + v, s);
  }
  for (const [typed, kept] of [['abc', ''], ['48x43', '4843'], ['4843.5', '48435'], ['-4843', '4843'], [' 4843 ', '4843'], ['1e4', '14'], ['484399', '48439']]) {
    await B.typePort(typed);
    const s = state();
    B.ok(`typing "${typed}" keeps only digits ("${kept}")`, s.v === kept, s.v);
    if (!kept) B.ok('an empty port cannot be started', s.dis && s.txt === 'Start on :…', s);
    if (kept === '14') B.ok('what is left of "1e4" is refused as too low', s.dis && RANGE.test(s.warn), s);
  }
  // Even if the button were not disabled, the backend refuses the same values.
  const r = await Promise.all([80, 1023, 65536, 'abc', '', null, 4843.5].map(port => B.inv('dev:start', { id: 'b3-x', cwd: p.path, port })));
  B.ok('the backend refuses the same ports', r.every(x => x.ok === false && /1024 and 65535/.test(x.error)), r.map(x => x.error));
  await B.typePort('4843');
}))()
// ---
(async () => B.step('busy port', async () => {
  // node hold.cjs (started by b3-a1-dev.env.bat) listens on 4850 and 4851.
  const p = window.__p.static30;
  await B.popFor(p);
  const held = await T.until(async () => null, 10) || await (async () => { for (let i = 0; i < 40; i++) { const l = await B.listening(4850); if (l) return l; await T.sleep(250); } return null; })();
  B.ok('the other program is really listening on 4850', !!held && held.mine === false && /node/i.test(held.name), held);
  if (!held) return;
  await B.typePort('4850');
  await T.until(() => /Port 4850 is used by/.test(B.warns()), 9000);
  const w = B.warns();
  B.ok('the warning names the program and its pid', new RegExp('Port 4850 is used by node\\.exe \\(pid ' + held.pid + '\\)\\. Pick another port or stop that program\\.').test(w), w);
  B.ok('Start is disabled on a busy port', B.startBtn().disabled && B.portIn().classList.contains('bad'));
  const chips = B.chips();
  B.ok('free ports are suggested', chips.length >= 2 && chips.length <= 4, chips);
  B.ok('the first suggestion is the next free port (4851 is taken too)', chips[0] === 4852, chips);
  const busy = (await B.inv('dev:ports', { fresh: true })).ports.map(x => x.port);
  B.ok('no suggested port is in use', chips.every(c => !busy.includes(c)), { chips, busy: busy.filter(b => chips.includes(b)) });
  B.ok('no suggestion below 1024 or equal to the typed port', chips.every(c => c >= 1024 && c <= 65535 && c !== 4850), chips);
  B.ok('the list of ports in use names the other program', T.qa('.devp .ports .port-row').some(r => /:4850/.test(r.textContent) && /node/i.test(r.textContent) && !/Studio/.test(r.textContent)), T.qa('.devp .ports .port-row').map(r => r.textContent).filter(t => /48\d\d/.test(t)));
  const chip = T.qa('.devp .chip-s').find(c => c.textContent === '4852');
  T.click(chip); await T.sleep(150);
  B.ok('clicking a suggestion fills the field and clears the warning', B.portIn().value === '4852' && !/is used by/.test(B.warns()) && !B.startBtn().disabled, B.warns());
  T.click(B.startBtn());
  const st = await B.waitReady(p.id, 10000);
  B.ok('the suggested port really works', !!st && st.port === 4852 && (await B.title(4852)) === 'Static home', st);
  // The backend path (what happens when the list has not noticed yet): refused, owner named, free port offered.
  const r = await B.inv('dev:start', { id: 'b3-y', cwd: window.__p.compound.path, port: 4850 });
  B.ok('the backend refuses the busy port and names the owner', r.ok === false && r.busyBy && r.busyBy.pid === held.pid && /node/i.test(r.busyBy.name) && r.error.includes('pid ' + held.pid), r);
  B.ok('the backend suggestion skips every taken port', r.suggestion === 4853, r.suggestion); // 4851 held, 4852 is our static server
  // Our own running server on the typed port of ANOTHER project.
  await B.popFor(window.__p.compound);
  await B.typePort('4852');
  await T.until(() => /Port 4852 is used by/.test(B.warns()), 9000);
  B.ok('a port held by another Studio project says so', /another Studio dev server/.test(B.warns()) && B.startBtn().disabled, B.warns());
  await B.typePort('4844');
  await B.popFor(p);
  B.ok('the running project does not warn about its own port', !/is used by/.test(B.warns()) && B.portIn().value === '4852', B.warns());
  T.click(B.stopBtn());
  await B.waitStopped(p.id);
  await B.typePort('4843'); await B.closePop();
  await B.inv('projects:update', { id: p.id, patch: { dev: { port: 4843 } } });
}))()
// ---
(async () => B.step('phone toggle + QR', async () => {
  const p = window.__p['vite-react'];
  await B.popFor(p);
  const ip = (await B.inv('dev:lanIp')).ip;
  B.ok('LAN address is a private IPv4 of this computer', /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(ip) && ip.split('.').every(n => +n <= 255), ip || 'none found');
  const tog = B.lanToggle();
  B.ok('the toggle is off for this project', tog.getAttribute('aria-pressed') === 'false' && !tog.classList.contains('on'));
  B.ok('the toggle tells which address phones will use', tog.textContent.includes('at ' + ip), tog.textContent);
  T.click(tog); await T.sleep(100);
  B.ok('the toggle switches on', B.lanToggle().getAttribute('aria-pressed') === 'true' && B.lanToggle().classList.contains('on'));
  B.ok('the hint mentions the network host', /adds the port and the network host/.test((T.q('.devp .devp-row .pvx-hint') || {}).textContent || ''));
  T.click(B.startBtn());
  const st = await B.waitReady(p.id, 30000);
  B.ok('starts with the phone option', !!st && st.lan === true, st);
  if (!st) return;
  const want = 'http://' + ip + ':4840/';
  B.ok('status carries the phone address', st.lanUrl === 'http://' + ip + ':4840', st.lanUrl);
  const shown = await T.until(() => (T.q('.devp .lan .lan-url') || {}).textContent, 5000);
  B.ok('the phone address is shown', shown === want, shown);
  const img = await T.until(() => T.q('.devp .lan img.qr'), 5000);
  B.ok('a QR code image is rendered', !!img && /^data:image\/png;base64,/.test(img.src) && img.naturalWidth >= 150, img && img.src.slice(0, 40));
  const decoded = await B.qr(img);
  B.ok('the QR code decodes to exactly that address', decoded === want, decoded);
  B.ok('the QR code has a text alternative', !!img && img.alt === 'QR code for ' + want, img && img.alt);
  await T.until(() => /·/.test(B.pillText()), 4000);
  B.ok('the pill shows both addresses', B.pillText().replace(/\s+/g, '') === 'localhost:4840·' + ip, B.pillText());
  const title = await B.inv('site:scan', { id: 'b3-lan', baseUrl: 'http://' + ip + ':4840', widths: [800], maxPages: 1 });
  B.ok('the page really answers on the phone address', title.ok && title.pages[0] && title.pages[0].title === 'B3 Vite React', title.error || title.failed);
  B.ok('the command got the host flag', /--host 0\.0\.0\.0/.test(st.cmd), st.cmd);
  T.click(B.btn('Copy link', T.q('.devp .lan'))); await T.sleep(100);
  B.ok('"Copy link" copies the phone address', window.__clip === want, window.__clip);
  B.ok('lan choice remembered in the project', (await B.fresh(p.id)).dev.lan === true, (await B.fresh(p.id)).dev);
  window.__shotLan = true;
}))()
// ---
(async () => (window.__shotLan ? B.shot('b3-a1-popover-lan') : 'INFO no popover screenshot'))()
// ---
(async () => B.step('restart with new settings', async () => {
  const p = window.__p['vite-react'];
  if (!(await B.status(p.id)).running) { B.ok('vite still running for the restart test', false); return; }
  if (!T.q('.devp')) await B.popFor(p);
  B.ok('Restart is plain while nothing changed', B.restartBtn().textContent.trim() === 'Restart', B.restartBtn().textContent);
  T.click(B.lanToggle()); await T.sleep(80);
  await B.typePort('4848');
  B.ok('Restart announces new settings', B.restartBtn().textContent.trim() === 'Restart with new settings' && !B.restartBtn().disabled, B.restartBtn().textContent);
  const pid0 = (await B.status(p.id)).pid;
  T.click(B.restartBtn());
  const st = await B.waitStatus(p.id, s => s.ready && s.port === 4848, 40000);
  B.ok('restarted on the new port', !!st && st.pid !== pid0, st || await B.status(p.id));
  if (!st) return;
  B.ok('the phone option is off again', st.lan === false && st.lanUrl === '' && !/--host/.test(st.cmd), st.cmd);
  await T.until(() => B.pillText() === 'localhost:4848', 5000);
  B.ok('pill shows the new port only', B.pillText() === 'localhost:4848', B.pillText());
  B.ok('no QR code any more, a hint instead', !T.q('.devp .lan') && /Turn on "Open on my phone" and restart/.test((T.q('.devp .devp-urls') || {}).textContent || ''), (T.q('.devp .devp-urls') || {}).textContent);
  let old = null;
  for (let i = 0; i < 20 && (old = await B.listening(4840)); i++) await T.sleep(250);
  B.ok('the old port is free', !old, old);
  B.ok('the page is served on the new port', (await B.title(4848)) === 'B3 Vite React');
  const saved = (await B.fresh(p.id)).dev;
  B.ok('new port and lan choice remembered', saved.port === 4848 && saved.lan === false, saved);
  // Restart onto a busy port is not offered.
  await B.typePort('4850');
  await T.until(() => /Port 4850 is used by/.test(B.warns()), 9000);
  B.ok('Restart is disabled for a busy port', B.restartBtn().disabled && !B.stopBtn().disabled, B.warns());
  await B.typePort('4848');
  T.click(B.stopBtn());
  B.ok('stops after the restart', !!(await B.waitStopped(p.id)));
  await B.inv('projects:update', { id: p.id, patch: { dev: { port: 4840 } } });
  await B.closePop();
}))()
// ---
(async () => {
  await B.stopAll();
  return B.step('end', async () => {
    const l = await B.inv('dev:list');
    B.ok('no server left running', !(l.servers || []).some(s => s.running), (l.servers || []).filter(s => s.running));
    const ports = (await B.inv('dev:ports', { fresh: true })).ports.filter(x => x.port >= 4840 && x.port <= 4849);
    B.ok('ports 4840-4849 are all free', ports.length === 0, ports);
  }).then(s => s + '\n' + T.sum());
})()
