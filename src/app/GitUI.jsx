// The real Git and GitHub interface of Zot Studio: status bar, branch picker, changes panel, Git panel.
// Same look as the approved mockup (src/mockup), wired to the git:* and gh:* channels of docs/CONTRACT.md.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Folder, FolderOpen, FolderX, Github, GitBranch, ArrowDownUp, Upload, Download, GitCommitHorizontal, GitPullRequest,
  GitMerge, Copy, ExternalLink, Code2, Terminal, Check, Search, Plus, Cloud, Laptop, X, ShieldAlert, ChevronUp,
  ChevronRight, Link2, Trash2, RotateCw, RotateCcw, RefreshCw, Archive, ArchiveRestore, Undo2, CircleCheck, CircleDot,
  TriangleAlert, Sparkles, ChevronsDownUp, ChevronsUpDown, FileDiff, LoaderCircle, Info,
} from 'lucide-react';
import { I, Pop, MenuItem, Tip, Modal, InfoDot, DiffStat, Resizer, notify, store, useStoredNumber, useSize } from '../mockup/ui.jsx';
import { GIT_ACTIONS } from '../mockup/gitActions.js';
import { api, on } from './api.js';
import { reportView } from './PreviewUI.jsx';
import './git-extra.css';

/* ================================================================ helpers */
const EMPTY = Object.freeze([]);
const MAX_ROWS = 600;
const MAX_BRANCH_ROWS = 400;
const MAX_DIFF_ROWS = 5000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
const fmtCount = (n) => (n > 999 ? '999+' : n);
const firstLine = (s) => str(s).split('\n')[0].trim();

function toMs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? (v < 1e11 ? v * 1000 : v) : null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  const s = String(v).trim();
  if (/^\d+$/.test(s)) { const n = Number(s); return n < 1e11 ? n * 1000 : n; }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}
const pad2 = (n) => String(n).padStart(2, '0');

