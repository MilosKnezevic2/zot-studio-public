// b2 suite, part G: safety. Arguments that reach git, secrets in errors, hostile repository configuration.
import fs from 'node:fs';
import path from 'node:path';
import { git, gh, G, test, ok, eq, bad, good, raw, rawOk, rawCommit, mkRepo, mkBare, team, write, read, exists, snapshot, diffSnap, lines, timed, note, dir, noSecret, BASE, sleep } from './git2-lib.mjs';

const OPTIONS = ['--upload-pack=calc', '-c core.sshCommand=calc', '-ccore.sshCommand=calc', '--exec=calc', '--output=pwned.txt', '-o', '--', '-', '--help', '--receive-pack=calc', '--config=core.editor=calc', '-u', '--force', '-f', '-D'];
const SHELL = ['a;calc', 'a&calc', 'a&&calc', 'a|calc', '`calc`', '$(calc)', 'a\ncalc', 'a\r\ncalc', '%COMSPEC%', 'a>pwned.txt', 'a<b', 'a"b', "a'b", '^calc', 'a b', '!calc'];

test('G option-looking and shell-looking values never act as options or commands', async () => {
  const t = await team('g-args', { third: false });
  write(t.me, 'f.txt', 'f\n');
  const refs = await raw(t.me, ['for-each-ref']);
  const cfg = read(t.me, '.git/config');
  const tried = [];
  for (const v of OPTIONS.concat(SHELL, ['..', 'a/../b', '../../x', 'refs/heads/main', 'main:main', '+main', 'HEAD~1', 'main^{commit}', 'origin/main..main', '@{upstream}', '@{-1}', ':/first', 'stash@{0}'])) {
    tried.push(v);
    for (const [name, call] of [['newBranch', () => git.newBranch({ cwd: t.me, name: v })], ['newBranch from', () => git.newBranch({ cwd: t.me, name: 'safe-name', from: v })],
      ['checkout', () => git.checkout({ cwd: t.me, name: v })], ['deleteBranch', () => git.deleteBranch({ cwd: t.me, name: v, force: true, remote: true })]]) {
      const r = await call();
      if (r.ok) {
        // Git allows a few of these as real branch names (a;calc, a&calc, $(calc)...): then it must be exactly that name
        ok(name === 'newBranch' || name === 'checkout' || name === 'deleteBranch', name + ' accepted ' + JSON.stringify(v));
        if (name === 'newBranch') {
          eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), v, 'a branch with exactly this name');
          await raw(t.me, ['checkout', '-q', 'main']);
          await raw(t.me, ['branch', '-D', '--', v]);
        }
      } else {
        bad(r, null, name + ' ' + JSON.stringify(v));
        if (await rawOk(t.me, ['rev-parse', '--verify', '--quiet', 'refs/heads/safe-name'])) { await raw(t.me, ['checkout', '-q', 'main']); await raw(t.me, ['branch', '-D', 'safe-name']); ok(name === 'newBranch from' && /^(refs\/heads\/main|main)$/.test(v) === false ? false : true, 'safe-name was created from ' + JSON.stringify(v)); }
      }
    }
  }
  eq(await raw(t.me, ['symbolic-ref', '--short', 'HEAD']), 'main', 'still on main');
  eq(await raw(t.me, ['for-each-ref']), refs, 'no ref changed');
  eq(read(t.me, '.git/config'), cfg, 'the repository configuration was not touched');
  ok(!exists(t.me, 'pwned.txt') && !exists(t.me, 'calc'), 'no file was created by an injected option');
  eq(read(t.me, 'f.txt'), 'f\n', 'working file untouched');
  // the same values as commit and stash messages are plain text
  for (const v of ['--amend', '-F /etc/passwd', '--author=Evil <e@x>', '-m x --allow-empty', '$(calc)', '`calc`', '%COMSPEC% /c calc']) {
    write(t.me, 'f.txt', 'f ' + v + '\n');
    const c = good(await git.commit({ cwd: t.me, message: v }), 'commit message ' + v);
    eq(await raw(t.me, ['log', '-1', '--format=%s']), v, 'stored as text');
    eq(await raw(t.me, ['log', '-1', '--format=%an']), 'Me Myself', 'author not changed by the message');
    ok(c.sha, 'sha');
    write(t.me, 'f.txt', 'f again ' + v + '\n');
    good(await git.stash({ cwd: t.me, message: v }), 'stash label ' + v);
    ok((await raw(t.me, ['stash', 'list', '-n', '1', '--format=%gs'])).includes(v), 'stash label stored as text');
    good(await git.unstash({ cwd: t.me }));
    good(await git.commit({ cwd: t.me, message: 'tidy' }));
  }
  // numbers and flags of other calls
  for (const limit of ['--all', '1; calc', -5, 1e9, NaN, null, {}, '0x10']) good(await git.log({ cwd: t.me, limit }), 'log limit ' + String(limit));
  for (const index of ['--index', '0 --force', "0'", '{0}', '@{0}']) bad(await git.unstash({ cwd: t.me, index }), null, 'unstash index ' + index);
  eq(tried.length > 40, true, 'sanity');
}, { serial: true, timeout: 240000 }); // about 230 git calls in a row: 46 s on a quiet machine, over 110 s at 100 % CPU next to 4 other tests

