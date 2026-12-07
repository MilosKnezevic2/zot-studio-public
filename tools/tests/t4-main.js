(async () => {
  // Opens the Lab window (its own steps run in tools/tests/t4-lab.js) and keeps the main window busy meanwhile.
  await T.openPanel('Preview', '.side-panel .pv-body'); await T.sleep(300);
  T.click(T.text('.side-panel .panel-h .seg button', 'main')); await T.sleep(200);
  T.click(T.text('.side-panel .panel-h .btn', 'Lab') || T.q('.side-panel .panel-h .tip-anchor .btn'));
  await T.sleep(400);
  return T.ok('Open Lab button gives feedback', /Preview Lab opened/.test((T.q('.toast') || {}).textContent || ''));
})()
// ---
'wait:30000'
// ---
(async () => [T.health('main window while the Lab was open'), T.sum()].join('\n'))()
