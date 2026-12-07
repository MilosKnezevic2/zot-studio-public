import React, { useState } from 'react';
import { Settings as SettingsIcon, Sun, Moon, FolderOpen, Check } from 'lucide-react';
import { ModelPicker } from './ChatView.jsx';
import { toast } from './ui.jsx';

export default function Settings({ info, settings, models, onChange }) {
  const [zotPath, setZotPath] = useState(settings.zotPath || 'zot');
  const cfg = (info && info.config) || {};
  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h2><SettingsIcon size={18} /> Settings</h2>
          <p className="muted">Studio preferences. zot's own configuration lives in <code>{info ? info.home : ''}\config.json</code>.</p>
        </div>
      </div>

      <section className="card form">
        <div className="field">
          <label>Theme</label>
          <div className="seg big">
            <button className={settings.theme !== 'light' ? 'on' : ''} onClick={() => onChange({ theme: 'dark' })}><Moon size={14} /> Dark</button>
            <button className={settings.theme === 'light' ? 'on' : ''} onClick={() => onChange({ theme: 'light' })}><Sun size={14} /> Light</button>
          </div>
        </div>

        <div className="field">
          <label>Default model for new chats</label>
          <div className="row">
            <ModelPicker models={models} provider={settings.provider || cfg.provider} model={settings.model || cfg.model} placement="bottom"
              onPick={(provider, model) => onChange({ provider, model })} />
            {(settings.model) && <button className="link-btn" onClick={() => onChange({ provider: '', model: '' })}>Use zot default ({cfg.model})</button>}
          </div>
        </div>

        <div className="field">
          <label>Default folder for new chats</label>
          <div className="row">
            <input className="input mono" value={settings.defaultCwd || ''} placeholder={info ? info.defaultCwd : ''} readOnly />
            <button className="btn" onClick={async () => { const p = await window.zot.pickFolder(settings.defaultCwd); if (p) onChange({ defaultCwd: p }); }}><FolderOpen size={14} /> Choose</button>
          </div>
        </div>

        <div className="field">
          <label>zot executable</label>
          <div className="row">
            <input className="input mono" value={zotPath} onChange={e => setZotPath(e.target.value)} />
            <button className="btn" onClick={() => { onChange({ zotPath: zotPath.trim() || 'zot' }); toast('Saved. New runs use this executable.'); }}><Check size={14} /> Save</button>
          </div>
          <div className="hint">Detected: <span className="mono">{info ? info.version : '…'}</span></div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">How Studio talks to zot</div>
        <div className="prose">
          <p>Each message you send starts <code>zot --json --session &lt;file&gt;</code> in the chat's folder. zot streams events back and writes the same session files the terminal UI uses. That means:</p>
          <ul>
            <li>every Studio chat shows up in <code>/sessions</code> and <code>zot -r</code> in the terminal, and the other way round;</li>
            <li>“Open in terminal” resumes the exact conversation in Windows Terminal;</li>
            <li>swarm agents, extensions, skills, MCP servers and AGENTS.md all work as usual.</li>
          </ul>
          <p>Tools run without confirmation prompts (zot's default “yolo” mode). Use the terminal with <code>--no-yolo</code> when you want to approve every call.</p>
        </div>
      </section>
    </div>
  );
}