export function absDate(v, withTime) {
  const t = toMs(v);
  if (t == null) return '';
  const d = new Date(t);
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return withTime ? `${day} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : day;
}

// just now, 5 min ago, 3 hours ago, yesterday, 4 days ago, then a date.
export function relTime(v, now = Date.now()) {
  const t = toMs(v);
  if (t == null) return '';
  const s = Math.floor((now - t) / 1000);
  if (s < 60) return s > -3600 ? 'just now' : absDate(t);
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return absDate(t);
}

const normPath = (p) => str(p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const within = (child, parent) => !!parent && (child === parent || child.startsWith(parent + '\\'));
function sameRepo(eventCwd, cwd, root) {
  const e = normPath(eventCwd);
  if (!e) return true; // an event without a folder: refreshing is the safe answer
  const c = normPath(cwd), r = normPath(root);
  return within(c, e) || within(e, c) || within(e, r);
}

function toErr(r, fallback) {
  const base = fallback || 'Something went wrong. Try again.';
  if (!r || typeof r !== 'object') return { error: base, detail: '' };
  const e = str(r.error).trim();
  if (r.missing) return { error: 'This action is not available in this version of Zot Studio yet.', detail: e, missing: true };
  const detail = str(r.detail).trim();
  const needsIdentity = !!r.needsIdentity || /user\.(name|email)|tell me who you are/i.test(e + ' ' + detail);
  return { error: (e || base).slice(0, 800), detail: detail === e ? '' : detail.slice(0, 20000), needsIdentity };
}
function okMessage(r, fallback) {
  const m = r && typeof r.message === 'string' ? r.message.trim() : '';
  return m && m.length <= 90 && !m.includes('\n') ? m : fallback;
}

function useAlive() {
  const ref = useRef(true);
  useEffect(() => { ref.current = true; return () => { ref.current = false; }; }, []);
  return ref;
}
function useSay(toast) {
  const ref = useRef(toast);
  ref.current = toast;
  return useCallback((m) => { try { (typeof ref.current === 'function' ? ref.current : notify)(m); } catch { /* a toast must never break an action */ } }, []);
}
function copyTo(text, label, say) {
  try { const p = navigator.clipboard.writeText(String(text)); if (p && p.catch) p.catch(() => {}); say(label); } catch { say('Could not copy'); }
}
async function openExternal(url, say, label) {
  const r = await api('shell:openExternal', { url });
  if (r && r.ok === false) say(str(r.error) || 'Could not open the browser'); else if (label) say(label);
}

// Never show a user name or token that may be embedded in a remote URL.
const cleanUrl = (u) => str(u).replace(/\/\/[^/@\s]+@/, '//');

function readSetting(s, key, fallback) {
  if (!s || typeof s !== 'object') return fallback;
  if (s[key] !== undefined && s[key] !== null) return s[key];
  let cur = s;
  for (const part of key.split('.')) { if (cur == null || typeof cur !== 'object') return fallback; cur = cur[part]; }
  return cur === undefined || cur === null ? fallback : cur;
}
function useStudioSettings() {
  const [s, setS] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => { api('cfg:studioGet').then(r => { if (live && r && r.ok && r.settings && typeof r.settings === 'object') setS(r.settings); }); };
    load();
    const off = on('settings:changed', load);
    return () => { live = false; try { off(); } catch { /* ignore */ } };
  }, []);
  return useMemo(() => {
    const raw = readSetting(s, 'git.protectedBranches', null);
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
    return {
      confirmPushDefault: readSetting(s, 'git.confirmPushDefault', true) !== false,
      confirmMerge: readSetting(s, 'git.confirmMerge', true) !== false,
      protectedBranches: list.map(x => str(x).trim()).filter(Boolean),
    };
  }, [s]);
}
function isProtected(name, defaultBranch, patterns) {
  if (!name) return false;
  if (name === defaultBranch || name === 'main' || name === 'master' || name.startsWith('release/')) return true;
  for (const p of patterns || EMPTY) {
    if (p === name) return true;
    if (p.endsWith('*') && name.startsWith(p.slice(0, -1))) return true;
  }
  return false;
}

// One tolerant reading of the `git` object from useGit, so no component touches raw fields.
function readGit(git) {
  const g = git && typeof git === 'object' ? git : {};
  const raw = g.info && typeof g.info === 'object' ? g.info : null;
  const info = raw && raw.ok !== false ? raw : null;
  let error = null;
  if (g.error) error = typeof g.error === 'string' ? g.error : str(g.error.error) || 'Git is not responding.';
  else if (raw && raw.ok === false) error = str(raw.error) || 'Could not read the Git status.';
  const isRepo = !!(info && info.isRepo);
  const github = isRepo && info.github && typeof info.github === 'object' && info.github.owner && info.github.name
    ? { owner: str(info.github.owner), name: str(info.github.name) } : null;
  const last = isRepo && info.lastCommit && typeof info.lastCommit === 'object' ? info.lastCommit : null;
  const branch = isRepo ? str(info.branch) : '';
  const detached = isRepo && (!!info.detached || !branch);
  const sha = last ? str(last.sha).slice(0, 7) : '';
  return {
    info, error, isRepo, github, last, branch, detached,
    loading: !info && !error && (!!g.loading || !raw),
    busy: g.busy || null,
    // on a detached HEAD the backend's branch field holds the short commit id: say plainly that this is no branch
    branchLabel: detached ? `detached at ${branch || sha || 'a commit'}` : branch || 'no branch',
    files: isRepo && Array.isArray(info.files) ? info.files : EMPTY,
    ahead: isRepo ? num(info.ahead) : 0,
    behind: isRepo ? num(info.behind) : 0,
    upstream: isRepo ? str(info.upstream) : '',
    remoteUrl: isRepo ? cleanUrl(info.remoteUrl) : '',
    hasRemote: isRepo && (!!info.remoteUrl || !!github),
    defaultBranch: isRepo ? str(info.defaultBranch) : '',
    stashCount: isRepo ? num(info.stashCount) : 0,
    root: isRepo ? str(info.root) : '',
    // 'merge' | 'rebase' | 'cherry-pick' | 'revert' while one is unfinished (from the backend), otherwise ''
    operation: isRepo && /^(merge|rebase|cherry-pick|revert)$/.test(str(info.operation)) ? str(info.operation) : '',
    upstreamGone: isRepo && !!info.upstreamGone,
    filesTotal: isRepo && info.filesTruncated ? num(info.filesTotal) : 0,
    act: typeof g.act === 'function' ? g.act : async () => ({ ok: false, error: 'Git is not ready yet. Try again in a moment.' }),
    refresh: typeof g.refresh === 'function' ? g.refresh : async () => null,
  };
}
const stampOf = (v) => [v.branch, v.last ? str(v.last.sha) : '', v.ahead, v.behind, v.stashCount, v.upstream].join('|');

/* ================================================================== useGit */
export function useGit(cwd) {
  const dir = cwd ? String(cwd) : null;
  const [state, setState] = useState({ cwd: null, info: null, error: null });
  const [busy, setBusy] = useState(null);
  const cwdRef = useRef(dir);
  const rootRef = useRef('');
  const running = useRef(null);
  const queued = useRef(false);
  const busyRef = useRef(null);
  const sig = useRef('');
  const alive = useAlive();
  cwdRef.current = dir;

  const refresh = useCallback(() => {
    if (!cwdRef.current) return Promise.resolve(null);
    if (running.current) { queued.current = true; return running.current; }
    const p = (async () => {
      let last = null;
      try {
        do {
          queued.current = false;
          const d = cwdRef.current;
          if (!d) break;
          const r = await api('git:info', { cwd: d });
          if (!alive.current) return null;
          if (cwdRef.current !== d) { queued.current = true; continue; } // answer for a folder we already left
          last = r;
          if (r && r.ok) {
            rootRef.current = str(r.root);
            let s = '';
            try { s = d + '\n' + JSON.stringify(r); } catch { s = d + '\n' + Math.random(); }
            if (s !== sig.current) { sig.current = s; setState({ cwd: d, info: r, error: null }); } // unchanged poll: no re-render
          } else {
            const msg = toErr(r, 'Could not read the Git status of this folder.').error;
            sig.current = '';
            setState(prev => ({ cwd: d, info: prev.cwd === d ? prev.info : null, error: msg }));
          }
        } while (queued.current);
      } finally {
        running.current = null;
      }
      return last;
    })();
    running.current = p;
    return p;
  }, [alive]);

  useEffect(() => {
    rootRef.current = '';
    sig.current = '';
    if (!dir) return undefined;
    refresh();
    const off = on('git:changed', (p) => { if (sameRepo(p && p.cwd, cwdRef.current, rootRef.current)) refresh(); });
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const onFocus = () => { refresh(); };
    const onVisible = () => { if (visible()) refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => { if (visible()) refresh(); }, 20000);
    return () => {
      try { off(); } catch { /* ignore */ }
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [dir, refresh]);

  const act = useCallback(async (channel, payload, opts) => {
    const d = cwdRef.current;
    if (!d) return { ok: false, error: 'No project folder is open.' };
    if (busyRef.current) return { ok: false, busy: true, error: 'Another Git action is still running. Wait for it to finish.' };
    const name = (opts && opts.name) || channel;
    busyRef.current = name;
    setBusy(name);
    let r = null;
    try {
      r = await api(channel, { ...(payload || {}), cwd: d });
      if (alive.current && cwdRef.current === d) await refresh();
    } catch (e) {
      r = { ok: false, error: str(e && e.message) || 'Something went wrong.' };
    } finally {
      busyRef.current = null;
      if (alive.current) setBusy(null);
    }
    if (r && r.ok && opts && typeof opts.success === 'function') { try { opts.success(r); } catch { /* caller's problem, not ours */ } }
    return r || { ok: false, error: 'Something went wrong.' };
  }, [alive, refresh]);

  const mine = !!dir && state.cwd === dir;
  return {
    info: mine ? state.info : null,
    error: mine ? state.error : null,
    loading: !!dir && !mine,
    busy,
    refresh,
    act,
  };
}

/* ============================================================ small pieces */
const Spin = ({ s = 13 }) => <I i={LoaderCircle} s={s} className="spin" />;

function PanelHead({ title, meta, onClose, children }) {
  return (
    <div className="panel-h">
      <b>{title}</b>
      {meta && <span className="panel-meta">{meta}</span>}
      <div className="grow" />
      {children}
      <button className="ibtn sm" onClick={onClose} title="Close panel"><I i={X} s={15} /></button>
    </div>
  );
}

function GitButton({ action, onClick, icon, label, badge, disabled, variant = '', place = 'top', busy }) {
  const info = GIT_ACTIONS[action] || { title: label || action, what: '', risk: 'safe' };
  return (
    <Tip info={info} place={place}>
      <button className={`gbtn ${variant}`} onClick={onClick} disabled={disabled || busy}>
        {busy ? <Spin s={14} /> : <I i={icon} s={14} />}
        <span>{label || info.title}</span>
        {badge ? <span className="gbtn-badge">{fmtCount(badge)}</span> : null}
        <InfoDot />
      </button>
    </Tip>
  );
}

function DiffView({ rows }) {
  return (
    <div className="diff">
      {rows.map((r, i) => {
        if (!r || typeof r !== 'object') return null;
        if (r.t === 'h') return <div key={i} className="dl hunk"><span className="ln" /><span className="ln" /><span className="sg" /><span className="dc">{str(r.l)}</span></div>;
        return (
          <div key={i} className={`dl ${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}`}>
            <span className="ln">{r.a ?? ''}</span>
            <span className="ln">{r.b ?? ''}</span>
            <span className="sg">{r.t === '+' ? '+' : r.t === '-' ? '−' : ''}</span>
            <span className="dc">{str(r.l) || ' '}</span>
          </div>
        );
      })}
    </div>
  );
}

function CmdLine({ cmd, say }) {
  return (
    <div className="gx-cmd">
      <code title={cmd}>{cmd}</code>
      <button className="ibtn xs" title="Copy this command" onClick={() => copyTo(cmd, 'Command copied', say)}><I i={Copy} s={12} /></button>
    </div>
  );
}

// Persistent error near the action. `err` = { error, detail?, needsIdentity?, title? }.
function ErrorNote({ err, onClose, cwd, say, className = '', children }) {
  const [open, setOpen] = useState(false);
  const errKey = err ? str(err.error) + '\n' + str(err.detail) : '';
  useEffect(() => { setOpen(false); }, [errKey]);
  if (!err) return null;
  return (
    <div className={`gx-err ${className}`} role="alert">
      <I i={TriangleAlert} s={14} />
      <div className="gx-err-main">
        {err.title && <b>{err.title}</b>}
        <span>{err.error}</span>
        {err.needsIdentity && (
          <>
            <span>Git does not know who you are yet. Run these two commands once, with your own name and email, then commit again:</span>
            <CmdLine cmd={'git config --global user.name "Your Name"'} say={say} />
            <CmdLine cmd={'git config --global user.email "you@example.com"'} say={say} />
            {cwd && <button className="btn sm" onClick={async () => { const r = await api('shell:openTerminal', { cwd }); say(r && r.ok === false ? (str(r.error) || 'Could not open a terminal') : 'Opening a terminal in the project folder'); }}><I i={Terminal} s={13} /> Open terminal here</button>}
          </>
        )}
        {children}
        {err.detail ? <button className="link" onClick={() => setOpen(o => !o)}>{open ? 'Hide details' : 'Show details'}</button> : null}
        {open && err.detail ? <pre>{err.detail}</pre> : null}
      </div>
      {onClose && <button className="ibtn xs" title="Dismiss" onClick={onClose}><I i={X} s={12} /></button>}
    </div>
  );
}

// Loads one read-only channel for a folder. Keeps the old data while reloading, drops answers for an old folder.
function useFetch(channel, cwd, stamp, enabled = true, limit) {
  const [st, setSt] = useState({ cwd: null, data: null, error: null, loading: false });
  const [n, setN] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    if (!cwd || !enabled) return undefined;
    const my = ++seq.current;
    let live = true;
    setSt(s => (s.cwd === cwd ? { ...s, loading: true } : { cwd, data: null, error: null, loading: true }));
    api(channel, limit ? { cwd, limit } : { cwd }).then(r => {
      if (!live || my !== seq.current) return;
      setSt(s => (r && r.ok
        ? { cwd, data: r, error: null, loading: false }
        : { cwd, data: s.cwd === cwd ? s.data : null, error: toErr(r, 'Could not load this.'), loading: false }));
    });
    return () => { live = false; };
  }, [channel, cwd, stamp, enabled, limit, n]);
  const reload = useCallback(() => setN(x => x + 1), []);
  const on2 = !!cwd && enabled;
  const mine = on2 && st.cwd === cwd;
  return { data: mine ? st.data : null, error: mine ? st.error : null, loading: mine ? st.loading : on2, reload };
}

function cleanBranches(data) {
  const list = data && Array.isArray(data.branches) ? data.branches : EMPTY;
  const out = [];
  for (const b of list) {
    if (!b || typeof b.name !== 'string' || !b.name) continue;
    const remote = !!b.remote;
    out.push({
      name: b.name, current: !!b.current || b.name === data.current, local: b.local === undefined ? !remote : !!b.local, remote,
      ahead: num(b.ahead), behind: num(b.behind), time: b.time, ms: toMs(b.time) || 0, author: str(b.author), msg: firstLine(b.msg),
      protected: !!b.protected, merged: !!b.merged,
    });
  }
  return out;
}

/* ---------------------------------------------------------------- checkout */
function useCheckout(git, toast, onDone) {
  const v = readGit(git);
  const say = useSay(toast);
  const alive = useAlive();
  const [pending, setPending] = useState(null);
  const [fail, setFail] = useState(null); // { name, err, canStash }
  const dirty = v.files.length > 0;
  const go = async (name, stashFirst) => {
    if (!name || pending || v.busy) return;
    setPending(name);
    setFail(null);
    if (stashFirst) {
      const s = await v.act('git:stash', {}, { name: 'checkout' });
      if (!alive.current) return;
      if (!s || !s.ok) { setPending(null); setFail({ name, err: { ...toErr(s), title: 'Could not stash your changes' }, canStash: false }); return; }
    }
    const r = await v.act('git:checkout', { name }, { name: 'checkout' });
    if (!alive.current) return;
    setPending(null);
    if (r && r.ok) {
      say(stashFirst ? `Switched to ${name}. Your changes are stashed: Restore stash brings them back.` : `Switched to ${name}`);
      if (onDone) onDone(name);
      return;
    }
    const e = toErr(r, 'Git could not switch to this branch.');
    e.title = `Could not switch to ${name}`;
    if (stashFirst) e.error += ' Your changes were stashed first and are safe: use Restore stash to bring them back.';
    setFail({ name, err: e, canStash: !stashFirst && !e.missing && (dirty || /stash|overwrit|uncommitted|local changes/i.test(e.error)) });
  };
  return { pending, fail, go, clear: () => setFail(null) };
}

function CheckoutError({ co, say, className }) {
  if (!co.fail) return null;
  return (
    <ErrorNote err={co.fail.err} onClose={co.clear} say={say} className={className}>
      {co.fail.canStash && (
        <button className="btn sm" disabled={!!co.pending} onClick={() => co.go(co.fail.name, true)}>
          {co.pending ? <Spin /> : <I i={Archive} s={13} />} Stash my changes and switch
        </button>
      )}
    </ErrorNote>
  );
}

/* -------------------------------------------------------------- new branch */
export function branchNameProblem(raw, existing) {
  const name = str(raw);
  if (!name) return 'Type a name for the branch.';
  if (name.length > 200) return 'This name is too long (200 characters at most).';
  if (/[\s]/.test(name)) return 'No spaces: use a dash instead.';
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(name)) return 'This name contains characters that cannot be typed in a branch name.';
  const bad = name.match(/[~^:?*[\]\\]/);
  if (bad) return `The character ${bad[0]} is not allowed in a branch name.`;
  if (name === '@' || name.toUpperCase() === 'HEAD') return 'This name is reserved by Git.';
  if (name.startsWith('-')) return 'A branch name cannot start with a dash.';
  if (name.startsWith('/') || name.endsWith('/')) return 'A branch name cannot start or end with a slash.';
  if (name.includes('//')) return 'Two slashes in a row are not allowed.';
  if (name.includes('..')) return 'Two dots in a row are not allowed.';
  if (name.includes('@{')) return 'The sequence @{ is not allowed.';
  if (name.endsWith('.')) return 'A branch name cannot end with a dot.';
  for (const part of name.split('/')) {
    if (part.startsWith('.')) return 'No part of the name may start with a dot.';
    if (part.toLowerCase().endsWith('.lock')) return 'No part of the name may end with .lock';
  }
  const low = name.toLowerCase();
  for (const b of existing || EMPTY) {
    const other = str(b && b.name !== undefined ? b.name : b).toLowerCase();
    if (!other) continue;
    if (other === low) return 'A branch with this name already exists.';
    if (other.startsWith(low + '/') || low.startsWith(other + '/')) return `This name clashes with the existing branch ${str(b && b.name !== undefined ? b.name : b)}.`;
  }
  return null;
}

function NewBranchForm({ git, branches, branchesLoading, defaultBranch, onDone, onCancel, toast }) {
  const v = readGit(git);
  const say = useSay(toast);
  const alive = useAlive();
  const def = v.defaultBranch || str(defaultBranch);
  const canDefault = !!def && def !== v.branch;
  const [name, setName] = useState('');
  const [from, setFrom] = useState(canDefault ? 'default' : 'current');
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState(null);
  const source = canDefault && from === 'default' ? 'default' : 'current';
  // while the list of existing branches is still loading, no name can be called fine: it may already exist
  const unknown = !Array.isArray(branches) && !!branchesLoading;
  const problem = branchNameProblem(name, unknown ? null : branches) || (unknown && name ? 'Checking the names of the existing branches\u2026' : null);
  const submit = async () => {
    if (problem || working || v.busy) return;
    setWorking(true);
    setErr(null);
    if (source === 'default' && v.hasRemote) {
      const f = await v.act('git:fetch', {}, { name: 'newBranch' });
      if (!alive.current) return;
      if (!f || !f.ok) {
        const e = toErr(f);
        e.title = `Could not get the latest ${def} from GitHub`;
        e.error += ' Nothing was created. Check your connection, or start from the current branch instead.';
        setWorking(false); setErr(e);
        return;
      }
    }
    const payload = { name };
    if (source === 'default') payload.from = def;
    else if (v.branch) payload.from = v.branch;
    else if (v.last && v.last.sha) payload.from = str(v.last.sha);
    const r = await v.act('git:newBranch', payload, { name: 'newBranch' });
    if (!alive.current) return;
    setWorking(false);
    if (r && r.ok) { say(`Branch ${name} created`); if (onDone) onDone(name); } else { const e = toErr(r); e.title = 'Could not create the branch'; setErr(e); }
  };
  return (
    <div className="gx-form">
      <input className={`input mono ${name && problem ? 'bad' : ''}`} autoFocus spellCheck={false} placeholder="feature/short-name" value={name} maxLength={220}
        aria-label="Name of the new branch" aria-invalid={!!(name && problem)}
        onChange={e => { setName(e.target.value.replace(/\s+/g, '-')); setErr(null); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
      <div className={`gx-hint ${name && problem ? 'bad' : ''}`}>{name ? (problem || 'This name is fine.') : 'Letters, digits, dashes and slashes. Example: feature/contact-form'}</div>
      <div className="gx-row">
        <span className="gx-label">Start from</span>
        <div className="seg xs gx-seg">
          {canDefault && <button className={source === 'default' ? 'on' : ''} onClick={() => setFrom('default')} title={`Fetches from GitHub first, then branches off ${def}`}><span>{def}</span>{v.hasRemote ? ' (latest)' : ''}</button>}
          <button className={source === 'current' ? 'on' : ''} onClick={() => setFrom('current')} title={`Branches off ${v.branchLabel}, where you are now`}><span>{v.branchLabel}</span>{canDefault ? ' (current)' : ''}</button>
        </div>
      </div>
      {v.files.length > 0 && <div className="gx-hint">Your {plural(v.files.length, 'uncommitted file')} come along to the new branch.</div>}
      <ErrorNote err={err} onClose={() => setErr(null)} say={say} />
      <div className="gx-row">
        <div className="grow" />
        {onCancel && <button className="btn sm ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn sm primary" disabled={!!problem || working || !!v.busy} onClick={submit}>{working ? <Spin /> : <I i={Plus} s={13} />} Create branch</button>
      </div>
    </div>
  );
}

/* ============================================================ BranchPicker */
export function BranchPicker({ cwd, git, onClose, toast }) {
  const v = readGit(git);
  const say = useSay(toast);
  const alive = useAlive();
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('all');
  const [sort, setSort] = useState('recent');
  const [creating, setCreating] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchErr, setFetchErr] = useState(null);
  const res = useFetch('git:branches', cwd || null, stampOf(v));
  const all = useMemo(() => cleanBranches(res.data), [res.data]);
  const current = v.branch || (res.data ? str(res.data.current) : '');
  const co = useCheckout(git, toast, () => { if (onClose) onClose(); });

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let l = needle ? all.filter(b => b.name.toLowerCase().includes(needle)) : all;
    if (scope === 'local') l = l.filter(b => b.local);
    if (scope === 'remote') l = l.filter(b => !b.local && b.remote);
    l = [...l];
    if (sort === 'name') l.sort((a, b) => a.name.localeCompare(b.name));
    else l.sort((a, b) => b.ms - a.ms);
    return l;
  }, [all, q, scope, sort]);
  const rows = list.length > MAX_BRANCH_ROWS ? list.slice(0, MAX_BRANCH_ROWS) : list;
  const locked = !!co.pending || !!v.busy;

  const pick = (b) => {
    if (b.name === current || b.current) { if (onClose) onClose(); return; }
    co.go(b.name, false);
  };
  const fetchNow = async () => {
    if (fetching || v.busy) return;
    setFetching(true);
    setFetchErr(null);
    const r = await v.act('git:fetch', {}, { name: 'fetch' });
    if (!alive.current) return;
    setFetching(false);
    if (r && r.ok) { say('Branch list updated from GitHub'); res.reload(); } else { const e = toErr(r); e.title = 'Could not refresh from GitHub'; setFetchErr(e); }
  };

  return (
    <div className="bpick">
      <div className="bpick-top">
        <div className="search-in"><I i={Search} s={14} className="muted" />
          <input autoFocus placeholder={res.data ? `Search ${all.length} branches…` : 'Search branches…'} value={q} aria-label="Search branches" spellCheck={false}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && rows.length === 1 && !locked) { e.preventDefault(); pick(rows[0]); } }} />
          {q && <button className="ibtn xs" title="Clear search" onClick={() => setQ('')}><I i={X} s={12} /></button>}
        </div>
        <div className="bpick-f">
          <div className="seg xs">
            {[['all', 'All'], ['local', 'Local'], ['remote', 'Only on GitHub']].map(([k, l]) => <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
          </div>
          <div className="grow" />
          <div className="seg xs">
            <button className={sort === 'recent' ? 'on' : ''} onClick={() => setSort('recent')}>Last change</button>
            <button className={sort === 'name' ? 'on' : ''} onClick={() => setSort('name')}>A–Z</button>
          </div>
        </div>
      </div>
      {(co.fail || fetchErr || (res.error && res.data)) && (
        <div className="gx-bp-msg gx-form">
          <CheckoutError co={co} say={say} />
          <ErrorNote err={fetchErr} onClose={() => setFetchErr(null)} say={say} />
          {res.error && res.data && <ErrorNote err={{ ...res.error, title: 'Could not reload the branch list' }} say={say} />}
        </div>
      )}
      <div className="bpick-head"><span>Branch</span><span>Last change</span></div>
      <div className="bpick-list">
        {!res.data && res.loading && <div className="gx-wait"><Spin /> Loading branches…</div>}
        {!res.data && !res.loading && res.error && (
          <div className="gx-form">
            <ErrorNote err={{ ...res.error, title: 'Could not load the branches' }} say={say}>
              <button className="btn sm" onClick={res.reload}><I i={RotateCw} s={13} /> Try again</button>
            </ErrorNote>
          </div>
        )}
        {rows.map(b => {
          const isCur = b.name === current || b.current;
          const abs = absDate(b.time, true);
          return (
            <button key={b.name} className={`bp-row gx-bp-row ${isCur ? 'on' : ''}`} disabled={locked} onClick={() => pick(b)}
              title={isCur ? `${b.name} (you are here)` : `Switch to ${b.name}`}>
              <span className="bp-ic">{co.pending === b.name ? <Spin s={14} /> : isCur ? <I i={Check} s={14} className="accent-t" /> : <I i={GitBranch} s={14} className="muted" />}</span>
              <span className="bp-main">
                <span className="bp-n">
                  <span className="gx-bp-n">{b.name}</span>
                  {isCur && <span className="tag pr">current</span>}
                  {b.protected && <span className="tag">protected</span>}
                  {!b.local && b.remote && <span className="tag"><I i={Cloud} s={10} /> GitHub only</span>}
                  {b.local && !b.remote && <span className="tag"><I i={Laptop} s={10} /> local only</span>}
                  {b.merged && !b.protected && !isCur && <span className="tag merged">merged</span>}
                </span>
                <span className="bp-msg">{[b.msg, b.author].filter(Boolean).join(' · ') || 'No commits'}</span>
              </span>
              <span className="bp-ab">{b.ahead > 0 && <span className="up">↑{b.ahead}</span>}{b.behind > 0 && <span>↓{b.behind}</span>}</span>
              <span className="bp-t" title={abs}><span>{relTime(b.time) || 'unknown'}</span><span className="muted">{abs}</span></span>
            </button>
          );
        })}
        {list.length > rows.length && <div className="gx-more">{list.length - rows.length} more branches, use the search</div>}
        {res.data && list.length === 0 && (
          <div className="pal-empty">
            {all.length === 0 ? 'No branches yet. The first commit creates one.' : 'No branches match'}
            {all.length > 0 && (q || scope !== 'all') && <> <button className="link" onClick={() => { setQ(''); setScope('all'); }}>Show all</button></>}
          </div>
        )}
      </div>
      {creating ? (
        <div className="gx-bp-form">
          <NewBranchForm git={git} branches={res.data ? all : null} branchesLoading={!res.data && res.loading} defaultBranch={res.data ? res.data.defaultBranch : ''} toast={toast}
            onCancel={() => setCreating(false)} onDone={() => { setCreating(false); if (onClose) onClose(); }} />
        </div>
      ) : (
        <div className="bpick-foot gx-bp-foot">
          <Tip info={GIT_ACTIONS.newBranch}><button className="btn sm" disabled={locked} onClick={() => setCreating(true)}><I i={Plus} s={13} /> New branch</button></Tip>
          <Tip info={GIT_ACTIONS.fetch}><button className="btn sm ghost" disabled={locked || fetching || !v.hasRemote} onClick={fetchNow}>{fetching ? <Spin /> : <I i={RotateCw} s={13} />} Refresh from GitHub</button></Tip>
          <div className="grow" />
          <span className="muted small">↑ commits only here · ↓ commits only on {v.defaultBranch || (res.data && str(res.data.defaultBranch)) || 'the main branch'}</span>
        </div>
      )}
    </div>
  );
}

/* ================================================================ actions */
// Commit message draft (kept per project so closing a panel never loses it) and the optional "Write with zot".
function useCommitMsg(project, rev) {
  const cwd = project && project.path ? String(project.path) : null;
  const key = project ? 'zs.commitDraft.' + str(project.id || project.path) : null;
  const read = () => (key ? str(store.get(key, '')).slice(0, 8000) : '');
  const [msg, setRaw] = useState(read);
  const [ai, setAi] = useState({ loading: false, error: null });
  const token = useRef(0);
  const asking = useRef(0); // token of the run in flight: a double click must not start (and pay for) a second one
  const first = useRef(true);
  const lastKey = useRef(key);
  const alive = useAlive();
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const switched = lastKey.current !== key;
    lastKey.current = key;
    if (switched) { token.current++; setAi({ loading: false, error: null }); }
    setRaw(read());
    // `rev` changes after a commit made elsewhere (the other panel): pick up the draft as it is stored now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rev]);
  const save = (val) => { if (!key) return; if (val) store.set(key, val.slice(0, 8000)); else store.del(key); };
  const setMsg = (val) => { // typing cancels a running "Write with zot": the person's text wins
    token.current++;
    setAi(a => (a.loading || a.error ? { loading: false, error: null } : a));
    setRaw(val);
    save(val);
  };
  const write = async () => {
    // blocked only while the CURRENT run is in flight; after typing cancelled it, a new click starts a new run
    if (!cwd || ai.loading || (asking.current && asking.current === token.current)) return;
    const my = ++token.current;
    asking.current = my;
    setAi({ loading: true, error: null });
    let r;
    try { r = await api('ai:commitMessage', { cwd }); } finally { if (asking.current === my) asking.current = 0; }
    if (!alive.current || my !== token.current) return;
    const text = r && r.ok && typeof r.message === 'string' ? r.message.trim() : '';
    if (text) { setRaw(text); save(text); setAi({ loading: false, error: null }); } else {
      const e = toErr(r && r.ok ? null : r, 'zot did not return a message. Write one yourself or try again.');
      e.title = 'zot could not write the message';
      setAi({ loading: false, error: e });
    }
  };
  const cancel = () => { token.current++; setAi({ loading: false, error: null }); };
  return { msg, setMsg, ai, write, cancel, clear: () => setMsg('') };
}

// Shared actions with confirmations, inline errors and toasts. One instance per visible surface.
function useOps(project, git, toast) {
  const v = readGit(git);
  const say = useSay(toast);
  const settings = useStudioSettings();
  const alive = useAlive();
  const cwd = project && project.path ? String(project.path) : null;
  const [err, setErr] = useState(null);
  const [dlg, setDlg] = useState(null);
  useEffect(() => { setErr(null); setDlg(null); }, [cwd]);

  const run = async (name, channel, payload, fallback, title) => {
    setErr(null);
    const r = await v.act(channel, payload || {}, { name });
    if (!alive.current) return r;
    if (r && r.ok) {
      const m = okMessage(r, fallback); if (m) say(m);
      // a success with something the person must know (files left alone, a nested project not committed): it stays
      // on screen instead of vanishing with the toast
      const extra = r.warning ? str(r.warning) : Array.isArray(r.kept) && r.kept.length ? str(r.message) : '';
      if (extra) setErr({ error: extra.slice(0, 800), detail: '', name, title: 'Done, but read this', notice: true });
    } else if (!(r && r.busy)) {
      const e = toErr(r); e.name = name; if (title) e.title = title;
      // after a diverged pull the next step is offered right there
      if (r && r.diverged && (channel === 'git:pull' || channel === 'git:sync')) e.retryMerge = channel;
      setErr(e);
    }
    return r;
  };
  const prot = isProtected(v.branch, v.defaultBranch, settings.protectedBranches);
  const guard = (verb, go) => {
    if (!(prot && settings.confirmPushDefault)) { go(); return; }
    setDlg({
      kind: 'confirm', title: `${verb} to ${v.branch}?`, confirm: verb, go,
      body: <><p className="gx-p"><span className="mono">{v.branch}</span> is a protected branch. On many projects a push to it goes live right away and everyone on the team gets it.</p><p className="gx-p">If you are not sure, cancel and work on a separate branch, then open a pull request.</p></>,
    });
  };
  const ask = (d) => setDlg({ kind: 'confirm', ...d });
  const name = project ? str(project.name) || 'this folder' : 'this folder';
  return {
    v, say, settings, cwd, project, git, toast, err, setErr, dlg, setDlg, run, prot,
    clearErr: () => setErr(null),
    busy: v.busy,
    push: () => guard('Push', () => run('push', 'git:push', {}, 'Pushed to GitHub', 'Push failed')),
    sync: () => guard('Sync', () => run('sync', 'git:sync', {}, 'Synced with GitHub', 'Sync failed')),
    pull: () => run('pull', 'git:pull', {}, 'Pulled the latest commits', 'Pull failed'),
    // both sides have commits: combine them with a merge commit. Never rebases, never forces.
    pullMerge: () => ask({
      title: 'Pull with merge?', confirm: 'Pull with merge',
      body: <><p className="gx-p">You and the online repository both have new commits. Studio fetches theirs and combines both in one merge commit. Your commits stay as they are, nothing is overwritten.</p><p className="gx-p">If the same lines were changed on both sides, Studio stops and lists the files. You can then cancel the merge and everything is back as it is now.</p></>,
      go: () => run('pull', 'git:pull', { allowMerge: true }, 'Pulled and merged the online changes', 'Pull with merge failed'),
    }),
    abortMerge: () => ask({
      title: `Cancel the unfinished ${v.operation || 'merge'}?`, confirm: `Cancel the ${v.operation || 'merge'}`, danger: true,
      body: <><p className="gx-p">Git stops the {v.operation || 'merge'} and puts every file back as it was before it started. Your own commits are kept.</p><p className="gx-p">Changes you made while resolving conflicts are thrown away. If there was no {v.operation || 'merge'} to cancel (conflicts after Restore stash), the conflicting files are saved in a backup stash first.</p></>,
      go: () => run('abortMerge', 'git:abortMerge', {}, 'Cancelled. Your files are back as they were', 'Could not cancel'),
    }),
    fetch: () => run('fetch', 'git:fetch', {}, 'Fetched from GitHub', 'Fetch failed'),
    stash: () => run('stash', 'git:stash', {}, 'Changes put aside in a stash', 'Stash failed'),
    unstash: () => run('unstash', 'git:unstash', {}, 'Stashed changes are back', 'Could not restore the stash'),
    init: () => ask({
      title: `Start tracking changes in ${name}?`, confirm: 'Start tracking changes',
      body: <p className="gx-p">This turns the folder into a Git repository, on this computer only. No file is changed and nothing is uploaded. From then on every change can be reviewed and undone.</p>,
      go: () => run('init', 'git:init', {}, 'Git is now tracking this folder', 'Could not start version control'),
    }),
    undoCommit: () => ask({
      title: 'Undo the last commit?', confirm: 'Undo last commit',
      body: <><p className="gx-p">The commit <b>{v.last ? firstLine(v.last.msg).slice(0, 120) || str(v.last.sha).slice(0, 7) : ''}</b> is taken back. All of its changes stay in your files, so nothing is lost and you can commit again.</p><p className="gx-p">Studio refuses if the commit is already on GitHub.</p></>,
      go: () => run('undoCommit', 'git:undoCommit', {}, 'Last commit undone, changes kept', 'Could not undo the commit'),
    }),
    discard: () => ask({
      title: `Discard all ${plural(v.filesTotal || v.files.length, 'changed file')}?`, confirm: 'Discard all changes', danger: true,
      body: <><p className="gx-p">Every uncommitted change and every new file in <b>{name}</b> is removed from the folder.</p><p className="gx-p">Before that, Studio saves everything as a backup stash named <span className="mono">studio-backup</span> with the current time. If you change your mind, Restore stash in the Git panel brings it all back.</p></>,
      go: () => run('discard', 'git:discard', {}, 'Changes discarded. A backup stash was kept.', 'Could not discard the changes'),
    }),
    // `allowSecrets`: the person saw what the secret guard found and chose Commit anyway (the push was confirmed before)
    commit: (message, push, after, allowSecrets) => {
      const name = push ? 'commitPush' : 'commit';
      const go = async () => {
        const payload = push ? { message, push: true } : { message };
        if (allowSecrets) payload.allowSecrets = true;
        const r = await run(name, 'git:commit', payload,
          push ? `Committed and pushed to ${v.branchLabel}` : `Committed ${plural(v.files.length, 'file')} on ${v.branchLabel}`, push ? 'Commit and push failed' : 'Commit failed');
        if (r && r.ok && after) after(r);
        if (r && !r.ok && Array.isArray(r.secrets) && r.secrets.length && alive.current) {
          const secrets = r.secrets.filter(s => s && typeof s === 'object').slice(0, 50).map(s => ({
            file: str(s.file), line: Number.isInteger(s.line) && s.line > 0 ? s.line : null, kind: str(s.kind), preview: str(s.preview).slice(0, 40),
          }));
          const total = Math.max(num(r.secretsTotal), secrets.length);
          setErr(e => (e && e.name === name ? { ...e, title: 'Possible password or key found', secrets, secretsTotal: total, commitAgain: { message, push: !!push, after } } : e));
        }
      };
      if (push && !allowSecrets) guard('Commit and push', go); else go();
    },
  };
}

// The error (or important notice) of the last action, with the one next step that fits it.
function OpsError({ ops, err }) {
  const e = err === undefined ? ops.err : err;
  if (!e) return null;
  if (Array.isArray(e.secrets) && e.secrets.length) return <SecretsNote ops={ops} e={e} />;
  return (
    <ErrorNote err={e} onClose={ops.clearErr} cwd={ops.cwd} say={ops.say} className={e.notice ? 'gx-notice' : ''}>
      {e.retryMerge && <button className="btn sm" disabled={!!ops.busy} onClick={() => { ops.clearErr(); ops.pullMerge(); }}><I i={GitMerge} s={13} /> Pull with merge</button>}
      {(e.conflict || ops.v.operation) && !e.retryMerge && <button className="btn sm" disabled={!!ops.busy} onClick={() => { ops.clearErr(); ops.abortMerge(); }}><I i={X} s={13} /> Cancel the {ops.v.operation || 'merge'}</button>}
    </ErrorNote>
  );
}

// The secret guard stopped a commit: where it found something, with a way to look at it or to commit anyway.
function SecretsNote({ ops, e }) {
  const again = e.commitAgain;
  const more = Math.max(0, num(e.secretsTotal) - e.secrets.length);
  const base = str(ops.v.root || ops.cwd).replace(/[\\/]+$/, '');
  const open = async (s) => {
    const r = await api('shell:openEditor', { cwd: ops.cwd, file: base + '\\' + s.file.replace(/\//g, '\\') });
    ops.say(r && r.ok === false ? (str(r.error) || 'Could not open VS Code') : `Opening ${s.file.split('/').pop()} in VS Code`);
  };
  const files = [];
  for (const s of e.secrets) if (s.file && !files.includes(s.file)) files.push(s.file);
  return (
    <ErrorNote err={{ error: e.error, detail: '', title: e.title || 'Possible password or key found' }} onClose={ops.clearErr} say={ops.say}>
      <div className="gx-secrets" style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 180, overflow: 'auto' }}>
        {e.secrets.map((s, i) => (
          <div key={i} className="gx-cmd" title={`${s.file}${s.line ? ':' + s.line : ''}: ${s.kind}`}>
            <code>{s.file}{s.line ? ':' + s.line : ''} · {s.kind}{s.preview ? ` · ${s.preview}` : ''}</code>
            {files.length > 1 && <button className="ibtn xs" title={`Open ${s.file} in VS Code`} aria-label={`Open ${s.file}`} onClick={() => open(s)}><I i={ExternalLink} s={12} /></button>}
          </div>
        ))}
        {more > 0 && <span className="muted small">and {more} more</span>}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {files.length === 1 && <button className="btn sm" onClick={() => open(e.secrets[0])}><I i={ExternalLink} s={13} /> Open the file</button>}
        {again && (
          <button className="btn sm" disabled={!!ops.busy} title="Commit these changes as they are. Only do this if none of these is a real password or key."
            onClick={() => { ops.clearErr(); ops.commit(again.message, again.push, again.after, true); }}>
            <I i={again.push ? Upload : GitCommitHorizontal} s={13} /> {again.push ? 'Commit and push anyway' : 'Commit anyway'}
          </button>
        )}
      </div>
    </ErrorNote>
  );
}

// Shown while Git is in the middle of a merge, rebase, cherry-pick or revert, or files are left with conflicts.
function OperationBanner({ ops, conflicts }) {
  const { v } = ops;
  if (!v.operation && !conflicts) return null;
  const what = v.operation || 'merge';
  return (
    <div className="gx-note warn gx-op" role="status">
      <I i={TriangleAlert} s={14} />
      <div className="gx-err-main">
        <b>{v.operation ? `A ${what} is not finished` : 'Some files have conflicts'}</b>
        <span>{conflicts ? `${plural(conflicts, 'file has', 'files have')} lines changed in two places (marked with !). Open ${conflicts === 1 ? 'it' : 'them'}, keep the lines you want, then commit. Or cancel to go back to how it was before.` : what === 'rebase' ? 'Studio cannot finish a rebase. Cancel it here, or finish it in a terminal with git rebase --continue.' : `Commit to finish the ${what}, or cancel it.`}</span>
        <div className="gx-row">
          <button className="btn sm" disabled={!!ops.busy} onClick={ops.abortMerge}>{ops.busy === 'abortMerge' ? <Spin /> : <I i={X} s={13} />} Cancel the {what}</button>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({ d, onClose }) {
  const yes = () => { onClose(); if (d.go) d.go(); };
  return (
    <Modal title={d.title} onClose={onClose} width={480}
      actions={<>
        <div className="grow" />
        <button className="btn" autoFocus={!!d.danger} onClick={onClose}>Cancel</button>
        <button className={`btn ${d.danger ? 'danger' : 'primary'}`} autoFocus={!d.danger} onClick={yes}>{d.confirm || 'Continue'}</button>
      </>}>
      {d.body}
    </Modal>
  );
}

function CreatePrDialog({ ops, onClose }) {
  const { v, say } = ops;
  const alive = useAlive();
  const [title, setTitle] = useState(() => (v.last ? firstLine(v.last.msg).slice(0, 200) : ''));
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(false);
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const needsPush = !v.upstream || v.ahead > 0;
  const submit = async () => {
    if (!title.trim() || working || v.busy) return;
    setWorking(true);
    setErr(null);
    if (needsPush) {
      const p = await v.act('git:push', {}, { name: 'createPr' });
      if (!alive.current) return;
      if (!p || !p.ok) { const e = toErr(p); e.title = 'Could not push this branch to GitHub first'; setWorking(false); setErr(e); return; }
    }
    const payload = { title: title.trim(), draft };
    if (body.trim()) payload.body = body.trim();
    const r = await v.act('gh:createPr', payload, { name: 'createPr' });
    if (!alive.current) return;
    setWorking(false);
    if (r && r.ok) { say(r.number ? `Pull request #${r.number} opened` : 'Pull request opened'); setDone({ url: str(r.url), number: r.number }); } else { const e = toErr(r); e.title = 'Could not create the pull request'; setErr(e); }
  };
  if (done) {
    return (
      <Modal title={done.number ? `Pull request #${done.number} is open` : 'The pull request is open'} onClose={onClose} width={480}
        actions={<>
          <div className="grow" />
          <button className="btn" onClick={onClose}>Close</button>
          {done.url && <button className="btn primary" autoFocus onClick={() => { openExternal(done.url, say, 'Opening the pull request in your browser'); onClose(); }}><I i={ExternalLink} s={14} /> Open in browser</button>}
        </>}>
        <p className="gx-p">GitHub now shows <b>{title.trim()}</b> and asks for <span className="mono">{v.branchLabel}</span> to be merged into <span className="mono">{v.defaultBranch || 'the main branch'}</span>.</p>
      </Modal>
    );
  }
  return (
    <Modal title="Create pull request" sub={`Asks for ${v.branchLabel} to be merged into ${v.defaultBranch || 'the main branch'}.`} onClose={onClose} width={540}
      actions={<>
        <label className="gx-check"><input type="checkbox" checked={draft} onChange={e => setDraft(e.target.checked)} /> Open as a draft</label>
        <div className="grow" />
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!title.trim() || working || !!v.busy} onClick={submit}>{working ? <Spin /> : <I i={GitPullRequest} s={14} />} Create pull request</button>
      </>}>
      <div className="gx-form">
        <span className="gx-label">Title</span>
        <input className="input" autoFocus value={title} maxLength={250} placeholder="What does this change do?" aria-label="Pull request title"
          onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
        <span className="gx-label">Description (optional)</span>
        <textarea className="input gx-ta" value={body} rows={5} placeholder="Why this change, and what a reviewer should look at" aria-label="Pull request description"
          onChange={e => setBody(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} />
        {needsPush && <div className="gx-note"><I i={Info} s={14} /><span>{v.upstream ? `${plural(v.ahead, 'commit')} on this branch ${v.ahead === 1 ? 'is' : 'are'} not on GitHub yet.` : 'This branch is not on GitHub yet.'} Studio pushes it first.</span></div>}
        {v.files.length > 0 && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>{plural(v.files.length, 'uncommitted file')} will not be part of the pull request. Commit first if they belong to it.</span></div>}
        <ErrorNote err={err} onClose={() => setErr(null)} say={say} />
      </div>
    </Modal>
  );
}

