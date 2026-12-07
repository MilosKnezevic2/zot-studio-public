// b1: chats through the real window: first message, titles, rename, pin, unread, delete, chats made outside Studio, broken and huge session files.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  const out = [T.ok('test data is isolated', safe, T.info.userData)];
  if (!safe) return out.join('\n');
  window.__A = await T.mkproj(T.work, 'Alpha'); window.__B = await T.mkproj(T.extra + '\\beta', 'Beta');
  out.push(T.ok('two projects ready', !!window.__A && !!window.__B && !!(await T.until(() => T.pgroup('Alpha') && T.pgroup('Beta'), 6000))));
  out.push(T.ok('both project groups stay open in the sidebar', await T.openGroup('Alpha') && await T.openGroup('Beta')));
  window.__argv = async () => { const r = await T.fs({ op: 'lines', path: T.info.zotHome + '\\fake-argv.jsonl', last: 400 }); return r.ok ? r.last.map(l => JSON.parse(l)).filter(x => !/^\[b1fs\]/.test(x.prompt)) : []; };
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // FIRST MESSAGE: exactly one zot session and one sidebar row, even with a double click and Enter at once.
  const out = [];
  await T.newChat('Alpha');
  T.type(T.q('.composer textarea'), 'first message [stream:1500:one]'); await T.sleep(80);
  const btn = T.q('.composer .send');
  btn.click(); btn.click(); T.key('Enter', {}, T.q('.composer textarea')); btn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await T.until(() => T.running(), 4000);
  await T.sleep(500);
  const runs = (await T.inv('run:list')).runs;
  out.push(T.ok('double click + Enter starts exactly one run', runs.length === 1, T.j(runs.map(r => r.prompt))));
  out.push(T.ok('one user bubble', T.qa('.umsg').length === 1, T.qa('.umsg').length));
  out.push(T.ok('one sidebar row while the first answer is coming', T.rows('Alpha') === 1 && !!T.node('first message', T.pgroup('Alpha')), T.rows('Alpha')));
  out.push(T.ok('the row shows it is working', !!T.pgroup('Alpha').querySelector('.node .spin')));
  out.push(T.ok('composer was emptied', T.q('.composer textarea').value === ''));
  await T.idle(); await T.sleep(900);
  out.push(T.ok('answer shown once', T.qa('.amsg').length === 1 && /one-5/.test(T.threadText()) && !T.q('.err-card'), T.threadText().slice(0, 200)));
  out.push(T.ok('exactly one session file', (await T.sess()).length === 1, T.j(await T.sess())));
  out.push(T.ok('zot was started exactly once', (await window.__argv()).length === 1, (await window.__argv()).length));
  await T.until(() => T.rows('Alpha') === 1 && !T.pgroup('Alpha').querySelector('.node .spin'), 5000);
  out.push(T.ok('still exactly one sidebar row after it finished', T.rows('Alpha') === 1 && (T.pgroup('Alpha').querySelector('.pcount') || {}).textContent === '1', T.rows('Alpha')));
  const key0 = (await T.chats())[0].key;
  // follow-ups go to the same file
  const size0 = (await T.fs({ op: 'stat', path: key0 })).size;
  out.push(T.ok('follow-up answered', await T.ask('second message', /Fake answer to: second message/)));
  out.push(T.ok('third answered', await T.ask('third message [tools]', /Fake answer to: third message/)));
  const l = await T.inv('chats:load', { key: key0 });
  out.push(T.ok('follow-ups were appended to the same session file', (await T.sess()).length === 1 && (await T.fs({ op: 'stat', path: key0 })).size > size0 && l.messages.filter(m => m.role === 'user' && m.blocks[0] && m.blocks[0].type === 'text').length === 3, l.messages.length));
  out.push(T.ok('zot got --session with that file for the follow-ups', (await window.__argv()).slice(1).every(a => a.args.includes('--session') && a.args[a.args.indexOf('--session') + 1] === key0), T.j((await window.__argv()).map(a => a.args.slice(0, 5)))));
  out.push(T.ok('still one row, three questions on screen', T.rows('Alpha') === 1 && T.qa('.umsg').length === 3, T.qa('.umsg').length));
  out.push(await T.stateOk('after the first chat'));
  out.push(T.health('first chat'));
  window.__first = key0;
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // TITLES from the first message.
  const out = [];
  const cases = {
    long: 'This is a very long first message that goes on and on about a ticket '.repeat(40),
    multi: 'Line one of the ticket\n\n\tsecond line\r\nthird line',
    emoji: '😀🚀👩‍👩‍👧‍👦🇨🇭'.repeat(30),
    markdown: '# Heading **bold** `code` [link](https://example.com) > quote | a | b |',
    html: '<img src=x onerror="window.__pwned=2"><script>window.__pwned=3</script><b>bold</b> <style>.side{display:none}</style>',
  };
  window.__titles = {};
  for (const [k, text] of Object.entries(cases)) {
    await T.newChat('Beta');
    await T.send(text);
    await T.until(() => T.qa('.amsg').some(a => /Fake answer to:/.test(a.textContent)) && !T.running(), 15000);
    const cur = await T.until(() => T.q('.side .node.on .node-t'), 4000);
    const crumb = T.q('.hc-cur');
    const title = cur ? cur.textContent : '';
    window.__titles[k] = title;
    out.push(T.ok(`title from a ${k} first message: one line, cut, readable`, !!cur && title.length > 0 && Array.from(title).length <= 73 && !/[\r\n\t]/.test(title) && !T.lone(title), T.j(title)));
    out.push(T.ok(`${k}: shown as text, never as html`, cur && cur.children.length === 0 && !cur.querySelector('img,script,b,style') && crumb && crumb.children.length === 0 && window.__pwned === undefined, cur && cur.innerHTML.slice(0, 120)));
    out.push(T.ok(`${k}: row and header stay inside the window`, cur && cur.getBoundingClientRect().right <= T.q('.side').getBoundingClientRect().right && cur.closest('.node').getBoundingClientRect().height < 44 && crumb.getBoundingClientRect().right <= innerWidth && T.noHScroll(), T.over()));
  }
  out.push(T.ok('multi-line becomes one line', window.__titles.multi === 'Line one of the ticket second line third line', window.__titles.multi));
  out.push(T.ok('markdown stays plain text', window.__titles.markdown.startsWith('# Heading **bold** `code` [link](https://example.com)'), window.__titles.markdown));
  out.push(T.ok('html stays plain text and the sidebar is still there', window.__titles.html.startsWith('<img src=x onerror=') && T.onScreen('.side') && getComputedStyle(T.q('.side')).display !== 'none'));
  await T.sleep(900);
  const chats = (await T.chats()).filter(c => c.projectId === window.__B.id);
  out.push(T.ok('five chats, five sessions, five rows', chats.length === 5 && T.rows('Beta') === 5 && (await T.sess()).length === 6, `${chats.length}/${T.rows('Beta')}/${(await T.sess()).length}`));
  out.push(T.ok('titles on disk are the same as on screen (no change after the list reloads)', Object.values(window.__titles).every(t => chats.some(c => c.title === t)), T.j(chats.map(c => c.title), 600)));
  out.push(T.ok('no title has a broken character', chats.every(c => !T.lone(c.title))));
  out.push(await T.stateOk('after titles'));
  out.push(T.health('titles'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // RENAME, PIN.
  const out = [];
  const g = () => T.pgroup('Beta');
  const row = () => T.node(window.__titles.multi.slice(0, 20), g()) || T.node('Renamed', g());
  out.push(T.ok('rename from the chat menu', await T.menu(row(), 'Rename')));
  let inp = await T.until(() => T.q('.node input.input'), 3000);
  out.push(T.ok('the old title is in the field, selected', !!inp && inp.value === window.__titles.multi && document.activeElement === inp, inp && inp.value));
  T.type(inp, '  Renamed   <i>chat</i> Šećer 😀  '); await T.sleep(60); T.key('Enter', {}, inp);
  const r1 = await T.until(() => T.node('Renamed <i>chat</i> Šećer 😀', g()), 5000);
  out.push(T.ok('new title shown, trimmed, as text', !!r1 && r1.querySelector('.node-t').children.length === 0, T.qa('.node-t', g()).map(n => n.textContent).join(' | ').slice(0, 200)));
  await T.menu(row(), 'Rename'); inp = await T.until(() => T.q('.node input.input'), 3000);
  T.type(inp, 'x'.repeat(500)); await T.sleep(60);
  out.push(T.ok('the field stops at 120 characters', inp.maxLength === 120));
  T.key('Escape', {}, inp); await T.sleep(400);
  out.push(T.ok('Esc keeps the old title', !!T.node('Renamed <i>chat</i> Šećer 😀', g())));
  await T.menu(row(), 'Rename'); inp = await T.until(() => T.q('.node input.input'), 3000);
  T.type(inp, 'Renamed by blur'); await T.sleep(60); T.blur(inp);
  out.push(T.ok('clicking away saves the title', !!(await T.until(() => T.node('Renamed by blur', g()), 5000))));
  const key = (await T.chats()).find(c => c.title === 'Renamed by blur').key;
  T.click(T.node('Renamed by blur', g())); await T.until(() => /Fake answer to: Line one/.test(T.threadText()), 5000);
  out.push(T.known('App.jsx', 'the header shows the new name of a renamed chat that is open', !!(await T.until(() => (T.q('.hc-cur') || {}).textContent === 'Renamed by blur', 1500)), (T.q('.hc-cur') || {}).textContent));
  await T.inv('chats:setMeta', { key, patch: { title: '' } }); 
  out.push(T.ok('an empty name falls back to the first message', !!(await T.until(() => T.node(window.__titles.multi.slice(0, 20), g()), 5000))));
  await T.inv('chats:setMeta', { key, patch: { title: 'Renamed' } }); await T.until(() => T.node('Renamed', g()), 5000);
  // pin
  const order = () => T.qa('.node-t', g()).map(n => n.textContent);
  const lastTitle = order()[order().length - 1];
  out.push(T.ok('pin from the menu', await T.menu(T.qa('.node', g())[T.qa('.node', g()).length - 1], 'Pin to top')));
  out.push(T.ok('the pinned chat jumps to the top and shows a pin', !!(await T.until(() => order()[0] === lastTitle && T.qa('.node', g())[0].querySelector('.node-t svg'), 5000)), T.j(order(), 200)));
  out.push(T.ok('the menu now offers Unpin', (T.qa('.node', g())[0].querySelector('.node-more').click(), !!(await T.until(() => T.qa('.pop .mi').find(m => /Unpin/.test(m.textContent)), 3000)))));
  T.qa('.pop .mi').find(m => /Unpin/.test(m.textContent)).click();
  out.push(T.ok('unpin puts it back in date order', !!(await T.until(() => order()[order().length - 1] === lastTitle && !T.q('.node-t svg', g()), 5000)), T.j(order(), 200)));
  const bad = await Promise.all([T.inv('chats:setMeta', { key: 'new:abc', patch: { pinned: true } }), T.inv('chats:setMeta', { key: 'C:\\Windows\\win.ini', patch: { title: 'x' } }), T.inv('chats:setMeta', { key, patch: null }), T.inv('chats:setMeta', {})]);
  out.push(T.ok('renaming or pinning something that is not a saved chat is refused', bad.every(r => r.ok === false && typeof r.error === 'string'), T.j(bad)));
  const st = (await T.state()).value;
  out.push(T.ok('only real chats are remembered in the state file', Object.keys(st.chatMeta).every(k => k.endsWith('.jsonl') && k.startsWith(T.info.zotHome)), T.j(Object.keys(st.chatMeta).map(k => k.slice(-30)))));
  out.push(T.health('rename and pin'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // UNREAD DOT: a run finishes while another chat is open.
  const out = [];
  await T.newChat('Alpha');
  await T.send('slow background job [stream:2500:bg]');
  await T.until(() => T.running() && /bg-2/.test(T.threadText()), 6000);
  T.click(T.node('Renamed', T.pgroup('Beta')));
  await T.until(() => /Fake answer to: Line one/.test(T.threadText()), 4000);
  out.push(T.ok('the other chat shows its own text only', !/bg-\d/.test(T.threadText()) && /Fake answer to: Line one/.test(T.threadText()), T.threadText().slice(0, 160)));
  out.push(T.ok('the footer counts one running task', /1 running/.test((T.q('.run-pill') || {}).textContent), (T.q('.run-pill') || {}).textContent));
  const dot = await T.until(() => { const n = T.node('slow background job', T.pgroup('Alpha')); return n && n.classList.contains('unread') && n.querySelector('.dot-unread') ? n : null; }, 12000);
  out.push(T.ok('the finished chat gets an unread dot', !!dot));
  out.push(T.ok('the open chat has none', !T.node('Renamed', T.pgroup('Beta')).classList.contains('unread')));
  out.push(T.ok('footer is idle again', /Idle/.test((T.q('.run-pill') || {}).textContent)));
  T.click(T.node('slow background job', T.pgroup('Alpha')));
  out.push(T.ok('opening it shows the whole answer', !!(await T.until(() => /bg-20/.test(T.threadText()) && /Fake answer to: slow background job/.test(T.threadText()), 5000)), T.threadText().slice(-200)));
  out.push(T.ok('and clears the dot', !!(await T.until(() => { const n = T.node('slow background job', T.pgroup('Alpha')); return n && !n.classList.contains('unread'); }, 5000))));
  // a stopped run leaves no dot
  await T.send('to be stopped [stream:8000:st]');
  await T.until(() => /st-2/.test(T.threadText()), 6000);
  T.click(T.node('Renamed', T.pgroup('Beta'))); await T.sleep(300);
  const runs = (await T.inv('run:list')).runs;
  await T.inv('run:stop', { runId: runs[0] && runs[0].runId });
  await T.noRuns(); await T.sleep(900);
  out.push(T.ok('a run the person stopped does not mark the chat unread', !T.node('slow background job', T.pgroup('Alpha')).classList.contains('unread')));
  out.push(await T.stateOk('after unread'));
  out.push(T.health('unread'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // DELETE one (through the window) and many (one request).
  const out = [];
  const g = () => T.pgroup('Beta');
  const n0 = T.rows('Beta'), s0 = (await T.sess()).length;
  const victim = T.node('Renamed', g());
  T.click(victim); await T.sleep(300);
  await T.menu(victim, 'Delete chat');
  const m = await T.until(() => T.q('.modal'), 3000);
  out.push(T.ok('delete asks first, names the chat and says project files stay', !!m && /Renamed/.test(m.textContent) && /Recycle Bin/.test(m.textContent) && /stay exactly as they are/.test(m.textContent), m && m.textContent.slice(0, 200)));
  T.click(T.text('.modal .btn', 'Cancel')); await T.sleep(250);
  out.push(T.ok('cancel keeps it', T.rows('Beta') === n0 && (await T.sess()).length === s0));
  await T.menu(T.node('Renamed', g()), 'Delete chat'); await T.until(() => T.q('.modal'), 3000);
  const del = T.q('.modal .btn.danger'); del.click(); del.click();
  await T.until(() => !T.q('.modal') && T.rows('Beta') === n0 - 1, 8000);
  out.push(T.ok('one chat deleted (even with a double click): row gone, one session gone', T.rows('Beta') === n0 - 1 && (await T.sess()).length === s0 - 1, `${T.rows('Beta')} rows, ${(await T.sess()).length} sessions`));
  out.push(T.ok('the open view left the deleted chat', !!(await T.until(() => T.q('.newchat'), 4000)) && !T.q('.crash'), (T.q('.hc-cur') || {}).textContent));
  out.push(T.ok('its remembered name is gone from the state file', !Object.values((await T.state()).value.chatMeta).some(v => v.title === 'Renamed')));
  const rest = (await T.chats()).filter(c => c.projectId === window.__B.id);
  const r = await T.inv('chats:remove', { keys: [...rest.map(c => c.key), rest[0].key, 'C:\\Windows\\win.ini', T.info.zotHome + '\\sessions\\x\\..\\..\\..\\studio-state.json'] });
  out.push(T.ok('many deleted in one go, foreign paths ignored', r.ok && r.removed === rest.length && /chats moved to the Recycle Bin/.test(r.message), T.j(r)));
  out.push(T.ok('all rows of that project are gone', !!(await T.until(() => T.rows('Beta') === 0 || /No chats yet/.test(g().textContent), 6000)), T.rows('Beta')));
  out.push(T.ok('the other project kept its chats', (await T.chats()).filter(c => c.projectId === window.__A.id).length === 2 && (await T.sess()).length === 2, (await T.sess()).length));
  out.push(T.ok('the state file was not deleted by the sneaky path', (await T.state()).valid));
  const again = await T.inv('chats:remove', { keys: rest.map(c => c.key) });
  out.push(T.ok('deleting what is already gone is harmless', again.ok && again.removed === 0, T.j(again)));
  // a chat that is working cannot be deleted
  await T.open('slow background job');
  await T.send('[stream:2500:nodelete]'); await T.until(() => T.running(), 4000);
  const key = (await T.chats()).find(c => /slow background job/.test(c.title)).key;
  const busy = await T.inv('chats:remove', { keys: [key] });
  out.push(T.ok('a chat that is working cannot be deleted', busy.ok === false && /still working/.test(busy.error) && (await T.fs({ op: 'stat', path: key })).exists, T.j(busy)));
  await T.idle();
  out.push(await T.stateOk('after deletes'));
  out.push(T.health('delete'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // CHATS MADE OUTSIDE STUDIO while the app runs.
  const out = [];
  const t0 = Date.now();
  const a = await T.fs({ op: 'session', cwd: T.work, name: 'ext-alpha', texts: ['made in the terminal for Alpha'], answers: ['terminal answer one'] });
  const sub = await T.fs({ op: 'session', cwd: T.work + '\\src\\deep', name: 'ext-sub', texts: ['made in a subfolder of Alpha'] });
  const b = await T.fs({ op: 'session', cwd: T.extra + '\\beta\\', name: 'ext-beta', texts: ['made in the terminal for Beta'] });
  const upper = await T.fs({ op: 'session', cwd: T.work.toUpperCase(), name: 'ext-upper', texts: ['made with an UPPER CASE folder name'] });
  const none = await T.fs({ op: 'session', cwd: T.extra + '\\not a project', name: 'ext-none', texts: ['made in a folder that is not a project'] });
  const twin = await T.fs({ op: 'session', cwd: T.work + '2', name: 'ext-twin', texts: ['made in a folder with a similar name'] });
  out.push(T.ok('session files written by hand', [a, sub, b, upper, none, twin].every(x => x.ok), T.j([a, sub, b])));
  const seen = await T.until(() => T.node('made in the terminal for Alpha', T.pgroup('Alpha')), 10000);
  out.push(T.ok('it appears without a restart', !!seen, `${Date.now() - t0} ms`));
  await T.until(() => T.node('made in a folder with a similar name'), 6000);
  out.push(T.ok('a chat from a subfolder is under its project', !!T.node('made in a subfolder of Alpha', T.pgroup('Alpha'))));
  out.push(T.ok('folder name in another letter case still matches', !!T.node('made with an UPPER CASE folder name', T.pgroup('Alpha'))));
  out.push(T.ok('the other project got its own', !!T.node('made in the terminal for Beta', T.pgroup('Beta')) && T.rows('Beta') === 1, T.rows('Beta')));
  out.push(T.ok('a folder that is not a project: listed under No project', !!T.node('made in a folder that is not a project', T.loose())));
  out.push(T.ok('a folder whose name only starts the same is NOT put into the project', !!T.node('made in a folder with a similar name', T.loose()) && !T.node('similar name', T.pgroup('Alpha'))));
  await T.open('made in the terminal for Alpha');
  out.push(T.ok('it opens and shows its messages', !!(await T.until(() => /terminal answer one/.test(T.threadText()), 5000)), T.threadText().slice(0, 200)));
  out.push(T.ok('it can be continued from Studio, in the same file', await T.ask('continued from Studio', /Fake answer to: continued from Studio/) && (await T.inv('chats:load', { key: a.path })).messages.length === 4));
  // zot appends from the terminal while the chat is listed
  await T.fs({ op: 'append', path: b.path, text: JSON.stringify({ type: 'meta', meta: { id: 'x', cwd: T.extra + '\\beta', title: 'Title that zot wrote later' } }) + '\n' });
  out.push(T.ok('a title zot writes later shows up', !!(await T.until(() => T.node('Title that zot wrote later', T.pgroup('Beta')), 8000))));
  await T.fs({ op: 'rm', path: none.path });
  out.push(T.ok('a session deleted in the terminal disappears', !!(await T.until(() => !T.node('made in a folder that is not a project'), 8000))));
  out.push(T.health('external chats'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // BROKEN FILES: corrupt lines, an empty file, a 0-byte file, half a line.
  const out = [];
  const dir = (await T.fs({ op: 'sessdir', cwd: T.work })).path;
  const meta = (x = {}) => JSON.stringify({ type: 'meta', meta: { id: 'm' + Math.random(), cwd: T.work, model: 'claude-test-1', provider: 'anthropic', started: new Date().toISOString(), ...x } });
  const msg = (role, text) => JSON.stringify({ type: 'message', message: { role, content: [{ text }], time: new Date().toISOString() } });
  const files = {
    zero: '', blank: '\n\n  \n', garbage: 'not json\n{{{\n\u0000\u0001\u0002', nometa: msg('user', 'no header here') + '\n',
    corrupt: [meta(), '%%% broken line %%%', msg('user', 'corrupt file first question'), '{"type":"message","message":', msg('assistant', 'answer that survived'), '{"type":"message"}', '{"type":"message","message":"x"}', 'null', '5', '[]', msg('user', 'corrupt file last question')].join('\n') + '\n{"type":"mess',
    nulls: [meta(), JSON.stringify({ type: 'message', message: { role: 'user', content: [null, 7, { text: 'nulls file question' }], time: 'garbage' } }), JSON.stringify({ type: 'message', message: { role: 'tool', content: [{ call_id: 'c', content: [null, { text: 'r' }] }] } }), JSON.stringify({ type: 'message', message: { role: 'assistant', content: 'not a list' } }), JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ id: 't9', name: 'bash', arguments: null }, { text: 'answer after odd blocks' }] } })].join('\n') + '\n',
    oddmeta: [JSON.stringify({ type: 'meta', meta: { id: 5, cwd: T.work, model: { a: 1 }, provider: ['x'], started: 'yesterday', title: { not: 'a string' } } }), msg('user', 'odd header question')].join('\n') + '\n',
  };
  for (const [k, body] of Object.entries(files)) await T.fs({ op: 'write', path: `${dir}\\broken-${k}.jsonl`, text: body });
  await T.fs({ op: 'write', path: dir + '\\notes.txt', text: 'not a session' });
  const ok = await T.until(() => T.node('corrupt file first question', T.pgroup('Alpha')) && T.node('nulls file question', T.pgroup('Alpha')) && T.node('odd header question', T.pgroup('Alpha')), 10000);
  out.push(T.ok('files with damaged lines or odd fields are still listed', !!ok, T.qa('.node-t', T.pgroup('Alpha')).map(n => n.textContent.slice(0, 24)).join(' | ')));
  out.push(T.ok('empty, 0-byte, garbage and header-less files are not shown as chats', !T.qa('.node-t').some(n => /no header here|not json|New chat/.test(n.textContent))));
  out.push(T.ok('the list itself is fine', (await T.inv('chats:list')).ok && T.health('x').startsWith('PASS')));
  await T.open('corrupt file first question');
  out.push(T.ok('a corrupt file opens and shows every good line', !!(await T.until(() => /answer that survived/.test(T.threadText()) && /corrupt file last question/.test(T.threadText()), 5000)) && T.qa('.umsg').length === 2 && !T.q('.err-card'), T.threadText().slice(0, 200)));
  await T.open('nulls file question');
  out.push(T.ok('odd blocks inside messages do not break the view', !!(await T.until(() => /answer after odd blocks/.test(T.threadText()), 5000)) && !T.q('.crash'), T.threadText().slice(0, 200)));
  const step = T.q('.work-h'); if (step) { step.click(); await T.sleep(200); const s = T.q('.step'); if (s) { s.click(); await T.sleep(200); } }
  out.push(T.ok('opening its tool step does not crash', !T.q('.crash') && (window.__zsErrors || 0) === 0));
  await T.open('odd header question');
  out.push(T.ok('a header with wrong types opens', !!(await T.until(() => /odd header question/.test(T.threadText()), 5000)) && !T.q('.crash')));
  for (const k of ['zero', 'blank', 'garbage', 'nometa']) { const l = await T.inv('chats:load', { key: `${dir}\\broken-${k}.jsonl` }); out.push(T.ok(`asking for the ${k} file directly answers politely`, l && (l.ok ? Array.isArray(l.messages) && l.messages.length <= 1 : typeof l.error === 'string'), T.j(l, 120))); }
  out.push(T.ok('a corrupt chat can be continued', (await T.open('corrupt file first question'), await T.ask('continue the corrupt one', /Fake answer to: continue the corrupt one/))));
  out.push(T.health('broken files'));
  return out.join('\n');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // 5000 MESSAGES and a 30 MB FILE: time to open, the window must keep reacting, earlier messages can be loaded.
  const out = [];
  const many = await T.fs({ op: 'session', cwd: T.work, name: 'huge-5000', label: 'five-thousand', messages: 2500 });
  const big = await T.fs({ op: 'session', cwd: T.work, name: 'huge-30mb', label: 'thirty-mb', messages: 160, pad: 100000 });
  const size = (await T.fs({ op: 'stat', path: big.path })).size;
  out.push(T.ok('test files written (5000 messages; over 30 MB)', many.ok && big.ok && size > 30 * 1024 * 1024, size));
  await T.until(() => T.node('five-thousand question 0') && T.node('thirty-mb question 0'), 10000);
  const l1 = await T.lag(async () => { await T.inv('chats:list'); });
  out.push(T.ok('listing with those files is quick', l1.ms < 1500, T.j(l1)));
  let lag = await T.lag(async () => { await T.open('five-thousand question 0'); await T.until(() => /five-thousand answer 2499/.test(T.threadText()), 20000); });
  out.push(T.ok('a 5000-message chat opens on its newest messages', /five-thousand answer 2499/.test(T.threadText()) && T.qa('.umsg').length === 150, `${lag.ms} ms, ${T.qa('.umsg').length} questions shown`));
  out.push(T.ok(`opening 5000 messages: ${lag.ms} ms, longest freeze ${lag.frozen} ms`, lag.ms < 5000 && lag.frozen < 1500, T.j(lag)));
  const more = T.text('.thread-top button', 'earlier');
  out.push(T.ok('it offers the 4700 earlier messages', !!more && /Show 4700 earlier messages/.test(more.textContent), more && more.textContent));
  const sc = T.q('.center .scroll');
  out.push(T.ok('the view starts at the bottom', sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120));
  lag = await T.lag(async () => { more.click(); await T.until(() => T.qa('.umsg').length === 2500, 40000); });
  out.push(T.ok('Load earlier shows all 5000', T.qa('.umsg').length === 2500 && /five-thousand question 0/.test(T.qa('.umsg')[0].textContent) && !T.text('.thread-top button', 'earlier'), T.qa('.umsg').length));
  out.push(T.ok(`loading all 5000: ${lag.ms} ms, longest freeze ${lag.frozen} ms`, lag.ms < 20000 && lag.frozen < 8000, T.j(lag)));
  lag = await T.lag(async () => { T.type(T.q('.composer textarea'), 'typing with 5000 messages on screen'); await T.sleep(150); });
  out.push(T.ok(`typing with 5000 messages on screen stays fluid (freeze ${lag.frozen} ms)`, lag.frozen < 400, T.j(lag)));
  T.type(T.q('.composer textarea'), ''); await T.sleep(60);
  out.push(T.health('5000 messages'));
  lag = await T.lag(async () => { await T.open('thirty-mb question 0'); await T.until(() => /thirty-mb answer 159/.test(T.threadText()), 40000); });
  out.push(T.ok('the 30 MB chat opens', /thirty-mb answer 159/.test(T.threadText()), `${lag.ms} ms`));
  out.push(T.ok(`opening 30 MB: ${lag.ms} ms, longest freeze ${lag.frozen} ms`, lag.ms < 15000 && lag.frozen < 6000, T.j(lag)));
  out.push(T.ok('very long messages are folded', !!T.text('.umsg .link', 'Show all')));
  lag = await T.lag(async () => { await T.open('corrupt file first question'); await T.until(() => /answer that survived/.test(T.threadText()), 10000); });
  out.push(T.ok(`leaving the big chat is quick (${lag.ms} ms)`, lag.ms < 4000, T.j(lag)));
  // a file that grows while it is read
  const live = await T.fs({ op: 'session', cwd: T.work, name: 'growing', label: 'growing', messages: 2 });
  const writer = T.fs({ op: 'slowappend', path: live.path, count: 25, everyMs: 30, label: 'grow' });
  let bad = '', reads = 0, last = 0;
  for (let i = 0; i < 25; i++) { const l = await T.inv('chats:load', { key: live.path }); reads++; if (!l.ok || l.messages.length < last || l.messages.some(m => !m.blocks.every(b => typeof b.text === 'string'))) { bad = T.j(l, 200); break; } last = l.messages.length; await T.sleep(50); }
  await writer;
  const fin = await T.inv('chats:load', { key: live.path });
  out.push(T.ok('reading a file while zot appends to it never shows half a message', !bad && fin.ok && fin.messages.length === 29, bad || `${reads} reads, ${fin.messages.length} messages`));
  out.push(await T.stateOk('after big files'));
  out.push(T.health('big files'));
  return out.join('\n');
})()
// ---
(async () => { if (window.__stop) return 'SKIPPED'; sessionStorage.setItem('b1.before', JSON.stringify((await T.chats()).map(c => [c.key, c.title, c.projectId, c.pinned, c.parent]).sort())); await T.open('made in the terminal for Alpha'); return 'saved'; })()
// ---
'reload'
// ---
(async () => {
  await T.boot();
  const out = [T.health('after reload')];
  const want = sessionStorage.getItem('b1.before');
  const got = JSON.stringify((await T.chats()).map(c => [c.key, c.title, c.projectId, c.pinned, c.parent]).sort());
  out.push(T.ok('every chat is the same after a reload (title, project, pin)', !!want && want === got, got.slice(0, 200)));
  await T.until(() => T.pgroup('Alpha'), 8000); await T.openGroup('Alpha');
  out.push(T.ok('the sidebar lists them', T.rows('Alpha') === JSON.parse(want).filter(c => c[2] === (JSON.parse(want).find(x => /terminal for Alpha/.test(x[1])) || [])[2]).length, T.rows('Alpha')));
  await T.open('made in the terminal for Alpha');
  out.push(T.ok('a chat opens from disk with its full history', !!(await T.until(() => /terminal answer one/.test(T.threadText()) && /Fake answer to: continued from Studio/.test(T.threadText()), 6000))));
  out.push(T.ok('no run is left', (await T.inv('run:list')).runs.length === 0));
  out.push(await T.stateOk('after reload'));
  return out.join('\n') + '\n' + T.sum();
})()
