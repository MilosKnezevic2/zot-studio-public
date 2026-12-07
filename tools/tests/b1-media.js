// b1 group E: attachments and the media library, through the real window.
// By path (drop), by data URL (paste), too large, not an image, wrong type, odd names, 12-file limit, remove before
// send, what zot receives, library per project, counts, remove only the copy, deleted chat, rekey after a first answer.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  window.__A = await T.mkproj(T.work, 'Alpha'); window.__B = await T.mkproj(T.extra + '\\beta', 'Beta');
  T.ok('two projects', !!window.__A && !!window.__B && !!(await T.until(() => T.pgroup('Beta'), 6000)));
  await T.openGroup('Alpha'); await T.openGroup('Beta');
  // originals live in a folder of the test area; every one of them is hashed before and after
  const src = T.extra + '\\originals';
  window.__src = src;
  const png = btoa(String.fromCharCode(...T.png()));
  const files = { 'shot one.png': png, 'Čaj & Šećer 😀.png': png, 'notes.txt': btoa('plain notes\n'), 'report.pdf': btoa('%PDF-1.4 fake'), 'fake.png': btoa('this is not a png'), 'no-ext': btoa('x') };
  for (let i = 0; i < 13; i++) files[`many-${String(i).padStart(2, '0')}.txt`] = btoa('file ' + i);
  const r = await T.fs({ op: 'multi', ops: Object.entries(files).map(([n, b64]) => ({ op: 'write', path: src + '\\' + n, b64 })) });
  T.ok('original files written', r.ok && r.results.every(x => x.ok), T.j(r));
  window.__orig = (await T.fs({ op: 'tree', path: src })).files;
  return '';
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // BY PATH, the way a drop from Explorer arrives (the backend call the composer makes for a drop)
  const src = window.__src;
  await T.newChat('Alpha');
  const at = await T.inv('chats:attach', { files: [src + '\\shot one.png', src + '\\Čaj & Šećer 😀.png', src + '\\notes.txt', src + '\\report.pdf', src + '\\no-ext'] });
  // 'shot one.png' and 'Čaj & Šećer 😀.png' have the same content: zot needs to read it once, so it is one copy.
  T.ok('five files by path: four copies (two had the same content)', at.ok && at.items.length === 4 && at.items.every(i => i.file.startsWith(T.info.userData + '\\media\\')), T.j(at, 300));
  T.ok('the names are kept', T.j(at.items.map(i => i.name)) === T.j(['shot one.png', 'notes.txt', 'report.pdf', 'no-ext']), T.j(at.items.map(i => i.name)));
  T.ok('pictures are pictures, the rest are files', T.j(at.items.map(i => i.kind)) === T.j(['image', 'file', 'pdf', 'file']), T.j(at.items.map(i => i.kind)));
  const uni = await T.inv('chats:attach', { files: [src + '\\Čaj & Šećer 😀.png'] });
  T.ok('a name with spaces, unicode and an emoji is kept', uni.ok && uni.items[0].name === 'Čaj & Šećer 😀.png' && uni.items[0].file === at.items[0].file, T.j(uni.items, 200));
  const bad = await T.inv('chats:attach', { files: [src + '\\missing.png', src, 'relative\\x.png', src + '\\..\\..\\..\\nowhere.txt'] });
  T.ok('missing, folder, relative and escaping paths are refused with reasons', !bad.ok && bad.items.length === 0 && /missing\.png was not found/.test(bad.error) && /is a folder/.test(bad.error) && /not a file path/.test(bad.error), bad.error);
  // a name that tries to climb out of the media folder is only a name
  const climb = await T.inv('chats:attach', { dataUrl: 'data:image/png;base64,' + btoa(String.fromCharCode(...T.png())), name: '..\\..\\..\\evil.png' });
  T.ok('a pasted name with ..\\ stays inside the media folder', climb.ok && climb.items[0].file.startsWith(T.info.userData + '\\media\\') && !/\.\./.test(climb.items[0].name), T.j(climb.items && climb.items[0], 200));
  // BY DATA URL: the paste path of the composer itself
  const pngBytes = T.png();
  await T.paste([new File([pngBytes], 'image.png', { type: 'image/png' })]);
  T.ok('a pasted png shows as a picture in the composer', !!(await T.until(() => T.qa('.composer .att img').length === 1, 4000)), T.qa('.composer .att').length);
  const jpg = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGBwkIBwcHBwgJCgwKCAkLCQcHCg0KCwwMDAwMBwkODw0MDgsMDAz/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='), c => c.charCodeAt(0));
  await T.paste([new File([jpg], 'photo.jpg', { type: 'image/jpeg' })]);
  T.ok('a pasted jpg too', !!(await T.until(() => T.qa('.composer .att').length === 2, 4000)) && T.qa('.composer .att')[1].textContent.includes('photo.jpg'), T.qa('.composer .att').map(a => a.textContent).join('|'));
  const big = await T.inv('chats:attach', { dataUrl: 'data:image/png;base64,' + 'A'.repeat(40 * 1024 * 1024), name: 'huge.png' });
  T.ok('a 30 MB pasted picture is refused, nothing stored', !big.ok && /larger than 25 MB/.test(big.error) && !big.items.length, big.error);
  const fat = new Uint8Array(26 * 1024 * 1024);
  await T.paste([new File([fat], 'too big.png', { type: 'image/png' })]); await T.sleep(500);
  T.ok('pasting a 26 MB picture in the composer is refused with a message', T.qa('.composer .att').length === 2 && /larger than 25 MB/.test(T.toast()), T.toast());
  const txt = await T.inv('chats:attach', { dataUrl: 'data:text/plain,hello' });
  T.ok('a data URL that is not base64 is refused', !txt.ok && !txt.items.length, txt.error);
  const wrong = await T.inv('chats:attach', { dataUrl: 'data:image/png;base64,' + btoa('this is not a png at all'), name: 'wrong.png' });
  T.ok('wrong content behind a picture type is stored but never executed (it is only a file)', wrong.ok && wrong.items[0].file.endsWith('.png'), T.j(wrong.items, 200));
  const odd = await T.inv('chats:attach', { dataUrl: 'data:image/png;base64,' + btoa(String.fromCharCode(...T.png())), name: 'x.p<n>g:exe' });
  T.ok('an odd extension becomes a neutral .bin file', odd.ok && odd.items[0].file.endsWith('.bin') && odd.items[0].kind === 'file', T.j(odd.items, 200));
  // REMOVE BEFORE SEND
  T.click(T.qa('.composer .att button')[0]); await T.sleep(150);
  T.ok('one attachment can be removed before sending', T.qa('.composer .att').length === 1 && T.qa('.composer .att')[0].textContent.includes('photo.jpg'));
  T.ok('nothing is in the library before it is sent', ((await T.inv('media:list', { projectId: window.__A.id })).items || []).length === 0);
  window.__jpgCopy = (JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('zs.atts.')) || 'null') || [])[0] || {}).file;
  // a drop of something that is not a file (text from another app) adds nothing
  const dt = new DataTransfer(); dt.setData('text/plain', 'C:\\Windows\\win.ini');
  T.q('.composer').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); await T.sleep(200);
  T.ok('dropping plain text adds no attachment', T.qa('.composer .att').length === 1);
  T.type(T.q('.composer textarea'), 'look at these [args]'); await T.sleep(80);
  T.key('Enter', {}, T.q('.composer textarea'));
  const done = await T.until(() => /ARGS and PROMPT/.test(T.threadText()) && !T.running(), 15000);
  T.ok('the message with its attachment was answered', !!done, (T.q('.err-card') || {}).textContent);
  const ans = T.lastAnswer() ? T.lastAnswer().textContent : '';
  T.ok('the prompt zot received lists the copied file (not the original, not the removed one)', /Attached files\. Open each one with the read tool/.test(ans) && ans.includes('media') && !ans.includes('originals') && (ans.match(/- C:/g) || []).length === 1, ans.slice(-400));
  T.ok('the sent bubble shows the picture', T.qa('.umsg .u-pic').length === 1);
  await T.sleep(1200);
  const lib = (await T.inv('media:list', { projectId: window.__A.id })).items;
  const chat = (await T.chats()).find(c => c.title.startsWith('look at these'));
  T.ok('after the first answer the library entry belongs to the saved chat (rekey)', lib.length === 1 && !!chat && lib[0].chatKey === chat.key, T.j(lib.map(m => m.chatKey)));
  T.ok('the composer is empty and has no attachments left', T.q('.composer textarea').value === '' && T.qa('.composer .att').length === 0);
  T.ok('no attachment list is left behind under a temporary key', !Object.keys(localStorage).some(k => /^zs\.atts\./.test(k)), T.j(Object.keys(localStorage).filter(k => /^zs\.atts\./.test(k))));
  return T.health('attach');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // 12-FILE LIMIT through the composer state (a drop of 13 files)
  const src = window.__src;
  await T.open('look at these');
  const names = Array.from({ length: 13 }, (_, i) => `${src}\\many-${String(i).padStart(2, '0')}.txt`);
  const r = await T.inv('chats:attach', { files: names });
  T.ok('13 files are copied by the backend', r.ok && r.items.length === 13, r.items && r.items.length);
  // the composer takes at most 12: hand the 13 copies to it as its saved list (what a drop would add) and reopen
  const chatKey = (await T.chats()).find(c => c.title.startsWith('look at these')).key;
  localStorage.setItem('zs.atts.' + chatKey, JSON.stringify(r.items));
  await T.newChat('Beta'); await T.open('look at these');
  T.ok('a chat never carries more than 12 files', T.qa('.composer .att').length === 12, T.qa('.composer .att').length);
  const tooMany = await T.inv('run:start', { runId: 'b1media-limit-0001', chatKey, sessionPath: chatKey, prompt: 'too many', cwd: T.work, attachments: r.items });
  T.ok('the backend also refuses 13 files with a plain sentence', !tooMany.ok && /at most 12 files/.test(tooMany.error), tooMany.error);
  // attachments survive switching chats
  await T.newChat('Beta'); await T.open('look at these');
  T.ok('attachments wait in their chat when switching away and back', T.qa('.composer .att').length === 12);
  while (T.qa('.composer .att button').length) { T.click(T.qa('.composer .att button')[0]); await T.sleep(30); }
  T.ok('all can be removed', T.qa('.composer .att').length === 0 && !localStorage.getItem('zs.atts.' + chatKey));
  T.ok('the library still has only what was sent', ((await T.inv('media:list', { projectId: window.__A.id })).items || []).length === 1);
  return T.health('limit');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // LIBRARY PER PROJECT: a picture sent in Beta, a picture made by zot in Beta, a file sent without a project.
  await T.newChat('Beta');
  await T.paste([new File([T.png()], 'beta pic.png', { type: 'image/png' })]);
  await T.until(() => T.qa('.composer .att').length === 1, 4000);
  T.ok('Beta: a picture and a zot screenshot', await T.ask('beta with picture [image]', /Fake answer to: beta with picture/));
  await T.newChat(null);
  const n = await T.inv('chats:attach', { files: [window.__src + '\\notes.txt'] });
  T.ok('a file for a chat without a project', n.ok);
  T.type(T.q('.composer textarea'), 'no project file'); await T.sleep(60);
  // put the attachment in the composer the way addFiles does
  await T.newChat('Alpha'); await T.newChat(null);
  localStorage.setItem('zs.atts.new-none', JSON.stringify(n.items));
  await T.newChat('Alpha'); await T.newChat(null);
  T.ok('the attachment waits in the new chat without a project', T.qa('.composer .att').length === 1, T.qa('.composer .att').length);
  T.key('Enter', {}, T.q('.composer textarea'));
  T.ok('answered', !!(await T.until(() => /Fake answer to: no project file/.test(T.threadText()) && !T.running(), 10000)));
  await T.sleep(1500);
  await T.open('beta with picture'); await T.sleep(800); // opening a chat collects the pictures zot made
  const la = (await T.inv('media:list', { projectId: window.__A.id })).items, lb = (await T.inv('media:list', { projectId: window.__B.id })).items, ln = (await T.inv('media:list', { projectId: null })).items;
  T.ok('each library holds only its own files', la.length === 1 && lb.length === 2 && ln.length === 1 && lb.some(m => m.from === 'zot') && ln[0].name === 'notes.txt', `${la.length}/${lb.length}/${ln.length}`);
  // the window: open Media for Beta
  T.click(T.q('.media-btn')); const root = await T.until(() => T.q('.md-root'), 4000);
  T.ok('the media button opens the library of the open project', !!root && /Beta/.test(T.q('.md-scope').textContent) && T.q('.md-count').textContent === '2', root && T.q('.md-head').textContent);
  T.ok('the sidebar count matches', (T.q('.media-n') || {}).textContent === '2', (T.q('.media-n') || {}).textContent);
  T.ok('cards show the right names and the zot badge', T.qa('.md-card').length === 2 && T.qa('.md-badge').length === 1 && T.qa('.md-name').some(e => e.textContent === 'beta pic.png'), T.qa('.md-name').map(e => e.textContent).join('|'));
  // filter and search
  T.click(T.text('.md-seg button', 'Files')); await T.sleep(150);
  T.ok('the Files filter hides the pictures', T.qa('.md-card').length === 0 && /0 of 2/.test(T.q('.md-count').textContent));
  T.click(T.text('.md-seg button', 'All')); await T.sleep(150);
  T.type(T.q('.md-input'), 'beta pic'); await T.sleep(150);
  T.ok('search by name', T.qa('.md-card').length === 1);
  T.type(T.q('.md-input'), ''); await T.sleep(150);
  // REMOVE deletes only the copy, never the original
  const sent = lb.find(m => m.from === 'you');
  T.click(T.qa('.md-card').find(c => c.textContent.includes('beta pic.png'))); await T.until(() => T.q('.md-lb'), 3000);
  T.ok('a card opens the viewer with its details', /Sent by you/.test(T.q('.md-info').textContent) && /beta with picture/.test(T.q('.md-info').textContent));
  T.click(T.text('.md-side-actions .btn', 'Remove')); await T.sleep(600);
  T.ok('the viewer closes after removing', !T.q('.md-lb'));
  T.ok('remove takes it out of the library', T.qa('.md-card').length === 1 && T.q('.md-count').textContent === '1', T.q('.md-count').textContent);
  const st = await T.fs({ op: 'stat', path: sent.file });
  const orig = (await T.fs({ op: 'tree', path: window.__src })).files;
  T.ok('its copy is deleted', st.ok && !st.exists, T.j(st));
  T.ok('every original is untouched (same names, sizes, content)', T.j(orig) === T.j(window.__orig), `${orig.length} vs ${window.__orig.length}`);
  T.ok('the copy in another chat (Alpha) is still there', (await T.fs({ op: 'stat', path: la[0].file })).exists && ((await T.inv('media:list', { projectId: window.__A.id })).items || []).length === 1);
  const zotPic = lb.find(m => m.from === 'zot');
  T.ok('the same picture made by zot (same content, its own copy) is still there', (await T.fs({ op: 'stat', path: zotPic.file })).exists && T.qa('.md-badge').length === 1);
  // a zot picture removed from the library stays removed when its chat is opened again
  T.click(T.q('.md-card')); await T.until(() => T.q('.md-lb'), 3000);
  T.click(T.text('.md-side-actions .btn', 'Remove')); await T.sleep(500);
  T.ok('the zot picture is removed too', T.qa('.md-card').length === 0 && !(await T.fs({ op: 'stat', path: zotPic.file })).exists);
  T.click(T.q('.md-close')); await T.sleep(200);
  await T.open('look at these'); await T.open('beta with picture'); await T.sleep(1200);
  T.ok('a removed zot picture does not come back when its chat is opened again', ((await T.inv('media:list', { projectId: window.__B.id })).items || []).length === 0);
  return T.health('library');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // FILES OF A DELETED CHAT: the library says so, nothing crashes; the copy stays until removed.
  const la = (await T.inv('media:list', { projectId: window.__A.id })).items;
  await T.menu(T.node('look at these'), 'Delete chat'); await T.until(() => T.q('.modal'), 3000);
  T.ok('the delete question says the chat goes to the Recycle Bin', /moved to the Recycle Bin/.test(T.q('.modal').textContent));
  T.click(T.q('.modal .btn.danger')); await T.until(() => !T.q('.modal') && !T.node('look at these'), 6000);
  await T.open('no project file'); await T.newChat('Alpha');
  T.click(T.q('.media-btn')); await T.until(() => T.q('.md-root'), 4000); await T.sleep(400);
  T.ok('the file of the deleted chat is still in the Alpha library', T.qa('.md-card').length === 1, T.qa('.md-card').length);
  T.click(T.q('.md-card')); await T.until(() => T.q('.md-lb'), 3000);
  T.ok('its chat is shown as deleted', /deleted chat/.test(T.q('.md-info').textContent), T.q('.md-info').textContent);
  T.click(T.text('.md-side-actions .btn', 'Show in chat')); await T.sleep(300);
  T.ok('"Show in chat" says the chat is gone instead of opening nothing', /no longer exists/.test(T.toast()) && !!T.q('.md-root'), T.toast());
  T.ok('the copy is still on disk until it is removed', (await T.fs({ op: 'stat', path: la[0].file })).exists);
  T.key('Escape', {}, document.body); await T.sleep(150); T.click(T.q('.md-close')); await T.sleep(200);
  T.ok('the originals are still untouched at the end', T.j((await T.fs({ op: 'tree', path: window.__src })).files) === T.j(window.__orig));
  await T.stateOk('at the end');
  T.health('end');
  return T.sum();
})()
