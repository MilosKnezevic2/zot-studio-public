import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronRight, CircleCheck, LoaderCircle, FileText, Search, FilePen, Terminal, MonitorSmartphone, Bot, Copy, Paperclip,
  ArrowUp, Square, ChevronDown, Check, Smartphone, Tablet, Laptop, Monitor, Upload, GitPullRequest, GitMerge, Undo2,
  FileDiff, Globe, ExternalLink, Sparkles, Code2, SearchCheck, Accessibility, FolderOpen, Inbox, GitBranch, Github, Brain,
  Gauge, Image as ImageIcon, CornerDownRight, FolderPlus, Link2, X, Zap,
} from 'lucide-react';
import { I, Pop, Tip, DiffStat, Modal, Toggle, notify, openUrl, copyText, useTicker, store } from '../ui/ui.jsx';
import { GIT_ACTIONS } from '../ui/gitActions.js';
import { changes as fileChanges, modelGroups, EFFORT_INFO, qualityChecks } from './data.js';

const KIND_ICON = { phone: Smartphone, tablet: Tablet, laptop: Laptop, desktop: Monitor };

/* ------------------------------------------------------------ thread parts */
export function UserMsg({ children, images }) {
  return (
    <div className="umsg">
      <div className="ububble">
        {images && <div className="u-imgs">{images.map((s, i) => <div key={i} className="u-img" style={{ '--h': s }}><I i={ImageIcon} s={14} /></div>)}</div>}
        {children}
      </div>
    </div>
  );
}

