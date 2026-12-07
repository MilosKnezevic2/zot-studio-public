import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity as ActivityIcon, Bot, Cpu, Square, RefreshCw, MessageSquare, SquareTerminal, Trash2, FolderOpen, CircleDot,
  Send, Radio, Server, Terminal, Clock, ChevronRight, FileText,
} from 'lucide-react';
import { useInterval, useNow, Spinner, Badge, Empty, IconButton, toast, Modal } from './ui.jsx';
import { relTime, duration, bytes, money, modelLabel, shortPath, baseName, fullTime } from '../lib/format.js';
import { AssistantTurn, UserBubble, groupMessages, indexResults } from './Message.jsx';

const KIND = {
  studio: { label: 'Studio chat', icon: MessageSquare, tone: 'accent' },
  tui: { label: 'Terminal (TUI)', icon: Terminal, tone: 'default' },
  swarm: { label: 'Swarm agent', icon: Bot, tone: 'violet' },
  rpc: { label: 'RPC', icon: Server, tone: 'default' },
  headless: { label: 'Headless', icon: Cpu, tone: 'default' },
  telegram: { label: 'Telegram bridge', icon: Send, tone: 'cyan' },
  continuous: { label: 'Continuous host', icon: Radio, tone: 'cyan' },
};

function Stat({ icon: Icon, label, value, tone }) {
  return (
    <div className={`stat tone-${tone || 'default'}`}>
      <div className="stat-icon"><Icon size={16} /></div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
      </div>
    </div>
  );
}

function confirmKill(p) {
  return window.confirm(`Stop process ${p.pid}?\n\n${p.cmd || ''}`);
}

