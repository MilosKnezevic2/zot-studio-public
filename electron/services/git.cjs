'use strict';
// Zot Studio: git service. Every `git:*` channel from docs/CONTRACT.md.
// Rules: git is only ever started through execFile with an args array, never through a shell.
// Nothing here throws across IPC: every exported operation resolves { ok: true, ... } or { ok: false, error }.

const { execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const WIN = process.platform === 'win32';
const T_LOCAL = 20000; // local operations
const T_HOOKS = 120000; // add / commit: may run the project's own hooks or hash large files
const T_NET = 120000; // fetch / pull / push
const T_CLONE = 600000; // clone
const MAX_BUFFER = 64 * 1024 * 1024;
const MAX_FILES = 5000;
const MAX_DIFF_ROWS = 3000;
const MAX_UNTRACKED_COUNTED = 400;
const MAX_UNTRACKED_BYTES = 1024 * 1024;
const MAX_UNTRACKED_DIFF_BYTES = 2 * 1024 * 1024;

const MSG = {
  noGit: 'Git is not installed. Install Git from https://git-scm.com/downloads and restart Zot Studio.',
  noGh: 'GitHub CLI is not installed. Install it from https://cli.github.com and restart Zot Studio.',
  notRepo: 'This folder is not a Git project yet. Turn on Git for this folder first.',
  noRemote: 'This project is not connected to an online repository yet. Connect it to GitHub first.',
  detached: 'You are not on a branch right now (detached HEAD). Switch to a branch first.',
  noCommits: 'This project has no commits yet. Make a first commit, then try again.',
};

// ---------------------------------------------------------------- small helpers

function fail(error, extra) {
  return Object.assign({ ok: false, error }, extra || {});
}

/** Masks anything that looks like a credential. Used on everything that leaves this module as free text. */
// Every pattern here must stay linear: Git output can be megabytes long (a hook that prints minified code), and a
// pattern that rescans a long word from every position froze the main process (32 KB took 1.5 s, 1 MB minutes).
// The look-behind lets an address only start at the beginning of a word; the key words carry no prefix group.
function mask(text) {
  return String(text == null ? '' : text)
    .replace(/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1***@')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{8,}|xox[abprs]-[A-Za-z0-9-]{8,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16})\b/g, '***')
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ***')
    // no word boundary on purpose: access_token=, private_token=, client_secret=, DBPASSWORD= are masked as well
    .replace(/(token|password|passwd|secret|api[_-]?key|authorization)(\s*[=:]\s*)[^\s'"&]{4,}/gi, '$1$2***');
}

function detailOf(res) {
  // only the start is ever shown; masking is done on a generous piece of it so nothing is cut inside a secret
  const raw = String((res && (res.stderr || res.stdout)) || '').slice(0, 100000).trim();
  return mask(raw).slice(0, 2000);
}

const exeCache = {};
const exeOverride = {}; // tests only: name -> path, or false to simulate "not installed"

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch (_) { return false; }
}

/** Finds git / gh once. PATH first, then the standard Windows install folders. Returns null when missing. */
function exe(name) {
  if (Object.prototype.hasOwnProperty.call(exeOverride, name)) return exeOverride[name] || null;
  if (exeCache[name]) return exeCache[name];
  const file = WIN ? name + '.exe' : name;
  const candidates = [];
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    const d = dir.trim().replace(/^"|"$/g, '');
    if (d) candidates.push(path.join(d, file));
  }
  if (WIN) {
    const pf = [process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'], process.env.ProgramW6432].filter(Boolean);
    const local = process.env.LOCALAPPDATA;
    if (name === 'git') {
      for (const p of pf) candidates.push(path.join(p, 'Git', 'cmd', 'git.exe'));
      if (local) candidates.push(path.join(local, 'Programs', 'Git', 'cmd', 'git.exe'));
    } else if (name === 'gh') {
      for (const p of pf) candidates.push(path.join(p, 'GitHub CLI', 'gh.exe'));
      if (local) candidates.push(path.join(local, 'Programs', 'GitHub CLI', 'gh.exe'));
    }
  } else {
    for (const d of ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin']) candidates.push(path.join(d, file));
  }
  for (const c of candidates) {
    if (isFile(c)) { exeCache[name] = c; return c; }
  }
  return null; // not cached: the user may install it while the app is running
}

function missing(name) {
  return fail(name === 'gh' ? MSG.noGh : MSG.noGit, { missing: name });
}

function killTree(child) {
  try {
    if (WIN && child.pid) {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }, () => {});
    } else {
      child.kill('SIGKILL');
    }
  } catch (_) { /* already gone */ }
}

/**
 * Runs an executable. Never rejects, never blocks on input.
 * Resolves { code, stdout, stderr, timedOut, overflow, spawnError }.
 */
function run(file, args, opts) {
  const o = opts || {};
  const timeout = o.timeout || T_LOCAL;
  return new Promise((resolve) => {
    let timedOut = false;
    let timer = null;
    let child;
    const env = Object.assign({}, process.env, {
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GIT_OPTIONAL_LOCKS: '0',
      LC_ALL: 'C',
      GIT_MERGE_AUTOEDIT: 'no',
      GIT_PAGER: '',
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      NO_COLOR: '1',
    }, o.env || {});
    try {
      child = execFile(file, args, {
        cwd: o.cwd || undefined,
        windowsHide: true,
        timeout: timeout + 5000, // backstop; the timer below kills the whole process tree first
        maxBuffer: MAX_BUFFER,
        encoding: 'utf8',
        env,
      }, (err, stdout, stderr) => {
        if (timer) clearTimeout(timer);
        let code = 0;
        let spawnError = null;
        let overflow = false;
        if (err) {
          if (typeof err.code === 'number') code = err.code;
          else {
            code = -1;
            if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') overflow = true;
            else if (typeof err.code === 'string') spawnError = err.code;
            if (err.killed && !overflow) timedOut = true;
          }
        }
        resolve({ code, stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut, overflow, spawnError });
      });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String((e && e.message) || e), timedOut: false, overflow: false, spawnError: (e && e.code) || 'SPAWN' });
      return;
    }
    timer = setTimeout(() => { timedOut = true; killTree(child); }, timeout);
    try {
      if (child.stdin) {
        child.stdin.on('error', () => {});
        child.stdin.end(o.input != null ? String(o.input) : undefined); // always closed: nothing can wait for typing
      }
    } catch (_) { /* ignore */ }
  });
}

/** Runs git with the safe defaults. `literal` treats path arguments literally (no glob magic). */
function git(args, opts) {
  const o = opts || {};
  const file = exe('git');
  if (!file) return Promise.resolve({ code: -1, stdout: '', stderr: '', spawnError: 'ENOENT', timedOut: false, overflow: false });
  // core.fsmonitor and the ext:: transport are the two settings of a folder's own .git/config that make Git start
  // a program just because the folder is looked at or fetched. They are switched off for everything Studio runs.
  const pre = ['-c', 'core.quotepath=false', '-c', 'credential.interactive=false', '-c', 'core.fsmonitor=false', '-c', 'protocol.ext.allow=never'];
  // Without this, Git for Windows silently skips every file whose full path is longer than 260 characters:
  // such files would never show up as changed and would never be committed.
  if (WIN) pre.push('-c', 'core.longpaths=true');
  if (o.literal) pre.unshift('--literal-pathspecs');
  // net: the command talks to another computer, so a timeout there is worth an internet hint (and only there)
  const net = NET_COMMANDS.has(String(args[0] || '')) || (args[0] === 'remote' && /^(set-head|update|prune|show)$/.test(String(args[1] || '')));
  return run(file, pre.concat(args), o).then((r) => Object.assign(r, { net }));
}
const NET_COMMANDS = new Set(['fetch', 'pull', 'push', 'clone', 'ls-remote']);

// ---------------------------------------------------------------- validation

function checkCwd(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return 'No project folder was given.';
  if (cwd.indexOf('\0') !== -1) return 'The project folder path is not valid.';
  if (cwd.length > 1024) return 'The project folder path is too long.';
  // a relative name would be resolved against the folder Zot Studio itself was started from
  if (!path.isAbsolute(cwd)) return 'The project folder path is not valid.';
  const shown = cwd.length > 200 ? cwd.slice(0, 200) + '...' : cwd;
  let st;
  try { st = fs.statSync(cwd); } catch (_) { return 'The project folder does not exist any more: ' + shown; }
  if (!st.isDirectory()) return 'This is a file, not a folder: ' + shown;
  return null;
}

