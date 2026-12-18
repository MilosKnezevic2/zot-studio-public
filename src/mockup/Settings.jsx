import '../ui/settings.css';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Accessibility, Bell, Bug, Building2, Check, ChevronDown, ChevronRight, CircleAlert, Cloud, Copy, Cpu, Database, Download,
  Eye, EyeOff, FileText, FolderOpen, Gauge, GitBranch, Github, History, Info, Keyboard, KeyRound, LoaderCircle, Lock,
  MonitorPlay, MonitorSmartphone, Palette, Plug, Plus, RefreshCw, RotateCcw, ScrollText, Search, SearchCheck, Server,
  Settings as SettingsIcon, ShieldCheck, Sparkles, Terminal, Trash2, TriangleAlert, UserRound, Wrench, X, Zap,
} from 'lucide-react';
import { I, Kbd, Tip, notify, copyText } from '../ui/ui.jsx';
import { THEMES } from '../ui/themes.js';
import { modelGroups, EFFORT_INFO } from './data.js';
import {
  STORE_KEY, ZOT_HOME, AUTH_FILE, SECTIONS, SUBSCRIPTIONS, GH, KEY_PROVIDERS, MORE_PROVIDERS, LOCAL_PROVIDERS, CLOUD_PROVIDERS,
  API_FORMATS, HIDEABLE_PROVIDERS, BLANK_ACC, TOOLS, PRESETS, Q_DEVICES, Q_OS, ENGINES, AGENT_FILES, AUDIT, SHORTCUTS,
  LANGS, POLICY_TIP, DEFAULTS,
} from './settingsData.js';

/* ================================================================== helpers */
const SECTION_ICONS = {
  accounts: UserRound, models: Cpu, skills: Sparkles, mcp: Plug, tools: Wrench, rules: ScrollText, quality: ShieldCheck, git: GitBranch,
  dev: MonitorPlay, appearance: Palette, notifications: Bell, team: Building2, data: Database, keys: Keyboard, about: Info,
};
const MODEL_OPTS = modelGroups.map(g => ({ label: `${g.label} (${g.note})`, options: g.models.map(m => ({ v: m.id, l: m.name + (m.older ? ' (older)' : '') })) }));
const MODELS = modelGroups.flatMap(g => g.models.map(m => ({ ...m, group: g })));
const findModel = (id) => MODELS.find(m => m.id === id) || null;
const low = (v) => String(v == null ? '' : v).toLowerCase();
const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
let uidN = 0;
const uid = (p) => `${p}-${Date.now().toString(36)}-${(uidN += 1)}`;

function shape(t, v) {
  if (Array.isArray(t)) return Array.isArray(v) && v.length <= 500 && v.every(x => (t.length ? shape(t[0], x) : typeof x === 'string'));
  if (t && typeof t === 'object') return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(t).every(k => shape(t[k], v[k]));
  if (typeof t === 'number') return typeof v === 'number' && Number.isFinite(v);
  return typeof v === typeof t;
}
function merge(def, got) {
  if (Array.isArray(def)) return shape(def, got) ? got : def;
  if (def && typeof def === 'object') {
    const g = got && typeof got === 'object' && !Array.isArray(got) ? got : {};
    const o = {};
    for (const k of Object.keys(def)) o[k] = merge(def[k], g[k]);
    return o;
  }
  return shape(def, got) ? got : def;
}
const uniqById = (arr) => { const seen = new Set(); return arr.filter(x => (seen.has(x.id) ? false : (seen.add(x.id), true))); };

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return DEFAULTS;
    const s = merge(DEFAULTS, JSON.parse(raw));
    s.shortcuts = Array.from({ length: 9 }, (_, i) => (typeof s.shortcuts[i] === 'string' ? s.shortcuts[i] : ''));
    for (const k of Object.keys(s.accounts)) if (!['in', 'out', 'expired'].includes(s.accounts[k].status)) s.accounts[k] = { ...BLANK_ACC };
    for (const k of ['skills', 'mcp', 'rules', 'backups']) s[k] = uniqById(s[k]);
    s.mcp = s.mcp.map(m => ({ ...m, tools: uniqById(m.tools), status: ['running', 'stopped', 'error'].includes(m.status) ? m.status : 'stopped' }));
    return s;
  } catch { return DEFAULTS; }
}

function useTimers() {
  const ref = useRef(new Set());
  useEffect(() => { const set = ref.current; return () => { set.forEach(clearTimeout); set.clear(); }; }, []);
  return useCallback((fn, ms) => {
    const id = setTimeout(() => { ref.current.delete(id); fn(); }, ms);
    ref.current.add(id);
    return id;
  }, []);
}

const Ctx = createContext(null);
const useS = () => useContext(Ctx);
const FilterCtx = createContext({ q: '', force: false });
function useHit(text) {
  const { q, force } = useContext(FilterCtx);
  return force || !q || low(text).includes(q);
}

/* ================================================================== primitives */
function Sw({ on, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled}
      className={`zs-sw ${on ? 'on' : ''}`} onClick={() => onChange && onChange(!on)}>
      <span className="toggle"><span /></span>
    </button>
  );
}

function LockTip() {
  return <Tip info={POLICY_TIP}><span className="zs-lock" aria-label="Locked by company policy"><I i={Lock} s={11} w={2.2} /></span></Tip>;
}

function Row({ icon, label, sub, find = '', lock, off, stack, children }) {
  const hit = useHit(`${typeof label === 'string' ? label : ''} ${typeof sub === 'string' ? sub : ''} ${find}`);
  if (!hit) return null;
  return (
    <div className={`zs-row zs-hit ${stack ? 'stack' : ''} ${off ? 'off' : ''}`}>
      <div className="zs-row-t">
        <span className="zs-row-l">{icon && <I i={icon} s={14} />}<span>{label}</span>{lock && <LockTip />}</span>
        {sub && <span className="zs-row-s">{sub}</span>}
      </div>
      {children != null && children !== false && <div className="zs-row-c">{children}</div>}
    </div>
  );
}

function SwRow({ on, onChange, lock, label, ...rest }) {
  return <Row label={label} lock={lock} {...rest}><Sw on={on} onChange={onChange} disabled={lock} label={typeof label === 'string' ? label : undefined} /></Row>;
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
  if (q) return null;
  return <div className={`zs-note ${warn ? 'warn' : ''}`}><I i={icon} s={14} /><div>{children}</div>{action}</div>;
}

function Select({ value, onChange, options, disabled, label }) {
  const opt = (o) => <option key={o.v} value={o.v}>{o.l}</option>;
  return (
    <select className="zs-select" value={value} disabled={disabled} aria-label={label} onChange={e => onChange(e.target.value)}>
      {options.map(o => (o.options ? <optgroup key={o.label} label={o.label}>{o.options.map(opt)}</optgroup> : opt(o)))}
    </select>
  );
}

function Seg({ value, onChange, options, cls = '', label }) {
  return (
    <div className={`seg ${cls}`} role="group" aria-label={label}>
      {options.map(o => (
        <button type="button" key={o.v} className={`${o.v === value ? 'on' : ''} ${o.c || ''}`} aria-pressed={o.v === value} title={o.t} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}

function Num({ value, onChange, min = 0, max = 9999, step = 1, unit, label, disabled }) {
  const [t, setT] = useState(String(value));
  useEffect(() => { setT(String(value)); }, [value]);
  const commit = () => {
    let n = parseFloat(String(t).replace(',', '.'));
    if (!Number.isFinite(n)) n = value;
    n = Math.min(max, Math.max(min, n));
    n = step >= 1 ? Math.round(n) : Math.round(n * 100) / 100;
    setT(String(n));
    if (n !== value) onChange(n);
  };
  return (
    <span className="zs-num">
      <input className="input num" type="text" inputMode="decimal" maxLength={8} value={t} disabled={disabled} aria-label={label}
        onChange={e => setT(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
      {unit && <span className="muted small">{unit}</span>}
    </span>
  );
}

function TextSetting({ value, onChange, label, mono, width = 220, max = 80 }) {
  const [t, setT] = useState(value);
  useEffect(() => { setT(value); }, [value]);
  const commit = () => { const v = clean(t); if (!v) { setT(value); return; } setT(v); if (v !== value) onChange(v); };
  return (
    <input className={`input ${mono ? 'zs-mono' : ''}`} style={{ width, maxWidth: '100%' }} value={t} maxLength={max} aria-label={label} spellCheck={false}
      onChange={e => setT(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
  );
}

function Chip({ on, onClick, children, check }) {
  return (
    <button type="button" className={`zs-chip ${on ? 'on' : ''}`} role={check ? 'checkbox' : undefined} aria-checked={check ? !!on : undefined}
      aria-pressed={check ? undefined : !!on} onClick={onClick}>
      {on && <I i={Check} s={12} w={2.4} />}{children}
    </button>
  );
}

function Empty({ icon = Info, title, children }) {
  return <div className="zs-empty"><I i={icon} s={20} /><b>{title}</b>{children}</div>;
}

function Err({ children }) {
  if (!children) return null;
  return <div className="zs-err" role="alert"><I i={CircleAlert} s={13} /><span>{children}</span></div>;
}

function Busy({ on, icon, children, ...p }) {
  return <button type="button" {...p} disabled={on || p.disabled}>{on ? <I i={LoaderCircle} s={14} className="spin" /> : icon ? <I i={icon} s={14} /> : null}{children}</button>;
}

// Editable list of short strings (paths, commands, branch names).
function StrList({ items, onChange, placeholder, mono, emptyText, noun = 'item', noSpaces }) {
  const [t, setT] = useState('');
  const [err, setErr] = useState('');
  const add = (e) => {
    e.preventDefault();
    const v = clean(t);
    if (!v) { setErr('Type something first.'); return; }
    if (v.length > 120) { setErr('Too long (120 characters at most).'); return; }
    if (noSpaces && /\s/.test(v)) { setErr('Spaces are not allowed here.'); return; }
    if (items.some(x => low(x) === low(v))) { setErr('That one is already in the list.'); return; }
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
                <button type="button" aria-label={`Remove ${x}`} onClick={() => onChange(items.filter(y => y !== x))}><I i={X} s={12} w={2.2} /></button>
              </span>
            ))}
          </div>
        )}
      <form className="zs-inrow" onSubmit={add}>
        <input className={`input ${err ? 'bad' : ''} ${mono ? 'zs-mono' : ''}`} value={t} maxLength={160} placeholder={placeholder} spellCheck={false}
          aria-label={`Add ${noun}`} onChange={e => { setT(e.target.value); if (err) setErr(''); }} />
        <button type="submit" className="btn sm"><I i={Plus} s={13} /> Add</button>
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

function Secret({ value, onChange, placeholder, bad, autoFocus, label }) {
  const [show, setShow] = useState(false);
  return (
    <div className="zs-inrow">
      <input className={`input zs-mono ${bad ? 'bad' : ''}`} type={show ? 'text' : 'password'} value={value} placeholder={placeholder} maxLength={512}
        autoFocus={autoFocus} autoComplete="off" spellCheck={false} aria-label={label} onChange={e => onChange(e.target.value)} />
      <button type="button" className="ibtn sm" aria-label={show ? 'Hide' : 'Show'} title={show ? 'Hide' : 'Show'} onClick={() => setShow(v => !v)}><I i={show ? EyeOff : Eye} s={15} /></button>
    </div>
  );
}

const Logo = ({ p }) => <span className="zs-logo" style={{ '--h': p.hue == null ? 210 : p.hue }}>{String(p.name || '?').charAt(0).toUpperCase()}</span>;

/* ================================================================== dialogs */
function ConfirmDialog({ d, onClose }) {
  const done = useRef(false);
  const yes = () => { if (done.current) return; done.current = true; onClose(); if (d.onYes) d.onYes(); };
  return (
    <Dialog title={d.title} onClose={onClose} onSubmit={yes} width={400}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button type="submit" autoFocus className={`btn sm ${d.danger ? 'danger' : 'primary'}`}>{d.label || 'Confirm'}</button></>}>
      <p className="zs-p">{d.body}</p>
    </Dialog>
  );
}

function SignInDialog({ p, onClose, onDone }) {
  const device = p.flow === 'device';
  const [phase, setPhase] = useState('open'); // open -> wait -> done, or paste -> check -> done
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const finished = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setPhase('done');
    doneRef.current(p.demoUser);
  }, [p.demoUser]);
  useEffect(() => {
    if (phase === 'open') { const t = setTimeout(() => setPhase('wait'), 900); return () => clearTimeout(t); }
    if (phase === 'wait') { const t = setTimeout(finish, 1500); return () => clearTimeout(t); }
    if (phase === 'check') { const t = setTimeout(finish, 800); return () => clearTimeout(t); }
    return undefined;
  }, [phase, finish]);
  const submit = () => {
    if (phase === 'done') { onClose(); return; }
    if (phase !== 'paste') return;
    const v = clean(code);
    if (!v) { setErr('Paste the code from the browser page first.'); return; }
    if (v.length < 6) { setErr('That code looks too short.'); return; }
    setErr(''); setPhase('check');
  };
  const step = (n, label, state) => (
    <div className={`zs-step ${state}`}>
      <span className="zs-step-ic">{state === 'done' ? <I i={Check} s={12} w={2.6} /> : state === 'now' ? <I i={LoaderCircle} s={12} className="spin" /> : n}</span>
      <span>{label}</span>
    </div>
  );
  const s1 = phase === 'open' ? 'now' : 'done';
  const s2 = phase === 'open' ? '' : phase === 'done' ? 'done' : 'now';
  return (
    <Dialog title={`Sign in to ${p.name}`} sub={p.plan} onClose={onClose} onSubmit={submit}
      actions={phase === 'done'
        ? <><div className="grow" /><button type="submit" autoFocus className="btn sm primary">Done</button></>
        : (
          <>
            {phase !== 'paste' && phase !== 'check' && !device && <button type="button" className="btn sm ghost" onClick={() => { setErr(''); setPhase('paste'); }}>Paste code instead</button>}
            {phase === 'paste' && <button type="button" className="btn sm ghost" onClick={() => setPhase('wait')}>Back to waiting</button>}
            <div className="grow" />
            <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
            {phase === 'paste' && <button type="submit" className="btn sm primary">Continue</button>}
          </>
        )}>
      {phase === 'done' ? (
        <div className="zs-success">
          <span className="zs-success-ic"><I i={Check} s={22} w={2.4} /></span>
          <b>Signed in as {p.demoUser}</b>
          <span className="zs-hint">{p.unlocks ? `Unlocked: ${p.unlocks}.` : 'Git features now use this account.'}</span>
        </div>
      ) : phase === 'paste' || phase === 'check' ? (
        <>
          <p className="zs-p">If the browser did not come back on its own, copy the code shown on the page and paste it here.</p>
          <Field label="Code from the browser" err={err}>
            <input className={`input zs-mono ${err ? 'bad' : ''}`} autoFocus value={code} maxLength={400} disabled={phase === 'check'} spellCheck={false} autoComplete="off"
              placeholder="Paste the code" onChange={e => { setCode(e.target.value); if (err) setErr(''); }} />
          </Field>
          {phase === 'check' && <div className="zs-step now"><span className="zs-step-ic"><I i={LoaderCircle} s={12} className="spin" /></span><span>Checking the code…</span></div>}
        </>
      ) : (
        <>
          {device && (
            <>
              <p className="zs-p">Enter this code on <b>{p.verifyUrl}</b>. The page opens with the code already filled in.</p>
              <div className="zs-code"><b>WDJB-MJHT</b><button type="button" className="btn sm" onClick={() => copyText('WDJB-MJHT', 'Code copied')}><I i={Copy} s={13} /> Copy</button></div>
            </>
          )}
          <div className="zs-steps">
            {step(1, 'Opening your browser…', s1)}
            {step(2, 'Waiting for approval…', s2)}
            {step(3, 'Saving the sign-in on this computer', '')}
          </div>
          <span className="zs-hint">Studio never sees your password. The sign-in is stored in your own auth file, not in the project.</span>
        </>
      )}
    </Dialog>
  );
}

function ApiKeyDialog({ p, replace, onClose, onSave }) {
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const later = useTimers();
  const submit = () => {
    if (busy) return;
    const k = key.trim();
    if (!k) { setErr('Paste your key first.'); return; }
    if (/\s/.test(k)) { setErr('A key cannot contain spaces or line breaks.'); return; }
    if (k.length < 20) { setErr('That key looks too short. Check that you copied all of it.'); return; }
    setErr(''); setBusy(true);
    later(() => { setKey(''); onSave(k.slice(-4)); }, 900);
  };
  return (
    <Dialog title={`${replace ? 'Replace' : 'Add'} ${p.name} key`} sub={p.env ? `Same as setting ${p.env}` : undefined} onClose={onClose} onSubmit={submit}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><Busy on={busy} type="submit" className="btn sm primary">{busy ? 'Validating…' : 'Validate & save'}</Busy></>}>
      <Field label="API key" err={err}>
        <Secret value={key} onChange={v => { setKey(v); if (err) setErr(''); }} placeholder="Paste the key" bad={!!err} autoFocus label="API key" />
      </Field>
      <div className="zs-note"><I i={ShieldCheck} s={14} /><div>The key is stored in your own auth file (<span className="zs-mono">{AUTH_FILE}</span>), never in the project and never in a chat. Studio only remembers the last four characters to show you which key is in use.</div></div>
    </Dialog>
  );
}

const isUrl = (v) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };

