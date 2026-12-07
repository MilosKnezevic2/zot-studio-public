// b1 group F: search / palette through the real window. Titles and text inside chats (unicode, regex characters,
// 1-char and 500-char queries), 300 chats (measured), keyboard, Enter opens the chat.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  window.__A = await T.mkproj(T.work, 'Search home');
  await T.until(() => T.pgroup('Search home'), 6000); await T.openGroup('Search home');
  const cwd = T.work;
  const one = (label, texts, answers, title) => T.fs({ op: 'session', cwd, label, texts, answers, title, messages: texts.length });
  await one('uni', ['Čaj & Šećer na stolu, 日本語 テキスト', 'second'], ['answer about ključ', 'ok']);
  await one('regex', ['look for (.*) and [a-z]+ and C:\\Users\\x and "hello world"', 'x'], ['done', 'ok']);
  await one('deep', ['opening question', 'nothing'], ['the needle-in-text-7781 is in the second answer', 'ok']);
  await one('titled', ['plain'], ['plain'], 'Invoice for Kovač d.o.o.');
  const r = await T.fs({ op: 'sessions', cwd, count: 296, label: 'bulk', extra: 'filler words' });
  T.ok('300 chats written by hand', r.ok && r.count === 296, T.j(r));
  T.ok('they all appear', !!(await T.until(async () => (await T.chats()).length === 300, 15000)), (await T.chats()).length);
  return '';
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  const open = async () => { T.key('k', { ctrlKey: true }, document.body); return T.until(() => T.q('.palette input'), 3000); };
  const typeQ = async (q, wait = true) => {
    T.type(T.q('.palette input'), q);
    if (wait) { await T.sleep(380); await T.until(() => !T.q('.pal-in .spin'), 12000); await T.sleep(120); }
  };
  const groups = () => T.qa('.pal-g').map(g => g.textContent);
  const rows = (g) => { const out = []; let cur = null; for (const el of T.qa('.pal-list > *')) { if (el.classList.contains('pal-g')) cur = el.textContent; else if (cur === g) out.push(el.textContent); } return out; };
  T.ok('Ctrl+K opens the palette with the cursor in it', !!(await open()) && document.activeElement === T.q('.palette input'));
  // TITLE
  await typeQ('kovač');
  T.ok('a title is found with a different letter case and a diacritic', rows('Chats').some(t => t.includes('Invoice for Kovač')), T.j(rows('Chats')));
  // TEXT INSIDE CHATS
  let t0 = performance.now();
  await typeQ('needle-in-text-7781');
  const ms1 = Math.round(performance.now() - t0 - 380);
  T.ok(`text inside an answer is found among 300 chats (${ms1} ms after the pause)`, rows('Found inside chats').length === 1 && ms1 < 4000, T.j(rows('Found inside chats')));
  T.ok('the hit shows a snippet around the words', /needle-in-text-7781 is in the second answer/.test(rows('Found inside chats')[0] || ''), rows('Found inside chats')[0]);
  await typeQ('šećer');
  T.ok('unicode text inside a chat is found (other letter case)', rows('Found inside chats').length + rows('Chats').length >= 1 && T.qa('.pal-i').some(b => /Čaj & Šećer/.test(b.textContent)), T.j(groups()));
  await typeQ('日本語');
  T.ok('Japanese text inside a chat is found', T.qa('.pal-i').some(b => /日本語/.test(b.textContent)), T.j(groups()));
  await typeQ('(.*)');
  T.ok('"(.*)" is searched as plain text, not as a pattern: one chat', rows('Found inside chats').length + rows('Chats').filter(x => /\(\.\*\)/.test(x)).length === 1, T.j(rows('Found inside chats')));
  await typeQ('c:\\users\\x');
  T.ok('a Windows path with backslashes is found', T.qa('.pal-i').some(b => /look for/.test(b.textContent)), T.j(rows('Found inside chats')));
  await typeQ('"hello world"');
  T.ok('text with quotes is found', T.qa('.pal-i').some(b => /look for/.test(b.textContent)));
  await typeQ('message');
  T.ok('a word that is only in the file format (message) finds nothing', rows('Found inside chats').length === 0, T.j(rows('Found inside chats')));
  await typeQ('x', false); await T.sleep(500);
  T.ok('a 1-character query does not search inside chats and does not hang', !T.q('.pal-in .spin') && rows('Found inside chats').length === 0);
  t0 = performance.now();
  await typeQ('z'.repeat(500));
  T.ok(`a 500-character query: no result, no error (${Math.round(performance.now() - t0)} ms)`, /No results/.test(T.q('.pal-list').textContent) && !T.q('.crash'), T.q('.pal-list').textContent.slice(0, 80));
  await typeQ('filler words');
  const many = rows('Chats').length + rows('Found inside chats').length;
  T.ok(`a query that matches every chat shows a bounded list (${many} rows) and stays usable`, many > 0 && many <= 80 && T.onScreen('.palette'), many);
  // KEYBOARD and ENTER
  await typeQ('needle-in-text-7781');
  const before = T.qa('.pal-i').findIndex(b => b.classList.contains('hi'));
  const target = T.qa('.pal-i').findIndex(b => /opening question/.test(b.textContent));
  for (let i = before; i < target; i++) { T.key('ArrowDown', {}, T.q('.palette input')); await T.sleep(30); }
  T.ok('arrow keys move the highlight to the hit', T.qa('.pal-i')[target] && T.qa('.pal-i')[target].classList.contains('hi'), `${before} -> ${target}`);
  T.key('Enter', {}, T.q('.palette input'));
  T.ok('Enter opens that chat and closes the palette', !!(await T.until(() => !T.q('.palette') && /needle-in-text-7781/.test(T.threadText()), 5000)), (T.q('.hc-cur') || {}).textContent);
  await open(); T.key('Escape', {}, T.q('.palette input')); await T.sleep(150);
  T.ok('Esc closes it', !T.q('.palette'));
  await open(); T.click(T.q('.scrim')); T.q('.scrim') && T.q('.scrim').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await T.sleep(150);
  T.ok('a click outside closes it', !T.q('.palette'));
  // typing quickly: only the last query counts
  await open();
  for (const s of ['n', 'ne', 'nee', 'needle-in', 'needle-in-text-7781']) { T.type(T.q('.palette input'), s); await T.sleep(40); }
  await T.sleep(400); await T.until(() => !T.q('.pal-in .spin'), 12000); await T.sleep(150);
  T.ok('fast typing: the result belongs to the last query', rows('Found inside chats').length === 1, T.j(rows('Found inside chats')));
  T.key('Escape', {}, T.q('.palette input')); await T.sleep(150);
  return T.health('palette');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // the backend directly: timing over 300 chats
  const time = async (q) => { const t0 = performance.now(); const r = await T.inv('chats:search', { query: q }); return { ms: Math.round(performance.now() - t0), n: (r.hits || []).length, ok: r.ok }; };
  const a = await time('needle-in-text-7781'), b = await time('nothing-matches-this-zz'), c = await time('filler'), d = await time('ključ');
  T.ok(`search over 300 chats: one hit ${a.ms} ms, no hit ${b.ms} ms, all ${c.ms} ms (${c.n} kept), unicode ${d.ms} ms`, a.ok && a.n === 1 && b.n === 0 && c.n === 40 && d.n === 1 && Math.max(a.ms, b.ms, c.ms, d.ms) < 5000, T.j([a, b, c, d]));
  const odd = await Promise.all([null, 5, {}, [], 'a', '\u0000\u0000', '.*'.repeat(400)].map(q => T.inv('chats:search', { query: q })));
  T.ok('odd queries answer ok and never throw', odd.every(r => r.ok && Array.isArray(r.hits)), T.j(odd.map(r => r.ok)));
  T.health('end');
  return T.sum();
})()
