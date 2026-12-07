// b2 suite, part F: pull requests and repository creation, up to the network boundary.
// gh is either "not installed" (test override) or a scripted stand-in (tools/tests/b2-gh.cs). The real gh is never run.
import fs from 'node:fs';
import path from 'node:path';
import { git, gh, G, test, ok, eq, bad, good, raw, rawOk, mkRepo, mkBare, team, write, read, exists, note, dir, fakeGh, noSecret, timed, ROOT } from './git2-lib.mjs';

/** Runs fn with gh replaced: false = not installed, or the path of the scripted gh. Always restores. */
// Afterwards gh is "not installed" again: the override is never removed, so the real gh cannot be reached.
// Tests that use this are serial, because the override is one global value.
async function withGh(value, fn) {
  ok(value === false || String(value).toLowerCase().startsWith(ROOT.toLowerCase()), 'only the scripted gh may be used: ' + value);
  G.exeOverride.gh = value;
  gh._internal.clearCache();
  try { return await fn(); } finally {
    G.exeOverride.gh = false;
    gh._internal.clearCache();
  }
}
/** A repository whose origin LOOKS like GitHub. It is never fetched or pushed in these tests. */
async function githubRepo(label, url) {
  const d = await mkRepo(label);
  await raw(d, ['remote', 'add', 'origin', url || 'https://github.com/acme/site.git']);
  return d;
}

const SAMPLE_PRS = () => {
  const run = (conclusion, status = 'COMPLETED') => ({ __typename: 'CheckRun', name: 'build', status, conclusion });
  const ctx = (state) => ({ __typename: 'StatusContext', context: 'ci/deploy', state });
  const list = [
    { number: 101, title: 'Add contact form', headRefName: 'feature/contact-form', isDraft: false, url: 'https://github.com/acme/site/pull/101', author: { login: 'b2-tester' }, reviewDecision: 'APPROVED', statusCheckRollup: [run('SUCCESS'), run('SKIPPED'), run('NEUTRAL'), ctx('SUCCESS')] },
    { number: 102, title: 'Break the build', headRefName: 'fix/oops', isDraft: false, url: 'https://github.com/acme/site/pull/102', author: { login: 'ana' }, reviewDecision: 'CHANGES_REQUESTED', statusCheckRollup: [run('SUCCESS'), run('FAILURE'), run('', 'IN_PROGRESS')] },
    { number: 103, title: 'Still running', headRefName: 'chore/deps', isDraft: false, url: 'https://github.com/acme/site/pull/103', author: { login: 'dependabot' }, reviewDecision: 'REVIEW_REQUIRED', statusCheckRollup: [run('SUCCESS'), run('', 'QUEUED'), ctx('PENDING')] },
    { number: 104, title: 'Draft idea', headRefName: 'wip/idea', isDraft: true, url: 'https://github.com/acme/site/pull/104', author: { login: 'B2-Tester' }, reviewDecision: '', statusCheckRollup: [] },
    { number: 105, title: 'No checks at all', headRefName: 'docs/readme', isDraft: false, url: 'https://github.com/acme/site/pull/105', author: { login: 'ben' }, reviewDecision: null, statusCheckRollup: null },
    { number: 106, title: 'Timed out', headRefName: 'slow', isDraft: false, url: 'https://github.com/acme/site/pull/106', author: null, reviewDecision: 'APPROVED', statusCheckRollup: [run('TIMED_OUT')] },
    { number: 107, title: 'Cancelled', headRefName: 'cancelled', isDraft: false, url: 'https://github.com/acme/site/pull/107', author: {}, statusCheckRollup: [run('CANCELLED'), ctx('ERROR')] },
    { number: 108, title: 'Line one\nLine two <script>alert(1)</script>', headRefName: 'x'.repeat(180), isDraft: false, url: 'https://github.com/acme/site/pull/108', author: { login: 'eve' }, reviewDecision: 'SOMETHING_NEW', statusCheckRollup: [ctx('EXPECTED')] },
  ];
  for (let n = 200; n < 242; n++) list.push({ number: n, title: 'Bulk PR ' + n, headRefName: 'bulk/' + n, isDraft: n % 7 === 0, url: 'https://github.com/acme/site/pull/' + n, author: { login: n % 2 ? 'ana' : 'b2-tester' }, reviewDecision: n % 3 ? 'REVIEW_REQUIRED' : 'APPROVED', statusCheckRollup: [run(n % 5 === 0 ? 'FAILURE' : 'SUCCESS')] });
  return list;
};

