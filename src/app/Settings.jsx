import '../mockup/settings.css';
import './settings-extra.css';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Accessibility, Bell, Bot, Check, ChevronDown, ChevronRight, CircleAlert, Cloud, Coins, Copy, Cpu, Database, Download, Eye, EyeOff, FileText, FolderCog, FolderOpen,
  Footprints, MessageSquareText,
  Gauge, GitBranch, Github, History, Info, Keyboard, KeyRound, ListChecks, LoaderCircle, Lock, MonitorPlay, MonitorSmartphone, Palette,
  Pencil, Plug, Plus, Radar, RefreshCw, ScrollText, Search, SearchCheck, Server, Settings as SettingsIcon, ShieldCheck, Sparkles,
  Terminal, Trash2, TriangleAlert, UserRound, Wrench, X,
} from 'lucide-react';
import { I, Kbd, notify, copyText } from '../mockup/ui.jsx';
import { THEMES } from '../mockup/themes.js';
import { api, on } from './api.js';

/* ================================================================== static data (no demo data) */
// kw = extra words the search field should find inside a section.
const SECTIONS = [
  { id: 'accounts', group: 'Account', title: 'Accounts & sign-in', desc: 'Connect the AI subscriptions and API keys your chats run on.',
    kw: 'login logout sign in sign out provider claude anthropic chatgpt openai codex github copilot kimi xai grok gemini google openrouter deepseek mistral groq ollama lm studio llama.cpp bedrock vertex azure cloudflare custom provider api key subscription gh local servers cloud' },
  { id: 'models', group: 'Account', title: 'Models & defaults', desc: 'Which model new chats start with.',
    kw: 'default model provider effort reasoning show reasoning auto-compact threshold context hide speculative disabled providers' },
  { id: 'costs', group: 'Account', title: 'Costs', desc: 'What AI work cost, per project and month.',
    kw: 'cost costs money spend spending usd dollar price bill budget month months total export csv copy report warn task limit api prices subscription' },
  { id: 'skills', group: 'Agent', title: 'Skills', desc: 'Reusable instruction sets zot loads on demand.', kw: 'skill add skill global project claude agents skill.md skill_exclude enable disable' },
  { id: 'mcp', group: 'Agent', title: 'MCP servers', desc: 'External tool servers zot can call.', kw: 'mcp server add server stdio http sse exposure deferred direct hidden env headers mcp.json' },
  { id: 'tools', group: 'Agent', title: 'Tools & safety', desc: 'What zot may use and where it may work.', kw: 'tools allow block read write edit glob bash powershell jail project folder shell timeout seconds no mcp codemode code mode scripts tokens steps max steps limit stop' },
  { id: 'rules', group: 'Agent', title: 'Rules & instructions', desc: 'Standing instructions zot reads at the start of every chat.', kw: 'agents.md instruction files global project rules goals checks edit create' },
  { id: 'prompts', group: 'Agent', title: 'Prompt library', desc: 'Reusable messages with blanks to fill in.', kw: 'prompt prompts library saved message template snippet blanks placeholder fill in reuse' },
  { id: 'quality', group: 'Agent', title: 'Quality guard', desc: 'Checks Studio runs on web projects after zot finished.', kw: 'responsive seo accessibility a11y page check' },
  { id: 'project', group: 'Workspace', title: 'This project', desc: 'Settings that apply only to the project open now.',
    kw: 'project default model effort reasoning blocked tools codemode max steps budget per task per month usd checks commands tests lint build after every task ai tester review focus database security api performance accessibility i18n payments auth tester model' },
  { id: 'git', group: 'Workspace', title: 'Git & GitHub safety', desc: 'Guard rails for branches, pushes and merges.', kw: 'confirm push merge protected branches main master secret secrets password passwords key keys token commit guard' },
  { id: 'dev', group: 'Workspace', title: 'Dev server & preview', desc: 'How Studio starts and shows your local site.', kw: 'auto-start dev server lan address phone network' },
  { id: 'appearance', group: 'Workspace', title: 'Appearance', desc: 'The colour theme of the app.', kw: `theme dark light ${THEMES.map(t => t.name).join(' ')}` },
  { id: 'notifications', group: 'Workspace', title: 'Notifications', desc: 'When Studio should get your attention.', kw: 'task finished failed only when window is not focused' },
  { id: 'data', group: 'This computer', title: 'Data & backup', desc: 'Where chats live, backups and restore.', kw: 'chats sessions stored path size back up now backups open folder restore daily automatic onedrive google drive new computer' },
  { id: 'activity', group: 'This computer', title: 'Activity log', desc: 'Sensitive actions Studio performed on this computer.', kw: 'audit log who action time push merge sign-in sign-out copy' },
  { id: 'keys', group: 'This computer', title: 'Keyboard shortcuts', desc: 'The keys that drive Studio.', kw: 'shortcut ctrl k ctrl n ctrl b esc enter shift' },
  { id: 'about', group: 'This computer', title: 'About', desc: 'Versions, updates and diagnostics.', kw: 'version update install new version automatic github release zot cli path location copy system info logs folder' },
];
const GROUPS = ['Account', 'Agent', 'Workspace', 'This computer'];
const SECTION_ICONS = {
  accounts: UserRound, models: Cpu, costs: Coins, prompts: MessageSquareText, project: FolderCog, skills: Sparkles, mcp: Plug, tools: Wrench, rules: ScrollText, quality: ShieldCheck, git: GitBranch,
  dev: MonitorPlay, appearance: Palette, notifications: Bell, data: Database, activity: ListChecks, keys: Keyboard, about: Info,
};
const validSection = (id) => (SECTIONS.some(x => x.id === id) ? id : 'accounts');

const SUB_INFO = {
  anthropic: { vendor: 'Anthropic', plan: 'Claude Pro or Max', hue: 22 },
  'openai-codex': { vendor: 'OpenAI', plan: 'ChatGPT Plus or Pro', hue: 160 },
  'github-copilot': { vendor: 'GitHub', plan: 'Copilot subscription', hue: 215 },
  kimi: { vendor: 'Moonshot AI', plan: 'Kimi subscription', hue: 265 },
  xai: { vendor: 'xAI', plan: 'SuperGrok or X Premium', hue: 0 },
};
const MAIN_KEYS = ['anthropic', 'openai', 'google', 'openrouter', 'deepseek', 'xai', 'mistral', 'groq'];
// Built-in tools as documented in zot's tools.md.
const TOOLS = [
  { id: 'read', desc: 'Read text files and images.' },
  { id: 'write', desc: 'Create or overwrite files.' },
  { id: 'edit', desc: 'Change parts of an existing file.' },
  { id: 'glob', desc: 'Find files by name pattern.' },
  { id: 'bash', desc: 'Run commands in the project folder. On Windows this is Command Prompt.' },
  { id: 'powershell', desc: 'Run native PowerShell commands (Windows only).' },
];
const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], what: 'Search and commands', where: 'Everywhere' },
  { keys: ['Ctrl', 'N'], what: 'New chat', where: 'Everywhere' },
  { keys: ['Ctrl', 'B'], what: 'Show or hide the sidebar', where: 'Everywhere' },
  { keys: ['Esc'], what: 'Stop the running task', where: 'Chat' },
  { keys: ['Enter'], what: 'Send the message', where: 'Message box' },
  { keys: ['Shift', 'Enter'], what: 'New line in the message', where: 'Message box' },
];
const EXPOSURE_OPTS = [{ v: 'deferred', l: 'On demand' }, { v: 'direct', l: 'Always listed' }, { v: 'hidden', l: 'Hidden' }];
const ENV_HINT = 'Set these as Windows environment variables for your user account, then restart Studio so zot can see them.';

/* ================================================================== helpers */
const low = (v) => String(v == null ? '' : v).toLowerCase();
const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const hueOf = (s) => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const isUrl = (v) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };
function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
function fmtDate(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  try { return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return d.toISOString(); }
}
const ctxLabel = (n) => (!n ? '' : n >= 1e6 ? `${Math.round(n / 1e5) / 10}M context` : `${Math.round(n / 1000)}k context`);

function useAlive() {
  const ref = useRef(true);
  useEffect(() => { ref.current = true; return () => { ref.current = false; }; }, []);
  return ref;
}

// Loads one backend result. Never updates state after unmount and ignores answers that were overtaken by a newer request.
function useLoad(fn) {
  const [st, setSt] = useState({ loading: true, data: null, error: '', fail: null });
  const alive = useAlive();
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async (quiet) => {
    const id = (seq.current += 1);
    if (!quiet) setSt(s => ({ ...s, loading: true, error: '' }));
    let r;
    try { r = await fnRef.current(); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    if (!alive.current || id !== seq.current) return r;
    if (r && r.ok !== false) setSt({ loading: false, data: r, error: '', fail: null });
    else setSt(s => (quiet && s.data ? { ...s, loading: false } : { loading: false, data: null, error: (r && r.error) || 'Something went wrong.', fail: r || null }));
    return r;
  }, [alive]);
  useEffect(() => { reload(false); }, [reload]);
  const setData = useCallback((d) => setSt(s => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })), []);
  return { ...st, reload, setData };
}

// One running action per key. A second click while it runs does nothing.
function usePending() {
  const [p, setP] = useState({});
  const ref = useRef({});
  const alive = useAlive();
  const run = useCallback(async (key, fn) => {
    if (ref.current[key]) return undefined;
    ref.current[key] = true;
    setP(x => ({ ...x, [key]: true }));
    try { return await fn(); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } finally {
      ref.current[key] = false;
      if (alive.current) setP(x => { const n = { ...x }; delete n[key]; return n; });
    }
  }, [alive]);
  return [p, run];
}

const Ctx = createContext(null);
const useS = () => useContext(Ctx);
const FilterCtx = createContext({ q: '', force: false });
function useHit(text) {
  const { q, force } = useContext(FilterCtx);
  return force || !q || low(text).includes(q);
}

// A key/value settings object behind a get and a set channel. Changes show at once and roll back when saving fails.
function useKV(getCh, setCh, field) {
  const { say, flash } = useS();
  const st = useLoad(() => api(getCh));
  const [pend, run] = usePending();
  const alive = useAlive();
  const cur = useRef(null);
  cur.current = st.data ? st.data[field] : null;
  const { setData } = st;
  const save = useCallback((patch) => {
    const keys = Object.keys(patch);
    return run(keys.join(','), async () => {
      const before = {};
      for (const k of keys) before[k] = cur.current ? cur.current[k] : undefined;
      setData(d => (d ? { ...d, [field]: { ...d[field], ...patch } } : d));
      const r = await api(setCh, { patch });
      if (!alive.current) return r;
      if (r && r.ok) flash();
      else { setData(d => (d ? { ...d, [field]: { ...d[field], ...before } } : d)); say((r && r.error) || 'That change could not be saved.'); }
      return r;
    });
  }, [run, setData, setCh, field, alive, say, flash]);
  const busy = useCallback((k) => Object.keys(pend).some(x => x.split(',').includes(k)), [pend]);
  return { st, v: cur.current, save, busy };
}
const useZotConfig = () => useKV('cfg:getConfig', 'cfg:setConfig', 'config');
const useStudio = () => useKV('cfg:studioGet', 'cfg:studioSet', 'settings');

/* ================================================================== primitives (same look as the mockup) */
function Sw({ on: isOn, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={!!isOn} aria-label={label} disabled={disabled}
      className={`zs-sw ${isOn ? 'on' : ''}`} onClick={() => onChange && onChange(!isOn)}>
      <span className="toggle"><span /></span>
    </button>
  );
}

function Row({ icon, label, sub, find = '', off, stack, children }) {
  const hit = useHit(`${typeof label === 'string' ? label : ''} ${typeof sub === 'string' ? sub : ''} ${find}`);
  if (!hit) return null;
  return (
    <div className={`zs-row zs-hit ${stack ? 'stack' : ''} ${off ? 'off' : ''}`}>
      <div className="zs-row-t">
        <span className="zs-row-l">{icon && <I i={icon} s={14} />}<span>{label}</span></span>
        {sub && <span className="zs-row-s">{sub}</span>}
      </div>
      {children != null && children !== false && <div className="zs-row-c">{children}</div>}
    </div>
  );
}

function SwRow({ on: isOn, onChange, disabled, label, ...rest }) {
  return <Row label={label} {...rest}><Sw on={isOn} onChange={onChange} disabled={disabled} label={typeof label === 'string' ? label : undefined} /></Row>;
}

function Hit({ find, className = '', children }) {
  const hit = useHit(find);
  if (!hit) return null;
  return <div className={`zs-hit ${className}`}>{children}</div>;
}

function Group({ title, sub, actions, children }) {
  const ctx = useContext(FilterCtx);
  const force = ctx.force || (!!ctx.q && low(`${title} ${typeof sub === 'string' ? sub : ''}`).includes(ctx.q));
  const value = useMemo(() => ({ q: ctx.q, force }), [ctx.q, force]);
  return (
    <FilterCtx.Provider value={value}>
      <section className="zs-group">
        {(title || actions) && (
          <div className="zs-group-h">
            <div className="zs-group-ht">{title && <b>{title}</b>}{sub && <span>{sub}</span>}</div>
            {actions && <div className="row-gap">{actions}</div>}
          </div>
        )}
        {children}
      </section>
    </FilterCtx.Provider>
  );
}

function Note({ icon = Info, warn, children, action }) {
  const { q } = useContext(FilterCtx);
  if (q && !warn) return null;
  return <div className={`zs-note ${warn ? 'warn zs-hit' : ''}`}><I i={icon} s={14} /><div>{children}</div>{action}</div>;
}

