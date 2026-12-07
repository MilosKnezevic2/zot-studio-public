;(() => {
  // Helpers shared by the b2-* step files (Git UI). Prepended after lib.js by tools\tests\b2-bg.bat.
  // Every file operation and every "teammate" git command goes through the scripted zot ([b1fs] ops), which refuses
  // anything outside %TEMP%\zot-studio-test. Studio itself is only driven through its window.
  const T = window.T;
  T.out = [];
  const ok0 = T.ok;
  T.ok = (name, cond, info) => { const r = ok0(name, !!cond, info === undefined ? undefined : String(info).slice(0, 500)); T.out.push(r); return r; };
  T.note = (s) => { T.out.push('NOTE ' + String(s).slice(0, 900)); };
  // one step: a throw is a counted failure; the lines already produced are kept
  T.guard = async (fn) => {
    T.out = [];
    let res;
    try { res = await fn(); } catch (e) { T.ok('this step ran to its end', false, (e && e.stack) || e); return T.out.join('\n'); }
    if (typeof res === 'string' && /^(reload|shot:|wait:|size:)/.test(res)) return res;
    return T.out.concat(typeof res === 'string' && res ? [res] : []).join('\n');
  };
  T.inv = (c, p) => window.zot.invoke(c, p || {});
  T.j = (v, n = 300) => { try { return JSON.stringify(v).slice(0, n); } catch { return String(v).slice(0, n); } };
  const rnd = () => Math.random().toString(36).slice(2, 10);
  const run = (prompt, cwd) => new Promise((resolve) => {
    const key = 'b2run:' + rnd();
    let result = null;
    const off = window.zot.on('run:events', (p) => { for (const it of (p && p.items) || []) if (it.chatKey === key && it.event && it.event.type === 'b1fs') result = it.event.result; });
    const offx = window.zot.on('run:exit', (p) => { if (p && p.chatKey === key) { off(); offx(); resolve({ ok: true, result }); } });
    T.inv('run:start', { prompt, cwd, chatKey: key }).then((r) => { if (!r.ok) { off(); offx(); resolve({ ok: false, start: r }); } });
  });
  T.fs = async (op) => {
    for (let i = 0; i < 40; i++) {
      const r = await run('[b1fs]' + JSON.stringify(op), T.info.userData);
      if (!r.ok) { if (r.start && (r.start.limit || r.start.busy)) { await T.sleep(300); continue; } return { ok: false, error: T.j(r.start) }; }
      return r.result || { ok: false, error: 'no result' };
    }
    return { ok: false, error: 'the scripted zot was busy the whole time' };
  };
  // plain git (not Studio) in a test repository: setup, the teammate's side and independent checks
  T.git = async (cwd, ...args) => { const r = await T.fs({ op: 'git', cwd, args, cfg: T.cfg }); if (!r.ok) throw new Error('git ' + args.join(' ') + ' in ' + cwd + ': ' + (r.error || '').slice(0, 400)); return r.out; };
  T.gitTry = (cwd, ...args) => T.fs({ op: 'git', cwd, args, cfg: T.cfg });
  T.write = (p, text) => T.fs({ op: 'write', path: p, text });
  T.writeB64 = (p, b64) => T.fs({ op: 'write', path: p, b64 });
  T.read = async (p) => { const r = await T.fs({ op: 'read', path: p, max: 1000000 }); return r.ok ? r.text : null; };
  T.exists = async (p) => !!(await T.fs({ op: 'stat', path: p })).exists;
  T.snap = async (p, skip) => (await T.fs({ op: 'snap', path: p, skip })).files || {};
  T.diffSnap = (a, b) => { const out = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) out.push((a[k] ? (b[k] ? 'changed ' : 'missing ') : 'extra ') + k); return out.sort(); };
  // the hard safety rule of the b2 scope: before anything that talks to a remote, origin must be a local test folder
  T.assertLocal = async (cwd) => {
    const r = await T.inv('git:remoteCheck', { cwd });
    const local = !!(r && r.ok && r.hasRemote && r.local && r.urls.every(u => /zot-studio-test/i.test(u) && !/:\/\//.test(u)));
    if (!local) throw new Error('ABORT: origin of ' + cwd + ' is not a local test folder: ' + T.j(r));
    return true;
  };
  T.boot = async () => {
    await T.until(() => T.q('.side') && T.q('.composer textarea'), 15000);
    T.info = await T.inv('app:info');
    T.work = (await T.inv('app:pickFolder')).path;
    T.side = T.work + '-remote';
    T.cfg = T.side + '\\global.gitconfig';
    T.ana = T.side + '\\ana';
    T.origin = T.side + '\\origin.git';
    const safe = /zot-studio-test/.test(T.info.userData) && /zot-studio-test/.test(T.work);
    if (!safe) throw new Error('ABORT: not inside the test area');
    return safe;
  };
  // the work folder as a Studio project, selected in the sidebar
  T.openProject = async (name) => {
    const r = await T.inv('projects:create', { mode: 'existing', path: T.work, name: name || 'b2 team site', github: 'none', git: false });
    if (!r.ok) throw new Error('projects:create ' + T.j(r));
    T.project = r.project;
    await T.until(() => T.pgroup(T.project.name), 8000);
    T.click(T.pgroup(T.project.name).querySelector('.phead'));
    await T.until(() => T.q('.sbar .sb-branch'), 10000);
    return T.project;
  };
  T.pgroup = (name) => T.qa('.side .pgroup').find(g => { const n = g.querySelector('.phead .pname'); return n && n.textContent === name; });
  // waits until the app's own Git status (status bar) shows what the backend reports after a change on disk
  T.refresh = async () => { window.dispatchEvent(new Event('focus')); await T.sleep(500); };
  T.info2 = () => T.inv('git:info', { cwd: T.work });
  // status bar and panels
  T.sbAct = (title) => T.qa('.sbar .sb-act').find(b => b.getAttribute('aria-label') === title);
  T.openPanel = async (which) => {
    const title = which === 'changes' ? 'Changes' : 'Git';
    const cur = T.q('.panel .panel-h b');
    if (cur && cur.textContent === title) return T.q('.panel');
    // the status bar buttons exist only for a repository; the header tabs always do
    const sb = which === 'changes' ? T.sbAct('Commit') : T.q('.sbar .sb-more');
    const tab = T.qa('button').find(b => b.textContent.trim() === title && !b.closest('.panel') && !b.closest('.sbar'));
    T.click(sb || tab);
    await T.until(() => T.q('.panel .panel-h b') && T.q('.panel .panel-h b').textContent === (which === 'changes' ? 'Changes' : 'Git'), 6000);
    return T.q('.panel');
  };
  T.gbtn = (label, root) => T.qa('.gbtn', root || document).find(b => { const s = b.querySelector('span'); return s && s.textContent.trim() === label; });
  T.modal = () => T.q('.modal');
  T.modalBtn = (label) => T.qa('.modal .btn').find(b => b.textContent.trim().includes(label));
  // confirms a dialog and waits for the action it starts to finish
  T.confirm = async (label) => {
    if (!(await T.until(() => T.modalBtn(label), 4000))) throw new Error('no dialog button ' + label);
    const mark = T.toasts.length;
    const errBefore = T.err();
    T.click(T.modalBtn(label));
    await T.until(() => !T.modal(), 4000);
    // every action ends with a toast or an error note: wait for that (the machine may be slow), not only the spinner
    await T.until(() => T.toasts.length > mark || (T.err() && T.err() !== errBefore), 20000);
    await T.idle();
    await T.sleep(250);
    return T.toasts.slice(mark).join(' | ');
  };
  const spinning = () => !!T.q('.gbtn .spin, .sbar .spin, .modal .spin, .bpick .spin, .gx-err .spin');
  T.idle = () => T.until(() => !spinning(), 30000);
  // every toast that ever appears, in order, so a check never reads the toast of an earlier action
  T.toasts = [];
  new MutationObserver(() => { const t = T.q('.toast'); const s = t ? t.textContent.trim() : ''; if (s && s !== T.toasts[T.toasts.length - 1]) T.toasts.push(s); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  // clicks a Git button and waits for that action to finish: its spinner shows up and goes away again. A click that
  // the app ignores because another action is still running would otherwise pass unnoticed.
  T.act = async (btn, ms = 30000) => {
    if (!btn) throw new Error('T.act: no button');
    if (btn.disabled) throw new Error('T.act: button is disabled: ' + btn.textContent.trim());
    await T.idle();
    const mark = T.toasts.length;
    const errBefore = T.err();
    T.click(btn);
    // every action ends with a toast, an error note or a dialog: wait for that (the machine may be slow)
    await T.until(() => T.toasts.length > mark || (T.err() && T.err() !== errBefore) || T.modal(), 20000);
    await T.idle();
    await T.sleep(250);
    return T.toasts.slice(mark).join(' | ');
  };
  T.err = () => { const e = T.q('.gx-err'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  T.toastText = () => { const t = T.q('.toast'); return t ? t.textContent.trim() : ''; };
  T.waitToast = async (re, ms = 15000, from = 0) => { await T.until(() => T.toasts.slice(from).some(t => re.test(t)) || (T.err() && re.test(T.err())), ms); return T.toasts.slice(from).find(t => re.test(t)) || T.err(); };
  T.until0 = T.until;
  T.until = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch { /* not yet */ } await T.sleep(60); } return false; };
  T.health2 = (label) => { const r = T.health(label); T.out.push(r); return r; };
  return 'lib ready (with b2-lib)';
})();
