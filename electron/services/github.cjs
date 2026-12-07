'use strict';
// Zot Studio: GitHub service. Every `gh:*` channel from docs/CONTRACT.md, through the `gh` CLI.
// gh and git are only ever started through execFile with an args array. Tokens are never read:
// gh keeps them in the system keyring and this file never asks gh to print one.

const path = require('path');
const { spawn } = require('child_process');
const gitSvc = require('./git.cjs');

const G = gitSvc._internal;
const { fail, mask } = { fail: G.fail, mask: gitSvc.mask };
const T_LOCAL = G.T_LOCAL;
const T_NET = G.T_NET;
const CACHE_MS = 30000;
const PR_FIELDS = 'number,title,headRefName,isDraft,url,author,reviewDecision,statusCheckRollup';
const REPO_FIELDS = 'nameWithOwner,isPrivate,description,updatedAt,url';
const MSG_SIGN_IN = 'You are not signed in to GitHub. Sign in to GitHub in Settings, then try again.';

// ---------------------------------------------------------------- pure helpers

function repoNameError(name) {
  if (typeof name !== 'string' || !name) return 'Type a name for the repository.';
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) return 'A repository name can only contain letters, numbers, dots, dashes and underscores (100 characters at most, no spaces).';
  if (name === '.' || name === '..' || name[0] === '-') return 'This repository name is not allowed. Start it with a letter or a number.';
  return null;
}
function isValidRepoName(name) { return repoNameError(name) === null; }

function ownerError(owner) {
  if (typeof owner !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) return 'This GitHub account or organization name is not valid.';
  return null;
}

/** 'owner/name' -> { owner, name }, or null when it is not in that exact form. */
function parseNameWithOwner(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('/');
  if (parts.length !== 2) return null;
  if (ownerError(parts[0]) || repoNameError(parts[1])) return null;
  return { owner: parts[0], name: parts[1] };
}
function isValidNameWithOwner(value) { return parseNameWithOwner(value) !== null; }

/** statusCheckRollup -> 'passing' | 'failing' | 'pending' | 'none' */
function mapChecks(rollup) {
  if (!Array.isArray(rollup) || !rollup.length) return 'none';
  let failing = false;
  let pending = false;
  let seen = 0;
  for (const c of rollup) {
    if (!c || typeof c !== 'object') continue;
    seen++;
    const up = (v) => String(v || '').toUpperCase();
    if (c.state !== undefined && c.status === undefined) { // StatusContext
      const s = up(c.state);
      if (s === 'FAILURE' || s === 'ERROR') failing = true;
      else if (s !== 'SUCCESS') pending = true;
      continue;
    }
    const status = up(c.status); // CheckRun
    const conclusion = up(c.conclusion);
    if (status && status !== 'COMPLETED') { pending = true; continue; }
    if (['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'].indexOf(conclusion) !== -1) failing = true;
    else if (!conclusion) pending = true;
  }
  if (!seen) return 'none';
  if (failing) return 'failing';
  if (pending) return 'pending';
  return 'passing';
}

/** reviewDecision -> 'approved' | 'changes_requested' | 'review_required' | 'none' */
function mapReview(decision) {
  const d = String(decision || '').toUpperCase();
  if (d === 'APPROVED') return 'approved';
  if (d === 'CHANGES_REQUESTED') return 'changes_requested';
  if (d === 'REVIEW_REQUIRED') return 'review_required';
  return 'none';
}

/** Raw `gh pr list --json` array -> the contract's PR rows. */
function mapPrs(list, user) {
  if (!Array.isArray(list)) return [];
  const me = typeof user === 'string' ? user.toLowerCase() : '';
  const out = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const login = p.author && typeof p.author.login === 'string' ? p.author.login : '';
    out.push({
      number: Number(p.number) || 0,
      title: String(p.title || ''),
      branch: String(p.headRefName || ''),
      draft: !!p.isDraft,
      checks: mapChecks(p.statusCheckRollup),
      review: mapReview(p.reviewDecision),
      url: String(p.url || ''),
      mine: !!me && login.toLowerCase() === me,
      author: login,
    });
  }
  return out;
}