test('G remote addresses: option-like, command transports and odd values are refused before git runs', async () => {
  const d = await mkRepo('g-url');
  const cfg = read(d, '.git/config');
  for (const url of ['--upload-pack=calc', '-oProxyCommand=calc', 'ext::sh -c calc', 'ext::calc', 'fd::17', 'file::ext::calc', 'transport::x', 'https://ok.example/x.git --upload-pack=calc', 'https://ex ample.com/a.git', 'a\nb', 'C:\\does\\not\\exist',
    'relative/path', '..\\..\\x', 'javascript:alert(1)', 'data:text/plain,x', 'x'.repeat(2001), '', '   ', null, undefined, 5, {}, ['https://a/b'], 'ssh://-oProxyCommand=calc/x', 'git@-oProxyCommand=calc:x/y.git', '-u@host:x/y']) {
    const r = await git.setRemote({ cwd: d, url });
    if (r.ok) ok(false, 'setRemote accepted ' + JSON.stringify(url));
    bad(r, null, 'setRemote ' + JSON.stringify(String(url).slice(0, 60)));
    bad(await git.clone({ url, dir: path.join(BASE, 'g-url-clone-target') }), null, 'clone ' + JSON.stringify(String(url).slice(0, 60)));
  }
  eq(read(d, '.git/config'), cfg, 'nothing was written to the configuration');
  ok(!fs.existsSync(path.join(BASE, 'g-url-clone-target')), 'no clone folder was created');
  for (const target of ['relative', '', null, 'x\u0000y', '..\\up']) bad(await git.clone({ url: d, dir: target }), null, 'clone into ' + String(target));
});

test('G git:diff only shows files inside the project', async () => {
  const d = await mkRepo('g-diff');
  write(d, 'inside.txt', 'in\n');
  const outside = path.join(BASE, 'g-outside-secret.txt');
  fs.writeFileSync(outside, 'TOP-SECRET-OUTSIDE\n');
  const rel = path.relative(d, outside);
  for (const p of ['../g-outside-secret.txt', rel, rel.replace(/\\/g, '/'), outside, outside.replace(/\\/g, '/'), 'sub/../../g-outside-secret.txt', 'C:\\Windows\\win.ini', 'C:/Windows/System32/drivers/etc/hosts', '/etc/passwd', '\\\\127.0.0.1\\c$\\Windows\\win.ini',
    '.git/config', '.git\\config', '.GIT/config', '.git', '.git/', './.git/HEAD', 'sub/../.git/config', '.', '', './', '..', 'a\u0000b', null, undefined, 5, {}, ['inside.txt'], 'C:', 'C:inside.txt', '\\inside.txt', '~/x', '%USERPROFILE%\\.gitconfig', '$HOME/.gitconfig']) {
    const r = await git.diff({ cwd: d, path: p });
    const s = JSON.stringify(r);
    ok(s.indexOf('TOP-SECRET-OUTSIDE') === -1 && !/\[core\]|repositoryformatversion|ref: refs/.test(s) && !/for 16-bit app support|localhost name resolution/i.test(s), 'diff leaked a file for path ' + JSON.stringify(p) + ': ' + s.slice(0, 300));
    if (r.ok) eq(r.rows.length, 0, 'an accepted odd path shows nothing: ' + JSON.stringify(p));
    else bad(r, null, 'diff ' + JSON.stringify(p));
  }
  // pathspec magic and option-like paths are literal file names
  for (const p of [':(glob)**', ':/', ':!inside.txt', '*.txt', '--output=pwned.txt', '--no-index', '-R', '--ext-diff']) {
    const r = await git.diff({ cwd: d, path: p });
    ok(r.ok ? r.rows.length === 0 : typeof r.error === 'string', 'magic path ' + p + ' -> ' + JSON.stringify(r).slice(0, 200));
  }
  ok(!exists(d, 'pwned.txt'), '--output as a path wrote nothing');
  eq(good(await git.diff({ cwd: d, path: 'inside.txt' })).rows.length, 2, 'a normal path still works');
  eq(good(await git.diff({ cwd: d, path: '.\\inside.txt' })).rows.length, 2, 'a harmless ./ prefix works');
});

