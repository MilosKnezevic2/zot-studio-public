// ---
(async () => {
  // The live "thinking" text and the working line while zot works: is any text cut off (clipped lines, half letters)?
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000);
  const ta = T.q('.composer textarea');
  T.type(ta, 'Make a website [reason:8] [think:5000]');
  await T.sleep(80);
  T.key('Enter', {}, T.q('.composer textarea'));
  // the box shows only the newest part of the reasoning: wait until it has a few lines
  await T.until(() => T.q('.think-txt') && T.q('.think-txt').textContent.length > 250, 15000);
  await T.sleep(1500);
  const out = [];
  const box = T.q('.think-txt');
  const cs = box ? getComputedStyle(box) : null;
  out.push(T.ok('live reasoning is shown', !!box, box && JSON.stringify({ h: box.clientHeight, sh: box.scrollHeight, lh: cs.lineHeight, fs: cs.fontSize, maxH: cs.maxHeight, len: box.textContent.length })));
  // A line is cut when only part of it is inside the box: its top lies above the box, its bottom inside.
  if (box) {
    const r = box.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(box);
    const rows = [...new Set([...range.getClientRects()].map(x => Math.round(x.top) + ':' + Math.round(x.bottom)))].map(s => s.split(':').map(Number));
    const partTop = rows.filter(([t, b]) => t < r.top - 1 && b > r.top + 1);
    const partBottom = rows.filter(([t, b]) => t < r.bottom - 1 && b > r.bottom + 1);
    out.push(T.ok('no half-cut line at the top of the live reasoning', partTop.length === 0, JSON.stringify({ box: [Math.round(r.top), Math.round(r.bottom)], partTop, rowsInside: rows.filter(([t, b]) => t >= r.top - 1 && b <= r.bottom + 1).length })));
    out.push(T.ok('no half-cut line at the bottom', partBottom.length === 0, JSON.stringify(partBottom)));
    out.push(T.ok('the shown part starts at a whole word', /^(…|Thinking|Step|\S+:)/.test(box.textContent.trim()), JSON.stringify(box.textContent.slice(0, 40))));
  }
  // before the first step the working line is .thinking, later .work.live .work-sum
  const sum = T.q('.work.live .work-sum') || T.q('.amsg .thinking');
  out.push(T.ok('working line text fits (not cut with ...)', !!sum && sum.scrollWidth <= sum.clientWidth + 1, sum && `${sum.textContent} ${sum.scrollWidth}/${sum.clientWidth}`));
  // the chat title (header and sidebar) is the whole short message
  const cur = T.q('.hc-cur');
  out.push(T.ok('title in the header is the whole short message', !!cur && cur.textContent.trim() === 'Make a website [reason:8] [think:5000]', cur && cur.textContent));
  await T.until(() => !T.q('.send.stop'), 15000);
  return out.join('\n');
})()
// ---
(async () => {
  // A long first message: the title ends at a whole word with an ellipsis.
  // A step that is still being prepared reads like a finished one: no raw JSON, no doubled backslashes.
  T.click(T.q('.cta'));
  await T.until(() => T.q('.composer textarea') && /New chat/.test((T.q('.hc-cur') || {}).textContent || 'New chat'), 4000);
  await T.sleep(200);
  const long = 'Napravi jednu web stranicu za stolare, ali da bude do kraja zavrsena. Uradi svu logiku iza [argstream:15000]';
  T.type(T.q('.composer textarea'), long);
  await T.sleep(80);
  T.key('Enter', {}, T.q('.composer textarea'));
  const out = [];
  // before zot's first finished step the rows sit under "Thinking"; later inside the opened step list
  await T.until(() => T.qa('.work.live .step.running').length >= 2, 10000);
  await T.sleep(300);
  const rows = T.qa('.work.live .step.running').map(s => s.textContent.trim());
  out.push(T.ok('a step being prepared reads like a finished one', rows.some(r => /^Wrote\s*shots\.bat$/.test(r)) && rows.some(r => /^Ran\s*C:\\Users\\someone\\Desktop\\Shop\\\.tmp\\shots\.bat$/.test(r)), JSON.stringify(rows)));
  out.push(T.ok('no raw JSON and no doubled backslashes in those rows', rows.every(r => !/[{}"]|\\\\/.test(r)), JSON.stringify(rows)));
  const cur = T.q('.hc-cur');
  const t = cur ? cur.textContent.trim() : '';
  out.push(T.ok('a long first message becomes a title that ends at a whole word', /^Napravi jednu web stranicu za stolare, ali da bude do kraja zavrsena\. Uradi svu…$/.test(t) || (/…$/.test(t) && !/\s…$/.test(t) && long.startsWith(t.slice(0, -1))), t));
  out.push(T.ok('the sidebar row has the same title', T.qa('.node-t').some(n => n.textContent.trim() === t), T.qa('.node-t').map(n => n.textContent.trim()).join(' | ')));
  out.push(T.health('live steps'));
  // the final screenshot shows this state (zot still preparing the two steps)
  return out.join('\n');
})()