test('F mapping functions with realistic sample JSON: many PRs, failing and pending checks, drafts', async () => {
  const mapped = gh.mapPrs(SAMPLE_PRS(), 'b2-tester');
  eq(mapped.length, 50, 'all 50 mapped');
  const by = (n) => mapped.find((p) => p.number === n);
  eq([by(101).checks, by(101).review, by(101).mine, by(101).draft, by(101).branch], ['passing', 'approved', true, false, 'feature/contact-form'], 'passing, approved, mine');
  eq([by(102).checks, by(102).review, by(102).mine], ['failing', 'changes_requested', false], 'one failure wins over success and running');
  eq([by(103).checks, by(103).review], ['pending', 'review_required'], 'queued and pending');
  eq([by(104).checks, by(104).draft, by(104).mine, by(104).review], ['none', true, true, 'none'], 'draft, no checks, login compared without case');
  eq([by(105).checks, by(105).review], ['none', 'none'], 'null rollup and null review');
  eq([by(106).checks, by(106).author, by(106).mine], ['failing', '', false], 'timed out is failing; missing author');
  eq(by(107).checks, 'failing', 'cancelled / error status is failing');
  eq([by(108).checks, by(108).review], ['pending', 'none'], 'unknown states are pending, unknown review is none');
  ok(by(108).title.includes('<script>'), 'titles are data, not markup (the UI must render them as text)');
  eq(mapped.filter((p) => p.draft).length, 1 + 6, 'drafts counted');
  eq(mapped.filter((p) => p.checks === 'failing').length, 3 + 9, 'failing counted');
  ok(mapped.every((p) => typeof p.number === 'number' && typeof p.title === 'string' && typeof p.url === 'string' && ['passing', 'failing', 'pending', 'none'].includes(p.checks)), 'every row has the contract shape');
  // hostile and broken input never throws
  for (const junk of [null, undefined, 'x', 5, {}, [null, 5, 'x', {}, { number: 'NaN' }, { number: 3, statusCheckRollup: 'x' }, { number: 4, statusCheckRollup: [null, 5, {}] }, { number: 5, author: 'str', title: 7, headRefName: null, url: null }]]) {
    const r = gh.mapPrs(junk, 'me');
    ok(Array.isArray(r), 'mapPrs survives ' + JSON.stringify(junk));
    ok(r.every((p) => ['passing', 'failing', 'pending', 'none'].includes(p.checks) && typeof p.title === 'string'), 'shape after junk');
  }
  eq(gh.mapPrs(SAMPLE_PRS(), null).filter((p) => p.mine).length, 0, 'without a user nothing is "mine"');
  eq(gh.mapPrs(SAMPLE_PRS(), '').filter((p) => p.mine).length, 0, 'an empty user never matches the missing author');
  // checks
  for (const [rollup, want] of [[[], 'none'], [[{}], 'pending'], [[{ status: 'COMPLETED', conclusion: 'SUCCESS' }], 'passing'], [[{ status: 'completed', conclusion: 'failure' }], 'failing'], [[{ status: 'COMPLETED', conclusion: 'ACTION_REQUIRED' }], 'failing'],
    [[{ status: 'COMPLETED', conclusion: 'STARTUP_FAILURE' }], 'failing'], [[{ status: 'COMPLETED', conclusion: 'STALE' }], 'failing'], [[{ status: 'WAITING' }], 'pending'], [[{ state: 'FAILURE' }], 'failing'], [[{ state: 'success' }], 'passing'], [[null, undefined], 'none']]) {
    eq(gh.mapChecks(rollup), want, 'mapChecks ' + JSON.stringify(rollup));
  }
  // repositories
  const repos = gh.mapRepos([[{ nameWithOwner: 'acme/site', isPrivate: true, description: 'The site', updatedAt: '2026-01-02T00:00:00Z', url: 'https://github.com/acme/site' }, { nameWithOwner: 'acme/old', isPrivate: false, description: null, updatedAt: '2020-01-01T00:00:00Z', url: 'u' }],
    [{ nameWithOwner: 'ACME/SITE', isPrivate: false, updatedAt: '2030-01-01T00:00:00Z' }, { nameWithOwner: 'org/tool', updatedAt: 'not a date' }, null, { name: 'no owner' }], null, 'junk'], '');
  eq(repos.map((r) => r.nameWithOwner), ['acme/site', 'acme/old', 'org/tool'], 'merged, de-duplicated without case, newest first, junk skipped');
  eq(gh.mapRepos([[{ nameWithOwner: 'acme/site', description: 'Marketing' }, { nameWithOwner: 'x/y', description: 'the SITE tool' }, { nameWithOwner: 'z/z' }]], 'site').map((r) => r.nameWithOwner).sort(), ['acme/site', 'x/y'], 'filter by name or description');
  // auth text
  eq(gh.parseAuthStatus('github.com\n  \u2713 Logged in to github.com account octo-cat (keyring)\n  - Active account: true\n'), 'octo-cat', 'new gh format');
  eq(gh.parseAuthStatus('github.com\n  \u2713 Logged in to github.com as old-style (oauth_token)\n'), 'old-style', 'old gh format');
  eq(gh.parseAuthStatus('github.com\n  \u2713 Logged in to github.com account second (keyring)\n  - Active account: false\n  \u2713 Logged in to github.com account first (keyring)\n  - Active account: true\n'), 'first', 'the active account wins');
  eq(gh.parseAuthStatus('You are not logged into any GitHub hosts. To log in, run: gh auth login'), null, 'logged out');
  eq(gh.parseAuthStatus('enterprise.example\n  Logged in to enterprise.example account corp (keyring)\n  - Active account: true\n'), 'corp', 'another host is used when it is the only one');
  for (const junk of [null, undefined, '', 5, {}]) eq(gh.parseAuthStatus(junk), null, 'junk auth text');
}, { serial: true });

