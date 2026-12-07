// b3 A5: the app starts again on the profile of the run that was killed (b3-a4-crash). What that run left running
// (its dev servers) must be stopped, and the person told so. Run by tools\tests\b3-fix\crash.bat.
// ---
(async () => {
  await B.boot();
  return B.step('after a crash', async () => {
    // the clean-up runs in the background right after the start
    const t0 = Date.now();
    let busy = [];
    for (;;) {
      busy = ((await B.inv('dev:ports', { fresh: true })).ports || []).filter(p => p.port === 4870 || p.port === 4871);
      if (!busy.length || Date.now() - t0 > 25000) break;
      await T.sleep(500);
    }
    B.note('clean-up took about ' + (Date.now() - t0) + ' ms');
    B.ok('ports 4870 and 4871 are free again after the restart', busy.length === 0, busy);
    const n = (await B.inv('app:notices')).notices || [];
    const o = n.find(x => x.id === 'orphans');
    // The static server lives inside Studio itself and dies with it. Whether the tree server outlives a hard kill is
    // written down by crash.ps1 (STRAY / STILL-LISTENING lines). Either way: a notice, when there is one, must be
    // the clean-up notice and name a real number; no other notice may appear.
    B.ok('no notice other than the clean-up one', n.every(x => x.id === 'orphans'), n);
    B.ok('a clean-up notice, if any, says what it did', !o || (/did not close properly/.test(o.text) && /stopped [1-9]\d* program/.test(o.text)), o);
    B.note('notice: ' + (o ? o.text : 'none (nothing of the killed run was left to stop)'));
    B.ok('a fresh start knows no running server', !((await B.inv('dev:list')).servers || []).some(s => s.running));
    // and the servers can be started again on the same ports
    const list = (await B.inv('projects:list')).projects;
    const tree = list.find(p => /odd-tree$/.test(p.path));
    const r = await B.inv('dev:start', { id: tree.id, cwd: tree.path, port: 4870, cmd: 'node server.cjs tree' });
    B.ok('the same port can be used again at once', r.ok && !!(await B.waitReady(tree.id, 15000)), r);
    await B.inv('dev:stop', { id: tree.id });
  });
})()
// ---
(async () => { await B.stopAll(); return B.step('end', async () => { B.ok('nothing left running', !(await B.inv('dev:list')).servers.some(s => s.running)); }).then(s => s + '\n' + T.sum()); })()