function Select({ value, onChange, options, disabled, label }) {
  return (
    <select className="zs-select" value={value} disabled={disabled} aria-label={label} onChange={e => onChange(e.target.value)}>
      {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}

function Seg({ value, onChange, options, cls = '', label, disabled }) {
  return (
    <div className={`seg ${cls}`} role="group" aria-label={label}>
      {options.map(o => (
        <button type="button" key={o.v} disabled={disabled} className={`${o.v === value ? 'on' : ''} ${o.c || ''}`} aria-pressed={o.v === value} title={o.t}
          onClick={() => { if (o.v !== value) onChange(o.v); }}>{o.l}</button>
      ))}
    </div>
  );
}

function Num({ value, onChange, min = 0, max = 9999, unit, label, disabled }) {
  const { say } = useS();
  const [t, setT] = useState(String(value));
  useEffect(() => { setT(String(value)); }, [value]);
  // A value that is not a whole number inside the range is refused, never quietly turned into another number
  // (a typed -1 must not become 0, which means "no limit" for the shell timeout).
  const commit = () => {
    const raw = String(t).trim();
    if (raw === '') { setT(String(value)); return; }
    const n = Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
      setT(String(value));
      say(`Enter a whole number from ${min} to ${max}. The value was not changed.`);
      return;
    }
    setT(String(n));
    if (n !== value) onChange(n);
  };
  return (
    <span className="zs-num">
      <input className="input num" type="text" inputMode="numeric" maxLength={10} value={t} disabled={disabled} aria-label={label}
        onChange={e => setT(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
      {unit && <span className="muted small">{unit}</span>}
    </span>
  );
}

// A number that may be left empty (empty = not set). Never hands NaN to the caller: a bad value is refused and the field goes back.
// int: whole numbers only. Otherwise up to two decimals (dollars). zeroIsEmpty: 0 counts as empty.
function OptNum({ value, onChange, int, min = 0, max = 100000, unit, prefix, label, disabled, placeholder, zeroIsEmpty }) {
  const { say } = useS();
  const shown = value == null ? '' : String(value);
  const [t, setT] = useState(shown);
  useEffect(() => { setT(shown); }, [shown]);
  const commit = () => {
    const raw = String(t).trim().replace(/^\$/, '').replace(',', '.');
    if (raw === '') { setT(''); if (value != null) onChange(null); return; }
    let n = Number(raw);
    const bad = !Number.isFinite(n) || (int && !Number.isInteger(n)) || n < min || n > max;
    if (bad) {
      setT(shown);
      say(int ? `Enter a whole number from ${min} to ${max}, or leave it empty.` : `Enter an amount from ${min} to ${max}, or leave it empty.`);
      return;
    }
    if (!int) n = Math.round(n * 100) / 100;
    const next = zeroIsEmpty && n === 0 ? null : n;
    setT(next == null ? '' : String(next));
    if (next !== value) onChange(next);
  };
  return (
    <span className="zs-num">
      {prefix && <span className="muted small">{prefix}</span>}
      <input className="input num zs-optnum" type="text" inputMode={int ? 'numeric' : 'decimal'} maxLength={12} value={t} disabled={disabled} aria-label={label} placeholder={placeholder}
        onChange={e => setT(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
      {unit && <span className="muted small">{unit}</span>}
    </span>
  );
}

function Empty({ icon = Info, title, children }) {
  return <div className="zs-empty"><I i={icon} s={20} /><b>{title}</b>{children}</div>;
}

function Err({ children }) {
  if (!children) return null;
  return <div className="zs-err" role="alert"><I i={CircleAlert} s={13} /><span>{children}</span></div>;
}

function Busy({ on: isOn, icon, children, ...p }) {
  return <button type="button" {...p} disabled={isOn || p.disabled}>{isOn ? <I i={LoaderCircle} s={14} className="spin" /> : icon ? <I i={icon} s={14} /> : null}{children}</button>;
}

// A branch name or pattern Git could really have. "*" is only allowed as the last character (that is all Studio matches).
function branchProblem(v) {
  if (/[~^:?[\\\u0000-\u001f\u007f]/.test(v)) return 'A branch name cannot contain ~ ^ : ? [ or a backslash.';
  if (v.includes('..') || v.includes('@{') || v.includes('//')) return 'A branch name cannot contain "..", "@{" or "//".';
  if (/^[-/.]/.test(v) || /[/.]$/.test(v) || /\.lock$/i.test(v)) return 'A branch name cannot start with - / . or end with / . or .lock';
  if (v.slice(0, -1).includes('*')) return 'The * wildcard only works at the end, for example release/*.';
  if (v === '*' || v === '@') return 'That would match every branch. Name the branches you mean.';
  return '';
}

function StrList({ items, onChange, placeholder, mono, emptyText, noun = 'item', noSpaces, disabled, max = 50, check }) {
  const [t, setT] = useState('');
  const [err, setErr] = useState('');
  const add = (e) => {
    e.preventDefault();
    if (disabled) return;
    const v = clean(t);
    if (!v) { setErr('Type something first.'); return; }
    if (v.length > 100) { setErr('Too long (100 characters at most).'); return; }
    if (noSpaces && /\s/.test(v)) { setErr('Spaces are not allowed here.'); return; }
    const why = typeof check === 'function' ? check(v) : '';
    if (why) { setErr(why); return; }
    if (items.some(x => low(x) === low(v))) { setErr('That one is already in the list.'); return; }
    if (items.length >= max) { setErr(`The list is full (${max} at most).`); return; }
    onChange([...items, v]);
    setT(''); setErr('');
  };
  return (
    <div className="zs-list">
      {items.length === 0
        ? <span className="zs-hint">{emptyText || `No ${noun}s yet.`}</span>
        : (
          <div className="zs-list-items">
            {items.map(x => (
              <span key={x} className={`zs-pill ${mono ? 'mono' : ''}`} title={x}>
                <span>{x}</span>
                <button type="button" disabled={disabled} aria-label={`Remove ${x}`} onClick={() => onChange(items.filter(y => y !== x))}><I i={X} s={12} w={2.2} /></button>
              </span>
            ))}
          </div>
        )}
      <form className="zs-inrow" onSubmit={add}>
        <input className={`input ${err ? 'bad' : ''} ${mono ? 'zs-mono' : ''}`} value={t} maxLength={120} placeholder={placeholder} spellCheck={false}
          aria-label={`Add ${noun}`} onChange={e => { setT(e.target.value); if (err) setErr(''); }} />
        <button type="submit" className="btn sm" disabled={disabled}><I i={Plus} s={13} /> Add</button>
      </form>
      <Err>{err}</Err>
    </div>
  );
}

function Dialog({ title, sub, onClose, onSubmit, actions, children, width = 440, sheet }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus();
  }, []);
  return (
    <div className={`zs-over ${sheet ? 'sheet' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form ref={ref} tabIndex={-1} className="zs-dlg" role="dialog" aria-modal="true" aria-label={title} style={sheet ? undefined : { width }}
        onSubmit={e => { e.preventDefault(); if (onSubmit) onSubmit(); }}>
        <div className="zs-dlg-h">
          <div className="zs-dlg-ht"><b title={title}>{title}</b>{sub && <span>{sub}</span>}</div>
          <button type="button" className="ibtn sm" aria-label="Close" onClick={onClose}><I i={X} s={15} /></button>
        </div>
        <div className="zs-dlg-b">{children}</div>
        {actions && <div className="zs-dlg-a">{actions}</div>}
      </form>
    </div>
  );
}

function Field({ label, hint, err, children }) {
  return (
    <div className="zs-field">
      <label>{label}</label>
      {children}
      {err ? <Err>{err}</Err> : hint ? <span className="zs-hint">{hint}</span> : null}
    </div>
  );
}

const Logo = ({ name, hue }) => <span className="zs-logo" style={{ '--h': hue == null ? hueOf(name) : hue }}>{String(name || '?').charAt(0).toUpperCase()}</span>;

/* ------------------------------------------------------------ loading, error and "zot is missing" states */
function Skeleton({ label = 'Loading…', lines = 4 }) {
  return (
    <div className="zs-skel zs-hit" role="status" aria-live="polite">
      <span className="zs-skel-note"><I i={LoaderCircle} s={13} className="spin" /> {label}</span>
      {Array.from({ length: lines }, (_, i) => <span key={i} className="zs-skel-line" />)}
    </div>
  );
}

function Fail({ title = 'This could not be loaded', error, onRetry, warn, children }) {
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const retry = async () => {
    if (busy || !onRetry) return;
    setBusy(true);
    try { await onRetry(); } finally { if (alive.current) setBusy(false); }
  };
  return (
    <div className={`zs-fail zs-hit ${warn ? 'warn' : ''}`} role="alert">
      <I i={TriangleAlert} s={16} />
      <div className="zs-fail-t"><b>{title}</b><span>{error}</span></div>
      <div className="zs-fail-a">{children}{onRetry && <Busy on={busy} className="btn sm" icon={RefreshCw} onClick={retry}>Retry</Busy>}</div>
    </div>
  );
}

function ZotMissing({ onRetry }) {
  const { say } = useS();
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const pick = async () => {
    if (busy) return;
    setBusy(true);
    const r = await api('app:pickZot');
    if (r && r.ok) { say('zot location saved'); if (onRetry) await onRetry(); } else if (r && r.error) say(r.error);
    if (alive.current) setBusy(false);
  };
  return (
    <Fail warn title="zot was not found" error="Studio needs the zot program to list models and save keys. Choose where zot is installed, or install it from www.zot.sh and retry." onRetry={onRetry}>
      <Busy on={busy} className="btn sm primary" icon={FolderOpen} onClick={pick}>Choose zot location</Busy>
    </Fail>
  );
}

// Renders children(data) once the data is there; a skeleton, an error card with Retry, or the zot-missing card otherwise.
function Loaded({ st, label, lines, children }) {
  if (st.data) return children(st.data);
  if (st.loading) return <Skeleton label={label} lines={lines} />;
  if (st.fail && st.fail.notFound) return <ZotMissing onRetry={() => st.reload(false)} />;
  return <Fail error={st.error} onRetry={() => st.reload(false)} />;
}

/* ================================================================== dialogs */
function ConfirmDialog({ d, onClose }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const lock = useRef(false);
  const alive = useAlive();
  const yes = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setErr('');
    let r = null;
    try { r = d.onYes ? await d.onYes() : null; } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    if (!alive.current) return;
    if (r && r.ok === false) { lock.current = false; setBusy(false); setErr(r.error || 'That did not work.'); return; }
    onClose();
  };
  return (
    <Dialog title={d.title} onClose={onClose} onSubmit={yes} width={420}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><Busy on={busy} type="submit" autoFocus className={`btn sm ${d.danger ? 'danger' : 'primary'}`}>{d.label || 'Confirm'}</Busy></>}>
      <p className="zs-p">{d.body}</p>
      <Err>{err}</Err>
    </Dialog>
  );
}

function ApiKeyDialog({ d, onClose }) {
  const { say } = useS();
  const p = d.p;
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const alive = useAlive();
  const submit = async () => {
    if (lock.current) return;
    const k = key.trim();
    if (!k) { setErr('Paste your key first.'); return; }
    if (/[\s\u0000]/.test(k)) { setErr('A key cannot contain spaces or line breaks.'); return; }
    if (/[^\x21-\x7e]/.test(k)) { setErr('A key can only contain plain letters, digits and symbols. Copy it again from the provider page.'); return; }
    if (k.length < 8) { setErr('That key is too short. Check that you copied all of it.'); return; }
    if (k.length > 4096) { setErr('That key is too long.'); return; }
    lock.current = true;
    setErr(''); setBusy(true);
    const r = await api('cfg:setKey', { provider: p.id, key: k });
    if (r && r.ok) { say(`${p.name} key saved`); if (d.onDone) d.onDone(); }
    if (!alive.current) return;
    lock.current = false;
    setBusy(false);
    if (r && r.ok) { setKey(''); onClose(); } else setErr((r && r.error) || 'zot did not accept the key.');
  };
  return (
    <Dialog title={`${d.replace ? 'Replace' : 'Add'} ${p.name} key`} sub={p.env ? `Same effect as setting ${p.env}` : undefined} onClose={onClose} onSubmit={submit}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><Busy on={busy} type="submit" className="btn sm primary">{busy ? 'Checking…' : 'Check and save'}</Busy></>}>
      <Field label="API key" err={err}>
        <div className="zs-inrow">
          <input className={`input zs-mono ${err ? 'bad' : ''}`} type={show ? 'text' : 'password'} value={key} placeholder="Paste the key" maxLength={4200} autoFocus
            autoComplete="off" spellCheck={false} aria-label="API key" disabled={busy} onChange={e => { setKey(e.target.value); if (err) setErr(''); }} />
          <button type="button" className="ibtn sm" aria-label={show ? 'Hide key' : 'Show key'} title={show ? 'Hide' : 'Show'} onClick={() => setShow(v => !v)}><I i={show ? EyeOff : Eye} s={15} /></button>
        </div>
      </Field>
      <div className="zs-note"><I i={ShieldCheck} s={14} /><div>Studio hands the key straight to zot, which checks it where the provider allows and stores it in your own auth file{d.authFile ? <> (<span className="zs-mono">{d.authFile}</span>)</> : null}. Studio keeps no copy and cannot show the key again.</div></div>
    </Dialog>
  );
}

function StepsDialog({ d, onClose }) {
  const { say } = useS();
  const p = d.p;
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const check = async () => {
    if (busy || !d.onCheck) return;
    setBusy(true);
    const r = await d.onCheck();
    if (!alive.current) return;
    setBusy(false);
    const now = r && r.ok && Array.isArray(r.providers) ? r.providers.find(x => x.kind === p.kind && x.id === p.id) : null;
    say(now && now.connected ? `${p.name} is set up` : `${p.name} is not set up yet`);
  };
  const terminal = async () => { const r = await api('shell:openTerminal', {}); if (r && r.ok === false) say(r.error || 'Could not open a terminal.'); };
  return (
    <Dialog title={`Set up ${p.name}`} sub={p.note} onClose={onClose} width={540}
      actions={(
        <>
          {p.kind === 'local' && p.needsLogin && <button type="button" className="btn sm" onClick={terminal}><I i={Terminal} s={13} /> Open a terminal</button>}
          <div className="grow" />
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
          {d.onCheck && <Busy on={busy} className="btn sm primary" icon={RefreshCw} onClick={check}>Check again</Busy>}
        </>
      )}>
      <p className="zs-p">{p.kind === 'cloud' ? 'This provider cannot be connected with one pasted key. It reads these environment variables:' : 'This is set up in zot itself, not with a form in Studio:'}</p>
      <ol className="zs-steplist">
        {(p.steps || []).map(st => (
          <li key={st}><code>{st}</code><button type="button" className="ibtn sm" aria-label="Copy this step" title="Copy" onClick={() => copyText(st, 'Copied')}><I i={Copy} s={13} /></button></li>
        ))}
      </ol>
      {p.kind === 'cloud' && <span className="zs-hint">{ENV_HINT}</span>}
      {p.kind === 'cloud' && Array.isArray(p.missing) && p.missing.length > 0 && <Err>Not found in the environment Studio was started from: {p.missing.join(', ')}</Err>}
    </Dialog>
  );
}

function ModelPickDialog({ d, onClose }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const alive = useAlive();
  const term = low(clean(q));
  const groups = useMemo(() => {
    const by = new Map();
    for (const m of d.models) {
      if (term && !low(`${m.name} ${m.id} ${m.provider} ${d.names[m.provider] || ''}`).includes(term)) continue;
      if (!by.has(m.provider)) by.set(m.provider, []);
      by.get(m.provider).push(m);
    }
    return [...by.entries()].map(([id, list]) => ({ id, name: d.names[id] || id, connected: d.connected.includes(id), list }))
      .sort((a, b) => (Number(b.connected) - Number(a.connected)) || a.name.localeCompare(b.name));
  }, [d, term]);
  const pick = async (m) => {
    if (busy) return;
    setBusy(`${m.provider}/${m.id}`); setErr('');
    const r = await d.onPick(m);
    if (!alive.current) return;
    setBusy('');
    if (r && r.ok === false) setErr(r.error || 'That model could not be saved.'); else onClose();
  };
  return (
    <Dialog title="Default model" sub="New chats start with this model. You can still switch inside a chat." onClose={onClose} width={520}
      actions={<><Err>{err}</Err><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button></>}>
      <label className="search-in"><I i={Search} s={14} /><input autoFocus value={q} maxLength={60} placeholder="Search models and providers" aria-label="Search models" spellCheck={false} onChange={e => setQ(e.target.value)} /></label>
      <div className="zs-models">
        {groups.length === 0 && <Empty icon={Search} title="No model matches"><button type="button" className="link" onClick={() => setQ('')}>Clear the search</button></Empty>}
        {groups.map(g => (
          <React.Fragment key={g.id}>
            <div className="zs-models-g"><span className={`zs-dot ${g.connected ? 'ok' : ''}`} /><span className="zs-ell">{g.name}</span>{!g.connected && <span className="zs-badge">Not connected</span>}</div>
            {g.list.map(m => {
              const cur = d.current.provider === m.provider && d.current.model === m.id;
              const k = `${m.provider}/${m.id}`;
              return (
                <button type="button" key={k} className={`zs-pick ${cur ? 'on' : ''}`} disabled={!!busy} aria-pressed={cur} onClick={() => pick(m)}>
                  <span><b title={m.name}>{m.name}</b><small className="zs-mono" title={m.id}>{m.id}</small></span>
                  {m.source === 'speculative' && <span className="zs-badge warn">Speculative</span>}
                  {m.context_window > 0 && <span className="zs-badge">{ctxLabel(m.context_window)}</span>}
                  {busy === k ? <I i={LoaderCircle} s={14} className="spin" /> : cur ? <I i={Check} s={14} className="accent-t" /> : null}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </Dialog>
  );
}

function SkillAddDialog({ d, onClose }) {
  const { say } = useS();
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const openGlobal = async () => {
    if (busy) return;
    setBusy(true);
    const r = await api('cfg:openFolder', { which: 'skills' });
    if (!alive.current) return;
    setBusy(false);
    if (r && r.ok === false) say(r.error || 'The folder could not be opened.');
  };
  return (
    <Dialog title="Add a skill" sub="A skill is a folder with one SKILL.md file" onClose={onClose} width={520}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={() => { if (d.onDone) d.onDone(); onClose(); }}>Done, refresh the list</button><Busy on={busy} className="btn sm primary" icon={FolderOpen} onClick={openGlobal}>Open my skills folder</Busy></>}>
      <p className="zs-p">Studio does not download skills for you. Put the skill folder into one of these two places and zot finds it by itself:</p>
      <dl className="zs-kv">
        <dt>For all projects</dt><dd className="zs-mono">{d.globalDir}</dd>
        <dt>For this project</dt><dd className="zs-mono">{d.projectDir || 'Open a project to see its skills folder (.zot\\skills inside the project).'}</dd>
      </dl>
      <span className="zs-hint">Example: <span className="zs-mono">skills\code-review\SKILL.md</span>. The file starts with a short header that has a name and a one-line description. Folders made for Claude (.claude\skills) and other agents (.agents\skills) are found too.</span>
      <div className="zs-note warn"><I i={TriangleAlert} s={14} /><div>A skill is instructions for the AI. Only add skills from people you trust.</div></div>
    </Dialog>
  );
}

function SkillSheet({ d, onClose }) {
  const { say } = useS();
  const sk = d.skill;
  const st = useLoad(() => api('cfg:readSkill', { path: sk.path, cwd: d.cwd }));
  const openDir = async () => { const r = await api('cfg:openFolder', { which: 'skill', path: sk.path, cwd: d.cwd }); if (r && r.ok === false) say(r.error || 'The folder could not be opened.'); };
  return (
    <Dialog sheet title={sk.name} sub={`${sk.scope === 'project' ? 'Project' : 'Global'} skill`} onClose={onClose}
      actions={<><button type="button" className="btn sm" onClick={openDir}><I i={FolderOpen} s={13} /> Open folder</button><button type="button" className="btn sm ghost" onClick={() => copyText(sk.path, 'Path copied')}><I i={Copy} s={13} /> Copy path</button><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Close</button></>}>
      {sk.description ? <p className="zs-p">{sk.description}</p> : <Err>This file has no description, so zot cannot offer it to the model.</Err>}
      <dl className="zs-kv">
        <dt>Status</dt><dd>{sk.enabled ? (sk.shadowedBy ? 'On, but another skill with the same name wins' : 'On') : 'Off'}</dd>
        {sk.shadowedBy && <><dt>Winning file</dt><dd className="zs-mono">{sk.shadowedBy}</dd></>}
        {sk.excludedBy && <><dt>Switched off by</dt><dd className="zs-mono">{sk.excludedBy}</dd></>}
        <dt>Found in</dt><dd>{sk.flavour === 'zot' ? 'zot skills folder' : sk.flavour === 'claude' ? 'Claude skills folder' : 'Agents skills folder'}</dd>
        <dt>Used</dt><dd>{sk.modelInvocation ? 'When zot decides the request matches. Only the description is sent with every request.' : 'Only when you call it yourself. zot does not pick it on its own.'}</dd>
        <dt>File</dt><dd className="zs-mono">{sk.path}</dd>
      </dl>
      <Loaded st={st} label="Reading SKILL.md…" lines={6}>
        {(r) => <><pre className="zs-pre zs-pre-scroll">{r.text || '(empty file)'}</pre>{r.truncated && <span className="zs-hint">Only the first 200 KB are shown.</span>}</>}
      </Loaded>
    </Dialog>
  );
}

function McpAddDialog({ d, onClose }) {
  const { say } = useS();
  const [scope, setScope] = useState('user');
  const [transport, setTransport] = useState('stdio');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [token, setToken] = useState('');
  const [exposure, setExposure] = useState('deferred');
  const [e, setE] = useState({});
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const alive = useAlive();
  const norm = (v) => String(v).replace(/[^A-Za-z0-9_]/g, '_');
  const submit = async () => {
    if (lock.current) return;
    const n = name.trim(); const t = target.trim(); const tk = token.trim();
    const er = {};
    if (!n) er.name = 'Give the server a name.';
    else if (!/^[A-Za-z0-9_-]{1,40}$/.test(n)) er.name = 'Use letters, digits, dashes and underscores only (40 at most).';
    else if (d.names.some(x => norm(x) === norm(n))) er.name = 'A server with this name already exists (dashes and underscores count as the same).';
    if (!t) er.target = transport === 'stdio' ? 'Enter the command that starts the server.' : 'Enter the server URL.';
    else if (transport !== 'stdio' && !isUrl(t)) er.target = 'Use a full address that starts with http:// or https://';
    if (transport !== 'stdio' && tk && !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(tk)) er.token = 'Enter the NAME of an environment variable, not the token itself.';
    setE(er);
    if (Object.keys(er).length) return;
    lock.current = true; setBusy(true);
    const payload = { scope, cwd: d.cwd, name: n, transport, exposure };
    if (transport === 'stdio') payload.command = t; else { payload.url = t; if (tk) payload.tokenEnvVar = tk; }
    const r = await api('cfg:mcpAdd', payload);
    if (r && r.ok) { say(`MCP server ${n} added`); if (d.onDone) d.onDone(); }
    if (!alive.current) return;
    lock.current = false; setBusy(false);
    if (r && r.ok) onClose(); else setE({ form: (r && r.error) || 'The server could not be added.' });
  };
  return (
    <Dialog title="Add MCP server" sub="Servers can run programs and make network requests, so add only ones you trust" onClose={onClose} onSubmit={submit} width={520}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><Busy on={busy} type="submit" className="btn sm primary">Add server</Busy></>}>
      <Field label="Save for">
        <Seg value={scope} onChange={setScope} label="Scope" options={[{ v: 'user', l: 'Me, all projects' }, ...(d.cwd ? [{ v: 'project', l: 'This project only' }] : [])]} />
      </Field>
      <Field label="Name" err={e.name}><input className={`input ${e.name ? 'bad' : ''}`} autoFocus value={name} maxLength={40} placeholder="docs" spellCheck={false} onChange={ev => setName(ev.target.value)} /></Field>
      <Field label="Type">
        <Seg value={transport} label="Transport" onChange={v => { setTransport(v); setE({}); }} options={[{ v: 'stdio', l: 'Local command' }, { v: 'http', l: 'Remote URL' }, { v: 'sse', l: 'Remote URL (older SSE)' }]} />
      </Field>
      <Field label={transport === 'stdio' ? 'Command' : 'URL'} err={e.target} hint={transport === 'stdio' ? 'One program with its arguments. Use quotes around a part that contains spaces. It is not run through a shell.' : undefined}>
        <input className={`input zs-mono ${e.target ? 'bad' : ''}`} value={target} maxLength={2000} spellCheck={false}
          placeholder={transport === 'stdio' ? 'npx -y @modelcontextprotocol/server-filesystem .' : 'https://example.com/mcp'} onChange={ev => setTarget(ev.target.value)} />
      </Field>
      {transport !== 'stdio' && (
        <Field label="Environment variable that holds the token (optional)" err={e.token} hint="Only the variable name is saved, as Authorization: Bearer ${NAME}. The token itself never goes into the file.">
          <input className={`input zs-mono ${e.token ? 'bad' : ''}`} value={token} maxLength={64} placeholder="DOCS_TOKEN" spellCheck={false} autoComplete="off" onChange={ev => setToken(ev.target.value)} />
        </Field>
      )}
      <Field label="Tools" hint="On demand: zot searches the tools when it needs them. Always listed: every tool is sent with each request. Hidden: connected, but no tool can be called.">
        <Select value={exposure} onChange={setExposure} options={EXPOSURE_OPTS} label="Tool exposure" />
      </Field>
      <Err>{e.form}</Err>
    </Dialog>
  );
}

function EditorDialog({ d, onClose }) {
  const { say, flash, setGuard, forceClose } = useS();
  const f = d.file;
  const st = useLoad(() => api('cfg:readText', { path: f.path, cwd: d.cwd }));
  const [text, setText] = useState(null);
  const [base, setBase] = useState('');
  const [mtime, setMtime] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState(false);
  const [conflict, setConflict] = useState(false);
  const lock = useRef(false);
  const alive = useAlive();
  // A text box always works with plain line feeds. A file that uses Windows line endings gets them back when it is saved,
  // so opening and saving never rewrites every line of somebody's file.
  const eol = useRef('\n');
  useEffect(() => {
    if (st.data && text === null) {
      const raw = st.data.text || '';
      eol.current = /\r\n/.test(raw) ? '\r\n' : '\n';
      const t = raw.replace(/\r\n/g, '\n');
      setText(t); setBase(t); setMtime(st.data.mtime || null);
    }
  }, [st.data, text]);
  const dirty = text !== null && text !== base;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  // Esc, a click outside, the close button and leaving the section all ask first while there is unsaved text.
  useEffect(() => {
    setGuard(() => { if (!dirtyRef.current) return true; setAsk(true); return false; });
    return () => setGuard(null);
  }, [setGuard]);
  const save = async (overwrite) => {
    if (lock.current || text === null) return;
    if (!dirty && f.exists) { forceClose(); return; }
    lock.current = true; setBusy(true); setErr('');
    const payload = { path: f.path, cwd: d.cwd, text: eol.current === '\r\n' ? text.replace(/\n/g, '\r\n') : text };
    // The time stamp from when the file was opened (null = it did not exist): the backend refuses to overwrite a newer file.
    if (overwrite !== true) payload.baseMtime = mtime;
    const r = await api('cfg:writeText', payload);
    if (r && r.ok) { flash(); say('AGENTS.md saved'); if (d.onDone) d.onDone(); }
    if (!alive.current) return;
    lock.current = false; setBusy(false);
    if (r && r.ok) forceClose(); else { setConflict(!!(r && r.conflict)); setErr((r && r.error) || 'The file could not be saved.'); }
  };
  const scope = f.scope === 'global' ? 'Global' : f.scope === 'project' ? 'Project' : 'Parent folder';
  return (
    <Dialog title={`${scope} AGENTS.md`} sub={f.path} onClose={onClose} onSubmit={() => save(false)} width={760}
      actions={ask ? (
        <><span className="zs-hint">You have unsaved changes.</span><div className="grow" /><button type="button" className="btn sm" onClick={() => setAsk(false)}>Keep editing</button><button type="button" className="btn sm danger" onClick={forceClose}>Discard changes</button><Busy on={busy} type="submit" className="btn sm primary">Save</Busy></>
      ) : (
        <><span className="zs-hint">{text === null ? '' : `${fmtBytes(new Blob([text]).size)}${dirty ? ', not saved yet' : ''}`}</span><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Close</button><Busy on={busy} type="submit" className="btn sm primary" disabled={text === null || (!dirty && f.exists)}>{f.exists ? 'Save' : 'Create file'}</Busy></>
      )}>
      {text === null
        ? <Loaded st={st} label="Opening the file…" lines={6}>{() => null}</Loaded>
        : <textarea className="input zs-editor" autoFocus value={text} spellCheck={false} aria-label="AGENTS.md text" placeholder={'# Rules\n\n- Describe the result you want and how it is checked.'}
            onChange={e => { setText(e.target.value); if (err) { setErr(''); setConflict(false); } }} />}
      {f.readOnly && !err && <span className="zs-hint">This file is marked read-only on disk. Saving will fail until that is changed in the file's properties.</span>}
      <Err>{err}</Err>
      {conflict && <div className="zs-toolbar"><span className="zs-hint">Your text is still here. Nothing was overwritten.</span><div className="grow" /><Busy on={busy} className="btn sm danger" onClick={() => save(true)}>Replace the file with my text</Busy></div>}
    </Dialog>
  );
}

/* ================================================================== 1. accounts */
function ProviderCard({ p, hue, sub, status, ok, meta, children }) {
  const hit = useHit(`${p.name} ${p.id} ${sub || ''} ${p.env || ''} ${p.note || ''}`);
  if (!hit) return null;
  return (
    <div className={`zs-prov zs-hit ${ok ? 'in' : ''}`}>
      <div className="zs-prov-h"><Logo name={p.name} hue={hue} /><div className="zs-prov-n"><b title={p.name}>{p.name}</b><span title={sub}>{sub}</span></div></div>
      <div className="zs-prov-st"><span className={`zs-dot ${ok ? 'ok' : ''}`} /><span title={status}>{status}</span></div>
      {meta && <div className="zs-prov-meta">{meta}</div>}
      <div className="zs-prov-a">{children}</div>
    </div>
  );
}

function AccountsSection() {
  const { say, open } = useS();
  const prov = useLoad(() => api('cfg:providers'));
  const gh = useLoad(() => api('gh:status'));
  const [pend, run] = usePending();
  const [wait, setWait] = useState(null); // { kind: 'zot' | 'gh', id, name, until }
  const [moreOpen, setMoreOpen] = useState(false);
  const [mq, setMq] = useState('');
  const { q } = useContext(FilterCtx);
  const provReload = prov.reload;
  const ghReload = gh.reload;

  // While a sign-in is running in the terminal: react to the backend event and also look again every 3 seconds.
  useEffect(() => {
    if (!wait) return undefined;
    let stopped = false;
    let checking = false;
    const check = async () => {
      if (stopped || checking) return;
      checking = true;
      try {
        if (wait.kind === 'gh') {
          const r = await ghReload(true);
          if (!stopped && r && r.ok && r.loggedIn) { setWait(null); say(`Signed in to GitHub${r.user ? ` as ${r.user}` : ''}`); }
        } else {
          const r = await provReload(true);
          const now = r && r.ok && Array.isArray(r.providers) ? r.providers.find(x => x.kind === 'subscription' && x.id === wait.id) : null;
          if (!stopped && now && now.connected) { setWait(null); say(`Signed in to ${wait.name}`); }
        }
      } finally { checking = false; }
    };
    const off = wait.kind === 'zot' ? on('cfg:authChanged', check) : null;
    const iv = setInterval(() => {
      if (Date.now() > wait.until) { setWait(null); say('Stopped waiting for the sign-in. Start it again when you are ready.'); return; }
      check();
    }, 3000);
    return () => { stopped = true; clearInterval(iv); if (typeof off === 'function') { try { off(); } catch { /* already gone */ } } };
  }, [wait, provReload, ghReload, say]);

  const signIn = (p) => run(`in:${p.id}`, async () => {
    const r = await api('cfg:login', { provider: p.id });
    if (!r || r.ok === false) { say((r && r.error) || 'The sign-in could not be started.'); return; }
    setWait({ kind: 'zot', id: p.id, name: p.name, until: Date.now() + 10 * 60 * 1000 });
  });
  const cancelWait = () => { if (wait && wait.kind === 'zot') api('cfg:loginCancel'); setWait(null); };
  const ghSignIn = () => run('in:gh', async () => {
    const r = await api('gh:login');
    if (!r || r.ok === false) { say((r && r.error) || 'The GitHub sign-in could not be started.'); return; }
    setWait({ kind: 'gh', id: 'gh', name: 'GitHub', until: Date.now() + 10 * 60 * 1000 });
  });
  const signOut = (p, kind, label, body) => open({
    type: 'confirm', title: `${label}: ${p.name}?`, label, danger: true, body,
    onYes: async () => {
      const r = await api('cfg:signOut', { provider: p.id, kind });
      if (r && r.ok) {
        say(r.envStill ? `Removed from the auth file. ${p.name} still works through ${r.envStill}.` : kind === 'subscription' ? `Signed out of ${p.name}` : `${p.name} removed`);
        provReload(true);
      }
      return r;
    },
  });
  const addKey = (p, replace, authFile) => open({ type: 'apikey', p, replace, authFile, onDone: () => provReload(true) });
  const steps = (p) => open({ type: 'steps', p, onCheck: () => provReload(true) });
  const waitLine = (id) => (wait && wait.id === id ? (
    <div className="zs-waitline"><I i={LoaderCircle} s={13} className="spin" /><span>Waiting for the sign-in in the terminal window…</span><button type="button" className="btn sm ghost" onClick={cancelWait}>Cancel</button></div>
  ) : null);

  const ghCard = (
    <Group title="GitHub for Git features" sub="Used for pushing, pull requests and checks. Separate from GitHub Copilot.">
      <Loaded st={gh} label="Checking the GitHub CLI…" lines={2}>
        {(g) => (
          <Hit find="github gh cli account git sign in" className="zs-card">
            <div className="zs-item">
              <span className="zs-item-ic"><I i={Github} s={15} /></span>
              <div className="zs-item-m">
                <div className="zs-item-n"><b title={g.user || 'GitHub'}>{g.loggedIn ? g.user || 'GitHub account' : 'GitHub'}</b>
                  {!g.installed ? <span className="zs-badge warn">GitHub CLI not installed</span> : g.loggedIn ? <span className="zs-badge ok">Signed in with gh</span> : <span className="zs-badge">Not signed in</span>}</div>
                <span className="zs-item-d">{!g.installed ? (g.hint || 'Install the GitHub CLI (gh) from cli.github.com, then come back here.') : g.loggedIn ? 'To use another account, run gh auth logout in a terminal and sign in again.' : 'Without it you can still commit locally, but not push or open pull requests.'}</span>
                {waitLine('gh')}
              </div>
              <div className="zs-item-a">
                {g.installed && !g.loggedIn && !(wait && wait.id === 'gh') && <Busy on={!!pend['in:gh']} disabled={!!wait} className="btn sm primary" onClick={ghSignIn}>Sign in</Busy>}
                <button type="button" className="ibtn sm" aria-label="Check GitHub again" title="Check again" onClick={() => ghReload(false)}><I i={RefreshCw} s={14} /></button>
              </div>
            </div>
          </Hit>
        )}
      </Loaded>
    </Group>
  );

  return (
    <>
      <Loaded st={prov} label="Reading your sign-ins…" lines={6}>
        {(data) => {
          const list = data.providers || [];
          const subs = list.filter(p => p.kind === 'subscription');
          const keys = list.filter(p => p.kind === 'key');
          const mainKeys = keys.filter(p => MAIN_KEYS.includes(p.id) || p.connected).sort((a, b) => (MAIN_KEYS.indexOf(a.id) + 99 * (MAIN_KEYS.indexOf(a.id) < 0)) - (MAIN_KEYS.indexOf(b.id) + 99 * (MAIN_KEYS.indexOf(b.id) < 0)));
          const term = low(clean(mq));
          const moreKeys = keys.filter(p => !mainKeys.includes(p));
          const moreShown = moreKeys.filter(p => (!term || low(`${p.name} ${p.id} ${p.env}`).includes(term)) && (!q || low(`${p.name} ${p.id} ${p.env} more providers api key`).includes(q)));
          const showMore = moreOpen || !!q;
          const count = new Set(list.filter(p => p.connected).map(p => `${p.kind}:${p.id}`)).size;
          const keyCard = (p) => {
            const via = p.via;
            const status = via === 'key' ? 'Key saved in your auth file' : via === 'command' ? 'Key comes from a command in your auth file' : via === 'env' ? p.note || 'Set through an environment variable' : 'No key';
            return (
              <ProviderCard key={`${p.kind}:${p.id}`} p={p} sub={p.kind === 'custom' ? `Custom, ${p.api || 'openai'} format` : 'API key, pay per use'} status={status} ok={p.connected}
                meta={<span className="zs-mono zs-ell" title={p.kind === 'custom' ? p.baseUrl : (p.envs || []).join(' or ')}>{p.kind === 'custom' ? (p.baseUrl || p.env) : (p.envs || [p.env]).join(' or ')}</span>}>
                {p.noAuth ? <span className="zs-hint">This endpoint is set to work without a key.</span> : (via === 'key' || via === 'command') ? (
                  <>
                    <button type="button" className="btn sm" onClick={() => signOut(p, p.kind === 'custom' ? undefined : 'key', 'Remove key', 'The key is removed from your auth file. Chats that use this provider stop working until you add a key again.')}>Remove key</button>
                    <button type="button" className="btn sm ghost" onClick={() => addKey(p, true, data.authFile)}>Replace key</button>
                  </>
                ) : <button type="button" className="btn sm" onClick={() => addKey(p, false, data.authFile)}><I i={KeyRound} s={13} /> {via === 'env' ? 'Save a key in zot' : 'Add key'}</button>}
              </ProviderCard>
            );
          };
          const custom = list.filter(p => p.kind === 'custom');
          return (
            <>
              {data.authInvalid && <Fail warn title="Your auth file cannot be read" error={data.authError} onRetry={() => provReload(false)} />}
              <Note icon={ShieldCheck}><b>{count} connected.</b> Sign-ins and keys live in your own auth file on this computer (<span className="zs-mono">{data.authFile}</span>), never in a project. Studio only checks which entries exist and never reads their values.</Note>
              <Group title="Subscriptions" sub="Use the plan you already pay for. No API key needed.">
                <Note icon={Terminal}>Sign in opens a small terminal window where zot completes the sign-in in your browser. This window updates by itself when it is done.</Note>
                <div className="zs-provs">
                  {subs.map(p => {
                    const info = SUB_INFO[p.id] || {};
                    const waiting = wait && wait.id === p.id;
                    return (
                      <ProviderCard key={p.id} p={p} hue={info.hue} sub={`${info.vendor || p.id} · ${info.plan || 'Subscription'}`} status={p.connected ? 'Signed in' : waiting ? 'Sign-in in progress' : 'Not signed in'} ok={p.connected}
                        meta={waiting ? waitLine(p.id) : <span>{p.note}</span>}>
                        {p.connected
                          ? <button type="button" className="btn sm" onClick={() => signOut(p, 'subscription', 'Sign out', `Chats that use ${p.name} through your subscription stop working until you sign in again. Your chats stay on this computer.`)}>Sign out</button>
                          : !waiting && <Busy on={!!pend[`in:${p.id}`]} disabled={!!wait} title={wait ? 'Finish or cancel the other sign-in first' : undefined} className="btn sm primary" onClick={() => signIn(p)}>Sign in</Busy>}
                      </ProviderCard>
                    );
                  })}
                </div>
              </Group>
              {ghCard}
              <Group title="API keys" sub="Pay per use with a key from the provider.">
                <div className="zs-provs">{mainKeys.map(keyCard)}</div>
              </Group>
              {moreKeys.length > 0 && (
                <Group>
                  <Hit find={`more providers api key ${moreKeys.map(p => `${p.name} ${p.env}`).join(' ')}`} className="zs-card">
                    <div className="zs-item">
                      <div className="zs-item-m"><div className="zs-item-n"><b>More providers</b><span className="zs-badge">{moreKeys.length}</span></div><span className="zs-item-d one">{moreKeys.slice(0, 5).map(p => p.name).join(', ')} and others.</span></div>
                      <div className="zs-item-a"><button type="button" className="btn sm ghost" aria-expanded={showMore} onClick={() => setMoreOpen(v => !v)}>{showMore ? 'Hide' : 'Show'} <I i={showMore ? ChevronDown : ChevronRight} s={13} /></button></div>
                    </div>
                    {showMore && (
                      <div className="zs-sub">
                        <label className="search-in"><I i={Search} s={14} /><input value={mq} maxLength={60} placeholder="Search providers" aria-label="Search more providers" onChange={e => setMq(e.target.value)} /></label>
                        <div className="zs-card zs-scrollbox">
                          {moreShown.length === 0 ? <Empty icon={Search} title="No provider matches">Try a shorter name.</Empty> : moreShown.map(p => (
                            <div className="zs-item" key={p.id}>
                              <div className="zs-item-m"><div className="zs-item-n"><b title={p.name}>{p.name}</b></div><span className="zs-item-d one zs-mono" title={(p.envs || []).join(' or ')}>{(p.envs || [p.env]).join(' or ')}</span></div>
                              <div className="zs-item-a"><button type="button" className="btn sm" onClick={() => addKey(p, false, data.authFile)}><I i={KeyRound} s={13} /> Add key</button></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </Hit>
                </Group>
              )}
              <Group title="Local servers" sub="Models that run on your own computer. They are set up in zot, not with a form here.">
                <div className="zs-provs">
                  {list.filter(p => p.kind === 'local').map(p => (
                    <ProviderCard key={p.id} p={p} sub="Local server" ok={p.connected} status={!p.needsLogin ? 'Needs no sign-in' : p.connected ? (p.via === 'env' ? `Set through ${p.env}` : 'Server registered in zot') : 'No server registered'} meta={<span>{p.note}</span>}>
                      <button type="button" className="btn sm" onClick={() => steps(p)}><I i={Server} s={13} /> Setup steps</button>
                      {p.connected && p.via !== 'env' && <button type="button" className="btn sm ghost" onClick={() => signOut(p, undefined, 'Forget server', 'zot forgets the saved server address and key. The server itself keeps running.')}>Forget server</button>}
                    </ProviderCard>
                  ))}
                </div>
              </Group>
              <Group title="Cloud platforms" sub="Set up through environment variables of your cloud account.">
                <div className="zs-provs">
                  {list.filter(p => p.kind === 'cloud').map(p => (
                    <ProviderCard key={p.id} p={p} sub="Cloud account" ok={p.connected} status={p.connected ? 'Variables found' : 'Not set up on this computer'} meta={<span>{p.note}</span>}>
                      <button type="button" className="btn sm" onClick={() => steps(p)}><I i={Cloud} s={13} /> Setup steps</button>
                    </ProviderCard>
                  ))}
                </div>
              </Group>
              <Group title="Custom providers" sub="Company gateways and other compatible endpoints from your models.json.">
                {custom.length > 0 ? <div className="zs-provs">{custom.map(keyCard)}</div> : (
                  <Hit find="custom provider models.json gateway base url" className="zs-card">
                    <Empty icon={Terminal} title="No custom provider">
                      <span>Custom providers are described in <span className="zs-mono">models.json</span> in your zot folder (a name, a base URL and the API format). Once one is there, it shows up here and you can add its key.</span>
                      <button type="button" className="btn sm" onClick={async () => { const r = await api('cfg:openFolder', { which: 'zotHome' }); if (r && r.ok === false) say(r.error || 'The folder could not be opened.'); }}><I i={FolderOpen} s={13} /> Open the zot folder</button>
                    </Empty>
                  </Hit>
                )}
              </Group>
            </>
          );
        }}
      </Loaded>
      {!prov.data && ghCard}
    </>
  );
}

/* ================================================================== 2. models */
function ModelsSection() {
  const { open, say } = useS();
  const cfg = useZotConfig();
  const models = useLoad(() => api('cfg:models'));
  const prov = useLoad(() => api('cfg:providers'));
  const [pend, run] = usePending();
  const c = cfg.v;
  const provList = (prov.data && prov.data.providers) || [];
  const names = useMemo(() => { const m = {}; for (const p of provList) if (!m[p.id] || p.kind === 'subscription') m[p.id] = p.name; return m; }, [provList]);
  const connected = useMemo(() => [...new Set(provList.filter(p => p.connected || (p.kind === 'local' && !p.needsLogin)).map(p => p.id))], [provList]);
  const alive = useAlive();
  const refresh = () => run('refresh', async () => {
    const fresh = await api('cfg:models', { refresh: true });
    if (!alive.current) return;
    if (fresh && fresh.ok) { models.setData(fresh); say(`${fresh.models.length} models found`); } else if (models.data) say((fresh && fresh.error) || 'The model list could not be refreshed.'); else await models.reload(false);
  });
  const pick = () => open({
    type: 'modelPick', models: models.data.models, names, connected, current: { provider: c.provider, model: c.model },
    onPick: async (m) => { const r = await cfg.save({ provider: m.provider, model: m.id }); if (r && r.ok) say(`Default model: ${m.name}`); return r; },
  });
  return (
    <>
      <Group title="Defaults for new chats">
        <Loaded st={cfg.st} label="Reading zot's settings…" lines={3}>
          {() => {
            const cur = models.data ? models.data.models.find(m => m.provider === c.provider && m.id === c.model) : null;
            const blocked = c.disabled_providers.includes(c.provider);
            return (
              <div className="zs-card">
                <Row icon={Cpu} label="Default model" find="default model provider"
                  sub={c.model ? <><span className="zs-mono">{c.provider} / {c.model}</span>{cur && cur.context_window ? `, ${ctxLabel(cur.context_window)}` : ''}{models.data && !cur ? '. Not in the current model list.' : ''}</> : `No model saved yet. zot uses the default of ${names[c.provider] || c.provider}.`}>
                  <span className="zs-inline"><b className="zs-ell" style={{ maxWidth: 190 }} title={cur ? cur.name : c.model}>{cur ? cur.name : c.model || 'Provider default'}</b></span>
                  <button type="button" className="btn sm" disabled={!models.data || cfg.busy('provider')} title={!models.data ? 'The model list is not loaded' : undefined} onClick={pick}>Change</button>
                </Row>
                {blocked && <Row icon={TriangleAlert} label="The default provider is disabled below" sub="zot refuses to use a disabled provider. Pick another default model or enable the provider again." find="disabled provider" />}
                <Row icon={Gauge} label="Reasoning effort" sub="How hard the model thinks is chosen per chat, next to the model name in the message box. There is no global default to set here." find="default effort reasoning thinking" />
              </div>
            );
          }}
        </Loaded>
      </Group>
      <Group title="Available models" sub="What zot can use with your current sign-ins."
        actions={<Busy on={!!pend.refresh} className="btn sm" icon={RefreshCw} onClick={refresh}>Refresh</Busy>}>
        <Loaded st={models} label="Asking zot for its models…" lines={3}>
          {(d) => {
            const by = {};
            for (const m of d.models) by[m.provider] = (by[m.provider] || 0) + 1;
            const ids = Object.keys(by).sort((a, b) => (Number(connected.includes(b)) - Number(connected.includes(a))) || a.localeCompare(b));
            return (
              <Hit find={`available models ${ids.join(' ')}`} className="zs-card">
                {ids.length === 0 ? <Empty icon={Cpu} title="No models available">Sign in or add a key under Accounts, then refresh.</Empty> : ids.map(id => (
                  <div className="zs-item" key={id}>
                    <span className={`zs-dot ${connected.includes(id) ? 'ok' : ''}`} />
                    <div className="zs-item-m"><div className="zs-item-n"><b title={names[id] || id}>{names[id] || id}</b><span className="zs-badge">{by[id]} model{by[id] === 1 ? '' : 's'}</span></div><span className="zs-item-d one zs-mono">{id}</span></div>
                  </div>
                ))}
              </Hit>
            );
          }}
        </Loaded>
      </Group>
      {cfg.st.data && (
        <>
          <Group title="Behaviour">
            <div className="zs-card">
              <SwRow label="Show reasoning in the zot terminal" sub="Shows a short trail of the model's thinking in zot's own terminal window. It does not change how hard the model thinks. Chats in Studio always ask zot for the reasoning trail." find="show reasoning"
                on={c.show_reasoning} disabled={cfg.busy('show_reasoning')} onChange={v => cfg.save({ show_reasoning: v })} />
              <Row label="Auto-compact threshold" sub="When a long chat fills this share of the model's context, zot condenses the older part so the chat can go on. zot applies this in its interactive sessions." find="auto-compact threshold context 70 80 85 90 off">
                <Seg value={String(c.auto_compact_threshold)} disabled={cfg.busy('auto_compact_threshold')} onChange={v => cfg.save({ auto_compact_threshold: Number(v) })} label="Auto-compact threshold"
                  options={[{ v: '0', l: 'Off' }, { v: '70', l: '70%' }, { v: '80', l: '80%' }, { v: '85', l: '85%' }, { v: '90', l: '90%' }]} />
              </Row>
              <SwRow label="Hide speculative models" sub="Leaves models zot only guesses at out of the model lists. A model you already selected keeps working." find="hide speculative models"
                on={c.hide_speculative_models} disabled={cfg.busy('hide_speculative_models')} onChange={v => { cfg.save({ hide_speculative_models: v }).then(r => { if (r && r.ok) api('cfg:models', { refresh: true }).then(f => { if (alive.current && f && f.ok) models.setData(f); }); }); }} />
            </div>
          </Group>
          <Group title="Disabled providers" sub="A disabled provider is blocked completely: zot never contacts it, even when you are signed in. Applies to new chats.">
            <Hit find={`disabled providers hide block ${c.disabled_providers.join(' ')}`} className="zs-card pad">
              <div className="zs-list">
                {c.disabled_providers.length === 0 ? <span className="zs-hint">No provider is disabled.</span> : (
                  <div className="zs-list-items">
                    {c.disabled_providers.map(id => (
                      <span key={id} className="zs-pill mono" title={names[id] || id}><span>{id}</span>
                        <button type="button" disabled={cfg.busy('disabled_providers')} aria-label={`Enable ${id} again`} onClick={() => cfg.save({ disabled_providers: c.disabled_providers.filter(x => x !== id) })}><I i={X} s={12} w={2.2} /></button></span>
                    ))}
                  </div>
                )}
                <div className="zs-inrow">
                  <Select value="" label="Disable a provider" disabled={cfg.busy('disabled_providers') || !prov.data}
                    onChange={v => { if (v) cfg.save({ disabled_providers: [...c.disabled_providers, v] }); }}
                    options={[{ v: '', l: prov.data ? 'Disable a provider…' : 'Loading providers…' }, ...Object.keys(names).filter(id => !c.disabled_providers.includes(id)).sort((a, b) => names[a].localeCompare(names[b])).map(id => ({ v: id, l: `${names[id]} (${id})` }))]} />
                </div>
              </div>
            </Hit>
          </Group>
        </>
      )}
    </>
  );
}

/* ================================================================== 3. skills */
function SkillsSection() {
  const { open, say, flash, cwd } = useS();
  const st = useLoad(() => api('cfg:skills', { cwd }));
  const [pend, run] = usePending();
  const [sq, setSq] = useState('');
  const [scope, setScope] = useState('all');
  const toggle = (k, v) => run(k.path, async () => {
    const r = await api('cfg:setSkillEnabled', { path: k.path, enabled: v, cwd });
    if (r && r.ok) { flash(); await st.reload(true); } else say((r && r.error) || 'The skill could not be changed.');
  });
  return (
    <>
      <Note icon={Sparkles}>A skill is a short instruction set for one kind of job. zot only sees each skill's one-line description until it needs the full text, so having many skills costs almost nothing. Changes apply to new chats.</Note>
      <Loaded st={st} label="Looking for skills…" lines={5}>
        {(d) => {
          const all = d.skills || [];
          const term = low(clean(sq));
          const list = all.filter(k => (scope === 'all' || k.scope === scope) && (!term || low(`${k.name} ${k.description}`).includes(term)));
          const onCount = all.filter(k => k.enabled && !k.shadowedBy).length;
          return (
            <>
              {d.configError && <Fail warn title="zot's settings file cannot be read" error={d.configError} onRetry={() => st.reload(false)} />}
              {d.truncated && <Note warn icon={TriangleAlert}>There are more skill files than Studio lists (2000 at most). The rest is still used by zot.</Note>}
              <Group title="Installed skills" sub={`${onCount} in use, ${all.length} found`}>
                <Hit find={`installed skills add skill ${all.map(k => `${k.name} ${k.description}`).join(' ')}`} className="zs-toolbar">
                  <label className="search-in"><I i={Search} s={14} /><input value={sq} maxLength={60} placeholder="Search skills" aria-label="Search skills" onChange={e => setSq(e.target.value)} /></label>
                  <Seg value={scope} onChange={setScope} label="Filter by scope" options={[{ v: 'all', l: 'All' }, { v: 'global', l: 'Global' }, { v: 'project', l: 'Project' }]} />
                  <button type="button" className="ibtn sm" aria-label="Refresh the list" title="Refresh" onClick={() => st.reload(true)}><I i={RefreshCw} s={14} /></button>
                  <button type="button" className="btn sm primary" onClick={() => open({ type: 'skillAdd', globalDir: d.globalDir, projectDir: d.projectDir, onDone: () => st.reload(true) })}><I i={Plus} s={13} /> Add skill</button>
                </Hit>
                <Hit find={`skills ${all.map(k => k.name).join(' ')}`} className="zs-card">
                  {all.length === 0 ? <Empty icon={Sparkles} title="No skills found">Use Add skill to see where skill folders go.</Empty>
                    : list.length === 0 ? <Empty icon={Search} title="No skills match"><button type="button" className="link" onClick={() => { setSq(''); setScope('all'); }}>Clear the filter</button></Empty>
                      : list.map(k => (
                        <div key={k.path} className={`zs-item ${k.enabled && !k.shadowedBy ? '' : 'off'}`}>
                          <span className="zs-item-ic"><I i={Sparkles} s={14} /></span>
                          <div className="zs-item-m">
                            <div className="zs-item-n"><b title={k.name}>{k.name}</b>
                              <span className={`zs-badge ${k.scope === 'project' ? 'accent' : ''}`}>{k.scope === 'project' ? 'Project' : 'Global'}</span>
                              {k.flavour !== 'zot' && <span className="zs-badge info">{k.flavour === 'claude' ? 'Claude folder' : 'Agents folder'}</span>}
                              {k.shadowedBy && <span className="zs-badge warn" title={`Another skill with this name wins: ${k.shadowedBy}`}>Overridden</span>}
                              {!k.modelInvocation && <span className="zs-badge" title="Only used when you call it yourself">Manual</span>}
                              {!k.valid && <span className="zs-badge bad">No description</span>}</div>
                            <span className="zs-item-d" title={k.description || k.path}>{k.description || k.path}</span>
                          </div>
                          <div className="zs-item-a">
                            <Sw on={k.enabled} disabled={!!pend[k.path]} onChange={v => toggle(k, v)} label={`Enable ${k.name}`} />
                            <button type="button" className="ibtn sm" aria-label={`Details for ${k.name}`} title="Details" onClick={() => open({ type: 'skillView', skill: k, cwd })}><I i={ChevronRight} s={15} /></button>
                          </div>
                        </div>
                      ))}
                </Hit>
              </Group>
            </>
          );
        }}
      </Loaded>
    </>
  );
}

/* ================================================================== 4. mcp */
function McpSection() {
  const { open, say, flash, cwd } = useS();
  const st = useLoad(() => api('cfg:mcp', { cwd }));
  const [pend, run] = usePending();
  const [exp, setExp] = useState(null);
  const change = (m, patch) => run(m.name, async () => {
    const r = await api('cfg:mcpSet', { scope: m.editScope || m.scope, cwd, name: m.name, ...patch });
    if (r && r.ok) { flash(); await st.reload(true); } else say((r && r.error) || 'The server could not be changed.');
  });
  const remove = (m, scope, what) => open({
    type: 'confirm', title: `${what}: ${m.name}?`, label: what, danger: true,
    body: scope === 'project' && m.override === 'partial' ? 'The project stops overriding this server and uses your own setting again.' : `The entry is removed from ${scope === 'project' ? 'the project file' : 'your file'}. zot loses the tools of this server in new chats.`,
    onYes: async () => { const r = await api('cfg:mcpRemove', { scope, cwd, name: m.name }); if (r && r.ok) { say(`${m.name} removed`); st.reload(true); } return r; },
  });
  return (
    <>
      <Note icon={Plug}>MCP servers give zot extra tools, for example a browser or your issue tracker. They are <b>not</b> limited to the project folder, so add only servers you trust. Servers connect when a chat starts, so Studio cannot show whether one is running right now.</Note>
      <Loaded st={st} label="Reading the MCP files…" lines={4}>
        {(d) => (
          <>
            {(d.invalidFiles || []).map(f => <Fail key={f.file} warn title="This MCP file cannot be read, so it was left untouched" error={<><span className="zs-mono">{f.file}</span><br />{f.error}</>} onRetry={() => st.reload(false)} />)}
            <Group title="Servers" sub={`${d.servers.filter(m => m.enabled).length} on, ${d.servers.length} configured`}
              actions={<button type="button" className="btn sm primary" onClick={() => open({ type: 'mcpAdd', cwd, names: d.servers.map(m => m.name), onDone: () => st.reload(true) })}><I i={Plus} s={13} /> Add server</button>}>
              <Hit find={`servers add server mcp ${d.servers.map(m => `${m.name} ${m.transport}`).join(' ')}`} className="zs-card">
                {d.servers.length === 0 ? <Empty icon={Plug} title="No MCP servers">Add one to give zot more tools.</Empty> : d.servers.map(m => {
                  const target = m.transport === 'stdio' ? [m.command, ...m.args].join(' ') : m.url;
                  const isOpen = exp === m.name;
                  const busy = !!pend[m.name];
                  return (
                    <React.Fragment key={m.name}>
                      <div className={`zs-item ${m.enabled && !m.problem ? '' : 'off'}`}>
                        <span className="zs-item-ic"><I i={m.transport === 'stdio' ? Terminal : Cloud} s={14} /></span>
                        <div className="zs-item-m">
                          <div className="zs-item-n"><b title={m.name}>{m.name}</b><span className="zs-badge">{m.transport}</span>
                            <span className={`zs-badge ${m.scope === 'project' ? 'accent' : ''}`}>{m.scope === 'project' ? 'Project' : 'Mine'}</span>
                            {m.override === 'partial' && <span className="zs-badge info" title="The project changes on/off or the tool setting of your server">Adjusted by project</span>}
                            {m.override === 'replace' && <span className="zs-badge info" title="The project defines its own server with this name">Replaces mine</span>}
                            {m.problem && <span className="zs-badge bad">Problem</span>}</div>
                          <span className={`zs-item-d one ${m.problem ? 'bad' : 'zs-mono'}`} title={m.problem || target}>{m.problem || target || 'No command or URL'}</span>
                        </div>
                        <div className="zs-item-a">
                          <Select value={m.exposure} disabled={busy} onChange={v => change(m, { exposure: v })} options={EXPOSURE_OPTS} label={`Tools of ${m.name}`} />
                          <Sw on={m.enabled} disabled={busy} onChange={v => change(m, { enabled: v })} label={`Enable ${m.name}`} />
                          <button type="button" className="ibtn sm" aria-expanded={isOpen} aria-label={`Details of ${m.name}`} title="Details" onClick={() => setExp(isOpen ? null : m.name)}><I i={isOpen ? ChevronDown : ChevronRight} s={15} /></button>
                          <button type="button" className="ibtn sm danger" aria-label={`Remove ${m.name}`} title="Remove" onClick={() => remove(m, m.scope, 'Remove server')}><I i={Trash2} s={14} /></button>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="zs-sub">
                          <dl className="zs-kv">
                            <dt>Defined in</dt><dd className="zs-mono">{m.file}</dd>
                            {m.overrideFile && <><dt>Project file</dt><dd className="zs-mono">{m.overrideFile}</dd></>}
                            <dt>{m.transport === 'stdio' ? 'Command' : 'URL'}</dt><dd className="zs-mono">{target || 'none'}</dd>
                            {m.envNames.length > 0 && <><dt>Variables</dt><dd className="zs-mono">{m.envNames.join(', ')} (values are not shown)</dd></>}
                            {m.headerNames.length > 0 && <><dt>Headers</dt><dd className="zs-mono">{m.headerNames.join(', ')} (values are not shown)</dd></>}
                            {m.oauth && <><dt>Sign-in</dt><dd>Uses OAuth. Sign in from zot's terminal with /mcp.</dd></>}
                          </dl>
                          <div className="zs-toolbar">
                            <button type="button" className="btn sm ghost" onClick={() => copyText(m.file, 'Path copied')}><I i={Copy} s={13} /> Copy file path</button>
                            {m.override === 'partial' && <button type="button" className="btn sm ghost" onClick={() => remove(m, 'project', 'Remove project setting')}>Remove the project setting</button>}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </Hit>
            </Group>
          </>
        )}
      </Loaded>
    </>
  );
}

/* ================================================================== 5. tools */
function ToolRow({ t, blocked, disabled, note, onChange }) {
  const hit = useHit(`${t.id} ${t.desc} tool allow block`);
  if (!hit) return null;
  return (
    <div className="zs-perm zs-hit">
      <div className="zs-perm-t"><code>{t.id}{note && <span className="zs-badge warn" style={{ marginLeft: 8 }}>{note}</span>}</code><span title={t.desc}>{t.desc}</span></div>
      <Seg cls="xs" value={blocked ? 'block' : 'allow'} disabled={disabled} onChange={v => onChange(v === 'block')} label={`Permission for ${t.id}`} options={[{ v: 'allow', l: 'Allow', c: 'allow' }, { v: 'block', l: 'Block', c: 'block' }]} />
    </div>
  );
}

function ToolsSection() {
  const cfg = useZotConfig();
  const stu = useStudio();
  const c = cfg.v; const s = stu.v;
  return (
    <>
      <Note icon={Info}>There is no "ask first" here: Studio runs zot without a terminal, so nobody could answer the question. A tool is either allowed or blocked.</Note>
      <Group title="Built-in tools" sub="Blocked tools are left out when Studio starts a chat.">
        <Loaded st={stu.st} label="Reading Studio's settings…" lines={5}>
          {() => {
            const blocked = s['tools.blocked'];
            const usable = TOOLS.filter(t => t.id !== 'powershell' || (c && c.powershell_enabled));
            const none = usable.every(t => blocked.includes(t.id));
            return (
              <>
                <div className="zs-card">
                  {TOOLS.map(t => (
                    <ToolRow key={t.id} t={t} blocked={blocked.includes(t.id)} disabled={stu.busy('tools.blocked')}
                      note={t.id === 'powershell' && c ? (!c.powershell_enabled ? 'Turned off below' : c.jail_by_default ? 'Refused while jailed' : '') : ''}
                      onChange={b => stu.save({ 'tools.blocked': b ? [...blocked.filter(x => x !== t.id), t.id] : blocked.filter(x => x !== t.id) })} />
                  ))}
                </div>
                {none && <Note warn icon={TriangleAlert}>Every tool is blocked. zot can only talk: it cannot read or change any file.</Note>}
              </>
            );
          }}
        </Loaded>
      </Group>
      <Group title="Limits">
        <Loaded st={cfg.st} label="Reading zot's settings…" lines={4}>
          {() => (
            <div className="zs-card">
              <SwRow icon={Lock} label="Keep zot inside the project folder" sub="zot may only read and change files inside the open project, and obvious escape commands are refused. A guard against accidents, not a hard security wall. MCP servers are not limited by it." find="jail sandbox project folder"
                on={c.jail_by_default} disabled={cfg.busy('jail_by_default')} onChange={v => cfg.save({ jail_by_default: v })} />
              <SwRow icon={Terminal} label="PowerShell tool" sub="Adds native PowerShell next to the standard command tool on Windows. zot refuses to run it while it is kept inside the project folder." find="powershell windows"
                on={c.powershell_enabled} disabled={cfg.busy('powershell_enabled')} onChange={v => cfg.save({ powershell_enabled: v })} />
              <Row icon={Gauge} label="Shell timeout" sub="Longest time one command may run. 0 means no limit. Applies to chats started after the change." find="shell timeout seconds bash powershell">
                <Num value={c.shell_timeout_seconds} min={0} max={9223372036} disabled={cfg.busy('shell_timeout_seconds')} onChange={v => cfg.save({ shell_timeout_seconds: v })} unit="seconds" label="Shell timeout in seconds" />
              </Row>
            </div>
          )}
        </Loaded>
      </Group>
      {stu.st.data && (
        <Group title="How zot works">
          <div className="zs-card">
            <SwRow icon={Sparkles} label="Codemode" sub="zot writes and runs small scripts to use its tools, so fewer in-between results go into the chat. This can lower token use on long tasks. Applies to new chats." find="codemode code mode scripts tokens"
              on={!!s['run.codemode']} disabled={stu.busy('run.codemode')} onChange={v => stu.save({ 'run.codemode': v })} />
            <SwRow icon={Radar} label="Awareness of everything around it" sub="Every message tells zot what changed since its last answer: files edited in this and other projects (by other chats or outside Studio), Git state of every project, running tasks, dev servers and their errors, and the state of this computer. Adds about 1 000 tokens to each message." find="awareness context projects computer changes"
              on={s['context.awareness'] !== false} disabled={stu.busy('context.awareness')} onChange={v => stu.save({ 'context.awareness': v })} />
            <SwRow icon={Bell} label="Warn me about conflicts" sub="Studio tells you when two chats change the same file, when a dev server fails right after a chat changed files, when the preview shows new console errors after a task, and when a project is far behind its remote or has an unfinished merge." find="alerts warnings conflicts awareness"
              on={s['context.alerts'] !== false} disabled={stu.busy('context.alerts') || s['context.awareness'] === false} onChange={v => stu.save({ 'context.alerts': v })} />
            <Row icon={Footprints} label="Stop after this many steps" sub="One step is one tool call or answer. zot stops the task when it reaches the limit. Leave empty or 0 for no limit." find="max steps limit stop">
              <OptNum value={s['run.maxSteps'] > 0 ? s['run.maxSteps'] : null} int zeroIsEmpty min={0} max={100000} placeholder="No limit" disabled={stu.busy('run.maxSteps')}
                onChange={v => stu.save({ 'run.maxSteps': v == null ? 0 : v })} unit="steps" label="Stop after this many steps" />
            </Row>
          </div>
        </Group>
      )}
      {stu.st.data && (
        <Group title="MCP">
          <div className="zs-card">
            <SwRow icon={Plug} label="Start chats without MCP servers" sub="Studio starts zot with MCP turned off. Use it for projects you do not fully trust, because MCP servers start before the first message." find="no mcp untrusted"
              on={s['run.noMcp']} disabled={stu.busy('run.noMcp')} onChange={v => stu.save({ 'run.noMcp': v })} />
          </div>
        </Group>
      )}
    </>
  );
}

/* ================================================================== 6. rules */
function RulesSection() {
  const { open, cwd, project } = useS();
  const st = useLoad(() => api('cfg:instructions', { cwd }));
  const label = (f) => (f.scope === 'global' ? 'Global AGENTS.md' : f.scope === 'project' ? `${project && project.name ? project.name : 'Project'} AGENTS.md` : 'Parent folder AGENTS.md');
  const note = (f) => (f.scope === 'global' ? 'Applies to every chat on this computer.' : f.scope === 'project' ? 'Applies to chats in this project and wins when files disagree.' : 'Sits in a folder above the project, so zot loads it too.');
  return (
    <>
      <Note icon={RefreshCw}><b>Write goals and checks, not recipes.</b> Say what result you want and how it is verified, and let zot choose how to get there. Read your rules again after a zot or model update: newer models often need fewer of them, and an outdated rule holds the AI back.</Note>
      <Group title="Instruction files" sub="zot reads AGENTS.md files only. Changes apply to new chats."
        actions={<button type="button" className="ibtn sm" aria-label="Refresh" title="Refresh" onClick={() => st.reload(true)}><I i={RefreshCw} s={14} /></button>}>
        <Loaded st={st} label="Looking for AGENTS.md files…" lines={3}>
          {(d) => (
            <>
              {d.files.map(f => (
                <Hit key={f.path} find={`agents.md instruction files ${f.scope} ${f.path}`} className="zs-card">
                  <div className={`zs-item ${f.exists ? '' : 'off'}`}>
                    <span className="zs-item-ic"><I i={FileText} s={14} /></span>
                    <div className="zs-item-m">
                      <div className="zs-item-n"><b title={label(f)}>{label(f)}</b>
                        {f.exists ? <><span className="zs-badge">{fmtBytes(f.bytes)}</span><span className="zs-badge" title={f.mtime || ''}>Changed {fmtDate(f.mtime)}</span></> : <span className="zs-badge">Not created yet</span>}
                        {f.exists && f.bytes === 0 && <span className="zs-badge warn" title="zot skips empty files">Empty</span>}
                        {f.readOnly && <span className="zs-badge warn" title="The file is marked read-only on disk, so it cannot be saved from here">Read-only</span>}
                        {f.exists && f.bytes > 400 * 1024 && <span className="zs-badge warn" title="Files over 400 KB can only be edited in your own editor">Too large to edit here</span>}</div>
                      <span className="zs-item-d one zs-mono" title={f.path}>{f.path}</span>
                      <span className="zs-item-d one">{note(f)}</span>
                    </div>
                    <div className="zs-item-a">
                      <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(f.path, 'Path copied')}><I i={Copy} s={14} /></button>
                      <button type="button" className={`btn sm ${f.exists ? '' : 'primary'}`} onClick={() => open({ type: 'editor', file: f, cwd, onDone: () => st.reload(true) })}>{f.exists ? <><I i={Pencil} s={13} /> Edit</> : <><I i={Plus} s={13} /> Create</>}</button>
                    </div>
                  </div>
                </Hit>
              ))}
              {!cwd && <Note icon={Info}>Open a project to see and edit its own AGENTS.md.</Note>}
            </>
          )}
        </Loaded>
      </Group>
    </>
  );
}

/* ================================================================== this project */
const EFFORTS = [
  { v: 'off', l: 'Off' }, { v: 'minimum', l: 'Minimum' }, { v: 'low', l: 'Low' }, { v: 'medium', l: 'Medium' },
  { v: 'high', l: 'High' }, { v: 'xhigh', l: 'Extra high' }, { v: 'max', l: 'Max' },
];
const FOCUS = [
  { id: 'database', l: 'Database' }, { id: 'security', l: 'Security' }, { id: 'api', l: 'API' }, { id: 'performance', l: 'Performance' },
  { id: 'tests', l: 'Tests' }, { id: 'accessibility', l: 'Accessibility' }, { id: 'i18n', l: 'Languages (i18n)' }, { id: 'payments', l: 'Payments' },
  { id: 'auth', l: 'Sign-in (auth)' },
];
const MAX_CHECKS = 12;

function usd(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '$0';
  if (v < 0.01) return '<$0.01';
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// value: { provider, model } or null. Empty = emptyLabel. A saved model that is not in the list stays visible.
function ModelSelect({ value, models, onChange, emptyLabel, disabled, label }) {
  const cur = value && value.provider && value.model ? `${value.provider}/${value.model}` : '';
  const groups = useMemo(() => {
    const by = new Map();
    for (const m of models || []) { if (!by.has(m.provider)) by.set(m.provider, []); by.get(m.provider).push(m); }
    return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [models]);
  const known = !cur || (models || []).some(m => `${m.provider}/${m.id}` === cur);
  const pick = (v) => {
    if (!v) { onChange(null); return; }
    const i = v.indexOf('/');
    onChange({ provider: v.slice(0, i), model: v.slice(i + 1) });
  };
  return (
    <select className="zs-select" value={cur} disabled={disabled} aria-label={label} onChange={e => pick(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {!known && <option value={cur}>{value.model} ({value.provider}), not in the list</option>}
      {groups.map(([p, list]) => (
        <optgroup key={p} label={p}>
          {list.map(m => <option key={`${p}/${m.id}`} value={`${p}/${m.id}`}>{m.name || m.id} ({p})</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function ChecksEditor({ checks, disabled, onSave }) {
  const [name, setName] = useState('');
  const [cmd, setCmd] = useState('');
  const [err, setErr] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (disabled) return;
    const c = cmd.trim();
    const n = clean(name);
    if (!c) { setErr('Type the command first.'); return; }
    if (c.length > 300) { setErr('A command can be 300 characters at most.'); return; }
    if (n.length > 60) { setErr('A name can be 60 characters at most.'); return; }
    if (checks.length >= MAX_CHECKS) { setErr(`The list is full (${MAX_CHECKS} at most).`); return; }
    const r = await onSave([...checks, n ? { name: n, cmd: c } : { cmd: c }]);
    if (r && r.ok) { setName(''); setCmd(''); setErr(''); }
  };
  return (
    <div className="zs-list">
      {checks.length === 0
        ? <span className="zs-hint">No checks yet. Add a command, for example npm test or npm run lint.</span>
        : (
          <div className="zs-checks">
            {checks.map((c, i) => (
              <div className="zs-check" key={`${i}:${c.cmd}`}>
                <span className="zs-check-n" title={c.name || ''}>{c.name || `Check ${i + 1}`}</span>
                <code className="zs-check-c" title={c.cmd}>{c.cmd}</code>
                <button type="button" className="ibtn sm" disabled={disabled} aria-label={`Remove ${c.name || c.cmd}`} title="Remove"
                  onClick={() => onSave(checks.filter((_, j) => j !== i))}><I i={Trash2} s={14} /></button>
              </div>
            ))}
          </div>
        )}
      {checks.length < MAX_CHECKS ? (
        <form className="zs-inrow zs-check-add" onSubmit={add}>
          <input className="input zs-check-name" value={name} maxLength={60} placeholder="Name (optional)" spellCheck={false} aria-label="Check name"
            onChange={e => { setName(e.target.value); if (err) setErr(''); }} />
          <input className={`input zs-mono ${err ? 'bad' : ''}`} value={cmd} maxLength={300} placeholder="npm test" spellCheck={false} aria-label="Check command"
            onChange={e => { setCmd(e.target.value); if (err) setErr(''); }} />
          <button type="submit" className="btn sm" disabled={disabled}><I i={Plus} s={13} /> Add</button>
        </form>
      ) : <span className="zs-hint">The list is full ({MAX_CHECKS} checks at most).</span>}
      <Err>{err}</Err>
    </div>
  );
}

function ProjectSection() {
  const { project } = useS();
  if (!project || !project.id) {
    return <div className="zs-note zs-hit"><I i={FolderCog} s={14} /><div>Open a project first. These settings belong to one project, so they show up when a project is open in this window.</div></div>;
  }
  return <ProjectSettings key={project.id} id={project.id} />;
}

function ProjectSettings({ id }) {
  const { say, flash } = useS();
  const st = useLoad(() => api('projects:list'));
  const models = useLoad(() => api('cfg:models', {}));
  const stu = useStudio();
  const [pend, run] = usePending();
  const alive = useAlive();
  const proj = st.data && Array.isArray(st.data.projects) ? st.data.projects.find(p => p.id === id) : null;
  const ps = proj && proj.settings && typeof proj.settings === 'object' ? proj.settings : {};
  const psRef = useRef(ps);
  psRef.current = ps;
  const { setData } = st;
  const setPs = useCallback((fn) => setData(d => (d && Array.isArray(d.projects)
    ? { ...d, projects: d.projects.map(p => (p.id === id ? { ...p, settings: fn(p.settings && typeof p.settings === 'object' ? p.settings : {}) } : p)) }
    : d)), [setData, id]);
  // Saves only the keys in patch. null removes a key, so the global setting is used again.
  const save = (patch) => run(Object.keys(patch).join(','), async () => {
    const before = {};
    for (const k of Object.keys(patch)) before[k] = psRef.current[k];
    const apply = (src) => (cur) => {
      const n = { ...cur };
      for (const [k, v] of Object.entries(src)) { if (v == null) delete n[k]; else n[k] = v; }
      return n;
    };
    setPs(apply(patch));
    const r = await api('projects:update', { id, patch: { settings: patch } });
    if (!alive.current) return r;
    if (r && r.ok) {
      if (r.project && r.project.settings && typeof r.project.settings === 'object') setPs(() => r.project.settings);
      flash();
    } else {
      setPs(apply(before));
      say((r && r.error) || 'That change could not be saved.');
    }
    return r;
  });
  const busy = (k) => Object.keys(pend).some(x => x.split(',').includes(k));

  if (!proj) {
    if (st.data) return <Fail title="This project is not in the list any more" error="It may have been removed. Close Settings and open the project again." onRetry={() => st.reload(false)} />;
    return <Loaded st={st} label="Reading the project…" lines={5}>{() => null}</Loaded>;
  }
  const g = stu.v || null;
  const gBlocked = g && Array.isArray(g['tools.blocked']) ? g['tools.blocked'] : [];
  const ownTools = Array.isArray(ps.toolsBlocked);
  const blocked = ownTools ? ps.toolsBlocked : gBlocked;
  const gSteps = g && g['run.maxSteps'] > 0 ? g['run.maxSteps'] : 0;
  const gCode = !!(g && g['run.codemode']);
  const gBudget = g && g['budget.task'] > 0 ? g['budget.task'] : 0;
  const gReview = !!(g && g['review.auto']);
  const checks = Array.isArray(ps.checks) ? ps.checks : [];
  const focus = Array.isArray(ps.reviewFocus) ? ps.reviewFocus : [];
  const ml = (models.data && models.data.models) || [];
  const modelCtl = (value, onChange, emptyLabel, key, label) => (models.data
    ? <ModelSelect value={value} models={ml} onChange={onChange} emptyLabel={emptyLabel} disabled={busy(key)} label={label} />
    : models.loading ? <span className="zs-hint"><I i={LoaderCircle} s={13} className="spin" /> Loading models…</span>
      : <><span className="zs-hint">The model list could not be loaded.</span><button type="button" className="btn sm" onClick={() => models.reload(false)}><I i={RefreshCw} s={13} /> Retry</button></>);
  const toggleFocus = (fid) => {
    const next = focus.includes(fid) ? focus.filter(x => x !== fid) : [...focus, fid];
    save({ reviewFocus: next.length ? next : null });
  };

  return (
    <>
      <Note icon={FolderCog}>These settings apply only to <b>{proj.name}</b>. Where you leave a setting empty or on Use global, the setting from the other pages is used. Changes apply to new tasks.</Note>
      <Group title="Model">
        <div className="zs-card">
          <Row icon={Cpu} label="Default model" sub="New chats in this project start with this model." find="default model provider">
            {modelCtl(ps.provider && ps.model ? { provider: ps.provider, model: ps.model } : null,
              m => save(m ? { provider: m.provider, model: m.model } : { provider: null, model: null }), 'Use the global default', 'model', 'Default model for this project')}
          </Row>
          <Row icon={Gauge} label="Effort" sub="How hard the model thinks in new chats here." find="effort reasoning thinking">
            <Select value={ps.reasoning || ''} disabled={busy('reasoning')} label="Effort for this project" onChange={v => save({ reasoning: v || null })}
              options={[{ v: '', l: 'Chosen per chat' }, ...EFFORTS]} />
          </Row>
        </div>
      </Group>

      <Group title="Blocked tools" sub="A blocked tool is left out when Studio starts a chat in this project.">
        <div className="zs-card">
          <Row label="Tool list" sub={ownTools ? 'This project has its own list. Use global to follow Tools & safety again.' : 'This project follows Tools & safety. Changing a tool below gives it its own list.'} find="blocked tools global own list">
            <Seg value={ownTools ? 'own' : 'global'} disabled={busy('toolsBlocked') || !g} label="Tool list" onChange={v => save({ toolsBlocked: v === 'own' ? [...gBlocked] : null })}
              options={[{ v: 'global', l: 'Use global' }, { v: 'own', l: 'Own list' }]} />
          </Row>
          {TOOLS.map(t => (
            <ToolRow key={t.id} t={t} blocked={blocked.includes(t.id)} disabled={busy('toolsBlocked') || (!ownTools && !g)}
              onChange={b => save({ toolsBlocked: b ? [...blocked.filter(x => x !== t.id), t.id] : blocked.filter(x => x !== t.id) })} />
          ))}
        </div>
      </Group>

      <Group title="Limits">
        <div className="zs-card">
          <Row icon={Sparkles} label="Codemode" sub={`zot runs small scripts to use its tools, so fewer in-between results go into the chat. Global setting: ${gCode ? 'on' : 'off'}.`} find="codemode code mode scripts tokens">
            <Seg value={ps.codemode === true ? 'on' : ps.codemode === false ? 'off' : 'global'} disabled={busy('codemode')} label="Codemode for this project"
              onChange={v => save({ codemode: v === 'global' ? null : v === 'on' })}
              options={[{ v: 'global', l: 'Use global' }, { v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />
          </Row>
          <Row icon={Footprints} label="Stop after this many steps" sub={`Leave empty to use the global limit (${gSteps ? `${gSteps} steps` : 'no limit'}).`} find="max steps limit stop">
            <OptNum value={Number.isInteger(ps.maxSteps) ? ps.maxSteps : null} int min={1} max={100000} placeholder="Global" disabled={busy('maxSteps')}
              onChange={v => save({ maxSteps: v })} unit="steps" label="Maximum steps for this project" />
          </Row>
          <Row icon={Coins} label="Budget per task" sub={`Studio warns when one task costs more. Leave empty to use the global amount (${gBudget ? usd(gBudget) : 'none'}).`} find="budget per task usd cost warn">
            <OptNum value={typeof ps.budgetTask === 'number' ? ps.budgetTask : null} min={0} max={100000} zeroIsEmpty prefix="$" placeholder="None" disabled={busy('budgetTask')}
              onChange={v => save({ budgetTask: v })} label="Budget per task in US dollars" />
          </Row>
          <Row icon={Coins} label="Budget per month" sub="Studio warns when this project costs more in one calendar month. Empty means no monthly budget." find="budget per month usd cost warn">
            <OptNum value={typeof ps.budgetMonth === 'number' ? ps.budgetMonth : null} min={0} max={1000000} zeroIsEmpty prefix="$" placeholder="None" disabled={busy('budgetMonth')}
              onChange={v => save({ budgetMonth: v })} label="Budget per month in US dollars" />
          </Row>
        </div>
        <Note icon={Info}>Budgets only warn. When a task or the month costs more, Studio tells you, and zot keeps working.</Note>
      </Group>

      <Group title="Checks after each task" sub="Commands that test the project, for example tests, lint or a build. They run in the project folder.">
        <Hit find={`checks commands tests lint build ${checks.map(c => `${c.name || ''} ${c.cmd}`).join(' ')}`} className="zs-card pad">
          <ChecksEditor checks={checks} disabled={busy('checks')} onSave={next => save({ checks: next.length ? next : null })} />
        </Hit>
        <div className="zs-card">
          <SwRow icon={ListChecks} label="Run them after every task" sub={checks.length ? 'Studio runs the checks when zot finishes and shows what failed.' : 'Add a check first.'} find="run checks after every task auto"
            on={!!ps.checksAuto} disabled={busy('checksAuto') || (!checks.length && !ps.checksAuto)} onChange={v => save({ checksAuto: v ? true : null })} />
        </div>
      </Group>

      <Group title="AI tester" sub="After a task, a second AI checks the result and reports what it finds.">
        <div className="zs-card">
          <SwRow icon={Bot} label="Test after every task" sub={typeof ps.review === 'boolean' ? `Set for this project. Global setting: ${gReview ? 'on' : 'off'}.` : `Follows the global setting (${gReview ? 'on' : 'off'}).`} find="ai tester review test after every task"
            on={typeof ps.review === 'boolean' ? ps.review : gReview} disabled={busy('review')} onChange={v => save({ review: v })} />
          <Row label="Focus on" sub="Pick what matters most in this project. For websites, layout on all screen sizes and SEO are always checked." find={`focus ${FOCUS.map(f => `${f.id} ${f.l}`).join(' ')}`} stack>
            <div className="zs-chips" role="group" aria-label="Tester focus">
              {FOCUS.map(f => {
                const isOn = focus.includes(f.id);
                return (
                  <button type="button" key={f.id} className={`zs-chip ${isOn ? 'on' : ''}`} aria-pressed={isOn} disabled={busy('reviewFocus')} onClick={() => toggleFocus(f.id)}>
                    {isOn && <I i={Check} s={12} w={2.4} />}{f.l}
                  </button>
                );
              })}
            </div>
          </Row>
          <Row icon={Cpu} label="Tester model" sub="Empty means the tester uses the same model as the chat." find="tester model review model">
            {modelCtl(ps.reviewModel || null, m => save({ reviewModel: m }), 'Same model as the chat', 'reviewModel', 'Tester model')}
          </Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== costs */
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function monthsBack(n) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (n - 1)); return monthKey(d); }
function monthLabel(k) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(k));
  if (!m) return String(k);
  try { return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' }); } catch { return String(k); }
}

function CostsReport({ payload }) {
  const st = useLoad(() => api('costs:report', payload));
  if (!st.data) {
    if (st.loading) return <Skeleton label="Adding up the costs…" lines={4} />;
    return <Fail title="The cost report could not be made" error={st.error || 'Studio could not read the costs.'} onRetry={() => st.reload(false)} />;
  }
  const d = st.data;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const projects = (Array.isArray(d.projects) ? d.projects : []).slice().sort((a, b) => num(b.total) - num(a.total));
  const monthList = Array.isArray(d.months) && d.months.length ? d.months : [...new Set(projects.flatMap(p => Object.keys(p.months || {})))];
  const allMonths = monthList.filter(m => projects.some(p => p.months && num(p.months[m]) > 0)).sort();
  const months = allMonths.slice(-6);
  const older = allMonths.length - months.length;
  const total = num(d.total) || projects.reduce((s, p) => s + num(p.total), 0);
  if (!projects.length || total <= 0) {
    return (
      <div className="zs-hit">
        {d.partial && <Note warn icon={TriangleAlert}>Some chats could not be read, so this report may be incomplete.</Note>}
        <Empty icon={Coins} title="No costs in these months">Costs show up here after chats with a model that reports a price.</Empty>
      </div>
    );
  }
  const monthSum = (m) => projects.reduce((s, p) => s + num(p.months && p.months[m]), 0);
  return (
    <>
      {d.partial && <Note warn icon={TriangleAlert}>Some chats could not be read, so these numbers may be too low.</Note>}
      <Hit find={`costs table project month total ${projects.map(p => p.name || '').join(' ')}`} className="zs-card zs-costs-wrap">
        <table className="zs-costs">
          <thead>
            <tr><th scope="col">Project</th>{months.map(m => <th scope="col" key={m} className="n">{monthLabel(m)}</th>)}<th scope="col" className="n">Total</th></tr>
          </thead>
          <tbody>
            {projects.map((p, i) => (
              <tr key={p.projectId || `none-${i}`}>
                <th scope="row">
                  <span className="zs-costs-n" title={p.name || 'Without a project'}>{p.name || 'Without a project'}</span>
                  {num(p.chats) > 0 && <small>{p.chats} chat{p.chats === 1 ? '' : 's'}</small>}
                </th>
                {months.map(m => { const v = num(p.months && p.months[m]); return <td key={m} className={`n ${v > 0 ? '' : 'zero'}`}>{v > 0 ? usd(v) : '-'}</td>; })}
                <td className="n tot">{usd(p.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">All projects</th>{months.map(m => <td key={m} className="n">{usd(monthSum(m))}</td>)}<td className="n tot">{usd(total)}</td></tr>
          </tfoot>
        </table>
      </Hit>
      {older > 0 && <span className="zs-hint">{older} older month{older === 1 ? '' : 's'} with costs are not shown as columns, but they count in the totals and the CSV.</span>}
    </>
  );
}

function CostsSection() {
  const { say } = useS();
  const [range, setRange] = useState('6');
  const [pend, run] = usePending();
  const payload = useMemo(() => ({ from: monthsBack(Number(range)), to: monthKey(new Date()) }), [range]);
  const csv = async () => {
    const r = await api('costs:csv', payload);
    if (!r || !r.ok || typeof r.text !== 'string') { say((r && r.error) || 'The CSV could not be made.'); return null; }
    return r.text;
  };
  const exportCsv = () => run('export', async () => {
    const text = await csv();
    if (text == null) return;
    const r = await api('app:saveText', { name: `zot-costs-${monthKey(new Date())}.csv`, text });
    if (r && r.ok) { if (!r.canceled) say(r.path ? `Saved to ${r.path}` : 'CSV saved'); } else say((r && r.error) || 'The file could not be saved.');
  });
  const copy = () => run('copy', async () => { const text = await csv(); if (text != null) copyText(text, 'CSV copied'); });
  return (
    <>
      <Group title="Costs per project" sub="In US dollars."
        actions={(
          <>
            <Select value={range} onChange={setRange} label="Months to show" options={[{ v: '3', l: 'Last 3 months' }, { v: '6', l: 'Last 6 months' }, { v: '12', l: 'Last 12 months' }]} />
            <Busy on={!!pend.copy} className="btn sm" icon={Copy} onClick={copy}>Copy</Busy>
            <Busy on={!!pend.export} className="btn sm" icon={Download} onClick={exportCsv}>Export CSV</Busy>
          </>
        )}>
        <CostsReport key={range} payload={payload} />
      </Group>
      <Note icon={Info}>The numbers come from zot's saved chats, also chats you ran in the terminal. With a subscription sign-in (Claude, ChatGPT) zot reports what the same work would cost at API prices, so that is what you see here, not what you paid.</Note>
      <StudioSection>
        {(s, stu) => (
          <Group title="Warning">
            <div className="zs-card">
              <Row icon={TriangleAlert} label="Warn when one task costs more than" sub="Studio shows a warning. zot keeps working. Empty means no warning. A project can set its own amount under This project." find="budget warn task cost limit usd">
                <OptNum value={s['budget.task'] > 0 ? s['budget.task'] : null} min={0} max={100000} zeroIsEmpty prefix="$" placeholder="Off" disabled={stu.busy('budget.task')}
                  onChange={v => stu.save({ 'budget.task': v == null ? 0 : v })} label="Warn when one task costs more than, in US dollars" />
              </Row>
            </div>
          </Group>
        )}
      </StudioSection>
    </>
  );
}

/* ================================================================== prompt library */
const MAX_PROMPTS = 200;
const newId = () => Math.random().toString(36).slice(2, 10);
const blanksOf = (t) => [...new Set((String(t || '').match(/\{[A-Za-z][\w -]{0,30}\}/g) || []).map(x => x.slice(1, -1).trim()))];

function PromptEditor({ init, onSave, onCancel, busy }) {
  const [name, setName] = useState(init ? init.name : '');
  const [text, setText] = useState(init ? init.text : '');
  const [err, setErr] = useState({});
  const submit = (e) => {
    e.preventDefault();
    const n = clean(name);
    const er = {};
    if (!n) er.name = 'Give the prompt a name.';
    else if (n.length > 80) er.name = 'A name can be 80 characters at most.';
    if (!text.trim()) er.text = 'Write the message.';
    else if (text.length > 20000) er.text = 'The message can be 20000 characters at most.';
    setErr(er);
    if (Object.keys(er).length) return;
    onSave({ name: n, text });
  };
  const blanks = blanksOf(text);
  return (
    <form className="zs-card pad zs-prompt-ed zs-hit" onSubmit={submit}>
      <Field label="Name" err={err.name}>
        <input className={`input ${err.name ? 'bad' : ''}`} autoFocus value={name} maxLength={80} placeholder="Landing page for a client" aria-label="Prompt name"
          onChange={e => { setName(e.target.value); if (err.name) setErr(x => ({ ...x, name: '' })); }} />
      </Field>
      <Field label="Message" err={err.text} hint={blanks.length ? `Blanks Studio will ask for: ${blanks.join(', ')}` : 'Write {client}, {city} and so on for blanks. Studio asks for them when you use the prompt.'}>
        <textarea className={`input ${err.text ? 'bad' : ''}`} rows={6} value={text} maxLength={20000} aria-label="Prompt message"
          placeholder={'Build a one-page site for {client} in {city}. Use their colours and add a contact form.'}
          onChange={e => { setText(e.target.value); if (err.text) setErr(x => ({ ...x, text: '' })); }} />
      </Field>
      <div className="zs-toolbar"><div className="grow" /><button type="button" className="btn sm" onClick={onCancel}>Cancel</button><Busy on={busy} type="submit" className="btn sm primary">Save prompt</Busy></div>
    </form>
  );
}

function PromptsSection() {
  const { open } = useS();
  const stu = useStudio();
  const [edit, setEdit] = useState(null); // 'new' or the key of the prompt being edited
  const list = stu.v && Array.isArray(stu.v.prompts) ? stu.v.prompts : [];
  const keyOf = (p, i) => p.id || `i${i}`;
  // Every saved prompt gets an id, also old ones that came without one.
  const saveAll = (next) => stu.save({ prompts: next.map(p => ({ id: p.id || newId(), name: p.name, text: p.text })) });
  const busy = stu.busy('prompts');
  const add = async (p) => { const r = await saveAll([...list, { id: newId(), ...p }]); if (r && r.ok) setEdit(null); };
  const change = async (k, p) => { const r = await saveAll(list.map((x, i) => (keyOf(x, i) === k ? { ...x, ...p } : x))); if (r && r.ok) setEdit(null); };
  const del = (k, p) => open({
    type: 'confirm', title: `Delete ${p.name}?`, label: 'Delete', danger: true,
    body: 'The prompt is removed from the library. Chats where you used it stay as they are.',
    onYes: () => saveAll(list.filter((x, i) => keyOf(x, i) !== k)),
  });
  return (
    <>
      <Note icon={MessageSquareText}>Save messages you send often. Write {'{client}'}, {'{city}'} and so on for the parts that change. When you use the prompt, Studio asks you to fill in each blank.</Note>
      <Loaded st={stu.st} label="Reading your prompts…" lines={4}>
        {() => (
          <Group title="Saved prompts" sub={`${list.length} saved`}
            actions={<button type="button" className="btn sm primary" disabled={edit === 'new' || list.length >= MAX_PROMPTS} title={list.length >= MAX_PROMPTS ? `${MAX_PROMPTS} prompts at most` : undefined} onClick={() => setEdit('new')}><I i={Plus} s={13} /> New prompt</button>}>
            {edit === 'new' && <PromptEditor busy={busy} onSave={add} onCancel={() => setEdit(null)} />}
            {list.length === 0 && edit !== 'new' && (
              <div className="zs-card zs-hit"><Empty icon={MessageSquareText} title="No prompts yet"><button type="button" className="link" onClick={() => setEdit('new')}>Write your first prompt</button></Empty></div>
            )}
            {list.length > 0 && (
              <Hit find={`prompts ${list.map(p => `${p.name} ${String(p.text).slice(0, 200)}`).join(' ')}`} className="zs-card zs-prompts">
                {list.map((p, i) => {
                  const k = keyOf(p, i);
                  if (edit === k) return <PromptEditor key={k} init={p} busy={busy} onSave={x => change(k, x)} onCancel={() => setEdit(null)} />;
                  const blanks = blanksOf(p.text);
                  return (
                    <div className="zs-item" key={k}>
                      <span className="zs-item-ic"><I i={MessageSquareText} s={14} /></span>
                      <div className="zs-item-m">
                        <div className="zs-item-n"><b title={p.name}>{p.name}</b>{blanks.length > 0 && <span className="zs-badge" title={blanks.join(', ')}>{blanks.length} blank{blanks.length === 1 ? '' : 's'}</span>}</div>
                        <span className="zs-item-d" title={String(p.text).slice(0, 600)}>{p.text}</span>
                      </div>
                      <div className="zs-item-a">
                        <button type="button" className="ibtn sm" aria-label={`Copy ${p.name}`} title="Copy" onClick={() => copyText(p.text, 'Prompt copied')}><I i={Copy} s={14} /></button>
                        <button type="button" className="ibtn sm" aria-label={`Edit ${p.name}`} title="Edit" disabled={busy} onClick={() => setEdit(k)}><I i={Pencil} s={14} /></button>
                        <button type="button" className="ibtn sm" aria-label={`Delete ${p.name}`} title="Delete" disabled={busy} onClick={() => del(k, p)}><I i={Trash2} s={14} /></button>
                      </div>
                    </div>
                  );
                })}
              </Hit>
            )}
          </Group>
        )}
      </Loaded>
    </>
  );
}

/* ================================================================== 7 to 9, 11: Studio's own switches */
function StudioSection({ children }) {
  const stu = useStudio();
  return <Loaded st={stu.st} label="Reading Studio's settings…" lines={4}>{() => children(stu.v, stu)}</Loaded>;
}
const sw = (stu, s, key) => ({ on: s[key], disabled: stu.busy(key), onChange: (v) => stu.save({ [key]: v }) });

function QualitySection() {
  const { go } = useS();
  return (
    <StudioSection>
      {(s, stu) => (
        <>
          <Note icon={ShieldCheck}>For web projects with a dev server. Each switch that is on adds one short goal to zot's instructions for chats in that project. Nothing here tells zot how to build.</Note>
          <Group title="Checks for web projects">
            <div className="zs-card">
              <SwRow icon={MonitorSmartphone} label="Responsive" sub="Goal: the page works at every screen size. While the dev server runs, Studio also measures every page at your saved device sizes after each finished task and reports what overflows or breaks." find="responsive devices width" {...sw(stu, s, 'quality.responsive')} />
              <SwRow icon={SearchCheck} label="SEO" sub="Goal: search engines can read the page. The SEO check (title, description, headings, canonical address, structured data) runs when you open SEO basics under an answer." find="seo search engines" {...sw(stu, s, 'quality.seo')} />
              <SwRow icon={Accessibility} label="Accessibility" sub="Goal: the page can be used with a keyboard and a screen reader (WCAG 2.2 AA). This is an instruction for zot only: Studio has no automatic accessibility check yet." find="a11y wcag accessibility" {...sw(stu, s, 'quality.a11y')} />
            </div>
          </Group>
          <Group title="Rules">
            <div className="zs-card">
              <Row label="Your own rules" sub="Standing instructions live in the AGENTS.md files." find="rules agents.md"><button type="button" className="btn sm" onClick={() => go('rules')}>Open rules</button></Row>
            </div>
          </Group>
        </>
      )}
    </StudioSection>
  );
}

function GitSection() {
  return (
    <StudioSection>
      {(s, stu) => (
        <>
          <Group title="Confirmations">
            <div className="zs-card">
              <SwRow icon={ShieldCheck} label="Ask before pushing to the default branch" sub="Shows what will be pushed and waits for your click." find="confirm push main default" {...sw(stu, s, 'git.confirmPushDefault')} />
              <SwRow icon={ShieldCheck} label="Confirm before merging" sub="Shows the pull request and its checks before the merge happens." find="confirm merge squash" {...sw(stu, s, 'git.confirmMerge')} />
            </div>
          </Group>
          <Group title="Secrets">
            <div className="zs-card">
              <SwRow icon={KeyRound} label="Stop commits that contain passwords or keys" sub="Before a commit, Studio looks through the changes for things like API keys, tokens and passwords. If it finds one, the commit stops and you see where it is." find="secret secrets password key token commit guard"
                on={s['git.secretGuard'] !== false} disabled={stu.busy('git.secretGuard')} onChange={v => stu.save({ 'git.secretGuard': v })} />
            </div>
          </Group>
          <Group title="Protected branches" sub="Extra branches Studio treats with care: no delete button, and a question before pushing. main, master, the default branch and release/* are always protected, also when they are not in this list. Use * at the end as a wildcard, for example hotfix/*.">
            <Hit find={`protected branches ${s['git.protectedBranches'].join(' ')}`} className="zs-card pad">
              <StrList items={s['git.protectedBranches']} disabled={stu.busy('git.protectedBranches')} onChange={v => stu.save({ 'git.protectedBranches': v })} mono noSpaces check={branchProblem} noun="branch" placeholder="for example production" emptyText="No protected branches." />
            </Hit>
          </Group>
        </>
      )}
    </StudioSection>
  );
}

function DevSection() {
  return (
    <StudioSection>
      {(s, stu) => (
        <Group title="Dev server">
          <div className="zs-card">
            <SwRow icon={MonitorPlay} label="Start when a project opens" sub="Runs the project's dev command as soon as you open the project." find="auto-start dev server" {...sw(stu, s, 'dev.autoStart')} />
            <SwRow icon={MonitorSmartphone} label="Reachable from your network" sub="Starts the dev server so a phone in the same network can open the site. Anyone in that network can reach it while it runs." find="lan phone network address" {...sw(stu, s, 'dev.lan')} />
          </div>
        </Group>
      )}
    </StudioSection>
  );
}

function NotificationsSection() {
  return (
    <StudioSection>
      {(s, stu) => (
        <>
          <Group title="Notify me when">
            <div className="zs-card">
              <SwRow icon={Check} label="A task finished" sub="zot is done and waits for your next message." {...sw(stu, s, 'notify.finished')} />
              <SwRow icon={TriangleAlert} label="A task stopped with a problem" sub="zot ended with an error." find="failed error" {...sw(stu, s, 'notify.failed')} />
            </div>
          </Group>
          <Group title="How">
            <div className="zs-card">
              <SwRow icon={Bell} label="Only when the window is not focused" sub="No pop-ups while you are already looking at Studio." {...sw(stu, s, 'notify.onlyWhenUnfocused')} />
            </div>
          </Group>
        </>
      )}
    </StudioSection>
  );
}

/* ================================================================== 10. appearance */
function AppearanceSection({ themeId, setThemeId }) {
  const { flash } = useS();
  const pick = (id) => { if (typeof setThemeId === 'function' && id !== themeId) { setThemeId(id); flash(); } };
  return (
    <Group title="Theme">
      <Hit find={`theme dark light ${THEMES.map(t => t.name).join(' ')}`} className="themes">
        {THEMES.map(t => (
          <button type="button" key={t.id} className={`theme ${t.id === themeId ? 'on' : ''}`} aria-pressed={t.id === themeId} onClick={() => pick(t.id)}>
            <span className="theme-prev" style={{ background: t.swatch[0] }}>
              <span className="tp-side" style={{ background: t.swatch[1] }} />
              <span className="tp-line" style={{ background: t.base === 'dark' ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.3)' }} />
              <span className="tp-line short" style={{ background: t.base === 'dark' ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.18)' }} />
              <span className="tp-btn" style={{ background: t.swatch[2] }} />
            </span>
            <span className="theme-n">{t.name}{t.id === themeId && <I i={Check} s={13} className="accent-t" />}</span>
            <span className="theme-b">{t.base}</span>
          </button>
        ))}
      </Hit>
    </Group>
  );
}

/* ================================================================== 12. data */
function restoreText(r) {
  const parts = [];
  parts.push(`${r.chatsAdded} chat file${r.chatsAdded === 1 ? '' : 's'} added`);
  if (r.projectsAdded) parts.push(`${r.projectsAdded} project${r.projectsAdded === 1 ? '' : 's'} added`);
  if (r.mediaAdded) parts.push(`${r.mediaAdded} attachment${r.mediaAdded === 1 ? '' : 's'} added`);
  if (r.draftsAdded) parts.push(`${r.draftsAdded} draft${r.draftsAdded === 1 ? '' : 's'} added`);
  if (r.chatsKept) parts.push(`${r.chatsKept} chat file${r.chatsKept === 1 ? ' was' : 's were'} already here and stayed as they are`);
  if (r.failed) parts.push(`${r.failed} file${r.failed === 1 ? '' : 's'} could not be copied`);
  if (r.stateUnreadable) parts.push("the backup's project list could not be read");
  return `Restored: ${parts.join(', ')}.`;
}

function DataSection() {
  const { say, open } = useS();
  const info = useLoad(() => api('cfg:dataInfo'));
  const stu = useStudio();
  const [pend, run] = usePending();
  const [restored, setRestored] = useState(null);
  useEffect(() => on('data:backup', () => info.reload(true)), []);
  const chooseFolder = () => run('folder', async () => {
    const d = info.data || {};
    const p = await api('app:pickFolder', { start: d.folder || undefined, title: 'Choose the backup folder' });
    if (!p || !p.ok || !p.path) return;
    const r = await api('cfg:setBackupFolder', { path: p.path });
    if (r && r.ok) { say(`Backups now go to ${r.backupsDir || r.folder}`); await info.reload(true); } else say((r && r.error) || 'That folder cannot be used.');
  });
  const resetFolder = () => run('folder', async () => {
    const r = await api('cfg:setBackupFolder', { path: '' });
    if (r && r.ok) { say("Backups go to Studio's own folder again"); await info.reload(true); } else say((r && r.error) || 'That did not work.');
  });
  const restore = (b) => open({
    type: 'confirm', title: `Restore the backup of ${fmtDate(b.time)}?`, label: 'Restore',
    body: "Studio adds the chats, projects, attachments and drafts from this backup that are missing here. Nothing that is here is replaced or removed. A backup of the current state is made first.",
    onYes: async () => {
      const r = await api('cfg:restoreBackup', { file: b.file });
      if (r && r.ok) { setRestored(r); await info.reload(true); }
      return r;
    },
  });
  const openDir = (which) => run(`open:${which}`, async () => { const r = await api('cfg:openFolder', { which }); if (r && r.ok === false) say(r.error || 'The folder could not be opened.'); });
  const backup = () => run('backup', async () => {
    const r = await api('cfg:backupNow');
    if (r && r.ok) {
      // Files that are NOT in the backup must be named: "Backup created" alone would make the person think every chat is safe.
      const missing = (r.failed || 0) + (r.tooBig || 0);
      const names = Array.isArray(r.notCopied) && r.notCopied.length ? ` (${r.notCopied.slice(0, 3).join(', ')}${r.notCopied.length > 3 ? ' …' : ''})` : '';
      say(missing
        ? `Backup created, but ${missing} file${missing === 1 ? ' is' : 's are'} NOT in it${names}: ${r.tooBig ? 'larger than 500 MB' : ''}${r.tooBig && r.failed ? ' or ' : ''}${r.failed ? 'could not be read' : ''}. Copy ${missing === 1 ? 'it' : 'them'} by hand.`
        : `Backup created: ${r.files} file${r.files === 1 ? '' : 's'}, ${fmtBytes(r.bytes)}`);
      await info.reload(true);
    } else say((r && r.error) || 'The backup failed.');
  });
  return (
    <>
      <Group title="Storage">
        <Loaded st={info} label="Measuring your chats…" lines={3}>
          {(d) => (
            <div className="zs-card">
              <Row icon={Database} label="Chats are stored on this computer" find="where chats are stored path size sessions"
                sub={<><span className="zs-mono">{d.sessionsDir}</span><br />{d.sessionCount} chat file{d.sessionCount === 1 ? '' : 's'}, {fmtBytes(d.sessionBytes)}{d.sessionsTruncated ? ' (more than Studio counts)' : ''}</>}>
                <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(d.sessionsDir, 'Path copied')}><I i={Copy} s={14} /></button>
                <Busy on={!!pend['open:sessions']} className="btn sm" icon={FolderOpen} onClick={() => openDir('sessions')}>Open folder</Busy>
              </Row>
              <Row icon={Check} label="Every message is saved as it happens" sub="zot writes each message to the chat file the moment it exists, so a crash or a power cut does not lose the chat. This is how zot works and cannot be turned off." find="auto-save always on" />
              <Row icon={FolderOpen} label="Studio's own data" sub={<span className="zs-mono">{d.studioDir}</span>} find="studio data folder projects titles">
                <Busy on={!!pend['open:studio']} className="btn sm" onClick={() => openDir('studio')}>Open folder</Busy>
              </Row>
            </div>
          )}
        </Loaded>
      </Group>
      <Group title="Backups" sub="A backup is a plain copy of all chats, attachments and Studio's state. Sign-ins and keys are never copied. Code belongs in Git and GitHub, not in a backup."
        actions={<Busy on={!!pend.backup} className="btn sm primary" icon={Database} onClick={backup}>{pend.backup ? 'Backing up…' : 'Back up now'}</Busy>}>
        <Loaded st={info} label="Looking for backups…" lines={3}>
          {(d) => (
            <>
              <div className="zs-card">
                <Row icon={FolderCog} label="Backup folder" find="backup folder onedrive google drive dropbox usb another disk choose"
                  sub={d.folder
                    ? <><span className="zs-mono">{d.backupsDir}</span><br />Backups of other computers in this folder can be restored here too.</>
                    : <><span className="zs-mono">{d.backupsDir}</span><br />This is on the same disk as your chats. Choose a OneDrive, Google Drive or USB folder so a broken or lost computer does not take the backups with it.</>}>
                  {d.folder && <Busy on={!!pend.folder} className="btn sm" onClick={resetFolder}>Use Studio's folder</Busy>}
                  <Busy on={!!pend.folder} className="btn sm" icon={FolderOpen} onClick={chooseFolder}>Choose…</Busy>
                </Row>
                <SwRow icon={History} label="Back up every day" find="automatic daily backup auto"
                  sub={d.lastAuto && !d.lastAuto.ok
                    ? <span style={{ color: 'var(--bad)' }}>Last automatic backup failed: {d.lastAuto.error}</span>
                    : 'While Studio is open, a backup is made when the newest one is a day old.'}
                  on={(stu.v ? stu.v['data.autoBackup'] : d.auto) !== false} disabled={stu.busy('data.autoBackup')} onChange={v => stu.save({ 'data.autoBackup': v })} />
                <Row icon={Database} label="Backups to keep" sub="Older backups of this computer are removed. Other computers' backups are never removed here." find="keep backups how many">
                  <Num value={(stu.v && stu.v['data.keepBackups']) || d.keep || 10} min={1} max={100} disabled={stu.busy('data.keepBackups')} onChange={v => stu.save({ 'data.keepBackups': v })} unit="backups" label="Backups to keep" />
                </Row>
              </div>
              {restored && (
                <Hit find="restore restored reload" className="zs-toolbar">
                  <span className="zs-hint">{restoreText(restored)} Reload Studio to see everything.</span>
                  <div className="grow" />
                  <button type="button" className="btn sm primary" onClick={() => location.reload()}>Reload Studio</button>
                </Hit>
              )}
              <Hit find="backups back up now restore list" className="zs-card">
                {d.backups.length === 0 ? <Empty icon={History} title="No backups yet">Use Back up now to create the first one.</Empty> : d.backups.map(b => (
                  <div className="zs-item" key={b.file}>
                    <span className="zs-item-ic"><I i={History} s={14} /></span>
                    <div className="zs-item-m"><div className="zs-item-n"><b>{fmtDate(b.time)}</b><span className="zs-badge">{fmtBytes(b.bytes)}</span>{!b.mine && <span className="zs-badge" title="A backup from another computer">{b.machine}</span>}</div><span className="zs-item-d one zs-mono" title={b.file}>{b.file}</span></div>
                    <div className="zs-item-a">
                      <button type="button" className="ibtn sm" aria-label="Copy backup path" title="Copy path" onClick={() => copyText(b.file, 'Path copied')}><I i={Copy} s={14} /></button>
                      <button type="button" className="btn sm" aria-label={`Restore the backup of ${fmtDate(b.time)}`} onClick={() => restore(b)}>Restore</button>
                    </div>
                  </div>
                ))}
              </Hit>
              <Hit find="backups folder open" className="zs-toolbar">
                <span className="zs-hint">Restore adds what is missing and never replaces anything. On a new computer: install Studio, choose the same backup folder, then restore.</span>
                <div className="grow" />
                <Busy on={!!pend['open:backups']} className="btn sm" icon={FolderOpen} onClick={() => openDir('backups')}>Open backups folder</Busy>
              </Hit>
            </>
          )}
        </Loaded>
      </Group>
    </>
  );
}

/* ================================================================== 13. activity */
function ActivitySection() {
  const st = useLoad(() => api('cfg:audit', { limit: 200 }));
  return (
    <Loaded st={st} label="Reading the activity log…" lines={5}>
      {(d) => {
        const rows = d.entries || [];
        const asText = rows.map(r => `${r.time || ''}\t${r.user || ''}\t${r.action}\t${r.detail || ''}`).join('\n');
        return (
          <Group title="Recent activity" sub={`Sensitive actions Studio performed for the Windows user ${d.user || 'on this computer'}. Stored only on this computer.`}
            actions={<><button type="button" className="btn sm" disabled={!rows.length} onClick={() => copyText(asText, 'Activity log copied')}><I i={Copy} s={13} /> Copy</button><button type="button" className="ibtn sm" aria-label="Refresh" title="Refresh" onClick={() => st.reload(true)}><I i={RefreshCw} s={14} /></button></>}>
            <Hit find={`activity audit log ${rows.map(r => r.action).join(' ')}`} className="zs-card zs-table">
              {rows.length === 0 ? <Empty icon={ListChecks} title="Nothing logged yet">Pushes, merges, deletions and sign-ins will be listed here.</Empty> : (
                <>
                  <div className="zs-tr head"><span className="c-who">Who</span><span className="c-act-name">Action</span><span className="c-detail">Detail</span><span className="c-when">When</span></div>
                  {rows.map((r, i) => (
                    <div className="zs-tr" key={`${r.time}-${i}`}><span className="c-who" title={r.user}>{r.user || 'unknown'}</span><span className="c-act-name" title={r.action}>{r.action}</span><span className="c-detail" title={r.detail}>{r.detail}</span><span className="c-when" title={r.time || ''}>{fmtDate(r.time)}</span></div>
                  ))}
                </>
              )}
            </Hit>
          </Group>
        );
      }}
    </Loaded>
  );
}

/* ================================================================== 14. keys */
function KeyRow({ k }) {
  const hit = useHit(`${k.keys.join(' ')} ${k.what} ${k.where}`);
  if (!hit) return null;
  return <div className="zs-tr zs-hit"><span className="c-keys">{k.keys.map(x => <Kbd key={x}>{x}</Kbd>)}</span><span className="c-what" title={k.what}>{k.what}</span><span className="c-where">{k.where}</span></div>;
}
function KeysSection() {
  return (
    <Group title="Shortcuts" sub="These are fixed for now.">
      <div className="zs-card zs-table">
        <Hit find="shortcuts keys" className="zs-tr head"><span className="c-keys">Keys</span><span className="c-what">Action</span><span className="c-where">Where</span></Hit>
        {SHORTCUTS.map(k => <KeyRow key={k.what} k={k} />)}
      </div>
    </Group>
  );
}

/* ================================================================== 15. about */
// New versions come from GitHub Releases (tools/release.bat publishes them). Studio checks every few minutes,
// downloads and checks a newer installer, and installs it by itself when it is idle or closed.
function UpdatesGroup() {
  const { say } = useS();
  const [res, setRes] = useState(null);
  const [info, setInfo] = useState(null);
  const [pend, run] = usePending();
  const load = () => api('update:last').then(r => { if (r && r.ok) { setInfo(r); if (r.last) setRes(r.last); } });
  useEffect(() => { load(); const offs = [on('update:ready', load), on('update:available', load)]; return () => offs.forEach(f => f()); }, []);
  const check = () => run('check', async () => { const r = await api('update:check'); setRes(r); });
  const install = () => run('install', async () => {
    const r = await api('update:install');
    if (r && r.ok) say(r.started ? `Installing Zot Studio ${r.version}. Studio restarts in a moment.` : `Zot Studio ${r.version} passed the check.`);
    else say((r && r.error) || 'The update could not be installed.');
  });
  const off = info && info.enabled === false;
  const status = off ? 'Updates are off when Studio runs from source. The installed app updates itself.'
    : !res ? 'Not checked yet.'
      : !res.ok ? res.error
        : res.ready ? `Version ${res.readyVersion} is downloaded. It installs by itself when nothing is running and the computer is idle, or when you close Studio.`
          : res.available && res.downloading ? `Downloading version ${res.latest}…`
            : res.available && res.downloadError ? res.downloadError
              : res.available ? `Version ${res.latest} is available. You have ${res.current}.`
                : `You have the newest version (${res.current}).`;
  return (
    <Group title="Updates">
      <div className="zs-card">
        <Row icon={RefreshCw} label="Automatic updates" sub={status} find="update check install version automatic github release">
          {!off && <Busy on={!!pend.check} className="btn sm" onClick={check}>Check now</Busy>}
          {res && res.ok && res.ready && <Busy on={!!pend.install} className="btn sm primary" onClick={install}>Restart now</Busy>}
        </Row>
      </div>
    </Group>
  );
}

function AboutSection() {
  const { say } = useS();
  const st = useLoad(() => api('app:info'));
  const [pend, run] = usePending();
  const pick = () => run('pick', async () => {
    const r = await api('app:pickZot');
    if (r && r.ok) { say('zot location saved'); await st.reload(true); } else if (r && r.error) say(r.error);
  });
  const logs = () => run('logs', async () => { const r = await api('cfg:openFolder', { which: 'logs' }); if (r && r.ok === false) say(r.error || 'The folder could not be opened.'); });
  return (
    <Loaded st={st} label="Reading versions…" lines={4}>
      {(a) => {
        const found = a.zotFound !== false && !!a.zotVersion;
        const info = [`Zot Studio ${a.version || 'unknown'}`, `zot ${found ? a.zotVersion : 'not found'} at ${a.zotPath || 'unknown'}`, `Platform: ${a.platform || 'unknown'}`, a.zotHome ? `ZOT_HOME: ${a.zotHome}` : '', a.userData ? `Studio data: ${a.userData}` : ''].filter(Boolean).join('\n');
        return (
          <>
            <Group title="Versions">
              <Hit find="zot studio version about" className="zs-card zs-about">
                <span className="zs-about-mark">z</span>
                <div className="zs-about-t"><b>Zot Studio {a.version}</b><span>Desktop app for the zot coding agent. zot stands for zero-overhead-tool.</span></div>
              </Hit>
              {!found && <Fail warn title="zot was not found" error="Studio cannot start chats without zot. Choose where zot is installed, or install it from www.zot.sh." onRetry={() => st.reload(false)} />}
              <div className="zs-card">
                <Row icon={Terminal} label={found ? `zot ${a.zotVersion}` : 'zot'} sub={<span className="zs-mono">{a.zotPath || 'No location saved'}</span>} find="zot cli version path location zot.exe">
                  {a.zotPath && <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(a.zotPath, 'Path copied')}><I i={Copy} s={14} /></button>}
                  <Busy on={!!pend.pick} className="btn sm" icon={FolderOpen} onClick={pick}>Change zot location</Busy>
                </Row>
              </div>
            </Group>
            <UpdatesGroup />
            <Group title="Diagnostics">
              <div className="zs-card">
                <Row icon={Copy} label="Copy system info" sub="Versions and paths, useful when you ask for help. Contains no secrets." find="diagnostics"><button type="button" className="btn sm" onClick={() => copyText(info, 'System info copied')}>Copy</button></Row>
                <Row icon={FolderOpen} label="Open logs folder" sub="Studio's own log files." find="logs"><Busy on={!!pend.logs} className="btn sm" onClick={logs}>Open</Busy></Row>
              </div>
            </Group>
          </>
        );
      }}
    </Loaded>
  );
}

/* ================================================================== window */
export default function SettingsModal({ themeId, setThemeId, onClose, toast, initialSection, project }) {
  const [sec, setSec] = useState(() => validSection(initialSection));
  const [query, setQuery] = useState('');
  const [dlg, setDlg] = useState(null);
  const [saved, setSaved] = useState(false);
  const winRef = useRef(null);
  const bodyRef = useRef(null);
  const searchRef = useRef(null);
  const guardRef = useRef(null);
  const savedTimer = useRef(null);
  const alive = useAlive();
  const live = useRef({ dlg, query, onClose, toast });
  live.current = { dlg, query, onClose, toast };
  const cwd = project && typeof project.path === 'string' && project.path ? project.path : undefined;

  const say = useCallback((m) => { try { const t = live.current.toast; (typeof t === 'function' ? t : notify)(m); } catch { /* ignore */ } }, []);
  const flash = useCallback(() => {
    if (!alive.current) return;
    setSaved(true);
    clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => { if (alive.current) setSaved(false); }, 1600);
  }, [alive]);
  useEffect(() => () => clearTimeout(savedTimer.current), []);

  const setGuard = useCallback((fn) => { guardRef.current = fn; }, []);
  const forceClose = useCallback(() => { guardRef.current = null; setDlg(null); if (winRef.current) winRef.current.focus(); }, []);
  // A dialog with unsaved work can refuse to close; then it shows its own question.
  const closeDlg = useCallback(() => {
    const g = guardRef.current;
    if (typeof g === 'function' && g() === false) return false;
    guardRef.current = null;
    setDlg(null);
    return true;
  }, []);
  const open = useCallback((d) => { guardRef.current = null; setDlg(d); }, []);
  const go = useCallback((id) => { if (live.current.dlg && !closeDlg()) return; setQuery(''); setSec(validSection(id)); }, [closeDlg]);
  const closeWin = useCallback(() => {
    if (live.current.dlg && !closeDlg()) return;
    const f = live.current.onClose;
    if (typeof f === 'function') f();
  }, [closeDlg]);

  useEffect(() => { if (winRef.current) winRef.current.focus(); }, []);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [sec]);

  // Esc closes the innermost thing first: nested dialog, then a focused field, then the window.
  useEffect(() => {
    const k = (e) => {
      // Tab stays inside the innermost open thing (a dialog, else the Settings window), so the keyboard never
      // wanders into the app behind it.
      if (e.key === 'Tab') {
        const box = (winRef.current && winRef.current.querySelector('.zs-dlg')) || winRef.current;
        if (!box) return;
        const list = [...box.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0);
        if (!list.length) { e.preventDefault(); box.focus(); return; }
        const a = document.activeElement;
        const first = list[0]; const last = list[list.length - 1];
        if (!box.contains(a) || a === box) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key !== 'Escape') return;
      e.stopPropagation(); e.preventDefault();
      if (live.current.dlg) { if (closeDlg() && winRef.current) winRef.current.focus(); return; }
      const a = document.activeElement;
      if (a && winRef.current && winRef.current.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
        if (a === searchRef.current && live.current.query) setQuery('');
        else { a.blur(); winRef.current.focus(); }
        return;
      }
      closeWin();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [closeWin, closeDlg]);

  const q = low(clean(query));
  const visible = useMemo(() => SECTIONS.filter(x => !q || low(`${x.title} ${x.desc} ${x.kw} ${x.group}`).includes(q)), [q]);
  useEffect(() => {
    if (q && visible.length && !visible.some(x => x.id === sec) && !live.current.dlg) setSec(visible[0].id);
  }, [q, visible, sec]);

  const cur = SECTIONS.find(x => x.id === sec) || SECTIONS[0];
  // If a section was found through its keywords but no single row matches, show the whole section instead of an empty page.
  const [forceKey, setForceKey] = useState('');
  const pageKey = `${cur.id}|${q}`;
  useLayoutEffect(() => {
    if (q && bodyRef.current && !bodyRef.current.querySelector('.zs-hit')) setForceKey(pageKey);
  });
  const filter = useMemo(() => ({ q, force: !!q && (forceKey === pageKey || low(`${cur.title} ${cur.desc}`).includes(q)) }), [q, cur, forceKey, pageKey]);
  const ctx = useMemo(() => ({ say, flash, open, closeDlg, forceClose, setGuard, go, cwd, project: project || null }), [say, flash, open, closeDlg, forceClose, setGuard, go, cwd, project]);

  const body = () => {
    switch (cur.id) {
      case 'accounts': return <AccountsSection />;
      case 'models': return <ModelsSection />;
      case 'skills': return <SkillsSection />;
      case 'mcp': return <McpSection />;
      case 'tools': return <ToolsSection />;
      case 'project': return <ProjectSection />;
      case 'costs': return <CostsSection />;
      case 'prompts': return <PromptsSection />;
      case 'rules': return <RulesSection />;
      case 'quality': return <QualitySection />;
      case 'git': return <GitSection />;
      case 'dev': return <DevSection />;
      case 'appearance': return <AppearanceSection themeId={themeId} setThemeId={setThemeId} />;
      case 'notifications': return <NotificationsSection />;
      case 'data': return <DataSection />;
      case 'activity': return <ActivitySection />;
      case 'keys': return <KeysSection />;
      default: return <AboutSection />;
    }
  };

  const dialog = () => {
    if (!dlg) return null;
    switch (dlg.type) {
      case 'confirm': return <ConfirmDialog d={dlg} onClose={closeDlg} />;
      case 'apikey': return <ApiKeyDialog d={dlg} onClose={closeDlg} />;
      case 'steps': return <StepsDialog d={dlg} onClose={closeDlg} />;
      case 'modelPick': return <ModelPickDialog d={dlg} onClose={closeDlg} />;
      case 'skillAdd': return <SkillAddDialog d={dlg} onClose={closeDlg} />;
      case 'skillView': return <SkillSheet d={dlg} onClose={closeDlg} />;
      case 'mcpAdd': return <McpAddDialog d={dlg} onClose={closeDlg} />;
      case 'editor': return <EditorDialog d={dlg} onClose={closeDlg} />;
      default: return null;
    }
  };

  return createPortal(
    <div className="scrim zs-scrim" onMouseDown={e => { if (e.target === e.currentTarget) closeWin(); }}>
      <div ref={winRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Settings" className="zs-win">
        <nav className="zs-nav" aria-label="Settings sections">
          <div className="zs-nav-top">
            <div className="zs-nav-title"><I i={SettingsIcon} s={15} /> Settings</div>
            <label className="search-in">
              <I i={Search} s={14} />
              <input ref={searchRef} value={query} maxLength={60} placeholder="Search settings" aria-label="Search settings" spellCheck={false} onChange={e => setQuery(e.target.value)} />
              {query && <button type="button" className="ibtn xs" aria-label="Clear search" onClick={() => { setQuery(''); if (searchRef.current) searchRef.current.focus(); }}><I i={X} s={12} /></button>}
            </label>
          </div>
          <div className="zs-nav-list">
            {visible.length === 0 && (
              <div className="zs-nav-empty"><span>Nothing matches your search.</span><button type="button" className="link" onClick={() => setQuery('')}>Clear search</button></div>
            )}
            {GROUPS.map(g => {
              const items = visible.filter(x => x.group === g);
              if (!items.length) return null;
              return (
                <div key={g}>
                  <div className="zs-nav-g">{g}</div>
                  {items.map(x => (
                    <button type="button" key={x.id} className={`zs-nav-i ${x.id === cur.id ? 'on' : ''}`} aria-current={x.id === cur.id ? 'page' : undefined} title={x.title}
                      onClick={() => { if (live.current.dlg && !closeDlg()) return; setSec(x.id); }}>
                      <I i={SECTION_ICONS[x.id] || Info} s={15} /><span>{x.title}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </nav>
        <div className="zs-main">
          <header className="zs-head">
            <div className="zs-head-t"><h2>{cur.title}</h2><span title={cur.desc}>{cur.desc}</span></div>
            <button type="button" className="ibtn" aria-label="Close settings" title="Close (Esc)" onClick={closeWin}><I i={X} s={16} /></button>
          </header>
          <Ctx.Provider value={ctx}>
            <FilterCtx.Provider value={filter}>
              <div className="zs-body" ref={bodyRef} key={cur.id}>
                {q && visible.length > 0 && (
                  <div className="zs-filterbar"><I i={Search} s={13} /><span>Showing settings that match</span><b>{clean(query)}</b><button type="button" className="link" onClick={() => setQuery('')}>Show all</button></div>
                )}
                {body()}
                <div className="zs-empty zs-nomatch"><I i={Search} s={20} /><b>No setting on this page matches</b><button type="button" className="link" onClick={() => setQuery('')}>Show all settings</button></div>
              </div>
            </FilterCtx.Provider>
            {dialog()}
          </Ctx.Provider>
          <footer className="zs-foot">
            <span>Changes apply immediately.</span>
            <span className={`zs-saved ${saved ? 'on' : ''}`} role="status" aria-live="polite"><I i={Check} s={12} w={2.6} /> Saved</span>
            <div className="grow" />
            {project && project.name && <span className="zs-ell" title={project.path}>Project: {project.name}</span>}
          </footer>
        </div>
      </div>
    </div>,
    document.body,
  );
}