/** Raw `gh repo list --json` arrays -> merged, de-duplicated, newest first, filtered. */
function mapRepos(lists, query) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (!r || typeof r.nameWithOwner !== 'string') continue;
      const key = r.nameWithOwner.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ nameWithOwner: r.nameWithOwner, private: !!r.isPrivate, description: String(r.description || ''), updatedAt: String(r.updatedAt || ''), url: String(r.url || '') });
    }
  }
  out.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || (a.nameWithOwner < b.nameWithOwner ? -1 : 1));
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return out;
  return out.filter((r) => r.nameWithOwner.toLowerCase().indexOf(q) !== -1 || r.description.toLowerCase().indexOf(q) !== -1);
}

/** The account name from `gh auth status` text (new and old gh formats). */
function parseAuthStatus(text) {
  const accounts = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /Logged in to (\S+) (?:account|as) ([A-Za-z0-9-]+)/.exec(line);
    if (m) { cur = { host: m[1], user: m[2], active: null }; accounts.push(cur); continue; }
    const a = /Active account:\s*(true|false)/.exec(line);
    if (a && cur) cur.active = a[1] === 'true';
  }
  const usable = accounts.filter((x) => x.active !== false);
  const pick = usable.find((x) => x.host === 'github.com' && x.active) || usable.find((x) => x.host === 'github.com') || usable[0];
  return pick ? pick.user : null;
}

function safeJson(text) {
  try { return JSON.parse(text); } catch (_) { return null; }
}

// ---------------------------------------------------------------- running gh

function gh(args, opts) {
  const file = G.exe('gh');
  if (!file) return Promise.resolve({ code: -1, stdout: '', stderr: '', spawnError: 'ENOENT', timedOut: false, overflow: false });
  return G.run(file, args, Object.assign({ timeout: T_NET }, opts || {}));
}

/** Turns a failed gh run into { ok: false, error, detail, ...flags }. */
function explainGh(res) {
  const detail = G.detailOf(res);
  const raw = String(res.stderr || '') + '\n' + String(res.stdout || '');
  const t = raw.toLowerCase();
  const out = (error, extra) => Object.assign({ ok: false, error }, extra || {}, { detail });
  if (res.spawnError === 'ENOENT') return Object.assign(G.missing('gh'), { detail });
  if (res.timedOut) return out('GitHub took too long to answer. Check your internet connection and try again.', { timedOut: true });
  if (/gh auth login|not logged in|authentication required|bad credentials|http 401|authentication token|token .* invalid|gh_token/.test(t)) return out(MSG_SIGN_IN, { loggedOut: true, auth: true });
  if (/name already exists on this account|already exists on this account/.test(t)) return out('You already have a repository with this name on GitHub. Pick another name.', { exists: true });
  if (/a pull request for branch .* already exists/.test(t)) {
    const m = /https:\/\/github\.com\/[^\s]+\/pull\/(\d+)/.exec(raw);
    return out('There is already a pull request for this branch.', { exists: true, url: m ? m[0] : undefined, number: m ? Number(m[1]) : undefined });
  }
  if (/no commits between|head sha can't be blank|must first push the current branch/.test(t)) return out('This branch has no new commits to propose. Commit and push your changes first.', { nothingToPropose: true });
  if (/saml|sso/.test(t) && /authoriz|enforce/.test(t)) return out('Your organization needs you to authorize GitHub sign-in (SSO). Sign in to GitHub again in Settings.', { auth: true });
  if (/rate limit/.test(t)) return out('GitHub is limiting requests right now. Wait a few minutes and try again.', { rateLimited: true });
  if (/not mergeable|merge conflict|conflicts? must be resolved|is in a dirty state/.test(t)) return out('This pull request has conflicts with the main branch. Resolve them on the branch first, then merge.', { conflict: true });
  if (/required status check|checks? (have|has) (not|failed)|review is required|approving review|base branch policy|protected branch|rule violations|merge queue/.test(t)) return out('GitHub does not allow merging this pull request yet. It still needs passing checks or an approval.', { blocked: true });
  if (/already merged|was already merged/.test(t)) return out('This pull request is already merged.', { alreadyMerged: true });
  if (/pull request .* is closed|is a draft|still a draft|draft/.test(t) && /merge/.test(t)) return out('This pull request is a draft or closed, so it cannot be merged yet.', { blocked: true });
  if (/could not resolve to a (repository|pullrequest|pull request)|no pull requests? found|http 404|not found/.test(t)) return out('This was not found on GitHub, or you do not have access to it.', { notFound: true });
  if (/http 403|resource not accessible|must have (admin|push|write)|permission|forbidden/.test(t)) return out('Your GitHub account is not allowed to do this. Ask the owner of the repository for access.', { forbidden: true });
  if (/dial tcp|no such host|could not resolve host|connection refused|network is unreachable|i\/o timeout|tls handshake|error connecting|connection reset|eof$/m.test(t)) return out('Could not reach GitHub. Check your internet connection and try again.', { network: true });
  if (/no git remotes found|none of the git remotes|not a git repository/.test(t)) return out('This project is not connected to a GitHub repository yet.', { noRemote: true });
  const first = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] || '';
  const clean = mask(first.replace(/^(error|fatal|x|!|failed to)[:\s]+/i, '')).slice(0, 300);
  return out(clean ? 'GitHub could not finish this: ' + clean : 'GitHub could not finish this. Please try again.');
}

