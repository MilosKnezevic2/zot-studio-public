import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, ExternalLink, RotateCw, ArrowLeft, Lock, Smartphone, Tablet, Laptop, Monitor, Plus, Check, TriangleAlert,
  CircleCheck, Sparkles, Upload, Undo2, GitBranch, GitPullRequest, GitMerge, Download, RefreshCw, Archive, ArchiveRestore,
  RotateCcw, Trash2, Github, Maximize2, ScanSearch, MonitorSmartphone, Search, Save, AppWindow, Play, FilePen,
  ArrowDownUp, GitCommitHorizontal, CircleDot,
} from 'lucide-react';
import { I, useSize, Tip, InfoDot, DiffStat, Modal, notify, openUrl } from './ui.jsx';
import { GIT_ACTIONS } from './gitActions.js';
import { changes as fileChanges, branches, commits } from './data.js';
import { deviceLibrary, allDevices, loadMyDevices, saveMyDevices, DEFAULT_MY_DEVICES, defaultDevices, cleanDevices } from './devices.js';
import { fakeSiteHtml } from './fakeSite.js';

const KIND_ICON = { phone: Smartphone, tablet: Tablet, laptop: Laptop, desktop: Monitor };
const MIN_W = 320, MAX_W = 2560;

export function PanelHead({ title, meta, onClose, children }) {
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

export function GitButton({ action, onClick, icon, label, badge, disabled, variant = '', place = 'top' }) {
  const info = GIT_ACTIONS[action];
  return (
    <Tip info={info} place={place}>
      <button className={`gbtn ${variant}`} onClick={onClick} disabled={disabled}>
        <I i={icon} s={14} />
        <span>{label || info.title}</span>
        {badge ? <span className="gbtn-badge">{badge}</span> : null}
        <InfoDot />
      </button>
    </Tip>
  );
}

/* ================================================================ Changes */
export function DiffView({ file }) {
  return (
    <div className="diff">
      {file.diff.map((r, i) => {
        if (r.t === 'h') return <div key={i} className="dl hunk"><span className="ln" /><span className="ln" /><span className="sg" /><span className="dc">{r.l}</span></div>;
        return (
          <div key={i} className={`dl ${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}`}>
            <span className="ln">{r.a ?? ''}</span>
            <span className="ln">{r.b ?? ''}</span>
            <span className="sg">{r.t === ' ' ? '' : r.t === '-' ? '−' : '+'}</span>
            <span className="dc">{r.l || ' '}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ================================================================ Preview */
export function parseBreakpoints(html) {
  const out = new Set();
  const re = /@media[^{]*?\((?:max|min)-width:\s*(\d+)px\)/g;
  let m;
  while ((m = re.exec(html))) out.add(+m[1]);
  return [...out].sort((a, b) => a - b);
}

export function measureOverflow(iframe) {
  try {
    const d = iframe.contentDocument.documentElement;
    return Math.max(0, d.scrollWidth - d.clientWidth);
  } catch { return 0; }
}

export function WidthTrack({ width, setWidth, breakpoints, zones, scanning, progress }) {
  const pct = (w) => ((Math.log(w) - Math.log(MIN_W)) / (Math.log(MAX_W) - Math.log(MIN_W))) * 100;
  const fromPct = (p) => Math.round(Math.exp(Math.log(MIN_W) + (p / 100) * (Math.log(MAX_W) - Math.log(MIN_W))));
  const trackRef = useRef(null);
  const onDown = (e) => {
    const r = trackRef.current.getBoundingClientRect();
    if (e.button !== 0 || !r.width) return;
    e.preventDefault();
    const set = (x) => setWidth(Math.max(MIN_W, Math.min(MAX_W, fromPct(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100))))));
    set(e.clientX);
    document.body.classList.add('resizing');
    const move = (ev) => set(ev.clientX);
    const up = () => { document.body.classList.remove('resizing'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); window.removeEventListener('blur', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', up);
  };
  const labels = [320, 480, 768, 1024, 1440, 1920, 2560];
  return (
    <div className="wtrack-wrap">
      <div className="wtrack" ref={trackRef} onMouseDown={onDown}>
        <div className="wtrack-rail" />
        {zones.map((z, i) => <div key={i} className="wzone" style={{ left: `${pct(z[0])}%`, width: `${Math.max(0.6, pct(z[1]) - pct(z[0]))}%` }} title={`Overflow between ${z[0]} and ${z[1]} px`} />)}
        {breakpoints.map(b => <div key={b} className="wbp" style={{ left: `${pct(b)}%` }} title={`CSS breakpoint ${b}px`}><span>{b}</span></div>)}
        {scanning && <div className="wscan" style={{ width: `${progress}%` }} />}
        <div className="wthumb" style={{ left: `${pct(width)}%` }}><span>{width}</span></div>
      </div>
      <div className="wlabels">{labels.map(l => <span key={l} style={{ left: `${pct(l)}%` }}>{l}</span>)}</div>
    </div>
  );
}

/* ============================================================ Device manager */
export function DeviceManager({ myDevices, setMyDevices, onClose, toast }) {
  const [list, setList] = useState(myDevices);
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState({ name: '', w: '', h: '' });
  const has = (d) => list.some(x => x.id === d.id);
  const toggle = (d) => setList(l => (has(d) ? l.filter(x => x.id !== d.id) : [...l, d]));
  const ql = q.toLowerCase();
  return (
    <Modal title="Devices" sub="Pick the sizes you test on. They show up as quick buttons in Preview and in every automatic responsive check." onClose={onClose} width={860}
      actions={<>
        <button className="btn ghost" onClick={() => setList(defaultDevices())}><I i={RotateCcw} s={14} /> Recommended set</button>
        <div className="grow" />
        <button className="btn" onClick={onClose}>Cancel</button>
        {list.length === 0 && <span className="muted small">Pick at least one device</span>}
        <button className="btn primary" disabled={list.length === 0} onClick={() => { const clean = cleanDevices(list); if (!clean.length) return; setMyDevices(clean); saveMyDevices(clean); toast(`Saved ${clean.length} device${clean.length === 1 ? '' : 's'} as your defaults`); onClose(); }}><I i={Save} s={14} /> Save as my defaults</button>
      </>}>
      <div className="devmgr">
        <div className="devlib">
          <div className="search-in"><I i={Search} s={14} className="muted" /><input placeholder="Search devices or widths…" value={q} onChange={e => setQ(e.target.value)} autoFocus /></div>
          <div className="devlib-list">
            {deviceLibrary.map(g => {
              const items = g.items.filter(d => !ql || `${d.name} ${d.w}`.toLowerCase().includes(ql));
              if (!items.length) return null;
              return (
                <div key={g.group}>
                  <div className="pop-h">{g.group}</div>
                  {items.map(d => {
                    const Ic = KIND_ICON[d.kind] || Monitor;
                    return (
                      <button key={d.id} className={`devrow ${has(d) ? 'on' : ''}`} onClick={() => toggle(d)}>
                        <span className="cbox">{has(d) && <I i={Check} s={12} w={3} />}</span>
                        <I i={Ic} s={14} className="muted" />
                        <span className="devrow-n">{d.name}</span>
                        {d.note && <span className="devrow-note">{d.note}</span>}
                        <span className="devrow-s mono">{d.w}{d.widthOnly ? '' : ` × ${d.h}`}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
        <div className="devmine">
          <div className="pop-h">My devices · {list.length}</div>
          <div className="devmine-list">
            {list.map((d, i) => {
              const Ic = KIND_ICON[d.kind] || Monitor;
              return (
                <div key={d.id} className="devmine-row">
                  <span className="devmine-i">{i + 1}</span>
                  <I i={Ic} s={14} />
                  <span className="devrow-n">{d.name}</span>
                  <span className="devrow-s mono">{d.w}</span>
                  <button className="ibtn xs" onClick={() => toggle(d)} title="Remove"><I i={X} s={13} /></button>
                </div>
              );
            })}
          </div>
          <div className="pop-h">Add custom size</div>
          <div className="custom-dev">
            <input className="input" placeholder="Name" value={custom.name} onChange={e => setCustom(c => ({ ...c, name: e.target.value }))} />
            <input className="input num" placeholder="W" inputMode="numeric" maxLength={4} value={custom.w} onChange={e => setCustom(c => ({ ...c, w: e.target.value.replace(/\D/g, '') }))} />
            <input className="input num" placeholder="H" inputMode="numeric" maxLength={4} value={custom.h} onChange={e => setCustom(c => ({ ...c, h: e.target.value.replace(/\D/g, '') }))} />
            {(() => {
              const w = Math.round(+custom.w), h = Math.round(+custom.h) || 900;
              const okW = w >= 200 && w <= 4000, okH = h >= 200 && h <= 4000;
              const full = list.length >= 24;
              return (
                <button className="btn" disabled={!okW || !okH || full} title={full ? 'At most 24 devices' : !custom.w ? 'Enter a width' : !okW ? 'Width must be 200 to 4000 px' : !okH ? 'Height must be 200 to 4000 px' : 'Add this size'} onClick={() => {
                  setList(l => [...l, { id: `custom-${w}-${h}-${Date.now()}`, name: (custom.name.trim() || `Custom ${w}`).slice(0, 40), w, h, kind: w < 600 ? 'phone' : w < 1100 ? 'tablet' : w < 1700 ? 'laptop' : 'desktop' }]);
                  setCustom({ name: '', w: '', h: '' });
                }}><I i={Plus} s={14} /></button>
              );
            })()}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ========================================================= Responsive board */
export function ResponsiveBoard({ project, myDevices, onClose, onAskFix, onPick, variant, setVariant, onManage }) {
  const [status, setStatus] = useState({});
  const ref = useRef(null);
  const size = useSize(ref);
  const html = useMemo(() => fakeSiteHtml({ variant }), [variant]);
  useEffect(() => { setStatus({}); }, [variant, myDevices]);
  const gaps = 18 * Math.max(0, myDevices.length - 1) + 48;
  const totalW = Math.max(1, myDevices.reduce((s, d) => s + d.w, 0));
  const maxH = Math.max(1, ...myDevices.map(d => d.h));
  const scale = Math.max(0.05, Math.min(1, (size.w - gaps - myDevices.length * 8) / totalW, (size.h - 80) / maxH)) || 0.05;
  const issues = Object.values(status).filter(v => v > 0).length;
  const checked = Object.keys(status).length;
  return (
    <div className="board">
      <div className="board-h">
        <I i={MonitorSmartphone} s={18} />
        <b>All devices</b>
        <span className="muted mono small">localhost:{project.dev.port}{project.dev.path}</span>
        <div className="seg xs">
          <button className={variant === 'after' ? 'on' : ''} onClick={() => setVariant('after')}><I i={GitBranch} s={12} /> {project.branch}</button>
          <button className={variant === 'before' ? 'on' : ''} onClick={() => setVariant('before')}>main</button>
        </div>
        <div className="grow" />
        {checked === myDevices.length && (issues
          ? <span className="ovf bad big"><I i={TriangleAlert} s={14} /> {issues} of {myDevices.length} devices overflow</span>
          : <span className="ovf good big"><I i={CircleCheck} s={14} /> All {myDevices.length} devices fit</span>)}
        {issues > 0 && <button className="btn primary" onClick={onAskFix}><I i={Sparkles} s={14} /> Ask zot to fix</button>}
        <button className="btn sm ghost" onClick={onManage}><I i={Plus} s={13} /> Devices</button>
        <button className="ibtn" onClick={onClose} title="Close (Esc)"><I i={X} s={18} /></button>
      </div>
      <div className="board-frames" ref={ref}>
        <div className="board-row">
          {myDevices.length === 0 && <div className="panel-empty"><I i={MonitorSmartphone} s={26} className="muted" /><b>No devices picked</b><button className="btn primary" onClick={onManage}><I i={Plus} s={14} /> Choose devices</button></div>}
          {size.h > 0 && myDevices.map(d => {
            const ov = status[d.id];
            const Ic = KIND_ICON[d.kind] || Monitor;
            return (
              <button key={d.id} className={`bframe ${ov > 0 ? 'bad' : ''}`} style={{ width: d.w * scale }} onClick={() => onPick(d.w)} title={`${d.name} · ${d.w}×${d.h} · open in Preview`}>
                <div className="bframe-h">
                  <I i={Ic} s={13} /> <span className="mono bf-w">{d.w}</span>
                  <div className="grow" />
                  {ov === undefined ? null : ov > 0 ? <span className="ovf bad">+{ov}px</span> : <I i={Check} s={13} className="ok" />}
                </div>
                <div className="frame-wrap" style={{ width: d.w * scale, height: d.h * scale }}>
                  <iframe title={d.name} srcDoc={html} style={{ width: d.w, height: d.h, transform: `scale(${scale})` }}
                    onLoad={(e) => { const v = measureOverflow(e.currentTarget); setStatus(s => ({ ...s, [d.id]: v })); }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* =================================================================== Git */
const PRS = [
  { n: 412, t: 'maple-dental: fluid headings and services grid', branch: 'DC-Maple-Dental', checks: 'pending', mine: true, draft: true },
  { n: 411, t: 'harbor: phone optional in contact form', branch: 'DC-Harbor-Dental', checks: 'passing', review: 'Approved by Alex' },
  { n: 409, t: 'DC-Birch-Dental: new tenant, 1:1 copy', branch: 'DC-Birch-Dental', checks: 'passing', review: 'Review requested' },
  { n: 402, t: 'consent: block maps until accepted', branch: 'hotfix/consent-banner', checks: 'failing', review: 'Changes requested' },
];

export function GitPanel({ project, branch, git, setGit, toast, onClose, onBranches }) {
  if (!project.repo) {
    return (
      <div className="panel">
        <PanelHead title="Git" onClose={onClose} />
        <div className="panel-empty">
          <I i={Github} s={30} className="muted" />
          <b>{project.gitLocal ? 'Local Git, not on GitHub' : 'No version control yet'}</b>
          <span className="muted">{project.gitLocal ? 'Changes are tracked on this computer only. Connect GitHub to back up, share and open pull requests.' : 'Studio can track every change so anything can be undone. GitHub is optional.'}</span>
          <div className="row-gap">
            {!project.gitLocal && <GitButton action="initGit" icon={GitBranch} variant="primary" onClick={() => toast('Git initialised')} />}
            <GitButton action="connectRepo" icon={Github} onClick={() => toast('Repository created: sam-taylor/' + project.name)} />
          </div>
        </div>
      </div>
    );
  }
  const ahead = git === 'dirty' || git === 'committed' ? (git === 'committed' ? 2 : 1) : 0;
  const recent = branches.slice(0, 6);
  return (
    <div className="panel">
      <PanelHead title="Git" meta={<span className="mono">{project.repo.owner}/{project.repo.name}</span>} onClose={onClose}>
        <GitButton action="openGitHub" icon={ExternalLink} label="GitHub" variant="ghost" place="bottom" onClick={() => { openUrl(`https://github.com/${project.repo.owner}/${project.repo.name}`); toast('Opening the repository on GitHub'); }} />
      </PanelHead>
      <div className="panel-scroll">
        <section className="gsec">
          <div className="gcur">
            <span className="gcur-ic"><I i={GitBranch} s={16} /></span>
            <div className="gcur-main">
              <div className="gcur-n">{branch}</div>
              <div className="muted small">
                {git === 'dirty' ? '3 files changed · ' : ''}{ahead ? `${ahead} commit${ahead > 1 ? 's' : ''} not pushed` : 'in sync with GitHub'} · branched from main
              </div>
            </div>
          </div>
          <div className="gactions">
            <GitButton action="sync" icon={ArrowDownUp} variant="primary" onClick={() => { setGit(git === 'dirty' ? 'dirty' : 'pushed'); toast('Synced with origin'); }} />
            <GitButton action="commit" icon={GitCommitHorizontal} badge={git === 'dirty' ? 3 : 0} disabled={git !== 'dirty'} onClick={() => { setGit('committed'); toast('Committed'); }} />
            <GitButton action="push" icon={Upload} badge={ahead} disabled={!ahead || git === 'dirty'} onClick={() => { setGit('pushed'); toast('Pushed'); }} />
            <GitButton action="pull" icon={Download} onClick={() => toast('Already up to date')} />
            <GitButton action="fetch" icon={RefreshCw} onClick={() => toast('Fetched · 2 new branches on GitHub')} />
            <GitButton action="stash" icon={Archive} disabled={git !== 'dirty'} onClick={() => toast('Changes stashed')} />
            <GitButton action="unstash" icon={ArchiveRestore} onClick={() => toast('Nothing stashed')} />
            <GitButton action="newBranch" icon={Plus} onClick={() => toast('New branch from main…')} />
            <GitButton action="createPR" icon={GitPullRequest} disabled={git === 'dirty'} onClick={() => { setGit('pr'); toast('Pull request #412 opened'); }} />
          </div>
          <div className="gactions danger-zone">
            <span className="dz-l">Careful</span>
            <GitButton action="undoCommit" icon={RotateCcw} variant="ghost" disabled={ahead === 0} onClick={() => toast('Last commit undone, changes kept')} />
            <GitButton action="discard" icon={Undo2} variant="ghost danger" disabled={git !== 'dirty'} onClick={() => toast('Discarded · backup stash kept 7 days')} />
            <GitButton action="deleteBranch" icon={Trash2} variant="ghost danger" onClick={() => toast('Pick a branch in the branch list to delete it')} />
          </div>
        </section>

        <section className="gsec">
          <div className="gsec-h">Pull requests <span className="cnt-m">{PRS.length}</span></div>
          {PRS.map(pr => (
            <div key={pr.n} className="prrow">
              <span className={`pr-dot ${pr.checks}`}><I i={pr.draft ? CircleDot : GitPullRequest} s={14} /></span>
              <div className="prrow-main">
                <div className="prrow-t"><span className="muted">#{pr.n}</span> {pr.t}</div>
                <div className="prrow-m">
                  <span className="mono">{pr.branch}</span>
                  <span className={`chk ${pr.checks}`}>{pr.checks === 'passing' ? <I i={CircleCheck} s={12} /> : pr.checks === 'failing' ? <I i={TriangleAlert} s={12} /> : <I i={RefreshCw} s={12} />} {pr.checks}</span>
                  {pr.review && <span>{pr.review}</span>}
                  {pr.draft && <span>draft</span>}
                </div>
              </div>
              {pr.checks === 'passing' && <GitButton action="merge" icon={GitMerge} label="Merge" variant="sm" onClick={() => toast(`PR #${pr.n} squashed and merged`)} />}
            </div>
          ))}
        </section>

        <section className="gsec">
          <div className="gsec-h">Recently changed branches <div className="grow" /><button className="link" onClick={onBranches}>All {branches.length} branches</button></div>
          {recent.map(b => (
            <div key={b.name} className={`brow ${b.name === branch ? 'on' : ''}`} title={`Last change ${b.abs} by ${b.author}`}>
              <span className="brow-ic">{b.name === branch ? <I i={Check} s={13} className="accent-t" /> : <I i={GitBranch} s={13} className="muted" />}</span>
              <span className="brow-n">{b.name}</span>
              <span className="brow-ab">{b.ahead > 0 && <span>↑{b.ahead}</span>}{b.behind > 0 && <span>↓{b.behind}</span>}</span>
              <span className="brow-t">{b.rel}</span>
            </div>
          ))}
        </section>

        <section className="gsec">
          <div className="gsec-h">History</div>
          {commits.map((c, i) => (
            <div key={c.sha} className="crow">
              <span className={`cgraph ${i === 0 ? 'first' : ''} ${c.merge ? 'merge' : ''}`}><span /></span>
              <div className="crow-main">
                <div className="crow-m">{c.msg}</div>
                <div className="crow-meta"><span className="mono">{c.sha}</span> · {c.author} · {c.time}{c.local && git !== 'pushed' && git !== 'pr' && <span className="tag warn">not pushed</span>}</div>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

export { FilePen };
