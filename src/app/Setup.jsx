// The screen that helps install or find zot when Studio cannot find it.
import { useState } from 'react';
import { TriangleAlert, Download, FolderOpen, RefreshCw, LoaderCircle } from 'lucide-react';
import { I } from '../ui/ui.jsx';
import { api } from './api.js';

export default function Setup({ info, onRecheck, onPicked, onClose }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const act = async (name, fn) => { if (busy) return; setBusy(name); setErr(''); const r = await fn(); setBusy(''); if (r && !r.ok && !r.cancelled) setErr(r.error || 'That did not work.'); return r; };
  return (
    <div className="onb">
      <div className="onb-card">
        <h1>{info.zotFound ? 'zot is ready' : 'One thing to set up: zot'}</h1>
        <p>Zot Studio is the window. <b>zot</b> is the coding agent that does the work behind it. {info.zotFound ? `Studio found zot ${info.zotVersion} at ${info.zotPath}.` : 'It is a small free program that Studio could not find on this computer.'}</p>
        {!info.zotFound && (
          <div className="onb-steps">
            <button className="opt" disabled={!!busy} onClick={() => act('install', () => api('app:installZot', {}))}><I i={Download} s={16} /><span className="opt-main"><b>Install zot for me</b><span>Opens a terminal that runs the official installer from zot.sh. When it says it is done, press Check again.</span></span></button>
            <button className="opt" disabled={!!busy} onClick={async () => { const r = await act('pick', () => api('app:pickZot', {})); if (r && r.ok) onPicked(); }}><I i={FolderOpen} s={16} /><span className="opt-main"><b>I already have zot</b><span>Show Studio where zot.exe is.</span></span></button>
          </div>
        )}
        {err && <div className="inline-err"><I i={TriangleAlert} s={13} /> {err}</div>}
        <div className="row-gap">
          <button className="btn primary" disabled={!!busy} onClick={() => act('check', async () => { await onRecheck(); return { ok: true }; })}>{busy === 'check' ? <I i={LoaderCircle} s={14} className="spin" /> : <I i={RefreshCw} s={14} />} Check again</button>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
