import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp, Square, Folder, Cpu, Brain, SquareTerminal, Download, FolderOpen, MoreHorizontal, AlertTriangle, X,
  ArrowDown, Sparkles, Pencil, Trash2, Clock, ListPlus, Wrench,
} from 'lucide-react';
import { AssistantTurn, UserBubble, CompactionCard, groupMessages, indexResults } from './Message.jsx';
import { Picker, MenuButton, Spinner, useNow, IconButton, toast } from './ui.jsx';
import { baseName, shortPath, modelLabel, duration, money, compact } from '../lib/format.js';

const REASONING = ['off', 'minimum', 'low', 'medium', 'high', 'xhigh', 'max'];

const STARTERS = [
  { icon: Sparkles, title: 'Explain this project', prompt: 'Give me a concise tour of this project: structure, main entry points, how to run it, and anything unusual.' },
  { icon: Wrench, title: 'Find and fix a bug', prompt: 'Run the tests / build, find what is failing and fix it. Report what you changed.' },
  { icon: Pencil, title: 'Review recent changes', prompt: 'Review the uncommitted git changes in this repo. Point out bugs, risky code and missing tests.' },
  { icon: ListPlus, title: 'Plan a feature', prompt: 'I want to add a new feature. Ask me what it is, then propose an implementation plan before writing code.' },
];

export function ModelPicker({ models, provider, model, onPick, placement = 'top' }) {
  const groups = useMemo(() => {
    const by = {};
    for (const m of models) (by[m.provider] = by[m.provider] || []).push(m);
    return Object.entries(by).map(([prov, list]) => ({
      label: prov,
      items: list.slice().reverse().map(m => ({
        value: `${m.provider}/${m.id}`, label: m.name || modelLabel(m.id), sub: m.id, provider: m.provider, id: m.id,
        badge: m.context_window ? compact(m.context_window) : '',
      })),
    }));
  }, [models]);
  return (
    <Picker icon={Cpu} value={`${provider}/${model}`} label={model ? modelLabel(model) : 'Default model'} groups={groups}
      placeholder="Search models…" placement={placement} width={360} onPick={it => onPick(it.provider, it.id)} />
  );
}