function safe(fn) {
  return async function (payload, ctx) {
    try {
      return await fn(payload && typeof payload === 'object' ? payload : {}, ctx);
    } catch (e) {
      return fail('Something went wrong while talking to GitHub. Please try again.', { detail: mask(String((e && e.stack) || e)).slice(0, 2000) });
    }
  };
}

// ---------------------------------------------------------------- cache (30 s)

const cache = new Map();
function cached(key, loader, keep) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < CACHE_MS) return hit.promise;
  const entry = { at: now, promise: null };
  entry.promise = Promise.resolve().then(loader).then((value) => {
    if (keep && !keep(value) && cache.get(key) === entry) cache.delete(key); // do not keep failures
    return value;
  }, (err) => {
    if (cache.get(key) === entry) cache.delete(key);
    throw err;
  });
  cache.set(key, entry);
  return entry.promise;
}
function clearCache() { cache.clear(); }

// ---------------------------------------------------------------- gh:status

const status = safe(async (p) => {
  if (p.fresh === true) cache.delete('status');
  if (!G.exe('gh')) return { ok: true, installed: false, loggedIn: false, user: null, missing: 'gh', hint: G.MSG.noGh };
  // a signed-out answer is not cached, so the UI notices a fresh sign-in at once
  return cached('status', async () => {
    const r = await gh(['auth', 'status', '--hostname', 'github.com'], { timeout: T_LOCAL });
    if (r.spawnError === 'ENOENT') return { ok: true, installed: false, loggedIn: false, user: null, missing: 'gh', hint: G.MSG.noGh };
    const user = parseAuthStatus(r.stdout + '\n' + r.stderr);
    if (r.code === 0 && user) return { ok: true, installed: true, loggedIn: true, user };
    const res = { ok: true, installed: true, loggedIn: false, user: null };
    if (r.timedOut) res.hint = 'GitHub sign-in could not be checked in time.';
    else if (user) res.hint = 'Your GitHub sign-in has expired. Sign in again.';
    return res;
  }, (v) => v.loggedIn);
});

/** null when gh is ready to use, otherwise the failure to return. */
async function ghReady() {
  if (!G.exe('gh')) return { fail: G.missing('gh') };
  const s = await status({});
  if (!s.installed) return { fail: G.missing('gh') };
  if (!s.loggedIn) return { fail: fail(MSG_SIGN_IN, { loggedOut: true }) };
  return { user: s.user };
}

// ---------------------------------------------------------------- gh:repos