function CommitDialog({ ops, onClose }) {
  const { v, say } = ops;
  const cm = useCommitMsg(ops.project);
  const ok = cm.msg.trim().length > 0 && v.files.length > 0 && !v.busy;
  const go = (push) => { if (!ok) return; const m = cm.msg.trim(); onClose(); ops.commit(m, push, () => store.del('zs.commitDraft.' + str(ops.project && (ops.project.id || ops.project.path)))); };
  return (
    <Modal title={`Commit ${plural(v.files.length, 'file')}`} sub={`Saves a snapshot of every change on ${v.branchLabel}.`} onClose={onClose} width={540}
      actions={<>
        {cm.ai.loading
          ? <span className="muted small gx-row"><Spin /> zot is writing… type to cancel</span>
          : <button className="btn ghost" disabled={!v.files.length} onClick={cm.write} title="Asks zot to read the changes and write the message. Takes 5 to 30 seconds and uses tokens."><I i={Sparkles} s={14} /> Write with zot</button>}
        <div className="grow" />
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={!ok} onClick={() => go(false)}><I i={GitCommitHorizontal} s={14} /> Commit</button>
        {v.hasRemote && !v.detached && <button className="btn primary" disabled={!ok} onClick={() => go(true)}><I i={Upload} s={14} /> Commit & push</button>}
      </>}>
      <div className="gx-form">
        <textarea className="input gx-ta" autoFocus rows={5} value={cm.msg} placeholder="Describe what changed and why" aria-label="Commit message"
          onChange={e => cm.setMsg(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(false); } }} />
        <ErrorNote err={cm.ai.error} onClose={cm.cancel} say={say} />
        {v.detached && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>You are not on a branch. A commit made here is easy to lose: create a branch first.</span></div>}
      </div>
    </Modal>
  );
}

