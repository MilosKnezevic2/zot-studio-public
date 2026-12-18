import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Folder, FolderOpen, Github, GitBranch, ArrowDownUp, Upload, Download, GitCommitHorizontal, GitPullRequest, Play, Square,
  RotateCw, Copy, ExternalLink, Code2, Terminal, Smartphone, Check, Search, Plus, Cloud, Laptop as LaptopIcon, X, Wifi,
  ShieldAlert, ChevronUp, Link2, FolderX, Trash2,
} from 'lucide-react';
import { I, Pop, MenuItem, Tip, openUrl, copyText } from '../ui/ui.jsx';
import { GIT_ACTIONS } from '../ui/gitActions.js';
import { branches as allBranches, ports as busyPorts, LAN_IP } from './data.js';

function SbBtn({ icon, children, onClick, className = '', title, active }) {
  return (
    <button className={`sb ${className} ${active ? 'on' : ''}`} onClick={onClick} title={title}>
      {icon && <I i={icon} s={13} />}{children}
    </button>
  );
}

function SbAction({ action, icon, onClick, badge, disabled, label }) {
  const info = GIT_ACTIONS[action];
  return (
    <Tip info={info} place="top">
      <button className="sb sb-act" onClick={onClick} disabled={disabled}>
        <I i={icon} s={13} />{label && <span>{label}</span>}{badge ? <span className="sb-badge">{badge}</span> : null}
      </button>
    </Tip>
  );
}

