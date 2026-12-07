// Task lists: per project, jobs for zot that run one at a time (electron/services/tasks.cjs does the running).
// TasksPanel is the side panel (write, plan with AI, review, reorder, start, pause, skip, stop); TaskStrip is the line
// above the message box that shows the current task in every chat of the project.
import React, { useEffect, useRef, useState } from 'react';
import {
  X, Sparkles, Play, Pause, SkipForward, Square, Trash2, GripVertical, Plus, RotateCcw, LoaderCircle, CircleX, CircleDashed,
  MessageSquare, CircleCheck, CircleSlash, Hourglass, ListTodo,
} from 'lucide-react';
import { I } from '../mockup/ui.jsx';
import { api, on } from './api.js';

export function useTasks(projectId) {
  const [list, setList] = useState(null);
  useEffect(() => {
    setList(null);
    if (!projectId) return undefined;
    let live = true;
    api('tasks:get', { projectId }).then(r => { if (live && r && r.ok) setList(r.list); });
    const off = on('tasks:changed', (p) => { if (p && p.projectId === projectId && p.list) setList(p.list); });
    return () => { live = false; off(); };
  }, [projectId]);
  return list;
}

const BUSY = ['running', 'paused', 'waiting'];
export const openCount = (l) => (l ? l.tasks.filter(t => t.status === 'pending' || t.status === 'running').length : 0);
const STATUS = {
  pending: { icon: CircleDashed, label: 'Pending', cls: '' },
  running: { icon: LoaderCircle, label: 'Running', cls: 'run', spin: true },
  done: { icon: CircleCheck, label: 'Done', cls: 'ok' },
  failed: { icon: CircleX, label: 'Failed', cls: 'bad' },
  skipped: { icon: CircleSlash, label: 'Skipped', cls: 'muted' },
};
const LIST_LABEL = { idle: 'Not started', running: 'Running', paused: 'Paused', failed: 'Stopped: a task failed', stopped: 'Stopped', done: 'All done', waiting: 'Waiting for a free place' };

function failedTask(l) { return l ? l.tasks.find(t => t.status === 'failed' && (t.id === l.current || l.status === 'failed' || l.status === 'stopped')) || null : null; }
function currentTask(l) { return l ? l.tasks.find(t => t.status === 'running') || l.tasks.find(t => t.id === l.current) || null : null; }

async function act(channel, payload, toast) {
  const r = await api(channel, payload);
  if (!r || !r.ok) toast((r && r.error) || 'That did not work.');
  else if (r.warning) toast(r.warning, 8000);
  return r;
}