function checksLabel(c) {
  if (c === 'passing') return 'checks passing';
  if (c === 'failing') return 'checks failing';
  if (c === 'pending') return 'checks running';
  return 'no checks';
}
function ChecksTag({ checks }) {
  const c = checks === 'passing' || checks === 'failing' || checks === 'pending' ? checks : 'none';
  return (
    <span className={`chk ${c}`}>
      {c === 'passing' ? <I i={CircleCheck} s={12} /> : c === 'failing' ? <I i={TriangleAlert} s={12} /> : c === 'pending' ? <I i={RefreshCw} s={12} /> : <I i={CircleDot} s={12} />} {checksLabel(c)}
    </span>
  );
}
function reviewLabel(r) {
  const s = str(r).trim();
  if (!s) return '';
  const k = s.toUpperCase().replace(/[\s-]+/g, '_');
  if (k === 'APPROVED') return 'Approved';
  if (k === 'CHANGES_REQUESTED') return 'Changes requested';
  if (k === 'REVIEW_REQUIRED') return 'Review needed';
  if (k === 'COMMENTED') return 'Commented';
  if (k === 'NONE' || k === 'NULL') return '';
  return /^[A-Z_]+$/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : s;
}

function MergeDialog({ ops, pr, onClose }) {
  const [anyway, setAnyway] = useState(false);
  const [del, setDel] = useState(true);
  const failing = pr.checks === 'failing';
  const blocked = failing && !anyway;
  return (
    <Modal title={`Squash and merge #${pr.number}?`} sub={pr.title} onClose={onClose} width={500}
      actions={<>
        <div className="grow" />
        <button className="btn" autoFocus={failing} onClick={onClose}>Cancel</button>
        <button className={`btn ${failing ? 'danger' : 'primary'}`} autoFocus={!failing} disabled={blocked} onClick={() => { onClose(); pr.go(del); }}><I i={GitMerge} s={14} /> Squash & merge</button>
      </>}>
      <div className="gx-form">
        <p className="gx-p">All commits of <span className="mono">{pr.branch || 'this branch'}</span> are combined into one and added to <span className="mono">{ops.v.defaultBranch || 'the main branch'}</span>. On many projects this goes live right away.</p>
        <div className="gx-row"><span className="gx-label">Checks</span><ChecksTag checks={pr.checks} />{pr.reviewText && <span className="muted small">· {pr.reviewText}</span>}</div>
        {failing && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>The automatic checks of this pull request are failing. Merging it can break the live site. Fix the checks first if you can.</span></div>}
        {pr.checks === 'pending' && <div className="gx-note warn"><I i={RefreshCw} s={14} /><span>The checks are still running. It is safer to wait until they are green.</span></div>}
        {failing && <label className="gx-check"><input type="checkbox" checked={anyway} onChange={e => setAnyway(e.target.checked)} /> Merge anyway, I know the checks are failing</label>}
        <label className="gx-check"><input type="checkbox" checked={del} onChange={e => setDel(e.target.checked)} /> Delete the branch after merging</label>
      </div>
    </Modal>
  );
}