const repos = safe(async (p) => {
  let limit = Number(p.limit);
  if (!Number.isFinite(limit) || limit < 1) limit = 100;
  limit = Math.min(1000, Math.floor(limit));
  const ready = await ghReady();
  if (ready.fail) return ready.fail;
  if (p.fresh === true) cache.delete('repos:' + limit);
  const loaded = await cached('repos:' + limit, async () => {
    const [mine, orgs] = await Promise.all([
      gh(['repo', 'list', '--json', REPO_FIELDS, '--limit', String(limit)]),
      gh(['api', 'user/orgs', '--jq', '.[].login']),
    ]);
    if (mine.code !== 0) return explainGh(mine);
    const lists = [safeJson(mine.stdout) || []];
    const orgNames = orgs.code === 0 ? orgs.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => !ownerError(s)).slice(0, 30) : [];
    const perOrg = await Promise.all(orgNames.map((org) => gh(['repo', 'list', org, '--json', REPO_FIELDS, '--limit', String(limit)])));
    for (const r of perOrg) {
      if (r.code !== 0) continue; // an org that refuses (SSO, permissions) must not hide the others
      const list = safeJson(r.stdout);
      if (list) lists.push(list);
    }
    return { ok: true, all: mapRepos(lists, '') };
  }, (v) => v.ok);
  if (!loaded.ok) return loaded;
  const q = typeof p.query === 'string' ? p.query.slice(0, 200) : '';
  return { ok: true, repos: mapRepos([loaded.all.map((r) => ({ nameWithOwner: r.nameWithOwner, isPrivate: r.private, description: r.description, updatedAt: r.updatedAt, url: r.url }))], q) };
});

// ---------------------------------------------------------------- gh:prs

/** { root, github } for a folder; github is null when origin is not on GitHub. */
async function githubOf(p) {
  const o = await G.openRepo(p);
  if (o.fail) return { fail: o.fail };
  if (!o.root) return { root: null, github: null };
  const rm = await G.remoteMap(o.root);
  const remote = G.pickRemote(rm);
  const github = remote ? gitSvc.parseGithubUrl(rm.urls[remote]) : null;
  return { root: o.root, github, remote };
}

const prs = safe(async (p) => {
  const g = await githubOf(p);
  if (g.fail) return g.fail;
  if (!g.github) return { ok: true, prs: [], noRemote: true };
  const ready = await ghReady();
  if (ready.fail) return ready.fail;
  const r = await gh(['pr', 'list', '-R', g.github.owner + '/' + g.github.name, '--json', PR_FIELDS, '--limit', '50'], { cwd: g.root });
  if (r.code !== 0) return explainGh(r);
  const list = safeJson(r.stdout);
  if (!Array.isArray(list)) return fail('GitHub sent an answer that could not be read. Please try again.');
  return { ok: true, prs: mapPrs(list, ready.user) };
});

// ---------------------------------------------------------------- gh:createRepo

function cleanText(v, max) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}

const createRepo = safe(async (p) => {
  const badCwd = G.checkCwd(p.cwd);
  if (badCwd) return fail(badCwd);
  const badName = repoNameError(p.name);
  if (badName) return fail(badName, { invalidName: true });
  if (p.owner != null && p.owner !== '') { const bo = ownerError(p.owner); if (bo) return fail(bo, { invalidName: true }); }
  if (!G.exe('git')) return G.missing('git');
  const o = await G.openRepo(p);
  if (o.fail) return o.fail;
  const key = o.root || o.cwd;
  return G.enqueue(key, async () => {
    let root = o.root;
    if (root) {
      const rm = await G.remoteMap(root);
      if (rm.names.indexOf('origin') !== -1) {
        return fail('This project is already connected to an online repository (' + mask(rm.urls.origin) + '). Disconnect it first, or connect a different folder.', { exists: true, hasOrigin: true });
      }
    }
    const ready = await ghReady();
    if (ready.fail) return ready.fail;
    let initialized = false;
    if (!root) {
      const made = await G._init(o.cwd);
      if (!made.ok) return made;
      root = o.cwd;
      initialized = true;
    }
    const hasCommits = await G.hasHead(root);
    const full = (p.owner ? p.owner + '/' : '') + p.name;
    const args = ['repo', 'create', full, p.private === false ? '--public' : '--private', '--source', '.', '--remote', 'origin'];
    const description = cleanText(p.description, 350).replace(/\r?\n/g, ' ');
    if (description) args.push('--description=' + description);
    if (hasCommits) args.push('--push');
    const r = await gh(args, { cwd: root });
    cache.forEach((_, k) => { if (k.indexOf('repos:') === 0) cache.delete(k); });
    const rm = await G.remoteMap(root);
    const parsed = rm.urls.origin ? gitSvc.parseGithubUrl(rm.urls.origin) : null;
    const m = /https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)/.exec(r.stdout + '\n' + r.stderr);
    const nameWithOwner = parsed ? parsed.owner + '/' + parsed.name : m ? m[1] + '/' + m[2].replace(/\.git$/, '') : null;
    const url = nameWithOwner ? 'https://github.com/' + nameWithOwner : null;
    if (r.code !== 0) {
      const e = explainGh(r);
      if (parsed) {
        // the repository exists and origin is set, only the upload failed
        return Object.assign(e, { error: 'The repository was created on GitHub, but your files could not be uploaded yet. Use Push to try again. ' + e.error, created: true, url, nameWithOwner, initialized });
      }
      return Object.assign(e, { initialized });
    }
    return {
      ok: true, url, nameWithOwner, pushed: hasCommits, initialized,
      message: hasCommits ? 'Created ' + nameWithOwner + ' on GitHub and uploaded your commits.' : 'Created ' + nameWithOwner + ' on GitHub. Make a first commit, then push to upload your files.',
    };
  });
});