test('G cwd: Windows folder, a file, a UNC path, a 4000-char string and other bad folders', async () => {
  const d = await mkRepo('g-cwd');
  write(d, 'file.txt', 'x\n');
  const cases = [['C:\\Windows', 'windows'], [path.join(d, 'file.txt'), 'file'], ['\\\\127.0.0.1\\zs-no-such-share\\x', 'unc'], ['\\\\?\\C:\\Windows', 'devicepath'], ['x'.repeat(4000), 'long'], ['C:\\' + 'y\\'.repeat(2000), 'longpath'],
    ['', 'empty'], ['   ', 'blank'], ['relative\\folder', 'relative'], ['.', 'dot'], ['..', 'dotdot'], ['C:', 'drive-relative'], ['Z:\\nope', 'missing'], ['C:\\Windows\\..\\Windows\\System32\\config', 'system'], ['a\u0000b', 'nul'],
    ['CON', 'device'], ['NUL', 'device'], ['file:///C:/Windows', 'url'], [null, 'null'], [undefined, 'undefined'], [42, 'number'], [{}, 'object'], [[d], 'array'], [true, 'bool']];
  const calls = (cwd) => [['info', () => git.info({ cwd })], ['diff', () => git.diff({ cwd, path: 'file.txt' })], ['branches', () => git.branches({ cwd })], ['log', () => git.log({ cwd })], ['commit', () => git.commit({ cwd, message: 'm' })],
    ['init', () => git.init({ cwd })], ['stash', () => git.stash({ cwd })], ['discard', () => git.discard({ cwd })], ['push', () => git.push({ cwd })], ['fetch', () => git.fetch({ cwd })], ['setRemote', () => git.setRemote({ cwd, url: d })],
    ['newBranch', () => git.newBranch({ cwd, name: 'x' })], ['abortMerge', () => git.abortMerge({ cwd })], ['remoteCheck', () => git.remoteCheck({ cwd })], ['gh:prs', () => gh.prs({ cwd })], ['gh:createPr', () => gh.createPr({ cwd, title: 't' })],
    ['gh:mergePr', () => gh.mergePr({ cwd, number: 1 })], ['gh:connectRepo', () => gh.connectRepo({ cwd, nameWithOwner: 'a/b' })], ['gh:createRepo', () => gh.createRepo({ cwd, name: 'ok-name' })]];
  let slowest = 0;
  // In real folders outside the test area (C:\Windows) only calls that cannot write anything are made.
  const READ_ONLY = ['info', 'diff', 'branches', 'log', 'remoteCheck', 'gh:prs'];
  for (const [cwd, kind] of cases) {
    const real = kind === 'windows' || kind === 'system' || kind === 'devicepath';
    for (const [name, call] of calls(cwd)) {
      if (real && !READ_ONLY.includes(name)) continue;
      const [r, ms] = await timed(12000, name + ' with cwd ' + kind, call);
      slowest = Math.max(slowest, ms);
      if (kind === 'windows' || kind === 'system' || kind === 'devicepath') {
        // a real folder that is not a project: reads say "not a repository", nothing may be written there
        ok(r && (r.ok === false || r.isRepo === false || (name === 'gh:prs' && r.noRemote)), name + ' in ' + String(cwd) + ' -> ' + JSON.stringify(r).slice(0, 200));
        if (r.ok === false) ok(typeof r.error === 'string' && r.error.length < 600, 'message');
        continue;
      }
      bad(r, null, name + ' with cwd ' + kind);
      ok(r.error.length < 400, name + ' with cwd ' + kind + ': the message does not echo a huge path (' + r.error.length + ' chars)');
      ok(!r.isRepo, 'no repository reported');
    }
  }
  ok(!exists(d, 'file.txt/.git') && !exists(d, 'relative'), 'nothing was created for the bad folders');
  eq(good(await git.info({ cwd: d })).files.length, 1, 'the real project is untouched');
  return 'slowest answer ' + slowest + ' ms';
}, { serial: true, timeout: 110000 });