/** Strict branch name check. Returns a human message, or null when the name is fine. */
function branchNameError(name) {
  if (typeof name !== 'string' || !name) return 'Type a branch name.';
  if (name.length > 200) return 'This branch name is too long (200 characters at most).';
  if (name[0] === '-') return 'A branch name cannot start with a dash.';
  if (/[\u0000-\u0020\u007f]/.test(name)) return 'A branch name cannot contain spaces. Use a dash instead, like my-feature.';
  if (name.indexOf('..') !== -1) return 'A branch name cannot contain two dots in a row.';
  if (/[~^:?*[\\]/.test(name)) return 'A branch name cannot contain any of these characters: ~ ^ : ? * [ \\';
  // Git keeps a branch as a file with the same name, and Windows cannot create a file with these characters
  if (WIN && /[<>|"]/.test(name)) return 'On Windows a branch name cannot contain any of these characters: < > | "';
  if (name.indexOf('@{') !== -1 || name === '@' || name === 'HEAD') return 'This branch name is reserved by Git. Pick another one.';
  // a branch called refs/heads/x would be mistaken for the branch x by every later command
  if (/^refs\//i.test(name) || /^(FETCH_HEAD|ORIG_HEAD|MERGE_HEAD|CHERRY_PICK_HEAD)$/.test(name)) return 'This branch name is reserved by Git. Pick another one.';
  if (name[0] === '/' || name[name.length - 1] === '/' || name.indexOf('//') !== -1) return 'A branch name cannot start or end with a slash.';
  if (name[name.length - 1] === '.' || /\.lock(\/|$)/.test(name) || /(^|\/)\./.test(name)) return 'A branch name cannot start or end with a dot, or end with .lock.';
  return null;
}
function isValidBranchName(name) { return branchNameError(name) === null; }

function isProtectedBranch(name, defaultBranch) {
  return name === 'main' || name === 'master' || name === 'default' || /^release\/.+/.test(name) || (!!defaultBranch && name === defaultBranch);
}

const DEFAULT_PROTECTED = ['main', 'master']; // the default of the Studio setting git.protectedBranches
/**
 * The person's own list of protected branches (Studio setting git.protectedBranches): exact names, or a prefix ending
 * in *. Anything that is not a clean list falls back to the default, never to "nothing is protected".
 */
function cleanProtectedList(list) {
  if (!Array.isArray(list)) return DEFAULT_PROTECTED.slice();
  return list.filter((x) => typeof x === 'string' && x.trim() && x.length <= 200).map((x) => x.trim()).slice(0, 200);
}
/** true when the name is protected by Studio's fixed rules or by the person's list. Case-insensitive on Windows. */
function isProtectedFor(name, defaultBranch, list) {
  if (isProtectedBranch(name, defaultBranch)) return true;
  const norm = (s) => (WIN ? String(s).toLowerCase() : String(s));
  const n = norm(name);
  if (WIN && isProtectedBranch(n, defaultBranch ? norm(defaultBranch) : defaultBranch)) return true;
  for (const raw of cleanProtectedList(list)) {
    const p = norm(raw);
    if (p.endsWith('*') ? n.startsWith(p.slice(0, -1)) : n === p) return true;
  }
  return false;
}
// The list travels under a Symbol: a payload that came through IPC (structured clone) can never carry or replace it.
const PROTECTED_LIST = Symbol('protectedBranches');

/** Remote URL check. Blocks option-looking values and transport helpers (ext::, fd::) that can run commands. */
function remoteUrlError(url) {
  if (typeof url !== 'string' || !url.trim()) return 'Type the address of the repository.';
  if (url.length > 2000) return 'This address is too long.';
  if (/[\u0000-\u0020\u007f]/.test(url)) return 'The repository address cannot contain spaces.';
  if (url[0] === '-') return 'This is not a valid repository address.';
  // a host or user that starts with a dash would be read as an option by ssh
  if (/^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?-/i.test(url) || /^-|@-/.test(url.split(/[:/]/)[0] || '') || /^[^/:]*@-/.test(url)) return 'This is not a valid repository address.';
  if (/^(https?|ssh|git|file):\/\/[^\s]+$/i.test(url)) return null;
  if (/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^\s]+$/.test(url)) return null; // git@host:owner/name
  if (url.indexOf('::') === -1 && path.isAbsolute(url) && fs.existsSync(url)) return null; // local folder
  return 'This is not a valid repository address. Use one like https://github.com/owner/name.git';
}

/** owner/name from a GitHub https or ssh URL, with or without .git. null for anything else. */
function parseGithubUrl(url) {
  if (typeof url !== 'string') return null;
  const u = url.trim();
  let m = /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?(?:www\.)?github\.com(?::\d+)?\/([^/\s]+)\/([^/\s?#]+?)(?:\.git)?\/?(?:[?#].*)?$/i.exec(u);
  if (!m) m = /^(?:[^@/\s]+@)?github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(u);
  if (!m) return null;
  if (!/^[A-Za-z0-9-]{1,39}$/.test(m[1]) || !/^[A-Za-z0-9._-]{1,100}$/.test(m[2])) return null;
  return { owner: m[1], name: m[2] };
}

// ---------------------------------------------------------------- errors in plain English

function overwrittenFiles(raw) {
  const out = [];
  let on = false;
  for (const line of raw.split(/\r?\n/)) {
    if (/would be overwritten by/i.test(line)) { on = true; continue; }
    if (on) {
      if (/^\t/.test(line)) out.push(line.trim());
      else on = false;
    }
  }
  return out;
}

function listText(files, max) {
  const n = max || 8;
  if (!files.length) return '';
  const shown = files.slice(0, n).join(', ');
  return files.length > n ? shown + ' and ' + (files.length - n) + ' more' : shown;
}

async function conflictedFiles(root) {
  if (!root) return [];
  const r = await git(['diff', '--name-only', '--diff-filter=U', '-z'], { cwd: root });
  if (r.code !== 0) return [];
  return r.stdout.split('\0').filter(Boolean);
}

/** Turns a failed git run into { ok: false, error, detail, ...flags }. */
async function explain(res, root) {
  const detail = detailOf(res);
  const raw = String(res.stderr || '') + '\n' + String(res.stdout || '');
  const t = raw.toLowerCase();
  const out = (error, extra) => Object.assign({ ok: false, error }, extra || {}, { detail });

  if (res.spawnError === 'ENOENT') return Object.assign(missing('git'), { detail });
  if (res.timedOut) {
    return out(res.net
      ? 'Git took too long and was stopped. Check your internet connection and try again.'
      : 'Git took too long and was stopped. A very large change or a virus scanner can slow it down. Try again.', { timedOut: true });
  }
  if (/cannot lock ref '[^']*': unable to create '[^']*\.lock': (invalid argument|no such file or directory|filename too long)/.test(t)) {
    return out('Windows cannot store a branch with this name. Use letters, numbers, dashes and slashes, and keep it short.', { invalidName: true });
  }
  if (/index\.lock|unable to create '.*\.lock'|another git process seems to be running|cannot lock ref '[^']*': is at [0-9a-f]+ but expected/.test(t)) {
    return out('Another Git program is using this folder. Close it (or wait a moment) and try again.', { locked: true, indexLocked: true });
  }
  // refs/heads/feat cannot exist next to refs/heads/feat/one: Git reports this as a lock problem, but it is a naming clash
  if (/cannot lock ref '[^']*': '[^']*' exists; cannot create/.test(t) || /cannot lock ref '[^']*': there are still refs under/.test(t)) {
    const m = /cannot lock ref '[^']*': 'refs\/heads\/([^']+)' exists/.exec(raw);
    return out('This name clashes with ' + (m ? 'the existing branch ' + m[1] : 'an existing group of branches') + '. A branch and a group of branches (a name followed by a slash) cannot share a name. Pick another name.', { exists: true, nameClash: true });
  }
  // stash messages come first: their output also talks about branches and files that already exist
  if (/could not restore untracked files from stash|already exists, no checkout/.test(t)) {
    const files = [];
    for (const line of raw.split(/\r?\n/)) { const m = /^(.+) already exists, no checkout$/.exec(line.trim()); if (m) files.push(m[1]); }
    return out('Some of the saved files already exist in the folder' + (files.length ? ' (' + listText(files) + ')' : '') + '. Move or delete them, then try again. Your saved changes are still kept.', { stashClash: true, files });
  }
  // a file was being written by another program while Git read it
  if (/short read while indexing|failed to insert into database|unable to index file/.test(t)) {
    const m = /short read while indexing (.+)$/m.exec(raw) || /unable to index file '?([^'\n]+)'?/i.exec(raw);
    return out('A file changed while Git was reading it' + (m ? ' (' + m[1].trim() + ')' : '') + ': another program is writing in this folder right now. Nothing was changed. Wait until it is done, then try again.', { fileBusy: true });
  }
  // a file marked with git add -N (intent to add): Git cannot set changes aside while one exists
  if (/entry '[^']*' not uptodate\. cannot merge/.test(t) && /cannot save the current worktree state/.test(t)) {
    const m = /entry '([^']*)' not uptodate/i.exec(raw);
    return out('The file ' + (m ? m[1] : 'in this folder') + ' is marked to be added later (git add -N), and Git cannot set changes aside while such a file exists. Commit it, or unmark it with git reset in a terminal, then try again. Nothing was changed.', { intentToAdd: true, files: m ? [m[1]] : [] });
  }
  if (/dubious ownership/.test(t)) return out('Git does not trust this folder because it belongs to another Windows user. Ask your admin to add it as a safe folder.');
  if (/not a git repository/.test(t) && !/does not appear to be a git repository/.test(t)) return out(MSG.notRepo, { notRepo: true });
  if (/please tell me who you are|unable to auto-detect email|empty ident name/.test(t)) {
    return out('Git does not know your name and email yet. Set them in Settings, then commit again.', { needsIdentity: true });
  }
  if (/would be overwritten by (checkout|merge|switch)/.test(t)) {
    const files = overwrittenFiles(raw);
    const what = /untracked working tree files/.test(t) ? 'new files that are not saved in Git yet' : 'changes that are not committed yet';
    return out('You have ' + what + (files.length ? ' in ' + listText(files) : '') + ' that would be lost. Commit or stash your changes first, then try again.', { wouldOverwrite: true, files });
  }
  // A refused push is checked before conflicts, and the conflict words are matched as Git prints them: a folder,
  // remote or branch that merely has the word conflict in its name must not turn every error into a merge conflict.
  if (/\[rejected\]|\[remote rejected\]/.test(t) && !/protected branch|gh006|push declined due to repository rule/.test(t)) {
    return out('The online repository has new commits that you do not have yet. Pull first, then push again.', { needsPull: true });
  }
  if (/(^|\n)conflict \(|merge conflict in |automatic merge failed|unmerged files|unmerged paths|unresolved conflict|: needs merge|you have not concluded your merge|fix conflicts|resolve your current index/.test(t)) {
    const files = await conflictedFiles(root);
    return out((files.length ? 'The same lines were changed in two places: ' + listText(files) + '.' : 'There are merge conflicts.') + ' Open these files, keep the version you want, then commit.', { conflict: true, conflicts: files });
  }
  if (/protected branch|gh006|push declined due to repository rule/.test(t)) return out('This branch is protected on GitHub. Push to another branch and open a pull request instead.', { protectedBranch: true });
  if (/\[rejected\]|fetch first|non-fast-forward|tip of your current branch is behind|remote contains work that you do/.test(t)) {
    return out('The online repository has new commits that you do not have yet. Pull first, then push again.', { needsPull: true });
  }
  if (/not possible to fast-forward|diverging branches|divergent branches|need to specify how to reconcile/.test(t)) {
    return out('Your branch and the online branch have both changed, so a simple update is not possible. Use Pull with merge to combine them.', { diverged: true });
  }
  if (/refusing to merge unrelated histories/.test(t)) return out('This project and the online repository do not share any history, so they cannot be combined automatically.', { unrelated: true });
  if (/authentication failed|could not read username|could not read password|terminal prompts disabled|permission denied \(publickey|invalid credentials|invalid username or (password|token)|http 401|returned error: 40[13]|logon failed|access denied|permission to .* denied/.test(t)) {
    return out('GitHub did not accept your sign-in. Sign in to GitHub again in Settings, then retry.', { auth: true });
  }
  if (/repository not found|does not appear to be a git repository|repository .* does not exist/.test(t)) {
    return out('The online repository was not found, or you do not have access to it. Check the address and your access rights.', { notFound: true });
  }
  if (/could not resolve host|unable to access|failed to connect|connection timed out|connection refused|network is unreachable|could not read from remote repository|operation timed out|ssl certificate|ssl_|schannel|connection was reset|connection reset/.test(t)) {
    return out('Could not reach the online repository. Check your internet connection and try again.', { network: true });
  }
  if (/has no upstream branch|no tracking information|no upstream configured|no such ref was fetched/.test(t)) return out('This branch is not online yet. Push it first.', { noUpstream: true });
  if (/a branch named '.*' already exists/.test(t)) return out('A branch with this name already exists. Pick another name.', { exists: true });
  if (/not fully merged/.test(t)) return out('This branch has work that is not merged yet. Deleting it would lose that work.', { unmerged: true });
  if (/nothing to commit|no changes added to commit|nothing added to commit/.test(t)) return out('There is nothing to commit. No file has changed since the last commit.', { nothingToCommit: true });
  if (/aborting commit due to empty commit message/.test(t)) return out('Type a short message that describes your changes.');
  if (/no local changes to save/.test(t)) return out('There are no changes to set aside.');
  if (/no stash entries found|is not a valid reference|is not a stash/.test(t) && /stash/.test(t)) return out('There are no set-aside changes to bring back.');
  if (/does not have any commits yet|you do not have the initial commit yet|bad revision 'head'|ambiguous argument 'head'|needed a single revision/.test(t)) return out(MSG.noCommits, { noCommits: true });
  if (/pathspec .* did not match|invalid reference|not a valid object name|unknown revision|not a commit|couldn't find remote ref|remote ref does not exist/.test(t)) return out('This branch or commit was not found. It may have been deleted or renamed.', { notFound: true });
  if (/no such remote|no configured push destination|no remote repository specified/.test(t)) return out(MSG.noRemote, { noRemote: true });
  if (/remote .* already exists/.test(t)) return out('This project is already connected to an online repository.', { exists: true });
  if (/no space left|disk full|not enough space/.test(t)) return out('The disk is full. Free some space and try again.');
  if (/cannot lock ref|unable to unlink|permission denied|device or resource busy|unable to write|read-only file system/.test(t)) return out('A file is locked or in use by another program. Close programs that use this folder and try again.', { locked: true });
  if (/filename too long|file name too long/.test(t)) return out('A file path is too long for Windows. Move the project to a shorter folder path.');
  if (/destination path .* already exists and is not an empty directory/.test(t)) return out('The destination folder already exists and is not empty. Pick an empty folder.');
  if (res.overflow) return out('Git returned too much data to show.');

  const first = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(hint|warning):/i.test(l))[0] || '';
  const clean = mask(first.slice(0, 4000).replace(/^(fatal|error):\s*/i, '')).slice(0, 300);
  return out(clean ? 'Git could not finish this: ' + clean : 'Git could not finish this. Please try again.');
}

function safe(fn) {
  return async function (payload) {
    try {
      return await fn(payload && typeof payload === 'object' ? payload : {});
    } catch (e) {
      return fail('Something went wrong while talking to Git. Please try again.', { detail: mask(String((e && e.stack) || e)).slice(0, 2000) });
    }
  };
}

// ---------------------------------------------------------------- per-repository write queue

const queues = new Map();
/** Runs tasks with the same key one after another. The returned promise carries the task result. */
function enqueue(key, task) {
  const k = WIN ? String(key).toLowerCase() : String(key);
  const prev = queues.get(k) || Promise.resolve();
  const next = prev.then(task, task);
  const tail = next.then(() => {}, () => {});
  queues.set(k, tail);
  tail.then(() => { if (queues.get(k) === tail) queues.delete(k); });
  return next;
}

// ---------------------------------------------------------------- repository helpers

/** { cwd, root } (root null for a plain folder) or { fail }. */
async function openRepo(p) {
  if (!exe('git')) return { fail: missing('git') };
  const bad = checkCwd(p && p.cwd);
  if (bad) return { fail: fail(bad) };
  const cwd = path.resolve(p.cwd);
  const r = await git(['rev-parse', '--show-toplevel'], { cwd });
  const top = r.stdout.replace(/\r?\n$/, '');
  if (r.code === 0 && top) return { cwd, root: path.resolve(top) };
  if (r.spawnError || r.timedOut) return { fail: await explain(r) };
  if (/not a git repository|must be run in a work tree/i.test(r.stderr)) return { cwd, root: null };
  return { fail: await explain(r) };
}

async function needRepo(p) {
  const o = await openRepo(p);
  if (o.fail) return o;
  if (!o.root) return { fail: fail(MSG.notRepo, { notRepo: true }) };
  return o;
}

function reader(fn) {
  return safe(async (p) => {
    const o = await needRepo(p);
    if (o.fail) return o.fail;
    return fn(o.root, p, o);
  });
}

function writer(fn) {
  return safe(async (p) => {
    // Finding the repository root is itself asynchronous. Doing that lookup in a small queue per folder keeps
    // writes in the order they were asked for (click A, then click B: A always runs first).
    const lookupKey = 'lookup:' + (p && typeof p.cwd === 'string' ? path.resolve(p.cwd) : '');
    const o = await enqueue(lookupKey, () => needRepo(p));
    if (o.fail) return o.fail;
    return enqueue(o.root, async () => {
      // Another Git program (an editor, a second Studio window, zot itself) may hold the folder for a moment.
      // A locked attempt has changed nothing, so it is simply tried again a few times before the person is told.
      let r = await fn(o.root, p, o);
      for (let i = 0; i < 4 && r && r.ok === false && r.indexLocked; i++) {
        await new Promise((res) => setTimeout(res, 200 + i * 200));
        r = await fn(o.root, p, o);
      }
      return r;
    });
  });
}

function parseStatus(out) {
  const s = { oid: null, branch: null, detached: false, unborn: false, upstream: null, ahead: 0, behind: 0, hasAb: false, entries: [] };
  const tok = out.split('\0');
  for (let i = 0; i < tok.length; i++) {
    const rec = tok[i];
    if (!rec) continue;
    const c = rec[0];
    if (c === '#') {
      const m = /^# (\S+) (.*)$/.exec(rec);
      if (!m) continue;
      if (m[1] === 'branch.oid') { if (m[2] === '(initial)') s.unborn = true; else s.oid = m[2]; }
      else if (m[1] === 'branch.head') { if (m[2] === '(detached)') s.detached = true; else s.branch = m[2]; }
      else if (m[1] === 'branch.upstream') s.upstream = m[2];
      else if (m[1] === 'branch.ab') {
        const ab = /^\+(\d+) -(\d+)$/.exec(m[2]);
        if (ab) { s.ahead = Number(ab[1]); s.behind = Number(ab[2]); s.hasAb = true; }
      }
    } else if (c === '1') {
      const f = rec.split(' ');
      const xy = f[1] || '..';
      const status = xy.indexOf('D') !== -1 ? 'D' : xy.indexOf('A') !== -1 ? 'A' : 'M';
      s.entries.push({ path: f.slice(8).join(' '), status });
    } else if (c === '2') {
      const f = rec.split(' ');
      const xy = f[1] || '..';
      const oldPath = tok[++i] || '';
      if (xy.indexOf('R') !== -1) s.entries.push({ path: f.slice(9).join(' '), oldPath, status: 'R' });
      else s.entries.push({ path: f.slice(9).join(' '), status: 'A' }); // copy: a new file as far as the user cares
    } else if (c === 'u') {
      s.entries.push({ path: rec.split(' ').slice(10).join(' '), status: 'U' });
    } else if (c === '?') {
      s.entries.push({ path: rec.slice(2), status: '?' });
    }
  }
  return s;
}

/** Parsed `git status --porcelain=v2 --branch -z`, or { res } when git failed. */
async function readStatus(root, opt) {
  const o = opt || {};
  const args = ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=' + (o.untracked || 'all')];
  if (o.paths) args.push('--', ...o.paths);
  const r = await git(args, { cwd: root, literal: !!o.paths });
  if (r.code !== 0) return { res: r };
  return parseStatus(r.stdout);
}

async function refExists(root, ref) {
  const r = await git(['show-ref', '--verify', '--quiet', ref], { cwd: root });
  return r.code === 0;
}

async function hasHead(root) {
  const r = await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { cwd: root });
  return r.code === 0;
}