/* ------------------------------------------------------------ branch picker */
export function BranchPicker({ current, onPick, onClose, toast }) {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('all');
  const [sort, setSort] = useState('recent');
  const list = useMemo(() => {
    let l = allBranches.filter(b => b.name.toLowerCase().includes(q.toLowerCase()));
    if (scope === 'local') l = l.filter(b => b.local);
    if (scope === 'remote') l = l.filter(b => !b.local && b.remote);
    if (scope === 'mine') l = l.filter(b => b.author.startsWith('Sam') || b.author === 'zot');
    if (sort === 'name') l = [...l].sort((a, b) => a.name.localeCompare(b.name));
    return l;
  }, [q, scope, sort]);
  return (
    <div className="bpick">
      <div className="bpick-top">
        <div className="search-in"><I i={Search} s={14} className="muted" /><input autoFocus placeholder={`Search ${allBranches.length} branches…`} value={q} onChange={e => setQ(e.target.value)} /></div>
        <div className="bpick-f">
          <div className="seg xs">
            {[['all', 'All'], ['local', 'Local'], ['remote', 'Only on GitHub'], ['mine', 'Mine']].map(([k, l]) => <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
          </div>
          <div className="grow" />
          <div className="seg xs">
            <button className={sort === 'recent' ? 'on' : ''} onClick={() => setSort('recent')}>Last change</button>
            <button className={sort === 'name' ? 'on' : ''} onClick={() => setSort('name')}>A–Z</button>
          </div>
        </div>
      </div>
      <div className="bpick-head"><span>Branch</span><span>Last change</span></div>
      <div className="bpick-list">
        {list.map(b => (
          <button key={b.name} className={`bp-row ${b.name === current ? 'on' : ''}`} onClick={() => { onPick(b.name); onClose(); }}>
            <span className="bp-ic">{b.name === current ? <I i={Check} s={14} className="accent-t" /> : <I i={GitBranch} s={14} className="muted" />}</span>
            <span className="bp-main">
              <span className="bp-n">
                {b.name}
                {b.protected && <span className="tag">protected</span>}
                {b.pr && <span className={`tag ${b.merged ? 'merged' : 'pr'}`}><I i={GitPullRequest} s={10} />#{b.pr}{b.merged ? ' merged' : ''}</span>}
                {!b.local && <span className="tag"><I i={Cloud} s={10} /> GitHub only</span>}
                {b.local && !b.remote && <span className="tag"><I i={LaptopIcon} s={10} /> local only</span>}
              </span>
              <span className="bp-msg">{b.msg} · {b.author}</span>
            </span>
            <span className="bp-ab">{b.ahead > 0 && <span className="up">↑{b.ahead}</span>}{b.behind > 0 && <span>↓{b.behind}</span>}</span>
            <span className="bp-t" title={b.abs}><span>{b.rel}</span><span className="muted">{b.abs}</span></span>
          </button>
        ))}
        {list.length === 0 && <div className="pal-empty">No branches match</div>}
      </div>
      <div className="bpick-foot">
        <Tip info={GIT_ACTIONS.newBranch}><button className="btn sm" onClick={() => toast('New branch from main…')}><I i={Plus} s={13} /> New branch from main</button></Tip>
        <Tip info={GIT_ACTIONS.fetch}><button className="btn sm ghost" onClick={() => toast('Fetched · branch list updated')}><I i={RotateCw} s={13} /> Refresh from GitHub</button></Tip>
        <div className="grow" />
        <span className="muted small">↑ commits only here · ↓ commits only on GitHub</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- dev server */
function QR({ text }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { QRCode.toDataURL(text, { margin: 1, width: 168, color: { dark: '#111111', light: '#ffffff' } }).then(setSrc).catch(() => {}); }, [text]);
  return src ? <img className="qr" src={src} alt={`QR code for ${text}`} /> : <div className="qr" />;
}

export function DevServerPanel({ project, dev, setDev, toast, onClose }) {
  const [port, setPort] = useState(String(dev.port));
  const [lan, setLan] = useState(dev.lan);
  const portNum = +port;
  const clash = busyPorts.find(p => p.port === portNum && !(p.mine && p.what.includes(project.name)));
  const suggestions = [3000, 3001, 3002, 3005, 4000, 5173, 5174, 8080, 8000].filter(p => !busyPorts.some(b => b.port === p)).slice(0, 4);
  const localUrl = `http://localhost:${dev.port}${project.dev.path}`;
  const lanUrl = `http://${LAN_IP}:${dev.port}${project.dev.path}`;
  return (
    <div className="devp">
      <div className="devp-h">
        <span className={`devdot ${dev.on ? 'on' : ''}`} />
        <b>{dev.on ? 'Dev server running' : 'Dev server stopped'}</b>
        <span className="muted small">{project.dev.framework}</span>
        <div className="grow" />
        <button className="ibtn sm" onClick={onClose}><I i={X} s={14} /></button>
      </div>

      <div className="devp-row">
        <label className="devp-l">Command</label>
        <code className="devp-cmd">{project.dev.cmd}{lan ? ' -- -H 0.0.0.0' : ''} -- -p {port || '…'}</code>
      </div>

      <div className="devp-row">
        <label className="devp-l">Port</label>
        <div className="portin">
          <input className={`input mono ${clash ? 'bad' : ''}`} value={port} onChange={e => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} />
          {suggestions.map(s => <button key={s} className="chip-s" onClick={() => setPort(String(s))}>{s}</button>)}
        </div>
      </div>
      {clash && <div className="devp-warn"><I i={ShieldAlert} s={14} /> Port {portNum} is used by <b>{clash.proc}</b> ({clash.what}). Pick another or stop that process.</div>}

      <button className={`devp-toggle ${lan ? 'on' : ''}`} onClick={() => setLan(v => !v)}>
        <I i={Wifi} s={15} />
        <span><b>Open on my phone</b><span className="muted small">Listens on your Wi-Fi so devices on the same network can open it</span></span>
        <span className="toggle"><span /></span>
      </button>

      <div className="devp-actions">
        {dev.on ? (
          <>
            <button className="btn danger-soft" onClick={() => { setDev(d => ({ ...d, on: false })); toast('Dev server stopped'); }}><I i={Square} s={12} fill="currentColor" /> Stop</button>
            <button className="btn" onClick={() => { setDev(d => ({ ...d, port: portNum, lan })); toast(`Restarted on :${portNum}`); }}><I i={RotateCw} s={14} /> Restart{portNum !== dev.port || lan !== dev.lan ? ' with new settings' : ''}</button>
          </>
        ) : (
          <button className="btn primary" disabled={!!clash || !portNum} onClick={() => { setDev({ on: true, port: portNum, lan }); toast(`Dev server started on :${portNum}`); }}><I i={Play} s={13} fill="currentColor" /> Start on :{port}</button>
        )}
      </div>

      {dev.on && (
        <div className="devp-urls">
          <div className="url-row">
            <I i={LaptopIcon} s={14} className="muted" />
            <span className="url-l">This computer</span>
            <a className="mono url-v" href="#" onClick={e => e.preventDefault()}>{localUrl}</a>
            <button className="ibtn xs" title="Copy" onClick={() => copyText(localUrl, 'Link copied')}><I i={Copy} s={13} /></button>
            <button className="ibtn xs" title="Open in browser" onClick={() => { openUrl(localUrl); toast('Opening in your browser'); }}><I i={ExternalLink} s={13} /></button>
          </div>
          {dev.lan ? (
            <div className="lan">
              <QR text={lanUrl} />
              <div className="lan-txt">
                <div className="url-row">
                  <I i={Smartphone} s={14} className="muted" />
                  <span className="url-l">Phone / tablet</span>
                </div>
                <div className="mono lan-url">{lanUrl}</div>
                <span className="muted small">Scan with the phone camera. Phone and PC must be on the same Wi-Fi.</span>
                <button className="btn sm" onClick={() => copyText(lanUrl, 'Phone link copied')}><I i={Copy} s={13} /> Copy link</button>
              </div>
            </div>
          ) : (
            <div className="url-row dim"><I i={Smartphone} s={14} /><span className="url-l">Phone</span><span className="muted small">Turn on “Open on my phone” and restart</span></div>
          )}
        </div>
      )}

      <div className="devp-logs">
        <div className="devp-l">Output</div>
        <pre className="logs">{dev.on ? `▲ ${project.dev.framework}\n- Local:   ${localUrl}\n${dev.lan ? `- Network: ${lanUrl}\n` : ''}✓ Ready in 2.1s\n✓ Compiled /[tenant]/[lang] in 812ms\nGET ${project.dev.path} 200 in 94ms` : 'Not running.'}</pre>
      </div>

      <details className="ports">
        <summary><span>Ports in use on this computer</span><span className="muted small">{busyPorts.length}</span></summary>
        <div className="ports-list">
          {busyPorts.map(p => (
            <div key={p.port} className={`port-row ${p.system ? 'sys' : ''}`}>
              <span className="mono port-n">:{p.port}</span>
              <span className="port-what">{p.what}</span>
              <span className="mono muted small">{p.proc} · {p.pid}</span>
              {p.system
                ? <span className="tag">system</span>
                : <Tip info={{ title: `Stop :${p.port}`, risk: p.mine ? 'safe' : 'care', what: `Ends ${p.proc} (PID ${p.pid}) to free port ${p.port}.`, watch: p.mine ? undefined : 'This is not a Studio server. Stopping it may break the app that owns it.' }}>
                  <button className="ibtn xs danger" onClick={() => toast(`Stopped ${p.proc} on :${p.port}`)}><I i={Square} s={11} fill="currentColor" /></button>
                </Tip>}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/* ---------------------------------------------------------------- the bar */
export default function StatusBar({ project, branch, setBranch, git, setGit, dev, setDev, toast, onOpenGitPanel, onOpenChanges }) {
  const [pop, setPop] = useState(null);
  const open = (id) => (e) => { const el = e.currentTarget; setPop(p => (p && p.id === id ? null : { id, el })); };
  const close = () => setPop(null);
  // A menu belongs to the project it was opened for: switching chat or project closes it.
  const pidNow = project ? project.id : null;
  useEffect(() => { setPop(null); }, [pidNow]);

  if (!project) {
    return (
      <footer className="sbar">
        <SbBtn icon={FolderX} className="muted">No project</SbBtn>
        <span className="sb-sep" />
        <span className="sb muted">Runs in your home folder · no Git</span>
        <div className="grow" />
        <button className="sb" onClick={() => toast('Pick a folder to turn this chat into a project')}><I i={Link2} s={13} /> Attach to a folder</button>
      </footer>
    );
  }

  const ahead = git === 'committed' ? 2 : git === 'dirty' ? 1 : 0;
  const dirty = git === 'dirty' ? 3 : 0;
  const gh = project.repo ? `https://github.com/${project.repo.owner}/${project.repo.name}` : '';
  return (
    <footer className="sbar">
      <SbBtn icon={Folder} onClick={open('folder')} title={project.path} active={pop?.id === 'folder'} className="sb-folder"><span className="sb-t">{project.name}</span></SbBtn>

      {project.repo ? (
        <SbBtn icon={Github} onClick={open('repo')} active={pop?.id === 'repo'} title={`${project.repo.owner}/${project.repo.name}`} className="sb-repo">
          <span className="sb-dim">{project.repo.owner}/</span><span className="sb-t">{project.repo.name}</span>
        </SbBtn>
      ) : (
        <Tip info={GIT_ACTIONS.connectRepo}><button className="sb muted" onClick={() => toast('Create or link a GitHub repo…')}><I i={Github} s={13} /> Not on GitHub</button></Tip>
      )}

      {project.branch ? (
        <SbBtn icon={GitBranch} onClick={open('branch')} active={pop?.id === 'branch'} className="sb-branch">
          <span className="mono">{branch}</span>
          {dirty > 0 && <span className="sb-dirty" title={`${dirty} uncommitted files`}>●</span>}
          {ahead > 0 && <span className="sb-ab" title="Commits not pushed">↑{ahead}</span>}
        </SbBtn>
      ) : (
        <Tip info={GIT_ACTIONS.initGit}><button className="sb muted" onClick={() => toast('Git initialised')}><I i={GitBranch} s={13} /> No Git</button></Tip>
      )}

      {project.branch && (
        <div className="sb-group">
          <SbAction action="sync" icon={ArrowDownUp} onClick={() => toast('Synced with GitHub')} disabled={!project.repo} />
          <SbAction action="commit" icon={GitCommitHorizontal} badge={dirty} disabled={!dirty} onClick={() => { setGit('committed'); toast('Committed'); }} />
          <SbAction action="push" icon={Upload} badge={git === 'committed' ? 2 : 0} disabled={!project.repo || git !== 'committed'} onClick={() => { setGit('pushed'); toast('Pushed'); }} />
          <SbAction action="pull" icon={Download} disabled={!project.repo} onClick={() => toast('Already up to date')} />
          <SbAction action="createPR" icon={GitPullRequest} disabled={!project.repo || git === 'dirty'} onClick={() => { setGit('pr'); toast('Pull request #412 opened'); }} />
          <button className="sb sb-more" onClick={onOpenGitPanel} title="All Git actions"><I i={ChevronUp} s={13} /></button>
        </div>
      )}

      <div className="grow" />

      {project.dev && (
        <SbBtn onClick={open('dev')} active={pop?.id === 'dev'} className={`sb-dev ${dev.on ? 'on' : ''}`}>
          <span className={`devdot ${dev.on ? 'on' : ''}`} />
          {dev.on ? <><span className="mono">localhost:{dev.port}</span>{dev.lan && <span className="sb-lan"><span className="sb-sep2">·</span><I i={Smartphone} s={12} /><span className="mono">{LAN_IP}</span></span>}</> : 'Start dev server'}
        </SbBtn>
      )}

      {pop?.id === 'folder' && (
        <Pop anchor={pop.el} onClose={close} place="top" width={380}>
          <div className="pop-info"><div className="pop-info-l">Project folder</div><div className="mono pop-path">{project.path}</div></div>
          <div className="pop-sep" />
          <MenuItem icon={FolderOpen} label="Open in Explorer" onClick={() => { close(); if (window.zot && window.zot.openPath) window.zot.openPath(project.path); toast(`Opening ${project.name} in Explorer`); }} />
          <MenuItem icon={Code2} label="Open in VS Code" onClick={() => { close(); toast(`Opening ${project.name} in VS Code`); }} />
          <MenuItem icon={Terminal} label="Open terminal here" onClick={() => { close(); toast('Opening a terminal in the project folder'); }} />
          <MenuItem icon={Copy} label="Copy path" onClick={() => { close(); copyText(project.path, 'Path copied'); }} />
        </Pop>
      )}
      {pop?.id === 'repo' && project.repo && (
        <Pop anchor={pop.el} onClose={close} place="top" width={340}>
          <div className="pop-info">
            <div className="pop-info-l">GitHub repository</div>
            <div className="pop-repo"><I i={Github} s={16} /> <b>{project.repo.owner}/{project.repo.name}</b> <span className="tag">{project.repo.private ? 'private' : 'public'}</span></div>
            <div className="muted small">Signed in as sam-taylor</div>
          </div>
          <div className="pop-sep" />
          <MenuItem icon={ExternalLink} label="Open on GitHub" hint="browser" onClick={() => { close(); openUrl(gh); toast('Opening the repository on GitHub'); }} />
          <MenuItem icon={GitPullRequest} label="Pull requests" hint={`${project.repo.prs} open`} onClick={() => { close(); onOpenGitPanel(); }} />
          <MenuItem icon={ShieldAlert} label="Issues" hint={`${project.repo.issues} open`} onClick={() => { close(); openUrl(gh + '/issues'); toast('Opening issues on GitHub'); }} />
          <MenuItem icon={Check} label="Actions" hint={project.repo.checks} onClick={() => { close(); openUrl(gh + '/actions'); toast('Opening Actions on GitHub'); }} />
          <MenuItem icon={Copy} label="Copy clone URL" onClick={() => { close(); copyText(gh + '.git', 'Clone URL copied'); }} />
          <div className="pop-sep" />
          <MenuItem icon={Trash2} label="Disconnect from GitHub" danger onClick={() => { close(); toast('Studio would ask to confirm before disconnecting'); }} />
        </Pop>
      )}
      {pop?.id === 'branch' && project.branch && (
        <Pop anchor={pop.el} onClose={close} place="top" width={620} className="pop-flush">
          <BranchPicker current={branch} onPick={(b) => { setBranch(b); toast(`Switched to ${b}`); }} onClose={close} toast={toast} />
        </Pop>
      )}
      {pop?.id === 'dev' && project.dev && (
        <Pop anchor={pop.el} onClose={close} place="top" align="end" width={440} className="pop-flush">
          <DevServerPanel project={project} dev={dev} setDev={setDev} toast={toast} onClose={close} />
        </Pop>
      )}
      <span hidden>{onOpenChanges ? '' : ''}</span>
    </footer>
  );
}