// ---------------------------------------------------------------- gh:connectRepo

/**
 * Points `origin` at `url`, fetches, and reports what is there. Never pushes, never forces.
 * When the fetch fails the remote is put back exactly as it was. Call inside the repo queue.
 */
async function connectUrl(root, url, replace) {
  const bad = G.remoteUrlError(url);
  if (bad) return fail(bad);
  const rm = await G.remoteMap(root);
  const had = rm.names.indexOf('origin') !== -1;
  const oldUrl = had ? rm.urls.origin : null;
  const same = had && oldUrl === url;
  if (had && !same && replace !== true) {
    return fail('This project is already connected to ' + mask(oldUrl) + '. Confirm that you want to replace that connection.', { exists: true, hasOrigin: true, currentUrl: mask(oldUrl) });
  }
  if (!same) {
    const set = await G.git(had ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url], { cwd: root });
    if (set.code !== 0) return G.explain(set, root);
  }
  const f = await G.git(['fetch', '--prune', 'origin'], { cwd: root, timeout: T_NET });
  if (f.code !== 0) {
    if (!same) {
      if (had) await G.git(['remote', 'set-url', 'origin', oldUrl], { cwd: root });
      else await G.git(['remote', 'remove', 'origin'], { cwd: root });
    }
    const e = await G.explain(f, root);
    return Object.assign(e, { error: e.error + ' The project was not connected.' });
  }
  const refs = await G.git(['for-each-ref', '--format=%(refname)', '--count=40', 'refs/remotes/origin'], { cwd: root });
  const remoteRefs = refs.code === 0 ? refs.stdout.split(/\r?\n/).filter((x) => x && x !== 'refs/remotes/origin/HEAD') : [];
  const remoteHasCommits = remoteRefs.length > 0;
  const localHasCommits = await G.hasHead(root);
  let unrelated = false;
  if (remoteHasCommits && localHasCommits) {
    unrelated = true;
    for (const ref of remoteRefs) {
      const mb = await G.git(['merge-base', 'HEAD', ref], { cwd: root });
      if (mb.code === 0 && mb.stdout.trim()) { unrelated = false; break; }
    }
  }
  let message = 'Connected to ' + mask(url) + '.';
  if (unrelated) message += ' Careful: this folder and the online repository have different histories, so they cannot be combined automatically.';
  else if (remoteHasCommits && !localHasCommits) message += ' The online repository already has files. Pull to download them.';
  else if (!remoteHasCommits) message += ' The online repository is empty. Push to upload your commits.';
  return { ok: true, url, remoteHasCommits, localHasCommits, unrelated, replaced: had && !same, message };
}