test('F no remote, non-GitHub remotes: nothing is asked of GitHub', async () => {
  const fake = await fakeGh('noremote');
  if (!fake) return 'SKIPPED: no C# compiler on this machine to build the scripted gh';
  await withGh(fake.exe, async () => {
    const origin = await mkBare('f-local-origin');
    const noRemote = await mkRepo('f-noremote');
    const local = await mkRepo('f-localremote');
    good(await git.setRemote({ cwd: local, url: origin }));
    const gitlab = await githubRepo('f-gitlab', 'https://gitlab.com/acme/site.git');
    const bitbucket = await githubRepo('f-bitbucket', 'git@bitbucket.org:acme/site.git');
    const lookalike = await githubRepo('f-lookalike', 'https://github.com.evil.example/acme/site.git');
    const lookalike2 = await githubRepo('f-lookalike2', 'https://evil.example/github.com/acme/site.git');
    const enterprise = await githubRepo('f-enterprise', 'https://github.mycorp.example/acme/site.git');
    const plain = dir('f-plain');
    for (const [label, d] of [['no remote', noRemote], ['local folder remote', local], ['gitlab', gitlab], ['bitbucket', bitbucket], ['look-alike host', lookalike], ['github.com only in the path', lookalike2], ['enterprise host', enterprise], ['plain folder', plain]]) {
      eq(good(await git.info({ cwd: d })).github, null, label + ': not seen as GitHub');
      eq(await gh.prs({ cwd: d }), { ok: true, prs: [], noRemote: true }, label + ': prs is empty');
      const cp = bad(await gh.createPr({ cwd: d, title: 'x' }), d === plain ? 'notRepo' : 'noRemote', label + ': createPr');
      ok(/not connected to a GitHub|not a Git project/i.test(cp.error), cp.error);
      bad(await gh.mergePr({ cwd: d, number: 5 }), 'noRemote', label + ': mergePr');
    }
    eq(fake.calls().filter((c) => !/^auth status/.test(c)), [], 'gh was never asked to list, create or merge anything');
    // every GitHub address form is recognised
    for (const [url, want] of [['https://github.com/acme/site.git', 'acme/site'], ['https://github.com/acme/site', 'acme/site'], ['git@github.com:acme/site.git', 'acme/site'], ['ssh://git@github.com/acme/site.git', 'acme/site'], ['https://user:pw@github.com/acme/my.site.git', 'acme/my.site'],
      ['https://www.github.com/Acme/Site/', 'Acme/Site'], ['git://github.com/a/b', 'a/b'], ['https://github.com/acme', null], ['https://github.com/acme/site/extra', null], ['https://github.com/-bad/site', 'x'], ['https://github.com/acme/site.git?x=1', 'acme/site'], ['github.com/acme/site', null], ['', null], [null, null]]) {
      const p = gh.parseGithubUrl(url);
      if (want === 'x') continue;
      eq(p ? p.owner + '/' + p.name : null, want, 'parseGithubUrl ' + url);
    }
  });
}, { serial: true });