function DeleteBranchDialog({ ops, branches, loading, loadError, onClose, reload }) {
  const { v } = ops;
  // the list must be the current one: a branch made outside Studio a minute ago has to be there
  useEffect(() => { if (typeof reload === 'function') reload(); }, [reload]);
  const list = useMemo(() => (branches || EMPTY).filter(b => b.local && !b.current && b.name !== v.branch && !b.protected && !isProtected(b.name, v.defaultBranch, ops.settings.protectedBranches)), [branches, v.branch, v.defaultBranch, ops.settings]);
  const [name, setName] = useState('');
  const [remote, setRemote] = useState(false);
  const [sure, setSure] = useState(false);
  const b = list.find(x => x.name === name) || null;
  useEffect(() => { setRemote(false); setSure(false); }, [name]);
  const needSure = !!b && !b.merged;
  const go = () => {
    if (!b || (needSure && !sure)) return;
    onClose();
    // "Delete it anyway" is the person's explicit consent to lose the unmerged work: without force the backend would
    // refuse and ask for exactly the consent that was just given, with no way out.
    const payload = { name: b.name };
    if (remote && b.remote) payload.remote = true;
    if (needSure && sure) payload.force = true;
    ops.run('deleteBranch', 'git:deleteBranch', payload, `Branch ${b.name} deleted`, `Could not delete ${b.name}`);
  };
  return (
    <Modal title="Delete a branch" sub="The branch you are on and protected branches cannot be deleted." onClose={onClose} width={500}
      actions={<>
        <div className="grow" />
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn danger" disabled={!b || (needSure && !sure) || !!v.busy} onClick={go}><I i={Trash2} s={14} /> Delete branch</button>
      </>}>
      <div className="gx-form">
        {loading && !branches && <div className="gx-wait left"><Spin /> Loading branches…</div>}
        {loadError && !branches && <ErrorNote err={{ ...loadError, title: 'Could not load the branches' }} say={ops.say} />}
        {branches && list.length === 0 && <div className="gx-note"><I i={Info} s={14} /><span>There is no local branch that can be deleted.</span></div>}
        {list.length > 0 && (
          <>
            <span className="gx-label">Branch</span>
            <select className="input mono" value={name} autoFocus aria-label="Branch to delete" onChange={e => setName(e.target.value)}>
              <option value="">Choose a branch…</option>
              {list.map(x => <option key={x.name} value={x.name}>{x.name.length > 70 ? x.name.slice(0, 68) + '…' : x.name}{x.merged ? ' (merged)' : ''}</option>)}
            </select>
          </>
        )}
        {b && <div className="gx-hint">Last change {relTime(b.time) || 'unknown'}{b.author ? ` by ${b.author}` : ''}{b.msg ? `: ${b.msg.slice(0, 120)}` : ''}</div>}
        {b && b.remote && <label className="gx-check"><input type="checkbox" checked={remote} onChange={e => setRemote(e.target.checked)} /> Also delete it on GitHub</label>}
        {needSure && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>This branch was never merged{b.ahead ? `: ${plural(b.ahead, 'commit')} exist only there` : ''}. Deleting it loses that work.</span></div>}
        {needSure && <label className="gx-check"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /> Delete it anyway</label>}
      </div>
    </Modal>
  );
}

function OpsDialogs({ ops, branches }) {
  const d = ops.dlg;
  if (!d) return null;
  const close = () => ops.setDlg(null);
  if (d.kind === 'confirm') return <ConfirmDialog d={d} onClose={close} />;
  if (d.kind === 'pr') return <CreatePrDialog ops={ops} onClose={close} />;
  if (d.kind === 'commit') return <CommitDialog ops={ops} onClose={close} />;
  if (d.kind === 'merge') return <MergeDialog ops={ops} pr={d.pr} onClose={close} />;
  if (d.kind === 'deleteBranch') return <DeleteBranchDialog ops={ops} branches={branches ? branches.list : null} loading={branches ? branches.loading : false} loadError={branches ? branches.error : null} reload={branches ? branches.reload : null} onClose={close} />;
  if (d.kind === 'newBranch') {
    return (
      <Modal title="New branch" sub="A separate line of work, so experiments never touch the live site." onClose={close} width={480}>
        <NewBranchForm git={ops.git} branches={branches ? branches.list : null} branchesLoading={!!(branches && branches.loading)} toast={ops.toast} onCancel={close} onDone={close} />
      </Modal>
    );
  }
  if (d.kind === 'branches') {
    return (
      <Modal title="Branches" onClose={close} width={680}>
        <BranchPicker cwd={ops.cwd} git={ops.git} toast={ops.toast} onClose={close} />
      </Modal>
    );
  }
  return null;
}

/* =============================================================== StatusBar */
function SbBtn({ icon, children, onClick, className = '', title, active, disabled }) {
  return (
    <button className={`sb ${className} ${active ? 'on' : ''}`} onClick={onClick} title={title} disabled={disabled}>
      {icon && <I i={icon} s={13} />}{children}
    </button>
  );
}
function SbAction({ action, icon, onClick, badge, disabled, busy }) {
  const info = GIT_ACTIONS[action];
  return (
    <Tip info={info} place="top">
      <button className="sb sb-act" onClick={onClick} disabled={disabled || busy} aria-label={info.title}>
        {busy ? <Spin /> : <I i={icon} s={13} />}{badge ? <span className="sb-badge">{fmtCount(badge)}</span> : null}
      </button>
    </Tip>
  );
}

export function StatusBar({ project, git, toast, onOpenPanel, onSetupRepo, onAttachFolder, devSlot }) {
  const ops = useOps(project, git, toast);
  const { v, say } = ops;
  const alive = useAlive();
  const [pop, setPop] = useState(null);
  const [ghUser, setGhUser] = useState(null);
  const open = (id) => (e) => { const el = e.currentTarget; setPop(p => (p && p.id === id ? null : { id, el })); };
  const close = useCallback(() => setPop(null), []);
  // A menu belongs to the project it was opened for: switching chat or project closes it.
  const pidNow = project ? project.id || project.path : null;
  useEffect(() => { setPop(null); }, [pidNow]);
  const popId = pop ? pop.id : null;
  useEffect(() => {
    if (popId !== 'repo') return;
    api('gh:status').then(r => { if (alive.current) setGhUser(r && r.ok && r.loggedIn && r.user ? str(r.user) : null); });
  }, [popId, alive]);
  const panel = (name) => { if (typeof onOpenPanel === 'function') onOpenPanel(name); };

  if (!project) {
    return (
      <footer className="sbar">
        <SbBtn icon={FolderX} className="muted">No project</SbBtn>
        <span className="sb-sep" />
        <span className="sb muted">Runs in your home folder · no Git</span>
        <div className="grow" />
        <button className="sb" onClick={() => { if (typeof onAttachFolder === 'function') onAttachFolder(); }}><I i={Link2} s={13} /> Attach to a folder</button>
        {devSlot}
      </footer>
    );
  }

  const path = str(project.path);
  const pname = str(project.name) || path.split(/[\\/]/).filter(Boolean).pop() || 'Project';
  const gh = v.github ? `https://github.com/${v.github.owner}/${v.github.name}` : '';
  const nFiles = v.files.length;
  const busy = v.busy;
  const hasCommits = !!v.last;
  const canPush = v.hasRemote && !v.detached && hasCommits && (v.ahead > 0 || !v.upstream);
  const canPr = !!v.github && !v.detached && hasCommits && v.branch !== v.defaultBranch;
  const shell = async (channel, payload, label) => { close(); const r = await api(channel, payload); say(r && r.ok === false ? (str(r.error) || 'That did not work') : label); };

  return (
    <footer className="sbar">
      <SbBtn icon={Folder} onClick={open('folder')} title={path} active={popId === 'folder'} className="sb-folder"><span className="sb-t">{pname}</span></SbBtn>

      {v.info && (v.github ? (
        <SbBtn icon={Github} onClick={open('repo')} active={popId === 'repo'} title={`${v.github.owner}/${v.github.name}`} className="sb-repo">
          <span className="sb-dim">{v.github.owner}/</span><span className="sb-t">{v.github.name}</span>
        </SbBtn>
      ) : (
        <Tip info={GIT_ACTIONS.connectRepo}><button className="sb muted" onClick={() => { if (typeof onSetupRepo === 'function') onSetupRepo(); }}><I i={Github} s={13} /> Not on GitHub</button></Tip>
      ))}

      {v.isRepo ? (
        <SbBtn icon={GitBranch} onClick={open('branch')} active={popId === 'branch'} className="sb-branch" title={`${v.branchLabel}${nFiles ? ` · ${plural(nFiles, 'uncommitted file')}` : ''}${v.ahead ? ` · ${plural(v.ahead, 'commit')} to push` : ''}${v.behind ? ` · ${plural(v.behind, 'commit')} to pull` : ''}`}>
          <span className="mono">{v.branchLabel}</span>
          {nFiles > 0 && <span className="sb-dirty">●</span>}
          {v.ahead > 0 && <span className="sb-ab">↑{v.ahead}</span>}
          {v.behind > 0 && <span className="sb-ab">↓{v.behind}</span>}
        </SbBtn>
      ) : v.info ? (
        <Tip info={GIT_ACTIONS.initGit}><button className="sb muted" disabled={!!busy} onClick={ops.init}>{busy === 'init' ? <Spin /> : <I i={GitBranch} s={13} />} No Git</button></Tip>
      ) : v.error ? (
        <button className="sb muted" title={`${v.error} Click to try again.`} onClick={() => v.refresh()}><I i={TriangleAlert} s={13} /> Git unavailable</button>
      ) : (
        <span className="sb muted"><Spin /> Checking Git…</span>
      )}

      {v.isRepo && (
        <div className="sb-group">
          <SbAction action="sync" icon={ArrowDownUp} onClick={ops.sync} busy={busy === 'sync'} disabled={!!busy || !v.hasRemote || v.detached || !hasCommits} />
          <SbAction action="commit" icon={GitCommitHorizontal} badge={nFiles} onClick={() => panel('changes')} busy={busy === 'commit' || busy === 'commitPush'} />
          <SbAction action="push" icon={Upload} badge={v.ahead} onClick={ops.push} busy={busy === 'push'} disabled={!!busy || !canPush} />
          <SbAction action="pull" icon={Download} onClick={ops.pull} busy={busy === 'pull'} disabled={!!busy || !v.hasRemote || v.detached || !v.upstream} />
          <SbAction action="createPR" icon={GitPullRequest} onClick={() => ops.setDlg({ kind: 'pr' })} busy={busy === 'createPr'} disabled={!!busy || !canPr} />
          <button className="sb sb-more" onClick={() => panel('git')} title="All Git actions" aria-label="All Git actions"><I i={ChevronUp} s={13} /></button>
        </div>
      )}

      <div className="grow" />
      {devSlot}

      {ops.err && typeof document !== 'undefined' && createPortal(<div className="gx-barnote"><OpsError ops={ops} /></div>, document.body)}
      <OpsDialogs ops={ops} />

      {popId === 'folder' && (
        <Pop anchor={pop.el} onClose={close} place="top" width={380}>
          <div className="pop-info"><div className="pop-info-l">Project folder</div><div className="mono pop-path">{path}</div></div>
          <div className="pop-sep" />
          <MenuItem icon={FolderOpen} label="Open in Explorer" onClick={() => shell('shell:openPath', { path }, `Opening ${pname} in Explorer`)} />
          <MenuItem icon={Code2} label="Open in VS Code" onClick={() => shell('shell:openEditor', { cwd: path }, `Opening ${pname} in VS Code`)} />
          <MenuItem icon={Terminal} label="Open terminal here" onClick={() => shell('shell:openTerminal', { cwd: path }, 'Opening a terminal in the project folder')} />
          <MenuItem icon={Copy} label="Copy path" onClick={() => { close(); copyTo(path, 'Path copied', say); }} />
        </Pop>
      )}
      {popId === 'repo' && v.github && (
        <Pop anchor={pop.el} onClose={close} place="top" width={340}>
          <div className="pop-info">
            <div className="pop-info-l">GitHub repository</div>
            <div className="pop-repo"><I i={Github} s={16} className="gx-none" /> <b className="gx-ell" title={`${v.github.owner}/${v.github.name}`}>{v.github.owner}/{v.github.name}</b></div>
            {ghUser && <div className="muted small gx-ell">Signed in as {ghUser}</div>}
          </div>
          <div className="pop-sep" />
          <MenuItem icon={ExternalLink} label="Open on GitHub" hint="browser" onClick={() => { close(); openExternal(gh, say, 'Opening the repository on GitHub'); }} />
          <MenuItem icon={GitPullRequest} label="Pull requests" onClick={() => { close(); panel('git'); }} />
          <MenuItem icon={ShieldAlert} label="Issues" hint="browser" onClick={() => { close(); openExternal(gh + '/issues', say, 'Opening issues on GitHub'); }} />
          <MenuItem icon={Check} label="Actions" hint="browser" onClick={() => { close(); openExternal(gh + '/actions', say, 'Opening Actions on GitHub'); }} />
          <MenuItem icon={Copy} label="Copy clone URL" onClick={() => { close(); copyTo(v.remoteUrl || gh + '.git', 'Clone URL copied', say); }} />
        </Pop>
      )}
      {popId === 'branch' && v.isRepo && (
        <Pop anchor={pop.el} onClose={close} place="top" width={620} className="pop-flush">
          <BranchPicker cwd={path} git={git} onClose={close} toast={toast} />
        </Pop>
      )}
    </footer>
  );
}