const connectRepo = safe(async (p) => {
  const nwo = parseNameWithOwner(p.nameWithOwner);
  if (!nwo) return fail('Pick a repository in the form owner/name, for example my-team/website.', { invalidName: true });
  const o = await G.needRepo(p);
  if (o.fail) return o.fail;
  const url = 'https://github.com/' + nwo.owner + '/' + nwo.name + '.git';
  return G.enqueue(o.root, async () => {
    const r = await connectUrl(o.root, url, p.replace === true);
    if (r.ok) r.nameWithOwner = nwo.owner + '/' + nwo.name;
    return r;
  });
});

// ---------------------------------------------------------------- gh:createPr / gh:mergePr

const createPr = safe(async (p) => {
  const title = cleanText(p.title, 256).replace(/\r?\n/g, ' ');
  if (!title) return fail('Type a title for the pull request.');
  const body = cleanText(p.body, 60000);
  const g = await githubOf(p);
  if (g.fail) return g.fail;
  if (!g.root) return fail(G.MSG.notRepo, { notRepo: true });
  if (!g.github) return fail('This project is not connected to a GitHub repository yet.', { noRemote: true });
  const ready = await ghReady();
  if (ready.fail) return ready.fail;
  const info = await gitSvc.info({ cwd: g.root });
  if (!info.ok) return info;
  if (info.detached || !info.branch) return fail(G.MSG.detached, { detached: true });
  if (!info.lastCommit) return fail(G.MSG.noCommits, { noCommits: true });
  if (info.branch === info.defaultBranch) {
    return fail('You are on the main branch (' + info.branch + '). Create a new branch for your changes first, then open the pull request.', { onDefaultBranch: true });
  }
  // gh cannot open a pull request for commits that are not online yet (and may not ask): push first, never forced
  if (!info.upstream || info.ahead > 0) {
    const pushed = await gitSvc.push({ cwd: g.root });
    if (!pushed.ok) return Object.assign(pushed, { error: 'The branch could not be pushed, so no pull request was opened. ' + pushed.error });
  }
  const repo = g.github.owner + '/' + g.github.name;
  const args = ['pr', 'create', '-R', repo, '--head', info.branch, '--title=' + title, '--body=' + body];
  if (p.draft === true) args.push('--draft');
  const r = await gh(args, { cwd: g.root });
  if (r.code !== 0) return explainGh(r);
  const m = /https:\/\/github\.com\/[^\s]+\/pull\/(\d+)/.exec(r.stdout + '\n' + r.stderr);
  if (!m) return fail('The pull request seems to be created, but GitHub did not return its address. Check GitHub.', { detail: G.detailOf(r) });
  return { ok: true, url: m[0], number: Number(m[1]), message: 'Pull request #' + m[1] + ' is open.' };
});

const mergePr = safe(async (p) => {
  const number = Number(p.number);
  if (!Number.isInteger(number) || number < 1 || number > 100000000) return fail('This pull request number is not valid.');
  const g = await githubOf(p);
  if (g.fail) return g.fail;
  if (!g.github) return fail('This project is not connected to a GitHub repository yet.', { noRemote: true });
  const ready = await ghReady();
  if (ready.fail) return ready.fail;
  // -R keeps gh away from the local folder: it never switches or deletes local branches, so local work cannot be lost
  const args = ['pr', 'merge', String(number), '-R', g.github.owner + '/' + g.github.name, '--squash'];
  if (p.deleteBranch === true) args.push('--delete-branch');
  const r = await gh(args, { cwd: g.root });
  if (r.code !== 0) return explainGh(r);
  return { ok: true, message: 'Pull request #' + number + ' was merged.' + (p.deleteBranch === true ? ' Its online branch was deleted.' : ''), number };
});

// ---------------------------------------------------------------- gh:login

let lastLoginAt = 0;
// The sign-in console gets the person's normal environment: nothing that redirects Git's or gh's own files.
function loginEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(GIT_CONFIG|GIT_DIR$|GIT_WORK_TREE$|GH_CONFIG_DIR$|GH_TOKEN$|GITHUB_TOKEN$|GIT_TERMINAL_PROMPT$|GCM_INTERACTIVE$)/i.test(k)) delete env[k];
  return env;
}