test('F gh not installed: status, lists and every action say so plainly', async () => {
  const d = await githubRepo('f-nogh');
  await withGh(false, async () => {
    const s = good(await gh.status({}));
    eq([s.installed, s.loggedIn, s.user, s.missing], [false, false, null, 'gh'], 'status');
    ok(/cli\.github\.com/.test(s.hint), 'the hint says where to get it: ' + s.hint);
    for (const [name, call] of [['prs', () => gh.prs({ cwd: d })], ['repos', () => gh.repos({})], ['createPr', () => gh.createPr({ cwd: d, title: 'T' })], ['mergePr', () => gh.mergePr({ cwd: d, number: 3 })], ['createRepo', async () => gh.createRepo({ cwd: await mkRepo('f-nogh-new'), name: 'new-site' })], ['login', () => gh.login({}, { testing: false })]]) {
      const [r, ms] = await timed(5000, name + ' without gh', call);
      const e = bad(r, 'missing', name + ' without gh');
      ok(/GitHub CLI is not installed/i.test(e.error) && /cli\.github\.com/.test(e.error), name + ': ' + e.error);
      ok(ms < 5000, 'fast');
    }
    // git itself keeps working without gh
    write(d, 'a.txt', 'a\n');
    good(await git.commit({ cwd: d, message: 'works without gh' }));
  });
}, { serial: true });

test('F gh installed but logged out: status and every action ask for a sign-in, nothing is created', async () => {
  const fake = await fakeGh('loggedout');
  if (!fake) return 'SKIPPED: no C# compiler on this machine to build the scripted gh';
  fake.mode('loggedout');
  const d = await githubRepo('f-loggedout');
  const fresh = await mkRepo('f-loggedout-new');
  const plain = dir('f-loggedout-plain');
  await withGh(fake.exe, async () => {
    const s = good(await gh.status({}));
    eq([s.installed, s.loggedIn, s.user], [true, false, null], 'status');
    eq(good(await gh.status({})).loggedIn, false, 'asked again (a signed-out answer is not cached)');
    ok(fake.calls().filter((c) => /^auth status/.test(c)).length >= 2, 'two status checks reached gh');
    for (const [name, call] of [['prs', () => gh.prs({ cwd: d })], ['repos', () => gh.repos({})], ['createPr', () => gh.createPr({ cwd: d, title: 'T' })], ['mergePr', () => gh.mergePr({ cwd: d, number: 3 })],
      ['createRepo', () => gh.createRepo({ cwd: fresh, name: 'new-site' })], ['createRepo in a plain folder', () => gh.createRepo({ cwd: plain, name: 'new-site' })]]) {
      const e = bad(await call(), 'loggedOut', name + ' signed out');
      ok(/not signed in to GitHub/i.test(e.error) && /Settings/.test(e.error), name + ': ' + e.error);
    }
    ok(!exists(plain, '.git'), 'a refused createRepo did not turn the plain folder into a repository');
    ok(!(await rawOk(fresh, ['config', '--get', 'remote.origin.url'])), 'no origin was added');
    eq(fake.calls().filter((c) => !/^auth status/.test(c)), [], 'gh was only ever asked for the sign-in status');
    // signing in is noticed at once, without restarting
    fake.mode('loggedin');
    const s2 = good(await gh.status({}));
    eq([s2.loggedIn, s2.user], [true, 'b2-tester'], 'sign-in noticed');
    noSecret(s2, 'gho_', 'status never carries the token line');
  });
}, { serial: true });

