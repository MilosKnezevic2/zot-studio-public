// New project: where the folder comes from, and (always asked, right away) what happens with GitHub.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, FolderPlus, Github, HardDrive, Link2, Plus, Search, Lock, Globe, LoaderCircle, CircleCheck, TriangleAlert, CircleAlert, RefreshCw, Download } from 'lucide-react';
import { I, Modal } from '../mockup/ui.jsx';
import { api } from './api.js';

const REPO_NAME = /^[A-Za-z0-9._-]{1,100}$/;
const slug = (s) => String(s || '').trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[.-]+/, '').slice(0, 100);
const base = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const BAD_FOLDER = /[<>:"/\\|?*\x00-\x1f]/;
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

function Opt({ on, icon, title, sub, onClick, disabled, children }) {
  return (
    <>
      <button type="button" className={`opt ${on ? 'on' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={on}>
        <span className="opt-radio" />
        <I i={icon} s={16} />
        <span className="opt-main"><b>{title}</b><span>{sub}</span></span>
      </button>
      {on && children && <div className="opt-body">{children}</div>}
    </>
  );
}

/**
 * mode 'create': full flow. mode 'attach': an existing project that is not on GitHub yet
 * (`project` given) and only the GitHub part is shown.
 */
export default function NewProjectModal({ onClose, onCreated, toast, project = null, home = '' }) {
  const attach = !!project;
  const [source, setSource] = useState('existing'); // existing | new | clone
  const [folder, setFolder] = useState('');
  const [parentDir, setParentDir] = useState('');
  const [name, setName] = useState('');
  const [cloneUrl, setCloneUrl] = useState('');
  const [gh, setGh] = useState(null); // null = not chosen yet: the person must decide
  const [repo, setRepo] = useState('');
  const [repoQ, setRepoQ] = useState('');
  const [newName, setNewName] = useState('');
  const [newNameTouched, setNewNameTouched] = useState(false);
  const [priv, setPriv] = useState(true);
  const [ghStatus, setGhStatus] = useState(null);
  const [repos, setRepos] = useState(null);
  const [reposErr, setReposErr] = useState('');
  const [folderInfo, setFolderInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const loadGh = async () => { const r = await api('gh:status', {}); if (alive.current) setGhStatus(r); };
  useEffect(() => { loadGh(); }, []);
  useEffect(() => { if (!parentDir && home) api('ui:get', { key: 'lastParentDir' }).then(r => { if (alive.current) setParentDir((r && r.value) || home); }); }, [home, parentDir]);

  const loadRepos = async () => {
    setRepos(null); setReposErr('');
    const r = await api('gh:repos', { limit: 200 });
    if (!alive.current) return;
    if (r.ok) setRepos(r.repos || []); else { setRepos([]); setReposErr(r.error || 'Could not load your repositories.'); }
  };
  useEffect(() => { if (gh === 'existing' && repos === null && ghStatus && ghStatus.loggedIn) loadRepos(); }, [gh, ghStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  // What is already in the chosen folder decides which GitHub choices make sense.
  const cwd = attach ? project.path : source === 'existing' ? folder : '';
  useEffect(() => {
    setFolderInfo(null);
    if (!cwd) return undefined;
    let on = true;
    api('git:info', { cwd }).then(r => { if (on && alive.current) setFolderInfo(r); });
    return () => { on = false; };
  }, [cwd]);
  const alreadyRemote = !!(folderInfo && folderInfo.ok && folderInfo.remoteUrl);
  const projName = attach ? project.name : source === 'existing' ? (name.trim() || base(folder)) : name.trim();
  useEffect(() => { if (!newNameTouched) setNewName(slug(projName)); }, [projName, newNameTouched]);

  const ghReady = !!(ghStatus && ghStatus.ok && ghStatus.installed && ghStatus.loggedIn);
  const shownRepos = useMemo(() => { const q = repoQ.trim().toLowerCase(); return (repos || []).filter(r => !q || r.nameWithOwner.toLowerCase().includes(q)).slice(0, 200); }, [repos, repoQ]);
  const nameTaken = gh === 'new' && ghStatus && ghStatus.user && (repos || []).some(r => r.nameWithOwner.toLowerCase() === `${ghStatus.user}/${newName}`.toLowerCase());

  const problems = [];
  if (!attach) {
    if (source === 'existing' && !folder) problems.push('Choose the project folder.');
    if (source !== 'existing') {
      if (!name.trim()) problems.push('Give the project a name.');
      else if (BAD_FOLDER.test(name) || /\.$/.test(name.trim()) || /^\.+$/.test(name.trim())) problems.push('The name cannot contain \\ / : * ? " < > | or end with a dot.');
      else if (RESERVED.test(name.trim())) problems.push(`${name.trim()} is a name Windows keeps for itself. Pick another one.`);
      if (!parentDir) problems.push('Choose where the folder goes.');
    }
    if (source === 'clone' && !/^([\w.-]+\/[\w.-]+|https:\/\/\S+|git@\S+)$/.test(cloneUrl.trim())) problems.push('Enter the repository as owner/name or a full address.');
  }
  if (source !== 'clone' || attach) {
    if (!alreadyRemote && gh === null) problems.push('Choose what to do about GitHub.');
    if (gh === 'existing' && !repo) problems.push('Pick the repository to connect.');
    if (gh === 'new' && !REPO_NAME.test(newName)) problems.push('Repository names use letters, digits, dots, dashes and underscores.');
    if (gh === 'new' && nameTaken) problems.push(`You already have a repository named ${newName}. Connect it instead, or choose another name.`);
    if ((gh === 'existing' || gh === 'new') && !ghReady) problems.push('Sign in to GitHub first.');
  }

  const submit = async () => {
    if (busy || problems.length) return;
    setBusy(true); setError('');
    const payload = attach
      ? { mode: 'existing', path: project.path, name: project.name, github: gh, repo, newRepo: { name: newName, private: priv } }
      : { mode: source, path: folder, parentDir, name: projName, cloneUrl: cloneUrl.trim(), github: source === 'clone' ? 'none' : (alreadyRemote ? 'none' : gh), repo, newRepo: { name: newName, private: priv }, git: true };
    const r = await api('projects:create', payload);
    if (!alive.current) return;
    setBusy(false);
    if (!r.ok) { setError(r.error || 'The project could not be created.'); if (r.steps && r.steps.length) setResult({ steps: r.steps, failed: true }); return; }
    if (!attach && parentDir) api('ui:set', { key: 'lastParentDir', value: parentDir });
    if (r.warnings) { setResult(r); return; }
    toast(attach ? `${r.project.name} is now on GitHub` : r.existed ? `That folder is already the project ${r.project.name}. It is open now.` : `Project ${r.project.name} is ready`);
    onCreated(r.project);
    onClose();
  };
  const browse = async (set, start) => { const r = await api('app:pickFolder', { start: start || home, title: 'Choose a folder' }); if (r.ok && r.path && alive.current) set(r.path); };

  if (result) {
    return (
      <Modal title={result.failed ? 'The project was not created' : 'Project created, with one thing to look at'} onClose={() => { if (result.project) onCreated(result.project); onClose(); }} width={560}
        actions={<><div className="grow" />{result.failed && <button className="btn" onClick={() => { setResult(null); setError(''); }}>Back</button>}<button className="btn primary" onClick={() => { if (result.project) onCreated(result.project); onClose(); }}>{result.project ? 'Open the project' : 'Close'}</button></>}>
        <div className="steps-res">
          {result.steps.map((s, i) => (
            <div key={i} className={`step-res ${s.ok ? '' : 'bad'}`}>
              <I i={s.ok ? CircleCheck : TriangleAlert} s={15} className={s.ok ? 'ok' : 'warn-t'} />
              <div><b>{s.label}</b>{s.ok ? (s.detail && <span>{s.detail}</span>) : <span>{s.error || 'This step did not finish.'}</span>}</div>
            </div>
          ))}
          {error && <div className="inline-err"><I i={CircleAlert} s={13} /> {error}</div>}
        </div>
      </Modal>
    );
  }

  const ghBlock = (
    <>
      <div className="npx-h">GitHub</div>
      {alreadyRemote ? (
        <div className="step-res"><I i={CircleCheck} s={15} className="ok" /><div><b>Already connected</b><span>{folderInfo.github ? `${folderInfo.github.owner}/${folderInfo.github.name}` : folderInfo.remoteUrl}</span></div></div>
      ) : (
        <>
          <Opt on={gh === 'none'} icon={HardDrive} title="Without GitHub" sub="Changes are tracked on this computer only, so anything can be undone. You can add GitHub later." onClick={() => setGh('none')} />
          <Opt on={gh === 'existing'} icon={Link2} title="Connect an existing GitHub repository" sub="For a repository that already exists on GitHub. Nothing is overwritten." onClick={() => setGh('existing')}>
            {!ghReady ? <GhLogin status={ghStatus} onRetry={loadGh} /> : (
              <>
                <div className="search-in sm"><I i={Search} s={13} className="muted" /><input placeholder="Search your repositories…" value={repoQ} onChange={e => setRepoQ(e.target.value)} autoFocus />
                  <button type="button" className="ibtn xs" title="Reload the list" onClick={loadRepos}><I i={RefreshCw} s={12} /></button></div>
                <div className="repo-list">
                  {repos === null && <div className="pal-empty"><I i={LoaderCircle} s={15} className="spin" /> Loading your repositories…</div>}
                  {reposErr && <div className="inline-err" style={{ padding: 8 }}><I i={CircleAlert} s={13} /> {reposErr}</div>}
                  {repos && !reposErr && !shownRepos.length && <div className="pal-empty">{repoQ ? 'No repository matches.' : 'You have no repositories yet.'}</div>}
                  {shownRepos.map(r => (
                    <button type="button" key={r.nameWithOwner} className={`repo-i ${repo === r.nameWithOwner ? 'on' : ''}`} onClick={() => setRepo(r.nameWithOwner)} title={r.description || r.nameWithOwner}>
                      <I i={r.private ? Lock : Globe} s={13} className="muted" /><span>{r.nameWithOwner}</span><span className="muted small">{r.private ? 'private' : 'public'}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </Opt>
          <Opt on={gh === 'new'} icon={Plus} title="Create a new GitHub repository" sub="Makes a brand new repository in your account and uploads this project to it." onClick={() => setGh('new')}>
            {!ghReady ? <GhLogin status={ghStatus} onRetry={loadGh} /> : (
              <>
                <div className="path-row">
                  <span className="muted mono small">{ghStatus.user}/</span>
                  <input className={`input mono ${newName && (!REPO_NAME.test(newName) || nameTaken) ? 'bad' : ''}`} value={newName} maxLength={100} placeholder="repository-name" onChange={e => { setNewNameTouched(true); setNewName(e.target.value.replace(/\s+/g, '-')); }} />
                </div>
                <div className="seg full">
                  <button type="button" className={priv ? 'on' : ''} onClick={() => setPriv(true)}><I i={Lock} s={13} /> Private (only people you invite)</button>
                  <button type="button" className={!priv ? 'on' : ''} onClick={() => setPriv(false)}><I i={Globe} s={13} /> Public (anyone can see it)</button>
                </div>
              </>
            )}
          </Opt>
        </>
      )}
    </>
  );

  return (
    <Modal title={attach ? `Put ${project.name} on GitHub` : 'New project'} sub={attach ? 'Choose where the code should live on GitHub.' : 'A project is a folder. Its chats, changes, GitHub connection and dev server live together.'} onClose={busy ? () => {} : onClose} width={600}
      actions={<>
        <span className="muted small" style={{ flex: 1, minWidth: 0 }}>{problems[0] || ''}</span>
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn primary" disabled={busy || problems.length > 0} onClick={submit}>{busy ? <><I i={LoaderCircle} s={14} className="spin" /> {source === 'clone' && !attach ? 'Downloading…' : 'Working…'}</> : attach ? 'Connect' : 'Create project'}</button>
      </>}>
      <div className="npx">
        {!attach && (
          <>
            <div className="npx-h" style={{ marginTop: 0 }}>Folder</div>
            <div className="seg full">
              <button type="button" className={source === 'existing' ? 'on' : ''} onClick={() => setSource('existing')}><I i={FolderOpen} s={14} /> Use a folder I have</button>
              <button type="button" className={source === 'new' ? 'on' : ''} onClick={() => setSource('new')}><I i={FolderPlus} s={14} /> Create a new folder</button>
              <button type="button" className={source === 'clone' ? 'on' : ''} onClick={() => setSource('clone')}><I i={Download} s={14} /> Download from GitHub</button>
            </div>
            {source === 'existing' && (
              <div className="path-row">
                <input className="input mono" readOnly value={folder} placeholder="No folder chosen" title={folder} onClick={() => browse(setFolder, folder)} />
                <button type="button" className="btn" onClick={() => browse(setFolder, folder)}><I i={FolderOpen} s={14} /> Choose…</button>
              </div>
            )}
            {source !== 'existing' && (
              <>
                {source === 'clone' && <input className="input mono" placeholder="owner/repository  or  https://github.com/owner/repository" value={cloneUrl} onChange={e => { setCloneUrl(e.target.value); if (!name) { const m = /([\w.-]+?)(\.git)?\/?$/.exec(e.target.value.trim()); if (m) setName(m[1]); } }} autoFocus />}
                <input className="input" placeholder="Project name, e.g. dental-clinic-site" value={name} maxLength={80} onChange={e => setName(e.target.value)} autoFocus={source === 'new'} />
                <div className="path-row">
                  <input className="input mono" readOnly value={parentDir} placeholder="Where to create it" title={parentDir} onClick={() => browse(setParentDir, parentDir)} />
                  <button type="button" className="btn" onClick={() => browse(setParentDir, parentDir)}><I i={FolderOpen} s={14} /> Change…</button>
                </div>
                {parentDir && name.trim() && !BAD_FOLDER.test(name) && <span className="muted small mono" style={{ overflowWrap: 'anywhere' }}>{parentDir.replace(/[\\/]+$/, '')}\{name.trim()}</span>}
              </>
            )}
            {source === 'existing' && folder && <input className="input" placeholder={`Name shown in Studio (default: ${base(folder)})`} value={name} maxLength={80} onChange={e => setName(e.target.value)} />}
          </>
        )}
        {(attach || source !== 'clone') && ghBlock}
        {!attach && source === 'clone' && <span className="muted small">The downloaded project stays connected to its GitHub repository.</span>}
        {error && <div className="inline-err"><I i={CircleAlert} s={13} /> {error}</div>}
      </div>
    </Modal>
  );
}

function GhLogin({ status, onRetry }) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => { if (!waiting) return undefined; const t = setInterval(onRetry, 2500); return () => clearInterval(t); }, [waiting, onRetry]);
  if (!status) return <span className="muted small"><I i={LoaderCircle} s={12} className="spin" /> Checking GitHub…</span>;
  if (status.ok && status.installed === false) {
    return <div className="step-res bad"><I i={TriangleAlert} s={15} className="warn-t" /><div><b>The GitHub program (gh) is not installed</b><span>Install it from cli.github.com, then press Check again.</span><span className="row-gap"><button type="button" className="btn sm" onClick={() => api('shell:openExternal', { url: 'https://cli.github.com' })}>Open cli.github.com</button><button type="button" className="btn sm" onClick={onRetry}>Check again</button></span></div></div>;
  }
  return (
    <div className="step-res bad"><I i={Github} s={15} /><div><b>Sign in to GitHub</b><span>{waiting ? 'A terminal window opened. Finish the sign-in there; this updates by itself.' : status.error || 'Studio uses your own GitHub account. Nothing is shared.'}</span>
      <span className="row-gap"><button type="button" className="btn sm primary" onClick={async () => { await api('gh:login', {}); setWaiting(true); }}><I i={Github} s={13} /> Sign in</button><button type="button" className="btn sm" onClick={onRetry}>Check again</button></span></div></div>
  );
}
