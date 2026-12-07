// ---
(async () => {
  const i = await B.boot();
  const out = [T.ok('isolated profile', /zot-studio-test/.test(i.userData) && /zot-studio-test/.test(i.zotHome) && i.testing === true, i.zotHome)];
  const w = await B.write(B.work + '\\probe.txt', 'hello ' + B.M);
  out.push(T.ok('helper writes', w.ok && w.size > 10, B.J(w)));
  const t = await B.read(B.work + '\\probe.txt');
  out.push(T.ok('marker is swapped on the way back', t === 'hello @@M@@', String(t).length));
  const g = await B.grep(B.work);
  out.push(T.ok('grep finds the marker by file', g.ok && B.eq(g.hits, ['probe.txt']), B.J(g)));
  const p = await B.project();
  out.push(T.ok('project selected', !!p && !!T.q('.pgroup.cur'), B.J(p)));
  await B.open('Skills');
  const sk = await B.inv('cfg:skills', { cwd: B.work });
  out.push(T.ok('test profile does not see the skills installed on this computer', sk.ok && sk.skills.length === 0, sk.skills.map(s => s.name).join(',')));
  out.push(T.ok('Settings footer names the project', /Project:/.test((T.q('.zs-foot') || {}).textContent || ''), (T.q('.zs-foot') || {}).textContent));
  out.push('   sections: ' + T.qa('.zs-nav-i').map(x => x.textContent.trim()).join(' | '));
  await B.close();
  out.push(T.health('probe'));
  return B.out([...out, T.sum()]);
})()