function WorkSummary({ steps, summary, live, onFile }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`work ${open ? 'open' : ''} ${live ? 'live' : ''}`}>
      <button className="work-h" onClick={() => setOpen(o => !o)}>
        {live ? <I i={LoaderCircle} s={14} className="spin accent-t" /> : <I i={CircleCheck} s={14} className="ok" />}
        <span className="work-sum">{summary}</span>
        <I i={ChevronRight} s={14} className="caret" />
      </button>
      {open && (
        <div className="steps">
          {steps.map((s, i) => (
            <button key={i} className={`step ${s.warn ? 'warn' : ''} ${s.running ? 'running' : ''}`} onClick={() => s.file && onFile(s.file)}>
              <span className="step-ic">{s.running ? <I i={LoaderCircle} s={13} className="spin" /> : <I i={s.icon} s={13} />}</span>
              <span className="step-l">{s.label}</span>
              <span className="step-d">{s.detail}</span>
              {s.diff && <DiffStat add={s.diff[0]} del={s.diff[1]} />}
              {s.ok && <I i={Check} s={13} className="ok" />}
              {s.t && <span className="step-t">{s.t}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function QualityCard({ myDevices, onBoard }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="qcard">
      <button className={`qrow ${open === 'r' ? 'open' : ''}`} onClick={() => setOpen(o => (o === 'r' ? null : 'r'))}>
        <span className="q-ic ok-bg"><I i={MonitorSmartphone} s={15} /></span>
        <span className="q-main"><b>Responsive</b><span>{myDevices.length} devices + full width sweep 320–1920 px · no overflow</span></span>
        <span className="q-devs">{myDevices.slice(0, 6).map(d => { const Ic = KIND_ICON[d.kind] || Monitor; return <span key={d.id} className="q-dev" title={`${d.name} ${d.w}px`}><I i={Ic} s={12} /></span>; })}</span>
        <span className="q-pass"><I i={Check} s={13} w={2.4} /> Pass</span>
      </button>
      {open === 'r' && (
        <div className="q-detail">
          {myDevices.map(d => <div key={d.id} className="q-li"><I i={Check} s={13} className="ok" /> {d.name} <span className="muted mono">{d.w}px</span></div>)}
          <button className="btn sm" onClick={onBoard}><I i={MonitorSmartphone} s={13} /> View all devices</button>
        </div>
      )}
      <button className={`qrow ${open === 's' ? 'open' : ''}`} onClick={() => setOpen(o => (o === 's' ? null : 's'))}>
        <span className="q-ic ok-bg"><I i={SearchCheck} s={15} /></span>
        <span className="q-main"><b>SEO</b><span>8 of 8 checks · structured data, hreflang, Core Web Vitals</span></span>
        <span className="q-score">100</span>
        <span className="q-pass"><I i={Check} s={13} w={2.4} /> Pass</span>
      </button>
      {open === 's' && <div className="q-detail">{qualityChecks.seo.map((c, i) => <div key={i} className="q-li"><I i={Check} s={13} className="ok" /> {c.l}</div>)}</div>}
      <button className={`qrow ${open === 'a' ? 'open' : ''}`} onClick={() => setOpen(o => (o === 'a' ? null : 'a'))}>
        <span className="q-ic ok-bg"><I i={Accessibility} s={15} /></span>
        <span className="q-main"><b>Accessibility</b><span>Contrast AA, focus order, landmarks, alt texts</span></span>
        <span className="q-score">98</span>
        <span className="q-pass"><I i={Check} s={13} w={2.4} /> Pass</span>
      </button>
      {open === 'a' && (
        <div className="q-detail">
          {['Text contrast at least 4.5:1 everywhere', 'Every interactive element reachable by keyboard, visible focus ring', 'Tap targets at least 44 × 44 px on phones', 'Landmarks, one h1, images with alt text'].map(l => <div key={l} className="q-li"><I i={Check} s={13} className="ok" /> {l}</div>)}
        </div>
      )}
    </div>
  );
}

function GitTip({ action, children }) { return <Tip info={GIT_ACTIONS[action]}>{children}</Tip>; }

function ChangesCard({ git, setGit, onReview, onFile, branch, toast }) {
  if (git === 'merged') return <div className="ccard"><div className="ccard-h"><I i={GitMerge} s={15} className="merged" /><b>Merged into main</b><span className="muted">· #412 · branch deleted</span></div></div>;
  if (git === 'pr') {
    return (
      <div className="ccard">
        <div className="pr">
          <span className="pr-ic"><I i={GitPullRequest} s={16} /></span>
          <div className="pr-main">
            <div className="pr-t">maple-dental: fluid headings and services grid <span className="muted">#412</span></div>
            <div className="pr-meta"><span className="chk passing"><I i={CircleCheck} s={13} /> 3/3 checks</span><span className="chk"><I i={Globe} s={13} /> Preview deployed</span><span className="muted">Review requested · Alex</span></div>
          </div>
        </div>
        <div className="ccard-actions">
          <button className="btn ghost" onClick={() => { openUrl('https://github.com/acme/next-clinics/pulls'); notify('Opening the pull request on GitHub'); }}><I i={ExternalLink} s={14} /> GitHub</button>
          <div className="grow" />
          <GitTip action="merge"><button className="btn primary" onClick={() => { setGit('merged'); toast('Squashed and merged into main'); }}><I i={GitMerge} s={14} /> Squash & merge</button></GitTip>
        </div>
      </div>
    );
  }
  if (git === 'pushed' || git === 'committed') {
    return (
      <div className="ccard">
        <div className="ccard-h"><I i={CircleCheck} s={15} className="ok" /><b>{git === 'pushed' ? `Pushed to origin/${branch}` : 'Committed locally'}</b><span className="muted">· {git === 'pushed' ? 'no pull request yet' : 'not on GitHub yet'}</span></div>
        <div className="ccard-actions">
          <div className="grow" />
          {git === 'committed' && <GitTip action="push"><button className="btn" onClick={() => { setGit('pushed'); toast('Pushed'); }}><I i={Upload} s={14} /> Push</button></GitTip>}
          <GitTip action="createPR"><button className="btn primary" onClick={() => { setGit('pr'); toast('Pull request #412 opened'); }}><I i={GitPullRequest} s={14} /> Create pull request</button></GitTip>
        </div>
      </div>
    );
  }
  const add = fileChanges.reduce((s, f) => s + f.add, 0), del = fileChanges.reduce((s, f) => s + f.del, 0);
  return (
    <div className="ccard">
      <div className="ccard-h"><I i={FileDiff} s={15} /><b>{fileChanges.length} files changed</b><DiffStat add={add} del={del} /></div>
      <div className="cfiles">
        {fileChanges.map(f => {
          const parts = f.path.split('/');
          const n = parts.pop();
          return (
            <button key={f.path} className="cfile" onClick={() => onFile(f.path)}>
              <I i={FilePen} s={13} className="muted" />
              <span className="cfile-n">{n}</span>
              <span className="cfile-d">{parts.join('/')}</span>
              <DiffStat add={f.add} del={f.del} />
            </button>
          );
        })}
      </div>
      <div className="ccard-actions">
        <GitTip action="discard"><button className="btn ghost" onClick={() => { setGit('pushed'); toast('Changes undone · backup kept as stash for 7 days'); }}><I i={Undo2} s={14} /> Undo</button></GitTip>
        <div className="grow" />
        <button className="btn" onClick={onReview}>Review</button>
        <GitTip action="commitPush"><button className="btn primary" onClick={() => { setGit('pushed'); toast(`Committed and pushed to origin/${branch}`); }}><I i={Upload} s={14} /> Commit & push</button></GitTip>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- threads */
export function MapleThread({ git, setGit, openPanel, openBoard, toast, branch, myDevices, onSub }) {
  const steps = [
    { icon: FileText, label: 'Read', detail: 'sections.css, layout.tsx, services.en.json', t: '3s' },
    { icon: Search, label: 'Searched', detail: '“word-break” in tenants/maple-dental', t: '1s' },
    { icon: MonitorSmartphone, label: 'Checked', detail: 'Galaxy S24 360px: page overflows by 112px, headings break mid-word', t: '6s', warn: true },
    { icon: FilePen, label: 'Edited', detail: 'sections.css', diff: [14, 5], file: fileChanges[0].path },
    { icon: FilePen, label: 'Edited', detail: 'layout.tsx', diff: [3, 1], file: fileChanges[1].path },
    { icon: FilePen, label: 'Edited', detail: 'services.en.json', diff: [1, 1], file: fileChanges[2].path },
    { icon: Terminal, label: 'Ran', detail: 'npm run build', t: '41s', ok: true },
    { icon: MonitorSmartphone, label: 'Responsive', detail: `${myDevices.length} devices + sweep 320–1920px, no overflow`, t: '9s', ok: true },
    { icon: SearchCheck, label: 'SEO audit', detail: 'title, meta, hreflang, JSON-LD, CWV', t: '5s', ok: true },
  ];
  return (
    <>
      <UserMsg images={[160]}>On phones the headings on the Maple site break mid-word and the services stick out of the screen. Fix it and check every size.</UserMsg>
      <div className="amsg">
        <WorkSummary steps={steps} summary="Worked 2m 14s · 3 files · build, responsive and SEO checks passed" onFile={(f) => openPanel('changes', f)} />
        <div className="prose">
          <p>Fixed. Headings no longer break mid-word on phones and the services fit the screen.</p>
          <p className="ph">Cause</p>
          <ul>
            <li><code>.section-title</code> had a fixed 42px and <code>word-break: break-all</code>, so “interdisciplinary” was split between letters.</li>
            <li>The services grid always had 3 columns, so at 360px the page ran 112px off to the right.</li>
          </ul>
          <p className="ph">Changes</p>
          <ul>
            <li>Fluid headings (<code>clamp</code>) with hyphenation of long words.</li>
            <li>The grid now goes 3 → 2 → 1 on its own.</li>
            <li>The title is back to “Our treatments”, as on the old site.</li>
          </ul>
        </div>
        <QualityCard myDevices={myDevices} onBoard={openBoard} />
        <ChangesCard git={git} setGit={setGit} branch={branch} toast={toast} onFile={(f) => openPanel('changes', f)} onReview={() => openPanel('changes')} />
        <div className="amsg-foot"><span>10:42 · Opus 5.5 · High</span><button className="mini" title="Copy" onClick={() => copyText('Fixed. Headings no longer break mid-word on phones and the services fit the screen.', 'Answer copied')}><I i={Copy} s={13} /></button><button className="mini" title="New sub-chat from here" onClick={onSub}><I i={CornerDownRight} s={13} /></button></div>
      </div>
    </>
  );
}

const HARBOR_TEXT = 'Found the cause: the validator asks for a phone number even when the field is empty, so the API returns 422 before the mail is sent. Running the contact form tests while an agent compares the behaviour with the old site…';
export function HarborThread() {
  const tick = useTicker(1000);
  const [chars, setChars] = useState(40);
  useEffect(() => { const t = setInterval(() => setChars(c => (c >= HARBOR_TEXT.length ? c : c + 3)), 60); return () => clearInterval(t); }, []);
  const steps = [
    { icon: FileText, label: 'Read', detail: 'ContactForm.tsx, api/contact/route.ts', t: '2s' },
    { icon: FilePen, label: 'Edited', detail: 'contactSchema.ts', diff: [4, 2] },
    { icon: Bot, label: 'Agent', detail: 'Check the form validation' },
    { icon: Terminal, label: 'Running', detail: 'npm test -- contact', running: true },
  ];
  return (
    <>
      <UserMsg>Ticket #231: the contact form sends no mail when the phone field is empty. The phone is optional. Fix it and add a test.</UserMsg>
      <div className="amsg">
        <WorkSummary live steps={steps} summary={`Running npm test · ${34 + tick}s`} onFile={() => {}} />
        <div className="agents">
          <div className="agent run"><I i={LoaderCircle} s={14} className="spin accent-t" /><span className="agent-t">Check the form validation</span><span className="muted">reading 4 files · 1m {10 + (tick % 50)}s</span></div>
          <div className="agent"><I i={CircleCheck} s={14} className="ok" /><span className="agent-t">Compare with the old site</span><span className="muted">done · the old site does not ask for a phone either</span></div>
        </div>
        <div className="prose"><p>{HARBOR_TEXT.slice(0, chars)}<span className="caret-blink" /></p></div>
      </div>
    </>
  );
}

export function LooseThread() {
  return (
    <>
      <UserMsg>My laptop loses Wi-Fi every time it wakes from sleep. I have to restart the adapter.</UserMsg>
      <div className="amsg">
        <WorkSummary steps={[{ icon: Terminal, label: 'Ran', detail: 'Get-NetAdapter, powercfg /devicequery wake_armed', t: '3s', ok: true }, { icon: Terminal, label: 'Ran', detail: 'Get-NetAdapterPowerManagement', t: '1s', ok: true }]} summary="Worked 22s · ran 2 commands" onFile={() => {}} />
        <div className="prose">
          <p>Windows turns the Intel Wi-Fi 6E adapter off to save power and does not reliably turn it back on after sleep. I switched off “Allow the computer to turn off this device”. The next wake-up should work without restarting the adapter.</p>
          <p className="muted small">This chat has no project: it works in your home folder, without Git, preview or dev server.</p>
        </div>
      </div>
    </>
  );
}

export function GenericThread({ chat }) {
  return (
    <>
      <UserMsg>{chat.title}</UserMsg>
      <div className="amsg">
        <WorkSummary steps={[{ icon: FileText, label: 'Read', detail: '12 files', t: '9s' }]} summary="Worked 48s · read 12 files" onFile={() => {}} />
        <div className="prose"><p>An example conversation. In the real app the zot session is loaded here.</p></div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ model picker */
export function ModelMenu({ model, setModel, effort, setEffort, onClose }) {
  const [showOlder, setShowOlder] = useState(false);
  const group = modelGroups.find(g => g.models.some(m => m.id === model.id)) || modelGroups[0];
  const efforts = (group && group.efforts) || [];
  const noThinking = !!model.noThinking || efforts.length === 0;
  return (
    <div className="mmenu">
      <div className="mmenu-list">
      {modelGroups.map(g => (
        <div key={g.id} className="mgroup">
          <div className="mg-h"><span>{g.label}</span><span className="muted">{g.note}</span></div>
          {g.models.filter(m => showOlder || !m.older).map(m => (
            <button key={m.id} className={`mrow ${m.id === model.id ? 'on' : ''}`} onClick={() => { setModel({ ...m, group: g.id }); if (!g.efforts.includes(effort)) setEffort(g.defaultEffort); }}>
              <span className="mrow-main">
                <span className="mrow-n">{m.name}{m.tag && <span className="tag">{m.tag}</span>}</span>
                <span className="mrow-d">{m.desc}</span>
              </span>
              <span className="mrow-ctx mono">{m.ctx}</span>
              {m.id === model.id ? <I i={Check} s={15} className="accent-t" /> : <span style={{ width: 15 }} />}
            </button>
          ))}
        </div>
      ))}
      <button className="older" onClick={() => setShowOlder(v => !v)}>{showOlder ? 'Hide older models' : 'Show older models'}</button>
      </div>
      {/* Effort is locked to the bottom: always visible, whatever the list is scrolled to. */}
      <div className="mmenu-eff">
        <div className="mmenu-eff-h">
          <span className="mrow-eff-l"><I i={Brain} s={12} /> Effort</span>
          <span className="mmenu-eff-m"><span className={`mdot g-${model.group || (group && group.id) || 'claude'}`} />{model.name}</span>
          <div className="grow" />
          <button className="btn sm primary" onClick={onClose}>Done</button>
        </div>
        {noThinking ? <div className="eff-hint">This model has no adjustable thinking.</div> : (
          <>
            <div className="eff">
              {efforts.map(e => <button key={e} className={effort === e ? 'on' : ''} onClick={() => setEffort(e)}>{EFFORT_INFO[e]?.label || e}</button>)}
            </div>
            <div className="eff-hint">{EFFORT_INFO[effort]?.hint || ''}</div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- composer */
export function Composer({ running, model, effort, openPop, onStop, placeholder, context, popId = 'model', draftKey = 'new' }) {
  // Unsent text is written to disk on every keystroke, per chat, so a crash or restart never loses it.
  const key = 'zs.draft.' + draftKey;
  const [text, setTextRaw] = useState(() => { const t = store.get(key, ''); return typeof t === 'string' ? t : ''; });
  const setText = (t) => { setTextRaw(t); if (t) store.set(key, t.slice(0, 200000)); else store.del(key); };
  const ref = useRef(null);
  useLayoutEffect(() => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 260) + 'px'; }, [text]);
  const send = () => { if (!text.trim()) return; setText(''); notify(running ? 'Queued: zot gets it when the current step ends' : 'Message sent to zot (mockup)'); };
  return (
    <div className="composer-wrap">
      <div className={`composer ${running ? 'running' : ''}`}>
        {context}
        <textarea ref={ref} rows={1} value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          placeholder={placeholder || (running ? 'zot is working… your message will be queued' : 'Reply…  @ to mention files · / for commands')} />
        <div className="cbar">
          <button className="ibtn sm" title="Attach images or files" onClick={() => notify('Pick images or files to attach · they also land in the Media library')}><I i={Paperclip} s={15} /></button>
          <button className="cchip" onClick={openPop(popId)}>
            <span className={`mdot g-${model.group || 'claude'}`} /><span className="cchip-n">{model.name}</span><span className="sepdot">·</span><span className="eff-l">{EFFORT_INFO[effort]?.label || effort}</span><I i={ChevronDown} s={13} />
          </button>
          <div className="grow" />
          <span className="ctx" title="Context used · 46k of 1M tokens · $1.12 this chat"><I i={Gauge} s={13} /> 5%</span>
          {running
            ? <button className="send stop" title="Stop (Esc)" onClick={onStop}><I i={Square} s={12} fill="currentColor" /></button>
            : <button className="send" disabled={!text.trim()} title="Send (Enter)" onClick={send}><I i={ArrowUp} s={17} w={2.4} /></button>}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- new chat */
export function NewChat({ project, projects, setProjectId, openPop, workMode, model, effort, myDevices, parent }) {
  const starters = project
    ? [
      { i: Code2, t: 'Fix a ticket', d: 'Paste the ticket text or screenshot' },
      { i: Sparkles, t: 'Build a new page', d: 'Responsive and SEO-ready from the start' },
      { i: FileDiff, t: 'Review my changes', d: 'Bugs, edge cases, missing tests' },
      { i: SearchCheck, t: 'Full SEO audit', d: 'Meta, schema, hreflang, Core Web Vitals' },
    ]
    : [
      { i: Zap, t: 'Fix something on my PC', d: 'Wi-Fi, drivers, disk space, slow startup' },
      { i: Terminal, t: 'Write a script', d: 'PowerShell, batch, Node, Python' },
      { i: Sparkles, t: 'Explain or research', d: 'Ask anything, no folder needed' },
      { i: FolderPlus, t: 'Start a new project', d: 'Create a folder, Git and GitHub repo' },
    ];
  return (
    <div className="newchat">
      <h1>{parent ? 'New sub-chat' : project ? `What are we building in ${project.name}?` : 'What do you need?'}</h1>
      {parent && <p className="nc-parent"><I i={CornerDownRight} s={14} /> Branches from <b>{parent.title}</b> and starts with its context</p>}
      <div className="nc-ctx">
        <button className="nc-chip" onClick={openPop('ncProject')}>
          {project ? <><span className="pmark sm" style={{ '--h': project.hue }}>{project.name[0].toUpperCase()}</span>{project.name}</> : <><I i={Inbox} s={14} /> No project</>}
          <I i={ChevronDown} s={13} />
        </button>
        {project && project.branch && (
          <button className="nc-chip" onClick={openPop('ncBranch')}><I i={GitBranch} s={13} />{workMode}<I i={ChevronDown} s={13} /></button>
        )}
      </div>
      <Composer draftKey={'new-' + (project ? project.id : 'none')} model={model} effort={effort} openPop={openPop} popId="model" placeholder={project ? 'Describe the task, paste a ticket, drop a screenshot…' : 'Ask anything. This chat runs without a project folder.'} />
      {project && (
        <div className="nc-guard">
          <span><I i={MonitorSmartphone} s={13} /> Responsive check on {myDevices.length} devices</span>
          <span><I i={SearchCheck} s={13} /> SEO at senior level</span>
          <span><I i={Accessibility} s={13} /> Accessibility</span>
          <span className="muted">after every change</span>
        </div>
      )}
      <div className="starters">
        {starters.map(s => <button key={s.t} className="starter" onClick={() => notify(`Starter: ${s.t}`)}><I i={s.i} s={17} className="accent-t" /><span><b>{s.t}</b><span>{s.d}</span></span></button>)}
      </div>
      <span hidden>{projects && setProjectId ? '' : ''}</span>
    </div>
  );
}

/* ------------------------------------------------------------- new project */
export function NewProjectModal({ onClose, onCreate }) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [mode, setMode] = useState('existing');
  const [git, setGit] = useState(true);
  const [gh, setGh] = useState(false);
  const [priv, setPriv] = useState(true);
  const [dev, setDev] = useState(true);
  const [seo, setSeo] = useState(true);
  return (
    <Modal title="New project" sub="A project is a folder. All its chats, sub-chats, Git and dev server live together." onClose={onClose} width={560}
      actions={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!name && !folder} onClick={() => { onCreate({ name: name || folder.split('\\').pop() || 'new-project', gh }); onClose(); }}>Create project</button>
      </>}>
      <div className="np">
        <div className="seg full">
          <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}><I i={FolderOpen} s={14} /> Open existing folder</button>
          <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}><I i={FolderPlus} s={14} /> Create new folder</button>
          <button className={mode === 'clone' ? 'on' : ''} onClick={() => setMode('clone')}><I i={Github} s={14} /> Clone from GitHub</button>
        </div>
        <label className="field-l">Name</label>
        <input className="input" placeholder="e.g. dental-clinic-site" value={name} onChange={e => setName(e.target.value)} autoFocus />
        <label className="field-l">{mode === 'clone' ? 'Repository' : 'Folder'}</label>
        <div className="row-gap">
          <input className="input mono" placeholder={mode === 'clone' ? 'acme/next-clinics' : 'C:\\Workspace\\01-Development\\…'} value={folder} onChange={e => setFolder(e.target.value)} />
          {mode !== 'clone' && <button className="btn" onClick={() => setFolder('C:\\Workspace\\01-Development\\Active\\' + (name || 'new-project'))}><I i={FolderOpen} s={14} /> Browse</button>}
        </div>
        {mode !== 'clone' && (
          <div className="np-toggles">
            <Toggle on={git} onChange={setGit} label="Track changes with Git" sub="Lets you undo anything. Works offline, no GitHub needed." />
            <Toggle on={gh && git} onChange={(v) => { setGh(v); if (v) setGit(true); }} label="Create GitHub repository" sub="Backup, sharing and pull requests. You can add it later." />
            {gh && git && <Toggle on={priv} onChange={setPriv} label="Private repository" sub="Only you and people you invite can see the code." />}
          </div>
        )}
        <div className="np-toggles">
          <Toggle on={dev} onChange={setDev} label="Detect dev server" sub="Reads package.json and offers one-click start, preview and phone access." />
          <Toggle on={seo} onChange={setSeo} label="Website quality guard" sub="zot checks responsiveness, SEO and accessibility after every change." />
        </div>
      </div>
    </Modal>
  );
}

export { Link2, X, Pop };