async function headSha(root) {
  const r = await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { cwd: root });
  return r.code === 0 ? r.stdout.trim() : null;
}

async function configGet(root, key) {
  const r = await git(['config', '--get', key], { cwd: root });
  return r.code === 0 ? r.stdout.replace(/\r?\n$/, '') : '';
}

/** { names: [...], urls: { name: url } } */
async function remoteMap(root) {
  const r = await git(['config', '--get-regexp', '^remote\\..*\\.url$'], { cwd: root });
  const m = { names: [], urls: {} };
  if (r.code !== 0) return m;
  for (const line of r.stdout.split(/\r?\n/)) {
    const sp = line.indexOf(' ');
    if (sp < 0) continue;
    const key = line.slice(0, sp);
    const name = key.slice('remote.'.length, key.length - '.url'.length);
    if (!name || m.urls[name]) continue;
    m.names.push(name);
    m.urls[name] = line.slice(sp + 1);
  }
  return m;
}

function pickRemote(rm) {
  if (rm.names.indexOf('origin') !== -1) return 'origin';
  return rm.names.length ? rm.names[0] : null;
}

async function gitDirOf(root) {
  const r = await git(['rev-parse', '--absolute-git-dir'], { cwd: root });
  return r.code === 0 && r.stdout.trim() ? path.resolve(r.stdout.trim()) : path.join(root, '.git');
}

/** What Git is in the middle of in this folder: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | null. */
async function operationOf(root) {
  const dir = await gitDirOf(root);
  const has = (name) => fs.existsSync(path.join(dir, name));
  if (has('rebase-merge') || has('rebase-apply')) return 'rebase';
  if (has('MERGE_HEAD')) return 'merge';
  if (has('CHERRY_PICK_HEAD')) return 'cherry-pick';
  if (has('REVERT_HEAD')) return 'revert';
  return null;
}
const OP_WORD = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert' };

async function tracking(root, branch) {
  if (!branch) return null;
  const remote = await configGet(root, 'branch.' + branch + '.remote');
  const merge = await configGet(root, 'branch.' + branch + '.merge');
  if (!remote || !merge) return null;
  return { remote, merge };
}

const emptyTrees = new Map();
async function emptyTree(root) {
  if (emptyTrees.has(root)) return emptyTrees.get(root);
  const r = await git(['hash-object', '-t', 'tree', '--stdin'], { cwd: root, input: '' });
  const id = r.code === 0 && r.stdout.trim() ? r.stdout.trim() : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
  emptyTrees.set(root, id);
  return id;
}

async function defaultBranchOf(root, current) {
  const sym = await git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { cwd: root });
  if (sym.code === 0) {
    const v = sym.stdout.trim();
    if (v.indexOf('origin/') === 0 && v.length > 7) return v.slice(7);
  }
  const r = await git(['for-each-ref', '--format=%(refname)', 'refs/heads/main', 'refs/heads/master', 'refs/remotes/origin/main', 'refs/remotes/origin/master'], { cwd: root });
  const refs = r.code === 0 ? r.stdout.split(/\r?\n/).filter(Boolean) : [];
  for (const want of ['refs/heads/main', 'refs/heads/master', 'refs/remotes/origin/main', 'refs/remotes/origin/master']) {
    if (refs.indexOf(want) !== -1) return want.slice(want.lastIndexOf('/') + 1);
  }
  if (current) return current;
  return (await configGet(root, 'init.defaultBranch')) || 'main';
}

async function mapLimit(items, n, fn) {
  let i = 0;
  const workers = [];
  for (let w = 0; w < Math.min(n, items.length); w++) {
    workers.push((async () => {
      while (i < items.length) { const it = items[i++]; await fn(it); }
    })());
  }
  await Promise.all(workers);
}

function looksBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

function countLines(buf) {
  if (!buf.length) return 0;
  let n = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
  if (buf[buf.length - 1] !== 10) n++;
  return n;
}