function LocalDialog({ p, acc, onClose, onSave }) {
  const [url, setUrl] = useState(acc.url || p.defUrl);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const later = useTimers();
  const submit = () => {
    if (busy) return;
    const u = url.trim();
    if (!u) { setErr('Enter the server address.'); return; }
    if (!isUrl(u)) { setErr('Use a full address that starts with http:// or https://'); return; }
    setErr(''); setBusy(true);
    later(() => onSave(u.replace(/\/+$/, '')), 700);
  };
  return (
    <Dialog title={`Connect ${p.name}`} sub="Runs on your own computer or network" onClose={onClose} onSubmit={submit}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><Busy on={busy} type="submit" className="btn sm primary">{busy ? 'Checking…' : 'Save connection'}</Busy></>}>
      <Field label="Server URL" err={err} hint={p.note}>
        <input className={`input zs-mono ${err ? 'bad' : ''}`} autoFocus value={url} maxLength={300} spellCheck={false} onChange={e => { setUrl(e.target.value); if (err) setErr(''); }} />
      </Field>
      <Field label="API key (optional)" hint="Only needed when the server was started with a key.">
        <Secret value={key} onChange={setKey} placeholder="Leave empty for none" label="Optional API key" />
      </Field>
    </Dialog>
  );
}

function CloudDialog({ p, onClose }) {
  const [state, setState] = useState('idle');
  const later = useTimers();
  const check = () => { if (state === 'busy') return; setState('busy'); later(() => setState('missing'), 1000); };
  return (
    <Dialog title={`Set up ${p.name}`} sub="Needs setup outside Studio" onClose={onClose} onSubmit={check} width={480}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Close</button><Busy on={state === 'busy'} type="submit" className="btn sm primary" icon={RefreshCw}>Check again</Busy></>}>
      <p className="zs-p">{p.intro}</p>
      {p.steps.map(st => (
        <div className="zs-inrow" key={st}>
          <input className="input zs-mono" readOnly value={st} aria-label="Command" onFocus={e => e.target.select()} />
          <button type="button" className="ibtn sm" aria-label="Copy command" title="Copy" onClick={() => copyText(st, 'Command copied')}><I i={Copy} s={14} /></button>
        </div>
      ))}
      <span className="zs-hint">Restart Studio after setting the variables so zot can see them.</span>
      {state === 'missing' && <Err>Not found yet: {p.missing} is not set in the environment Studio was started from.</Err>}
    </Dialog>
  );
}

function CustomDialog({ cur, onClose, onSave }) {
  const [name, setName] = useState(cur.name || '');
  const [baseUrl, setBaseUrl] = useState(cur.baseUrl || '');
  const [api, setApi] = useState(cur.api || 'openai');
  const [key, setKey] = useState('');
  const [e, setE] = useState({});
  const submit = () => {
    const n = name.trim(); const u = baseUrl.trim(); const k = key.trim();
    const er = {};
    if (!n) er.name = 'Give the provider a name.';
    else if (!/^[a-z0-9][a-z0-9-]{0,39}$/i.test(n)) er.name = 'Use letters, digits and dashes only (40 at most), for example my-company.';
    if (!u) er.url = 'Enter the base URL.';
    else if (!isUrl(u)) er.url = 'Use a full address that starts with http:// or https://';
    if (k && (/\s/.test(k) || k.length < 8)) er.key = 'That key looks too short or contains spaces.';
    setE(er);
    if (Object.keys(er).length) return;
    onSave({ status: 'in', name: n, baseUrl: u, api, last4: k ? k.slice(-4) : (cur.status === 'in' ? cur.last4 : '') });
  };
  return (
    <Dialog title="Custom provider" sub="Any OpenAI or Anthropic compatible endpoint" onClose={onClose} onSubmit={submit} width={480}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button type="submit" className="btn sm primary">Save provider</button></>}>
      <Field label="Name" err={e.name}><input className={`input ${e.name ? 'bad' : ''}`} autoFocus value={name} maxLength={60} placeholder="my-company" spellCheck={false} onChange={ev => setName(ev.target.value)} /></Field>
      <Field label="Base URL" err={e.url}><input className={`input zs-mono ${e.url ? 'bad' : ''}`} value={baseUrl} maxLength={300} placeholder="https://llm.mycompany.com/v1" spellCheck={false} onChange={ev => setBaseUrl(ev.target.value)} /></Field>
      <Field label="API format" hint="The format belongs to the provider, not to a single model."><Select value={api} onChange={setApi} options={API_FORMATS} label="API format" /></Field>
      <Field label="API key (optional)" err={e.key} hint="Stored in your own auth file, never in models.json or the project."><Secret value={key} onChange={setKey} placeholder="Leave empty for a keyless endpoint" bad={!!e.key} label="API key" /></Field>
    </Dialog>
  );
}

function SkillAddDialog({ skills, onClose, onAdd }) {
  const [from, setFrom] = useState('folder');
  const [src, setSrc] = useState('');
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [scope, setScope] = useState('user');
  const [e, setE] = useState({});
  const [busy, setBusy] = useState(false);
  const later = useTimers();
  const derive = (v) => clean(v).replace(/[\\/]+$/, '').split(/[\\/]/).pop().replace(/\.git$/i, '').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  const setSource = (v) => { setSrc(v); if (!touched) setName(derive(v)); };
  const submit = () => {
    if (busy) return;
    const s = src.trim(); const n = name.trim();
    const er = {};
    if (!s) er.src = from === 'folder' ? 'Choose the folder that contains SKILL.md.' : 'Enter the Git URL of the skill.';
    else if (from === 'git' && !/^(https?:\/\/|git@)\S+$/i.test(s)) er.src = 'Use a Git URL that starts with https:// or git@';
    else if (s.length > 300) er.src = 'That is too long.';
    if (!n) er.name = 'Give the skill a name.';
    else if (!/^[a-z0-9][a-z0-9-_]{0,59}$/i.test(n)) er.name = 'Use letters, digits, dashes and underscores (60 at most).';
    else if (skills.some(x => low(x.name) === low(n))) er.name = 'A skill with this name is already installed.';
    setE(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    later(() => onAdd({
      id: uid('skill'), name: n, source: scope, on: true, tools: ['read'],
      path: scope === 'project' ? `.zot\\skills\\${n}\\SKILL.md` : `${ZOT_HOME}\\skills\\${n}\\SKILL.md`,
      desc: from === 'git' ? `Installed from ${s}` : `Installed from the folder ${s}`,
    }), 900);
  };
  return (
    <Dialog title="Add skill" sub="A skill is a folder with one SKILL.md file" onClose={onClose} onSubmit={submit} width={480}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><Busy on={busy} type="submit" className="btn sm primary">{busy ? 'Installing…' : 'Add skill'}</Busy></>}>
      <Seg cls="full" value={from} label="Source" onChange={v => { setFrom(v); setSrc(''); setE({}); if (!touched) setName(''); }} options={[{ v: 'folder', l: 'From folder' }, { v: 'git', l: 'From Git URL' }]} />
      {from === 'folder' ? (
        <Field label="Folder" err={e.src}>
          <div className="zs-inrow">
            <input className={`input zs-mono ${e.src ? 'bad' : ''}`} autoFocus value={src} maxLength={320} placeholder="C:\path\to\skill" spellCheck={false} onChange={ev => setSource(ev.target.value)} />
            <button type="button" className="btn sm" onClick={() => setSource('C:\\Users\\you\\Downloads\\changelog-writer')}><I i={FolderOpen} s={13} /> Choose…</button>
          </div>
        </Field>
      ) : (
        <Field label="Git URL" err={e.src} hint="Only add skills from people you trust. A skill is instructions for the AI.">
          <input className={`input zs-mono ${e.src ? 'bad' : ''}`} autoFocus value={src} maxLength={320} placeholder="https://github.com/owner/skill-name" spellCheck={false} onChange={ev => setSource(ev.target.value)} />
        </Field>
      )}
      <Field label="Name" err={e.name}><input className={`input ${e.name ? 'bad' : ''}`} value={name} maxLength={80} placeholder="skill-name" spellCheck={false} onChange={ev => { setTouched(true); setName(ev.target.value); }} /></Field>
      <Field label="Install for"><Seg value={scope} onChange={setScope} label="Scope" options={[{ v: 'user', l: 'Me, all projects' }, { v: 'project', l: 'This project only' }]} /></Field>
    </Dialog>
  );
}

const SOURCE_BADGE = { 'built-in': 'info', user: '', project: 'accent' };

function SkillSheet({ id, onClose }) {
  const { s, put, say, open } = useS();
  const sk = s.skills.find(x => x.id === id);
  useEffect(() => { if (!sk) onClose(); }, [sk, onClose]);
  if (!sk) return null;
  const builtIn = sk.source === 'built-in';
  return (
    <Dialog sheet title={sk.name} sub={`${sk.source} skill`} onClose={onClose}
      actions={(
        <>
          <button type="button" className="btn sm" onClick={() => say(builtIn ? 'Built-in skills have no file to open' : `Opening ${sk.name}\\SKILL.md…`)}><I i={FileText} s={13} /> Open SKILL.md</button>
          <div className="grow" />
          <button type="button" className="btn sm danger-soft" disabled={builtIn} title={builtIn ? 'Built-in skills can only be turned off' : undefined}
            onClick={() => open({ type: 'confirm', title: `Remove ${sk.name}?`, body: 'The skill folder is removed from this computer. You can add it again later.', label: 'Remove skill', danger: true,
              onYes: () => { put('skills', l => l.filter(x => x.id !== sk.id)); say(`Removed skill ${sk.name}`); } })}><I i={Trash2} s={13} /> Remove</button>
        </>
      )}>
      <p className="zs-p">{sk.desc}</p>
      <div className="zs-card">
        <div className="zs-row"><div className="zs-row-t"><span className="zs-row-l">Enabled</span><span className="zs-row-s">Off skills are left out of the list zot shows the model.</span></div>
          <div className="zs-row-c"><Sw on={sk.on} label={`Enable ${sk.name}`} onChange={v => put('skills', l => l.map(x => (x.id === sk.id ? { ...x, on: v } : x)))} /></div></div>
      </div>
      <dl className="zs-kv">
        <dt>Source</dt><dd><span className={`zs-badge ${SOURCE_BADGE[sk.source] || ''}`}>{sk.source}</span></dd>
        <dt>Location</dt><dd className="zs-mono">{sk.path}</dd>
        <dt>Meant to use</dt><dd>{sk.tools.length ? sk.tools.join(', ') : 'No tools listed'}</dd>
        <dt>Loaded</dt><dd>On demand. Only the one-line description is sent with every request.</dd>
      </dl>
      {!builtIn && <button type="button" className="link" onClick={() => copyText(sk.path, 'Path copied')}><I i={Copy} s={12} /> Copy path</button>}
    </Dialog>
  );
}