function TaskRow({ t, n, list, busy, onOpenChat, toast, drag }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(t.title);
  const [prompt, setPrompt] = useState(t.prompt);
  useEffect(() => { if (!open) { setTitle(t.title); setPrompt(t.prompt); } }, [t.title, t.prompt, open]);
  const s = STATUS[t.status] || STATUS.pending;
  const running = t.status === 'running';
  const save = async () => {
    const r = await act('tasks:update', { projectId: list.projectId, id: t.id, patch: { title, prompt } }, toast);
    if (r && r.ok) setOpen(false);
  };
  return (
    <div className={`task-row st-${t.status}${drag.over === t.id ? ' drop' : ''}`} data-testid="task-row" data-status={t.status}
      draggable={!running && !open} onDragStart={(e) => { drag.start(t.id); e.dataTransfer.effectAllowed = 'move'; }}
      onDragOver={(e) => { if (drag.id && drag.id !== t.id) { e.preventDefault(); drag.setOver(t.id); } }} onDragLeave={() => drag.setOver(null)}
      onDrop={(e) => { e.preventDefault(); drag.drop(t.id); }} onDragEnd={() => drag.end()}>
      <div className="task-line">
        <span className="task-grip" title={running ? 'The running task cannot be moved' : 'Drag to change the order'}><I i={GripVertical} s={13} /></span>
        <span className={`task-st ${s.cls}`} title={s.label} data-testid="task-status"><I i={s.icon} s={14} className={s.spin ? 'spin' : ''} /></span>
        <button className="task-title" onClick={() => !running && setOpen(o => !o)} title={running ? 'Running now' : 'Show and edit'} data-testid="task-title">
          <span className="task-n">{n}.</span> {t.title}
        </button>
        {(t.chatKey || t.sessionPath) && <button className="ibtn xs" title="Open its chat" onClick={() => onOpenChat(t.sessionPath || t.chatKey)}><I i={MessageSquare} s={13} /></button>}
        {!running && <button className="ibtn xs danger" title="Remove this task" data-testid="task-remove" onClick={() => act('tasks:remove', { projectId: list.projectId, id: t.id }, toast)}><I i={Trash2} s={13} /></button>}
      </div>
      {t.error && t.status === 'failed' && <div className="task-err small">{t.error}</div>}
      {t.warning && <div className="task-warn small" data-testid="task-warning">{t.warning}</div>}
      {open && !running && (
        <div className="task-edit">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label="Task title" data-testid="task-edit-title" />
          <textarea className="input task-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={20000} rows={5} aria-label="What zot should do" data-testid="task-edit-prompt" />
          <div className="task-btns">
            <button className="btn sm primary" onClick={save} disabled={!title.trim() || !prompt.trim()} data-testid="task-save">Save</button>
            <button className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
            <div className="grow" />
            {(t.status === 'done' || t.status === 'skipped' || t.status === 'failed') && !busy && (
              <button className="btn sm ghost" onClick={() => act('tasks:update', { projectId: list.projectId, id: t.id, patch: { status: 'pending' } }, toast)} title="Put it back in line to run again"><I i={RotateCcw} s={13} /> Run again</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function TasksPanel({ project, list, sel, toast, onOpenChat, onClose }) {
  const [plan, setPlan] = useState('');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [dragId, setDragId] = useState(null);
  const [over, setOver] = useState(null);
  const addRef = useRef(null);
  if (!project) return null;
  const pid = project.id;
  if (!list) return <div className="panel"><div className="panel-h"><b>Tasks</b><div className="grow" /><button className="ibtn sm" onClick={onClose} title="Close panel"><I i={X} s={15} /></button></div><div className="panel-empty"><I i={LoaderCircle} s={20} className="spin muted" /></div></div>;
  const busy = BUSY.includes(list.status);
  const planning = !!(list.plan && list.plan.status === 'running');
  const pending = list.tasks.filter(t => t.status === 'pending').length;
  const failed = failedTask(list);
  const finished = list.tasks.some(t => t.status === 'done' || t.status === 'skipped');
  const model = sel && sel.model ? sel : null;
  const drag = {
    id: dragId, over,
    start: (id) => setDragId(id), setOver, end: () => { setDragId(null); setOver(null); },
    drop: (targetId) => { const to = list.tasks.findIndex(t => t.id === targetId); if (dragId && to >= 0) act('tasks:move', { projectId: pid, id: dragId, to }, toast); setDragId(null); setOver(null); },
  };
  const add = async () => {
    const r = await act('tasks:add', { projectId: pid, title: title.trim() || prompt.trim().split('\n')[0].slice(0, 200), prompt }, toast);
    if (r && r.ok) { setTitle(''); setPrompt(''); setAdding(false); }
  };
  const start = () => { if (!model) { toast('Choose a model first'); return; } act('tasks:start', { projectId: pid, provider: model.provider, model: model.model, reasoning: model.reasoning }, toast); };
  const runPlan = async () => {
    if (!model) { toast('Choose a model first'); return; }
    const r = await act('tasks:plan', { projectId: pid, prompt: plan, provider: model.provider, model: model.model, reasoning: model.reasoning }, toast);
    if (r && r.ok) setPlan('');
  };
  return (
    <div className="panel tasks-panel" data-testid="tasks-panel" data-list-status={list.status}>
      <div className="panel-h">
        <b>Tasks</b>
        <span className="panel-meta" data-testid="tasks-list-status">{LIST_LABEL[list.status] || list.status}</span>
        <div className="grow" />
        <button className="ibtn sm" onClick={onClose} title="Close panel"><I i={X} s={15} /></button>
      </div>
      <div className="panel-scroll tasks-body">
        <div className="tasks-plan">
          <textarea className="input task-prompt" rows={3} value={plan} onChange={(e) => setPlan(e.target.value)} maxLength={20000} disabled={planning || busy}
            placeholder="Describe the goal. zot reads the project (it cannot change anything) and proposes a list of tasks for you to check." aria-label="What zot should plan" data-testid="tasks-plan-input" />
          <div className="task-btns">
            <button className="btn sm" onClick={runPlan} disabled={!plan.trim() || planning || busy} data-testid="tasks-plan"><I i={Sparkles} s={13} /> Plan with AI</button>
            {model && <span className="muted small">{model.model}</span>}
          </div>
          {list.plan && list.plan.status === 'running' && (
            <div className="tasks-note" data-testid="tasks-plan-state" data-state="running"><I i={LoaderCircle} s={13} className="spin" /> zot is reading the project and writing a plan. <button className="link" onClick={() => onOpenChat(list.plan.chatKey)}>Watch it</button></div>
          )}
          {list.plan && list.plan.status === 'ready' && list.plan.count > 0 && !busy && list.status !== 'done' && (
            <div className="tasks-note ok" data-testid="tasks-plan-state" data-state="ready">zot proposed {list.plan.count} task{list.plan.count === 1 ? '' : 's'}. Check them, change what you want, then press Start.</div>
          )}
          {list.plan && list.plan.warning && list.plan.status !== 'running' && (
            <div className="tasks-note warn" data-testid="tasks-plan-warning">{list.plan.warning}</div>
          )}
          {list.plan && list.plan.status === 'failed' && (
            <div className="tasks-note bad" data-testid="tasks-plan-state" data-state="failed">{list.plan.error} {list.plan.prompt && <button className="link" onClick={() => setPlan(list.plan.prompt)}>Try again</button>}</div>
          )}
        </div>

        <div className="tasks-mode" role="radiogroup" aria-label="Chats">
          <button role="radio" aria-checked={list.mode === 'separate'} className={list.mode === 'separate' ? 'on' : ''} disabled={busy} data-testid="tasks-mode-separate"
            onClick={() => act('tasks:setMode', { projectId: pid, mode: 'separate' }, toast)} title="Each task starts a fresh chat that knows the plan and what earlier tasks did">Separate chats</button>
          <button role="radio" aria-checked={list.mode === 'single'} className={list.mode === 'single' ? 'on' : ''} disabled={busy} data-testid="tasks-mode-single"
            onClick={() => act('tasks:setMode', { projectId: pid, mode: 'single' }, toast)} title="Every task is a new message in one chat. zot remembers everything, but the chat grows and gets slower.">One chat</button>
        </div>

        {failed && (list.status === 'failed' || list.status === 'stopped') && (
          <div className="tasks-fail" role="alert" data-testid="tasks-failure">
            <b>Task {list.tasks.indexOf(failed) + 1} {failed.error === 'Stopped by you.' ? 'was stopped' : 'failed'}.</b>
            <span>{failed.error}</span>
            <span className="muted small">The list waits for you. Edit the task if needed, then:</span>
            <div className="task-btns">
              <button className="btn sm primary" onClick={() => act('tasks:retry', { projectId: pid }, toast)} data-testid="tasks-retry"><I i={RotateCcw} s={13} /> Retry</button>
              <button className="btn sm" onClick={() => act('tasks:skip', { projectId: pid, id: failed.id }, toast)} data-testid="tasks-skip-failed"><I i={SkipForward} s={13} /> Skip and continue</button>
              {(failed.sessionPath || failed.chatKey) && <button className="btn sm ghost" onClick={() => onOpenChat(failed.sessionPath || failed.chatKey)}><I i={MessageSquare} s={13} /> Open chat</button>}
            </div>
          </div>
        )}

        <div className="task-list">
          {list.tasks.length === 0 && !planning && <div className="tasks-empty muted small"><I i={ListTodo} s={18} /> No tasks yet. Write them yourself, or let zot plan them.</div>}
          {list.tasks.map((t, i) => <TaskRow key={t.id} t={t} n={i + 1} list={list} busy={busy} onOpenChat={onOpenChat} toast={toast} drag={drag} />)}
        </div>

        {adding ? (
          <div className="task-edit task-add" ref={addRef}>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Short title" autoFocus aria-label="Task title" data-testid="task-add-title" />
            <textarea className="input task-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={20000} rows={4} placeholder="What zot should do, as you would write it in a chat" aria-label="What zot should do" data-testid="task-add-prompt" />
            <div className="task-btns">
              <button className="btn sm primary" onClick={add} disabled={!prompt.trim()} data-testid="task-add-save">Add</button>
              <button className="btn sm ghost" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="task-btns">
            <button className="btn sm ghost" onClick={() => setAdding(true)} disabled={list.tasks.length >= 50} data-testid="task-add"><I i={Plus} s={13} /> Add task</button>
            <div className="grow" />
            {finished && <button className="btn sm ghost" onClick={() => act('tasks:clear', { projectId: pid, which: 'finished' }, toast)}>Clear finished</button>}
          </div>
        )}
      </div>
      <div className="tasks-foot">
        {list.status === 'waiting' && <span className="muted small"><I i={Hourglass} s={12} /> 6 chats are running. The next task starts when one ends.</span>}
        <div className="grow" />
        {!busy && <button className="btn sm primary" onClick={start} disabled={!pending || planning} data-testid="tasks-start"><I i={Play} s={13} /> {list.status === 'failed' || list.status === 'stopped' ? 'Continue' : 'Start'}{pending ? ` (${pending})` : ''}</button>}
        {busy && <TaskControls list={list} toast={toast} />}
      </div>
    </div>
  );
}

function TaskControls({ list, toast, small }) {
  const pid = list.projectId;
  const paused = list.status === 'paused';
  const running = list.tasks.some(t => t.status === 'running');
  return (
    <>
      {(list.status === 'running' || paused) && <button className={`btn sm${small ? ' ghost' : ''}`} onClick={() => act('tasks:pause', { projectId: pid, pause: !paused }, toast)} data-testid={paused ? 'tasks-resume' : 'tasks-pause'}><I i={paused ? Play : Pause} s={13} /> {paused ? 'Resume' : 'Pause'}</button>}
      {running && <button className={`btn sm${small ? ' ghost' : ''}`} onClick={() => act('tasks:skip', { projectId: pid }, toast)} data-testid="tasks-skip" title="Stop this task and go on with the next"><I i={SkipForward} s={13} /> Skip</button>}
      <button className={`btn sm${small ? ' ghost' : ''} danger-soft`} onClick={() => act('tasks:stop', { projectId: pid }, toast)} data-testid="tasks-stop" title="Stop the list"><I i={Square} s={11} fill="currentColor" /> Stop</button>
    </>
  );
}

export function TaskStrip({ list, toast, onOpen }) {
  if (!list || !(BUSY.includes(list.status) || list.status === 'failed')) return null;
  const t = currentTask(list);
  const n = t ? list.tasks.indexOf(t) + 1 : 0;
  const failed = list.status === 'failed';
  return (
    <div className={`task-strip${failed ? ' bad' : ''}`} data-testid="task-strip" data-list-status={list.status} role="status">
      <I i={failed ? CircleX : list.status === 'paused' ? Pause : list.status === 'waiting' ? Hourglass : LoaderCircle} s={13} className={list.status === 'running' ? 'spin' : ''} />
      <button className="task-strip-t" onClick={onOpen} title="Open the task list">
        {failed ? `Task ${n} failed. The list waits for you.` : t ? `Task ${n} of ${list.tasks.length}: ${t.title}` : LIST_LABEL[list.status]}
        {list.status === 'paused' && ' (paused)'}
      </button>
      <div className="grow" />
      {failed ? <button className="btn sm ghost" onClick={onOpen}>Open tasks</button> : <TaskControls list={list} toast={toast} small />}
    </div>
  );
}