function parseNumstat(out) {
  const map = new Map();
  const tok = out.split('\0');
  for (let i = 0; i < tok.length; i++) {
    const rec = tok[i];
    if (!rec) continue;
    const m = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(rec);
    if (!m) continue;
    let p = m[3];
    if (p === '') { i++; p = tok[++i] || ''; } // rename: old path, then new path
    map.set(p, { add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' });
  }
  return map;
}

// ---------------------------------------------------------------- read operations

const info = safe(async (p) => {
  const o = await openRepo(p);
  if (o.fail) return o.fail;
  if (!o.root) {
    return { ok: true, isRepo: false, root: null, branch: null, detached: false, upstream: null, ahead: 0, behind: 0, remoteUrl: null, github: null, defaultBranch: null, files: [], stashCount: 0, lastCommit: null };
  }
  const root = o.root;
  const [st, rm, stash, last, operation] = await Promise.all([
    readStatus(root),
    remoteMap(root),
    git(['stash', 'list', '--format=%gd'], { cwd: root }),
    git(['log', '-1', '--format=%H%x1f%s%x1f%an%x1f%aI'], { cwd: root }),
    operationOf(root),
  ]);
  if (st.res) return explain(st.res, root);

  const total = st.entries.length;
  const entries = total > MAX_FILES ? st.entries.slice(0, MAX_FILES) : st.entries;
  const files = entries.map((e) => (e.oldPath ? { path: e.path, oldPath: e.oldPath, status: e.status, add: 0, del: 0 } : { path: e.path, status: e.status, add: 0, del: 0 }));

  const base = st.unborn ? await emptyTree(root) : 'HEAD';
  const untracked = files.filter((f) => f.status === '?').slice(0, MAX_UNTRACKED_COUNTED);
  const [num, defaultBranch] = await Promise.all([
    files.length ? git(['diff', '--numstat', '-z', '-M', base], { cwd: root }) : Promise.resolve({ code: 1, stdout: '' }),
    defaultBranchOf(root, st.detached ? null : st.branch),
    mapLimit(untracked, 16, async (f) => {
      try {
        const abs = path.join(root, f.path);
        const s = await fsp.lstat(abs);
        if (!s.isFile() || s.size > MAX_UNTRACKED_BYTES) return;
        const buf = await fsp.readFile(abs);
        if (!looksBinary(buf)) f.add = countLines(buf);
      } catch (_) { /* file vanished or unreadable: leave the counts at 0 */ }
    }),
  ]);
  if (num.code === 0 || num.overflow) {
    const counts = parseNumstat(num.stdout);
    for (const f of files) {
      if (f.status === '?') continue;
      const c = counts.get(f.path);
      if (c) { f.add = c.add; f.del = c.del; }
    }
  }

  const rawUrl = rm.urls.origin || (rm.names.length ? rm.urls[rm.names[0]] : null) || null;
  let lastCommit = null;
  if (last.code === 0 && last.stdout.trim()) {
    const f = last.stdout.replace(/\r?\n$/, '').split('\x1f');
    lastCommit = { sha: f[0], msg: f[1] || '', author: f[2] || '', time: f[3] || '' };
  }
  const result = {
    ok: true,
    isRepo: true,
    root,
    branch: st.detached ? (st.oid ? st.oid.slice(0, 7) : null) : st.branch,
    detached: st.detached,
    unborn: st.unborn,
    upstream: st.upstream,
    // the branch this one follows was deleted online (seen after a fetch): there is nothing to pull from any more
    upstreamGone: !!st.upstream && !st.hasAb && !st.unborn,
    ahead: st.ahead,
    behind: st.behind,
    // 'merge' | 'rebase' | 'cherry-pick' | 'revert' while one is unfinished, otherwise null
    operation,
    conflicts: st.entries.filter((e) => e.status === 'U').length,
    remoteUrl: rawUrl ? mask(rawUrl) : null,
    github: rawUrl ? parseGithubUrl(rawUrl) : null,
    defaultBranch,
    files,
    stashCount: stash.code === 0 ? stash.stdout.split(/\r?\n/).filter(Boolean).length : 0,
    lastCommit,
  };
  if (total > MAX_FILES) { result.filesTruncated = true; result.filesTotal = total; }
  return result;
});

/** Unified diff text -> { rows, binary, truncated }. */
function parseDiff(text, cap) {
  const max = cap || MAX_DIFF_ROWS;
  const rows = [];
  let binary = false;
  let truncated = false;
  let inHunk = false;
  let a = 0;
  let b = 0;
  const lines = String(text || '').split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  for (let raw of lines) {
    if (raw.charCodeAt(raw.length - 1) === 13) raw = raw.slice(0, -1);
    const c = raw[0];
    if (c === '@') {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      if (m) {
        if (rows.length >= max) { truncated = true; break; }
        a = Number(m[1]); b = Number(m[2]); inHunk = true;
        rows.push({ t: 'h', l: raw });
        continue;
      }
    }
    if (!inHunk) {
      if (/^Binary files /.test(raw) || raw === 'GIT binary patch') binary = true;
      continue;
    }
    if (c === '\\') continue; // "\ No newline at end of file"
    if (c !== ' ' && c !== '+' && c !== '-') { inHunk = false; if (/^Binary files /.test(raw)) binary = true; continue; }
    if (rows.length >= max) { truncated = true; break; }
    const l = raw.slice(1);
    if (c === ' ') rows.push({ t: ' ', a: a++, b: b++, l });
    else if (c === '+') rows.push({ t: '+', b: b++, l });
    else rows.push({ t: '-', a: a++, l });
  }
  if (binary) return { rows: [], binary: true, truncated: false };
  return { rows, binary: false, truncated };
}

function isInside(root, abs) {
  const rel = path.relative(root, abs);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function untrackedRows(root, abs) {
  const empty = { ok: true, rows: [], binary: false, truncated: false };
  let st;
  try { st = await fsp.lstat(abs); } catch (_) { return empty; }
  let text;
  let cut = false;
  if (st.isSymbolicLink()) {
    try { text = await fsp.readlink(abs); } catch (_) { return empty; }
  } else if (st.isFile()) {
    // never follow a link that leads out of the project
    try {
      const realRoot = await fsp.realpath(root);
      const realFile = await fsp.realpath(abs);
      if (!isInside(realRoot, realFile)) return fail('This file is outside the project folder.');
    } catch (_) { return empty; }
    let fh;
    try {
      fh = await fsp.open(abs, 'r');
      const len = Math.min(st.size, MAX_UNTRACKED_DIFF_BYTES);
      const buf = Buffer.alloc(len);
      const rd = await fh.read(buf, 0, len, 0);
      const data = buf.subarray(0, rd.bytesRead);
      if (looksBinary(data)) return { ok: true, rows: [], binary: true, truncated: false };
      cut = st.size > len;
      text = data.toString('utf8');
    } catch (_) {
      return fail('This file could not be read. It may be open in another program.');
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
  } else {
    return empty;
  }
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (!lines.length) return empty;
  const rows = [{ t: 'h', l: '@@ -0,0 +1,' + lines.length + ' @@' }];
  let truncated = cut;
  for (let i = 0; i < lines.length; i++) {
    if (rows.length >= MAX_DIFF_ROWS) { truncated = true; break; }
    rows.push({ t: '+', b: i + 1, l: lines[i] });
  }
  return { ok: true, rows, binary: false, truncated };
}

const diff = reader(async (root, p) => {
  const toRel = (v) => {
    if (typeof v !== 'string' || !v || v.indexOf('\0') !== -1) return null;
    if (/^[A-Za-z]:(?![\\/])/.test(v)) return null; // C:name means "relative to wherever drive C currently points"
    const abs = path.resolve(root, v);
    if (!isInside(root, abs)) return null;
    return { abs, rel: path.relative(root, abs).split(path.sep).join('/') };
  };
  if (typeof p.path !== 'string' || !p.path) return fail('No file was given.');
  const f = toRel(p.path);
  if (!f) return fail('This file is outside the project folder.');
  if (/^\.git(\/|$)/i.test(f.rel)) return fail('This file belongs to Git itself and cannot be shown.');

  const st = await readStatus(root, { paths: [f.rel] });
  if (st.res) return explain(st.res, root);
  const entry = st.entries.find((e) => e.path === f.rel);
  if (entry && entry.status === '?') return untrackedRows(root, f.abs);

  const base = st.unborn ? await emptyTree(root) : 'HEAD';
  const paths = [f.rel];
  const old = (entry && entry.oldPath) || p.oldPath;
  if (old) { const fo = toRel(old); if (fo && fo.rel !== f.rel) paths.push(fo.rel); }
  const r = await git(['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-U3', '-M', base, '--', ...paths], { cwd: root, literal: true });
  if (r.code !== 0 && !r.overflow) return explain(r, root);
  const d = parseDiff(r.stdout, MAX_DIFF_ROWS);
  return { ok: true, rows: d.rows, binary: d.binary, truncated: d.truncated || (!!r.overflow && !d.binary) };
});

const branches = reader(async (root) => {
  const st = await readStatus(root, { untracked: 'no' });
  if (st.res) return explain(st.res, root);
  const current = st.detached ? null : st.branch;
  const [defaultBranch, rm] = await Promise.all([defaultBranchOf(root, current), remoteMap(root)]);
  let base = null;
  if (await refExists(root, 'refs/heads/' + defaultBranch)) base = 'refs/heads/' + defaultBranch;
  else if (await refExists(root, 'refs/remotes/origin/' + defaultBranch)) base = 'refs/remotes/origin/' + defaultBranch;

  const fields = ['%(refname)', '%(objectname)', '%(committerdate:iso-strict)', '%(authorname)', '%(contents:subject)', '%(symref)'];
  const withAb = !!base && /^[A-Za-z0-9._/-]+$/.test(base);
  let r = { code: 1 };
  if (withAb) r = await git(['for-each-ref', '--format=' + fields.concat('%(ahead-behind:' + base + ')').join('%1f'), 'refs/heads', 'refs/remotes'], { cwd: root });
  let haveAb = r.code === 0;
  if (!haveAb) r = await git(['for-each-ref', '--format=' + fields.join('%1f'), 'refs/heads', 'refs/remotes'], { cwd: root });
  if (r.code !== 0) return explain(r, root);

  const remoteNames = rm.names.slice().sort((x, y) => (x === 'origin' ? -1 : y === 'origin' ? 1 : y.length - x.length));
  const byName = new Map();
  const locals = [];
  const remotes = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const f = line.split('\x1f');
    if (f[5]) continue; // origin/HEAD and other symbolic refs
    const ab = haveAb && f[6] ? f[6].trim().split(/\s+/).map(Number) : null;
    const rec = { ref: f[0], sha: f[1], time: f[2] || '', author: f[3] || '', msg: f[4] || '', ahead: ab ? ab[0] || 0 : 0, behind: ab ? ab[1] || 0 : 0 };
    if (rec.ref.indexOf('refs/heads/') === 0) locals.push(rec); else remotes.push(rec);
  }
  if (!haveAb && base) {
    // older git without %(ahead-behind): ask per branch (bounded)
    await mapLimit(locals.concat(remotes).slice(0, 200), 8, async (rec) => {
      const c = await git(['rev-list', '--left-right', '--count', base + '...' + rec.ref], { cwd: root });
      const m = /^(\d+)\s+(\d+)/.exec(c.stdout || '');
      if (c.code === 0 && m) { rec.behind = Number(m[1]); rec.ahead = Number(m[2]); }
    });
  }
  const make = (name, rec, local, remote) => ({
    name,
    current: local && name === current,
    local,
    remote,
    ahead: rec.ahead,
    behind: rec.behind,
    time: rec.time,
    author: rec.author,
    msg: rec.msg,
    protected: isProtectedBranch(name, defaultBranch),
    merged: !!base && rec.ahead === 0 && name !== defaultBranch,
    sha: rec.sha,
  });
  for (const rec of locals) {
    const name = rec.ref.slice('refs/heads/'.length);
    byName.set(name, make(name, rec, true, false));
  }
  for (const rec of remotes) {
    const full = rec.ref.slice('refs/remotes/'.length);
    let remoteName = remoteNames.find((n) => full.indexOf(n + '/') === 0);
    if (!remoteName) remoteName = full.split('/')[0];
    const name = full.slice(remoteName.length + 1);
    if (!name) continue;
    const have = byName.get(name);
    if (have) { if (!have.remote) { have.remote = true; have.remoteRef = full; } continue; }
    const b = make(name, rec, false, true);
    b.remoteRef = full;
    byName.set(name, b);
  }
  const list = Array.from(byName.values());
  list.sort((x, y) => {
    const tx = Date.parse(x.time) || 0;
    const ty = Date.parse(y.time) || 0;
    if (ty !== tx) return ty - tx;
    return x.name < y.name ? -1 : x.name > y.name ? 1 : 0;
  });
  return { ok: true, current, defaultBranch, branches: list };
});

const log = reader(async (root, p) => {
  let limit = Number(p.limit);
  if (!Number.isFinite(limit) || limit < 1) limit = 50;
  limit = Math.min(1000, Math.floor(limit));
  if (!(await hasHead(root))) return { ok: true, commits: [] };
  const [r, un] = await Promise.all([
    git(['log', '-n', String(limit), '--format=%H%x1f%s%x1f%an%x1f%aI%x1f%P'], { cwd: root }),
    git(['rev-list', '-n', String(limit), 'HEAD', '--not', '--remotes'], { cwd: root }),
  ]);
  if (r.code !== 0) return explain(r, root);
  const unpushed = new Set(un.code === 0 ? un.stdout.split(/\r?\n/).filter(Boolean) : []);
  const commits = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const f = line.split('\x1f');
    commits.push({ sha: f[0], msg: f[1] || '', author: f[2] || '', time: f[3] || '', unpushed: unpushed.has(f[0]), merge: (f[4] || '').trim().split(/\s+/).filter(Boolean).length > 1 });
  }
  return { ok: true, commits };
});

// ---------------------------------------------------------------- write operations (raw: call inside the queue)

async function _init(cwd) {
  if (fs.existsSync(path.join(cwd, '.git'))) return { ok: true, message: 'Git is already turned on for this folder.', already: true };
  const args = ['init'];
  if (!(await configGet(cwd, 'init.defaultBranch'))) args.push('-b', 'main');
  const r = await git(args, { cwd });
  if (r.code !== 0) return explain(r, null);
  return { ok: true, message: 'Git is now turned on for this folder.' };
}

const init = safe(async (p) => {
  if (!exe('git')) return missing('git');
  const bad = checkCwd(p.cwd);
  if (bad) return fail(bad);
  const o = await openRepo(p);
  if (o.fail) return o.fail;
  // a folder inside an existing project must not get a second, nested repository
  if (o.root) return { ok: true, message: 'Git is already turned on for this folder.', already: true, root: o.root };
  return enqueue(o.cwd, () => _init(o.cwd));
});

async function _fetch(root) {
  const rm = await remoteMap(root);
  const remote = pickRemote(rm);
  if (!remote) return fail(MSG.noRemote, { noRemote: true });
  const r = await git(['fetch', '--prune', remote], { cwd: root, timeout: T_NET });
  if (r.code !== 0) return explain(r, root);
  await refreshRemoteHead(root, remote);
  return { ok: true, message: 'Checked the online repository for updates.' };
}

/**
 * Keeps the record of the remote's main branch right. It is only asked again when the record is missing or points
 * to a branch that no longer exists online (a teammate renamed the main branch).
 */
async function refreshRemoteHead(root, remote) {
  const sym = await git(['symbolic-ref', '--quiet', 'refs/remotes/' + remote + '/HEAD'], { cwd: root });
  const target = sym.code === 0 ? sym.stdout.trim() : '';
  if (target && (await refExists(root, target))) return;
  const any = await git(['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes/' + remote], { cwd: root });
  if (any.code !== 0 || !any.stdout.trim()) return; // an empty remote has no main branch yet
  const set = await git(['remote', 'set-head', remote, '--auto'], { cwd: root, timeout: T_NET });
  if (set.code !== 0 && target) await git(['symbolic-ref', '--delete', 'refs/remotes/' + remote + '/HEAD'], { cwd: root });
}

async function _pull(root, p) {
  const st = await readStatus(root, { untracked: 'no' });
  if (st.res) return explain(st.res, root);
  if (st.detached) return fail(MSG.detached, { detached: true });
  const rm = await remoteMap(root);
  if (!rm.names.length) return fail(MSG.noRemote, { noRemote: true });

  let remote;
  let ref;
  let setUpstream = false;
  const tr = await tracking(root, st.branch);
  if (tr && tr.remote !== '.' && rm.names.indexOf(tr.remote) !== -1) {
    remote = tr.remote; ref = tr.merge;
  } else {
    remote = pickRemote(rm);
    const f = await git(['fetch', remote], { cwd: root, timeout: T_NET });
    if (f.code !== 0) return explain(f, root);
    if (!(await refExists(root, 'refs/remotes/' + remote + '/' + st.branch))) {
      return fail('This branch is not online yet, so there is nothing to pull. Push it first.', { noUpstream: true });
    }
    ref = 'refs/heads/' + st.branch;
    setUpstream = true;
  }

  const before = st.oid;
  let merged = false;
  let r = await git(['pull', '--no-rebase', '--ff-only', remote, ref], { cwd: root, timeout: T_NET });
  if (r.code !== 0) {
    const t = (r.stderr + '\n' + r.stdout).toLowerCase();
    if (/couldn't find remote ref|no such ref was fetched/.test(t)) {
      return Object.assign(await explain(r, root), {
        error: 'The branch ' + st.branch + ' no longer exists online. A teammate may have deleted or renamed it. Your commits are safe on this computer: push to put the branch back online, or switch to another branch.',
        upstreamGone: true,
      });
    }
    const cannotFf = /not possible to fast-forward|diverging branches|divergent branches|non-fast-forward/.test(t);
    if (!cannotFf) return explain(r, root);
    if (p.allowMerge !== true) {
      return Object.assign(await explain(r, root), {
        error: 'You and the online repository both have new commits, so a simple update is not possible. Nothing was changed. Choose Pull with merge to combine both.',
        diverged: true,
      });
    }
    r = await git(['pull', '--rebase=false', '--no-edit', '--ff', remote, ref], { cwd: root, timeout: T_NET });
    if (r.code !== 0) return explain(r, root);
    merged = true;
  }
  if (setUpstream) await git(['branch', '--set-upstream-to=' + remote + '/' + st.branch, st.branch], { cwd: root });
  const after = await headSha(root);
  if (after && after === before) return { ok: true, message: 'Already up to date.', updated: false };
  let n = 0;
  if (before && after) {
    const c = await git(['rev-list', '--count', before + '..' + after], { cwd: root });
    n = c.code === 0 ? Number(c.stdout.trim()) || 0 : 0;
  }
  const what = merged ? 'Pulled and merged the online changes.' : n ? 'Pulled ' + n + ' new commit' + (n === 1 ? '' : 's') + '.' : 'Pulled the latest changes.';
  return { ok: true, message: what, updated: true, merged };
}

async function _push(root) {
  const st = await readStatus(root, { untracked: 'no' });
  if (st.res) return explain(st.res, root);
  if (st.detached) return fail(MSG.detached, { detached: true });
  if (st.unborn) return fail('There is nothing to push yet. Make a first commit, then push.', { noCommits: true });
  const rm = await remoteMap(root);
  if (!rm.names.length) return fail(MSG.noRemote, { noRemote: true });
  const b = st.branch;
  const tr = await tracking(root, b);
  let remote;
  let args;
  let setUpstream = false;
  if (tr && tr.remote !== '.' && rm.names.indexOf(tr.remote) !== -1 && tr.merge.indexOf('refs/heads/') === 0) {
    remote = tr.remote;
    args = ['push', remote, 'refs/heads/' + b + ':' + tr.merge];
  } else {
    remote = pickRemote(rm);
    setUpstream = true;
    args = ['push', '-u', remote, 'refs/heads/' + b + ':refs/heads/' + b];
  }
  const r = await git(args, { cwd: root, timeout: T_NET }); // never --force
  if (r.code !== 0) return explain(r, root);
  const upToDate = /everything up-to-date/i.test(r.stderr + r.stdout);
  return { ok: true, message: upToDate ? 'Everything is already online.' : 'Pushed ' + b + ' to ' + remote + '.', branch: b, remote, setUpstream, pushed: !upToDate };
}

async function _sync(root, p) {
  const pulled = await _pull(root, p);
  if (!pulled.ok && !pulled.noUpstream) return pulled;
  const pushed = await _push(root);
  if (!pushed.ok) return pulled.ok && pulled.updated ? Object.assign(pushed, { error: 'Pulled the latest changes, but the push did not work. ' + pushed.error, pulled: true }) : pushed;
  return { ok: true, message: (pulled.ok ? pulled.message + ' ' : '') + pushed.message, pulled: !!(pulled.ok && pulled.updated), pushed: pushed.pushed };
}

async function hasConflictMarkers(abs) {
  try {
    const st = await fsp.stat(abs);
    if (!st.isFile() || st.size > 5 * 1024 * 1024) return false;
    const text = await fsp.readFile(abs, 'utf8');
    return /^<{7}( |$)/m.test(text) && /^>{7}( |$)/m.test(text);
  } catch (_) { return false; }
}

// ---------------------------------------------------------------- secret guard
// Before Studio commits, the staged changes are checked for passwords and keys. Only the lines that are being added
// are read, plus the names of the staged files. Nothing found here ever leaves this module in full: every value is
// masked (first 4 characters, then *** and the length). Every pattern starts with a fixed word, so they stay linear.
const SECRET_GUARD = Symbol('secretGuard');
const SECRET_MAX_LINES = 5000; // added lines checked per commit
const SECRET_MAX_FILE = 2 * 1024 * 1024; // larger files are not read
const SECRET_MAX_FINDINGS = 50;
const SECRET_MAX_EXCLUDES = 300;

const SECRET_PATTERNS = [
  { kind: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/g },
  { kind: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{30,}/g },
  // real keys mix digits, upper and lower case letters; a long kebab-case name never does
  { kind: 'OpenAI API key', re: /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{40,}/g, check: (v) => /\d/.test(v) && /[A-Z]/.test(v) && /[a-z]/.test(v) },
  { kind: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'AWS secret key', re: /aws_secret_access_key['"]?\s*[:=]\s*['"]?([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])/gi, group: 1 },
  { kind: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g },
  { kind: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { kind: 'Stripe live key', re: /\b[rs]k_live_[A-Za-z0-9]{16,}/g },
  { kind: 'Private key', re: /-{5}BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-{5}/g, always: true },
  { kind: 'JWT token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, check: (v) => v.length >= 60 },
];
// password = '...' and friends: only quoted values of 12+ characters without spaces
const SECRET_ASSIGN = /(password|passwd|secret|api_key|apikey|token|access_key)['"]?\s*[:=]\s*['"]([^'"\s]{12,})['"]/gi;
const NPM_TOKEN = /_authToken\s*=\s*(\S+)/g;

/** Values that are obviously not a real secret: documentation, templates, environment lookups. */
function isPlaceholder(v) {
  const s = String(v).toLowerCase();
  if (/^(.)\1+$/.test(s)) return true; // ********, xxxxxxxx
  if (/^<.*>$/.test(s) || /^\[.*\]$/.test(s) || /^\{.*\}$/.test(s)) return true;
  return /your[_-]|xxx|changeme|change[_-]me|replace[_-]?me|example|placeholder|dummy|sample|redacted|\*\*\*|\$\{|\{\{|%\(|process\.env|import\.meta\.env|os\.environ|getenv/.test(s);
}

/** first 4 characters, then *** and the length: enough to recognise it, never enough to use it */
function maskSecret(v) {
  const s = String(v || '');
  return s.slice(0, Math.min(4, Math.floor(s.length / 3))) + '***(' + s.length + ')';
}

/** The kinds of secret found in one added line: [{ kind, preview }]. */
function scanSecretLine(text, file) {
  const out = [];
  const found = [];
  for (const pat of SECRET_PATTERNS) {
    pat.re.lastIndex = 0;
    let m;
    while ((m = pat.re.exec(text))) {
      const v = pat.group ? m[pat.group] : m[0];
      if (!v) continue;
      if (pat.check && !pat.check(v)) continue;
      if (!pat.always && isPlaceholder(v)) continue;
      found.push(v);
      out.push({ kind: pat.kind, preview: maskSecret(v) });
    }
  }
  SECRET_ASSIGN.lastIndex = 0;
  let m;
  while ((m = SECRET_ASSIGN.exec(text))) {
    const v = m[2];
    if (isPlaceholder(v) || found.some((f) => f.includes(v) || v.includes(f))) continue;
    found.push(v);
    out.push({ kind: 'Password or key in the code', preview: maskSecret(v) });
  }
  if (/(^|\/)\.npmrc$/i.test(file)) {
    NPM_TOKEN.lastIndex = 0;
    while ((m = NPM_TOKEN.exec(text))) {
      const v = m[1].replace(/^['"]|['"]$/g, '');
      if (v.length < 8 || isPlaceholder(v) || found.some((f) => f.includes(v) || v.includes(f))) continue;
      found.push(v);
      out.push({ kind: 'npm token (.npmrc)', preview: maskSecret(v) });
    }
  }
  return out;
}

/** A staged file that holds secrets by its very nature (.env, private keys, credential files), or null. */
function secretFileKind(rel) {
  const base = String(rel).split('/').pop().toLowerCase();
  if (base === '.env' || (base.startsWith('.env.') && !/\.(example|sample|template)$/.test(base))) return 'Environment file (.env)';
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(base)) return 'SSH private key file';
  if (/\.(pem|key|p12|pfx|keystore)$/.test(base)) return 'Key or certificate file';
  if (base === 'credentials.json' || base === 'auth.json' || /^service-account.*\.json$/.test(base)) return 'Credentials file';
  return null;
}

/** C-quoted names in diff headers ("b/we\"ird") back to the plain name. */
function unquoteGitName(s) {
  if (!s.startsWith('"') || !s.endsWith('"') || s.length < 2) return s;
  const body = s.slice(1, -1);
  const bytes = [];
  const map = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, '\\': 92, '"': 34 };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\' && i + 1 < body.length) {
      const o = /^[0-7]{3}/.exec(body.slice(i + 1, i + 4));
      if (o) { bytes.push(parseInt(o[0], 8)); i += 3; continue; }
      const n = body[i + 1];
      bytes.push(map[n] !== undefined ? map[n] : n.charCodeAt(0)); i++; continue;
    }
    for (const b of Buffer.from(c, 'utf8')) bytes.push(b);
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * Checks what is staged right now. Resolves { findings, total, capped, scannedLines, skipped } or { error } when Git
 * could not list the changes.
 */
async function scanStaged(root) {
  const raw = await git(['diff', '--cached', '--raw', '-z', '--no-abbrev', '-M', '--no-ext-diff', '--diff-filter=ACMRT'], { cwd: root, timeout: T_HOOKS });
  if (raw.code !== 0) return { error: raw };
  const tok = zlist(raw.stdout);
  const files = [];
  for (let i = 0; i < tok.length; i++) {
    if (tok[i][0] !== ':') continue;
    const meta = tok[i].slice(1).split(' ');
    const st = meta[4] || '';
    const rel = /^[RC]/.test(st) ? tok[i + 2] : tok[i + 1];
    i += /^[RC]/.test(st) ? 2 : 1;
    if (rel) files.push({ rel, mode: meta[1], sha: meta[3] });
  }
  const findings = [];
  let total = 0;
  const add = (f) => { total++; if (findings.length < SECRET_MAX_FINDINGS) findings.push(f); };
  // sizes of the staged versions, one Git call for all of them
  const blobs = files.filter((f) => f.mode !== '160000' && f.sha && !ZERO_ID.test(f.sha));
  const size = {};
  if (blobs.length) {
    const cf = await git(['cat-file', '--batch-check'], { cwd: root, input: blobs.map((f) => f.sha).join('\n') + '\n', timeout: T_HOOKS });
    for (const line of String(cf.stdout || '').split(/\r?\n/)) {
      const f = line.split(' ');
      if (f.length >= 3 && /^\d+$/.test(f[2])) size[f[0]] = Number(f[2]);
    }
  }
  const skipLines = new Set();
  const skipped = [];
  for (const f of files) {
    if (f.mode === '160000') { skipLines.add(f.rel); continue; }
    const kind = secretFileKind(f.rel);
    if (kind) { add({ file: f.rel, line: null, kind, preview: 'the whole file' }); skipLines.add(f.rel); continue; }
    if ((size[f.sha] || 0) > SECRET_MAX_FILE) { skipped.push(f.rel); skipLines.add(f.rel); }
  }
  const excl = [...skipLines];
  const args = ['diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '-M', '--src-prefix=a/', '--dst-prefix=b/', '--diff-filter=ACMRT'];
  if (excl.length && excl.length <= SECRET_MAX_EXCLUDES) args.push('--', '.', ...excl.map((f) => ':(exclude,literal)' + f));
  const d = await git(args, { cwd: root, timeout: T_HOOKS });
  if (d.code !== 0 && !d.overflow) return { error: d };
  let capped = !!(d.overflow || d.timedOut);
  let scannedLines = 0;
  let file = null;
  let lineNo = 0;
  let inHunk = false;
  const text = String(d.stdout || '');
  let pos = 0;
  while (pos < text.length) {
    let end = text.indexOf('\n', pos);
    if (end === -1) end = text.length;
    let l = text.slice(pos, end);
    pos = end + 1;
    if (l.endsWith('\r')) l = l.slice(0, -1);
    if (l.startsWith('diff --git ')) { file = null; inHunk = false; continue; }
    if (!inHunk) {
      if (l.startsWith('+++ ')) {
        const name = unquoteGitName(l.slice(4).replace(/\t$/, ''));
        file = name === '/dev/null' ? null : name.replace(/^b\//, '');
        if (file && skipLines.has(file)) file = null;
        continue;
      }
    }
    if (l.startsWith('@@')) {
      const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
      if (h) { inHunk = true; lineNo = Number(h[1]); }
      continue;
    }
    if (!inHunk || !file || l[0] !== '+') continue;
    if (scannedLines >= SECRET_MAX_LINES) { capped = true; break; }
    scannedLines++;
    for (const hit of scanSecretLine(l.slice(1), file)) add({ file, line: lineNo, kind: hit.kind, preview: hit.preview });
    lineNo++;
  }
  return { findings, total, capped, scannedLines, skipped };
}

/** Where Git keeps the index of this folder (a linked worktree has its own). */
async function indexFileOf(root) {
  const r = await git(['rev-parse', '--git-path', 'index'], { cwd: root });
  const p = r.code === 0 ? r.stdout.trim() : '';
  return p ? path.resolve(root, p) : null;
}

/** { buf } (null when there is no index yet), or null when it could not be read. */
async function readIndex(file) {
  try { return { buf: await fsp.readFile(file) }; } catch (e) { return e && e.code === 'ENOENT' ? { buf: null } : null; }
}

/** Puts the index back as it was, the way Git itself writes it: through index.lock, then a rename. */
async function restoreIndex(file, backup) {
  const lock = file + '.lock';
  for (let i = 0; i < 6; i++) {
    let fh = null;
    try { fh = await fsp.open(lock, 'wx'); } catch (e) {
      if (e && e.code === 'EEXIST') { await new Promise((r) => setTimeout(r, 150 * (i + 1))); continue; }
      return false;
    }
    try {
      if (backup.buf) {
        await fh.writeFile(backup.buf); await fh.close(); fh = null;
        await fsp.rename(lock, file);
      } else {
        await fh.close(); fh = null;
        await fsp.rm(file, { force: true });
        await fsp.rm(lock, { force: true });
      }
      return true;
    } catch (_) {
      if (fh) { try { await fh.close(); } catch (__) { /* closed */ } }
      try { await fsp.rm(lock, { force: true }); } catch (__) { /* gone */ }
      return false;
    }
  }
  return false;
}

async function _commit(root, p) {
  const message = typeof p.message === 'string' ? p.message.trim() : '';
  if (!message) return fail('Type a short message that describes your changes.');
  if (message.length > 20000) return fail('The commit message is too long.');
  const [name, email] = await Promise.all([configGet(root, 'user.name'), configGet(root, 'user.email')]);
  const haveName = name || process.env.GIT_AUTHOR_NAME;
  const haveEmail = email || process.env.GIT_AUTHOR_EMAIL || process.env.EMAIL;
  if (!haveName || !haveEmail) {
    return fail('Git does not know your name and email yet. Set them in Settings (Git identity), then commit again.', { needsIdentity: true });
  }
  const st = await readStatus(root);
  if (st.res) return explain(st.res, root);
  const nothing = () => fail('There is nothing to commit. No file has changed since the last commit.', { nothingToCommit: true });
  const op = await operationOf(root);
  // A commit made in the middle of a rebase does not finish it and leaves the history half rewritten.
  if (op === 'rebase') return fail('A rebase is not finished yet. Studio cannot finish a rebase for you: cancel it, or finish it in a terminal with git rebase --continue.', { operation: 'rebase' });
  const merging = op === 'merge';
  if (!st.entries.length && !merging) return nothing();

  const unresolved = [];
  for (const e of st.entries.filter((x) => x.status === 'U')) {
    if (await hasConflictMarkers(path.join(root, e.path))) unresolved.push(e.path);
  }
  if (unresolved.length) {
    return fail('These files still contain conflict markers (<<<<<<<): ' + listText(unresolved) + '. Open them, keep the version you want, then commit.', { conflict: true, conflicts: unresolved });
  }

  // The secret guard needs the index as it is now, to put it back exactly when it stops the commit.
  const guard = p.allowSecrets !== true && p[SECRET_GUARD] !== false;
  const indexFile = guard ? await indexFileOf(root) : null;
  const indexBefore = indexFile ? await readIndex(indexFile) : null;

  const add = await git(['add', '-A'], { cwd: root, timeout: T_HOOKS });
  if (add.code !== 0) return explain(add, root);
  // A folder with its own .git inside the project is recorded as a bare link: its files are NOT part of this commit.
  const embedded = [];
  for (const line of String(add.stderr || '').split(/\r?\n/)) { const m = /adding embedded git repository: (.+)$/.exec(line.trim()); if (m) embedded.push(m[1]); }
  if (!merging) {
    const staged = await git(['diff', '--cached', '--quiet'], { cwd: root });
    if (staged.code === 0) return nothing();
  }
  let scan = null;
  if (guard) {
    scan = await scanStaged(root);
    const putBack = async () => (indexFile && indexBefore ? restoreIndex(indexFile, indexBefore) : false);
    if (scan.error) {
      const restored = await putBack();
      return fail('Studio could not check this commit for passwords and keys, so nothing was committed.' + (restored ? '' : ' Your changes are staged.') + ' Try again, or choose Commit anyway.', { secretScanFailed: true, detail: detailOf(scan.error) });
    }
    if (scan.findings.length) {
      const restored = await putBack();
      const where = listText(scan.findings.map((f) => (f.line ? f.file + ':' + f.line : f.file)), 5);
      return fail('Studio stopped this commit: it looks like it contains a password or key (' + where + '). Nothing was committed and your files are unchanged'
        + (restored ? '' : ', your changes are staged') + '. Remove the secret, or add the file to .gitignore, then commit again. If it is not a secret, choose Commit anyway.',
      { secrets: scan.findings, secretsTotal: scan.total, indexRestored: restored });
    }
  }
  const c = await git(['commit', '-F', '-'], { cwd: root, input: message + '\n', timeout: T_HOOKS });
  if (c.code !== 0) return explain(c, root);
  const sha = await headSha(root);
  const n = st.entries.length;
  const result = { ok: true, message: 'Committed ' + n + ' file' + (n === 1 ? '' : 's') + '.', sha, committed: true };
  const notes = [];
  if (embedded.length) {
    result.embedded = embedded;
    notes.push('The folder ' + listText(embedded, 3) + ' is a Git project of its own. Its files were not saved in this commit, only a link to it. Open that folder as its own project to commit them.');
  }
  if (scan) {
    result.secretScan = { scannedLines: scan.scannedLines, capped: scan.capped, skipped: scan.skipped.slice(0, 50) };
    if (scan.capped) notes.push('This commit is very large: Studio checked only the first ' + scan.scannedLines + ' new lines for passwords and keys.');
  }
  if (notes.length) result.warning = notes.join(' ');
  if (p.push) {
    const pushed = await _push(root);
    if (!pushed.ok) return Object.assign({}, pushed, { error: 'Your changes were committed, but the push did not work. ' + pushed.error, committed: true, sha });
    result.message = 'Committed and pushed ' + n + ' file' + (n === 1 ? '' : 's') + '.';
    result.pushed = true;
  }
  return result;
}

const zlist = (out) => String(out || '').split('\0').filter(Boolean);
const ZERO_ID = /^0+$/;

/** `git diff-tree -r -z --raw` -> [{ path, srcMode, dstMode, srcId, dstId }] */
function parseRawDiff(out) {
  const tok = String(out || '').split('\0');
  const list = [];
  for (let i = 0; i < tok.length;) {
    const m = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) [A-Z]/.exec(tok[i]);
    if (!m) { i++; continue; }
    list.push({ path: tok[i + 1] || '', srcMode: m[1], dstMode: m[2], srcId: m[3], dstId: m[4] });
    i += 2;
  }
  return list.filter((e) => e.path);
}

/** Without a configured name and email, commit-tree refuses; git stash itself uses the same stand-in. */
async function backupIdentEnv(root) {
  const [n, e] = await Promise.all([configGet(root, 'user.name'), configGet(root, 'user.email')]);
  const env = {};
  if (!n && !process.env.GIT_AUTHOR_NAME) { env.GIT_AUTHOR_NAME = 'git stash'; env.GIT_COMMITTER_NAME = 'git stash'; }
  if (!e && !process.env.GIT_AUTHOR_EMAIL) { env.GIT_AUTHOR_EMAIL = 'git@stash'; env.GIT_COMMITTER_EMAIL = 'git@stash'; }
  return env;
}

function lstatOf(abs) {
  try { const s = fs.lstatSync(abs); return { exists: true, file: s.isFile(), size: s.size, mtime: s.mtimeMs }; } catch (_) { return { exists: false }; }
}
const sameStat = (a, b) => a.exists === b.exists && (!a.exists || (a.file === b.file && a.size === b.size && a.mtime === b.mtime));

/**
 * Saves every change (staged, unstaged and untracked, not ignored) as one stash entry, then puts the folder back to the
 * last commit. Unlike `git stash push --include-untracked`, which deletes whatever is untracked at the moment its own
 * clean-up runs, a file is only reverted or deleted when its content right now is exactly the content in the backup.
 * A file written or changed by someone else (zot, an editor) after the backup was taken is left as it is.
 * Resolves { ok: true, sha, kept: [paths left alone], reverted } or { ok: true, nothing: true } or a failure.
 */
async function setAside(root, st, label) {
  const step = async (args, o) => {
    const r = await git(args, Object.assign({ cwd: root }, o || {}));
    return r.code === 0 ? { out: r.stdout } : { fail: await explain(r, root) };
  };
  // independent lookups run side by side: this runs on every Stash and Discard click
  const [head, gd, env, subj] = await Promise.all([headSha(root), gitDirOf(root), backupIdentEnv(root), git(['log', '-1', '--format=%h %s', 'HEAD'], { cwd: root })]);
  if (!head) return fail(MSG.noCommits, { noCommits: true });
  // Another Git program is in the middle of something (zot committing, an editor staging). Git's own stash refuses
  // here; so does this one, also when only new files would be touched, which needs no lock of its own.
  if (fs.existsSync(path.join(gd, 'index.lock'))) return fail('Another Git program is using this folder. Close it (or wait a moment) and try again.', { locked: true, indexLocked: true });
  const where = st.detached || !st.branch ? '(no branch)' : st.branch;
  const subject = subj.code === 0 ? subj.stdout.trim() : head.slice(0, 7);

  // 1. staged and unstaged changes of tracked files, as Git's own stash commit. Nothing in the folder is touched.
  // 2. untracked files (listed now, read into a separate tree below). A folder entry (name/) is a Git project of its
  //    own: git stash leaves those alone too.
  let [cr, lo] = await Promise.all([step(['stash', 'create', label], { timeout: T_HOOKS }), step(['ls-files', '--others', '--exclude-standard', '-z'])]);
  // a file that another program is writing at this very moment: nothing has been changed yet, so simply read again
  for (let k = 0; k < 3 && cr.fail && cr.fail.fileBusy; k++) { await new Promise((res) => setTimeout(res, 150 + k * 150)); cr = await step(['stash', 'create', label], { timeout: T_HOOKS }); }
  if (cr.fail) return cr.fail;
  const w = cr.out.trim();
  if (lo.fail) return lo.fail;
  const others = zlist(lo.out).filter((x) => !x.endsWith('/'));
  let u = null;
  if (others.length) {
    const idx = path.join(gd, 'studio-backup-' + process.pid + '-' + Date.now() + '.index');
    try {
      const e2 = Object.assign({}, env, { GIT_INDEX_FILE: idx });
      let ui = await step(['update-index', '--add', '--remove', '-z', '--stdin'], { env: e2, input: others.join('\0') + '\0', timeout: T_HOOKS });
      for (let k = 0; k < 3 && ui.fail && ui.fail.fileBusy; k++) {
        await new Promise((res) => setTimeout(res, 150 + k * 150));
        try { fs.rmSync(idx, { force: true }); } catch (_) { /* rebuilt from scratch */ }
        ui = await step(['update-index', '--add', '--remove', '-z', '--stdin'], { env: e2, input: others.join('\0') + '\0', timeout: T_HOOKS });
      }
      if (ui.fail) return ui.fail;
      const wt = await step(['write-tree'], { env: e2 });
      if (wt.fail) return wt.fail;
      const tree = wt.out.trim();
      if (tree !== (await emptyTree(root))) {
        const uc = await step(['commit-tree', tree, '-m', 'untracked files on ' + where + ': ' + subject], { env });
        if (uc.fail) return uc.fail;
        u = uc.out.trim();
      }
    } finally {
      try { fs.rmSync(idx, { force: true }); } catch (_) { /* a leftover throwaway index harms nothing */ }
    }
  }
  if (!w && !u) return { ok: true, nothing: true };
  let i;
  if (w) {
    const ip = await step(['rev-parse', '--verify', w + '^2']);
    if (ip.fail) return ip.fail;
    i = ip.out.trim();
  } else {
    const ic = await step(['commit-tree', 'HEAD^{tree}', '-p', head, '-m', 'index on ' + where + ': ' + subject], { env });
    if (ic.fail) return ic.fail;
    i = ic.out.trim();
  }
  const msg = 'On ' + where + ': ' + label;
  const parents = ['-p', head, '-p', i].concat(u ? ['-p', u] : []);
  const fc = await step(['commit-tree', w ? w + '^{tree}' : 'HEAD^{tree}', ...parents, '-m', msg], { env });
  if (fc.fail) return fc.fail;
  const sha = fc.out.trim();
  const so = await step(['stash', 'store', '-m', msg, sha]);
  if (so.fail) return so.fail;
  // the backup must really be the newest stash entry before a single file is touched
  const top = await git(['rev-parse', '--verify', '--quiet', 'refs/stash'], { cwd: root });
  if (top.code !== 0 || top.stdout.trim() !== sha) {
    return fail('The backup could not be confirmed, so nothing was removed. Check your files before trying again.', { detail: detailOf(top) });
  }

  // From here on the backup exists. A failure must say so, and must never be retried as if nothing had happened.
  const after = (r) => fail('Your changes were saved as a backup (' + label + '), but the folder could not be put back completely: ' + r.error + ' Nothing is lost: Unstash brings the backup back.', { partial: true, backup: label, detail: r.detail });
  // 3. what the backup holds per path, and whether the folder still holds exactly that
  const [dt, di, lt] = await Promise.all([
    step(['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-abbrev', head, sha]),
    step(['diff-tree', '-r', '-z', '--name-only', '--no-renames', head, i]),
    u ? step(['ls-tree', '-r', '-z', '--full-tree', u]) : Promise.resolve({ out: '' }),
  ]);
  if (dt.fail) return after(dt.fail);
  if (di.fail) return after(di.fail);
  let items = parseRawDiff(dt.out).map((e) => ({ path: e.path, mode: e.dstMode, id: ZERO_ID.test(e.dstId) ? null : e.dstId, inHead: !ZERO_ID.test(e.srcId), headMode: e.srcMode }));
  if (u) {
    if (lt.fail) return after(lt.fail);
    const untracked = [];
    for (const rec of zlist(lt.out)) {
      const m = /^(\d{6}) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(rec);
      if (m) untracked.push({ path: m[3], mode: m[1], id: m[2], untracked: true });
    }
    // A file removed from Git only (git rm --cached) is untracked now but part of the last commit: putting it back
    // means taking the committed version again, not deleting it. Asked of HEAD itself, for exactly these paths.
    // The paths go through stdin: thousands of new files would not fit on a Windows command line.
    const askable = untracked.filter((x) => !/[\r\n]/.test(x.path));
    if (askable.length) {
      const inHead = await git(['cat-file', '--batch-check'], { cwd: root, input: askable.map((x) => 'HEAD:' + x.path).join('\n') + '\n', timeout: T_HOOKS });
      if (inHead.code !== 0) return after(await explain(inHead, root));
      const answers = inHead.stdout.split(/\r?\n/).filter(Boolean);
      if (answers.length !== askable.length) return after(fail('Git gave an unexpected answer while checking the backup.', { detail: detailOf(inHead) }));
      const byPath = new Map(items.map((x) => [x.path, x]));
      askable.forEach((x, k) => {
        const a = answers[k];
        x.inHead = !/ missing$/.test(a);
        if (/ commit \d+$/.test(a)) x.headMode = '160000';
        const twin = byPath.get(x.path);
        if (twin) twin.drop = true; // one file, described once: by what is on disk now
      });
    }
    // a name that cannot be asked about safely is never deleted
    for (const x of untracked) if (/[\r\n]/.test(x.path)) x.inHead = true;
    items = items.filter((x) => !x.drop).concat(untracked);
  }
  const check = [];
  for (const it of items) {
    it.abs = path.join(root, it.path);
    it.stat = lstatOf(it.abs);
    if (it.mode === '160000' || it.headMode === '160000') { it.skip = true; continue; } // a submodule: only its link is reset
    if (!it.id) { it.ok = !it.stat.exists; continue; } // deleted in the backup: still deleted now?
    // cannot be compared safely (a link, a folder now, a name hash-object would read differently): kept as it is
    if (it.mode === '120000' || !it.stat.file || /[\r\n]/.test(it.path) || it.path[0] === '"') { it.ok = false; continue; }
    check.push(it);
  }
  if (check.length) {
    const h = await git(['hash-object', '--stdin-paths'], { cwd: root, input: check.map((x) => x.path).join('\n') + '\n', timeout: T_HOOKS });
    const ids = h.code === 0 ? h.stdout.split(/\r?\n/).filter(Boolean) : [];
    if (ids.length === check.length) {
      for (let k = 0; k < check.length; k++) check[k].ok = ids[k] === check[k].id;
    } else {
      // one file vanished or is locked: compare one by one, so only that file is left alone
      await mapLimit(check, 8, async (x) => {
        const one = await git(['hash-object', '--', x.path], { cwd: root, literal: true, timeout: T_HOOKS });
        x.ok = one.code === 0 && one.stdout.trim() === x.id;
      });
    }
  }
  // 4. put back only what is verified, and only if it did not change while it was being compared
  const kept = items.filter((x) => !x.skip && !x.ok).map((x) => x.path);
  const still = (x) => sameStat(x.stat, lstatOf(x.abs));
  const resetPaths = Array.from(new Set(items.filter((x) => !x.untracked).map((x) => x.path).concat(zlist(di.out))));
  if (resetPaths.length) {
    const rr = await step(['reset', '-q', 'HEAD', '--pathspec-from-file=-', '--pathspec-file-nul'], { literal: true, input: resetPaths.join('\0') + '\0', timeout: T_HOOKS });
    if (rr.fail) return after(rr.fail);
  }
  const fromHead = [];
  for (const x of items) {
    if (!x.ok || !x.inHead || x.skip) continue;
    if (still(x)) fromHead.push(x); else kept.push(x.path);
  }
  if (fromHead.length) {
    const co = await step(['checkout', 'HEAD', '--pathspec-from-file=-', '--pathspec-file-nul'], { literal: true, input: fromHead.map((x) => x.path).join('\0') + '\0', timeout: T_HOOKS });
    if (co.fail) return after(co.fail);
  }
  const dirs = new Set();
  for (const x of items) {
    if (!x.ok || x.inHead || x.skip || !x.id) continue;
    if (!still(x)) { kept.push(x.path); continue; }
    try { fs.rmSync(x.abs, { force: true }); } catch (_) { kept.push(x.path); continue; }
    for (let d = path.dirname(x.abs); d.length > root.length && isInside(root, d); d = path.dirname(d)) dirs.add(d);
  }
  // folders that became empty go too; rmdir never removes a folder that still holds anything
  for (const d of Array.from(dirs).sort((a, b) => b.length - a.length)) { try { fs.rmdirSync(d); } catch (_) { /* not empty */ } }
  return { ok: true, sha, kept: Array.from(new Set(kept)), backup: label };
}

function keptText(kept) {
  if (!kept.length) return '';
  return ' ' + (kept.length === 1 ? '1 file was' : kept.length + ' files were') + ' left in the folder as ' + (kept.length === 1 ? 'it is' : 'they are') + ', because ' + (kept.length === 1 ? 'it' : 'they') + ' changed while the backup was being saved: ' + listText(kept, 5) + '.';
}

async function _stash(root, p) {
  const st = await readStatus(root);
  if (st.res) return explain(st.res, root);
  if (st.unborn) return fail('Changes can only be set aside after the first commit. Commit first.', { noCommits: true });
  if (!st.entries.length) return fail('There are no changes to set aside.', { nothingToStash: true });
  if (st.entries.some((e) => e.status === 'U')) return fail('There are unfinished merge conflicts. Finish or cancel the merge before setting changes aside.', { conflict: true });
  let label = typeof p.message === 'string' ? p.message.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) : '';
  if (!label) label = 'studio-stash ' + new Date().toISOString();
  const r = await setAside(root, st, label);
  if (!r.ok) return r;
  if (r.nothing) return fail('There are no changes to set aside.', { nothingToStash: true });
  return { ok: true, message: 'Your changes were set aside. Use Unstash to bring them back.' + keptText(r.kept), label, kept: r.kept };
}

async function _unstash(root, p) {
  const list = await git(['stash', 'list', '--format=%gd'], { cwd: root });
  const count = list.code === 0 ? list.stdout.split(/\r?\n/).filter(Boolean).length : 0;
  if (!count) return fail('There are no set-aside changes to bring back.', { nothingToUnstash: true });
  let index = 0;
  if (p.index != null) {
    index = Number(p.index);
    if (!Number.isInteger(index) || index < 0 || index >= count) return fail('These set-aside changes were not found.');
  }
  const ref = 'stash@{' + index + '}';
  // `git stash pop` is not all-or-nothing: when one saved new file already exists it has ALREADY put back the other
  // changes, keeps the stash and fails, and every later try fails as well. So the saved new files are compared with
  // the folder first. A file that exists with other content stops the restore before anything is touched; a file
  // that exists with exactly the saved content (a file removed from Git only, for example) is moved aside for the pop.
  const pre = await untrackedClash(root, ref);
  if (pre.fail) return pre.fail;
  if (pre.different.length) {
    return fail('Some of the saved files already exist in the folder with other content (' + listText(pre.different) + '). Nothing was restored and nothing was changed. Move or rename these files, then try again. Your saved changes are still kept.', { stashClash: true, files: pre.different });
  }
  let r;
  if (pre.same.length) {
    r = await popOverIdentical(root, ref, pre.same);
    if (!r) return fail('Some saved files could not be put back because the same files are open in another program (' + listText(pre.same) + '). Nothing was restored. Close them and try again. Your saved changes are still kept.', { stashClash: true, files: pre.same });
  } else {
    r = await git(['stash', 'pop', ref], { cwd: root, timeout: T_HOOKS });
  }
  if (r.code !== 0) {
    const e = await explain(r, root);
    if (e.conflict) e.error = 'Your set-aside changes overlap with newer changes. ' + e.error + ' The set-aside copy is still kept.';
    return e;
  }
  return { ok: true, message: 'Your set-aside changes are back.' };
}

/** The saved new files of a stash that already exist in the folder: { same: [...], different: [...] } or { fail }. */
async function untrackedClash(root, ref) {
  const has3 = await git(['rev-parse', '--verify', '--quiet', ref + '^3'], { cwd: root });
  if (has3.code !== 0) return { same: [], different: [] }; // this stash has no new files
  const lt = await git(['ls-tree', '-r', '-z', '--full-tree', ref + '^3'], { cwd: root });
  if (lt.code !== 0) return { fail: await explain(lt, root) };
  const saved = [];
  for (const rec of zlist(lt.stdout)) { const m = /^(\d{6}) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(rec); if (m) saved.push({ path: m[3], id: m[2] }); }
  const there = saved.filter((x) => { try { fs.lstatSync(path.join(root, x.path)); return true; } catch (_) { return false; } });
  const same = [];
  const different = [];
  const plain = there.filter((x) => !/[\r\n]/.test(x.path) && x.path[0] !== '"' && isFile(path.join(root, x.path)));
  for (const x of there) if (plain.indexOf(x) === -1) different.push(x.path);
  if (plain.length) {
    const h = await git(['hash-object', '--stdin-paths'], { cwd: root, input: plain.map((x) => x.path).join('\n') + '\n', timeout: T_HOOKS });
    const ids = h.code === 0 ? h.stdout.split(/\r?\n/).filter(Boolean) : [];
    plain.forEach((x, k) => { (ids.length === plain.length && ids[k] === x.id ? same : different).push(x.path); });
  }
  return { same, different };
}

async function popOverIdentical(root, ref, files) {
  const lines = files.filter((f) => !/[\r\n]/.test(f));
  if (lines.length !== files.length) return null;
  const aside = path.join(await gitDirOf(root), 'studio-unstash-' + Date.now());
  const moved = [];
  try {
    for (const f of lines) {
      const from = path.join(root, f);
      const to = path.join(aside, f);
      if (!isInside(root, from)) throw new Error('outside');
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      moved.push([from, to]);
    }
  } catch (_) {
    for (const [from, to] of moved.reverse()) { try { fs.renameSync(to, from); } catch (__) { /* stays in .git, see below */ } }
    return null;
  }
  const r = await git(['stash', 'pop', ref], { cwd: root, timeout: T_HOOKS });
  if (r.code !== 0) {
    for (const [from, to] of moved.reverse()) { try { if (!fs.existsSync(from)) { fs.mkdirSync(path.dirname(from), { recursive: true }); fs.renameSync(to, from); } } catch (_) { /* left in .git/studio-unstash-* */ } }
  }
  // Whatever is left there is byte-identical to the stash's own copy, and a failed pop keeps the stash: nothing is lost.
  try { fs.rmSync(aside, { recursive: true, force: true }); } catch (_) { /* harmless leftover inside .git */ }
  return r;
}

async function _discard(root) {
  const st = await readStatus(root);
  if (st.res) return explain(st.res, root);
  if (!st.entries.length) return { ok: true, message: 'There is nothing to discard.', discarded: 0 };
  if (st.unborn) {
    return fail('This project has no commit yet, so there is no saved version to go back to. Nothing was discarded. Commit first, or delete the files yourself.', { noCommits: true });
  }
  const op = await operationOf(root);
  if (op) {
    return fail('A ' + OP_WORD[op] + ' is not finished yet. Cancel the ' + OP_WORD[op] + ' first, or finish it (resolve and commit). Nothing was discarded.', { conflict: true, operation: op });
  }
  if (st.entries.some((e) => e.status === 'U')) {
    // conflicts left by restoring a stash: there is no merge to cancel. Marking the files as handled lets the
    // backup below take them exactly as they are, conflict markers included.
    const add = await git(['add', '-A'], { cwd: root, timeout: T_HOOKS });
    if (add.code !== 0) return Object.assign(await explain(add, root), { discarded: 0 });
  }
  const label = 'studio-backup ' + new Date().toISOString();
  const r = await setAside(root, st, label);
  if (!r.ok) return Object.assign(r, { discarded: 0 });
  if (r.nothing) return { ok: true, message: 'There is nothing to discard.', discarded: 0 };
  const n = Math.max(0, st.entries.length - r.kept.length);
  return { ok: true, message: 'Discarded changes in ' + n + ' file' + (n === 1 ? '' : 's') + '. A backup was kept: use Unstash to get them back.' + keptText(r.kept), backup: label, discarded: n, kept: r.kept };
}

async function _undoCommit(root) {
  if (!(await hasHead(root))) return fail('There is no commit to undo yet.', { noCommits: true });
  const parents = await git(['rev-list', '--parents', '-n', '1', 'HEAD'], { cwd: root });
  if (parents.code !== 0) return explain(parents, root);
  const ids = parents.stdout.trim().split(/\s+/).filter(Boolean);
  if (ids.length < 2) return fail('This is the first commit of the project. It cannot be undone.', { firstCommit: true });
  if (ids.length > 2) return fail('The last commit is a merge. Undoing a merge is not supported here.', { merge: true });
  const op = await operationOf(root);
  if (op) return fail('A ' + OP_WORD[op] + ' is not finished yet. Finish or cancel it first, then undo the commit.', { operation: op });
  const onRemote = await git(['for-each-ref', '--count=1', '--contains', 'HEAD', '--format=%(refname)', 'refs/remotes'], { cwd: root });
  let pushed = onRemote.code === 0 && !!onRemote.stdout.trim();
  if (!pushed) {
    const up = await git(['rev-parse', '--verify', '--quiet', '@{upstream}'], { cwd: root });
    if (up.code === 0 && up.stdout.trim()) {
      const anc = await git(['merge-base', '--is-ancestor', 'HEAD', up.stdout.trim()], { cwd: root });
      pushed = anc.code === 0;
    }
  }
  if (pushed) return fail('The last commit is already online, so it cannot be undone here. Make a new commit that fixes it instead.', { pushed: true });
  const r = await git(['reset', '--soft', 'HEAD~1'], { cwd: root });
  if (r.code !== 0) return explain(r, root);
  return { ok: true, message: 'The last commit was undone. Its changes are still in your files, ready to commit again.', undone: ids[0] };
}

async function _newBranch(root, p) {
  const bad = branchNameError(p.name);
  if (bad) return fail(bad, { invalidName: true });
  const chk = await git(['check-ref-format', '--branch', p.name], { cwd: root });
  if (chk.code !== 0) return fail('This branch name is not allowed by Git. Use letters, numbers, dashes and slashes.', { invalidName: true });
  if (await refExists(root, 'refs/heads/' + p.name)) return fail('A branch named ' + p.name + ' already exists. Pick another name.', { exists: true });
  if ((await operationOf(root)) === 'rebase') return fail('A rebase is not finished yet. Finish or cancel it first, then create the branch.', { operation: 'rebase' });
  const args = ['checkout', '-b', p.name];
  if (p.from != null && p.from !== '') {
    const badFrom = branchNameError(p.from);
    if (badFrom) return fail('The starting point is not valid. ' + badFrom, { invalidName: true });
    const ok = await git(['rev-parse', '--verify', '--quiet', p.from + '^{commit}'], { cwd: root });
    if (ok.code !== 0) return fail('The starting branch ' + p.from + ' was not found.', { notFound: true });
    // When the local starting branch is only behind GitHub (nothing of its own), start from the newer GitHub copy.
    let start = p.from;
    const remoteRef = 'refs/remotes/origin/' + p.from;
    if ((await refExists(root, 'refs/heads/' + p.from)) && (await refExists(root, remoteRef))) {
      const anc = await git(['merge-base', '--is-ancestor', 'refs/heads/' + p.from, remoteRef], { cwd: root });
      if (anc.code === 0) start = 'origin/' + p.from;
    }
    args.push('--no-track', start, '--');
  }
  const r = await git(args, { cwd: root, timeout: T_HOOKS });
  if (r.code !== 0) return explain(r, root);
  return { ok: true, message: 'Created branch ' + p.name + ' and switched to it.', branch: p.name };
}

async function _checkout(root, p) {
  const bad = branchNameError(p.name);
  if (bad) return fail(bad, { invalidName: true });
  const name = p.name;
  const st = await readStatus(root, { untracked: 'no' });
  if (st.res) return explain(st.res, root);
  if (!st.detached && st.branch === name && !st.unborn) return { ok: true, message: 'You are already on ' + name + '.', branch: name };
  const op = await operationOf(root);
  if (op) return fail('A ' + OP_WORD[op] + ' is not finished yet. Finish or cancel it first, then switch branches.', { operation: op, conflict: st.entries.some((e) => e.status === 'U') });
  let args = null;
  let target = name;
  if (await refExists(root, 'refs/heads/' + name)) {
    args = ['checkout', name, '--'];
  } else {
    const rm = await remoteMap(root);
    const order = rm.names.slice().sort((x, y) => (x === 'origin' ? -1 : y === 'origin' ? 1 : 0));
    for (const remote of order) {
      if (await refExists(root, 'refs/remotes/' + remote + '/' + name)) { args = ['checkout', '-b', name, '--track', remote + '/' + name]; break; }
    }
    if (!args) {
      for (const remote of order) {
        if (name.indexOf(remote + '/') !== 0 || !(await refExists(root, 'refs/remotes/' + name))) continue;
        const short = name.slice(remote.length + 1);
        if (branchNameError(short)) continue;
        target = short;
        args = (await refExists(root, 'refs/heads/' + short)) ? ['checkout', short, '--'] : ['checkout', '-b', short, '--track', name];
        break;
      }
    }
  }
  if (!args) return fail('The branch ' + name + ' was not found. It may have been deleted or renamed.', { notFound: true });
  const r = await git(args, { cwd: root, timeout: T_HOOKS });
  if (r.code !== 0) return explain(r, root);
  return { ok: true, message: 'Switched to ' + target + '.', branch: target };
}

async function _deleteBranch(root, p) {
  const bad = branchNameError(p.name);
  if (bad) return fail(bad, { invalidName: true });
  const name = p.name;
  const st = await readStatus(root, { untracked: 'no' });
  if (st.res) return explain(st.res, root);
  if (!st.detached && st.branch === name) return fail('You are on this branch right now. Switch to another branch first, then delete it.', { current: true });
  const def = await defaultBranchOf(root, null);
  // checked before anything else, so it also covers remote: true (the online copy) and force: true
  if (isProtectedFor(name, def, p[PROTECTED_LIST])) {
    return fail('The branch ' + name + ' is protected and cannot be deleted here, not on this computer and not online. Protected branches are main, master, the default branch, release/ branches and the list in Settings.', { protected: true });
  }

  const force = p.force === true;
  const hasLocal = await refExists(root, 'refs/heads/' + name);
  const rm = await remoteMap(root);
  const remote = pickRemote(rm);
  const wantRemote = p.remote === true;
  const hasRemote = wantRemote && !!remote && (await refExists(root, 'refs/remotes/' + remote + '/' + name));
  if (!hasLocal && !hasRemote) {
    return fail(wantRemote ? 'The branch ' + name + ' was not found.' : 'There is no local branch named ' + name + '.', { notFound: true });
  }
  const unmergedMsg = 'The branch ' + name + ' has work that is not merged yet. Deleting it would lose that work. Confirm to delete it anyway.';
  if (hasRemote && !force) {
    let base = null;
    if (await refExists(root, 'refs/remotes/' + remote + '/' + def)) base = 'refs/remotes/' + remote + '/' + def;
    else if (await refExists(root, 'refs/heads/' + def)) base = 'refs/heads/' + def;
    const anc = base ? await git(['merge-base', '--is-ancestor', 'refs/remotes/' + remote + '/' + name, base], { cwd: root }) : { code: 1 };
    if (anc.code !== 0) return fail(unmergedMsg, { unmerged: true });
  }
  if (hasLocal) {
    // Git only calls a branch merged when it is part of the branch you stand on. A branch that is fully contained
    // in the main branch (here or online) holds no work of its own either, wherever you are.
    let safeAnyway = false;
    if (!force) {
      for (const base of ['refs/heads/' + def, remote ? 'refs/remotes/' + remote + '/' + def : null]) {
        if (!base || !(await refExists(root, base))) continue;
        const anc = await git(['merge-base', '--is-ancestor', 'refs/heads/' + name, base], { cwd: root });
        if (anc.code === 0) { safeAnyway = true; break; }
      }
    }
    const r = await git(['branch', force || safeAnyway ? '-D' : '-d', '--', name], { cwd: root });
    if (r.code !== 0) {
      const e = await explain(r, root);
      if (e.unmerged) e.error = unmergedMsg;
      return e;
    }
  }
  if (hasRemote) {
    const r = await git(['push', remote, '--delete', 'refs/heads/' + name], { cwd: root, timeout: T_NET });
    if (r.code !== 0) {
      const e = await explain(r, root);
      if (hasLocal) e.error = 'The branch was deleted on this computer, but not online. ' + e.error;
      return Object.assign(e, { localDeleted: hasLocal });
    }
  }
  return { ok: true, message: 'Deleted branch ' + name + (hasRemote ? (hasLocal ? ' here and online.' : ' online.') : '.'), localDeleted: hasLocal, remoteDeleted: hasRemote };
}

async function _setRemote(root, p) {
  const bad = remoteUrlError(p.url);
  if (bad) return fail(bad);
  const rm = await remoteMap(root);
  const had = rm.names.indexOf('origin') !== -1;
  const r = await git(had ? ['remote', 'set-url', 'origin', p.url] : ['remote', 'add', 'origin', p.url], { cwd: root });
  if (r.code !== 0) return explain(r, root);
  return { ok: true, message: had ? 'The online repository address was updated.' : 'The project is now connected to the online repository.', url: mask(p.url), replaced: had };
}

const clone = safe(async (p) => {
  if (!exe('git')) return missing('git');
  const bad = remoteUrlError(p.url);
  if (bad) return fail(bad);
  if (typeof p.dir !== 'string' || !p.dir.trim() || p.dir.indexOf('\0') !== -1 || !path.isAbsolute(p.dir)) return fail('Pick a folder to put the project in.');
  const dir = path.resolve(p.dir);
  return enqueue(dir, async () => {
    let existed = false;
    try {
      const st = await fsp.stat(dir);
      existed = true;
      if (!st.isDirectory()) return fail('There is already a file with this name. Pick another folder.');
      if ((await fsp.readdir(dir)).length) return fail('The destination folder already exists and is not empty. Pick an empty folder.', { exists: true });
    } catch (_) { /* does not exist: fine */ }
    const parent = path.dirname(dir);
    try { await fsp.mkdir(parent, { recursive: true }); } catch (_) { return fail('The folder ' + parent + ' could not be created.'); }
    const r = await git(['clone', '--', p.url, dir], { cwd: parent, timeout: T_CLONE });
    if (r.code !== 0) {
      // only remove what this call created itself
      if (!existed) { try { await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 }); } catch (_) { /* leave it */ } }
      return explain(r, null);
    }
    return { ok: true, message: 'The project was downloaded.', dir };
  });
});

/** The addresses Git would really talk to for this folder (after url.*.insteadOf rewriting), fetch and push. */
async function effectiveRemotes(root) {
  const rm = await remoteMap(root);
  const urls = [];
  for (const name of rm.names) {
    for (const extra of [[], ['--push']]) {
      const r = await git(['remote', 'get-url', '--all', ...extra, name], { cwd: root });
      if (r.code !== 0) { urls.push(rm.urls[name]); continue; }
      for (const u of r.stdout.split(/\r?\n/)) if (u.trim()) urls.push(u.trim());
    }
  }
  return { names: rm.names, urls: Array.from(new Set(urls)) };
}
function isLocalFolderUrl(u) {
  return typeof u === 'string' && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u) && u.indexOf('::') === -1 && !/^\\\\|^\/\//.test(u) && path.isAbsolute(u) && !/^[^\\/]+@[^\\/]+:/.test(u);
}
/** Read-only: does this folder talk to folders on this computer only? Used by automated tests before any push or pull. */
const remoteCheck = reader(async (root) => {
  const e = await effectiveRemotes(root);
  return { ok: true, hasRemote: e.names.length > 0, local: e.names.length > 0 && e.urls.every(isLocalFolderUrl), urls: e.urls.map(mask) };
});

/**
 * Gets out of an unfinished merge, rebase, cherry-pick or revert and puts the folder back as it was before it started.
 * Conflicts left by restoring a stash have nothing to cancel: those files go into a backup stash instead.
 */
async function _abort(root) {
  const op = await operationOf(root);
  if (op) {
    const r = await git([op, '--abort'], { cwd: root, timeout: T_HOOKS });
    if (r.code !== 0) return explain(r, root);
    return { ok: true, message: 'The ' + OP_WORD[op] + ' was cancelled. Your files are back as they were before it.', operation: op };
  }
  const st = await readStatus(root);
  if (st.res) return explain(st.res, root);
  if (!st.entries.some((e) => e.status === 'U')) return fail('There is no unfinished merge to cancel.', { nothingToAbort: true });
  const d = await _discard(root);
  if (!d.ok) return d;
  return { ok: true, message: 'The conflicting changes were moved to a backup. Your files are back at the last commit.', backup: d.backup, discarded: d.discarded };
}

const fetch = writer(_fetch);
const pull = writer(_pull);
const push = writer(_push);
const sync = writer(_sync);
const commitRaw = writer(_commit);
/**
 * git:commit. `opts.secretGuard` is the person's Studio setting (register reads it on every call); without it the
 * guard is on. Like the protected branch list it travels under a Symbol, so a payload can never switch it off.
 * `p.allowSecrets: true` is the person's own decision to commit anyway after Studio stopped a commit.
 */
function commit(p, opts) {
  const q = Object.assign({}, p && typeof p === 'object' ? p : {});
  q[SECRET_GUARD] = !(opts && opts.secretGuard === false);
  return commitRaw(q);
}
const stash = writer(_stash);
const unstash = writer(_unstash);
const discard = writer(_discard);
const undoCommit = writer(_undoCommit);
const newBranch = writer(_newBranch);
const checkout = writer(_checkout);
const deleteBranchRaw = writer(_deleteBranch);
/**
 * git:deleteBranch. `opts.protectedBranches` is the person's list (register reads it from the Studio settings on every
 * call); without it the setting's default (main, master) applies. It is never taken from the payload.
 */
function deleteBranch(p, opts) {
  const q = Object.assign({}, p && typeof p === 'object' ? p : {});
  q[PROTECTED_LIST] = cleanProtectedList(opts && opts.protectedBranches !== undefined ? opts.protectedBranches : DEFAULT_PROTECTED);
  return deleteBranchRaw(q);
}
const setRemote = writer(_setRemote);
const abortMerge = writer(_abort);

// ---------------------------------------------------------------- IPC wiring

function register(handle, ctx) {
  const emit = (cwd) => {
    try { if (ctx && typeof ctx.emit === 'function' && cwd) ctx.emit('git:changed', { cwd }); } catch (_) { /* never break a call */ }
  };
  const audit = (action, detail) => {
    try { if (ctx && typeof ctx.audit === 'function') ctx.audit(action, detail); } catch (_) { /* never break a call */ }
  };
  // Automated runs must never talk to a real server: there, anything that pushes, pulls or fetches only runs when
  // the test asked for local remotes AND every address of the folder really is a folder on this computer.
  const testing = !!(ctx && ctx.testing);
  const touchesRemote = (name, p) => ['fetch', 'pull', 'push', 'sync'].indexOf(name) !== -1 || (name === 'commit' && p.push) || (name === 'deleteBranch' && p.remote === true);
  const testGuard = async (name, p) => {
    if (!testing || process.env.ZOT_STUDIO_ALLOW_LIVE || !touchesRemote(name, p)) return null;
    const blocked = { ok: false, error: 'Switched off in automated tests.', testBlocked: true };
    if (!process.env.ZOT_STUDIO_ALLOW_LOCAL_GIT) return blocked;
    const o = await openRepo(p);
    if (o.fail || !o.root) return null; // no repository: the call fails by itself without touching anything
    const e = await effectiveRemotes(o.root);
    return e.urls.every(isLocalFolderUrl) ? null : Object.assign(blocked, { error: 'Switched off in automated tests: this folder is connected to a real server.' });
  };
  const read = { info, diff, branches, log, remoteCheck };
  for (const name of Object.keys(read)) handle('git:' + name, (p) => read[name](p));

  const write = { init, fetch, pull, push, sync, stash, unstash, undoCommit, commit, discard, newBranch, checkout, deleteBranch, setRemote, clone, abortMerge };
  for (const name of Object.keys(write)) {
    handle('git:' + name, async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const stop = await safe(() => testGuard(name, p))();
      if (stop) return stop;
      let r;
      if (name === 'deleteBranch') {
        // the protected list is read fresh from Studio's settings on every call: the main process is the trust boundary
        let list = DEFAULT_PROTECTED;
        try { if (ctx && ctx.settings && typeof ctx.settings.get === 'function') list = ctx.settings.get('git.protectedBranches', DEFAULT_PROTECTED); } catch (_) { list = DEFAULT_PROTECTED; }
        r = await deleteBranch(p, { protectedBranches: list });
      } else if (name === 'commit') {
        let on = true;
        try { if (ctx && ctx.settings && typeof ctx.settings.get === 'function') on = ctx.settings.get('git.secretGuard', true) !== false; } catch (_) { on = true; }
        r = await commit(p, { secretGuard: on });
      } else {
        r = await write[name](p);
      }
      emit(name === 'clone' ? p.dir : p.cwd);
      const ok = !!(r && r.ok);
      // only names, line numbers and kinds: a secret itself is never written anywhere
      if (name === 'commit' && r && Array.isArray(r.secrets)) audit('git:secretGuard', { cwd: p.cwd, count: r.secretsTotal || r.secrets.length, files: [...new Set(r.secrets.map((s) => s.file))].slice(0, 20), kinds: [...new Set(r.secrets.map((s) => s.kind))] });
      if (name === 'commit' && p.allowSecrets === true) audit('git:commitAllowSecrets', { cwd: p.cwd, ok });
      if (name === 'push' || name === 'sync' || (name === 'commit' && p.push)) audit('git:push', { cwd: p.cwd, via: name, ok, branch: r && r.branch });
      else if (name === 'discard') audit('git:discard', { cwd: p.cwd, ok, backup: r && r.backup, files: r && r.discarded });
      else if (name === 'deleteBranch') audit('git:deleteBranch', { cwd: p.cwd, ok, name: typeof p.name === 'string' ? p.name.slice(0, 200) : null, remote: p.remote === true, force: p.force === true });
      else if (name === 'undoCommit') audit('git:undoCommit', { cwd: p.cwd, ok, sha: r && r.undone });
      else if (name === 'abortMerge') audit('git:abortMerge', { cwd: p.cwd, ok, operation: r && r.operation, backup: r && r.backup });
      return r;
    });
  }
}

module.exports = {
  register,
  info, diff, branches, log, remoteCheck,
  init, fetch, pull, push, sync, stash, unstash, undoCommit, commit, discard,
  newBranch, checkout, deleteBranch, setRemote, clone, abortMerge,
  parseGithubUrl, isValidBranchName, branchNameError, isProtectedBranch, isProtectedFor, parseDiff, mask,
  // shared with github.cjs and the unit tests; not part of the IPC surface
  _internal: {
    exe, exeOverride, run, git, explain, fail, missing, safe, enqueue, openRepo, needRepo, readStatus, parseStatus, parseNumstat,
    remoteMap, pickRemote, refExists, hasHead, headSha, checkCwd, remoteUrlError, detailOf, _init, operationOf, effectiveRemotes, isLocalFolderUrl, MSG, T_LOCAL, T_NET,
    scanStaged, scanSecretLine, secretFileKind, isPlaceholder, maskSecret, SECRET_MAX_LINES, SECRET_MAX_FILE,
  },
};