function McpAddDialog({ servers, onClose, onAdd }) {
  const [name, setName] = useState('');
  const [transport, setTransport] = useState('stdio');
  const [target, setTarget] = useState('');
  const [env, setEnv] = useState([]);
  const [e, setE] = useState({});
  const norm = (v) => low(v).replace(/-/g, '_');
  const setVar = (id, patch) => setEnv(l => l.map(x => (x.id === id ? { ...x, ...patch } : x)));
  const submit = () => {
    const n = name.trim(); const t = clean(target);
    const er = {};
    if (!n) er.name = 'Give the server a name.';
    else if (!/^[A-Za-z0-9_-]{1,40}$/.test(n)) er.name = 'Use letters, digits, dashes and underscores only (40 at most).';
    else if (servers.some(x => norm(x.name) === norm(n))) er.name = 'A server with this name already exists.';
    if (!t) er.target = transport === 'stdio' ? 'Enter the command that starts the server.' : 'Enter the server URL.';
    else if (transport === 'http' && !isUrl(t)) er.target = 'Use a full address that starts with http:// or https://';
    else if (t.length > 300) er.target = 'That is too long.';
    const used = env.filter(v => v.k.trim() || v.v.trim());
    const names = used.map(v => v.k.trim());
    if (names.some(k => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k))) er.env = 'Variable names use letters, digits and underscores, and cannot start with a digit.';
    else if (new Set(names.map(low)).size !== names.length) er.env = 'Each variable name can be used once.';
    else if (used.some(v => !v.v.trim())) er.env = 'Every variable needs a value.';
    setE(er);
    if (Object.keys(er).length) return;
    onAdd({ id: uid('mcp'), name: n, transport, target: t, status: 'stopped', error: '', on: true, needsAuth: false, env: names,
      tools: [{ id: 'ping', desc: 'Check that the server responds', on: true }, { id: 'list_resources', desc: 'List what the server offers', on: true }] });
  };
  return (
    <Dialog title="Add MCP server" sub="Servers can run programs and make network requests, so add only ones you trust" onClose={onClose} onSubmit={submit} width={500}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button type="submit" className="btn sm primary">Add server</button></>}>
      <Field label="Name" err={e.name}><input className={`input ${e.name ? 'bad' : ''}`} autoFocus value={name} maxLength={60} placeholder="sentry" spellCheck={false} onChange={ev => setName(ev.target.value)} /></Field>
      <Field label="Type"><Seg value={transport} label="Transport" onChange={v => { setTransport(v); setE({}); }} options={[{ v: 'stdio', l: 'Local command (stdio)' }, { v: 'http', l: 'Remote URL (http)' }]} /></Field>
      <Field label={transport === 'stdio' ? 'Command' : 'URL'} err={e.target}>
        <input className={`input zs-mono ${e.target ? 'bad' : ''}`} value={target} maxLength={320} spellCheck={false}
          placeholder={transport === 'stdio' ? 'npx -y @sentry/mcp-server' : 'https://example.com/mcp'} onChange={ev => setTarget(ev.target.value)} />
      </Field>
      <Field label="Environment variables" err={e.env} hint="Values are passed to the server only. Studio keeps the names and never shows the values again.">
        {env.map(v => (
          <div className="zs-inrow" key={v.id}>
            <input className="input zs-mono" style={{ flex: '0 1 40%' }} value={v.k} maxLength={64} placeholder="NAME" spellCheck={false} aria-label="Variable name" onChange={ev => setVar(v.id, { k: ev.target.value })} />
            <input className="input zs-mono" type={v.show ? 'text' : 'password'} value={v.v} maxLength={512} placeholder="value" autoComplete="off" spellCheck={false} aria-label="Variable value" onChange={ev => setVar(v.id, { v: ev.target.value })} />
            <button type="button" className="ibtn sm" aria-label={v.show ? 'Hide value' : 'Show value'} onClick={() => setVar(v.id, { show: !v.show })}><I i={v.show ? EyeOff : Eye} s={14} /></button>
            <button type="button" className="ibtn sm danger" aria-label="Remove variable" onClick={() => setEnv(l => l.filter(x => x.id !== v.id))}><I i={Trash2} s={14} /></button>
          </div>
        ))}
        <div><button type="button" className="btn sm" disabled={env.length >= 12} onClick={() => setEnv(l => [...l, { id: uid('env'), k: '', v: '', show: false }])}><I i={Plus} s={13} /> Add variable</button></div>
      </Field>
    </Dialog>
  );
}

function McpLogDialog({ m, busy, onClose }) {
  const lines = [
    `[12:01:04] ${m.transport === 'stdio' ? `spawn ${m.target}` : `connect ${m.target}`}`,
    m.status === 'error' ? '[12:01:05] 401 Unauthorized' : '[12:01:05] initialize ok (protocol 2025-06-18)',
    m.status === 'error' ? `[12:01:05] error: ${m.error || 'connection failed'}` : `[12:01:05] tools/list returned ${m.tools.length} tool${m.tools.length === 1 ? '' : 's'}`,
    m.status === 'stopped' ? '[12:01:06] server is turned off, not connected' : m.status === 'error' ? '[12:01:06] giving up, waiting for sign-in' : '[12:01:06] ready',
    busy ? '[now] restarting…' : null,
  ].filter(Boolean).join('\n');
  return (
    <Dialog title={`Log: ${m.name}`} sub="Last start, newest line at the bottom" onClose={onClose} width={520}
      actions={<><button type="button" className="btn sm" onClick={() => copyText(lines, 'Log copied')}><I i={Copy} s={13} /> Copy</button><div className="grow" /><button type="button" autoFocus className="btn sm" onClick={onClose}>Close</button></>}>
      <pre className="zs-pre">{lines}</pre>
    </Dialog>
  );
}

function ReviewDialog({ rules, onClose, onDone }) {
  const [rm, setRm] = useState(() => new Set());
  const toggle = (id, remove) => setRm(prev => { const n = new Set(prev); if (remove) n.add(id); else n.delete(id); return n; });
  const done = useRef(false);
  const submit = () => { if (done.current) return; done.current = true; onDone([...rm]); };
  return (
    <Dialog title="Review your rules" sub="zot 0.4.86 and Opus 5.5 are newer than these rules" onClose={onClose} onSubmit={submit} width={560}
      actions={<><span className="zs-hint">Keep {rules.length - rm.size}, remove {rm.size}</span><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Later</button><button type="submit" className="btn sm primary">Finish review</button></>}>
      <p className="zs-p">Keep a rule if it describes a result you still want. Remove it if it tells the AI how to do something, because newer models usually know a better way.</p>
      {rules.length === 0
        ? <Empty icon={ScrollText} title="No rules to review">Finishing marks this version as reviewed.</Empty>
        : (
          <div>
            {rules.map(r => (
              <div key={r.id} className={`zs-review ${rm.has(r.id) ? 'rm' : ''}`}>
                <span><span>{r.goal}</span><small>Checked by: {r.check}</small></span>
                <Seg cls="xs" value={rm.has(r.id) ? 'rm' : 'keep'} onChange={v => toggle(r.id, v === 'rm')} label={`Decision for rule: ${r.goal}`} options={[{ v: 'keep', l: 'Keep' }, { v: 'rm', l: 'Remove' }]} />
              </div>
            ))}
          </div>
        )}
    </Dialog>
  );
}

function RuleAddDialog({ rules, version, onClose, onAdd }) {
  const [goal, setGoal] = useState('');
  const [check, setCheck] = useState('');
  const [e, setE] = useState({});
  const submit = () => {
    const g = clean(goal); const c = clean(check);
    const er = {};
    if (!g) er.goal = 'Describe the result you want.';
    else if (g.length > 200) er.goal = 'Keep it under 200 characters.';
    else if (rules.some(r => low(r.goal) === low(g))) er.goal = 'This rule already exists.';
    if (!c) er.check = 'Say how Studio can verify it.';
    else if (c.length > 120) er.check = 'Keep it under 120 characters.';
    setE(er);
    if (Object.keys(er).length) return;
    onAdd({ id: uid('rule'), goal: g, check: c, since: `v${version}` });
  };
  return (
    <Dialog title="Add rule" sub="Write the goal and the check, not the recipe" onClose={onClose} onSubmit={submit} width={480}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button type="submit" className="btn sm primary">Add rule</button></>}>
      <Field label="Goal" err={e.goal} hint="Example: Forms can be completed with the keyboard only.">
        <input className={`input ${e.goal ? 'bad' : ''}`} autoFocus value={goal} maxLength={240} onChange={ev => setGoal(ev.target.value)} />
      </Field>
      <Field label="How it is checked" err={e.check} hint="Example: Accessibility check">
        <input className={`input ${e.check ? 'bad' : ''}`} value={check} maxLength={140} onChange={ev => setCheck(ev.target.value)} />
      </Field>
    </Dialog>
  );
}

function FileDialog({ f, onClose, say }) {
  const body = f.id === 'global'
    ? '# Global rules\n\n- Diagnose before acting and report measured numbers.\n- Keep answers short and substantive.\n- Never put secrets in code, commits or chat.\n- Shell on this machine is cmd /C: no double quotes in commands.'
    : '# Project rules\n\n- Use the package manager that matches the lockfile.\n- Every tenant page must pass the responsive, SEO and accessibility checks.\n- Never start the dev server yourself. Studio owns it.\n- Commit messages: tenant prefix, then what changed.';
  return (
    <Dialog title={`${f.scope} AGENTS.md`} sub={f.path} onClose={onClose} width={540}
      actions={<><button type="button" className="btn sm" onClick={() => copyText(f.path, 'Path copied')}><I i={Copy} s={13} /> Copy path</button><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Close</button><button type="button" autoFocus className="btn sm primary" onClick={() => { say(`Opening ${f.scope.toLowerCase()} AGENTS.md in your editor…`); onClose(); }}>Open in editor</button></>}>
      <pre className="zs-pre">{body}</pre>
      <span className="zs-hint">Read-only preview. Last edited {f.edited}, {f.size}.</span>
    </Dialog>
  );
}

function DeleteAllDialog({ onClose, onYes }) {
  const [t, setT] = useState('');
  const [err, setErr] = useState('');
  const done = useRef(false);
  const submit = () => {
    if (t.trim() !== 'DELETE') { setErr('Type DELETE in capital letters to confirm.'); return; }
    if (done.current) return; done.current = true; onYes();
  };
  return (
    <Dialog title="Delete all local data?" sub="This cannot be undone" onClose={onClose} onSubmit={submit} width={440}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button type="submit" className="btn sm danger" disabled={t.trim() !== 'DELETE'}>Delete everything</button></>}>
      <p className="zs-p">All chats, backups and the cache on this computer are removed. Your projects, Git history and sign-ins are not touched.</p>
      <Field label="Type DELETE to confirm" err={err}>
        <input className={`input zs-mono ${err ? 'bad' : ''}`} autoFocus value={t} maxLength={20} spellCheck={false} autoComplete="off" onChange={e => { setT(e.target.value); if (err) setErr(''); }} />
      </Field>
    </Dialog>
  );
}

function ReportDialog({ onClose, onSend }) {
  const [t, setT] = useState('');
  const [logs, setLogs] = useState(true);
  const [err, setErr] = useState('');
  const submit = () => { if (clean(t).length < 10) { setErr('Describe what happened in at least a few words.'); return; } onSend(); };
  return (
    <Dialog title="Report a problem" sub="Goes to your workspace admin, not to a public tracker" onClose={onClose} onSubmit={submit} width={480}
      actions={<><div className="grow" /><button type="button" className="btn sm" onClick={onClose}>Cancel</button><button type="submit" className="btn sm primary">Send report</button></>}>
      <Field label="What happened?" err={err}>
        <textarea className={`input ${err ? 'bad' : ''}`} autoFocus value={t} maxLength={2000} rows={4} placeholder="What did you do, what did you expect, what happened instead?" onChange={e => { setT(e.target.value); if (err) setErr(''); }} />
      </Field>
      <div className="zs-card"><div className="zs-row"><div className="zs-row-t"><span className="zs-row-l">Attach system info and recent logs</span><span className="zs-row-s">Secrets are redacted before anything is attached.</span></div><div className="zs-row-c"><Sw on={logs} onChange={setLogs} label="Attach logs" /></div></div></div>
    </Dialog>
  );
}

function PolicyDialog({ onClose }) {
  const rows = [
    ['Never force-push', 'Locked on', 'Git & GitHub safety'],
    ['Redact secrets in chats and logs', 'Locked on', 'Team & security'],
    ['Usage telemetry', 'Locked off', 'Team & security'],
  ];
  return (
    <Dialog title="Workspace policy" sub="Acme workspace, policy v3, updated Nov 20 by Alex Morgan" onClose={onClose} width={500}
      actions={<><div className="grow" /><button type="button" autoFocus className="btn sm" onClick={onClose}>Close</button></>}>
      <p className="zs-p">These settings are the same for everyone in the workspace. Everything else on this computer is yours to change.</p>
      <div className="zs-card zs-table">
        {rows.map(r => <div className="zs-tr" key={r[0]}><span className="c-what">{r[0]}</span><span className="zs-badge warn"><I i={Lock} s={10} w={2.4} /> {r[1]}</span><span className="c-when">{r[2]}</span></div>)}
      </div>
    </Dialog>
  );
}

