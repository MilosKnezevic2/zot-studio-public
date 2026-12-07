// One-time helper: b3-b2-preview.js had grown past the 300 s watchdog. Moves the steps from "hostile pages" on
// into b3-b3-hostile.js (with its own boot step).
import fs from 'node:fs';
const f = 'tools/tests/b3-b2-preview.js';
const text = fs.readFileSync(f, 'utf8');
const mark = "// ---\n(async () => B.step('hostile pages'";
const i = text.indexOf(mark);
if (i < 0) { console.log('already split'); process.exit(0); }
const end = "// ---\n(async () => { await B.stopAll(); return B.step('end'";
const j = text.indexOf(end);
const tail = text.slice(j);
const boot = `// b3 B3: hostile and broken pages in the preview: escapes, permissions, popups, downloads, beforeunload, a 50 MB
// page, 200 iframes, a page stuck in an endless loop, a page that crashes, an https dev server.
// Run: tools\\tests\\b3-bg.bat b3-b3-hostile   then  node tools\\tests\\b3-fix\\after-b2.mjs     Ports 4890-4897.
// NOT done here on purpose: alert / confirm / prompt / print pages. Nothing in main.cjs switches dialogs off for the
// preview, so they would open a real, visible dialog on this computer. See docs\\test-reports\\b3.md.
// ---
(async () => {
  await B.boot();
  await B.setting('quality.responsive', false);
  return B.step('boot', async () => {
    const p = window.__craft = await B.project('craft', 4890, { path: '/ok' });
    window.__https = await B.project('odd-https', 4897);
    await B.select(p);
    const r = await B.inv('dev:start', { id: p.id, cwd: p.path, port: 4890 });
    B.ok('crafted server started', r.ok && !!(await B.waitReady(p.id, 20000)), r);
    await B.openPreview();
    await T.until(() => B.wv(), 8000);
    B.ok('the preview shows the start page', (await B.waitJs('document.title', v => v === 'Craft ok', 8000)) === 'Craft ok');
    window.__msgs = [];
    window.addEventListener('message', (e) => window.__msgs.push(String(JSON.stringify(e.data)).slice(0, 80)));
    window.__load = async (path, titleRe) => { await B.go(path); return B.waitJs('document.title', v => typeof v === 'string' && titleRe.test(v), 12000); };
    await B.setWidth(393);
  });
})()
`;
fs.writeFileSync('tools/tests/b3-b3-hostile.js', boot + text.slice(i));
fs.writeFileSync(f, text.slice(0, i) + tail);
console.log('split ok');