test('F signed in (scripted gh): PR list, create and merge up to the boundary', async () => {
  const fake = await fakeGh('loggedin');
  if (!fake) return 'SKIPPED: no C# compiler on this machine to build the scripted gh';
  fake.mode('loggedin');
  fake.prs(SAMPLE_PRS());
  const d = await githubRepo('f-signedin');
  await withGh(fake.exe, async () => {
    const r = good(await gh.prs({ cwd: d }));
    eq(r.prs.length, 50, '50 pull requests listed');
    eq(r.prs.filter((p) => p.mine).length, 2 + 21, 'mine is worked out from the signed-in account');
    const call = fake.calls().find((c) => /^pr list/.test(c));
    ok(/-R acme\/site/.test(call) && /--limit 50/.test(call), 'asked for the right repository: ' + call);
    // broken answers
    fake.set('gh-prs.json', 'this is not json');
    bad(await gh.prs({ cwd: d }), null, 'unreadable answer');
    fake.set('gh-prs.json', '{"not":"a list"}');
    bad(await gh.prs({ cwd: d }), null, 'answer that is not a list');
    fake.set('gh-prs.json', '[]');
    eq(good(await gh.prs({ cwd: d })).prs, [], 'no pull requests');
    // createPr: every refusal happens before gh is asked to create anything
    const before = fake.calls().length;
    bad(await gh.createPr({ cwd: d, title: '' }), null, 'no title');
    bad(await gh.createPr({ cwd: d, title: ' \n\t ' }), null, 'blank title');
    const onMain = bad(await gh.createPr({ cwd: d, title: 'From main' }), 'onDefaultBranch', 'on the main branch');
    ok(/new branch/i.test(onMain.error), onMain.error);
    await raw(d, ['checkout', '-q', '--detach']);
    bad(await gh.createPr({ cwd: d, title: 'Detached' }), 'detached', 'detached');
    await raw(d, ['checkout', '-q', 'main']);
    const unborn = await mkRepo('f-unborn', { commit: false });
    await raw(unborn, ['remote', 'add', 'origin', 'https://github.com/acme/site.git']);
    bad(await gh.createPr({ cwd: unborn, title: 'Nothing yet' }), null, 'no commits');
    eq(fake.calls().slice(before).filter((c) => /^pr create/.test(c)), [], 'gh pr create was never reached by the refused calls');
    // mergePr: numbers are validated before gh is called
    for (const number of [0, -1, 2.5, '7', '7; calc', '--admin', null, undefined, NaN, Infinity, 1e12, {}, [7]]) {
      const m = await gh.mergePr({ cwd: d, number });
      if (number === '7') continue; // a numeric string is accepted as 7
      bad(m, null, 'mergePr ' + String(number));
    }
    eq(fake.calls().filter((c) => /^pr merge/.test(c) && !/^pr merge 7 /.test(c)), [], 'no merge call for bad numbers');
    // the merge command itself: squash, the right repository, delete-branch only when asked, never --admin or --auto
    fake.set('gh-merge.txt', 'ok');
    const before2 = fake.calls().length;
    const m1 = good(await gh.mergePr({ cwd: d, number: 12 }));
    ok(/#12 was merged/.test(m1.message) && !/deleted/.test(m1.message), m1.message);
    const m2 = good(await gh.mergePr({ cwd: d, number: 13, deleteBranch: true }));
    ok(/branch was deleted/.test(m2.message), m2.message);
    good(await gh.mergePr({ cwd: d, number: 14, deleteBranch: 'yes' }));
    const merges = fake.calls().slice(before2).filter((c) => /^pr merge/.test(c));
    eq(merges, ['pr merge 12 -R acme/site --squash', 'pr merge 13 -R acme/site --squash --delete-branch', 'pr merge 14 -R acme/site --squash'], 'exact merge commands');
    fake.set('gh-merge.txt', null);
    const fail = bad(await gh.mergePr({ cwd: d, number: 15 }), null, 'merge that gh refuses');
    ok(!/fake gh/.test(fail.error) || fail.error.length < 400, fail.error);
    // credentials in the address never reach an answer
    await raw(d, ['remote', 'set-url', 'origin', 'https://user:secrettoken@github.com/acme/site.git']);
    for (const call2 of [() => gh.prs({ cwd: d }), () => gh.mergePr({ cwd: d, number: 15 }), () => gh.createPr({ cwd: d, title: 'x' }), () => gh.createRepo({ cwd: d, name: 'other' }), () => gh.connectRepo({ cwd: d, nameWithOwner: 'acme/other' })]) noSecret(await call2(), 'secrettoken', 'gh call with credentials in origin');
    ok(fake.calls().every((c) => !c.includes('secrettoken')), 'the credentials were never passed to gh either');
  });
}, { serial: true });

test('F createRepo and connectRepo: refused before anything is created when the project is already connected', async () => {
  const fake = await fakeGh('create');
  if (!fake) return 'SKIPPED: no C# compiler on this machine to build the scripted gh';
  fake.mode('loggedin');
  const origin = await mkBare('f-create-origin');
  const d = await mkRepo('f-create');
  good(await git.setRemote({ cwd: d, url: origin }));
  await withGh(fake.exe, async () => {
    const r = bad(await gh.createRepo({ cwd: d, name: 'new-site', private: true }), 'hasOrigin', 'createRepo with an origin');
    ok(/already connected/i.test(r.error), r.error);
    const c = bad(await gh.connectRepo({ cwd: d, nameWithOwner: 'acme/site' }), 'hasOrigin', 'connectRepo with another origin');
    ok(/replace/i.test(c.error), c.error);
    eq(await raw(d, ['config', '--get', 'remote.origin.url']), origin, 'origin untouched');
    for (const name of ['', 'has space', '-dash', '--public', 'a/b', '..', '.', 'x'.repeat(101), 'caf\u00e9', 'a;b', 'a&b', '$(x)', null, 7, {}]) bad(await gh.createRepo({ cwd: await mkRepo('f-name'), name }), 'invalidName', 'repo name ' + String(name));
    for (const owner of ['bad owner', '-x', 'a/b', 'x'.repeat(40), '--org']) bad(await gh.createRepo({ cwd: d, name: 'fine', owner }), 'invalidName', 'owner ' + owner);
    eq(fake.calls().filter((x) => /^repo create/.test(x)), [], 'gh repo create was never reached');
    // The create command itself, against the scripted gh (it refuses, so nothing exists anywhere):
    const fresh = await mkRepo('f-create-fresh');
    const made = await gh.createRepo({ cwd: fresh, name: 'new-site', private: false, description: 'Line one\nline two --public' });
    bad(made, null, 'the scripted gh refuses to create');
    const cmd = fake.calls().find((x) => /^repo create/.test(x));
    ok(/^repo create new-site --public --source \. --remote origin --description=Line one line two --public --push$/.test(cmd), 'exact create command: ' + cmd);
    ok(!(await rawOk(fresh, ['config', '--get', 'remote.origin.url'])), 'a failed creation leaves no origin behind');
    const priv = await mkRepo('f-create-private');
    await gh.createRepo({ cwd: priv, name: 'secret-site' });
    ok(/^repo create secret-site --private /.test(fake.calls().filter((x) => /^repo create/.test(x)).pop()), 'private is the default');
  });
  note('NOT VERIFIED live: gh:createRepo, gh:connectRepo fetch from github.com, gh:createPr and gh:mergePr against the real GitHub. Verified here: every refusal before the network, and the exact gh command lines against a scripted gh.exe.');
}, { serial: true });