/* ================================================================== 1. accounts */
function ProvCard({ p, kind }) {
  const { s, open, setAcc, say } = useS();
  const acc = s.accounts[p.id] || BLANK_ACC;
  const hit = useHit(`${p.name} ${p.vendor || ''} ${p.plan || ''} ${p.env || ''}`);
  if (!hit) return null;
  const isIn = acc.status === 'in'; const expired = acc.status === 'expired';
  const signIn = () => open({ type: kind === 'sub' ? 'signin' : kind === 'key' ? 'apikey' : 'local', p, replace: isIn });
  const outLabel = kind === 'sub' ? 'Sign out' : kind === 'key' ? 'Remove key' : 'Disconnect';
  const signOut = () => open({
    type: 'confirm', title: `${outLabel}: ${p.name}?`, label: outLabel, danger: true,
    body: kind === 'sub' ? `Chats that use ${p.name} models will stop until you sign in again. Your chats stay on this computer.` : kind === 'key' ? 'The key is removed from your auth file. Chats using this provider will stop until you add a key again.' : 'Studio forgets the server address. The server itself keeps running.',
    onYes: () => { setAcc(p.id, { ...BLANK_ACC }); say(kind === 'sub' ? `Signed out of ${p.name}` : kind === 'key' ? `${p.name} key removed` : `${p.name} disconnected`); },
  });
  const status = isIn
    ? (kind === 'sub' ? `Signed in as ${acc.user || 'your account'}` : kind === 'key' ? `Key saved, ends in ${acc.last4 || '****'}` : `Connected to ${acc.url || p.defUrl}`)
    : expired ? 'Expired. Sign in again to keep using it.' : 'Not connected';
  return (
    <div className={`zs-prov zs-hit ${isIn ? 'in' : ''}`}>
      <div className="zs-prov-h">
        <Logo p={p} />
        <div className="zs-prov-n"><b title={p.name}>{p.name}</b><span>{kind === 'sub' ? `${p.vendor} · ${p.plan}` : kind === 'key' ? 'API key, pay per use' : 'Local server, free'}</span></div>
      </div>
      <div className="zs-prov-st"><span className={`zs-dot ${isIn ? 'ok' : expired ? 'warn' : ''}`} /><span title={status}>{status}</span></div>
      {isIn && <div className="zs-prov-meta"><span>Last used: {acc.lastUsed || 'not yet'}</span><span>Unlocks: {p.unlocks}</span></div>}
      <div className="zs-prov-a">
        {isIn ? (
          <>
            <button type="button" className="btn sm" onClick={signOut}>{outLabel}</button>
            {kind !== 'sub' && <button type="button" className="btn sm ghost" onClick={signIn}>{kind === 'key' ? 'Replace key' : 'Change URL'}</button>}
          </>
        ) : expired ? (
          <>
            <button type="button" className="btn sm primary" onClick={signIn}><I i={RefreshCw} s={13} /> Reconnect</button>
            <button type="button" className="btn sm ghost" onClick={signOut}>{outLabel}</button>
          </>
        ) : (
          <button type="button" className={`btn sm ${kind === 'sub' ? 'primary' : ''}`} onClick={signIn}>{kind === 'sub' ? 'Sign in' : kind === 'key' ? <><I i={KeyRound} s={13} /> Add key</> : <><I i={Server} s={13} /> Connect</>}</button>
        )}
      </div>
    </div>
  );
}

function MoreItem({ p }) {
  const { s, open, setAcc, say } = useS();
  const acc = s.accounts[p.id] || BLANK_ACC;
  const isIn = acc.status === 'in';
  return (
    <div className="zs-item">
      <div className="zs-item-m">
        <div className="zs-item-n"><b title={p.name}>{p.name}</b>{isIn && <span className="zs-badge ok">Key ends in {acc.last4 || '****'}</span>}</div>
        <span className="zs-item-d one zs-mono">{p.env}</span>
      </div>
      <div className="zs-item-a">
        {isIn
          ? <button type="button" className="btn sm" onClick={() => open({ type: 'confirm', title: `Remove key: ${p.name}?`, label: 'Remove key', danger: true, body: 'The key is removed from your auth file.', onYes: () => { setAcc(p.id, { ...BLANK_ACC }); say(`${p.name} key removed`); } })}>Remove key</button>
          : <button type="button" className="btn sm" onClick={() => open({ type: 'apikey', p })}><I i={KeyRound} s={13} /> Add key</button>}
      </div>
    </div>
  );
}