export function ProcessesView({ chats, onOpenChat, onStopRun, agents, onOpenAgent, refreshAgents }) {
  const [procs, setProcs] = useState([]);
  const [loading, setLoading] = useState(true);
  const now = useNow(1000);
  const load = async (force) => {
    const list = await window.zot.listProcs(force);
    setProcs(list || []);
    setLoading(false);
  };
  useEffect(() => { load(true); }, []);
  useInterval(() => load(false), 3000);

  const studioRuns = Object.values(chats).filter(c => c.run);
  const runningAgents = agents.filter(a => a.status === 'running');
  const external = procs.filter(p => p.kind !== 'studio');
  const totalMem = procs.reduce((s, p) => s + (p.mem || 0), 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2><ActivityIcon size={18} /> Activity</h2>
          <p className="muted">Everything zot is doing right now on this machine. Refreshes every 3 seconds.</p>
        </div>
        <button className="btn" onClick={() => { setLoading(true); load(true); refreshAgents(); }}><RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh</button>
      </div>

      <div className="stats">
        <Stat icon={MessageSquare} label="Studio chats running" value={studioRuns.length} tone="accent" />
        <Stat icon={Bot} label="Swarm agents active" value={runningAgents.length} tone="violet" />
        <Stat icon={Cpu} label="zot processes" value={procs.length} tone="cyan" />
        <Stat icon={Server} label="Memory in use" value={bytes(totalMem)} />
      </div>

      <section className="card">
        <div className="card-head"><MessageSquare size={14} /> Studio runs</div>
        {studioRuns.length === 0
          ? <div className="card-empty">No chat is generating right now.</div>
          : studioRuns.map(c => (
            <div key={c.key} className="prow">
              <span className="live-dot" />
              <div className="prow-main">
                <div className="prow-title">{c.run.prompt || 'Prompt'}</div>
                <div className="prow-meta">{baseName(c.cwd)} · {modelLabel(c.model)} · {c.run.status === 'tool' ? `running ${c.run.tool}` : c.run.status} · step {c.run.step || 1}</div>
              </div>
              <span className="prow-time">{duration(now - c.run.started)}</span>
              <button className="btn sm" onClick={() => onOpenChat(c.key)}>Open</button>
              <button className="btn sm danger" onClick={() => onStopRun(c.key)}><Square size={11} fill="currentColor" /> Stop</button>
            </div>
          ))}
      </section>

      <section className="card">
        <div className="card-head"><Bot size={14} /> Active swarm agents</div>
        {runningAgents.length === 0
          ? <div className="card-empty">No background agents are running. Recent ones are listed under Agents.</div>
          : runningAgents.map(a => (
            <div key={a.id} className="prow" onClick={() => onOpenAgent(a)}>
              <span className="live-dot violet" />
              <div className="prow-main">
                <div className="prow-title">{a.task.split('\n')[0]}</div>
                <div className="prow-meta">{a.id} · {baseName(a.cwd)} · {modelLabel(a.model)} · last: {a.lastEvent || '—'}</div>
              </div>
              <span className="prow-time">{relTime(a.started)}</span>
              <button className="btn sm">View</button>
            </div>
          ))}
      </section>

      <section className="card">
        <div className="card-head"><Cpu size={14} /> All zot processes <span className="muted">({procs.length})</span></div>
        {loading && procs.length === 0 && <div className="card-empty"><Spinner /> Scanning…</div>}
        {!loading && procs.length === 0 && <div className="card-empty">No zot processes found.</div>}
        {procs.length > 0 && (
          <table className="ptable">
            <thead><tr><th>Kind</th><th>PID</th><th>Command</th><th>Uptime</th><th>Memory</th><th /></tr></thead>
            <tbody>
              {[...procs].sort((a, b) => (b.started || '').localeCompare(a.started || '')).map(p => {
                const k = KIND[p.kind] || KIND.tui;
                return (
                  <tr key={p.pid}>
                    <td><Badge tone={k.tone}><k.icon size={11} /> {k.label}</Badge></td>
                    <td className="mono">{p.pid}</td>
                    <td className="mono cmd" title={p.cmd}>{p.cmd || '—'}</td>
                    <td>{p.started ? duration(now - Date.parse(p.started)) : '—'}</td>
                    <td>{bytes(p.mem)}</td>
                    <td className="right">
                      {p.kind === 'studio'
                        ? <button className="btn sm" onClick={() => onOpenChat(p.chatKey)}>Open</button>
                        : <button className="btn sm danger" onClick={async () => { if (confirmKill(p)) { const r = await window.zot.killProc(p.pid); toast(r.ok ? `Stopped ${p.pid}` : 'Could not stop process', r.ok ? 'default' : 'danger'); load(true); } }}>Kill</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {external.some(p => p.kind === 'tui') && <div className="card-note">Terminal sessions are zot TUIs open in other windows. Killing one discards its in-flight turn, but the saved history stays intact.</div>}
      </section>
    </div>
  );
}

const STATUS_TONE = { running: 'green', idle: 'accent', finished: 'default', stopped: 'muted' };

export function AgentsView({ agents, loading, onRefresh, onOpenAgent }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const list = useMemo(() => agents.filter(a => (filter === 'all' || a.status === filter) && (!q || (a.task + a.id + a.cwd).toLowerCase().includes(q.toLowerCase()))), [agents, q, filter]);
  const counts = useMemo(() => agents.reduce((m, a) => ({ ...m, [a.status]: (m[a.status] || 0) + 1 }), {}), [agents]);
  const totalCost = agents.reduce((s, a) => s + (a.cost || 0), 0);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2><Bot size={18} /> Swarm agents</h2>
          <p className="muted">Background sub-agents spawned by zot (<code>/swarm</code> or auto-swarm). {agents.length} total · {money(totalCost)} spent.</p>
        </div>
        <button className="btn" onClick={onRefresh}><RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh</button>
      </div>
      <div className="toolbar">
        <input className="input" placeholder="Filter agents…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="seg">
          {['all', 'running', 'finished', 'stopped'].map(f => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}{f !== 'all' && counts[f] ? ` · ${counts[f]}` : ''}</button>
          ))}
        </div>
      </div>
      {list.length === 0 && <Empty icon={Bot} title="No agents">{q ? 'Nothing matches the filter.' : 'Agents appear here when zot spawns background workers.'}</Empty>}
      <div className="agent-grid">
        {list.map(a => (
          <button key={a.id} className="agent-card" onClick={() => onOpenAgent(a)}>
            <div className="agent-card-top">
              <Badge tone={STATUS_TONE[a.status]}>{a.status === 'running' && <span className="pulse sm" />}{a.status}</Badge>
              <span className="muted">{relTime(a.updated)}</span>
            </div>
            <div className="agent-task">{a.task.replace(/\s+/g, ' ').slice(0, 220)}</div>
            <div className="agent-meta">
              <span><FolderOpen size={11} /> {baseName(a.cwd)}</span>
              <span><Cpu size={11} /> {modelLabel(a.model)}</span>
              {a.cost > 0 && <span>{money(a.cost)}</span>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export function AgentDetail({ agent, onRemoved, onOpenTerminal }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const load = async () => {
    try { setData(await window.zot.loadAgent(agent.sessionPath)); } catch (e) { setErr(String(e.message || e)); }
  };
  useEffect(() => { setData(null); load(); }, [agent.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useInterval(() => { if (agent.status === 'running') load(); }, 3000, [agent.status]);
  const groups = useMemo(() => (data ? groupMessages(data.messages) : []), [data]);
  const results = useMemo(() => (data ? indexResults(data.messages) : {}), [data]);
  return (
    <div className="chat">
      <header className="chat-header">
        <div className="chat-title-wrap">
          <div className="chat-title"><Bot size={15} /> {agent.id}</div>
          <div className="chat-sub">
            <Badge tone={STATUS_TONE[agent.status]}>{agent.status}</Badge>
            <span className="crumb"><FolderOpen size={12} /> {shortPath(agent.cwd, 3)}</span>
            <span className="crumb"><Cpu size={12} /> {modelLabel(agent.model)}</span>
            <span className="crumb"><Clock size={12} /> {fullTime(agent.started)}</span>
            {agent.cost > 0 && <span className="crumb">{money(agent.cost)}</span>}
          </div>
        </div>
        <div className="chat-actions">
          {agent.status === 'running' && <span className="run-status"><Spinner size={12} /> live</span>}
          <IconButton icon={RefreshCw} title="Reload" onClick={load} />
          <IconButton icon={SquareTerminal} title="Continue this agent's session in a terminal" onClick={() => onOpenTerminal(agent)} />
          <IconButton icon={FolderOpen} title="Reveal agent folder" onClick={() => window.zot.openPath(agent.dir)} />
          <IconButton icon={Trash2} title="Remove agent state" danger onClick={() => setConfirm(true)} disabled={agent.status === 'running'} />
        </div>
      </header>
      <div className="chat-scroll">
        <div className="chat-inner">
          <div className="agent-task-card">
            <div className="tool-section-label">Task</div>
            <div className="agent-task-full">{agent.task}</div>
          </div>
          {!data && !err && <div className="loading-msgs"><Spinner /> Loading transcript…</div>}
          {err && <div className="error-banner"><pre>{err}</pre></div>}
          {data && data.hiddenBefore > 0 && <div className="load-earlier static">{data.hiddenBefore} earlier messages not shown</div>}
          {groups.map((g, i) => (g.kind === 'user'
            ? (i === 0 ? null : <UserBubble key={i} msg={g.items[0]} />)
            : <AssistantTurn key={i} items={g.items} resultsById={results} progress={{}} running={agent.status === 'running' && i === groups.length - 1} showAvatar />))}
          {data && data.messages.length === 0 && <Empty icon={FileText} title="Empty transcript" />}
        </div>
      </div>
      {confirm && (
        <Modal title="Remove agent?" onClose={() => setConfirm(false)} actions={<>
          <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
          <button className="btn danger" onClick={async () => { const r = await window.zot.removeAgent(agent.dir); setConfirm(false); if (r.ok) { toast('Agent moved to trash'); onRemoved(agent); } else toast(r.error || 'Failed', 'danger'); }}>Move to trash</button>
        </>}>
          The agent folder (event log and session) will be moved to the recycle bin.
        </Modal>
      )}
    </div>
  );
}

export { ChevronRight, CircleDot };
