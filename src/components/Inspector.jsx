import React, { useMemo } from 'react';
import { FileText, FilePen, Wrench, Coins, Gauge, Info, FolderOpen, Copy } from 'lucide-react';
import { filesTouched, toolStats } from '../store.js';
import { compact, money, modelLabel, fullTime, baseName, shortPath } from '../lib/format.js';
import { copyText } from './ui.jsx';
import { toolIcon } from './Message.jsx';

function Row({ label, value, mono, title }) {
  return (
    <div className="irow" title={title}>
      <span className="irow-label">{label}</span>
      <span className={`irow-value ${mono ? 'mono' : ''}`}>{value}</span>
    </div>
  );
}

export default function Inspector({ chat, models, session }) {
  const files = useMemo(() => filesTouched(chat.messages), [chat.messages]);
  const tools = useMemo(() => toolStats(chat.messages), [chat.messages]);
  const modelInfo = models.find(m => m.id === chat.model && (!chat.provider || m.provider === chat.provider));
  const u = chat.usage;
  const last = chat.lastUsage;
  const ctxUsed = last ? last.input + last.cacheRead + last.cacheWrite + last.output : 0;
  const ctxMax = modelInfo && modelInfo.context_window;
  const ctxPct = ctxMax && ctxUsed ? Math.min(100, (ctxUsed / ctxMax) * 100) : 0;
  const maxTool = tools.length ? tools[0][1] : 1;

  return (
    <aside className="inspector">
      <section className="isec">
        <div className="isec-head"><Gauge size={13} /> Context</div>
        {ctxMax ? (
          <>
            <div className="meter"><div className={`meter-fill ${ctxPct > 80 ? 'hot' : ctxPct > 60 ? 'warm' : ''}`} style={{ width: `${ctxPct}%` }} /></div>
            <div className="meter-label"><span>{compact(ctxUsed)} / {compact(ctxMax)} tokens</span><span>{ctxPct.toFixed(0)}%</span></div>
          </>
        ) : <div className="muted small">Context usage appears after the first reply.</div>}
      </section>

      <section className="isec">
        <div className="isec-head"><Coins size={13} /> Usage</div>
        {u ? (
          <div className="usage-grid">
            <div><b>{money(u.cost)}</b><span>cost</span></div>
            <div><b>{compact(u.input + u.cacheRead + u.cacheWrite)}</b><span>input</span></div>
            <div><b>{compact(u.output)}</b><span>output</span></div>
            <div><b>{compact(u.cacheRead)}</b><span>cache read</span></div>
          </div>
        ) : <div className="muted small">No usage yet.</div>}
      </section>

      <section className="isec">
        <div className="isec-head"><Info size={13} /> Session</div>
        <Row label="Model" value={modelLabel(chat.model) || 'default'} title={chat.model} />
        {chat.provider && <Row label="Provider" value={chat.provider} />}
        {chat.reasoning && <Row label="Reasoning" value={chat.reasoning} />}
        <Row label="Folder" value={<button className="link-btn" onClick={() => window.zot.openPath(chat.cwd)}>{baseName(chat.cwd)}</button>} title={chat.cwd} />
        {chat.alias && <Row label="Name" value={chat.alias} mono />}
        {session && <Row label="Started" value={fullTime(session.started)} />}
        <Row label="Messages" value={(chat.hiddenBefore + chat.messages.length).toLocaleString()} />
        {chat.sessionPath && (
          <div className="ibtns">
            <button className="btn sm" onClick={() => window.zot.showItem(chat.sessionPath)}><FolderOpen size={12} /> Session file</button>
            <button className="btn sm" onClick={() => copyText(chat.sessionPath)}><Copy size={12} /> Path</button>
          </div>
        )}
      </section>

      <section className="isec">
        <div className="isec-head"><Wrench size={13} /> Tools used</div>
        {tools.length === 0 && <div className="muted small">No tool calls yet.</div>}
        {tools.slice(0, 10).map(([name, n]) => {
          const Icon = toolIcon(name);
          return (
            <div key={name} className="tbar">
              <Icon size={12} />
              <span className="tbar-name">{name}</span>
              <span className="tbar-track"><span style={{ width: `${(n / maxTool) * 100}%` }} /></span>
              <span className="tbar-n">{n}</span>
            </div>
          );
        })}
      </section>

      <section className="isec grow">
        <div className="isec-head"><FileText size={13} /> Files touched <span className="muted">({files.length})</span></div>
        {files.length === 0 && <div className="muted small">Files read or edited by zot show up here.</div>}
        <div className="files">
          {files.slice(0, 80).map(f => (
            <button key={f.path} className="file" title={f.path} onClick={() => window.zot.showItem(f.path)}>
              {f.kind === 'write' ? <FilePen size={12} className="w" /> : <FileText size={12} />}
              <span className="file-name">{baseName(f.path)}</span>
              <span className="file-dir">{shortPath(f.path.replace(/[\\/][^\\/]*$/, ''), 2)}</span>
              {f.count > 1 && <span className="file-n">{f.count}</span>}
            </button>
          ))}
        </div>
      </section>
    </aside>
  );
}