function Composer({ chat, models, recentCwds, onSend, onStop, onPatch, disabledReason }) {
  const [text, setText] = useState(chat.draft || '');
  const ref = useRef(null);
  const running = !!chat.run;
  const isNew = !chat.sessionPath && chat.messages.length === 0;

  useEffect(() => { setText(chat.draft || ''); }, [chat.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => onPatch({ draft: text }), 300); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 320) + 'px';
  }, [text]);
  useEffect(() => {
    const f = () => ref.current && ref.current.focus();
    window.addEventListener('zot:focus-composer', f);
    return () => window.removeEventListener('zot:focus-composer', f);
  }, []);
  useEffect(() => { ref.current && ref.current.focus(); }, [chat.key]);

  const submit = () => {
    const t = text.trim();
    if (!t || disabledReason) return;
    onSend(t);
    setText('');
  };

  const cwdGroups = [{
    label: 'Recent folders',
    items: [...new Set([chat.cwd, ...(recentCwds || [])].filter(Boolean))].map(c => ({ value: c, label: baseName(c), sub: c })),
  }];

  const onDrop = (e) => {
    e.preventDefault();
    const paths = [...e.dataTransfer.files].map(f => window.zot.pathForFile(f)).filter(Boolean);
    if (paths.length) setText(t => (t ? t.replace(/\s*$/, ' ') : '') + paths.map(p => (p.includes(' ') ? `"${p}"` : p)).join(' ') + ' ');
  };

  return (
    <div className="composer-wrap">
      {chat.queue.length > 0 && (
        <div className="queue">
          {chat.queue.map((q, i) => (
            <div key={i} className="queue-item">
              <Clock size={12} /> <span className="queue-text">{q}</span>
              <button className="mini-btn" title="Remove from queue" onClick={() => onPatch({ queue: chat.queue.filter((_, j) => j !== i) })}><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
      <div className={`composer ${running ? 'running' : ''}`} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={running ? 'zot is working… type to queue a follow-up' : isNew ? 'Ask zot to build, fix or explain anything…' : 'Reply to zot…'}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            else if (e.key === 'Escape' && running) { e.preventDefault(); onStop(); }
          }}
        />
        <div className="composer-bar">
          <Picker icon={Folder} value={chat.cwd} label={chat.cwd ? baseName(chat.cwd) : 'Choose folder'} groups={cwdGroups}
            placeholder="Filter folders…" className={isNew ? '' : 'locked'}
            onPick={it => (isNew ? onPatch({ cwd: it.value }) : toast('The folder of an existing chat cannot change'))}
            footer={isNew && <button className="picker-browse" onClick={async () => { const p = await window.zot.pickFolder(chat.cwd); if (p) onPatch({ cwd: p }); }}><FolderOpen size={13} /> Browse…</button>} />
          <ModelPicker models={models} provider={chat.provider} model={chat.model} onPick={(provider, model) => onPatch({ provider, model })} />
          <Picker icon={Brain} value={chat.reasoning} label={chat.reasoning || 'reasoning'} placeholder="Reasoning effort"
            groups={[{ label: 'Reasoning effort', items: REASONING.map(r => ({ value: r, label: r })) }]} width={200}
            onPick={it => onPatch({ reasoning: it.value })} />
          <div className="grow" />
          <span className="composer-hint">{running ? 'Esc to stop' : 'Enter to send · Shift+Enter newline'}</span>
          {running
            ? (
              <>
                {text.trim() && <button className="send-btn queue-btn" title="Queue follow-up" onClick={submit}><ListPlus size={16} /></button>}
                <button className="send-btn stop" title="Stop (Esc)" onClick={onStop}><Square size={13} fill="currentColor" /></button>
              </>
            )
            : <button className="send-btn" title="Send (Enter)" disabled={!text.trim() || !!disabledReason} onClick={submit}><ArrowUp size={17} strokeWidth={2.4} /></button>}
        </div>
      </div>
      {disabledReason && <div className="composer-warn"><AlertTriangle size={12} /> {disabledReason}</div>}
    </div>
  );
}

function RunStatus({ run }) {
  const now = useNow(1000);
  if (!run) return null;
  const label = run.status === 'tool' ? `Running ${run.tool || 'tool'}` : run.status === 'writing' ? 'Writing' : run.status === 'finishing' ? 'Saving' : 'Thinking';
  return (
    <div className="run-status">
      <Spinner size={12} /> <span>{label}</span>
      {run.step > 1 && <span className="muted">· step {run.step}</span>}
      <span className="muted">· {duration(now - run.started)}</span>
    </div>
  );
}

export default function ChatView({ chat, title, models, recentCwds, onSend, onStop, onPatch, onRename, onDelete, onLoadAll, onOpenTerminal, onExport, active }) {
  const scrollRef = useRef(null);
  const [atBottom, setAtBottom] = useState(true);
  const groups = useMemo(() => groupMessages(chat.messages), [chat.messages]);
  const results = useMemo(() => indexResults(chat.messages), [chat.messages]);
  const running = !!chat.run;
  const isNew = !chat.sessionPath && chat.messages.length === 0 && !running;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [chat.messages, chat.live, chat.progress, atBottom, active]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) { el.scrollTop = el.scrollHeight; setAtBottom(true); }
  }, [chat.key, chat.loaded]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  const onCopyClick = (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const code = btn.closest('.codeblock')?.querySelector('code');
    if (code) { navigator.clipboard.writeText(code.innerText); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1200); }
  };

  const lastGroup = groups[groups.length - 1];
  const liveAttach = running && (!lastGroup || lastGroup.kind !== 'assistant');
  const disabledReason = !chat.cwd ? 'Choose a working folder first' : null;

  return (
    <div className="chat">
      <header className="chat-header">
        <div className="chat-title-wrap">
          <div className="chat-title" title={title}>{title}</div>
          <div className="chat-sub">
            {chat.cwd && <button className="crumb" title={chat.cwd} onClick={() => window.zot.openPath(chat.cwd)}><Folder size={12} /> {shortPath(chat.cwd, 3)}</button>}
            {chat.model && <span className="crumb"><Cpu size={12} /> {modelLabel(chat.model)}</span>}
            {chat.usage && <span className="crumb" title="Session cost">{money(chat.usage.cost)}</span>}
            {chat.alias && <span className="crumb mono">{chat.alias}</span>}
          </div>
        </div>
        <div className="chat-actions">
          <RunStatus run={chat.run} />
          <IconButton icon={SquareTerminal} title="Open in terminal (zot TUI)" onClick={onOpenTerminal} disabled={!chat.sessionPath && !chat.cwd} />
          <MenuButton className="icon-btn" title="More" align="end" items={[
            { label: 'Rename', icon: Pencil, onClick: onRename, disabled: !chat.sessionPath },
            { label: 'Export as Markdown', icon: Download, onClick: onExport, disabled: !chat.sessionPath },
            { label: 'Reveal session file', icon: FolderOpen, onClick: () => window.zot.showItem(chat.sessionPath), disabled: !chat.sessionPath },
            '-',
            { label: 'Delete chat', icon: Trash2, danger: true, onClick: onDelete, disabled: !chat.sessionPath || running },
          ]}><MoreHorizontal size={16} /></MenuButton>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll} onClick={onCopyClick}>
        <div className="chat-inner">
          {chat.loading && <div className="loading-msgs"><Spinner /> Loading conversation…</div>}
          {chat.hiddenBefore > 0 && !chat.loading && (
            <button className="load-earlier" onClick={onLoadAll}>Show {chat.hiddenBefore.toLocaleString()} earlier messages</button>
          )}
          {isNew && (
            <div className="welcome">
              <div className="welcome-logo">z</div>
              <h1>What should we build?</h1>
              <p>zot works inside <b>{chat.cwd ? baseName(chat.cwd) : 'a folder'}</b>. It can read and edit files, run commands and spawn background agents.</p>
              <div className="starters">
                {STARTERS.map(s => (
                  <button key={s.title} className="starter" onClick={() => chat.cwd && onSend(s.prompt)} disabled={!chat.cwd}>
                    <s.icon size={16} /><span>{s.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {groups.map((g, i) => {
            if (g.kind === 'user') return <UserBubble key={i} msg={g.items[0]} />;
            if (g.kind === 'compaction') return <CompactionCard key={i} msg={g.items[0]} />;
            const isLast = i === groups.length - 1;
            return (
              <AssistantTurn key={i} items={g.items} resultsById={results} progress={chat.progress}
                live={isLast && running ? chat.live : null} running={isLast && running} showAvatar />
            );
          })}
          {liveAttach && <AssistantTurn items={[]} resultsById={results} progress={chat.progress} live={chat.live} running showAvatar />}
          {chat.error && (
            <div className="error-banner">
              <AlertTriangle size={15} />
              <pre>{chat.error}</pre>
              <button className="mini-btn" onClick={() => onPatch({ error: null })}><X size={13} /></button>
            </div>
          )}
        </div>
      </div>

      {!atBottom && (
        <button className="jump-bottom" onClick={() => { const el = scrollRef.current; el.scrollTop = el.scrollHeight; }}>
          <ArrowDown size={14} /> {running ? 'Follow live output' : 'Jump to latest'}
        </button>
      )}

      <Composer chat={chat} models={models} recentCwds={recentCwds} onSend={onSend} onStop={onStop} onPatch={onPatch} disabledReason={disabledReason} />
    </div>
  );
}
