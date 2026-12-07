// ---
(async () => {
  // 1) A project added as an empty folder: once zot has made a website in it, the dev server button appears by itself.
  await T.until(() => T.q('.side') && T.q('.composer textarea'), 8000);
  const out = [];
  const info = await window.zot.invoke('app:info', {});
  const work = (await window.zot.invoke('app:pickFolder', {})).path;
  const r = await window.zot.invoke('projects:create', { mode: 'existing', path: work, name: 'Empty site', github: 'none', git: false });
  out.push(T.ok('empty folder added as a project, no dev server yet', r.ok && !r.project.dev, JSON.stringify(r.project && r.project.dev)));
  // open a new chat in that project (its own "New chat in this project" button)
  const proj = r.project;
  const head = await T.until(() => T.qa('.side .phead').find(h => /Empty site/.test(h.textContent)), 5000);
  T.click(head && head.querySelector('.node-more[title^="New chat"]'));
  const inProj = await T.until(() => /Empty site/.test((T.q('.newchat h1') || {}).textContent || ''), 4000);
  out.push(T.ok('the new chat belongs to the project', !!inProj, (T.q('.newchat h1') || {}).textContent));
  if (!inProj) return out.join('\n');
  out.push(T.ok('no dev server button before zot made the site', !T.q('.sb-dev')));
  T.type(T.q('.composer textarea'), 'Make me a website [mkweb]');
  await T.sleep(80);
  T.key('Enter', {}, T.q('.composer textarea'));
  await T.until(() => !T.q('.send.stop') && T.qa('.amsg').length > 0, 15000);
  const pill = await T.until(() => T.q('.sb-dev'), 8000);
  out.push(T.ok('after the run the dev server button is there', !!pill, pill && pill.textContent));
  out.push(T.ok('it offers to start the server', !!pill && /Start dev server/.test(pill.textContent), pill && pill.textContent));
  const list = await window.zot.invoke('projects:list', {});
  const p2 = (list.projects || []).find(x => x.id === proj.id);
  out.push(T.ok('the project now has a dev setup (static site)', !!(p2 && p2.dev && p2.dev.framework === 'static'), JSON.stringify(p2 && p2.dev)));
  // switching the dev server off by hand is respected: it does not come back by itself
  await window.zot.invoke('projects:update', { id: proj.id, patch: { dev: null } });
  await window.zot.invoke('projects:list', {});
  await T.sleep(800);
  const p3 = ((await window.zot.invoke('projects:list', {})).projects || []).find(x => x.id === proj.id);
  out.push(T.ok('a dev setup removed by hand is not detected again by itself', !!p3 && !p3.dev, JSON.stringify(p3 && p3.dev)));
  const again = await window.zot.invoke('projects:update', { id: proj.id, patch: { redetect: true } });
  out.push(T.ok('"Look for a dev server again" brings it back', again.ok && !!again.project.dev, JSON.stringify(again.project && again.project.dev)));
  window.__a10 = { info };
  return out.join('\n');
})()
// ---
(async () => {
  // 2) The usage button opens the panel with the chat's context and the subscription limits.
  const out = [];
  const btn = await T.until(() => T.q('.composer .ctx-btn'), 4000);
  out.push(T.ok('the usage button is a real button with a name', !!btn && btn.tagName === 'BUTTON' && btn.getAttribute('aria-label') === 'Usage and limits'));
  T.click(btn);
  const pop = await T.until(() => T.q('.usage-pop .up-acc'), 6000);
  out.push(T.ok('clicking it opens the panel', !!T.q('.usage-pop')));
  const txt = (T.q('.usage-pop') || {}).textContent || '';
  out.push(T.ok('context of this chat is shown', /This chat/.test(txt) && /Context/.test(txt), txt.slice(0, 120)));
  const rows = T.qa('.usage-pop .up-acc').map(a => a.textContent);
  out.push(T.ok('Claude: 5-hour and weekly limits with percentages', rows.some(t => /Claude/.test(t) && /5-hour limit\s*76%/.test(t) && /Weekly limit, all models\s*43%/.test(t) && /Weekly limit, Fable\s*92%/.test(t)), JSON.stringify(rows).slice(0, 300)));
  out.push(T.ok('reset times are shown', T.qa('.usage-pop .up-sub').some(s => /resets/.test(s.textContent))));
  const bars = T.qa('.usage-pop .up-acc .up-bar');
  out.push(T.ok('bars: 92% red, 76% orange, 43% normal', bars.length === 3 && bars[0].classList.contains('warn') && !bars[1].classList.contains('warn') && !bars[1].classList.contains('bad') && bars[2].classList.contains('bad'), bars.map(b => b.className).join('|')));
  out.push(T.ok('bar widths match the numbers', bars.length === 3 && bars[0].firstChild.style.width === '76%' && bars[2].firstChild.style.width === '92%'));
  out.push(T.ok('an account with an expired sign-in says so', rows.some(t => /ChatGPT/.test(t) && /expired/.test(t))));
  await T.sleep(400); // the panel moves to its final place after its content arrived
  const pr = T.q('.usage-pop').getBoundingClientRect();
  out.push(T.ok('the panel is fully inside the window', pr.left >= 0 && pr.top >= 0 && pr.right <= innerWidth && pr.bottom <= innerHeight, JSON.stringify({ l: pr.left, t: pr.top, r: pr.right, b: pr.bottom })));
  T.key('Escape', {}, document.activeElement || document.body);
  await T.sleep(200);
  out.push(T.ok('Esc closes it', !T.q('.usage-pop')));
  T.click(T.q('.composer .ctx-btn'));
  await T.until(() => T.q('.usage-pop'), 3000);
  out.push(T.health('usage panel'));
  // the final screenshot shows the open panel
  return out.join('\n');
})()
