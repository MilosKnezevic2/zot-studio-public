(() => {
  const q = (s) => document.querySelector(s), qa = (s) => [...document.querySelectorAll(s)];
  window.L = { n: 0, f: 0, ok(name, c, info) { this.n++; if (!c) this.f++; return (c ? 'PASS ' : 'FAIL ') + 'lab: ' + name + (info !== undefined && !c ? ' [' + info + ']' : ''); }, q, qa, sleep: (ms) => new Promise(r => setTimeout(r, ms)) };
  return 'lab lib ready';
})()
// ---
(async () => {
  const out = [];
  const t0 = Date.now(); let wv = null;
  while (Date.now() - t0 < 8000 && !(wv = L.q('webview'))) await L.sleep(100);
  out.push(L.ok('renders without a crash', !L.q('.crash') && document.getElementById('root').children.length > 0 && !window.__zsErrors, (L.q('.crash') || {}).textContent));
  out.push(L.ok('shows the page in a webview', !!wv, document.body.textContent.slice(0, 200)));
  let title = '';
  for (let i = 0; i < 40 && wv; i++) { try { title = wv.getTitle(); } catch { /* not ready */ } if (/Fixture/.test(title)) break; await L.sleep(200); }
  out.push(L.ok('the real page loaded', /Fixture home/.test(title), title));
  const tabs = L.qa('button').filter(b => /^(Size|Platform|Checks|Site)\d*$/.test(b.textContent.trim()));
  out.push(L.ok('four tabs', tabs.length === 4, tabs.map(t => t.textContent).join(',')));
  for (const t of tabs) { t.click(); await L.sleep(900); if (L.q('.crash')) { out.push(L.ok('tab ' + t.textContent, false, L.q('.crash').textContent.slice(0, 200))); break; } }
  out.push(L.ok('all tabs open', !L.q('.crash')));
  out.push(L.ok('no sideways scroll of the window', document.documentElement.scrollWidth <= innerWidth + 1));
  out.push(L.ok('no mockup leftovers', !/all 6 browsers|Compare branch/i.test(document.body.textContent)));
  return out.join('\n') + `\nSUMMARY lab ${L.n - L.f}/${L.n} passed`;
})()
// ---
'shot:tools/tests/out/s-lab.png'