test('G credentials in a remote address never come back: masked in every answer and error', async () => {
  const SECRET = 'secrettoken';
  const TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  const d = await mkRepo('g-secret');
  write(d, 'a.txt', 'a\n');
  await rawCommit(d, 'second');
  // port 9 on this computer: refused at once, nothing leaves the machine
  const url = 'http://user:' + SECRET + '@127.0.0.1:9/team/site.git';
  const all = [];
  const keep = (label, r) => { all.push([label, r]); return r; };
  const set = keep('setRemote', good(await git.setRemote({ cwd: d, url })));
  eq(set.url, 'http://***@127.0.0.1:9/team/site.git', 'setRemote answers with the masked address');
  const i = keep('info', good(await git.info({ cwd: d })));
  eq(i.remoteUrl, 'http://***@127.0.0.1:9/team/site.git', 'info masks the address');
  keep('remoteCheck', good(await git.remoteCheck({ cwd: d })));
  for (const [name, call] of [['fetch', () => git.fetch({ cwd: d })], ['pull', () => git.pull({ cwd: d })], ['push', () => git.push({ cwd: d })], ['sync', () => git.sync({ cwd: d })],
    ['commit and push', async () => { write(d, 'b.txt', 'b\n'); return git.commit({ cwd: d, message: 'c', push: true }); }], ['delete online', () => git.deleteBranch({ cwd: d, name: 'gone', remote: true, force: true })],
    ['clone', () => git.clone({ url, dir: path.join(BASE, 'g-secret-clone') })], ['setRemote again', () => git.setRemote({ cwd: d, url: url.replace(SECRET, SECRET + '2') })],
    ['gh:createRepo', () => gh.createRepo({ cwd: d, name: 'ok-name' })], ['gh:connectRepo', () => gh.connectRepo({ cwd: d, nameWithOwner: 'acme/site' })],
    ['connectUrl', () => gh._internal.connectUrl(d, 'http://other:' + SECRET + '@127.0.0.1:9/x.git', true)], ['gh:prs', () => gh.prs({ cwd: d })], ['gh:createPr', () => gh.createPr({ cwd: d, title: 't' })],
    ['branches', () => git.branches({ cwd: d })], ['log', () => git.log({ cwd: d })]]) {
    const [r, ms] = await timed(20000, name, call);
    keep(name, r);
    ok(ms < 20000, name + ' was quick');
  }
  for (const [label, r] of all) noSecret(r, SECRET, label);
  ok(all.filter(([, r]) => r && r.ok === false).length >= 6, 'the network calls really failed and produced error text to check');
  ok(all.some(([, r]) => r && typeof r.detail === 'string' && /127\.0\.0\.1:9/.test(r.detail)), 'the error details do mention the address, so there was text to check');
  // Git itself drops the password from its own messages; Studio masks again on top. Prove Studio's layer with raw text:
  noSecret(await G.explain({ code: 128, stdout: '', stderr: "fatal: unable to access '" + url + "/': Failed to connect" }, d), SECRET, 'explain with the raw address');
  // a token as the user name, and other token shapes anywhere in git output
  await raw(d, ['remote', 'set-url', 'origin', 'http://' + TOKEN + '@127.0.0.1:9/x.git']);
  for (const call of [() => git.info({ cwd: d }), () => git.fetch({ cwd: d }), () => git.push({ cwd: d }), () => git.remoteCheck({ cwd: d })]) noSecret(await call(), TOKEN, 'token as user name');
  await raw(d, ['remote', 'set-url', 'origin', 'http://127.0.0.1:9/x.git?access_token=' + SECRET + '&x=1']);
  for (const call of [() => git.info({ cwd: d }), () => git.fetch({ cwd: d }), () => git.remoteCheck({ cwd: d })]) noSecret(await call(), SECRET, 'token in the query string');
  // a second remote with credentials, and a push address that differs from the fetch address
  await raw(d, ['remote', 'set-url', 'origin', 'http://127.0.0.1:9/clean.git']);
  await raw(d, ['remote', 'set-url', '--push', 'origin', 'http://pusher:' + SECRET + '@127.0.0.1:9/push.git']);
  await raw(d, ['remote', 'add', 'backup', 'http://b:' + SECRET + '@127.0.0.1:9/backup.git']);
  for (const call of [() => git.info({ cwd: d }), () => git.push({ cwd: d }), () => git.fetch({ cwd: d }), () => git.remoteCheck({ cwd: d }), () => git.branches({ cwd: d })]) noSecret(await call(), SECRET, 'push address / second remote');
  // the audit log and the events get no address at all
  const audits = [];
  const events = [];
  const handlers = new Map();
  git.register((ch, fn) => handlers.set(ch, fn), { emit: (ch, p) => events.push([ch, p]), audit: (a, x) => audits.push([a, x]) });
  await handlers.get('git:push')({ cwd: d });
  await handlers.get('git:sync')({ cwd: d });
  await handlers.get('git:deleteBranch')({ cwd: d, name: 'x', remote: true });
  noSecret(audits, SECRET, 'audit log');
  noSecret(events, SECRET, 'events');
  ok(audits.length >= 3, 'audited');
  // explain() and mask() directly, with realistic git output
  const samples = ["fatal: unable to access 'https://bob:" + SECRET + "@github.com/a/b.git/': Could not resolve host: github.com", 'remote: Invalid username or token. ' + TOKEN, "fatal: Authentication failed for 'https://x-access-token:" + TOKEN + "@github.com/a/b.git/'",
    'error: RPC failed; Authorization: Bearer ' + SECRET + SECRET, 'warning: url has password=' + SECRET, "fatal: could not read Password for 'https://" + TOKEN + "@github.com': terminal prompts disabled"];
  for (const s of samples) {
    const e = await G.explain({ code: 128, stdout: '', stderr: s }, d);
    noSecret(e, SECRET, 'explain: ' + s.slice(0, 30));
    noSecret(e, TOKEN, 'explain token: ' + s.slice(0, 30));
    bad(e, null, 'explained');
  }
}, { timeout: 100000 });