function AccountsSection() {
  const { s, open, setAcc, put, say } = useS();
  const [mq, setMq] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const { q } = useContext(FilterCtx);
  const gh = s.accounts.gh || BLANK_ACC;
  const count = Object.values(s.accounts).filter(a => a.status === 'in').length + (s.custom.status === 'in' ? 1 : 0);
  const term = low(clean(mq));
  const more = MORE_PROVIDERS.filter(p => (!term || low(`${p.name} ${p.env} ${p.id}`).includes(term)) && (!q || low(`${p.name} ${p.env}`).includes(q) || low('more providers api key').includes(q)));
  const showMore = moreOpen || !!q;
  const moreHit = useHit(`more providers api key ${MORE_PROVIDERS.map(p => p.name).join(' ')}`);
  const custom = s.custom;
  return (
    <>
      <Note icon={ShieldCheck}><b>{count} connected.</b> One click signs you in. Sign-ins and keys are stored in your own auth file on this computer (<span className="zs-mono">{AUTH_FILE}</span>), never in a project and never shared with teammates.</Note>
      <Group title="Subscriptions" sub="Use the plan you already pay for. No API key needed.">
        <div className="zs-provs">{SUBSCRIPTIONS.map(p => <ProvCard key={p.id} p={p} kind="sub" />)}</div>
      </Group>
      <Group title="GitHub for Git features" sub="Used for pull requests, checks and pushing. Separate from GitHub Copilot.">
        <Hit find="github gh account git sign in switch account" className="zs-card">
          <div className="zs-item">
            <span className="zs-item-ic"><I i={Github} s={15} /></span>
            <div className="zs-item-m">
              <div className="zs-item-n"><b>{gh.status === 'in' ? gh.user || 'GitHub account' : 'GitHub'}</b>{gh.status === 'in' ? <span className="zs-badge ok">Signed in via gh</span> : <span className="zs-badge">Not connected</span>}</div>
              <span className="zs-item-d one">{gh.status === 'in' ? `Last used: ${gh.lastUsed || 'not yet'}` : 'Without it you can still commit locally, but not push or open pull requests.'}</span>
            </div>
            <div className="zs-item-a">
              {gh.status === 'in' ? (
                <>
                  <button type="button" className="btn sm ghost" onClick={() => open({ type: 'signin', p: GH })}>Switch account</button>
                  <button type="button" className="btn sm" onClick={() => open({ type: 'confirm', title: 'Sign out of GitHub?', label: 'Sign out', danger: true, body: 'Push, pull requests and checks stop working until you sign in again.', onYes: () => { setAcc('gh', { ...BLANK_ACC }); say('Signed out of GitHub'); } })}>Sign out</button>
                </>
              ) : <button type="button" className="btn sm primary" onClick={() => open({ type: 'signin', p: GH })}>Sign in</button>}
            </div>
          </div>
        </Hit>
      </Group>
      <Group title="API keys" sub="Pay per use with a key from the provider.">
        <div className="zs-provs">{KEY_PROVIDERS.map(p => <ProvCard key={p.id} p={p} kind="key" />)}</div>
      </Group>
      {moreHit && (
        <section className="zs-group">
          <div className="zs-card zs-hit">
            <div className="zs-item">
              <div className="zs-item-m"><div className="zs-item-n"><b>More providers</b><span className="zs-badge">{MORE_PROVIDERS.length}</span></div><span className="zs-item-d one">Cerebras, Together AI, Fireworks, Hugging Face, OpenCode and others.</span></div>
              <div className="zs-item-a"><button type="button" className="btn sm ghost" aria-expanded={showMore} onClick={() => setMoreOpen(v => !v)}>{showMore ? 'Hide' : 'Show'} <I i={showMore ? ChevronDown : ChevronRight} s={13} /></button></div>
            </div>
            {showMore && (
              <div className="zs-sub">
                <label className="search-in"><I i={Search} s={14} /><input value={mq} maxLength={60} placeholder="Search providers" aria-label="Search more providers" onChange={e => setMq(e.target.value)} /></label>
                <div className="zs-card zs-scrollbox">
                  {more.length === 0 ? <Empty icon={Search} title="No provider matches">Try a shorter name, or add it as a custom provider below.</Empty> : more.map(p => <MoreItem key={p.id} p={p} />)}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
      <Group title="Local servers" sub="Models that run on your own computer. Nothing leaves the machine.">
        <div className="zs-provs">{LOCAL_PROVIDERS.map(p => <ProvCard key={p.id} p={p} kind="local" />)}</div>
      </Group>
      <Group title="Cloud platforms" sub="Set up through your cloud account instead of a pasted key.">
        <div className="zs-provs">
          {CLOUD_PROVIDERS.map(p => (
            <Hit key={p.id} find={`${p.name} cloud needs setup`} className="zs-prov">
              <div className="zs-prov-h"><Logo p={p} /><div className="zs-prov-n"><b>{p.name}</b><span>Cloud account</span></div><span className="zs-badge warn">Needs setup</span></div>
              <div className="zs-prov-st"><span className="zs-dot" /><span>Not configured on this computer</span></div>
              <div className="zs-prov-a"><button type="button" className="btn sm" onClick={() => open({ type: 'cloud', p })}><I i={Cloud} s={13} /> Setup steps</button></div>
            </Hit>
          ))}
        </div>
      </Group>
      <Group title="Custom provider" sub="A company gateway or any compatible endpoint.">
        <Hit find="custom provider base url api format gateway" className="zs-card">
          <div className="zs-item">
            <span className="zs-item-ic"><I i={Terminal} s={15} /></span>
            <div className="zs-item-m">
              <div className="zs-item-n"><b title={custom.name}>{custom.status === 'in' ? custom.name : 'No custom provider'}</b>{custom.status === 'in' && <span className="zs-badge ok">Connected</span>}</div>
              <span className="zs-item-d one">{custom.status === 'in' ? `${custom.baseUrl} · ${(API_FORMATS.find(f => f.v === custom.api) || API_FORMATS[0]).l}${custom.last4 ? ` · key ends in ${custom.last4}` : ' · no key'}` : 'Needs a base URL and the API format it speaks.'}</span>
            </div>
            <div className="zs-item-a">
              <button type="button" className="btn sm" onClick={() => open({ type: 'custom' })}>{custom.status === 'in' ? 'Edit' : <><I i={Plus} s={13} /> Add</>}</button>
              {custom.status === 'in' && <button type="button" className="ibtn sm danger" aria-label="Remove custom provider" title="Remove" onClick={() => open({ type: 'confirm', title: `Remove ${custom.name}?`, label: 'Remove provider', danger: true, body: 'The provider and its key are removed from this computer.', onYes: () => { put('custom', DEFAULTS.custom); say('Custom provider removed'); } })}><I i={Trash2} s={14} /></button>}
            </div>
          </div>
        </Hit>
      </Group>
    </>
  );
}

/* ================================================================== 2. models */
function ModelsSection() {
  const { s, up, put, say } = useS();
  const m = s.models;
  const def = findModel(m.def) || MODELS[0];
  const efforts = def.noThinking ? [] : def.group.efforts;
  const effort = efforts.includes(m.effort) ? m.effort : def.group.defaultEffort;
  const setDef = (id) => {
    const nm = findModel(id) || MODELS[0];
    up('models', { def: nm.id, effort: nm.group.efforts.includes(m.effort) ? m.effort : nm.group.defaultEffort, fallback: m.fallback === nm.id ? '' : m.fallback });
  };
  const fbOpts = [{ v: '', l: 'None, ask me what to do' }, ...MODEL_OPTS.map(g => ({ ...g, options: g.options.filter(o => o.v !== def.id) }))];
  const setSlot = (i, v) => put('shortcuts', l => l.map((x, j) => (j === i ? v : x)));
  const hidden = s.disabledProviders;
  return (
    <>
      <Group title="Defaults for new chats">
        <div className="zs-card">
          <Row icon={Cpu} label="Default model" sub={`${def.desc}. Context ${def.ctx}.`} find="default model"><Select value={def.id} onChange={setDef} options={MODEL_OPTS} label="Default model" /></Row>
          <Row icon={Gauge} label="Default effort" sub={def.noThinking ? 'This model has no adjustable thinking.' : (EFFORT_INFO[effort] || {}).hint} find="default effort reasoning thinking">
            {def.noThinking ? <span className="zs-badge">Not adjustable</span>
              : <Select value={effort} onChange={v => up('models', { effort: v })} label="Default effort" options={efforts.map(e => ({ v: e, l: (EFFORT_INFO[e] || { label: e }).label }))} />}
          </Row>
          <Row icon={RotateCcw} label="Fallback model" sub="Used when the main model is rate limited, down or your sign-in expired. Your message is retried, nothing is lost." find="fallback model fails">
            <Select value={m.fallback === def.id ? '' : m.fallback} onChange={v => up('models', { fallback: v })} options={fbOpts} label="Fallback model" />
          </Row>
        </div>
      </Group>
      <Group title="Model shortcuts" sub="Press Ctrl+1 to Ctrl+9 in the message box to switch model instantly."
        actions={<button type="button" className="btn sm ghost" disabled={s.shortcuts.every(x => !x)} onClick={() => { put('shortcuts', Array(9).fill('')); say('All model shortcuts cleared'); }}>Clear all</button>}>
        <Hit find="model shortcuts ctrl+1 ctrl+9 slot assign clear" className="zs-card zs-table">
          {s.shortcuts.map((v, i) => (
            <div className="zs-tr" key={i}>
              <span className="c-slot"><Kbd>Ctrl {i + 1}</Kbd></span>
              <span className="c-what"><Select value={findModel(v) ? v : ''} onChange={x => setSlot(i, x)} label={`Model for Ctrl ${i + 1}`} options={[{ v: '', l: 'Empty slot' }, ...MODEL_OPTS]} /></span>
              <span className="c-act"><button type="button" className="ibtn sm" disabled={!v} aria-label={`Clear slot ${i + 1}`} title="Clear" onClick={() => setSlot(i, '')}><I i={X} s={14} /></button></span>
            </div>
          ))}
        </Hit>
      </Group>
      <Group title="Behaviour">
        <div className="zs-card">
          <SwRow label="Show reasoning" sub="Shows a short live trail of the model's thinking above each answer. Does not change how hard it thinks." on={m.showReasoning} onChange={v => up('models', { showReasoning: v })} />
          <Row label="Auto-compact threshold" sub="When a long chat fills this share of the model's memory, zot condenses the older part so the chat can go on." find="auto-compact threshold context 70 80 85 90 off">
            <Seg value={m.autoCompact} onChange={v => up('models', { autoCompact: v })} label="Auto-compact threshold"
              options={[{ v: 'off', l: 'Off' }, { v: '70', l: '70%' }, { v: '80', l: '80%' }, { v: '85', l: '85%' }, { v: '90', l: '90%' }]} />
          </Row>
          <SwRow label="Hide speculative models" sub="Leaves experimental and preview models out of the model menu." on={m.hideSpeculative} onChange={v => up('models', { hideSpeculative: v })} />
        </div>
      </Group>
      <Group title="Hide providers" sub="Hidden providers disappear from the model menu and are never contacted, even if you are signed in.">
        <div className="zs-card">
          {HIDEABLE_PROVIDERS.map(p => {
            const off = hidden.includes(p.id);
            const blocksDefault = off && (p.id === 'anthropic' ? def.group.id === 'claude' : p.id === 'openai-codex' ? def.group.id === 'openai' : p.id === 'google' ? def.group.id === 'google' : false);
            return (
              <SwRow key={p.id} label={`Hide ${p.name}`} find="hide providers disabled" sub={blocksDefault ? 'Your default model comes from this provider. Pick another default or show it again.' : undefined}
                on={off} onChange={v => put('disabledProviders', l => (v ? [...l.filter(x => x !== p.id), p.id] : l.filter(x => x !== p.id)))} />
            );
          })}
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 3. skills */
function SkillsSection() {
  const { s, put, open, say } = useS();
  const [sq, setSq] = useState('');
  const [src, setSrc] = useState('all');
  const term = low(clean(sq));
  const list = s.skills.filter(k => (src === 'all' || k.source === src) && (!term || low(`${k.name} ${k.desc}`).includes(term)));
  const onCount = s.skills.filter(k => k.on).length;
  const setOn = (id, v) => put('skills', l => l.map(x => (x.id === id ? { ...x, on: v } : x)));
  const remove = (k) => open({ type: 'confirm', title: `Remove ${k.name}?`, label: 'Remove skill', danger: true, body: 'The skill folder is removed from this computer. You can add it again later.',
    onYes: () => { put('skills', l => l.filter(x => x.id !== k.id)); say(`Removed skill ${k.name}`); } });
  return (
    <>
      <Note icon={Sparkles}>A skill is a short instruction set for one kind of job. zot only sees each skill's one-line description until it needs the full text, so having many skills costs almost nothing.</Note>
      <Group title="Installed skills" sub={`${onCount} of ${s.skills.length} on`}>
        <Hit find={`installed skills add skill ${s.skills.map(k => `${k.name} ${k.desc}`).join(' ')}`} className="zs-toolbar">
          <label className="search-in"><I i={Search} s={14} /><input value={sq} maxLength={60} placeholder="Search skills" aria-label="Search skills" onChange={e => setSq(e.target.value)} /></label>
          <Seg value={src} onChange={setSrc} label="Filter by source" options={[{ v: 'all', l: 'All' }, { v: 'built-in', l: 'Built-in' }, { v: 'user', l: 'User' }, { v: 'project', l: 'Project' }]} />
          <button type="button" className="btn sm primary" onClick={() => open({ type: 'skillAdd' })}><I i={Plus} s={13} /> Add skill</button>
        </Hit>
        <div className="zs-card">
          {s.skills.length === 0 ? <Empty icon={Sparkles} title="No skills installed">Add one from a folder or a Git URL.</Empty>
            : list.length === 0 ? <Empty icon={Search} title="No skills match"><button type="button" className="link" onClick={() => { setSq(''); setSrc('all'); }}>Clear the filter</button></Empty>
              : list.map(k => (
                <div key={k.id} className={`zs-item ${k.on ? '' : 'off'}`}>
                  <span className="zs-item-ic"><I i={Sparkles} s={14} /></span>
                  <div className="zs-item-m">
                    <div className="zs-item-n"><b title={k.name}>{k.name}</b><span className={`zs-badge ${SOURCE_BADGE[k.source] || ''}`}>{k.source}</span></div>
                    <span className="zs-item-d" title={k.desc}>{k.desc}</span>
                  </div>
                  <div className="zs-item-a">
                    <Sw on={k.on} onChange={v => setOn(k.id, v)} label={`Enable ${k.name}`} />
                    <button type="button" className="ibtn sm" aria-label={`Details for ${k.name}`} title="Details" onClick={() => open({ type: 'skillView', id: k.id })}><I i={ChevronRight} s={15} /></button>
                    <button type="button" className="ibtn sm danger" disabled={k.source === 'built-in'} aria-label={`Remove ${k.name}`} title={k.source === 'built-in' ? 'Built-in skills can only be turned off' : 'Remove'} onClick={() => remove(k)}><I i={Trash2} s={14} /></button>
                  </div>
                </div>
              ))}
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 4. mcp */
function McpSection() {
  const { s, put, open, say, run, busy } = useS();
  const [exp, setExp] = useState(null);
  const patch = (id, fn) => put('mcp', l => l.map(x => (x.id === id ? { ...x, ...fn(x) } : x)));
  const settle = (id) => patch(id, x => (!x.on ? { status: 'stopped' } : x.needsAuth ? { status: 'error', error: x.error || 'Sign-in required.' } : { status: 'running', error: '' }));
  const start = (m, msg) => run(`mcp:${m.id}`, 1000, () => { settle(m.id); if (msg) say(msg); });
  const toggle = (m, v) => {
    if (v) { patch(m.id, () => ({ on: true })); start(m); } else patch(m.id, () => ({ on: false, status: 'stopped' }));
  };
  const restart = (m) => { if (!m.on) { say(`Turn ${m.name} on first`); return; } start(m, m.needsAuth ? `${m.name} still needs sign-in` : `${m.name} restarted`); };
  const reconnect = (m) => { patch(m.id, () => ({ needsAuth: false, error: '', on: true })); run(`mcp:${m.id}`, 1200, () => { settle(m.id); say(`${m.name} reconnected`); }); };
  const remove = (m) => open({ type: 'confirm', title: `Remove ${m.name}?`, label: 'Remove server', danger: true, body: 'zot loses access to the tools of this server. The entry is removed from your mcp.json.',
    onYes: () => { put('mcp', l => l.filter(x => x.id !== m.id)); say(`Removed MCP server ${m.name}`); } });
  const running = s.mcp.filter(m => m.on && m.status === 'running').length;
  return (
    <>
      <Note icon={Plug}>MCP servers give zot extra tools, for example a real browser or your GitHub. They start with Studio and are <b>not</b> limited by the project-folder jail, so add only servers you trust and turn off tools you do not need.</Note>
      <Group title="Servers" sub={`${running} running, ${s.mcp.length} configured`}
        actions={<button type="button" className="btn sm primary" onClick={() => open({ type: 'mcpAdd' })}><I i={Plus} s={13} /> Add server</button>}>
        <Hit find={`servers add server mcp ${s.mcp.map(m => `${m.name} ${m.transport}`).join(' ')}`} className="zs-card">
          {s.mcp.length === 0 ? <Empty icon={Plug} title="No MCP servers">Add one to give zot more tools.</Empty> : s.mcp.map(m => {
            const starting = !!busy[`mcp:${m.id}`];
            const st = starting ? 'warn' : m.status === 'running' ? 'ok' : m.status === 'error' ? 'bad' : '';
            const stLabel = starting ? 'Starting…' : m.status === 'running' ? 'Running' : m.status === 'error' ? 'Error' : 'Stopped';
            const allowed = m.tools.filter(t => t.on).length;
            const isOpen = exp === m.id;
            return (
              <React.Fragment key={m.id}>
                <div className={`zs-item ${m.on ? '' : 'off'}`}>
                  <span className={`zs-dot ${st}`} title={stLabel} />
                  <div className="zs-item-m">
                    <div className="zs-item-n"><b title={m.name}>{m.name}</b><span className="zs-badge">{m.transport}</span><span className="zs-badge">{allowed}/{m.tools.length} tools</span><span className={`zs-badge ${st}`}>{stLabel}</span></div>
                    {m.status === 'error' && !starting
                      ? <span className="zs-item-d one bad" title={m.error}>{m.error || 'Connection failed.'}</span>
                      : <span className="zs-item-d one zs-mono" title={m.target}>{m.target}</span>}
                  </div>
                  <div className="zs-item-a">
                    {m.needsAuth && m.on && !starting && <button type="button" className="btn sm" onClick={() => reconnect(m)}>Sign in</button>}
                    <Sw on={m.on} onChange={v => toggle(m, v)} label={`Enable ${m.name}`} />
                    <button type="button" className="ibtn sm" aria-expanded={isOpen} aria-label={`Tools of ${m.name}`} title="Tools" onClick={() => setExp(isOpen ? null : m.id)}><I i={isOpen ? ChevronDown : ChevronRight} s={15} /></button>
                    <button type="button" className="ibtn sm" disabled={starting} aria-label={`Restart ${m.name}`} title="Restart" onClick={() => restart(m)}><I i={RefreshCw} s={14} className={starting ? 'spin' : ''} /></button>
                    <button type="button" className="ibtn sm" aria-label={`View log of ${m.name}`} title="View log" onClick={() => open({ type: 'mcpLog', id: m.id })}><I i={ScrollText} s={14} /></button>
                    <button type="button" className="ibtn sm danger" aria-label={`Remove ${m.name}`} title="Remove" onClick={() => remove(m)}><I i={Trash2} s={14} /></button>
                  </div>
                </div>
                {isOpen && (
                  <div className="zs-sub">
                    {m.tools.length === 0 ? <span className="zs-hint">This server offers no tools.</span> : (
                      <>
                        <div className="zs-toolbar"><span className="zs-label">Tools zot may call</span><div className="grow" />
                          <button type="button" className="link" onClick={() => patch(m.id, x => ({ tools: x.tools.map(t => ({ ...t, on: true })) }))}>Allow all</button>
                          <button type="button" className="link" onClick={() => patch(m.id, x => ({ tools: x.tools.map(t => ({ ...t, on: false })) }))}>Block all</button>
                        </div>
                        {m.tools.map(t => (
                          <div className="zs-tool" key={t.id}>
                            <code title={t.id}>{t.id}</code><span title={t.desc}>{t.desc}</span>
                            <Sw on={t.on} label={`Allow ${t.id}`} onChange={v => patch(m.id, x => ({ tools: x.tools.map(y => (y.id === t.id ? { ...y, on: v } : y)) }))} />
                          </div>
                        ))}
                      </>
                    )}
                    {m.env.length > 0 && <span className="zs-hint">Environment: {m.env.map(k => `${k}=••••••`).join(', ')}</span>}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </Hit>
      </Group>
    </>
  );
}

/* ================================================================== 5. tools */
const PERM_OPTS = [{ v: 'allow', l: 'Allow', c: 'allow' }, { v: 'ask', l: 'Ask first', c: 'ask' }, { v: 'block', l: 'Block', c: 'block' }];

function ToolsSection() {
  const { s, up, put, say } = useS();
  const preset = PRESETS.find(p => TOOLS.every(t => p.perms[t.id] === s.perms[t.id]));
  return (
    <>
      <Group title="Preset" sub={preset ? `Using ${preset.name}` : 'Custom mix'}>
        <Hit find="preset careful balanced autonomous" className="zs-presets">
          {PRESETS.map(p => (
            <button type="button" key={p.id} className={`zs-preset ${preset && preset.id === p.id ? 'on' : ''}`} aria-pressed={!!preset && preset.id === p.id}
              onClick={() => { put('perms', { ...p.perms }); say(`Permissions set to ${p.name}`); }}>
              <b>{p.name}{preset && preset.id === p.id && <I i={Check} s={13} className="accent-t" />}</b><span>{p.desc}</span>
            </button>
          ))}
        </Hit>
      </Group>
      <Group title="Built-in tools" sub="Ask first shows you the exact action and waits for your click.">
        <div className="zs-card">
          {TOOLS.map(t => <ToolRow key={t.id} t={t} />)}
        </div>
      </Group>
      <Group title="Limits">
        <div className="zs-card">
          <SwRow icon={Lock} label="Jail to the project folder" sub="zot can only read and change files inside the open project, and obvious escape commands are refused. A guard against accidents, not a hard security wall." find="jail sandbox" on={s.agent.jail} onChange={v => up('agent', { jail: v })} />
          <Row icon={Terminal} label="Shell timeout" sub="Longest time a single command may run. 0 means no limit. Applies to new chats." find="shell timeout seconds bash powershell">
            <Num value={s.agent.shellTimeout} onChange={v => up('agent', { shellTimeout: v })} min={0} max={3600} unit="seconds" label="Shell timeout in seconds" />
          </Row>
          <SwRow icon={Zap} label="Auto-swarm" sub="Lets zot split a big request and run helper agents in parallel. They all work in the same folder." find="auto-swarm swarm_spawn sub-agents parallel" on={s.agent.autoSwarm} onChange={v => up('agent', { autoSwarm: v })} />
          <Row label="Max parallel agents" sub="More agents finish sooner but use your plan faster." off={!s.agent.autoSwarm} find="max parallel agents swarm">
            <Num value={s.agent.maxAgents} onChange={v => up('agent', { maxAgents: v })} min={1} max={8} disabled={!s.agent.autoSwarm} label="Max parallel agents" />
          </Row>
        </div>
      </Group>
      <Group title="Protected paths" sub="zot may never read, change or send these, whatever the tool permissions say.">
        <Hit find="protected paths .env auth.json secrets" className="zs-card pad">
          <StrList items={s.protectedPaths} onChange={v => put('protectedPaths', v)} mono noun="path" placeholder="for example **/credentials/**" emptyText="No protected paths. Secrets in the project are not shielded." />
        </Hit>
      </Group>
      <Group title="Blocked commands" sub="Refused even in Autonomous mode. Matches the start of a command.">
        <Hit find="blocked commands git push --force rm -rf format" className="zs-card pad">
          <StrList items={s.blockedCmds} onChange={v => put('blockedCmds', v)} mono noun="command" placeholder="for example npm publish" emptyText="No blocked commands." />
        </Hit>
      </Group>
    </>
  );
}

function ToolRow({ t }) {
  const { s, put } = useS();
  const hit = useHit(`${t.name} ${t.id} ${t.desc} permission allow ask block`);
  if (!hit) return null;
  const jailed = t.id === 'powershell' && s.agent.jail;
  return (
    <div className="zs-perm zs-hit">
      <div className="zs-perm-t"><code>{t.name}{jailed && <span className="zs-badge warn" style={{ marginLeft: 8 }}>Off while jailed</span>}</code><span title={t.desc}>{t.desc}</span></div>
      <Seg cls="xs" value={s.perms[t.id]} onChange={v => put('perms', p => ({ ...p, [t.id]: v }))} options={PERM_OPTS} label={`Permission for ${t.name}`} />
    </div>
  );
}

/* ================================================================== 6. rules */
function RulesSection() {
  const { s, up, put, open, say } = useS();
  const r = s.review;
  return (
    <>
      {r.due ? (
        <Note warn icon={TriangleAlert} action={<button type="button" className="btn sm primary" onClick={() => open({ type: 'review' })}>Review now</button>}>
          <b>Review due.</b> zot was updated to 0.4.86 and a newer model is available since your last review ({r.last}). Take a minute to check that every rule is still worth keeping.
        </Note>
      ) : (
        <Note icon={Check} action={<button type="button" className="btn sm" onClick={() => open({ type: 'review' })}>Review again</button>}>
          <b>Rules v{r.version} are up to date.</b> Last reviewed {r.last}. Studio asks again after the next zot or model update. <button type="button" className="link" onClick={() => { up('review', { due: true }); say('Simulated a zot update: review is due'); }}>Simulate an update</button>
        </Note>
      )}
      <Note icon={RefreshCw}><b>Rules that do not hold the AI back.</b> Every rule is a goal plus a check, never a recipe: zot chooses how to build, Studio only verifies the result. The rule set is versioned, and after each zot or model update Studio asks you to keep or remove each rule, so outdated ones are dropped instead of piling up.</Note>
      <Group title="Instruction files" sub="zot reads AGENTS.md files only. The project file wins when the two disagree.">
        {AGENT_FILES.map(f => (
          <Hit key={f.id} find={`agents.md instruction files ${f.scope} ${f.path}`} className="zs-card">
            <div className="zs-item">
              <span className="zs-item-ic"><I i={FileText} s={14} /></span>
              <div className="zs-item-m">
                <div className="zs-item-n"><b>{f.scope} AGENTS.md</b><span className="zs-badge">{f.size}</span><span className="zs-badge">Edited {f.edited}</span></div>
                <span className="zs-item-d one zs-mono" title={f.path}>{f.path}</span>
                <span className="zs-item-d one">{f.note}</span>
              </div>
              <div className="zs-item-a">
                <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(f.path, 'Path copied')}><I i={Copy} s={14} /></button>
                <button type="button" className="btn sm" onClick={() => open({ type: 'file', f })}>Open</button>
              </div>
            </div>
          </Hit>
        ))}
      </Group>
      <Group title="Quality-guard rules" sub={`Version ${r.version}, ${s.rules.length} rule${s.rules.length === 1 ? '' : 's'}`}
        actions={<button type="button" className="btn sm" onClick={() => open({ type: 'ruleAdd' })}><I i={Plus} s={13} /> Add rule</button>}>
        <Hit find={`quality-guard rules goals checks ${s.rules.map(x => `${x.goal} ${x.check}`).join(' ')}`} className="zs-card">
          {s.rules.length === 0 ? <Empty icon={ScrollText} title="No rules">zot works with its own judgement only. Add a rule when you want a result checked every time.</Empty> : s.rules.map(x => (
            <div className="zs-item" key={x.id}>
              <span className="zs-item-ic"><I i={Check} s={14} /></span>
              <div className="zs-item-m">
                <span style={{ overflowWrap: 'anywhere' }}>{x.goal}</span>
                <div className="zs-item-n"><span className="zs-badge accent zs-ell" title={x.check}>Check: {x.check}</span><span className="zs-badge">Since {x.since}</span></div>
              </div>
              <div className="zs-item-a"><button type="button" className="ibtn sm danger" aria-label="Remove rule" title="Remove rule" onClick={() => { put('rules', l => l.filter(y => y.id !== x.id)); say('Rule removed'); }}><I i={Trash2} s={14} /></button></div>
            </div>
          ))}
        </Hit>
      </Group>
    </>
  );
}

/* ================================================================== 7. quality */
function QualitySection() {
  const { s, up, put, say, go } = useS();
  const q = s.quality;
  const flip = (key, v) => put(key, l => (l.includes(v) ? l.filter(x => x !== v) : [...l, v]));
  return (
    <>
      <Group title="Checks for web projects" sub="Run automatically after zot changes something. zot fixes what fails before it tells you it is done.">
        <div className="zs-card">
          <SwRow icon={MonitorSmartphone} label="Responsive check after every change" sub="Your saved devices plus a full width sweep, on iOS, Android, macOS and Windows profiles." on={q.responsive} onChange={v => up('quality', { responsive: v })} />
          {q.responsive && (
            <Hit find="responsive devices width sweep ios android macos windows profiles" className="zs-sub">
              <span className="zs-label">Devices</span>
              <div className="zs-chips">{Q_DEVICES.map(d => <Chip key={d} check on={s.qDevices.includes(d)} onClick={() => flip('qDevices', d)}>{d}</Chip>)}</div>
              {s.qDevices.length === 0 && <span className="zs-hint">No devices selected. Only the width sweep runs.</span>}
              <span className="zs-label">Operating system profiles</span>
              <div className="zs-chips">{Q_OS.map(d => <Chip key={d} check on={s.qOs.includes(d)} onClick={() => flip('qOs', d)}>{d}</Chip>)}</div>
              {s.qOs.length === 0 && <span className="zs-hint">No profile selected. Checks use a neutral desktop profile.</span>}
              <div className="zs-toolbar">
                <Sw on={q.sweep} onChange={v => up('quality', { sweep: v })} label="Full width sweep" />
                <span>Full width sweep from</span>
                <Num value={q.sweepFrom} min={240} max={q.sweepTo} disabled={!q.sweep} onChange={v => up('quality', { sweepFrom: v })} label="Sweep from width" />
                <span>to</span>
                <Num value={q.sweepTo} min={q.sweepFrom} max={3840} disabled={!q.sweep} onChange={v => up('quality', { sweepTo: v })} unit="px" label="Sweep to width" />
              </div>
            </Hit>
          )}
          <SwRow icon={SearchCheck} label="SEO at senior level" sub="Titles, meta, headings, structured data, hreflang, sitemap, Core Web Vitals." on={q.seo} onChange={v => up('quality', { seo: v })} />
          {q.seo && <Row label="Minimum SEO score" sub="A page below this score counts as failed." find="seo score"><Num value={q.seoMin} min={50} max={100} onChange={v => up('quality', { seoMin: v })} unit="of 100" label="Minimum SEO score" /></Row>}
          <SwRow icon={Accessibility} label="Accessibility (WCAG 2.2)" sub="Contrast, focus order, tap target size, alt texts." find="a11y wcag aa" on={q.a11y} onChange={v => up('quality', { a11y: v })} />
          {q.a11y && <Row label="Conformance level" sub="AA is what most laws and contracts ask for." find="wcag aa aaa level"><Seg value={q.wcag} onChange={v => up('quality', { wcag: v })} label="WCAG level" options={[{ v: 'A', l: 'A' }, { v: 'AA', l: 'AA' }, { v: 'AAA', l: 'AAA' }]} /></Row>}
        </div>
      </Group>
      <Group title="Performance budget" sub="The page fails when a number is worse than the budget.">
        <div className="zs-card">
          <SwRow icon={Gauge} label="Check the performance budget" sub="Measured on a mid-range phone profile with a throttled connection." on={q.perf} onChange={v => up('quality', { perf: v })} />
          <Row label="LCP, largest contentful paint" sub="How fast the main content shows. Good is 2.5 s or less." off={!q.perf}><Num value={q.lcp} min={0.5} max={10} step={0.1} disabled={!q.perf} onChange={v => up('quality', { lcp: v })} unit="s" label="LCP budget in seconds" /></Row>
          <Row label="CLS, cumulative layout shift" sub="How much the page jumps while loading. Good is 0.1 or less." off={!q.perf}><Num value={q.cls} min={0} max={1} step={0.01} disabled={!q.perf} onChange={v => up('quality', { cls: v })} label="CLS budget" /></Row>
          <Row label="INP, interaction to next paint" sub="How fast the page reacts to a tap. Good is 200 ms or less." off={!q.perf}><Num value={q.inp} min={50} max={2000} disabled={!q.perf} onChange={v => up('quality', { inp: v })} unit="ms" label="INP budget in milliseconds" /></Row>
        </div>
      </Group>
      <Group title="Enforcement">
        <div className="zs-card">
          <SwRow icon={ShieldCheck} label="Block Commit & push when a check fails" sub="The button stays disabled until every enabled check passes. You can still commit locally." find="block commit push" on={q.block} onChange={v => up('quality', { block: v })} />
          <Row label="Rules behind these checks" sub="Written as goals and checks, reviewed after every zot or model update." find="rules agents.md"><button type="button" className="btn sm" onClick={() => { go('rules'); say('Showing Rules & instructions'); }}>View rules</button></Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 8. git */
function GitSection() {
  const { s, up, put } = useS();
  const g = s.git;
  const example = g.pattern.replace(/\{type\}/g, 'feature').replace(/\{ticket\}/g, 'DC-231').replace(/\{slug\}/g, 'contact-form');
  return (
    <>
      <Group title="Confirmations">
        <div className="zs-card">
          <SwRow icon={ShieldCheck} label="Ask before pushing to main" sub="Protected branches always need a confirmation." on={g.askMain} onChange={v => up('git', { askMain: v })} />
          <SwRow icon={ShieldCheck} label="Confirm Squash & merge" sub="Shows checks and the preview link before merging." on={g.confirmMerge} onChange={v => up('git', { confirmMerge: v })} />
          <SwRow icon={Lock} lock label="Never force-push" sub="Force-pushing can erase a teammate's work. Studio and zot both refuse it." find="force push lock" on={g.noForce} onChange={v => up('git', { noForce: v })} />
        </div>
      </Group>
      <Group title="Protected branches" sub="Pushing, merging into or deleting these always asks first. Use * as a wildcard.">
        <Hit find="protected branches main release" className="zs-card pad">
          <StrList items={s.branches} onChange={v => put('branches', v)} mono noSpaces noun="branch" placeholder="for example production" emptyText="No protected branches. Pushing to main will not ask first." />
        </Hit>
      </Group>
      <Group title="Workflow">
        <div className="zs-card">
          <Row icon={GitBranch} label="Branch naming pattern" sub={<>New branches are named like <span className="zs-mono">{example}</span>. Placeholders: {'{type}'}, {'{ticket}'}, {'{slug}'}.</>} find="default branch naming pattern">
            <TextSetting value={g.pattern} onChange={v => up('git', { pattern: v.replace(/\s+/g, '-') })} mono label="Branch naming pattern" />
          </Row>
          <Row icon={RefreshCw} label="Auto-fetch interval" sub="How often Studio checks GitHub for new commits. Fetching never changes your files." find="auto-fetch interval">
            <Select value={g.fetch} onChange={v => up('git', { fetch: v })} label="Auto-fetch interval" options={[{ v: 'off', l: 'Off' }, { v: '1', l: 'Every minute' }, { v: '5', l: 'Every 5 minutes' }, { v: '15', l: 'Every 15 minutes' }, { v: '30', l: 'Every 30 minutes' }]} />
          </Row>
          <SwRow icon={KeyRound} label="Sign commits" sub="Adds a verified signature with your SSH or GPG key so GitHub shows who really made the commit." find="commit signing gpg ssh" on={g.signing} onChange={v => up('git', { signing: v })} />
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 9. dev */
function DevSection() {
  const { s, up, put, say } = useS();
  const d = s.dev;
  return (
    <>
      <Group title="Dev server">
        <div className="zs-card">
          <Row icon={Server} label="Port range" sub="Studio picks the first free port in this range and never kills a process it did not start." find="default port range">
            <Num value={d.portFrom} min={1024} max={65535} onChange={v => up('dev', { portFrom: v, portTo: Math.max(v, d.portTo) })} label="First port" />
            <span className="muted">to</span>
            <Num value={d.portTo} min={1024} max={65535} onChange={v => up('dev', { portTo: v, portFrom: Math.min(v, d.portFrom) })} label="Last port" />
          </Row>
          <SwRow icon={MonitorPlay} label="Start when a project opens" sub="Runs the project's dev command as soon as you open it." find="auto-start" on={d.autoStart} onChange={v => up('dev', { autoStart: v })} />
          <SwRow icon={MonitorSmartphone} label="Show LAN address and QR code" sub="Lets you open the site on a real phone in the same network. Anyone in that network can reach it while it runs." find="lan qr phone" on={d.lan} onChange={v => up('dev', { lan: v })} />
        </div>
      </Group>
      <Group title="Cross-browser tests" sub="Real browser engines used for the responsive and accessibility checks.">
        <Hit find="browser engines chromium webkit gecko chrome safari firefox cross-browser" className="zs-card pad">
          <div className="zs-chips">
            {ENGINES.map(e => <Chip key={e.id} check on={s.engines.includes(e.id)} onClick={() => put('engines', l => (l.includes(e.id) ? l.filter(x => x !== e.id) : [...l, e.id]))}>{e.name} <small>{e.sub}</small></Chip>)}
          </div>
          {s.engines.length === 0 && <div className="zs-hint" style={{ marginTop: 8 }}>No engine selected. Cross-browser tests are skipped.</div>}
        </Hit>
      </Group>
      <Group title="Preview">
        <div className="zs-card">
          <Row label="Default device set" sub="The devices shown as chips above the preview." find="default device set"><button type="button" className="btn sm" onClick={() => say('Opening the device list in the preview panel…')}>Edit devices</button></Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 10. appearance */
function AppearanceSection({ themeId, setThemeId }) {
  const { s, up, say } = useS();
  const u = s.ui;
  const pick = (id) => { if (typeof setThemeId === 'function') setThemeId(id); };
  return (
    <>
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
      <Group title="Layout">
        <div className="zs-card">
          <Row label="Density" sub="Compact fits more on screen." find="ui density comfortable compact"><Seg value={u.density} onChange={v => up('ui', { density: v })} label="Density" options={[{ v: 'comfortable', l: 'Comfortable' }, { v: 'compact', l: 'Compact' }]} /></Row>
          <Row label="Font size" find="font size small default large"><Seg value={u.font} onChange={v => up('ui', { font: v })} label="Font size" options={[{ v: 'small', l: 'Small' }, { v: 'default', l: 'Default' }, { v: 'large', l: 'Large' }]} /></Row>
          <SwRow label="Reduce motion" sub="Turns off slide and fade animations." on={u.motion} onChange={v => up('ui', { motion: v })} />
          <Row label="Language" sub="Language of the Studio interface. zot answers in the language you write in." find="language english bosanski deutsch">
            <Select value={u.lang} label="Language" options={LANGS} onChange={v => { up('ui', { lang: v }); say(`Language set to ${(LANGS.find(l => l.v === v) || LANGS[0]).l}`); }} />
          </Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 11. notifications */
function NotificationsSection() {
  const { s, up, say } = useS();
  const n = s.notif;
  const any = n.done || n.approval || n.failed;
  return (
    <>
      <Group title="Notify me when">
        <div className="zs-card">
          <SwRow icon={Check} label="A task finished" sub="zot is done and waits for your next message." on={n.done} onChange={v => up('notif', { done: v })} />
          <SwRow icon={ShieldCheck} label="zot needs your approval" sub="An action is waiting for Allow or Deny. Nothing continues until you answer." on={n.approval} onChange={v => up('notif', { approval: v })} />
          <SwRow icon={TriangleAlert} label="A check failed" sub="A quality check or a GitHub check went red." on={n.failed} onChange={v => up('notif', { failed: v })} />
        </div>
      </Group>
      <Group title="How">
        <div className="zs-card">
          <SwRow icon={Bell} label="Play a sound" on={n.sound} onChange={v => up('notif', { sound: v })} />
          <SwRow label="Only when the window is not focused" sub="No pop-ups while you are already looking at Studio." on={n.unfocused} onChange={v => up('notif', { unfocused: v })} />
          <Row label="Test" sub={any ? 'Sends one sample notification.' : 'All notifications are off.'} find="test notification"><button type="button" className="btn sm" disabled={!any} onClick={() => say(`Test notification sent${n.sound ? ' with sound' : ''}`)}>Send test</button></Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 12. team */
function TeamSection() {
  const { s, up, open, say } = useS();
  const t = s.team;
  return (
    <>
      <Group title="Workspace policy">
        <Hit find="workspace policy managed by your company locked" className="zs-card">
          <div className="zs-item">
            <span className="zs-item-ic"><I i={Building2} s={15} /></span>
            <div className="zs-item-m">
              <div className="zs-item-n"><b>Managed by your company</b><span className="zs-badge warn"><I i={Lock} s={10} w={2.4} /> 3 locked</span></div>
              <span className="zs-item-d">Acme workspace, policy v3, updated Nov 20 by Alex Morgan. Locked settings show a lock and are the same for everyone.</span>
            </div>
            <div className="zs-item-a"><button type="button" className="btn sm" onClick={() => open({ type: 'policy' })}>View policy</button></div>
          </div>
        </Hit>
      </Group>
      <Group title="Protecting secrets">
        <div className="zs-card">
          <SwRow icon={EyeOff} lock label="Redact secrets in chats and logs" sub="Keys, tokens and passwords are replaced with dots before they are shown or saved." find="secrets redaction" on={t.redact} onChange={v => up('team', { redact: v })} />
          <SwRow icon={ShieldCheck} label="Never send .env or key files to the model" sub="zot may know these files exist, but their contents never leave this computer." find="env key files" on={t.noEnv} onChange={v => up('team', { noEnv: v })} />
          <Row icon={Lock} label="Lock Studio after inactivity" sub="Asks for your Windows sign-in before chats are shown again." find="session lock inactivity">
            <Select value={t.lock} onChange={v => up('team', { lock: v })} label="Lock after inactivity" options={[{ v: 'never', l: 'Never' }, { v: '5', l: 'After 5 minutes' }, { v: '15', l: 'After 15 minutes' }, { v: '30', l: 'After 30 minutes' }, { v: '60', l: 'After 1 hour' }]} />
          </Row>
          <SwRow lock label="Send anonymous usage statistics" sub="Off for the whole workspace. No chat content would ever be included." find="telemetry" on={t.telemetry} onChange={v => up('team', { telemetry: v })} />
        </div>
      </Group>
      <Group title="Audit log" sub="Sensitive actions on this computer. Kept for 90 days."
        actions={<button type="button" className="btn sm" onClick={() => say('Audit log exported to Downloads\\zot-audit-2026-11-27.csv')}><I i={Download} s={13} /> Export</button>}>
        <Hit find={`audit log export who what when ${AUDIT.map(a => a.what).join(' ')}`} className="zs-card zs-table">
          <div className="zs-tr head"><span className="c-who">Who</span><span className="c-what">What</span><span className="c-when">When</span></div>
          {AUDIT.map(a => <div className="zs-tr" key={a.id}><span className="c-who" title={a.who}>{a.who}</span><span className="c-what" title={a.what}>{a.what}</span><span className="c-when">{a.when}</span></div>)}
        </Hit>
      </Group>
    </>
  );
}

/* ================================================================== 13. data */
function DataSection() {
  const { s, up, put, open, say, run, busy } = useS();
  const d = s.data;
  const path = `${ZOT_HOME}\\sessions`;
  const backup = () => run('backup', 1200, () => {
    put('backups', l => [{ id: uid('b'), when: 'Just now', size: `${Math.max(1, Math.round(d.sizeMb / 10))} MB`, kind: 'Manual' }, ...l].slice(0, Math.max(1, d.keep)));
    say('Backup created');
  });
  return (
    <>
      <Group title="Storage">
        <div className="zs-card">
          <Row icon={Database} label="Chats are stored on this computer" sub={<><span className="zs-mono">{path}</span> · {d.sizeMb} MB</>} find="where chats are stored path size">
            <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(path, 'Path copied')}><I i={Copy} s={14} /></button>
            <button type="button" className="btn sm" onClick={() => say('Opening the chats folder…')}><I i={FolderOpen} s={13} /> Open folder</button>
          </Row>
          <Row icon={Check} label="Auto-save every change" sub="Every message is written to disk before it is shown, so a crash or a power cut loses nothing. This cannot be turned off." find="auto-save always on">
            <span className="zs-badge ok">Always on</span>
          </Row>
          <SwRow icon={RotateCcw} label="Reopen running tasks after a crash" sub="If Studio or the computer stops in the middle of a task, the chat reopens and offers to continue where it stopped." find="crash recovery" on={d.crash} onChange={v => up('data', { crash: v })} />
        </div>
      </Group>
      <Group title="Backups" sub="A backup is a copy of all chats in a second folder."
        actions={<Busy on={!!busy.backup} className="btn sm primary" icon={Database} onClick={backup}>{busy.backup ? 'Backing up…' : 'Back up now'}</Busy>}>
        <div className="zs-card">
          <SwRow icon={History} label="Automatic backups" sub="Runs in the background, also while a chat is working." on={d.backups} onChange={v => up('data', { backups: v })} />
          <Row label="How often" off={!d.backups} find="backup frequency daily"><Select value={d.freq} disabled={!d.backups} onChange={v => up('data', { freq: v })} label="Backup frequency" options={[{ v: 'hourly', l: 'Every hour' }, { v: 'daily', l: 'Daily at 03:00' }, { v: 'weekly', l: 'Weekly on Sunday' }]} /></Row>
          <Row label="Keep the last" sub="Older backups are deleted automatically." off={!d.backups} find="keep backups"><Num value={d.keep} min={1} max={90} disabled={!d.backups} onChange={v => up('data', { keep: v })} unit="backups" label="Backups to keep" /></Row>
        </div>
      </Group>
      <Group title="Restore from backup" sub="Restoring replaces the current chats with the copy. A safety backup is made first.">
        <Hit find="restore from backup" className="zs-card">
          {s.backups.length === 0 ? <Empty icon={History} title="No backups yet">Use Back up now to create the first one.</Empty> : s.backups.map(b => (
            <div className="zs-item" key={b.id}>
              <span className="zs-item-ic"><I i={History} s={14} /></span>
              <div className="zs-item-m"><div className="zs-item-n"><b>{b.when}</b><span className="zs-badge">{b.kind}</span></div><span className="zs-item-d one">{b.size}</span></div>
              <div className="zs-item-a">
                <button type="button" className="btn sm" onClick={() => open({ type: 'confirm', title: `Restore backup from ${b.when}?`, label: 'Restore', body: 'Your current chats are backed up first, then replaced with this copy. Running tasks are stopped.', onYes: () => say(`Restored the backup from ${b.when}`) })}>Restore…</button>
                <button type="button" className="ibtn sm danger" aria-label={`Delete backup from ${b.when}`} title="Delete backup" onClick={() => open({ type: 'confirm', title: 'Delete this backup?', label: 'Delete backup', danger: true, body: `The backup from ${b.when} is removed for good.`, onYes: () => { put('backups', l => l.filter(x => x.id !== b.id)); say('Backup deleted'); } })}><I i={Trash2} s={14} /></button>
              </div>
            </div>
          ))}
        </Hit>
      </Group>
      <Group title="Export and clean up">
        <div className="zs-card">
          <Row icon={Download} label="Export all chats" sub="One zip file with every chat as readable Markdown and the raw session files." find="export all chats">
            <Busy on={!!busy.export} className="btn sm" onClick={() => run('export', 1300, () => say('Exported to Downloads\\zot-studio-chats-2026-11-27.zip'))}>{busy.export ? 'Exporting…' : 'Export…'}</Busy>
          </Row>
          <Row icon={Trash2} label="Clear cache" sub={d.cacheMb > 0 ? `${d.cacheMb} MB of screenshots, previews and model lists. Chats are not touched.` : 'The cache is empty.'} find="clear cache">
            <button type="button" className="btn sm" disabled={d.cacheMb <= 0} onClick={() => { up('data', { cacheMb: 0 }); say(`Cleared ${d.cacheMb} MB of cache`); }}>Clear cache</button>
          </Row>
        </div>
      </Group>
      <Group title="Danger zone">
        <div className="zs-card zs-danger">
          <Row icon={TriangleAlert} label="Delete all local data" sub="Removes every chat, backup and the cache from this computer. Projects and sign-ins stay." find="delete all local data danger zone">
            <button type="button" className="btn sm danger-soft" onClick={() => open({ type: 'deleteAll' })}>Delete…</button>
          </Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== 14. keys */
function KeysSection() {
  const { say } = useS();
  return (
    <Group title="Shortcuts" sub="Read-only for now. They match the zot terminal where possible."
      actions={<button type="button" className="btn sm" onClick={() => say('Keyboard shortcuts reset to defaults')}><I i={RotateCcw} s={13} /> Reset to defaults</button>}>
      <div className="zs-card zs-table">
        <Hit find="shortcuts keys" className="zs-tr head"><span className="c-keys">Keys</span><span className="c-what">Action</span><span className="c-where">Where</span></Hit>
        {SHORTCUTS.map(k => <KeyRow key={k.what} k={k} />)}
      </div>
    </Group>
  );
}
function KeyRow({ k }) {
  const hit = useHit(`${k.keys.join(' ')} ${k.what} ${k.where}`);
  if (!hit) return null;
  return <div className="zs-tr zs-hit"><span className="c-keys">{k.keys.map(x => <Kbd key={x}>{x}</Kbd>)}</span><span className="c-what" title={k.what}>{k.what}</span><span className="c-where">{k.where}</span></div>;
}

/* ================================================================== 15. about */
function AboutSection() {
  const { s, up, open, say, run, busy } = useS();
  const a = s.about;
  const zotPath = 'C:\\Users\\you\\bin\\zot.exe';
  const info = `Zot Studio 0.1.0 (mockup)\nzot CLI 0.4.86 at ${zotPath}\nUpdate channel: ${a.channel}\nWindows 11, amd64\nElectron 38, Chromium 140\nZOT_HOME: ${ZOT_HOME}`;
  const fresh = a.checked === 'Just now';
  return (
    <>
      <Group title="Versions">
        <Hit find="zot studio version about" className="zs-card zs-about">
          <span className="zs-about-mark">z</span>
          <div className="zs-about-t"><b>Zot Studio 0.1.0</b><span>Desktop app for the zot coding agent. zot stands for zero-overhead-tool.</span></div>
        </Hit>
        <div className="zs-card">
          <Row icon={Terminal} label="zot CLI 0.4.86" sub={<span className="zs-mono">{zotPath}</span>} find="zot cli version path zot.exe">
            <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(zotPath, 'Path copied')}><I i={Copy} s={14} /></button>
          </Row>
          <Row icon={RefreshCw} label="Updates" sub={busy.update ? 'Checking for updates…' : `Last checked: ${a.checked}`} find="check for updates up to date">
            {fresh && !busy.update && <span className="zs-badge ok"><I i={Check} s={10} w={2.6} /> Up to date</span>}
            <Busy on={!!busy.update} className="btn sm" onClick={() => run('update', 1500, () => { up('about', { checked: 'Just now' }); say('Zot Studio and zot are up to date'); })}>{busy.update ? 'Checking…' : 'Check for updates'}</Busy>
          </Row>
          <Row label="Update channel" sub={a.channel === 'beta' ? 'Beta gets new features first and can be less stable.' : 'Stable gets updates after they were tested in beta.'} find="update channel stable beta">
            <Seg value={a.channel} onChange={v => up('about', { channel: v })} label="Update channel" options={[{ v: 'stable', l: 'Stable' }, { v: 'beta', l: 'Beta' }]} />
          </Row>
        </div>
      </Group>
      <Group title="Diagnostics">
        <div className="zs-card">
          <Row icon={Copy} label="Copy system info" sub="Versions and paths, useful when you ask for help. Contains no secrets." find="diagnostics"><button type="button" className="btn sm" onClick={() => copyText(info, 'System info copied')}>Copy</button></Row>
          <Row icon={FolderOpen} label="Open logs folder" sub={<span className="zs-mono">{`${ZOT_HOME}\\studio\\logs`}</span>} find="logs"><button type="button" className="btn sm" onClick={() => say('Opening the logs folder…')}>Open</button></Row>
          <Row icon={Bug} label="Report a problem" sub="Sends a short description to your workspace admin." find="report bug"><button type="button" className="btn sm" onClick={() => open({ type: 'report' })}>Report…</button></Row>
        </div>
      </Group>
    </>
  );
}

/* ================================================================== window */
const FONT_PX = { small: '12.5px', default: '13.5px', large: '14.5px' };
const GROUPS = ['Account', 'Agent', 'Workspace', 'Company'];
const validSection = (id) => (SECTIONS.some(x => x.id === id) ? id : 'accounts');

export default function SettingsModal({ themeId, setThemeId, onClose, toast, initialSection }) {
  const [s, setS] = useState(loadSettings);
  const [sec, setSec] = useState(() => validSection(initialSection));
  const [query, setQuery] = useState('');
  const [dlg, setDlg] = useState(null);
  const [busy, setBusy] = useState({});
  const [saved, setSaved] = useState(false);
  const winRef = useRef(null);
  const bodyRef = useRef(null);
  const searchRef = useRef(null);
  const busyRef = useRef({});
  const later = useTimers();
  const live = useRef({ dlg, query, onClose });
  live.current = { dlg, query, onClose };

  const say = useCallback((m) => { try { (typeof toast === 'function' ? toast : notify)(m); } catch { /* ignore */ } }, [toast]);
  const closeWin = useCallback(() => { const f = live.current.onClose; if (typeof f === 'function') f(); }, []);
  const up = useCallback((key, patch) => setS(p => ({ ...p, [key]: { ...p[key], ...patch } })), []);
  const put = useCallback((key, v) => setS(p => ({ ...p, [key]: typeof v === 'function' ? v(p[key]) : v })), []);
  const setAcc = useCallback((id, patch) => setS(p => ({ ...p, accounts: { ...p.accounts, [id]: { ...BLANK_ACC, ...p.accounts[id], ...patch } } })), []);
  const open = useCallback((d) => setDlg(d), []);
  const closeDlg = useCallback(() => setDlg(null), []);
  const go = useCallback((id) => { setDlg(null); setQuery(''); setSec(validSection(id)); }, []);
  // One simulated background job per key. A second click while it runs is ignored.
  const run = useCallback((key, ms, fn) => {
    if (busyRef.current[key]) return;
    busyRef.current[key] = true;
    setBusy(b => ({ ...b, [key]: true }));
    later(() => { busyRef.current[key] = false; setBusy(b => ({ ...b, [key]: false })); fn(); }, ms);
  }, [later]);

  // Persist (never contains keys, only the last four characters) and flash the Saved state.
  const lastSaved = useRef(s);
  useEffect(() => {
    if (lastSaved.current === s) return undefined;
    lastSaved.current = s;
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
    setSaved(true);
    const t = setTimeout(() => setSaved(false), 1600);
    return () => clearTimeout(t);
  }, [s]);

  useEffect(() => { if (winRef.current) winRef.current.focus(); }, []);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [sec]);

  // Esc closes the innermost thing first: nested dialog, then a focused field, then the window.
  useEffect(() => {
    const k = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); e.preventDefault();
      if (live.current.dlg) { setDlg(null); if (winRef.current) winRef.current.focus(); return; }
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
  }, [closeWin]);

  const q = low(clean(query));
  const visible = useMemo(() => SECTIONS.filter(x => !q || low(`${x.title} ${x.desc} ${x.kw} ${x.group}`).includes(q)), [q]);
  useEffect(() => {
    if (q && visible.length && !visible.some(x => x.id === sec)) { setDlg(null); setSec(visible[0].id); }
  }, [q, visible, sec]);

  const cur = SECTIONS.find(x => x.id === sec) || SECTIONS[0];
  // If a section was found through its keywords but no single row matches, show the whole section instead of an empty page.
  const [forceKey, setForceKey] = useState('');
  const pageKey = `${cur.id}|${q}`;
  useLayoutEffect(() => {
    if (q && bodyRef.current && !bodyRef.current.querySelector('.zs-hit')) setForceKey(pageKey);
  }, [q, pageKey]);
  const filter = useMemo(() => ({ q, force: !!q && (forceKey === pageKey || low(`${cur.title} ${cur.desc}`).includes(q)) }), [q, cur, forceKey, pageKey]);
  const badges = {
    accounts: Object.values(s.accounts).some(a => a.status === 'expired'),
    rules: s.review.due,
    mcp: s.mcp.some(m => m.on && m.status === 'error'),
  };
  const ctx = useMemo(() => ({ s, up, put, setAcc, open, say, go, run, busy }), [s, up, put, setAcc, open, say, go, run, busy]);

  const body = () => {
    switch (cur.id) {
      case 'accounts': return <AccountsSection />;
      case 'models': return <ModelsSection />;
      case 'skills': return <SkillsSection />;
      case 'mcp': return <McpSection />;
      case 'tools': return <ToolsSection />;
      case 'rules': return <RulesSection />;
      case 'quality': return <QualitySection />;
      case 'git': return <GitSection />;
      case 'dev': return <DevSection />;
      case 'appearance': return <AppearanceSection themeId={themeId} setThemeId={setThemeId} />;
      case 'notifications': return <NotificationsSection />;
      case 'team': return <TeamSection />;
      case 'data': return <DataSection />;
      case 'keys': return <KeysSection />;
      default: return <AboutSection />;
    }
  };

  const dialog = () => {
    if (!dlg) return null;
    const p = dlg.p;
    switch (dlg.type) {
      case 'confirm': return <ConfirmDialog d={dlg} onClose={closeDlg} />;
      case 'signin': return <SignInDialog p={p} onClose={closeDlg} onDone={(user) => { setAcc(p.id, { status: 'in', user, lastUsed: 'Just now' }); say(`Signed in to ${p.name}`); }} />;
      case 'apikey': return <ApiKeyDialog p={p} replace={dlg.replace} onClose={closeDlg} onSave={(last4) => { setAcc(p.id, { status: 'in', last4, lastUsed: 'Just now' }); setDlg(null); say(`${p.name} key validated and saved`); }} />;
      case 'local': return <LocalDialog p={p} acc={s.accounts[p.id] || BLANK_ACC} onClose={closeDlg} onSave={(url) => { setAcc(p.id, { status: 'in', url, lastUsed: 'Just now' }); setDlg(null); say(`${p.name} connected`); }} />;
      case 'cloud': return <CloudDialog p={p} onClose={closeDlg} />;
      case 'custom': return <CustomDialog cur={s.custom} onClose={closeDlg} onSave={(v) => { put('custom', v); setDlg(null); say(`Custom provider ${v.name} saved`); }} />;
      case 'skillAdd': return <SkillAddDialog skills={s.skills} onClose={closeDlg} onAdd={(k) => { put('skills', l => (l.some(x => low(x.name) === low(k.name)) ? l : [...l, k])); setDlg(null); say(`Added skill ${k.name}`); }} />;
      case 'skillView': return <SkillSheet id={dlg.id} onClose={closeDlg} />;
      case 'mcpAdd': return <McpAddDialog servers={s.mcp} onClose={closeDlg} onAdd={(m) => {
        put('mcp', l => (l.some(x => low(x.name) === low(m.name)) ? l : [...l, m]));
        setDlg(null);
        run(`mcp:${m.id}`, 1100, () => { put('mcp', l => l.map(x => (x.id === m.id && x.on ? { ...x, status: 'running' } : x))); say(`MCP server ${m.name} is running`); });
      }} />;
      case 'mcpLog': { const m = s.mcp.find(x => x.id === dlg.id); return m ? <McpLogDialog m={m} busy={!!busy[`mcp:${m.id}`]} onClose={closeDlg} /> : null; }
      case 'review': return <ReviewDialog rules={s.rules} onClose={closeDlg} onDone={(ids) => {
        setS(prev => ({ ...prev, rules: prev.rules.filter(r => !ids.includes(r.id)), review: { due: false, last: 'Today', version: prev.review.version + 1 } }));
        setDlg(null); say(ids.length ? `Review done: ${ids.length} rule${ids.length === 1 ? '' : 's'} removed` : 'Review done: all rules kept');
      }} />;
      case 'ruleAdd': return <RuleAddDialog rules={s.rules} version={s.review.version} onClose={closeDlg} onAdd={(r) => { put('rules', l => [...l, r]); setDlg(null); say('Rule added'); }} />;
      case 'file': return <FileDialog f={dlg.f} onClose={closeDlg} say={say} />;
      case 'deleteAll': return <DeleteAllDialog onClose={closeDlg} onYes={() => { setS(prev => ({ ...prev, backups: [], data: { ...prev.data, cacheMb: 0, sizeMb: 0 } })); setDlg(null); say('All local data deleted'); }} />;
      case 'report': return <ReportDialog onClose={closeDlg} onSend={() => { setDlg(null); say('Report sent to your workspace admin'); }} />;
      case 'policy': return <PolicyDialog onClose={closeDlg} />;
      default: return null;
    }
  };

  // A dialog that points at something that no longer exists closes itself.
  useEffect(() => {
    if (dlg && dlg.type === 'mcpLog' && !s.mcp.some(x => x.id === dlg.id)) setDlg(null);
  }, [dlg, s.mcp]);

  return createPortal(
    <div className="scrim zs-scrim" onMouseDown={e => { if (e.target === e.currentTarget) closeWin(); }}>
      <div ref={winRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Settings"
        className={`zs-win ${s.ui.density === 'compact' ? 'compact' : ''} ${s.ui.motion ? 'nomotion' : ''}`} style={{ '--zs-fs': FONT_PX[s.ui.font] || FONT_PX.default }}>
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
                      onClick={() => { setDlg(null); setSec(x.id); }}>
                      <I i={SECTION_ICONS[x.id] || Info} s={15} /><span>{x.title}</span>{badges[x.id] && <span className="zs-nav-badge" title="Needs attention" />}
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
            <button type="button" className="link" onClick={() => setDlg({ type: 'confirm', title: 'Restore all default settings?', label: 'Restore defaults', danger: true, body: 'Every setting in this window goes back to the demo defaults, including the demo sign-ins. The theme stays as it is.', onYes: () => { setS(DEFAULTS); say('Settings restored to defaults'); } })}>Restore defaults</button>
          </footer>
        </div>
      </div>
    </div>,
    document.body,
  );
}
