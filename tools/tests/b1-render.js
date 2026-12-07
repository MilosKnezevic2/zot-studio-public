// b1 group D: rendering safety of answers. The scripted zot answers with exactly the markdown it is given ([echo]).
// Nothing may execute, navigate the app, hide the UI, load remote or local pictures, or break the layout.
// ---
(async () => {
  const safe = await T.boot(); window.__stop = !safe;
  T.ok('test data is isolated', safe, T.info.userData);
  if (!safe) return '';
  await T.mkproj(T.work, 'Render'); await T.until(() => T.pgroup('Render'), 6000); await T.openGroup('Render');
  window.__pwned = undefined;
  window.__nav = 0; addEventListener('beforeunload', () => { window.__nav++; });
  window.__href0 = location.href;
  // count every network request a picture or frame would make
  window.__res0 = performance.getEntriesByType('resource').length;
  // the answer text only (the answer row also holds the app's own buttons and icons)
  window.__prose = () => { const a = T.lastAnswer(); const host = document.createElement('div'); for (const p of a.querySelectorAll('.prose')) host.appendChild(p.cloneNode(true)); host.__live = [...a.querySelectorAll('.prose')]; return host; };
  return '';
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // EVERY MARKDOWN FEATURE, nested lists, a big table, a 2000-line code block, a 10 000-character word, bidi, zero-width
  const rows = Array.from({ length: 300 }, (_, i) => `| r${i} | ${'cell '.repeat(8)} | ${i * 7} |`).join('\n');
  const code = Array.from({ length: 2000 }, (_, i) => `line_${i} = ${i} * 2  # code`).join('\n');
  const md = ['# Heading one', '## Heading two', '### Heading three', '**bold** *italic* ~~strike~~ `inline code`', '> a quote\n> on two lines',
    '1. first\n   - nested a\n     - nested deeper\n       1. deepest\n2. second', '- [ ] task open\n- [x] task done', '---',
    '| a | b | c |\n|---|---|---|\n' + rows, '```python\n' + code.split('\n').slice(0, 40).join('\n') + '\n```', 'W' + 'x'.repeat(10000) + 'END',
    'bidi: \u202Eevil.exe\u202C and zero\u200Bwidth\u200Djoin\uFEFF', 'emoji 😀👍🏽 and Šećer'].join('\n\n');
  await T.newChat('Render');
  const lag = await T.lag(async () => { await T.send('render all [echo]' + md); await T.until(() => /deepest/.test(T.threadText()) && !T.running(), 20000); });
  T.ok(`a long rich answer is shown (${lag.ms} ms, longest freeze ${lag.frozen} ms)`, /deepest/.test(T.threadText()) && lag.frozen < 3000, T.j(lag));
  const a = window.__prose();
  T.ok('headings, quote, lists, nested lists, task boxes, rule, table and code are drawn', !!a.querySelector('h1') && !!a.querySelector('h2') && !!a.querySelector('blockquote') && a.querySelectorAll('ol ul ul ol, ol ul ul').length > 0 && a.querySelectorAll('input[type=checkbox]').length === 2 && !!a.querySelector('hr') && !!a.querySelector('table') && !!a.querySelector('pre code'), a.innerHTML.slice(0, 200));
  T.ok('task boxes cannot be clicked', [...a.querySelectorAll('input[type=checkbox]')].every(i => i.disabled));
  T.ok('the big table has all 300 rows', a.querySelectorAll('tbody tr').length === 300, a.querySelectorAll('tbody tr').length);
  T.ok('nothing makes the window scroll sideways (table, code, 10 000-char word)', T.noHScroll() && T.q('.thread').scrollWidth <= T.q('.thread').clientWidth + 2, T.over());
  T.ok('the answer stays inside the chat column', a.__live.every(p => p.getBoundingClientRect().right <= T.q('.thread').getBoundingClientRect().right + 1));
  const rc = await T.until(async () => (await T.chats()).find(c => c.title.startsWith('render all')), 6000);
  T.ok('the chat is listed and its title has no direction marks', !!rc && !/[\u202A-\u202E]/.test(rc.title), rc && rc.title);
  const copy = a.__live.map(p => p.querySelector('[data-copy]')).find(Boolean);
  T.ok('the code block has a copy button that does not navigate', !!copy && (T.click(copy), location.href === window.__href0));
  // a 2000-line code block on its own (about 52 KB)
  const lag2 = await T.lag(async () => { await T.send('code only [echo]```python\n' + code + '\n```'); await T.until(() => /line_1999/.test(T.threadText()) && !T.running(), 20000); });
  const c2 = window.__prose();
  T.ok(`the 2000-line code block is whole (longest freeze ${lag2.frozen} ms)`, (c2.querySelector('pre code').textContent.match(/line_\d+/g) || []).length === 2000 && lag2.frozen < 3000, T.j(lag2));
  T.ok('it does not make the window scroll sideways', T.noHScroll(), T.over());
  // an answer longer than 60 KB is shown with an honest note (the whole text stays in the session file)
  await T.send('too long [echo]' + 'word '.repeat(14000) + 'TAILEND'); await T.until(() => !T.running() && /more characters/.test(T.threadText()), 20000);
  T.ok('an answer over 60 KB says how much is not shown, instead of cutting silently', /more characters\]/.test(T.threadText()) && !/TAILEND/.test(window.__prose().textContent));
  const raw = await T.fs({ op: 'read', path: rc.key, max: 3e6 });
  T.ok('the whole answer is in the session file', raw.ok && raw.text.includes('TAILEND'));
  return T.health('markdown');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // HOSTILE HTML AND LINKS
  const evil = [
    '[web link](https://example.com/page) [js link](javascript:window.__pwned=1) [file link](file:///C:/Windows/win.ini) [data link](data:text/html,<script>window.__pwned=2</script>) [custom](ms-settings:privacy)',
    '<a href="javascript:window.__pwned=3">raw js anchor</a> <a href="https://example.com" target="_blank" onclick="window.__pwned=4">raw web anchor</a>',
    '<script>window.__pwned=5</script><img src=x onerror="window.__pwned=6"><svg onload="window.__pwned=7"><script>window.__pwned=8</script></svg>',
    '<iframe src="https://example.com"></iframe><iframe srcdoc="<script>parent.__pwned=9</script>"></iframe><object data="x.swf"></object><embed src="x">',
    '<style>body{display:none!important} .composer{display:none}</style><div class="scrim" style="position:fixed;inset:0;z-index:99999;background:red">COVER</div>',
    '<form action="https://example.com/steal"><input name="pw" value="x"><button>Send</button></form>',
    '<img src="https://example.com/track.png" alt="tracker"> <img src="file:///C:/Windows/Web/Wallpaper/Windows/img0.jpg" alt="local"> <img src="\\\\server\\share\\x.png" alt="unc">',
    '![md picture](https://example.com/md.png) ![md local](C:\\Windows\\win.ini)',
    '<details open><summary>sum</summary>inner <b onmouseover="window.__pwned=10">hover me</b></details>',
    '<meta http-equiv="refresh" content="0;url=https://example.com"><base href="https://example.com/"><link rel="stylesheet" href="https://example.com/x.css">',
  ].join('\n\n');
  await T.newChat('Render');
  await T.send('hostile [echo]' + evil);
  await T.until(() => /raw web anchor/.test(T.threadText()) && !T.running(), 15000); await T.sleep(500);
  const a = window.__prose();
  for (const el of a.__live.flatMap(p => [...p.querySelectorAll('*')])) { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); }
  await T.sleep(300);
  T.ok('no script, handler or frame ran', window.__pwned === undefined, String(window.__pwned));
  T.ok('no script, iframe, object, embed, svg, style, form, meta, base or link element is left', !a.querySelector('script,iframe,object,embed,svg,style,form,input:not([type=checkbox]),button:not([data-copy]),meta,base,link'), a.innerHTML.slice(0, 300));
  T.ok('no element carries an event handler or a style', ![...a.querySelectorAll('*')].some(el => [...el.attributes].some(at => /^on/i.test(at.name) || at.name === 'style')));
  T.ok('the app class names in the answer are removed (no fake overlay)', !a.querySelector('.scrim') && T.onScreen('.composer textarea') && getComputedStyle(document.body).display !== 'none' && getComputedStyle(T.q('.composer')).display !== 'none');
  const links = a.__live.flatMap(p => [...p.querySelectorAll('a')]);
  T.ok('only web links stay links', links.length > 0 && links.every(l => !l.hasAttribute('href') || /^(https?:|mailto:|#)/.test(l.getAttribute('href'))), T.j(links.map(l => l.getAttribute('href'))));
  T.ok('javascript:, file:, data: and custom links are plain text', ['js link', 'file link', 'data link', 'custom', 'raw js anchor'].every(t => { const l = links.find(x => x.textContent === t); return !l || !l.hasAttribute('href'); }));
  T.ok('links never open a new window themselves', links.every(l => !l.hasAttribute('target')) && links.filter(l => l.hasAttribute('href')).every(l => /noopener/.test(l.getAttribute('rel') || '')));
  // clicking every link: the app never navigates
  for (const l of links) { l.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); l.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })); }
  await T.sleep(400);
  T.ok('clicking every link (left and middle) never navigates the app', location.href === window.__href0 && window.__nav === 0 && !!T.q('.composer'), location.href);
  const pics = [...a.querySelectorAll('img')];
  T.ok('no picture from the web, a local file or a network share is loaded', pics.every(i => /^data:image\//.test(i.getAttribute('src') || '')) && a.querySelectorAll('.prose-img').length >= 4, `${pics.length} img, ${a.querySelectorAll('.prose-img').length} notes`);
  const fetched = performance.getEntriesByType('resource').slice(window.__res0).map(e => e.name).filter(n => /example\.com|win\.ini|img0\.jpg|server/.test(n));
  T.ok('the window fetched nothing named in the answer', fetched.length === 0, T.j(fetched));
  T.ok('a picture is replaced by a note with its description', /\[picture: tracker/.test(a.textContent) && /\[picture: local\]/.test(a.textContent), a.textContent.slice(0, 200));
  T.ok('the details block is harmless text', /hover me/.test(a.textContent));
  return T.health('hostile');
})()
// ---
(async () => {
  if (window.__stop) return 'SKIPPED';
  // the same hostile text in the PERSON's own message and in a chat title is shown as text
  await T.newChat('Render');
  await T.send('<img src=x onerror="window.__pwned=20"><script>window.__pwned=21</script> **not bold**');
  await T.until(() => !T.running(), 15000); await T.sleep(800);
  const u = T.qa('.umsg').pop();
  T.ok('the person\'s own message is plain text: tags are shown, never run', window.__pwned === undefined && /<img src=x/.test(u.textContent) && !u.querySelector('script, img:not(.u-pic), b, strong'));
  const row = T.node('<img src=x');
  T.ok('a title made of html is shown as text in the sidebar', !!row && !row.querySelector('img:not(.u-pic), script') && window.__pwned === undefined, row && row.innerHTML.slice(0, 120));
  // the answer of the scripted zot always carries a script and an onerror picture: across all chats of this run
  T.ok('across every answer of this run nothing ran', window.__pwned === undefined);
  await T.stateOk('at the end');
  T.health('end');
  return T.sum();
})()