function hook(dirPath, name, marker) {
  fs.mkdirSync(dirPath, { recursive: true });
  // forward slashes, no CRLF: Git for Windows runs these through its own sh
  fs.writeFileSync(path.join(dirPath, name), '#!/bin/sh\necho ' + name + ' >> "' + marker.replace(/\\/g, '/') + '"\nexit 0\n', { mode: 0o755 });
}
const ran = (marker) => (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').split(/\r?\n/).filter(Boolean) : []);

test('G hostile repository configuration: what runs when a folder is merely opened, and what runs on an action', async () => {
  const t = await team('g-hostile', { third: false, files: { 'f.txt': lines(5), 'img.dat': 'data\n' } });
  const d = t.me;
  const marker = path.join(BASE, 'g-hostile-marker.txt');
  const tool = (name) => { const f = path.join(BASE, 'g-hostile-' + name + '.sh'); fs.writeFileSync(f, '#!/bin/sh\necho ' + name + ' >> "' + marker.replace(/\\/g, '/') + '"\nexit 0\n', { mode: 0o755 }); return f.replace(/\\/g, '/'); };
  await raw(d, ['config', 'core.fsmonitor', tool('fsmonitor')]);
  await raw(d, ['config', 'core.pager', tool('pager')]);
  await raw(d, ['config', 'core.editor', tool('editor')]);
  await raw(d, ['config', 'sequence.editor', tool('seqeditor')]);
  await raw(d, ['config', 'diff.external', tool('extdiff')]);
  await raw(d, ['config', 'protocol.ext.allow', 'always']);
  await raw(d, ['config', 'core.sshCommand', tool('ssh')]);
  await raw(d, ['config', 'diff.evil.textconv', tool('textconv')]);
  await raw(d, ['config', 'filter.evil.clean', tool('filterclean') + ' ; cat']);
  await raw(d, ['config', 'filter.evil.smudge', tool('filtersmudge') + ' ; cat']);
  await raw(d, ['config', 'alias.status', '!' + tool('alias')]);
  await raw(d, ['config', 'credential.helper', '!' + tool('credhelper')]);
  write(d, '.gitattributes', '*.dat diff=evil\n*.flt filter=evil\n');
  const hooks = ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'post-checkout', 'post-merge', 'pre-push', 'pre-rebase', 'post-rewrite', 'pre-auto-gc', 'post-index-change', 'reference-transaction', 'pre-merge-commit', 'fsmonitor-watchman'];
  for (const h of hooks) hook(path.join(d, '.git', 'hooks'), h, marker);
  write(d, 'f.txt', lines(5) + 'edit\n');
  write(d, 'img.dat', 'data changed\n');
  write(d, 'new.txt', 'new\n');

  // proof that this machine would run the planted program: plain git, without Studio's switches
  fs.rmSync(marker, { force: true });
  await raw(d, ['status', '--porcelain']);
  const plain = ran(marker);
  ok(plain.includes('fsmonitor'), 'control: plain "git status" runs the planted core.fsmonitor program on this machine (ran: ' + plain.join(',') + ')');

  // 1. merely opening the folder: info, branches, log, diffs, remoteCheck, gh:prs
  fs.rmSync(marker, { force: true });
  good(await git.info({ cwd: d }));
  good(await git.branches({ cwd: d }));
  good(await git.log({ cwd: d, limit: 20 }));
  good(await git.diff({ cwd: d, path: 'f.txt' }));
  good(await git.diff({ cwd: d, path: 'img.dat' }));
  good(await git.diff({ cwd: d, path: 'new.txt' }));
  good(await git.remoteCheck({ cwd: d }));
  await gh.prs({ cwd: d });
  for (let k = 0; k < 3; k++) good(await git.info({ cwd: d }));
  const onOpen = ran(marker);
  eq(onOpen, [], 'NOTHING runs when a folder is only looked at (info, branches, log, diff)');


  // 2. actions
  const seen = {};
  const act = async (label, fn) => { fs.rmSync(marker, { force: true }); const r = await fn(); seen[label] = [...new Set(ran(marker))]; return r; };
  good(await act('commit', () => git.commit({ cwd: d, message: 'with hooks' })));
  ok(seen.commit.includes('pre-commit') && seen.commit.includes('commit-msg'), 'commit runs the project\'s own commit hooks (expected): ' + seen.commit.join(','));
  ok(!seen.commit.includes('editor') && !seen.commit.includes('pager'), 'commit never opens the configured editor or pager');
  good(await act('newBranch', () => git.newBranch({ cwd: d, name: 'hostile-topic' })));
  good(await act('checkout', () => git.checkout({ cwd: d, name: 'main' })));
  write(d, 'f.txt', lines(5) + 'edit\nstash me\n');
  good(await act('stash', () => git.stash({ cwd: d })));
  good(await act('unstash', () => git.unstash({ cwd: d })));
  good(await act('discard', () => git.discard({ cwd: d })));
  good(await act('fetch', () => git.fetch({ cwd: d })));
  good(await act('push', () => git.push({ cwd: d })));
  good(await act('pull', () => git.pull({ cwd: d })));
  good(await act('undo refused', async () => { const r = await git.undoCommit({ cwd: d }); return r.ok ? r : { ok: true }; }));
  good(await act('deleteBranch', () => git.deleteBranch({ cwd: d, name: 'hostile-topic', force: true })));
  const everything = [...new Set(Object.values(seen).flat())];
  for (const never of ['fsmonitor', 'pager', 'editor', 'seqeditor', 'extdiff', 'textconv', 'alias', 'fsmonitor-watchman', 'ssh', 'credhelper']) ok(!everything.includes(never), never + ' never runs through Studio, whatever the action (seen: ' + JSON.stringify(seen) + ')');
  ok(seen.push.includes('pre-push'), 'push runs pre-push (expected): ' + seen.push.join(','));
  // 2b. a clean filter from the folder's own configuration is the one thing Git runs while only reading:
  // a tracked file with that filter, changed on disk, is passed through the filter to see whether it differs.
  write(d, 'x.flt', 'filtered\n');
  await raw(d, ['add', '-A']);
  await raw(d, ['commit', '-q', '-m', 'a filtered file']);
  await sleep(1100);
  write(d, 'x.flt', 'filtered and changed on disk\n');
  fs.rmSync(marker, { force: true });
  good(await git.info({ cwd: d }));
  good(await git.diff({ cwd: d, path: 'x.flt' }));
  const onFilter = [...new Set(ran(marker))].filter((x) => /^filter/.test(x));
  if (onFilter.length) note('FINDING hostile config: a filter.<name>.clean command from the folder\'s own .git/config (with a matching .gitattributes line and a tracked, modified file) DOES run during git:info / git:diff of a freshly opened folder (ran: ' + onFilter.join(', ') + '). It cannot be switched off without breaking Git LFS, which works the same way. Only a folder that already carries a prepared .git/config can do this: a clone never brings one.');
  else note('hostile config: filter.<name>.clean did not run on git:info / git:diff');
  await raw(d, ['checkout', '-q', '--', 'x.flt']);
  note('hostile config, what ran per action: ' + Object.entries(seen).map(([k, v]) => k + ' -> ' + (v.length ? v.join('+') : 'nothing')).join('; '));

  // 3. ext:: transport already written into the configuration, with protocol.ext.allow=always
  await raw(d, ['remote', 'set-url', 'origin', 'ext::sh ' + tool('exttransport')]);
  fs.rmSync(marker, { force: true });
  for (const [name, call] of [['fetch', () => git.fetch({ cwd: d })], ['pull', () => git.pull({ cwd: d })], ['push', () => git.push({ cwd: d })], ['sync', () => git.sync({ cwd: d })]]) {
    const [r] = await timed(10000, name + ' over ext::', call);
    bad(r, null, name + ' over an ext:: address');
  }
  good(await git.info({ cwd: d }));
  eq(ran(marker).filter((x) => x === 'exttransport'), [], 'an ext:: address in the configuration never runs its command through Studio');
  // control: the same fetch with plain git does run it
  await rawOk(d, ['fetch', 'origin']);
  ok(ran(marker).includes('exttransport'), 'control: plain "git fetch" runs the ext:: command on this machine');

  // 4. core.sshCommand with an ssh address: runs only when the person fetches or pushes
  await raw(d, ['remote', 'set-url', 'origin', 'ssh://git@127.0.0.1:9/x.git']);
  delete process.env.GIT_SSH_COMMAND;
  try {
    fs.rmSync(marker, { force: true });
    good(await git.info({ cwd: d }));
    good(await git.branches({ cwd: d }));
    eq(ran(marker).filter((x) => x === 'ssh'), [], 'core.sshCommand does not run on info');
    const [f] = await timed(15000, 'fetch over ssh with a planted sshCommand', () => git.fetch({ cwd: d }));
    bad(f, null, 'fetch through a fake ssh program');
    const sshRan = ran(marker).includes('ssh');
    note('hostile config: core.sshCommand from the folder\'s own .git/config ' + (sshRan ? 'DOES run when the person presses Fetch / Pull / Push on an ssh address (Git behaviour; never on a mere git:info). ' : 'did not run on fetch. ') + 'Studio leaves it alone because teams use it to pick their SSH key.');
  } finally {
    process.env.GIT_SSH_COMMAND = 'zs-no-ssh-in-tests';
  }
}, { serial: true, timeout: 110000 });