/* ============================================================ ChangesPanel */
const STATUS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Conflict', '?': 'New file' };
const STATUS_LETTER = { '?': 'N', U: '!' };
const STATUS_CLASS = { '?': 'A', U: 'D' };
const stLetter = (s) => STATUS_LETTER[s] || s || 'M';
const stClass = (s) => `fl-st st-${STATUS_CLASS[s] || s || 'M'}`;

function cleanFiles(files) {
  const out = [];
  for (const f of files) {
    if (!f || typeof f.path !== 'string' || !f.path) continue;
    const disp = f.path.replace(/\\/g, '/').replace(/\/+$/, '');
    const i = disp.lastIndexOf('/');
    out.push({
      path: f.path, dir: i >= 0 ? disp.slice(0, i) : '', name: i >= 0 ? disp.slice(i + 1) : disp, low: disp.toLowerCase(),
      status: typeof f.status === 'string' && f.status ? f.status.charAt(0) : 'M', add: num(f.add), del: num(f.del), oldPath: str(f.oldPath),
    });
  }
  return out;
}

function DiffPane({ cwd, root, sel, say }) {
  const [st, setSt] = useState({ key: null, loading: true, res: null });
  const [n, setN] = useState(0);
  const seq = useRef(0);
  const key = cwd + '\n' + sel.path;
  useEffect(() => {
    const my = ++seq.current;
    let live = true;
    setSt(s => (s.key === key ? { ...s, loading: true } : { key, loading: true, res: null }));
    api('git:diff', { cwd, path: sel.path }).then(r => { if (live && my === seq.current) setSt({ key, loading: false, res: r || { ok: false } }); });
    return () => { live = false; };
  }, [key, cwd, sel.path, sel.status, sel.add, sel.del, n]);

  const res = st.key === key ? st.res : null;
  const loading = st.key !== key || st.loading;
  const allRows = res && res.ok && Array.isArray(res.rows) ? res.rows : EMPTY;
  const rows = allRows.length > MAX_DIFF_ROWS ? allRows.slice(0, MAX_DIFF_ROWS) : allRows;
  const tooLarge = !!(res && (res.tooLarge || res.tooBig || res.large));
  const deleted = sel.status === 'D';
  const openFile = async () => {
    const base = str(root || cwd).replace(/[\\/]+$/, '');
    const r = await api('shell:openEditor', { cwd, file: base + '\\' + sel.path.replace(/\//g, '\\') });
    say(r && r.ok === false ? (str(r.error) || 'Could not open VS Code') : `Opening ${sel.name} in VS Code`);
  };
  let body;
  if (!res) body = <div className="gx-diff-msg"><Spin s={16} /> Loading the changes…</div>;
  else if (tooLarge) body = <div className="gx-diff-msg"><b>File too large to show here</b><span>Open it in VS Code to see the changes.</span></div>;
  else if (!res.ok) {
    body = (
      <div className="gx-diff-msg">
        <ErrorNote err={{ ...toErr(res, 'Could not load the changes of this file.'), title: 'Could not show this file' }} say={say}>
          <button className="btn sm" onClick={() => setN(x => x + 1)}><I i={RotateCw} s={13} /> Try again</button>
        </ErrorNote>
      </div>
    );
  } else if (res.binary) body = <div className="gx-diff-msg"><b>Binary file</b><span>{deleted ? 'This file was deleted.' : 'Images, fonts and other binary files have no text preview.'}</span></div>;
  else if (rows.length === 0) body = <div className="gx-diff-msg"><b>{sel.status === 'R' ? 'Renamed without changes' : deleted ? 'Deleted file' : 'No text changes'}</b><span>{sel.status === 'R' ? 'Only the name or folder changed.' : deleted ? 'The file was empty.' : 'The file is empty, or only its permissions changed.'}</span></div>;
  else body = <DiffView rows={rows} />;

  return (
    <>
      <div className="diff-head">
        <span className={stClass(sel.status)} title={STATUS[sel.status] || 'Changed'}>{stLetter(sel.status)}</span>
        <bdi className="mono diff-path" title={sel.path}>{sel.path}</bdi>
        <div className="grow" />
        {loading && res && <Spin />}
        <DiffStat add={sel.add} del={sel.del} />
        <button className="ibtn sm" title={deleted ? 'This file was deleted' : 'Open in VS Code'} aria-label="Open in VS Code" disabled={deleted} onClick={openFile}><I i={ExternalLink} s={14} /></button>
      </div>
      {sel.status === 'R' && sel.oldPath && <div className="gx-note flat"><I i={Info} s={14} /><span>Renamed from <span className="mono">{sel.oldPath}</span></span></div>}
      {deleted && <div className="gx-note flat"><I i={Info} s={14} /><span>This file was deleted. Committing removes it from the project.</span></div>}
      {sel.status === 'U' && <div className="gx-note warn flat"><I i={TriangleAlert} s={14} /><span>This file has a merge conflict. Open it, keep the right lines, then commit.</span></div>}
      <div className="diff-wrap">
        {body}
        {res && res.ok && (res.truncated || allRows.length > rows.length) && rows.length > 0 && <div className="gx-note flat"><I i={Info} s={14} /><span>Only the first {rows.length} lines are shown. Open the file in VS Code to see the rest.</span></div>}
      </div>
    </>
  );
}

// States every panel shares: no project, first load, Git not reachable. Returns null when the panel can render.
function panelGate(title, project, v, onClose) {
  if (!project || !project.path) {
    return <div className="panel"><PanelHead title={title} onClose={onClose} /><div className="panel-empty"><I i={FolderX} s={30} className="muted" /><b>No project folder</b><span className="muted">This chat runs in your home folder. Attach it to a folder to track changes.</span></div></div>;
  }
  if (v.info) return null;
  if (v.error) {
    return (
      <div className="panel"><PanelHead title={title} onClose={onClose} />
        <div className="panel-empty">
          <I i={TriangleAlert} s={30} className="muted" /><b>Git is not answering</b>
          <ErrorNote err={{ error: v.error }} />
          <button className="btn" onClick={() => v.refresh()}><I i={RotateCw} s={14} /> Try again</button>
        </div>
      </div>
    );
  }
  return <div className="panel"><PanelHead title={title} onClose={onClose} /><div className="panel-empty"><Spin s={22} /><span className="muted">Reading the Git status…</span></div></div>;
}

export function ChangesPanel({ project, git, file, setFile, toast, onClose }) {
  const ops = useOps(project, git, toast);
  const { v, say } = ops;
  const cm = useCommitMsg(project, v.last ? str(v.last.sha) : '');
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState({});
  const [msgOpen, setMsgOpen] = useState(true);
  const [localFile, setLocalFile] = useState(null);
  const [listH, setListH] = useStoredNumber('zs.changesListH', 240, 72, 1200);
  const bodyRef = useRef(null);
  const body = useSize(bodyRef);
  const listRef = useRef(null);
  const selRef = useRef(null); // the selection as of the last key press, so fast repeats never read a stale render
  const cwd = ops.cwd;
  useEffect(() => { setQ(''); setClosed({}); setLocalFile(null); }, [cwd]);

  const controlled = typeof setFile === 'function';
  const wanted = controlled ? file : localFile;
  const pick = useCallback((p) => { if (controlled) setFile(p); else setLocalFile(p); }, [controlled, setFile]);

  const files = useMemo(() => cleanFiles(v.files), [v.files]);
  const byPath = useMemo(() => { const m = new Map(); for (const f of files) m.set(f.path, f); return m; }, [files]);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => (needle ? files.filter(f => f.low.includes(needle)) : files), [files, needle]);
  const groups = useMemo(() => {
    const m = new Map();
    for (const f of shown) { let a = m.get(f.dir); if (!a) { a = []; m.set(f.dir, a); } a.push(f); }
    const out = [];
    for (const [dir, items] of m) { let add = 0, del = 0; for (const f of items) { add += f.add; del += f.del; } out.push({ dir, items, add, del }); }
    return out;
  }, [shown]);
  const totals = useMemo(() => { let add = 0, del = 0, conflicts = 0; for (const f of files) { add += f.add; del += f.del; if (f.status === 'U') conflicts++; } return { add, del, conflicts }; }, [files]);
  const grouped = files.length > 8;
  const many = files.length > 6;
  // At most MAX_ROWS file rows in the DOM: beyond that the filter is the way in.
  const plan = useMemo(() => {
    const out = [], flat = [];
    let left = MAX_ROWS, hidden = 0;
    for (const g of groups) {
      if (left <= 0 || out.length >= MAX_ROWS) { hidden += g.items.length; continue; }
      if (grouped && closed[g.dir]) { out.push({ g, rows: EMPTY, shut: true }); continue; }
      const rows = g.items.length > left ? g.items.slice(0, left) : g.items;
      hidden += g.items.length - rows.length;
      left -= rows.length;
      for (const f of rows) flat.push(f);
      out.push({ g, rows, shut: false });
    }
    return { out, flat, hidden };
  }, [groups, closed, grouped]);

  const sel = (wanted && byPath.get(wanted)) || shown[0] || files[0] || null;
  const selPath = sel ? sel.path : null;
  selRef.current = selPath;
  // zot knows which diff is on screen.
  useEffect(() => { reportView({ changes: { file: selPath || null } }); }, [selPath]);
  useEffect(() => () => reportView({ changes: null }), []);
  // The selected file stays selected across refreshes. When it is gone (committed, reverted), take the first one.
  useEffect(() => { if (files.length && wanted && !byPath.has(wanted)) pick(files[0].path); }, [files, byPath, wanted, pick]);
  // Keep the selected file in view when it changes from outside (e.g. clicked in the chat).
  useEffect(() => {
    const el = listRef.current && listRef.current.querySelector('.fl.on');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [selPath]);

  const gate = panelGate('Changes', project, v, onClose);
  if (gate) return gate;

  const identityErr = <OpsError ops={ops} />;
  if (!v.isRepo) {
    return (
      <div className="panel">
        <PanelHead title="Changes" onClose={onClose} />
        <div className="panel-empty">
          <I i={GitBranch} s={30} className="muted" />
          <b>Changes are not tracked yet</b>
          <span className="muted">This folder has no version control. Start it and Studio shows every change here, ready to review, commit or undo.</span>
          <div className="row-gap"><GitButton action="initGit" icon={GitBranch} label="Start tracking changes" variant="primary" busy={v.busy === 'init'} disabled={!!v.busy} onClick={ops.init} /></div>
          {identityErr}
        </div>
        <OpsDialogs ops={ops} />
      </div>
    );
  }
  if (files.length === 0) {
    const canPush = v.hasRemote && !v.detached && !!v.last && (v.ahead > 0 || !v.upstream);
    return (
      <div className="panel">
        <PanelHead title="Changes" onClose={onClose} />
        <div className="panel-empty">
          <I i={CircleCheck} s={30} className="ok" />
          <b>Nothing to commit</b>
          <span className="muted gx-shrink">
            {!v.last ? 'No files have been added or changed in this folder yet.'
              : <>Every change is committed{canPush ? '' : v.hasRemote && v.upstream ? ' and pushed' : ''} on <span className="mono">{v.branchLabel.length > 60 ? v.branchLabel.slice(0, 58) + '…' : v.branchLabel}</span>.{canPush ? (v.upstream ? ` ${plural(v.ahead, 'commit')} not pushed yet.` : ' The branch is not on GitHub yet.') : ''}</>}
          </span>
          {canPush && <div className="row-gap"><GitButton action="push" icon={Upload} badge={v.ahead} variant="primary" busy={v.busy === 'push'} disabled={!!v.busy} onClick={ops.push} /></div>}
          <OperationBanner ops={ops} conflicts={0} />
          {identityErr}
        </div>
        <OpsDialogs ops={ops} />
      </div>
    );
  }

  // Room for the list: never more than what leaves 150px for the diff.
  const maxList = Math.max(72, (body.h || 600) - 150);
  const height = Math.min(listH, maxList);
  const allClosed = groups.length > 0 && groups.every(g => closed[g.dir]);
  const move = (dir) => {
    const flat = plan.flat;
    if (!flat.length) return;
    const i = Math.max(0, flat.findIndex(f => f.path === selRef.current));
    const next = flat[Math.max(0, Math.min(flat.length - 1, i + dir))].path;
    selRef.current = next;
    pick(next);
  };
  const arrows = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  };
  const text = cm.msg.trim();
  const canCommit = text.length > 0 && !v.busy;
  const commit = (push) => { if (canCommit) ops.commit(text, push, () => cm.clear()); };

  return (
    <div className="panel">
      <PanelHead title="Changes" meta={<><span>{plural(files.length, 'file')}</span><DiffStat add={totals.add} del={totals.del} /></>} onClose={onClose} />

      <div className="chg-body" ref={bodyRef}>
        {many && (
          <div className="chg-tools">
            <div className="search-in sm"><I i={Search} s={13} className="muted" />
              <input placeholder={`Filter ${files.length} files…`} value={q} aria-label="Filter changed files" spellCheck={false} onChange={e => setQ(e.target.value)}
                onKeyDown={e => { arrows(e); if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }} />
              {q && <button className="ibtn xs" title="Clear filter" onClick={() => setQ('')}><I i={X} s={12} /></button>}
            </div>
            {needle && <span className="muted small nowrap">{shown.length} of {files.length}</span>}
            {!needle && v.filesTotal > files.length && <span className="muted small nowrap" title="Git reports more changed files than Studio lists. Commit and Discard still include all of them.">{files.length} of {v.filesTotal} listed</span>}
            {grouped && <button className="ibtn sm" title={allClosed ? 'Expand all folders' : 'Collapse all folders'} onClick={() => setClosed(allClosed ? {} : Object.fromEntries(groups.map(g => [g.dir, true])))}><I i={allClosed ? ChevronsUpDown : ChevronsDownUp} s={14} /></button>}
          </div>
        )}

        <div className="flist" ref={listRef} style={many ? { height, maxHeight: height } : undefined} tabIndex={0} aria-label="Changed files" onKeyDown={arrows}>
          {shown.length === 0 && <div className="flist-empty">No changed file matches “{q.trim().slice(0, 40)}”. <button className="link" onClick={() => setQ('')}>Clear filter</button></div>}
          {plan.out.map(({ g, rows, shut }) => (
            <React.Fragment key={g.dir || '(root)'}>
              {grouped && (
                <button className="fl-dir" onClick={() => setClosed(c => ({ ...c, [g.dir]: !c[g.dir] }))} title={g.dir || 'Project root'}>
                  <I i={ChevronRight} s={12} className={`tw ${shut ? '' : 'rot'}`} />
                  <bdi className="fl-dir-n">{g.dir || 'Project root'}</bdi>
                  <span className="fl-dir-c">{g.items.length}</span>
                  <DiffStat add={g.add} del={g.del} />
                </button>
              )}
              {rows.map(f => (
                <button key={f.path} className={`fl ${grouped ? 'in' : ''} ${sel && f.path === sel.path ? 'on' : ''}`} onClick={() => pick(f.path)} title={`${STATUS[f.status] || 'Changed'} · ${f.path}`}>
                  <span className={stClass(f.status)}>{stLetter(f.status)}</span>
                  <span className="fl-n">{f.name}</span>
                  {!grouped && <span className="fl-d">{g.dir.split('/').slice(-2).join('/')}</span>}
                  {grouped && <span className="grow" />}
                  <DiffStat add={f.add} del={f.del} />
                </button>
              ))}
            </React.Fragment>
          ))}
          {plan.hidden > 0 && <div className="gx-more">{plan.hidden} more files, use the filter</div>}
        </div>
        {many && <Resizer edge="bottom" value={height} onChange={setListH} min={72} max={maxList} reset={240} label="Resize the file list" />}

        {sel
          ? <DiffPane cwd={cwd} root={v.root} sel={sel} say={say} />
          : <div className="panel-empty"><I i={FileDiff} s={26} className="muted" /><b>No file selected</b></div>}
      </div>

      <div className={`commit ${msgOpen ? '' : 'shut'}`}>
        <div className="commit-h">
          <button className="commit-tg" onClick={() => setMsgOpen(o => !o)} title={msgOpen ? 'Hide the message' : 'Show the message'}>
            <I i={ChevronRight} s={12} className={`tw ${msgOpen ? 'rot' : ''}`} />
            <span className="ellipsis">{msgOpen ? 'Commit message' : (firstLine(cm.msg) || 'No commit message')}</span>
          </button>
          {msgOpen && (cm.ai.loading
            ? <span className="muted small nowrap gx-row"><Spin /> zot is writing… type to cancel</span>
            : <button className="link" onClick={cm.write} title="Asks zot to read the changes and write the message. Takes 5 to 30 seconds and uses tokens."><I i={Sparkles} s={13} /> Write with zot</button>)}
        </div>
        {msgOpen && <textarea value={cm.msg} rows={3} placeholder="Describe what changed and why" aria-label="Commit message"
          onChange={e => cm.setMsg(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(false); } }} />}
        <ErrorNote err={cm.ai.error} onClose={cm.cancel} say={say} />
        <OperationBanner ops={ops} conflicts={totals.conflicts} />
        {v.detached && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>You are not on a branch. A commit made here is easy to lose: create a branch first.</span></div>}
        {identityErr}
        <div className="commit-actions">
          <GitButton action="discard" icon={Undo2} label="Discard" variant="ghost danger" busy={v.busy === 'discard'} disabled={!!v.busy} onClick={ops.discard} />
          <div className="grow" />
          <GitButton action="commit" icon={GitCommitHorizontal} busy={v.busy === 'commit'} disabled={!canCommit} onClick={() => commit(false)} />
          <GitButton action="commitPush" icon={Upload} variant="primary" busy={v.busy === 'commitPush'} disabled={!canCommit || !v.hasRemote || v.detached} onClick={() => commit(true)} />
        </div>
      </div>
      <OpsDialogs ops={ops} />
    </div>
  );
}

/* ================================================================ GitPanel */
function GhCard({ gh, say, onRecheck }) {
  const alive = useAlive();
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState(null);
  const d = gh.data;
  if (!d && gh.loading) return <div className="gx-wait left"><Spin /> Checking the GitHub sign-in…</div>;
  if (!d) {
    return (
      <ErrorNote err={{ ...(gh.error || { error: 'Could not check the GitHub sign-in.' }), title: 'Pull requests are not available' }} say={say}>
        <button className="btn sm" onClick={onRecheck}><I i={RotateCw} s={13} /> Check again</button>
      </ErrorNote>
    );
  }
  if (!d.installed) {
    return (
      <div className="gx-card">
        <I i={Github} s={18} />
        <div className="gx-card-main">
          <b>The GitHub tool is not installed</b>
          <span>Pull requests need the free GitHub command line tool (gh). Install it, restart Zot Studio, then sign in. Commit, push and pull work without it.</span>
          <div className="gx-row">
            <button className="btn sm primary" onClick={() => openExternal('https://cli.github.com', say, 'Opening cli.github.com in your browser')}><I i={ExternalLink} s={13} /> Get it from cli.github.com</button>
            <button className="btn sm ghost" disabled={gh.loading} onClick={onRecheck}>{gh.loading ? <Spin /> : <I i={RotateCw} s={13} />} Check again</button>
          </div>
        </div>
      </div>
    );
  }
  const login = async () => {
    setWorking(true); setErr(null);
    const r = await api('gh:login');
    if (!alive.current) return;
    setWorking(false);
    if (r && r.ok === false) { const e = toErr(r); e.title = 'Could not start the sign-in'; setErr(e); } else say('A terminal opened. Finish signing in there, then come back.');
  };
  return (
    <div className="gx-card">
      <I i={Github} s={18} />
      <div className="gx-card-main">
        <b>Not signed in to GitHub</b>
        <span>The GitHub tool is installed but nobody is signed in, so Studio cannot list or create pull requests. Signing in opens a terminal and your browser. Studio never sees your password.</span>
        <div className="gx-row">
          <button className="btn sm primary" disabled={working} onClick={login}>{working ? <Spin /> : <I i={Github} s={13} />} Sign in to GitHub</button>
          <button className="btn sm ghost" disabled={gh.loading} onClick={onRecheck}>{gh.loading ? <Spin /> : <I i={RotateCw} s={13} />} Check again</button>
        </div>
        <ErrorNote err={err} onClose={() => setErr(null)} say={say} />
      </div>
    </div>
  );
}

export function GitPanel({ project, git, toast, onClose, onSetupRepo }) {
  const ops = useOps(project, git, toast);
  const { v, say } = ops;
  const cwd = ops.cwd;
  const stamp = stampOf(v);
  const repoCwd = v.isRepo ? cwd : null;
  const br = useFetch('git:branches', repoCwd, stamp);
  const log = useFetch('git:log', repoCwd, stamp, true, 30);
  const gh = useFetch('gh:status', repoCwd, '', !!v.github);
  const ghReady = !!(gh.data && gh.data.installed && gh.data.loggedIn);
  const prs = useFetch('gh:prs', repoCwd, stamp, !!v.github && ghReady);
  const branchList = useMemo(() => cleanBranches(br.data), [br.data]);
  const branches = { list: br.data ? branchList : null, loading: br.loading, error: br.error, reload: br.reload };
  // Branches and history also change outside Studio (a terminal, zot, a teammate's fetch): the cached lists are keyed
  // on the current branch and commit only, so they are read again when the window gets the focus back.
  const brReload = br.reload, logReload = log.reload;
  useEffect(() => {
    const again = () => { brReload(); logReload(); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [brReload, logReload]);
  const co = useCheckout(git, toast);
  const setup = () => { if (typeof onSetupRepo === 'function') onSetupRepo(); };
  // Signing in happens in a terminal: look again when the person comes back to the window.
  const ghReload = gh.reload;
  const waitingForGh = !!v.github && !!gh.data && !ghReady;
  useEffect(() => {
    if (!waitingForGh) return undefined;
    window.addEventListener('focus', ghReload);
    return () => window.removeEventListener('focus', ghReload);
  }, [waitingForGh, ghReload]);

  const gate = panelGate('Git', project, v, onClose);
  if (gate) return gate;

  if (!v.isRepo) {
    return (
      <div className="panel">
        <PanelHead title="Git" onClose={onClose} />
        <div className="panel-empty">
          <I i={Github} s={30} className="muted" />
          <b>No version control yet</b>
          <span className="muted">Studio can track every change so anything can be undone. GitHub is optional.</span>
          <div className="row-gap">
            <GitButton action="initGit" icon={GitBranch} label="Start tracking changes" variant="primary" busy={v.busy === 'init'} disabled={!!v.busy} onClick={ops.init} />
            <GitButton action="connectRepo" icon={Github} label="Put on GitHub" disabled={!!v.busy} onClick={setup} />
          </div>
          <ErrorNote err={ops.err} onClose={ops.clearErr} cwd={cwd} say={say} />
        </div>
        <OpsDialogs ops={ops} />
      </div>
    );
  }

  const busy = v.busy;
  const nFiles = v.files.length;
  const hasCommits = !!v.last;
  const ghUrl = v.github ? `https://github.com/${v.github.owner}/${v.github.name}` : '';
  const canPush = v.hasRemote && !v.detached && hasCommits && (v.ahead > 0 || !v.upstream);
  const canPr = !!v.github && !v.detached && hasCommits && v.branch !== v.defaultBranch;
  const canUndo = hasCommits && !(v.upstream && v.ahead === 0);
  const bits = [];
  if (nFiles) bits.push(`${plural(nFiles, 'file')} changed`);
  if (!hasCommits) bits.push('no commits yet');
  else if (!v.hasRemote) bits.push('on this computer only');
  else if (v.detached) bits.push('not on a branch');
  else if (!v.upstream) bits.push('not on GitHub yet');
  else {
    if (v.ahead) bits.push(`${plural(v.ahead, 'commit')} not pushed`);
    if (v.behind) bits.push(`${plural(v.behind, 'commit')} to pull`);
    if (!v.ahead && !v.behind) bits.push('in sync with GitHub');
  }
  if (ops.prot) bits.push('protected');
  if (v.last && v.last.time) bits.push(`last commit ${relTime(v.last.time)}`);

  const recent = branchList.slice(0, 6);
  const prList = prs.data && Array.isArray(prs.data.prs) ? prs.data.prs.filter(p => p && p.number != null) : EMPTY;
  const commits = log.data && Array.isArray(log.data.commits) ? log.data.commits.filter(c => c && typeof c === 'object') : EMPTY;
  const mergeErr = ops.err && str(ops.err.name).startsWith('merge:') ? ops.err : null;
  const mainErr = ops.err && !mergeErr ? ops.err : null;
  const merge = (pr) => {
    const name = 'merge:' + pr.number;
    const go = async (deleteBranch) => {
      const r = await ops.run(name, 'gh:mergePr', deleteBranch ? { number: pr.number, deleteBranch: true } : { number: pr.number }, `Pull request #${pr.number} squashed and merged`, `Could not merge #${pr.number}`);
      if (r && r.ok) prs.reload();
    };
    if (ops.settings.confirmMerge || pr.checks === 'failing') ops.setDlg({ kind: 'merge', pr: { number: pr.number, title: firstLine(pr.title), branch: str(pr.branch), checks: pr.checks, reviewText: reviewLabel(pr.review), go } });
    else go(true);
  };

  return (
    <div className="panel">
      <PanelHead title="Git" meta={v.github ? <span className="mono gx-ell" title={`${v.github.owner}/${v.github.name}`}>{v.github.owner}/{v.github.name}</span> : <span>not on GitHub</span>} onClose={onClose}>
        {v.github && <GitButton action="openGitHub" icon={ExternalLink} label="GitHub" variant="ghost" place="bottom" onClick={() => openExternal(ghUrl, say, 'Opening the repository on GitHub')} />}
      </PanelHead>
      <div className="panel-scroll">
        <section className="gsec">
          <div className="gcur">
            <span className="gcur-ic gx-none"><I i={GitBranch} s={16} /></span>
            <div className="gcur-main gx-gcur-main">
              <div className="gcur-n" title={v.branchLabel}>{v.branchLabel}</div>
              <div className="muted small">{bits.join(' · ')}</div>
            </div>
          </div>
          {v.error && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>The status could not be refreshed and may be out of date: {v.error}</span></div>}
          <OperationBanner ops={ops} conflicts={v.files.filter(f => f && f.status === 'U').length} />
          {v.upstreamGone && <div className="gx-note warn"><I i={TriangleAlert} s={14} /><span>The branch {v.branchLabel} no longer exists online. A teammate may have deleted or renamed it. Your commits are safe here: Push puts the branch back online, or switch to another branch.</span></div>}
          <div className="gactions">
            <GitButton action="sync" icon={ArrowDownUp} variant="primary" busy={busy === 'sync'} disabled={!!busy || !v.hasRemote || v.detached || !hasCommits} onClick={ops.sync} />
            <GitButton action="commit" icon={GitCommitHorizontal} badge={nFiles} busy={busy === 'commit' || busy === 'commitPush'} disabled={!!busy || !nFiles} onClick={() => ops.setDlg({ kind: 'commit' })} />
            <GitButton action="push" icon={Upload} badge={v.ahead} busy={busy === 'push'} disabled={!!busy || !canPush} onClick={ops.push} />
            <GitButton action="pull" icon={Download} badge={v.behind} busy={busy === 'pull'} disabled={!!busy || !v.hasRemote || v.detached || !v.upstream} onClick={ops.pull} />
            <GitButton action="fetch" icon={RefreshCw} busy={busy === 'fetch'} disabled={!!busy || !v.hasRemote} onClick={ops.fetch} />
            <GitButton action="stash" icon={Archive} busy={busy === 'stash'} disabled={!!busy || !nFiles} onClick={ops.stash} />
            <GitButton action="unstash" icon={ArchiveRestore} label="Restore stash" badge={v.stashCount} busy={busy === 'unstash'} disabled={!!busy || !v.stashCount} onClick={ops.unstash} />
            <GitButton action="newBranch" icon={Plus} busy={busy === 'newBranch'} disabled={!!busy} onClick={() => ops.setDlg({ kind: 'newBranch' })} />
            <GitButton action="createPR" icon={GitPullRequest} busy={busy === 'createPr'} disabled={!!busy || !canPr} onClick={() => ops.setDlg({ kind: 'pr' })} />
          </div>
          <div className="gactions danger-zone">
            <span className="dz-l">Careful</span>
            <GitButton action="undoCommit" icon={RotateCcw} variant="ghost" busy={busy === 'undoCommit'} disabled={!!busy || !canUndo} onClick={ops.undoCommit} />
            <GitButton action="discard" icon={Undo2} variant="ghost danger" busy={busy === 'discard'} disabled={!!busy || !nFiles} onClick={ops.discard} />
            <GitButton action="deleteBranch" icon={Trash2} variant="ghost danger" busy={busy === 'deleteBranch'} disabled={!!busy} onClick={() => ops.setDlg({ kind: 'deleteBranch' })} />
          </div>
          <OpsError ops={ops} err={mainErr} />
        </section>

        {v.github ? (
          <section className="gsec">
            <div className="gsec-h">Pull requests {ghReady && prs.data && <span className="cnt-m">{prList.length}</span>}
              <div className="grow" />
              {ghReady && <button className="link" disabled={prs.loading} onClick={prs.reload}>{prs.loading ? <Spin s={12} /> : <I i={RotateCw} s={12} />} Refresh</button>}
            </div>
            {!ghReady && <GhCard gh={gh} say={say} onRecheck={gh.reload} />}
            {ghReady && !prs.data && prs.loading && <div className="gx-wait left"><Spin /> Loading pull requests…</div>}
            {ghReady && prs.error && <ErrorNote err={{ ...prs.error, title: 'Could not load the pull requests' }} say={say}><button className="btn sm" onClick={prs.reload}><I i={RotateCw} s={13} /> Try again</button></ErrorNote>}
            {ghReady && prs.data && prList.length === 0 && <div className="muted small">No open pull requests.</div>}
            {ghReady && prList.map(pr => {
              const checks = pr.checks === 'passing' || pr.checks === 'failing' || pr.checks === 'pending' ? pr.checks : 'none';
              const review = reviewLabel(pr.review);
              const mine = busy === 'merge:' + pr.number;
              return (
                <div key={pr.number} className="prrow gx-prrow">
                  <span className={`pr-dot ${checks}`}><I i={pr.draft ? CircleDot : GitPullRequest} s={14} /></span>
                  <div className="prrow-main">
                    <div className="prrow-t" title={firstLine(pr.title)}><span className="muted">#{pr.number}</span> {firstLine(pr.title) || 'Untitled'}</div>
                    <div className="prrow-m">
                      <span className="mono gx-ell" title={str(pr.branch)}>{str(pr.branch)}</span>
                      <ChecksTag checks={checks} />
                      {review && <span>{review}</span>}
                      {pr.draft && <span>draft</span>}
                      {pr.mine && <span>yours</span>}
                    </div>
                  </div>
                  <div className="gx-pr-a">
                    <button className="ibtn sm" title="Open on GitHub" aria-label={`Open pull request ${pr.number} on GitHub`} disabled={!pr.url} onClick={() => openExternal(str(pr.url), say, `Opening #${pr.number} on GitHub`)}><I i={ExternalLink} s={14} /></button>
                    {!pr.draft && <GitButton action="merge" icon={GitMerge} label="Squash & merge" variant="sm" busy={mine} disabled={!!busy} onClick={() => merge(pr)} />}
                  </div>
                </div>
              );
            })}
            <ErrorNote err={mergeErr} onClose={ops.clearErr} say={say} />
          </section>
        ) : (
          <section className="gsec">
            <div className="panel-empty">
              <I i={Github} s={30} className="muted" />
              <b>Local Git, not on GitHub</b>
              <span className="muted">Changes are tracked on this computer only. Connect GitHub to back up, share and open pull requests.</span>
              <div className="row-gap"><GitButton action="connectRepo" icon={Github} label="Put on GitHub" variant="primary" disabled={!!busy} onClick={setup} /></div>
            </div>
          </section>
        )}

        <section className="gsec">
          <div className="gsec-h">Recently changed branches <div className="grow" />{br.data && <button className="link" onClick={() => ops.setDlg({ kind: 'branches' })}>All {branchList.length} branches</button>}</div>
          <CheckoutError co={co} say={say} />
          {!br.data && br.loading && <div className="gx-wait left"><Spin /> Loading branches…</div>}
          {br.error && <ErrorNote err={{ ...br.error, title: 'Could not load the branches' }} say={say}><button className="btn sm" onClick={br.reload}><I i={RotateCw} s={13} /> Try again</button></ErrorNote>}
          {br.data && recent.length === 0 && <div className="muted small">No branches yet. The first commit creates one.</div>}
          {recent.map(b => {
            const isCur = b.current || b.name === v.branch;
            return (
              <button key={b.name} className={`brow gx-brow ${isCur ? 'on' : ''}`} disabled={!!busy || !!co.pending} onClick={() => { if (!isCur) co.go(b.name, false); }}
                title={`${isCur ? 'You are here' : 'Switch to ' + b.name} · last change ${absDate(b.time, true) || 'unknown'}${b.author ? ' by ' + b.author : ''}`}>
                <span className="brow-ic">{co.pending === b.name ? <Spin /> : isCur ? <I i={Check} s={13} className="accent-t" /> : <I i={GitBranch} s={13} className="muted" />}</span>
                <span className="brow-n">{b.name}</span>
                <span className="brow-ab gx-none">{b.ahead > 0 && <span>↑{b.ahead}</span>}{b.behind > 0 && <span>↓{b.behind}</span>}</span>
                <span className="brow-t">{relTime(b.time)}</span>
              </button>
            );
          })}
        </section>

        <section className="gsec">
          <div className="gsec-h">History</div>
          {!log.data && log.loading && <div className="gx-wait left"><Spin /> Loading the history…</div>}
          {log.error && <ErrorNote err={{ ...log.error, title: 'Could not load the history' }} say={say}><button className="btn sm" onClick={log.reload}><I i={RotateCw} s={13} /> Try again</button></ErrorNote>}
          {log.data && commits.length === 0 && <div className="muted small">No commits yet. Your first commit shows up here.</div>}
          {commits.map((c, i) => (
            <div key={str(c.sha) + ':' + i} className="crow">
              <span className={`cgraph ${i === 0 ? 'first' : ''} ${c.merge ? 'merge' : ''}`}><span /></span>
              <div className="crow-main">
                <div className="crow-m" title={firstLine(c.msg)}>{firstLine(c.msg) || 'No message'}</div>
                <div className="crow-meta gx-crow-meta" title={absDate(c.time, true)}>
                  <span className="gx-ell"><span className="mono">{str(c.sha).slice(0, 7)}</span>{c.author ? ` · ${str(c.author)}` : ''}{c.time ? ` · ${relTime(c.time)}` : ''}</span>
                  {c.unpushed && <span className="tag warn">unpushed</span>}
                </div>
              </div>
            </div>
          ))}
        </section>
      </div>
      <OpsDialogs ops={ops} branches={branches} />
    </div>
  );
}

export default { useGit, StatusBar, BranchPicker, ChangesPanel, GitPanel };
