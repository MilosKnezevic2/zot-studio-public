// "Running now": Studio's zot runs, dev servers and other zot processes on this computer.
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Square, Terminal } from 'lucide-react';
import { I } from '../ui/ui.jsx';
import { api } from './api.js';
import { Since } from './Chat.jsx';

export default function RunningList({ runs, chats, onOpen, toast }) {
  const [procs, setProcs] = useState(null);
  const [servers, setServers] = useState([]);
  const load = useCallback(async () => { const [p, d] = await Promise.all([api('procs:list', {}), api('dev:list', {})]); setProcs(p.ok ? p.procs || [] : []); setServers(d.ok ? (d.servers || []).filter(s => s.running) : []); }, []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  const titleOf = (r) => (chats.find(c => c.key === (r.sessionPath || r.chatKey)) || {}).title || r.prompt || 'Chat';
  const others = (procs || []).filter(p => p.kind !== 'studio');
  return (
    <>
      <div className="pop-h">Running now</div>
      {runs.length === 0 && servers.length === 0 && <div className="pal-empty" style={{ padding: 16 }}>Nothing is running.</div>}
      {runs.map(r => (
        <div key={r.runId} className="runrow">
          <I i={LoaderCircle} s={14} className="spin accent-t" />
          <div className="runrow-main"><b>{titleOf(r)}</b><span className="muted small">zot is working · <Since from={r.started} /></span></div>
          <button className="btn sm" onClick={() => onOpen(r.sessionPath || r.chatKey)}>Open</button>
          <button className="ibtn sm danger" title="Stop" onClick={async () => { const x = await api('run:stop', { runId: r.runId }); toast(x.ok ? 'Stopped' : 'Could not stop it'); }}><I i={Square} s={11} fill="currentColor" /></button>
        </div>
      ))}
      {servers.map(s => (
        <div key={s.id} className="runrow">
          <span className="devdot on" />
          <div className="runrow-main"><b>{s.label ? `Dev server: ${s.label}` : 'Dev server'}</b><span className="muted small mono" title={s.cwd || ''}>{s.url || `port ${s.port}`}{s.label ? '' : s.cwd ? ` · ${s.cwd}` : ''}</span></div>
          <button className="ibtn sm danger" title={s.label ? `Stop the dev server of ${s.label}` : 'Stop the dev server'} onClick={async () => { await api('dev:stop', { id: s.id }); load(); toast('Dev server stopped'); }}><I i={Square} s={11} fill="currentColor" /></button>
        </div>
      ))}
      {others.length > 0 && <><div className="pop-sep" /><div className="pop-h">Other zot windows on this computer</div></>}
      {others.slice(0, 8).map(p => (
        <div key={p.pid} className="runrow">
          <I i={Terminal} s={14} className="muted" />
          <div className="runrow-main"><b>{p.kind === 'tui' ? 'zot in a terminal' : `zot (${p.kind})`}</b><span className="muted small">process {p.pid}</span></div>
          <button className="ibtn sm danger" title="End this process" onClick={async () => { const x = await api('procs:kill', { pid: p.pid }); toast(x.ok ? 'Process ended' : x.error || 'Could not end it'); load(); }}><I i={Square} s={11} fill="currentColor" /></button>
        </div>
      ))}
    </>
  );
}
