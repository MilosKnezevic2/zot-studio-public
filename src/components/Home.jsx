import React, { useMemo } from 'react';
import { MessageSquarePlus, Folder, Activity, Bot, Coins, MessagesSquare, ArrowRight, Settings as SettingsIcon, Command } from 'lucide-react';
import { sessionTitle, relTime, money, baseName, modelLabel, hashHue, compact } from '../lib/format.js';
import { Kbd } from './ui.jsx';

export default function Home({ info, sessions, titles, agents, chats, onNew, onNewIn, onOpenSession, onOpenView }) {
  const real = useMemo(() => sessions.filter(s => !s.empty), [sessions]);
  const projects = useMemo(() => {
    const m = new Map();
    for (const s of real) {
      if (!s.cwd) continue;
      const p = m.get(s.cwd) || { cwd: s.cwd, count: 0, cost: 0, updated: s.updated };
      p.count++; p.cost += s.cost || 0;
      if (s.updated > p.updated) p.updated = s.updated;
      m.set(s.cwd, p);
    }
    return [...m.values()].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 6);
  }, [real]);
  const weekAgo = Date.now() - 7 * 86400000;
  const weekCost = real.filter(s => Date.parse(s.updated) > weekAgo).reduce((s, x) => s + (x.cost || 0), 0);
  const totalCost = real.reduce((s, x) => s + (x.cost || 0), 0);
  const running = Object.values(chats).filter(c => c.run).length;
  const activeAgents = agents.filter(a => a.status === 'running').length;

  return (
    <div className="page home">
      <div className="hero">
        <div className="hero-logo">z</div>
        <div>
          <h1>Zot Studio</h1>
          <p className="muted">{info ? info.version : '…'}</p>
        </div>
        <div className="grow" />
        <button className="btn primary lg" onClick={onNew}><MessageSquarePlus size={16} /> New chat</button>
      </div>

      <div className="stats">
        <button className="stat tone-accent clickable" onClick={() => onOpenView('processes')}>
          <div className="stat-icon"><Activity size={16} /></div>
          <div><div className="stat-value">{running}</div><div className="stat-label">running now</div></div>
        </button>
        <button className="stat tone-violet clickable" onClick={() => onOpenView('agents')}>
          <div className="stat-icon"><Bot size={16} /></div>
          <div><div className="stat-value">{activeAgents}<span className="muted"> / {agents.length}</span></div><div className="stat-label">swarm agents</div></div>
        </button>
        <div className="stat tone-cyan">
          <div className="stat-icon"><MessagesSquare size={16} /></div>
          <div><div className="stat-value">{compact(real.length)}</div><div className="stat-label">saved chats</div></div>
        </div>
        <div className="stat">
          <div className="stat-icon"><Coins size={16} /></div>
          <div><div className="stat-value">{money(weekCost)}</div><div className="stat-label">last 7 days · {money(totalCost)} total</div></div>
        </div>
      </div>

      <div className="home-cols">
        <section className="card">
          <div className="card-head"><Folder size={14} /> Projects</div>
          <div className="proj-grid">
            {projects.map(p => (
              <div key={p.cwd} className="proj" style={{ '--hue': hashHue(p.cwd) }}>
                <div className="proj-badge">{baseName(p.cwd).slice(0, 2).toUpperCase()}</div>
                <div className="proj-main">
                  <div className="proj-name" title={p.cwd}>{baseName(p.cwd)}</div>
                  <div className="proj-meta">{p.count} chats · {relTime(p.updated)} · {money(p.cost)}</div>
                </div>
                <button className="btn sm" onClick={() => onNewIn(p.cwd)} title="New chat in this folder"><MessageSquarePlus size={13} /></button>
              </div>
            ))}
            {projects.length === 0 && <div className="card-empty">Your projects will appear here.</div>}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><MessagesSquare size={14} /> Continue where you left off</div>
          {real.slice(0, 7).map(s => (
            <button key={s.path} className="recent" onClick={() => onOpenSession(s)}>
              <span className="srow-dot" style={{ '--hue': hashHue(s.cwd) }} />
              <span className="recent-main">
                <span className="recent-title">{sessionTitle(s, titles)}</span>
                <span className="recent-meta">{baseName(s.cwd)} · {modelLabel(s.model)} · {relTime(s.updated)}</span>
              </span>
              <ArrowRight size={14} className="recent-arrow" />
            </button>
          ))}
        </section>
      </div>

      <div className="shortcuts">
        <span><Kbd>Ctrl</Kbd><Kbd>K</Kbd> command palette</span>
        <span><Kbd>Ctrl</Kbd><Kbd>N</Kbd> new chat</span>
        <span><Kbd>Ctrl</Kbd><Kbd>Tab</Kbd> switch tabs</span>
        <span><Kbd>Ctrl</Kbd><Kbd>B</Kbd> sidebar</span>
        <span><Kbd>Ctrl</Kbd><Kbd>I</Kbd> inspector</span>
        <button className="link-btn" onClick={() => onOpenView('settings')}><SettingsIcon size={12} /> Settings</button>
        <span className="muted"><Command size={12} /> {info ? info.home : ''}</span>
      </div>
    </div>
  );
}