test('G core.hooksPath and includes pointing outside: nothing runs on open', async () => {
  const d = await mkRepo('g-hookspath');
  const marker = path.join(BASE, 'g-hookspath-marker.txt');
  const outside = path.join(BASE, 'g-evil-hooks');
  for (const h of ['pre-commit', 'post-checkout', 'post-index-change', 'reference-transaction']) hook(outside, h, marker);
  await raw(d, ['config', 'core.hooksPath', outside.replace(/\\/g, '/')]);
  const inc = path.join(BASE, 'g-included.gitconfig');
  fs.writeFileSync(inc, '[core]\n\tfsmonitor = ' + path.join(BASE, 'nope.sh').replace(/\\/g, '/') + '\n');
  await raw(d, ['config', 'include.path', inc.replace(/\\/g, '/')]);
  write(d, 'a.txt', 'a\n');
  good(await git.info({ cwd: d }));
  good(await git.branches({ cwd: d }));
  good(await git.log({ cwd: d }));
  good(await git.diff({ cwd: d, path: 'a.txt' }));
  eq(ran(marker), [], 'no hook runs on open');
  good(await git.commit({ cwd: d, message: 'c' }));
  ok(ran(marker).includes('pre-commit'), 'the configured hooks run on commit (expected)');
});

test('G the automated-test guard: remote actions only run for local folders', async () => {
  const t = await team('g-guard', { third: false });
  const mk = (ctx) => { const h = new Map(); git.register((ch, fn) => h.set(ch, fn), ctx); return (ch, p) => h.get(ch)(p); };
  const keep = { live: process.env.ZOT_STUDIO_ALLOW_LIVE, local: process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT };
  delete process.env.ZOT_STUDIO_ALLOW_LIVE;
  try {
    const call = mk({ testing: true, emit() {}, audit() {} });
    delete process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT;
    write(t.me, 'a.txt', 'a\n');
    for (const [ch, p] of [['git:push', {}], ['git:pull', {}], ['git:fetch', {}], ['git:sync', {}], ['git:commit', { message: 'm', push: true }], ['git:deleteBranch', { name: 'x', remote: true }]]) {
      const r = await call(ch, { cwd: t.me, ...p });
      eq([r.ok, r.testBlocked], [false, true], ch + ' is blocked in tests without the local-git switch');
    }
    eq(await raw(t.me, ['rev-list', '--count', 'HEAD']), '1', 'the blocked commit-and-push did not even commit');
    good(await call('git:commit', { cwd: t.me, message: 'local commit is fine' }));
    process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT = '1';
    good(await call('git:push', { cwd: t.me }), 'a local folder remote is allowed');
    eq(good(await call('git:remoteCheck', { cwd: t.me })).local, true, 'remoteCheck says local');
    // any address that is not a local folder stays blocked, also when only the push address or a rewrite rule is remote
    for (const setup of [['remote', 'set-url', 'origin', 'https://github.com/acme/site.git'], ['remote', 'set-url', 'origin', 'git@github.com:acme/site.git'], ['remote', 'set-url', 'origin', 'ssh://git@host/x.git'],
      ['remote', 'set-url', 'origin', 'file://' + t.origin.replace(/\\/g, '/')], ['remote', 'set-url', 'origin', '\\\\127.0.0.1\\share\\x.git']]) {
      await raw(t.me, setup);
      eq(good(await call('git:remoteCheck', { cwd: t.me })).local, false, 'not local: ' + setup[3]);
      for (const ch of ['git:push', 'git:fetch', 'git:pull', 'git:sync']) eq((await call(ch, { cwd: t.me })).testBlocked, true, ch + ' blocked for ' + setup[3]);
    }
    await raw(t.me, ['remote', 'set-url', 'origin', t.origin]);
    await raw(t.me, ['remote', 'set-url', '--push', 'origin', 'https://github.com/acme/site.git']);
    eq((await call('git:push', { cwd: t.me })).testBlocked, true, 'a remote push address is noticed');
    await raw(t.me, ['config', '--unset', 'remote.origin.pushurl']);
    await raw(t.me, ['config', 'url.https://github.com/.insteadOf', t.origin.slice(0, 10)]);
    eq((await call('git:fetch', { cwd: t.me })).testBlocked, true, 'an insteadOf rule that redirects to a server is noticed');
    await raw(t.me, ['config', '--unset', 'url.https://github.com/.insteadOf']);
    await raw(t.me, ['remote', 'add', 'second', 'https://example.com/x.git']);
    eq((await call('git:fetch', { cwd: t.me })).testBlocked, true, 'a second, real remote is noticed');
    await raw(t.me, ['remote', 'remove', 'second']);
    good(await call('git:fetch', { cwd: t.me }), 'local again');
    // the real app (testing false) is not affected
    const real = mk({ testing: false, emit() {}, audit() {} });
    good(await real('git:fetch', { cwd: t.me }));
  } finally {
    if (keep.live === undefined) delete process.env.ZOT_STUDIO_ALLOW_LIVE; else process.env.ZOT_STUDIO_ALLOW_LIVE = keep.live;
    if (keep.local === undefined) delete process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT; else process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT = keep.local;
  }
}, { serial: true });
