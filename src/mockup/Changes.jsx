// Changes panel: file list + diff + commit box. Built to stay usable with hundreds of changed files:
// the list scrolls on its own, can be filtered, folders collapse, and the divider under it can be dragged.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, CircleCheck, ExternalLink, GitCommitHorizontal, Search, Sparkles, Undo2, Upload, X, ChevronsDownUp, ChevronsUpDown, FileDiff } from 'lucide-react';
import { I, DiffStat, Resizer, notify, useStoredNumber, useSize, store } from '../ui/ui.jsx';
import { PanelHead, GitButton, DiffView } from './Panels.jsx';
import { changes as baseChanges, manyChanges } from './data.js';

const STATUS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed' };
const DEMO_SIZES = [3, 40, 250];

export function ChangesPanel({ file, setFile, git, setGit, toast, onClose, branch }) {
  const [demoN, setDemoN] = useState(() => { const n = store.get('zs.demoFiles', 3); return DEMO_SIZES.includes(n) ? n : 3; });
  const files = useMemo(() => (demoN > baseChanges.length ? manyChanges(demoN) : baseChanges), [demoN]);
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState({});
  const [msg, setMsg] = useState('maple-dental: fluid headings and services grid on phones\n\nHeadings use clamp() and hyphenation instead of break-all; the services grid collapses 3 → 2 → 1 columns. Fixes 112px horizontal overflow at 390px.');
  const [msgOpen, setMsgOpen] = useState(true);
  const [listH, setListH] = useStoredNumber('zs.changesListH', 240, 72, 1200);
  const bodyRef = useRef(null);
  const body = useSize(bodyRef);
  const listRef = useRef(null);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => (needle ? files.filter(f => f.path.toLowerCase().includes(needle)) : files), [files, needle]);
  const groups = useMemo(() => {
    const m = new Map();
    for (const f of shown) {
      const i = f.path.lastIndexOf('/');
      const dir = i >= 0 ? f.path.slice(0, i) : '';
      if (!m.has(dir)) m.set(dir, []);
      m.get(dir).push(f);
    }
    return [...m.entries()].map(([dir, items]) => ({ dir, items, add: items.reduce((s, f) => s + f.add, 0), del: items.reduce((s, f) => s + f.del, 0) }));
  }, [shown]);
  const sel = files.find(f => f.path === file) || shown[0] || files[0] || null;
  const grouped = files.length > 8;
  // Room for the list: never more than what leaves 120px for the diff.
  const maxList = Math.max(72, (body.h || 600) - 150);
  const height = Math.min(listH, maxList);
  const many = files.length > 6;

  // Keep the selected file in view when it changes from outside (e.g. clicked in the chat).
  useEffect(() => {
    const el = listRef.current && listRef.current.querySelector('.fl.on');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [sel && sel.path, demoN]);

  const setDemo = (n) => { setDemoN(n); store.set('zs.demoFiles', n); setQ(''); setClosed({}); };
  const move = (dir) => {
    const flat = groups.flatMap(g => (closed[g.dir] ? [] : g.items));
    if (!flat.length) return;
    const i = Math.max(0, flat.findIndex(f => sel && f.path === sel.path));
    setFile(flat[Math.max(0, Math.min(flat.length - 1, i + dir))].path);
  };

  if (git !== 'dirty') {
    return (
      <div className="panel">
        <PanelHead title="Changes" onClose={onClose} />
        <div className="panel-empty">
          <I i={CircleCheck} s={30} className="ok" />
          <b>Nothing to commit</b>
          <span className="muted">Every change is committed{git === 'committed' ? '' : ' and pushed'} on <span className="mono">{branch}</span>.</span>
        </div>
      </div>
    );
  }

  const add = files.reduce((s, f) => s + f.add, 0), del = files.reduce((s, f) => s + f.del, 0);
  const allClosed = groups.length > 0 && groups.every(g => closed[g.dir]);

  return (
    <div className="panel">
      <PanelHead title="Changes" meta={<><span>{files.length} files</span><DiffStat add={add} del={del} /></>} onClose={onClose}>
        <div className="seg xs demo-seg" title="Mockup only: try the panel with many changed files">
          {DEMO_SIZES.map(n => <button key={n} className={demoN === n ? 'on' : ''} onClick={() => setDemo(n)}>{n}</button>)}
        </div>
      </PanelHead>

      <div className="chg-body" ref={bodyRef}>
        {many && (
          <div className="chg-tools">
            <div className="search-in sm"><I i={Search} s={13} className="muted" />
              <input placeholder={`Filter ${files.length} files…`} value={q} onChange={e => setQ(e.target.value)}
                onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }} />
              {q && <button className="ibtn xs" title="Clear filter" onClick={() => setQ('')}><I i={X} s={12} /></button>}
            </div>
            {needle && <span className="muted small nowrap">{shown.length} of {files.length}</span>}
            {grouped && <button className="ibtn sm" title={allClosed ? 'Expand all folders' : 'Collapse all folders'} onClick={() => setClosed(allClosed ? {} : Object.fromEntries(groups.map(g => [g.dir, true])))}><I i={allClosed ? ChevronsUpDown : ChevronsDownUp} s={14} /></button>}
          </div>
        )}

        <div className="flist" ref={listRef} style={many ? { height, maxHeight: height } : undefined}
          tabIndex={0} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } }}>
          {shown.length === 0 && <div className="flist-empty">No changed file matches “{q.trim().slice(0, 40)}”. <button className="link" onClick={() => setQ('')}>Clear filter</button></div>}
          {groups.map(g => (
            <React.Fragment key={g.dir || '(root)'}>
              {grouped && (
                <button className="fl-dir" onClick={() => setClosed(c => ({ ...c, [g.dir]: !c[g.dir] }))} title={g.dir || 'Project root'}>
                  <I i={ChevronRight} s={12} className={`tw ${closed[g.dir] ? '' : 'rot'}`} />
                  <bdi className="fl-dir-n">{g.dir || 'Project root'}</bdi>
                  <span className="fl-dir-c">{g.items.length}</span>
                  <DiffStat add={g.add} del={g.del} />
                </button>
              )}
              {!(grouped && closed[g.dir]) && g.items.map(f => {
                const name = f.path.slice(f.path.lastIndexOf('/') + 1);
                return (
                  <button key={f.path} className={`fl ${grouped ? 'in' : ''} ${sel && f.path === sel.path ? 'on' : ''}`} onClick={() => setFile(f.path)} title={`${STATUS[f.status] || 'Changed'} · ${f.path}`}>
                    <span className={`fl-st st-${f.status}`}>{f.status}</span>
                    <span className="fl-n">{name}</span>
                    {!grouped && <span className="fl-d">{g.dir.split('/').slice(-2).join('/')}</span>}
                    {grouped && <span className="grow" />}
                    <DiffStat add={f.add} del={f.del} />
                  </button>
                );
              })}
            </React.Fragment>
          ))}
        </div>
        {many && <Resizer edge="bottom" value={height} onChange={setListH} min={72} max={maxList} reset={240} label="Resize the file list" />}

        {sel ? (
          <>
            <div className="diff-head">
              <span className={`fl-st st-${sel.status}`}>{sel.status}</span>
              <bdi className="mono diff-path" title={sel.path}>{sel.path}</bdi>
              <div className="grow" />
              <DiffStat add={sel.add} del={sel.del} />
              <button className="ibtn sm" title="Open in VS Code" onClick={() => notify(`Opening ${sel.path.split('/').pop()} in VS Code`)}><I i={ExternalLink} s={14} /></button>
            </div>
            <div className="diff-wrap"><DiffView file={sel} /></div>
          </>
        ) : (
          <div className="panel-empty"><I i={FileDiff} s={26} className="muted" /><b>No file selected</b></div>
        )}
      </div>

      <div className={`commit ${msgOpen ? '' : 'shut'}`}>
        <div className="commit-h">
          <button className="commit-tg" onClick={() => setMsgOpen(o => !o)} title={msgOpen ? 'Hide the message' : 'Show the message'}>
            <I i={ChevronRight} s={12} className={`tw ${msgOpen ? 'rot' : ''}`} /><I i={Sparkles} s={13} className="accent-t" />
            <span className="ellipsis">{msgOpen ? 'Message written by zot' : (msg.split('\n')[0] || 'No commit message')}</span>
          </button>
          {msgOpen && <button className="link" onClick={() => notify('zot is rewriting the commit message…')}>Regenerate</button>}
        </div>
        {msgOpen && <textarea value={msg} onChange={e => setMsg(e.target.value)} rows={3} placeholder="Describe what changed and why" />}
        <div className="commit-actions">
          <GitButton action="discard" icon={Undo2} label="Discard" variant="ghost danger" onClick={() => toast('Changes discarded · backup kept as stash for 7 days')} />
          <div className="grow" />
          <GitButton action="commit" icon={GitCommitHorizontal} disabled={!msg.trim()} onClick={() => { setGit('committed'); toast(`Committed ${files.length} files on ${branch}`); }} />
          <GitButton action="commitPush" icon={Upload} variant="primary" disabled={!msg.trim()} onClick={() => { setGit('pushed'); toast(`Committed and pushed to origin/${branch}`); }} />
        </div>
      </div>
    </div>
  );
}

export default ChangesPanel;