/** Opens a terminal running `gh auth login --web`. Only when ctx.testing is exactly false (the real app). */
const login = safe(async (p, ctx) => {
  const file = G.exe('gh');
  if (!file) return G.missing('gh');
  clearCache();
  // A window is opened only by the real app, which says so explicitly. Anything else (tests, a missing or
  // incomplete ctx) must never put a console on the person's screen.
  if (!ctx || ctx.testing !== false) return { ok: true, message: 'Sign-in is skipped in test mode.', skipped: true };
  // One sign-in window at a time: repeated clicks must not stack consoles.
  if (Date.now() - lastLoginAt < 15000) return { ok: true, message: 'The sign-in window is already open. Finish the steps there.', already: true };
  if (process.platform !== 'win32') {
    return fail('Open a terminal and run: gh auth login --web', { manual: true });
  }
  try {
    const comspec = process.env.ComSpec || 'cmd.exe';
    // the title is the first quoted argument of `start`; gh is started by its bare name from its own folder,
    // so no path with spaces has to survive cmd's quoting rules
    const child = spawn(comspec, ['/d', '/c', 'start', 'GitHub sign in', '/D', path.dirname(file), 'cmd.exe', '/k', path.basename(file), 'auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https'], {
      detached: true, stdio: 'ignore', windowsHide: false, env: loginEnv(),
    });
    lastLoginAt = Date.now();
    child.on('error', () => {});
    child.unref();
  } catch (e) {
    return fail('The sign-in window could not be opened. Open a terminal and run: gh auth login --web', { manual: true });
  }
  return { ok: true, message: 'Follow the steps in the window that just opened, then come back here.' };
});

// ---------------------------------------------------------------- IPC wiring

function register(handle, ctx) {
  const emit = (cwd) => {
    try { if (ctx && typeof ctx.emit === 'function' && cwd) ctx.emit('git:changed', { cwd }); } catch (_) { /* never break a call */ }
  };
  const audit = (action, detail) => {
    try { if (ctx && typeof ctx.audit === 'function') ctx.audit(action, detail); } catch (_) { /* never break a call */ }
  };
  const obj = (payload) => (payload && typeof payload === 'object' ? payload : {});
  handle('gh:status', (p) => status(p));
  handle('gh:repos', (p) => repos(p));
  handle('gh:prs', (p) => prs(p));
  handle('gh:createRepo', async (payload) => {
    const p = obj(payload);
    const r = await createRepo(p);
    emit(p.cwd);
    audit('gh:createRepo', { cwd: p.cwd, ok: !!r.ok, nameWithOwner: r.nameWithOwner || null, private: p.private !== false, created: !!(r.ok || r.created) });
    return r;
  });
  handle('gh:connectRepo', async (payload) => {
    const p = obj(payload);
    const r = await connectRepo(p);
    emit(p.cwd);
    audit('gh:connectRepo', { cwd: p.cwd, ok: !!r.ok, nameWithOwner: isValidNameWithOwner(p.nameWithOwner) ? p.nameWithOwner : null, replace: p.replace === true });
    return r;
  });
  handle('gh:createPr', async (payload) => {
    const p = obj(payload);
    const r = await createPr(p);
    emit(p.cwd);
    if (r.ok) audit('gh:createPr', { cwd: p.cwd, ok: true, number: r.number });
    return r;
  });
  handle('gh:mergePr', async (payload) => {
    const p = obj(payload);
    const r = await mergePr(p);
    emit(p.cwd);
    audit('gh:mergePr', { cwd: p.cwd, ok: !!r.ok, number: Number(p.number) || null, deleteBranch: p.deleteBranch === true });
    return r;
  });
  handle('gh:login', async (payload) => {
    const r = await login(obj(payload), ctx);
    if (r.ok && !r.skipped) audit('gh:login', { ok: true });
    return r;
  });
}

module.exports = {
  register,
  status, repos, prs, createRepo, connectRepo, createPr, mergePr, login,
  parseGithubUrl: gitSvc.parseGithubUrl,
  isValidRepoName, repoNameError, isValidNameWithOwner, parseNameWithOwner, mapChecks, mapReview, mapPrs, mapRepos, parseAuthStatus,
  _internal: { connectUrl, explainGh, clearCache, cached, gh },
};
