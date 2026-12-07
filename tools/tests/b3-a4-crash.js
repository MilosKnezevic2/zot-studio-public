// b3 A4: the app is killed hard (as in a crash or Task Manager "End task") while two dev servers run.
// Part 1 of 2. Run:  tools\tests\b3-fix\crash.bat   (starts this run, kills the app's main process when the log says
// CRASH-NOW, then checks with after-crash.mjs, then starts b3-a5-after-crash on the same profile).
// Ports 4870-4871.
// ---
(async () => {
  await B.boot();
  await B.setting('dev.autoStart', false);
  return B.step('two servers running', async () => {
    const tree = await B.project('odd-tree', 4870, { cmd: 'node server.cjs tree' });
    const stat = await B.project('static30', 4871);
    const a = await B.inv('dev:start', { id: tree.id, cwd: tree.path, port: 4870, cmd: 'node server.cjs tree' });
    const b = await B.inv('dev:start', { id: stat.id, cwd: stat.path, port: 4871 });
    const sa = await B.waitReady(tree.id, 20000);
    const sb = await B.waitReady(stat.id, 20000);
    B.ok('the process-tree server runs on 4870', !!sa && sa.port === 4870, a);
    B.ok('the static server runs on 4871', !!sb && sb.port === 4871, b);
    const owners = ((await B.inv('dev:ports', { fresh: true })).ports || []).filter(p => p.port === 4870 || p.port === 4871);
    B.out.push('CRASH-INFO ' + JSON.stringify({ tree: { pid: sa && sa.pid }, owners }));
    // Studio writes down its children a moment after they start: give it that moment.
    await T.sleep(2500);
    B.out.push('CRASH-NOW');
  });
})()
// ---
(async () => 'wait:60000')()
// ---
(async () => 'INFO not killed: this line must never be reached')()
