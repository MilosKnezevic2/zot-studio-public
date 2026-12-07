(async () => {
  T.click('button[title="Settings"]'); await T.until(() => T.q('.zs-win'));
  T.click(T.text('.zs-nav-i', 'MCP')); await T.sleep(150);
  T.click(T.text('.zs-win button', 'Add server')); await T.until(() => T.q('.zs-dlg'));
  const fields = T.qa('.zs-dlg input, .zs-dlg select, .zs-dlg textarea').map(e => e.tagName + ':' + (e.getAttribute('aria-label') || e.placeholder || e.type) + ' max=' + e.maxLength);
  const ins = T.qa('.zs-dlg input');
  T.type(ins[0], 'my-new-server-' + 'x'.repeat(60));
  if (ins[1]) T.type(ins[1], 'npx some-server');
  await T.sleep(50);
  T.q('.zs-dlg button[type="submit"]').click(); await T.sleep(1600);
  const open = !!T.q('.zs-dlg');
  const dtxt = open ? T.q('.zs-dlg').textContent.slice(0, 400) : '';
  if (open) T.click(T.text('.zs-dlg button', 'Cancel'));
  await T.sleep(150);
  const win = T.q('.zs-win');
  const wide = T.qa('.zs-win *').filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > win.getBoundingClientRect().right + 1; });
  return 'fields=' + fields.join(' ; ') + '\nstillOpen=' + open + ' dlg=' + dtxt + '\nlisted=' + /my-new-server/.test(win.textContent) + ' wide=' + wide.slice(0, 5).map(e => String(e.className) + '+' + Math.round(e.getBoundingClientRect().right - win.getBoundingClientRect().right)).join(',');
})()
// ---
'shot:tools/tests/out/s-mcp-long.png'
