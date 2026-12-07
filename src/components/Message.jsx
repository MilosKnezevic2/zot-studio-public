import React, { memo, useMemo, useState } from 'react';
import {
  Brain, ChevronRight, Copy, FileText, FilePen, FolderSearch, Terminal, Wrench, Globe, Bot, Check, X,
  AlertTriangle, Image as ImageIcon, Layers, Search, Code2,
} from 'lucide-react';
import { renderMarkdown, highlight, langFromPath, escapeHtml } from '../lib/markdown.js';
import { clockTime, fullTime, baseName } from '../lib/format.js';
import { copyText, Spinner } from './ui.jsx';

const TOOL_ICONS = {
  read: FileText, write: FilePen, edit: FilePen, glob: FolderSearch, grep: Search, bash: Terminal, powershell: Terminal,
  web_fetch: Globe, fetch: Globe, swarm_spawn: Bot, swarm_send: Bot, swarm_status: Bot, codemode: Code2, skill: Layers,
};

export function toolIcon(name) {
  if (TOOL_ICONS[name]) return TOOL_ICONS[name];
  if (/^mcp|__/.test(name)) return Layers;
  if (/swarm/.test(name)) return Bot;
  return Wrench;
}

export function Markdown({ text, className = '' }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  return <div className={`md ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

function summarizeArgs(name, args) {
  if (!args || typeof args !== 'object') return '';
  if (args.command) return String(args.command).split('\n')[0];
  if (args.path) return String(args.path);
  if (args.pattern) return String(args.pattern) + (args.path ? `  in ${args.path}` : '');
  if (args.url) return String(args.url);
  if (args.task) return String(args.task).split('\n')[0];
  if (args.message) return String(args.message).split('\n')[0];
  if (args.name) return String(args.name);
  if (args.agent_id) return String(args.agent_id);
  const first = Object.values(args).find(v => typeof v === 'string');
  return first ? first.split('\n')[0] : '';
}

function lineDiff(a, b) {
  // Minimal LCS line diff (bounded) for edit previews.
  const A = a.split('\n'), B = b.split('\n');
  if (A.length * B.length > 250000) {
    return [...A.map(l => ({ t: '-', l })), ...B.map(l => ({ t: '+', l }))];
  }
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ t: ' ', l: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: '-', l: A[i++] }); }
    else out.push({ t: '+', l: B[j++] });
  }
  while (i < n) out.push({ t: '-', l: A[i++] });
  while (j < m) out.push({ t: '+', l: B[j++] });
  return out;
}

function DiffView({ oldText, newText }) {
  const rows = useMemo(() => lineDiff(oldText || '', newText || ''), [oldText, newText]);
  const add = rows.filter(r => r.t === '+').length, del = rows.filter(r => r.t === '-').length;
  return (
    <div className="diff">
      <div className="diff-stats"><span className="add">+{add}</span><span className="del">−{del}</span></div>
      <pre>{rows.map((r, i) => <div key={i} className={`diff-line ${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}`}><span className="diff-sign">{r.t}</span>{r.l || ' '}</div>)}</pre>
    </div>
  );
}

function ArgsView({ name, args }) {
  if (!args || typeof args !== 'object') return null;
  if ((name === 'bash' || name === 'powershell') && args.command) {
    return <pre className="code-pre"><code className="hljs" dangerouslySetInnerHTML={{ __html: highlight(String(args.command), name === 'powershell' ? 'powershell' : 'bash') }} /></pre>;
  }
  if (name === 'edit' && (args.edits || args.old_text || args.oldText)) {
    const edits = Array.isArray(args.edits) ? args.edits : [{ oldText: args.old_text || args.oldText, newText: args.new_text || args.newText }];
    return (
      <div className="edits">
        {args.path && <div className="args-path">{args.path}</div>}
        {edits.slice(0, 20).map((e, i) => <DiffView key={i} oldText={e.oldText ?? e.old_text ?? ''} newText={e.newText ?? e.new_text ?? ''} />)}
      </div>
    );
  }
  if (name === 'write' && typeof args.content === 'string') {
    const lang = langFromPath(args.path);
    return (
      <div>
        <div className="args-path">{args.path}</div>
        <pre className="code-pre"><code className="hljs" dangerouslySetInnerHTML={{ __html: highlight(args.content, lang) }} /></pre>
      </div>
    );
  }
  return <pre className="code-pre"><code className="hljs" dangerouslySetInnerHTML={{ __html: highlight(JSON.stringify(args, null, 2), 'json') }} /></pre>;
}

function ResultView({ result, progress, name }) {
  if (!result) {
    if (progress) return <pre className="tool-output live">{progress.slice(-6000)}</pre>;
    return null;
  }
  const text = result.text || '';
  const lang = name === 'read' ? langFromPath(text.match(/^[^\n]*\.(\w+)/)?.[0] || '') : '';
  return (
    <>
      {text && (
        lang && text.length < 60000
          ? <pre className={`tool-output ${result.isError ? 'error' : ''}`}><code className="hljs" dangerouslySetInnerHTML={{ __html: highlight(text, lang) }} /></pre>
          : <pre className={`tool-output ${result.isError ? 'error' : ''}`}>{text}</pre>
      )}
      {(result.images || []).map((img, i) => img.src
        ? <img key={i} className="tool-image" src={img.src} alt="tool output" />
        : <div key={i} className="tool-image-missing"><ImageIcon size={14} /> image ({img.mime})</div>)}
    </>
  );
}

export const ToolCard = memo(function ToolCard({ call, result, progress, running, defaultOpen }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const Icon = toolIcon(call.name);
  const summary = summarizeArgs(call.name, call.args);
  const state = result ? (result.isError ? 'error' : 'ok') : running ? 'running' : 'pending';
  const lines = result && result.text ? result.text.split('\n').length : 0;
  return (
    <div className={`tool-card state-${state} ${open ? 'open' : ''}`}>
      <button className="tool-head" onClick={() => setOpen(o => !o)}>
        <ChevronRight size={13} className="tool-caret" />
        <span className="tool-icon"><Icon size={13} strokeWidth={2} /></span>
        <span className="tool-name">{call.name}</span>
        <span className="tool-summary" title={summary}>{summary}</span>
        <span className="tool-meta">
          {state === 'running' && <Spinner size={11} />}
          {state === 'ok' && <><span className="tool-lines">{lines > 1 ? `${lines} lines` : ''}</span><Check size={13} className="ok" /></>}
          {state === 'error' && <X size={13} className="err" />}
        </span>
      </button>
      {open && (
        <div className="tool-body">
          <div className="tool-section-label">Input</div>
          <ArgsView name={call.name} args={call.args} />
          {(result || progress) && <div className="tool-section-label">{result ? (result.isError ? 'Error' : 'Output') : 'Live output'}</div>}
          <ResultView result={result} progress={progress} name={call.name} />
        </div>
      )}
      {!open && running && progress && <pre className="tool-output live peek">{progress.split('\n').slice(-4).join('\n')}</pre>}
    </div>
  );
});

export function Reasoning({ text, live }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const preview = text.replace(/\s+/g, ' ').trim();
  return (
    <div className={`reasoning ${open ? 'open' : ''} ${live ? 'live' : ''}`}>
      <button className="reasoning-head" onClick={() => setOpen(o => !o)}>
        <Brain size={13} />
        <span>{live ? 'Thinking…' : 'Thought process'}</span>
        {!open && <span className="reasoning-preview">{preview.slice(-140)}</span>}
        <ChevronRight size={13} className="tool-caret" />
      </button>
      {open && <div className="reasoning-body"><Markdown text={text} /></div>}
    </div>
  );
}

function UserBubble({ msg }) {
  const text = msg.blocks.filter(b => b.type === 'text').map(b => b.text).join('\n');
  const imgs = msg.blocks.filter(b => b.type === 'image');
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 1400;
  return (
    <div className={`msg msg-user ${msg.pending ? 'pending' : ''} ${msg.failed ? 'failed' : ''}`}>
      <div className="bubble">
        {imgs.length > 0 && <div className="bubble-images">{imgs.map((im, i) => im.src ? <img key={i} src={im.src} alt="" /> : <span key={i} className="img-chip"><ImageIcon size={12} /> image</span>)}</div>}
        <div className={`bubble-text ${long && !expanded ? 'clamped' : ''}`}>{text}</div>
        {long && <button className="link-btn" onClick={() => setExpanded(e => !e)}>{expanded ? 'Show less' : 'Show more'}</button>}
      </div>
      <div className="msg-actions">
        <span className="msg-time" title={fullTime(msg.time)}>{msg.pending ? 'sending…' : msg.failed ? 'not delivered' : clockTime(msg.time)}</span>
        <button className="mini-btn" title="Copy" onClick={() => copyText(text)}><Copy size={12} /></button>
      </div>
    </div>
  );
}

function CompactionCard({ msg }) {
  const [open, setOpen] = useState(false);
  const text = msg.blocks.map(b => b.text).join('\n');
  return (
    <div className="compaction">
      <button className="compaction-head" onClick={() => setOpen(o => !o)}>
        <Layers size={13} /> <span>Context compacted</span><span className="muted">· earlier conversation summarised</span>
        <ChevronRight size={13} className={`tool-caret ${open ? 'rot' : ''}`} />
      </button>
      {open && <div className="compaction-body"><Markdown text={text} /></div>}
    </div>
  );
}

// An assistant "turn": consecutive assistant/tool messages rendered as one block.
export const AssistantTurn = memo(function AssistantTurn({ items, resultsById, progress, live, running, showAvatar }) {
  const texts = [];
  const parts = [];
  items.forEach((m, mi) => {
    m.blocks.forEach((b, bi) => {
      const k = `${mi}-${bi}`;
      if (b.type === 'reasoning') parts.push(<Reasoning key={k} text={b.text} />);
      else if (b.type === 'text' && b.text.trim()) { texts.push(b.text); parts.push(<Markdown key={k} text={b.text} />); }
      else if (b.type === 'tool_call') parts.push(<ToolCard key={k} call={b} result={resultsById[b.id]} progress={progress[b.id]} running={running && !resultsById[b.id]} />);
      else if (b.type === 'image' && b.src) parts.push(<img key={k} className="tool-image" src={b.src} alt="" />);
    });
    if (m.interrupted) parts.push(<div key={`int-${mi}`} className="interrupted"><AlertTriangle size={13} /> Response interrupted</div>);
  });
  if (live) {
    if (live.reasoning) parts.push(<Reasoning key="live-r" text={live.reasoning} live={!live.text && !live.tools.length} />);
    if (live.text) parts.push(<Markdown key="live-t" text={live.text} className="streaming" />);
    live.tools.forEach(t => parts.push(
      <div key={`lt-${t.id}`} className="tool-card state-pending">
        <div className="tool-head"><Spinner size={11} /><span className="tool-name">{t.name}</span><span className="tool-summary">{t.args.slice(0, 160)}</span></div>
      </div>,
    ));
  }
  const last = items[items.length - 1];
  const allText = texts.join('\n\n');
  return (
    <div className="msg msg-assistant">
      {showAvatar && <div className="avatar"><span>z</span></div>}
      <div className="assistant-body">
        {parts}
        {running && !live && <div className="typing"><span /><span /><span /></div>}
        {!running && allText && (
          <div className="msg-actions">
            <span className="msg-time" title={fullTime(last && last.time)}>{clockTime(last && last.time)}</span>
            <button className="mini-btn" title="Copy response" onClick={() => copyText(allText)}><Copy size={12} /></button>
          </div>
        )}
      </div>
    </div>
  );
});

export function groupMessages(messages) {
  // Returns [{ kind: 'user'|'assistant'|'compaction', items: [...] }]
  const groups = [];
  for (const m of messages) {
    if (m.role === 'user') {
      // tool results sometimes come back with role user in older formats
      if (m.blocks.length && m.blocks.every(b => b.type === 'tool_result')) {
        const g = groups[groups.length - 1];
        if (g && g.kind === 'assistant') { g.items.push({ ...m, role: 'tool' }); continue; }
      }
      groups.push({ kind: 'user', items: [m] });
    } else if (m.role === 'compaction') groups.push({ kind: 'compaction', items: [m] });
    else {
      const g = groups[groups.length - 1];
      if (g && g.kind === 'assistant') g.items.push(m);
      else groups.push({ kind: 'assistant', items: [m] });
    }
  }
  return groups;
}

export function indexResults(messages) {
  const map = {};
  for (const m of messages) for (const b of m.blocks) if (b.type === 'tool_result') map[b.callId] = b;
  return map;
}

export { UserBubble, CompactionCard, escapeHtml, baseName };
