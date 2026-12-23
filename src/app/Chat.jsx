// The conversation: thread, live work summary, composer, model picker, new-chat screen.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight, CircleCheck, LoaderCircle, FileText, Search, FilePen, Terminal, MonitorSmartphone, Bot, Copy, Paperclip,
  ArrowUp, Square, ChevronDown, Check, Globe, Sparkles, Code2, SearchCheck, FolderSearch, Inbox, GitBranch, Brain, Gauge,
  CornerDownRight, FolderPlus, X, Zap, Layers, Wrench, TriangleAlert, CircleAlert, ArrowDown, FileDiff, Image as ImageIcon, RefreshCw, KeyRound, Pencil,
  Pause, Play, BookText, ShieldCheck, ListChecks, Radar,
} from 'lucide-react';
import { I, DiffStat, notify, openUrl, copyText, store, useTicker, Pop, ZMark, ZLight, justStarted } from '../ui/ui.jsx';
import { renderMarkdown } from '../lib/markdown.js';
import { clockTime, fullTime, duration, money, compact } from '../lib/format.js';
import { api, on, localPathOf } from './api.js';
import { EFFORT_INFO, effortsFor, groupModels, findModel, modelName, ctxLabel, groupClass } from './models.js';

const MAX_FILES = 12;
let seedUsed = 0; // the last pushed-in text that a composer has taken
// A brand-new chat is keyed 'new:<id>' until its first answer ends; then it becomes its session file. What was typed
// (and attached) in the meantime must move with it, also when the person has already switched to another chat and the
// composer of the new chat is not on screen. A draft that already exists under the final key is never overwritten.
// new:<id> -> session file, for a composer that writes in the same instant in which its chat got its real identity.
const rekeyed = new Map();
const realDraftKey = (dk) => rekeyed.get(dk) || dk;
// Drafts are saved twice: in localStorage (instant for this window) and in the main process (drafts.json, on disk within
// about 300 ms; localStorage reaches the disk only seconds later, so a crash or a kill could lose what was just typed).
// On start drafts.json wins; drafts that only exist in localStorage (from before drafts.json) are copied over once.
const draftSet = (k, v) => { store.set(k, v); api('drafts:set', { key: k, value: v }); };
const draftDel = (k) => { store.del(k); api('drafts:del', { key: k }); };
const isDraftKey = (k) => /^zs\.(draft|atts)\./.test(k);
const draftsReady = (async () => {
  const r = await api('drafts:get', {});
  if (!r || !r.ok || !r.drafts) return false;
  for (const [k, v] of Object.entries(r.drafts)) if (isDraftKey(k)) store.set(k, v);
  try {
    const local = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && isDraftKey(k) && !(k in r.drafts)) local.push(k); }
    for (const k of local) {
      // drafts.json exists and has no such draft: it was sent or cleared (localStorage just had not caught up).
      if (r.exists) store.del(k);
      // No drafts.json yet (first start with this version): the drafts from before move over.
      else { const v = store.get(k, null); if (v != null && v !== '') api('drafts:set', { key: k, value: v }); }
    }
  } catch { /* storage blocked */ }
  return true;
})();
function moveDraft(from, to) {
  if (typeof from !== 'string' || !from.startsWith('new:') || typeof to !== 'string' || !to || from === to) return;
  rekeyed.set(from, to);
  for (const pre of ['zs.draft.', 'zs.atts.']) {
    const v = store.get(pre + from, null);
    if (v == null) continue;
    const there = store.get(pre + to, null);
    if (there == null || there === '' || (Array.isArray(there) && !there.length)) draftSet(pre + to, v);
    draftDel(pre + from);
  }
}
try { on('run:exit', (p) => { if (p && p.sessionPath) moveDraft(p.chatKey, p.sessionPath); }); } catch { /* no bridge (mockup) */ }
// The newest part of zot's thinking, starting at a whole word (a plain cut at 320 characters started mid-word).
const liveTail = (s) => {
  const t = String(s || '').replace(/\n{3,}/g, '\n\n').trimEnd();
  if (t.length <= 900) return t.trimStart();
  const cut = t.slice(-900);
  const at = cut.search(/\s/);
  return '…' + (at >= 0 && at < 40 ? cut.slice(at + 1) : cut).trimStart();
};
const ATTACH_RE = /\n*\[Attached files\. Open each one with the read tool before answering\]\n((?:- .*\n?)*)\s*$/;
// Studio appends a situational awareness block to every message it sends. It is cut out of what the person sees,
// copies or sends again; the attachment block (if any) after it is kept. A missing closing tag is tolerated.
const CTX_RE = /\n*<studio-context\b[^>]*>([\s\S]*?)(?:<\/studio-context>|(?=\n*\[Attached files\. Open each one with the read tool before answering\]\n)|$)\s*/;
export function splitStudioContext(text) {
  const t = String(text == null ? '' : text);
  const m = CTX_RE.exec(t);
  if (!m) return { text: t, context: '' };
  const before = t.slice(0, m.index);
  const after = t.slice(m.index + m[0].length);
  return { text: after ? before + '\n\n' + after : before, context: m[1].replace(/^\n+|\s+$/g, '') };
}
export const stripStudioContext = (text) => splitStudioContext(text).text;
const fileUrl = (p) => 'file:///' + String(p).replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
const isPic = (p) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(p);
const baseName = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';

export function Since({ from }) {
  useTicker(1000);
  return <>{duration(Math.max(0, Date.now() - (from || Date.now())))}</>;
}

/* ------------------------------------------------------------------ prose */
// An answer is text from outside. Scripts are already removed by the markdown step; this second pass removes what
// could still change or imitate the app itself: style sheets, the app's own class names (a <div class="scrim"> would
// cover the whole window), forms and fields, embedded pages, and pictures that are fetched from somewhere
// (a picture on a network share makes Windows send the person's sign-in to that computer).
const DROP_TAGS = 'style,link,meta,base,title,iframe,frame,frameset,object,embed,applet,svg,math,canvas,video,audio,source,track,form,input:not([type=checkbox]),textarea,select,option,optgroup,button:not([data-copy]),dialog,template,slot,noscript,marquee,portal';
const OWN_CLASS = /^(hljs(-[\w-]+)?|language-[\w+#.-]+|codeblock|codeblock-head|copy-btn|[\w]+_)$/;
export function cleanAnswerHtml(html) {
  if (!html || html.indexOf('<') < 0) return html || '';
  let tpl;
  try { tpl = document.createElement('template'); tpl.innerHTML = html; } catch { return ''; }
  const root = tpl.content;
  for (const el of root.querySelectorAll(DROP_TAGS)) el.remove();
  for (const img of root.querySelectorAll('img, picture, image')) {
    const src = img.getAttribute('src') || '';
    if (img.tagName === 'IMG' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) { img.removeAttribute('srcset'); continue; }
    const note = document.createElement('span');
    note.className = 'prose-img';
    const alt = (img.getAttribute('alt') || '').trim().slice(0, 120);
    note.textContent = `[picture${alt ? ': ' + alt : ''}${/^https?:\/\//i.test(src) ? ' ' + src.slice(0, 200) : ''}]`;
    img.replaceWith(note);
  }
  for (const el of root.querySelectorAll('*')) {
    for (const at of [...el.attributes]) {
      const n = at.name.toLowerCase();
      if (n === 'class') {
        if (el.classList.contains('prose-img')) continue;
        const keep = [...el.classList].filter(c => OWN_CLASS.test(c));
        if (keep.length) el.setAttribute('class', keep.join(' ')); else el.removeAttribute('class');
      } else if (n === 'style' || n === 'id' || n === 'name' || n === 'slot' || n === 'part' || n === 'contenteditable' || n === 'draggable' || n === 'tabindex' || n === 'autofocus' || n === 'background' || n === 'srcset' || n === 'ping' || n === 'download' || n.startsWith('on') || n.startsWith('aria-') || n === 'role' || n === 'hidden' || n === 'popover' || n === 'is') el.removeAttribute(at.name);
      else if ((n === 'href' || n === 'src' || n === 'action' || n === 'formaction' || n === 'xlink:href' || n === 'poster' || n === 'cite' || n === 'data') && el.tagName !== 'IMG') {
        // Only web links stay links. Everything else (javascript:, file:, data:, custom schemes) becomes plain text.
        if (!(n === 'href' && el.tagName === 'A' && /^(https?:\/\/|mailto:|#)/i.test(at.value.trim()))) el.removeAttribute(at.name);
      }
    }
    if (el.tagName === 'INPUT') { el.setAttribute('disabled', ''); el.removeAttribute('value'); }
    if (el.tagName === 'A') { el.removeAttribute('target'); el.setAttribute('rel', 'noreferrer noopener'); if (el.hasAttribute('href') && !el.getAttribute('title')) el.setAttribute('title', el.getAttribute('href').slice(0, 300)); }
  }
  return tpl.innerHTML;
}
export const Prose = memo(function Prose({ text, live }) {
  const html = useMemo(() => cleanAnswerHtml(renderMarkdown(text || '')), [text]);
  // Links never navigate the app window: web links open in the person's browser, everything else does nothing.
  const onLink = (e) => {
    const t = e.target;
    const a = t && t.closest && t.closest('a');
    if (!a) return false;
    e.preventDefault();
    const href = (a.getAttribute('href') || '').trim();
    if (e.type === 'dragstart') return true;
    if (/^https?:\/\//i.test(href)) openUrl(href);
    return true;
  };
  const onClick = (e) => {
    const t = e.target;
    const btn = t.closest && t.closest('[data-copy]');
    if (btn) { const code = btn.closest('.codeblock') && btn.closest('.codeblock').querySelector('code'); if (code) copyText(code.textContent, 'Code copied'); return; }
    onLink(e);
  };
  return <div className={`prose ${live ? 'live' : ''}`} onClick={onClick} onAuxClick={onLink} onDragStart={onLink} onSubmit={(e) => e.preventDefault()} dangerouslySetInnerHTML={{ __html: html }} />;
});

/* ------------------------------------------------------------ turn model */
export function buildTurns(messages) {
  const results = {};
  for (const m of messages) for (const b of m.blocks || []) if (b.type === 'tool_result') results[b.callId] = b;
  const turns = [];
  let cur = null;
  for (const m of messages) {
    const blocks = m.blocks || [];
    const onlyResults = blocks.length > 0 && blocks.every(b => b.type === 'tool_result');
    if (m.role === 'user' && !onlyResults) { cur = null; turns.push({ kind: 'user', msg: m }); continue; }
    if (m.role === 'compaction') { cur = null; turns.push({ kind: 'compaction', text: blocks.map(b => b.text || '').join('\n') }); continue; }
    if (!cur) { cur = { kind: 'assistant', items: [], time: m.time, interrupted: false }; turns.push(cur); }
    if (m.interrupted) cur.interrupted = true;
    if (m.time) cur.time = m.time;
    for (const b of blocks) {
      if (b.type === 'text' && b.text && b.text.trim()) cur.items.push({ t: 'text', text: b.text });
      else if (b.type === 'reasoning' && b.text) cur.items.push({ t: 'reasoning', text: b.text });
      else if (b.type === 'tool_call') cur.items.push({ t: 'tool', call: b, result: results[b.id] || null });
      else if (b.type === 'image' && b.src) cur.items.push({ t: 'image', src: b.src });
    }
  }
  return turns;
}

function describe(call) {
  const a = call.args && typeof call.args === 'object' ? call.args : {};
  const n = call.name || 'tool';
  const first = (v) => String(v == null ? '' : v).split('\n')[0];
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  if (mcp) return { icon: Layers, label: mcp[1], detail: mcp[2], cat: 'tool' };
  switch (n) {
    case 'read': return { icon: FileText, label: 'Read', detail: first(a.path), cat: 'read', file: a.path };
    case 'write': return { icon: FilePen, label: 'Wrote', detail: first(a.path), cat: 'edit', file: a.path };
    case 'edit': return { icon: FilePen, label: 'Edited', detail: first(a.path), cat: 'edit', file: a.path };
    case 'bash': case 'powershell': return { icon: Terminal, label: 'Ran', detail: first(a.command), cat: 'run' };
    case 'glob': return { icon: FolderSearch, label: 'Looked for files', detail: first(a.pattern), cat: 'search' };
    case 'grep': return { icon: Search, label: 'Searched', detail: first(a.pattern), cat: 'search' };
    case 'web_fetch': case 'fetch': return { icon: Globe, label: 'Opened', detail: first(a.url), cat: 'web' };
    case 'skill': return { icon: Layers, label: 'Used skill', detail: first(a.name), cat: 'tool' };
    case 'codemode': return { icon: Code2, label: 'Ran a script', detail: '', cat: 'run' };
    default:
      if (/swarm/.test(n)) return { icon: Bot, label: n === 'swarm_spawn' ? 'Started an agent' : 'Agent', detail: first(a.task || a.message || a.agent_id), cat: 'agent' };
      return { icon: Wrench, label: n, detail: first(Object.values(a).find(v => typeof v === 'string')), cat: 'tool' };
  }
}
// A step that zot is still writing: its arguments arrive as unfinished JSON text. Show the same words as a finished
// step ("Wrote index.html", "Ran npm test"), read from that text, instead of raw JSON with doubled backslashes.
function livePreview(t) {
  const raw = String((t && t.args) || '');
  let a = null;
  try { a = JSON.parse(raw); } catch { /* still arriving */ }
  if (!a || typeof a !== 'object') {
    a = {};
    for (const k of ['path', 'command', 'pattern', 'url', 'name', 'task']) {
      const m = new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)').exec(raw);
      if (m) { try { a[k] = JSON.parse('"' + m[1].replace(/\\$/, '') + '"'); } catch { a[k] = m[1]; } }
    }
  }
  const d = describe({ name: (t && t.name) || 'tool', args: a });
  const detail = d.file ? baseName(d.file) : d.detail || '';
  return { label: d.label, detail: detail.slice(0, 300), title: d.file || d.detail || '' };
}
function editStat(call) {
  const a = call.args || {};
  if (call.name === 'write' && typeof a.content === 'string') return [a.content.split('\n').length, 0];
  if (call.name !== 'edit') return null;
  const edits = Array.isArray(a.edits) ? a.edits : [{ oldText: a.oldText ?? a.old_text, newText: a.newText ?? a.new_text }];
  let add = 0, del = 0;
  for (const e of edits) { const o = String((e && (e.oldText ?? e.old_text)) || ''), nw = String((e && (e.newText ?? e.new_text)) || ''); del += o ? o.split('\n').length : 0; add += nw ? nw.split('\n').length : 0; }
  return [add, del];
}
function summarise(tools) {
  const c = { read: 0, edit: 0, run: 0, search: 0, web: 0, agent: 0, tool: 0 };
  const files = new Set();
  for (const t of tools) { const d = describe(t.call); c[d.cat]++; if (d.cat === 'edit' && d.file) files.add(d.file); }
  const parts = [];
  if (files.size) parts.push(`changed ${files.size} file${files.size === 1 ? '' : 's'}`);
  if (c.read) parts.push(`read ${c.read} file${c.read === 1 ? '' : 's'}`);
  if (c.run) parts.push(`ran ${c.run} command${c.run === 1 ? '' : 's'}`);
  if (c.search) parts.push(`${c.search} search${c.search === 1 ? '' : 'es'}`);
  if (c.web) parts.push(`opened ${c.web} page${c.web === 1 ? '' : 's'}`);
  if (c.agent) parts.push(`${c.agent} agent step${c.agent === 1 ? '' : 's'}`);
  if (c.tool) parts.push(`${c.tool} other tool${c.tool === 1 ? '' : 's'}`);
  const errs = tools.filter(t => t.result && t.result.isError).length;
  return { text: parts.length ? parts.join(' · ') : 'Thought about it', errs };
}

function lineDiff(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  if (A.length * B.length > 160000) return [...A.map(l => ({ t: '-', l })), ...B.map(l => ({ t: '+', l }))];
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push({ t: ' ', l: A[i] }); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', l: A[i++] }); else out.push({ t: '+', l: B[j++] }); }
  while (i < n) out.push({ t: '-', l: A[i++] });
  while (j < m) out.push({ t: '+', l: B[j++] });
  return out;
}
function MiniDiff({ oldText, newText }) {
  const rows = useMemo(() => lineDiff(String(oldText || ''), String(newText || '')).slice(0, 600), [oldText, newText]);
  return (
    <div className="step-diff"><div className="diff">
      {rows.map((r, i) => <div key={i} className={`dl ${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}`}><span className="sg">{r.t === ' ' ? '' : r.t === '-' ? '−' : '+'}</span><span className="dc">{r.l || ' '}</span></div>)}
    </div></div>
  );
}

function StepBody({ item, progress, onImage }) {
  const { call, result } = item;
  const a = call.args && typeof call.args === 'object' ? call.args : {};
  const clipS = (s, n = 20000) => (String(s).length > n ? String(s).slice(0, n) + `\n… ${String(s).length - n} more characters` : String(s));
  let input = null;
  if ((call.name === 'bash' || call.name === 'powershell') && a.command) input = <pre className="pre">{clipS(a.command, 6000)}</pre>;
  else if (call.name === 'edit') {
    const edits = Array.isArray(a.edits) ? a.edits : [{ oldText: a.oldText ?? a.old_text, newText: a.newText ?? a.new_text }];
    input = <>{edits.slice(0, 12).map((e, i) => <MiniDiff key={i} oldText={e && (e.oldText ?? e.old_text)} newText={e && (e.newText ?? e.new_text)} />)}{edits.length > 12 && <span className="muted small">{edits.length - 12} more edits</span>}</>;
  } else if (call.name === 'write' && typeof a.content === 'string') input = <pre className="pre nowrap">{clipS(a.content)}</pre>;
  else if (Object.keys(a).length) input = <pre className="pre">{clipS(JSON.stringify(a, null, 2), 8000)}</pre>;
  return (
    <div className="step-body">
      {input}
      {!result && progress && <><span className="step-l2">Live output</span><pre className="pre">{String(progress).slice(-6000)}</pre></>}
      {result && result.text && <><span className="step-l2">{result.isError ? 'Problem' : 'Result'}</span><pre className={`pre ${result.isError ? 'err' : ''}`}>{clipS(result.text)}</pre></>}
      {result && (result.images || []).map((img, i) => (img.src ? <img key={i} className="step-img" src={img.src} alt="Tool output" onClick={() => onImage(img.src)} /> : null))}
    </div>
  );
}

const Step = memo(function Step({ item, running, progress, onFile, onImage }) {
  const [open, setOpen] = useState(false);
  const d = describe(item.call);
  const stat = editStat(item.call);
  const err = item.result && item.result.isError;
  const live = running && !item.result;
  return (
    <>
      <button className={`step ${err ? 'err' : ''} ${live ? 'running' : ''}`} onClick={() => setOpen(o => !o)} title={d.detail}>
        <span className="step-ic">{live ? <ZMark s={13} still /> : <I i={err ? TriangleAlert : d.icon} s={13} />}</span>
        <span className="step-l">{d.label}</span>
        <span className="step-d">{d.file ? baseName(d.file) : d.detail}</span>
        {stat && <DiffStat add={stat[0]} del={stat[1]} />}
        {d.cat === 'edit' && d.file && onFile && <span className="mini" role="button" title="Show this file in Changes" onClick={(e) => { e.stopPropagation(); onFile(d.file); }}><I i={FileDiff} s={13} /></span>}
        <I i={ChevronRight} s={12} className={`tw ${open ? 'rot' : ''}`} />
      </button>
      {open && <StepBody item={item} progress={progress} onImage={onImage} />}
    </>
  );
});

const AssistantTurn = memo(function AssistantTurn({ turn, last, running, run, live, progress, onFile, onImage, onSub, modelLabel }) {
  const [openState, setOpen] = useState(null);
  const items = turn.items;
  let lastTool = -1;
  items.forEach((it, i) => { if (it.t === 'tool') lastTool = i; });
  const work = items.filter((it, i) => i <= lastTool || it.t === 'reasoning');
  const answer = items.filter((it, i) => i > lastTool && (it.t === 'text' || it.t === 'image'));
  const tools = items.filter(it => it.t === 'tool');
  const busy = last && running, held = !!(busy && run && run.paused), done = tools.filter(t => t.result), lastDone = done[done.length - 1];
  const sum = summarise(tools);
  const open = openState === null ? false : openState;
  const liveTool = busy && live && live.tools && live.tools.length ? live.tools[live.tools.length - 1] : null;
  const pendingTool = busy ? [...tools].reverse().find(t => !t.result) : null;
  let status = '';
  if (busy) {
    if (pendingTool) { const d = describe(pendingTool.call); status = `${d.label} ${d.file ? baseName(d.file) : d.detail}`.trim(); }
    else if (liveTool) status = `Preparing ${liveTool.name}`;
    else if (run && run.status === 'writing') status = 'Writing the answer';
    else status = 'Thinking';
  }
  const hasWork = work.length > 0 || busy;
  const text = answer.filter(a => a.t === 'text').map(a => a.text).join('\n\n');
  return (
    <div className="amsg" data-run={busy ? (held ? 'paused' : (run && run.status) || 'thinking') : undefined}>
      {hasWork && (
        <div className={`work ${open ? 'open' : ''} ${busy ? 'live' : ''}`}>
          <button className="work-h" onClick={() => setOpen(!open)}>
            <span className="work-ic">{busy ? <ZMark s={16} paused={held} beat={done.length} bad={!!(lastDone && lastDone.result.isError)} /> : sum.errs ? <I i={TriangleAlert} s={14} className="warn-t" /> : <I i={CircleCheck} s={14} className="ok" />}</span>
            <span className="work-sum">{busy ? <>{status}… · <Since from={run && run.startedAt} />{!held && <ZLight />}</> : `${sum.text}${sum.errs ? ` · ${sum.errs} step${sum.errs === 1 ? '' : 's'} had a problem` : ''}`}</span>
            <I i={ChevronRight} s={14} className="caret" />
          </button>
          {open && (
            <div className="steps">
              {work.map((it, i) => (
                it.t === 'tool' ? <Step key={it.call.id || i} item={it} running={busy} progress={progress[it.call.id]} onFile={onFile} onImage={onImage} />
                  : it.t === 'reasoning' ? <div key={i} className="step note"><span className="step-ic"><I i={Brain} s={13} /></span><span>{it.text.length > 1200 ? it.text.slice(0, 1200) + '…' : it.text}</span></div>
                    : it.t === 'text' ? <div key={i} className="step note"><span className="step-ic"><I i={Sparkles} s={13} /></span><span>{it.text.length > 1600 ? it.text.slice(0, 1600) + '…' : it.text}</span></div>
                      : it.t === 'image' ? <img key={i} className="step-img" src={it.src} alt="" onClick={() => onImage(it.src)} /> : null
              ))}
              {busy && live && live.tools && live.tools.map(t => { const d = livePreview(t); return <div key={'lt' + t.id} className="step running" title={d.title}><span className="step-ic"><ZMark s={13} still /></span><span className="step-l">{d.label}</span><span className="step-d">{d.detail}</span></div>; })}
            </div>
          )}
        </div>
      )}
      {busy && live && live.reasoning && !live.text && <div className="think-txt">{liveTail(live.reasoning)}</div>}
      {answer.map((a, i) => (a.t === 'text' ? <Prose key={i} text={a.text} /> : <img key={i} className="step-img" src={a.src} alt="" onClick={() => onImage(a.src)} />))}
      {busy && live && live.text && <Prose text={live.text} live />}
      {turn.interrupted && !busy && <div className="note-card"><I i={TriangleAlert} s={14} className="warn-t" /> This answer was cut off before zot finished.</div>}
      {!busy && (text || tools.length > 0) && (
        <div className="amsg-foot">
          <span title={fullTime(turn.time)}>{clockTime(turn.time)}{modelLabel ? ` · ${modelLabel}` : ''}</span>
          {text && <button className="mini" title="Copy the answer" onClick={() => copyText(text, 'Answer copied')}><I i={Copy} s={13} /></button>}
          {last && onSub && <button className="mini" title="New sub-chat that starts with this conversation" onClick={onSub}><I i={CornerDownRight} s={13} /></button>}
        </div>
      )}
    </div>
  );
});

const UserTurn = memo(function UserTurn({ msg, onImage, onEdit }) {
  const [more, setMore] = useState(false);
  const [ctxOpen, setCtxOpen] = useState(false);
  let text = (msg.blocks || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
  const m = ATTACH_RE.exec(text);
  const files = m ? m[1].split('\n').map(l => l.replace(/^- /, '').trim()).filter(Boolean) : (msg.attachments || []).map(a => a.file);
  if (m) text = text.slice(0, m.index);
  const sc = splitStudioContext(text);
  text = sc.text.replace(/\s+$/, '');
  const ctx = sc.context;
  // Only pictures on a local drive are shown. A path on another computer (\\server\share) is listed by name only:
  // loading it would make Windows sign in to that computer.
  const localPic = (f) => isPic(f) && /^[A-Za-z]:[\\/]/.test(f);
  const pics = (msg.blocks || []).filter(b => b.type === 'image' && typeof b.src === 'string' && b.src.startsWith('data:image/')).map(b => b.src).concat(files.filter(localPic).map(fileUrl));
  const others = files.filter(f => !localPic(f));
  const long = text.length > 1800;
  // A folded bubble shows only its start: the rest is not put on the page until "Show all" (a chat of 160 messages of
  // 100 000 characters each would otherwise put 16 MB of text on the page and freeze the window for seconds).
  const shown = long && !more ? text.slice(0, 2400) : text;
  return (
    <div className={`umsg ${msg.pending ? 'pending' : ''} ${msg.failed ? 'failed' : ''}`}>
      <div className="umsg-col">
        <div className={`ububble ${long && !more ? 'clamp' : ''}`}>
          {pics.length > 0 && <div className="u-pics">{pics.map((s, i) => <img key={i} className="u-pic" src={s} alt="Attached" onClick={() => onImage(s)} onError={(e) => { e.currentTarget.style.display = 'none'; }} />)}</div>}
          {others.length > 0 && <div className="u-atts">{others.map((f, i) => <span key={i} className="u-att" title={f}><I i={Paperclip} s={12} /> {baseName(f)}</span>)}</div>}
          {shown}
        </div>
        {long && <button className="link" onClick={() => setMore(v => !v)}>{more ? 'Show less' : 'Show all'}</button>}
        {msg.pending && <span className="umsg-note"><I i={LoaderCircle} s={11} className="spin" /> sending</span>}
        {msg.failed && <span className="umsg-note bad"><I i={CircleAlert} s={12} /> not delivered <button className="link" onClick={() => onEdit(text)}><I i={Pencil} s={11} /> Edit and send again</button></span>}
        {ctx && <button className="uctx-btn" aria-expanded={ctxOpen} title="What Studio told zot about your projects and this computer along with this message" onClick={() => setCtxOpen(v => !v)}><I i={Radar} s={11} /> Studio context <I i={ctxOpen ? ChevronDown : ChevronRight} s={11} /></button>}
        {ctx && ctxOpen && <pre className="uctx-pre">{ctx}</pre>}
      </div>
    </div>
  );
});

function ErrorCard({ chat, onSettings, onRecheck, onDismiss, onRescue }) {
  const msg = String(chat.error || '');
  const auth = /\b(401|403|unauthori[sz]ed|not logged in|no credentials|api key|login|sign in|authentication|oauth|expired)\b/i.test(msg);
  const missing = chat.zotMissing || /zot was not found|ENOENT/i.test(msg);
  const lines = msg.split('\n');
  return (
    <div className="err-card" role="alert">
      <I i={CircleAlert} s={16} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <b>{missing ? 'zot is not installed or was moved' : auth ? 'zot could not sign in to the AI provider' : 'zot stopped with a problem'}</b>
        <pre>{lines.slice(0, 12).join('\n')}</pre>
        <div className="row-gap">
          {auth && <button className="btn sm primary" onClick={() => onSettings('accounts')}><I i={KeyRound} s={13} /> Open sign-in</button>}
          {missing && <button className="btn sm primary" onClick={onRecheck}><I i={RefreshCw} s={13} /> Set up zot</button>}
          {!missing && onRescue && <button className={`btn sm ${auth ? '' : 'primary'}`} onClick={(e) => onRescue(e.currentTarget)}><I i={Sparkles} s={13} /> Try another model</button>}
          <button className="btn sm" onClick={() => copyText(msg, 'Error copied')}><I i={Copy} s={13} /> Copy</button>
          <button className="btn sm ghost" onClick={onDismiss}>Dismiss</button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------- after the task */
// The project's own checks (lint, tests, build) and the AI tester, shown under the last answer.
const SEV_ORDER = ['critical', 'high', 'medium', 'low'];
function findingsOf(report) {
  const out = [];
  for (const l of String(report || '').split('\n')) {
    const m = /^\s*(?:[-*]\s*)?\[(critical|high|medium|low)\]\s*(.+)$/i.exec(l);
    if (m) out.push({ sev: m[1].toLowerCase(), text: m[2].trim() });
  }
  return out.sort((a, b) => SEV_ORDER.indexOf(a.sev) - SEV_ORDER.indexOf(b.sev));
}
export function AfterTask({ checks, review, hasChecks, onRunChecks, onRunReview, onStop, onAskFix }) {
  const [open, setOpen] = useState(null);
  const c = checks || {}, r = review || {};
  const cr = c.result, rr = r.result;
  const failed = cr && cr.results ? cr.results.filter(x => !x.ok && !x.skipped) : [];
  const finds = rr && rr.ok ? findingsOf(rr.report) : [];
  const v = rr && rr.verdict;
  return (
    <div className="qcard">
      {hasChecks && (
        <>
          <button className={`qrow ${open === 'c' ? 'open' : ''}`} onClick={() => setOpen(o => (o === 'c' ? null : 'c'))}>
            <span className={`q-ic ${cr && cr.passed ? 'ok-bg' : ''}`}><I i={ListChecks} s={15} /></span>
            <span className="q-main"><b>Project checks</b>
              <span>{c.running ? `Running ${c.current ? c.current : ''}… ${c.done || 0} of ${c.total || '?'}` : c.error ? c.error : cr ? (cr.stopped ? 'Stopped.' : `${cr.results.length - failed.length} of ${cr.results.length} passed`) : 'Lint, tests and build commands from Settings, This project.'}</span></span>
            {c.running ? <I i={LoaderCircle} s={14} className="spin accent-t" /> : cr && !cr.stopped && (failed.length ? <span className="pill bad">{failed.length} failed</span> : <span className="q-pass"><I i={Check} s={13} w={2.4} /> Pass</span>)}
          </button>
          {open === 'c' && (
            <div className="q-detail">
              {cr && cr.results.map((x, i) => (
                <div key={i} className="q-li" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <span><I i={x.skipped ? Square : x.ok ? Check : CircleAlert} s={13} className={x.ok ? 'ok' : x.skipped ? 'muted' : 'bad-t'} /> <b>{x.name}</b> <span className="mono muted">{x.cmd}</span>{x.ms ? <span className="muted"> · {duration(x.ms)}</span> : null}</span>
                  {!x.ok && !x.skipped && x.out && <pre className="pvx-tail">{x.out.split('\n').slice(-14).join('\n')}</pre>}
                </div>
              ))}
              <div className="row-gap">
                {c.running ? <button className="btn sm" onClick={() => onStop('checks')}><I i={Square} s={11} fill="currentColor" /> Stop</button> : <button className="btn sm" onClick={onRunChecks}><I i={RefreshCw} s={13} /> {cr ? 'Run again' : 'Run the checks'}</button>}
                {failed.length > 0 && <button className="btn sm primary" onClick={() => onAskFix(`These project checks failed after your last task. Fix the cause, then tell me what you changed.\n\n${failed.map(x => `### ${x.name}: ${x.cmd} (exit ${x.code})\n${x.out.split('\n').slice(-40).join('\n')}`).join('\n\n')}`)}><I i={Sparkles} s={13} /> Ask zot to fix</button>}
              </div>
            </div>
          )}
        </>
      )}
      <button className={`qrow ${open === 'r' ? 'open' : ''}`} onClick={() => { setOpen(o => (o === 'r' ? null : 'r')); if (!rr && !r.running) onRunReview(); }}>
        <span className={`q-ic ${v && v.pass ? 'ok-bg' : ''}`}><I i={ShieldCheck} s={15} /></span>
        <span className="q-main"><b>AI tester</b>
          <span>{r.running ? `Testing… ${r.steps ? `${r.steps} step${r.steps === 1 ? '' : 's'}` : ''}${r.tool ? ` · ${r.tool}` : ''}` : rr ? (rr.ok ? (v ? `${v.critical} critical, ${v.high} high, ${v.medium} medium, ${v.low} low${rr.cost ? ` · ${money(rr.cost)}` : ''}` : 'Report ready.') : rr.error) : 'A second agent tests the project: what matters for it, responsive and SEO always. Click to run.'}</span></span>
        {r.running ? <I i={LoaderCircle} s={14} className="spin accent-t" /> : v && (v.pass ? <span className="q-pass"><I i={Check} s={13} w={2.4} /> Pass</span> : <span className="pill bad">{v.critical + v.high} serious</span>)}
      </button>
      {open === 'r' && (
        <div className="q-detail">
          {r.running && <div className="q-li muted">The tester only reads and runs checks. It does not change your project.</div>}
          {finds.slice(0, 12).map((f, i) => <div key={i} className="q-li"><I i={f.sev === 'critical' || f.sev === 'high' ? CircleAlert : TriangleAlert} s={13} className={f.sev === 'critical' || f.sev === 'high' ? 'bad-t' : 'warn-t'} /> <span className={`tsev s-${f.sev}`}>{f.sev}</span> {f.text}</div>)}
          {finds.length > 12 && <div className="q-li muted">and {finds.length - 12} more in the full report</div>}
          {rr && rr.ok && rr.report && <details className="tester-report"><summary>Full report</summary><Prose text={rr.report} /></details>}
          <div className="row-gap">
            {r.running ? <button className="btn sm" onClick={() => onStop('review')}><I i={Square} s={11} fill="currentColor" /> Stop</button> : <button className="btn sm" onClick={onRunReview}><I i={RefreshCw} s={13} /> {rr ? 'Test again' : 'Run the tester'}</button>}
            {rr && rr.ok && rr.report && <button className="btn sm" onClick={() => copyText(rr.report, 'Report copied')}><I i={Copy} s={13} /> Copy</button>}
            {finds.length > 0 && <button className="btn sm primary" onClick={() => onAskFix(`An independent tester checked the project after your last task. Fix these findings, most severe first, then tell me what you changed. Skip anything you think is wrong and say why.\n\n${finds.map(f => `- [${f.sev}] ${f.text}`).join('\n')}`)}><I i={Sparkles} s={13} /> Ask zot to fix</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ quality card */
export function QualityCard({ scan, seo, devOn, onOpenPreview, onRunSeo, onAskFix, onStartDev }) {
  const [open, setOpen] = useState(null);
  const res = scan && scan.result;
  const issues = res ? res.issues || [] : [];
  const errs = issues.filter(i => i.sev === 'error').length;
  const scanning = scan && scan.status === 'scanning';
  if (!devOn) {
    return (
      <div className="qcard"><div className="qrow" style={{ cursor: 'default' }}>
        <span className="q-ic"><I i={MonitorSmartphone} s={15} /></span>
        <span className="q-main"><b>Page checks are waiting</b><span>Start the dev server and Studio checks every page on every device size after each task.</span></span>
        <button className="btn sm" onClick={onStartDev}>Start dev server</button>
      </div></div>
    );
  }
  return (
    <div className="qcard">
      <button className={`qrow ${open === 'r' ? 'open' : ''}`} onClick={() => setOpen(o => (o === 'r' ? null : 'r'))}>
        <span className={`q-ic ${!scanning && res && !issues.length ? 'ok-bg' : ''}`}><I i={MonitorSmartphone} s={15} /></span>
        <span className="q-main"><b>Responsive</b>
          <span>{scanning ? `Checking every page… ${Math.round((scan.progress || 0) * 100)}%` : scan && scan.status === 'error' ? `Could not check: ${scan.error}` : res ? `${(res.pages || []).length} page${(res.pages || []).length === 1 ? '' : 's'} at ${(res.widths || []).length} sizes · ${issues.length ? `${errs} layout break${errs === 1 ? '' : 's'}, ${issues.length - errs} warning${issues.length - errs === 1 ? '' : 's'}` : 'no problems'}` : 'Not checked yet'}</span></span>
        {scanning ? <I i={LoaderCircle} s={14} className="spin accent-t" /> : res && (issues.length ? <span className={`pill ${errs ? 'bad' : 'warn'}`}>{issues.length} to fix</span> : <span className="q-pass"><I i={Check} s={13} w={2.4} /> Pass</span>)}
      </button>
      {open === 'r' && (
        <div className="q-detail">
          {issues.slice(0, 6).map(i => <div key={i.id} className="q-li"><I i={i.sev === 'error' ? CircleAlert : TriangleAlert} s={13} className={i.sev === 'error' ? 'bad-t' : 'warn-t'} /> <span className="mono">{i.path}</span> {i.label} {i.msg}</div>)}
          {issues.length > 6 && <div className="q-li muted">and {issues.length - 6} more</div>}
          {res && !issues.length && <div className="q-li"><I i={Check} s={13} className="ok" /> Every page fits on every saved device size.</div>}
          <div className="row-gap">
            <button className="btn sm" onClick={onOpenPreview}><I i={MonitorSmartphone} s={13} /> Open preview</button>
            {issues.length > 0 && <button className="btn sm primary" onClick={() => onAskFix(issues)}><I i={Sparkles} s={13} /> Ask zot to fix</button>}
          </div>
        </div>
      )}
      <button className={`qrow ${open === 's' ? 'open' : ''}`} onClick={() => { setOpen(o => (o === 's' ? null : 's')); if (!seo.result && !seo.loading) onRunSeo(); }}>
        <span className={`q-ic ${seo.result && seo.result.score >= 90 ? 'ok-bg' : ''}`}><I i={SearchCheck} s={15} /></span>
        <span className="q-main"><b>SEO basics</b><span>{seo.loading ? 'Reading every page…' : seo.error ? seo.error : seo.result ? `${seo.result.passed} of ${seo.result.total} checks passed on ${seo.result.pages.length} page${seo.result.pages.length === 1 ? '' : 's'}` : 'Titles, descriptions, headings, canonical, social tags, sitemap. Click to check.'}</span></span>
        {seo.loading ? <I i={LoaderCircle} s={14} className="spin accent-t" /> : seo.result && <span className="q-score" style={seo.result.score < 90 ? { color: 'var(--warn)' } : undefined}>{seo.result.score}</span>}
      </button>
      {open === 's' && seo.result && (
        <div className="q-detail">
          {[...seo.result.site.map(c => ({ ...c, path: 'site' })), ...seo.result.pages.flatMap(p => p.checks.map(c => ({ ...c, path: p.path })))].filter(c => !c.ok).slice(0, 12).map((c, i) => <div key={i} className="q-li"><I i={TriangleAlert} s={13} className="warn-t" /> <span className="mono">{c.path}</span> {c.label}{c.detail ? `: ${c.detail}` : ''}</div>)}
          {seo.result.passed === seo.result.total && <div className="q-li"><I i={Check} s={13} className="ok" /> All basic checks pass.</div>}
          <div className="row-gap">
            <button className="btn sm" onClick={onRunSeo}><I i={RefreshCw} s={13} /> Check again</button>
            {seo.result.passed < seo.result.total && <button className="btn sm primary" onClick={() => onAskFix(null, seo.result)}><I i={Sparkles} s={13} /> Ask zot to fix</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ thread */
export function Thread({ chat, models, onFile, onSub, onSettings, onRecheck, onDismissError, onEditResend, onLoadEarlier, onRescue, footer }) {
  const turns = useMemo(() => buildTurns(chat.messages || []), [chat.messages]);
  const scrollRef = useRef(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const [zoom, setZoom] = useState(null);
  const running = !!chat.run;
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    stick.current = near;
    setAway(!near);
  };
  useLayoutEffect(() => { const el = scrollRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; });
  useEffect(() => { stick.current = true; setAway(false); const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.key]);
  useEffect(() => { if (!zoom) return undefined; const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setZoom(null); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [zoom]);
  const lastIsAssistant = turns.length > 0 && turns[turns.length - 1].kind === 'assistant';
  const label = modelName(models, chat.provider, chat.model);
  return (
    <>
      <div className="scroll" ref={scrollRef} onScroll={onScroll}>
        <div className={`thread${running && chat.stopped ? ' stopping' : ''}${chat.error && !running ? ' failed' : ''}`}>
          {chat.loading && <div className="thread-top"><span className="thinking"><I i={LoaderCircle} s={14} className="spin" /> Opening the chat…</span></div>}
          {chat.hiddenBefore > 0 && <div className="thread-top"><button className="btn sm ghost" onClick={onLoadEarlier}>Show {chat.hiddenBefore} earlier message{chat.hiddenBefore === 1 ? '' : 's'}</button></div>}
          {turns.map((t, i) => {
            const last = i === turns.length - 1;
            if (t.kind === 'user') return <UserTurn key={`${chat.cid || chat.key}:${i}`} msg={t.msg} onImage={setZoom} onEdit={onEditResend} />;
            if (t.kind === 'compaction') return <div key={`${chat.cid || chat.key}:${i}`} className="note-card" style={{ marginBottom: 24 }}><I i={Layers} s={14} /> Earlier conversation was summarised to save room.</div>;
            return <AssistantTurn key={`${chat.cid || chat.key}:${i}`} turn={t} last={last} running={running} run={chat.run} live={last ? chat.live : null} progress={chat.progress || {}} onFile={onFile} onImage={setZoom} onSub={onSub} modelLabel={last ? label : ''} />;
          })}
          {running && !lastIsAssistant && (
            <div className={`amsg${justStarted(chat.run.startedAt) ? ' fresh' : ''}`} data-run={chat.run.paused ? 'paused' : chat.run.status || 'thinking'}>
              <span className="thinking"><ZMark paused={!!chat.run.paused} /> <span className="work-sum">{chat.run.status === 'writing' ? 'Writing' : 'Thinking'}… · <Since from={chat.run.startedAt} />{!chat.run.paused && <ZLight />}</span></span>
              {chat.live && chat.live.reasoning && !chat.live.text && <div className="think-txt">{liveTail(chat.live.reasoning)}</div>}
              {/* the first steps of a new answer, while zot is still writing them */}
              {chat.live && chat.live.tools && chat.live.tools.length > 0 && (
                <div className="work live open"><div className="steps">
                  {chat.live.tools.map(t => { const d = livePreview(t); return <div key={'lt' + t.id} className="step running" title={d.title}><span className="step-ic"><ZMark s={13} still /></span><span className="step-l">{d.label}</span><span className="step-d">{d.detail}</span></div>; })}
                </div></div>
              )}
              {chat.live && chat.live.text && <Prose text={chat.live.text} live />}
            </div>
          )}
          {chat.error && !running && <div style={{ marginBottom: 20 }}><ErrorCard chat={chat} onSettings={onSettings} onRecheck={onRecheck} onDismiss={onDismissError} onRescue={onRescue} /></div>}
          {!running && footer}
        </div>
      </div>
      {away && <button className="jump" onClick={() => { const el = scrollRef.current; if (el) { el.scrollTop = el.scrollHeight; stick.current = true; setAway(false); } }}><I i={ArrowDown} s={13} /> {running ? 'Follow zot' : 'Latest'}</button>}
      {zoom && <div className="lightbox" onClick={() => setZoom(null)}><img src={zoom} alt="" /></div>}
    </>
  );
}

/* ------------------------------------------------------------ usage panel */
// When a limit resets, in words: "in 3 h 20 min", "Thu 23:00".
function resetText(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const ms = t - Date.now();
  if (ms <= 0) return 'resets now';
  const min = Math.round(ms / 60000);
  if (min < 60) return `resets in ${min} min`;
  if (min < 24 * 60) return `resets in ${Math.floor(min / 60)} h ${min % 60} min`;
  return 'resets ' + new Date(t).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}
const LIMIT_PROVIDER = { anthropic: 'anthropic', 'openai-codex': 'openai-codex', openai: 'openai-codex' };
function UsageButton({ pct, used, ctxWindow, usage, provider }) {
  const [anchor, setAnchor] = useState(null);
  const [lim, setLim] = useState({ loading: false, data: null, error: '' });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async (refresh) => {
    setLim(s => ({ ...s, loading: true, error: '' }));
    const r = await api('cfg:limits', refresh ? { refresh: true } : {});
    if (!alive.current) return;
    setLim({ loading: false, data: r && r.ok ? r : null, error: r && r.ok ? '' : (r && r.error) || 'The limits could not be read.' });
  }, []);
  const open = (e) => { if (anchor) { setAnchor(null); return; } setAnchor(e.currentTarget); load(false); };
  const mine = LIMIT_PROVIDER[provider] || '';
  const accounts = lim.data ? [...lim.data.accounts].sort((a, b) => (b.provider === mine) - (a.provider === mine)) : [];
  const cost = usage && usage.cost ? usage.cost : 0;
  return (
    <>
      <button type="button" className={`ctx ctx-btn ${anchor ? 'on' : ''}`} onClick={open} aria-label="Usage and limits" title="Usage and limits">
        <I i={Gauge} s={13} /> {pct !== null ? `${pct}%` : 'Usage'}
      </button>
      {anchor && (
        <Pop anchor={anchor} onClose={() => setAnchor(null)} place="top" align="end" width={330} className="usage-pop">
          <div className="up-sec">
            <div className="up-h">This chat</div>
            {pct !== null ? (
              <div className="up-row">
                <div className="up-l"><span>Context</span><span className="muted">{compact(used)} of {ctxLabel(ctxWindow)} tokens</span></div>
                <div className={`up-bar ${pct >= 85 ? 'bad' : pct >= 65 ? 'warn' : ''}`}><span style={{ width: `${pct}%` }} /></div>
                <div className="up-sub muted small">{pct}% used{pct >= 80 ? ' · zot will soon summarise older parts of the chat' : ''}</div>
              </div>
            ) : <div className="muted small">No answer yet in this chat.</div>}
            {cost > 0 && <div className="up-kv"><span className="muted">Cost at API prices</span><b>{money(cost)}</b></div>}
          </div>
          <div className="up-sec">
            <div className="up-h">Subscription limits<button type="button" className="ibtn xs" title="Check again" aria-label="Check the limits again" disabled={lim.loading} onClick={() => load(true)}><I i={RefreshCw} s={12} className={lim.loading ? 'spin' : ''} /></button></div>
            {lim.loading && !lim.data && <div className="muted small"><I i={LoaderCircle} s={12} className="spin" /> Checking…</div>}
            {lim.error && <div className="up-err small">{lim.error}</div>}
            {lim.data && lim.data.testing && <div className="muted small">Not checked in test runs.</div>}
            {lim.data && !lim.data.testing && accounts.length === 0 && <div className="muted small">No Claude or ChatGPT subscription is signed in. API keys are billed per use and have no weekly limit here.</div>}
            {accounts.map(a => (
              <div key={a.provider} className="up-acc">
                <div className="up-acc-n"><span className={`mdot g-${groupClass(a.provider)}`} />{a.name}{a.plan ? <span className="muted"> · {a.plan}</span> : null}</div>
                {a.error && <div className="up-err small">{a.error}</div>}
                {!a.error && a.windows.length === 0 && <div className="muted small">The provider reported no limits for this account.</div>}
                {a.windows.map(w => (
                  <div key={w.id} className="up-row">
                    <div className="up-l"><span>{w.label}</span><span className="muted">{w.percent}%</span></div>
                    <div className={`up-bar ${w.percent >= 90 ? 'bad' : w.percent >= 70 ? 'warn' : ''}`}><span style={{ width: `${w.percent}%` }} /></div>
                    {w.resetsAt && <div className="up-sub muted small">{resetText(w.resetsAt)}</div>}
                  </div>
                ))}
              </div>
            ))}
            {lim.data && lim.data.at && <div className="up-foot muted small">From the provider at {new Date(lim.data.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. Checking costs no tokens.</div>}
          </div>
        </Pop>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- composer */
// Saved prompts (Settings, Prompt library). {word} marks a blank that is asked for before the text goes in the box.
const blanksOf = (t) => [...new Set([...String(t).matchAll(/\{([^{}\n]{1,40})\}/g)].map(m => m[1].trim()).filter(Boolean))];
function PromptPicker({ onUse, onClose }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [vals, setVals] = useState({});
  useEffect(() => { api('cfg:studioGet', {}).then(r => setList(r && r.ok && Array.isArray(r.settings && r.settings.prompts) ? r.settings.prompts : [])); }, []);
  const needle = q.trim().toLowerCase();
  const shown = (list || []).filter(p => !needle || `${p.name} ${p.text}`.toLowerCase().includes(needle));
  const blanks = pick ? blanksOf(pick.text) : [];
  const fill = (p, v) => p.text.replace(/\{([^{}\n]{1,40})\}/g, (m, k) => { const x = v[k.trim()]; return x && x.trim() ? x.trim() : m; });
  const choose = (p) => { if (!blanksOf(p.text).length) { onUse(p.text); return; } setPick(p); setVals({}); };
  if (pick) {
    return (
      <div className="pp">
        <div className="pop-h">{pick.name}</div>
        <form className="pp-form" onSubmit={(e) => { e.preventDefault(); onUse(fill(pick, vals)); }}>
          {blanks.map((b, i) => (
            <label key={b} className="pp-row"><span>{b}</span>
              <input className="input" autoFocus={i === 0} value={vals[b] || ''} onChange={e => setVals(v => ({ ...v, [b]: e.target.value }))} /></label>
          ))}
          <div className="row-gap"><button type="button" className="btn sm ghost" onClick={() => setPick(null)}>Back</button><div className="grow" /><button type="submit" className="btn sm primary">Put in the message</button></div>
        </form>
      </div>
    );
  }
  return (
    <div className="pp">
      <div className="pop-h">Prompt library</div>
      {list && list.length > 4 && <div className="mmenu-search"><div className="search-in sm"><I i={Search} s={13} className="muted" /><input autoFocus placeholder="Search prompts…" value={q} onChange={e => setQ(e.target.value)} /></div></div>}
      <div className="pp-list">
        {list === null && <div className="mmenu-empty"><I i={LoaderCircle} s={16} className="spin" /></div>}
        {list && !list.length && <div className="mmenu-empty">No saved prompts yet. Add them in Settings, Prompt library.</div>}
        {shown.map((p, i) => (
          <button key={p.id || i} className="pp-item" onClick={() => choose(p)}>
            <b>{p.name}</b><span>{p.text.replace(/\s+/g, ' ').slice(0, 110)}</span>
            {blanksOf(p.text).length > 0 && <span className="pp-blanks">{blanksOf(p.text).length} blank{blanksOf(p.text).length === 1 ? '' : 's'}</span>}
          </button>
        ))}
      </div>
      <div className="pp-foot"><button className="btn sm ghost" onClick={onClose}>Close</button></div>
    </div>
  );
}

export function Composer({ draftKey, running, started = 0, paused, onPause, queued = [], onUnqueue, onSend, onStop, openModel, provider, model, effort, models, usage, placeholder, seed, projectId, chatKey, disabled }) {
  const [pp, setPp] = useState(null);
  const key = 'zs.draft.' + draftKey;
  const attKey = 'zs.atts.' + draftKey;
  const [text, setTextRaw] = useState(() => { const t = store.get(key, ''); return typeof t === 'string' ? t : ''; });
  // Files waiting to be sent belong to the draft: they survive switching to another chat and back, like the text.
  const [atts, setAttsRaw] = useState(() => { const a = store.get(attKey, []); return Array.isArray(a) ? a.filter(x => x && typeof x.id === 'string' && typeof x.file === 'string' && typeof x.name === 'string').slice(0, MAX_FILES) : []; });
  const [busy, setBusy] = useState(0);
  const [drop, setDrop] = useState(false);
  const ref = useRef(null);
  const alive = useRef(true);
  const live = useRef({ text, atts, sentAt: 0, sentWhat: '' });
  live.current.text = text; live.current.atts = atts;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Written under the chat's real key once it has one, even if this box has not been redrawn since.
  const touched = useRef(false);
  const setText = useCallback((t) => { touched.current = true; live.current.text = t; setTextRaw(t); const k = 'zs.draft.' + realDraftKey(draftKey); if (t) draftSet(k, String(t).slice(0, 200000)); else draftDel(k); }, [draftKey]);
  // After a crash localStorage can be behind: once the drafts from the main process are in, show them (unless the
  // person has already typed in this box).
  useEffect(() => {
    let on2 = true;
    draftsReady.then(() => {
      if (!on2 || touched.current) return;
      const t = store.get(keys.current.key, ''), a = store.get(keys.current.attKey, []);
      if (typeof t === 'string' && t !== live.current.text) { live.current.text = t; setTextRaw(t); }
      if (Array.isArray(a) && !live.current.atts.length && a.length) { const a2 = a.filter(x => x && typeof x.id === 'string' && typeof x.file === 'string' && typeof x.name === 'string').slice(0, MAX_FILES); live.current.atts = a2; setAttsRaw(a2); }
    });
    return () => { on2 = false; };
  }, []);
  // Saved at once, not inside a React updater: sending the first message of a new chat replaces this composer in the
  // same instant, a queued updater would never run, and the files already sent would come back in the next new chat.
  const setAtts = useCallback((fn) => {
    const next = typeof fn === 'function' ? fn(live.current.atts) : fn;
    live.current.atts = next;
    const k = 'zs.atts.' + realDraftKey(draftKey);
    touched.current = true;
    if (next.length) draftSet(k, next.map(a => ({ id: a.id, file: a.file, url: a.url, name: a.name, kind: a.kind, bytes: a.bytes }))); else draftDel(k);
    setAttsRaw(next);
  }, [draftKey]);
  // A new chat gets its real identity after the first answer: what is typed meanwhile moves with it.
  // The "new chat" screen is one and the same box for every project: switching the project there must show that
  // project's own draft, not carry the text of the other project along (it could be sent into the wrong folder).
  const keys = useRef({ key, attKey, draftKey });
  useLayoutEffect(() => {
    const old = keys.current;
    if (old.key === key) return;
    keys.current = { key, attKey, draftKey };
    if (String(old.draftKey).startsWith('new:')) {
      draftDel(old.key); draftDel(old.attKey);
      if (live.current.text) draftSet(key, String(live.current.text).slice(0, 200000));
      if (live.current.atts.length) draftSet(attKey, live.current.atts);
      return;
    }
    const t = store.get(key, ''), a = store.get(attKey, []);
    const text2 = typeof t === 'string' ? t : '';
    const atts2 = Array.isArray(a) ? a.filter(x => x && typeof x.id === 'string' && typeof x.file === 'string' && typeof x.name === 'string').slice(0, MAX_FILES) : [];
    live.current.text = text2; live.current.atts = atts2;
    setTextRaw(text2); setAttsRaw(atts2);
  }, [key, attKey, draftKey]);
  // The box grows with its text. Setting height:auto on every key makes the browser lay out the whole chat again (half a
  // second per key with 5000 messages on screen), so it is only done when the box really has to change size.
  const lastLen = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const grew = text.length >= lastLen.current; lastLen.current = text.length;
    if (grew && (el.scrollHeight <= el.clientHeight + 1 || el.offsetHeight >= 258)) return;
    el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 260) + 'px';
  }, [text]);
  // Text pushed in from outside (a starter, "ask zot to fix", edit and resend).
  // Each push is used exactly once. App.jsx keeps the last pushed text for good, and without this check every chat
  // opened afterwards got that text written over its own saved draft.
  useEffect(() => {
    if (!seed || !seed.text || seed.n === seedUsed) return;
    seedUsed = seed.n;
    // What the person already typed in this chat is kept: the pushed text is added below it, never written over it.
    const cur = String(live.current.text || '');
    setText(cur.trim() && !cur.includes(seed.text) ? cur.replace(/\s+$/, '') + '\n\n' + seed.text : (cur.includes(seed.text) ? cur : seed.text));
    if (ref.current) ref.current.focus();
  }, [seed, setText]);

  const addFiles = async (payload) => {
    setBusy(n => n + 1);
    const r = await api('chats:attach', { ...payload, chatKey, projectId });
    if (!alive.current) return;
    setBusy(n => Math.max(0, n - 1));
    const got = Array.isArray(r.items) ? r.items : [];
    const have = live.current.atts;
    const fresh = got.filter((n, i) => n && !have.some(x => x.file === n.file) && got.findIndex(y => y && y.file === n.file) === i);
    const room = Math.max(0, MAX_FILES - have.length);
    if (fresh.length) setAtts(a => [...a, ...fresh.filter(n => !a.some(x => x.file === n.file))].slice(0, MAX_FILES));
    if (fresh.length > room) notify(`A message can carry at most ${MAX_FILES} files. ${fresh.length - room} ${fresh.length - room === 1 ? 'was' : 'were'} left out.`);
    else if (!r.ok) notify(r.error || 'Could not attach that file');
    else if (got.length && !fresh.length) notify(got.length === 1 ? 'That file is already attached' : 'Those files are already attached');
  };
  const attachBytes = (f, pasted) => { // no local path (pasted image, drag from a browser): send a data URL
    if (f.size > 25 * 1024 * 1024) { notify(pasted ? 'That image is larger than 25 MB' : 'That file is larger than 25 MB'); return; }
    const fr = new FileReader();
    fr.onload = () => addFiles({ dataUrl: fr.result, name: f.name && f.name !== 'image.png' ? f.name : '' }); fr.readAsDataURL(f);
  };
  const onPaste = (e) => {
    const items = [...(e.clipboardData ? e.clipboardData.items : [])].filter(i => i.kind === 'file');
    if (!items.length) return;
    e.preventDefault();
    for (const it of items) {
      const f = it.getAsFile(), p = f ? localPathOf(f) : '';
      if (p) addFiles({ files: [p] }); else if (f) attachBytes(f, true);
    }
  };
  const onDrop = (e) => {
    e.preventDefault(); setDrop(false);
    const dropped = [...(e.dataTransfer ? e.dataTransfer.files : [])].map(f => [f, localPathOf(f)]);
    const paths = dropped.map(d => d[1]).filter(Boolean); if (paths.length) addFiles({ files: paths });
    for (const [f] of dropped.filter(d => !d[1]).slice(0, Math.max(0, MAX_FILES - live.current.atts.length - paths.length))) attachBytes(f, false);
  };
  const pick = async () => { const r = await api('app:pickFiles', {}); if (r.ok && r.files && r.files.length) addFiles({ files: r.files }); };
  // Reads the newest text, not the one from the last paint: two clicks in the same instant must not send twice.
  const send = () => {
    if (disabled || busy) return;
    const t = String(live.current.text || '').trim();
    const files = live.current.atts;
    if (!t && !files.length) return;
    const what = t + '\u0000' + files.map(a => a.file).join('|');
    if (what === live.current.sentWhat && Date.now() - live.current.sentAt < 400) return;
    const ok = onSend(t, files);
    if (ok !== false) { live.current.sentWhat = what; live.current.sentAt = Date.now(); setText(''); setAtts([]); }
  };
  const m = findModel(models, provider, model);
  const used = usage ? (usage.input || 0) + (usage.cacheRead || 0) + (usage.cacheWrite || 0) : 0;
  const pct = m && m.context_window && used ? Math.min(100, Math.round((used / m.context_window) * 100)) : null;
  return (
    <div className="composer-wrap">
      {queued.length > 0 && <div className="queue">{queued.map((q, i) => <div key={i} className="queue-i"><I i={LoaderCircle} s={12} className="muted" /><span>Next: {q.text || `${q.attachments.length} file(s)`}</span><button className="ibtn xs" title="Remove from the queue" onClick={() => onUnqueue(i)}><I i={X} s={12} /></button></div>)}</div>}
      <div className={`composer ${running ? 'running' : ''}${running && justStarted(started) ? ' fresh' : ''} ${drop ? 'drop' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrop(true); }} onDragLeave={() => setDrop(false)} onDrop={onDrop}>
        {atts.length > 0 && (
          <div className="atts">
            {atts.map(a => (
              <span key={a.id} className="att" title={a.name}>
                {a.kind === 'image' ? <img src={a.url} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="att-ic"><I i={FileText} s={15} /></span>}
                <span>{a.name}</span>
                <button title="Remove" onClick={() => setAtts(x => x.filter(y => y.id !== a.id))}><I i={X} s={11} /></button>
              </span>
            ))}
          </div>
        )}
        <textarea ref={ref} rows={1} value={text} onChange={e => setText(e.target.value)} onPaste={onPaste} disabled={disabled}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          placeholder={placeholder || (running ? 'zot is working. Your message is sent when it finishes this task.' : 'Reply…  paste or drop images and files')} />
        <div className="cbar">
          <button className="ibtn sm" title="Attach images or files" onClick={pick} disabled={!!busy || disabled}><I i={busy ? LoaderCircle : Paperclip} s={15} className={busy ? 'spin' : ''} /></button>
          <button className="cchip" onClick={openModel} title="Model and effort">
            <span className={`mdot g-${groupClass(provider)}`} /><span className="cchip-n">{modelName(models, provider, model)}</span>
            {effortsFor(provider, m).length > 0 && <><span className="sepdot">·</span><span className="eff-l">{(EFFORT_INFO[effort] || {}).label || effort}</span></>}
            <I i={ChevronDown} s={13} />
          </button>
          <button className="ibtn sm" title="Prompt library" onClick={(e) => { const el = e.currentTarget; setPp(p => (p ? null : el)); }} disabled={disabled}><I i={BookText} s={15} /></button>
          {pp && (
            <Pop anchor={pp} onClose={() => setPp(null)} width={400} place="top" className="pop-flush">
              <PromptPicker onClose={() => setPp(null)} onUse={(t) => {
                setPp(null);
                const cur = String(live.current.text || '');
                setText(cur.trim() ? cur.replace(/\s+$/, '') + '\n\n' + t : t);
                if (ref.current) ref.current.focus();
              }} />
            </Pop>
          )}
          <div className="grow" />
          <UsageButton pct={pct} used={used} ctxWindow={m && m.context_window} usage={usage} provider={provider} />
          {running && onPause && <button className={`send pause ${paused ? 'on' : ''}`} title={paused ? 'Resume: zot goes on exactly where it stopped' : 'Pause zot without stopping it'} onClick={onPause} style={{ marginRight: 4 }}>{paused ? <I i={Play} s={13} fill="currentColor" /> : <I i={Pause} s={13} fill="currentColor" />}</button>}
          {running && !text.trim() && !atts.length
            ? <button className="send stop" title="Stop zot" onClick={onStop}><I i={Square} s={12} fill="currentColor" /></button>
            : <button className="send" disabled={(!text.trim() && !atts.length) || disabled || !!busy} title={running ? 'Send when zot finishes (Enter)' : 'Send (Enter)'} onClick={send}><I i={ArrowUp} s={17} w={2.4} /></button>}
          {running && (text.trim() || atts.length > 0) && <button className="send stop" title="Stop zot" onClick={onStop} style={{ marginLeft: 4 }}><I i={Square} s={12} fill="currentColor" /></button>}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ model picker */
export function ModelMenu({ models, loading, provider, model, effort, onPick, onEffort, onClose, onSignIn, title }) {
  const [q, setQ] = useState('');
  const [showOlder, setShowOlder] = useState(false);
  const groups = useMemo(() => groupModels(models), [models]);
  const needle = q.trim().toLowerCase();
  const cur = findModel(models, provider, model);
  const efforts = effortsFor(provider, cur);
  const shown = groups.map(g => ({ ...g, models: g.models.filter(m => (needle ? `${m.name} ${m.id} ${g.label}`.toLowerCase().includes(needle) : showOlder || !m.older || (m.provider === provider && m.id === model))) })).filter(g => g.models.length);
  const hasOlder = groups.some(g => g.models.some(m => m.older));
  return (
    <div className="mmenu">
      {title && <div className="pop-h">{title}</div>}
      {groups.length > 0 && <div className="mmenu-search"><div className="search-in sm"><I i={Search} s={13} className="muted" /><input autoFocus placeholder="Search models…" value={q} onChange={e => setQ(e.target.value)} /></div></div>}
      <div className="mmenu-list">
        {loading && !groups.length && <div className="mmenu-empty"><I i={LoaderCircle} s={18} className="spin" /> Asking zot for the model list…</div>}
        {!loading && !groups.length && <div className="mmenu-empty"><span>No models yet. Sign in to Claude, ChatGPT or another provider first.</span><button className="btn sm primary" onClick={onSignIn}><I i={KeyRound} s={13} /> Open sign-in</button></div>}
        {groups.length > 0 && !shown.length && <div className="mmenu-empty">No model matches “{q.trim().slice(0, 30)}”.</div>}
        {shown.map(g => (
          <div key={g.id} className="mgroup">
            <div className="mg-h"><span>{g.label}</span><span className="muted">{g.note}</span></div>
            {g.models.map(m => {
              const on = m.provider === provider && m.id === model;
              return (
                <button key={m.id} className={`mrow ${on ? 'on' : ''}`} onClick={() => onPick(m)}>
                  <span className="mrow-main"><span className="mrow-n">{m.name}</span><span className="mrow-d">{m.id}{m.reasoning === false ? ' · no adjustable thinking' : ''}</span></span>
                  <span className="mrow-ctx mono">{ctxLabel(m.context_window)}</span>
                  {on ? <I i={Check} s={15} className="accent-t" /> : <span style={{ width: 15 }} />}
                </button>
              );
            })}
          </div>
        ))}
        {hasOlder && !needle && <button className="older" onClick={() => setShowOlder(v => !v)}>{showOlder ? 'Hide older models' : 'Show older models'}</button>}
      </div>
      {!title && <div className="mmenu-eff">
        <div className="mmenu-eff-h">
          <span className="mrow-eff-l"><I i={Brain} s={12} /> Effort</span>
          <span className="mmenu-eff-m"><span className={`mdot g-${groupClass(provider)}`} />{modelName(models, provider, model)}</span>
          <div className="grow" />
          <button className="btn sm primary" onClick={onClose}>Done</button>
        </div>
        {efforts.length === 0 ? <div className="eff-hint">This model has no adjustable thinking.</div> : (
          <>
            <div className="eff">{efforts.map(e => <button key={e} className={effort === e ? 'on' : ''} onClick={() => onEffort(e)}>{(EFFORT_INFO[e] || {}).label || e}</button>)}</div>
            <div className="eff-hint">{(EFFORT_INFO[effort] || {}).hint || ''}</div>
          </>
        )}
      </div>}
    </div>
  );
}

/* ---------------------------------------------------------------- new chat */
export function NewChat({ project, parent, branch, onPickProject, onPickBranch, composer, quality, deviceCount, onStarter }) {
  const starters = project
    ? [
      { i: Code2, t: 'Fix a ticket', d: 'Paste the ticket text or a screenshot', p: 'Fix this ticket:\n\n' },
      { i: Sparkles, t: 'Build a new page', d: 'Responsive and SEO-ready from the start', p: 'Build a new page: ' },
      { i: FileDiff, t: 'Review my changes', d: 'Bugs, edge cases, missing tests', p: 'Review the uncommitted changes in this project. Look for bugs, edge cases and missing tests, and list what you would change.' },
      { i: SearchCheck, t: 'Full SEO audit', d: 'Meta, schema, hreflang, Core Web Vitals', p: 'Do a full SEO audit of this site at a senior level: titles and meta, headings, canonical and hreflang, structured data, sitemap and robots, Core Web Vitals. List the problems by importance, then fix them.' },
    ]
    : [
      { i: Zap, t: 'Fix something on my PC', d: 'Wi-Fi, drivers, disk space, slow startup', p: 'Help me fix this on my PC: ' },
      { i: Terminal, t: 'Write a script', d: 'PowerShell, batch, Node, Python', p: 'Write a script that ' },
      { i: Sparkles, t: 'Explain or research', d: 'Ask anything, no folder needed', p: '' },
      { i: FolderPlus, t: 'Start a new project', d: 'Folder, Git and GitHub in one step', p: null },
    ];
  return (
    <div className="newchat">
      <h1>{parent ? 'New sub-chat' : project ? `What are we building in ${project.name}?` : 'What do you need?'}</h1>
      {parent && <p className="nc-parent"><I i={CornerDownRight} s={14} /> Continues from <b>{parent.title}</b> and starts with its context</p>}
      <div className="nc-ctx">
        <button className="nc-chip" onClick={onPickProject}>
          {project ? <><span className="pmark sm" style={{ '--h': project.hue }}>{(project.name || '?')[0].toUpperCase()}</span>{project.name}</> : <><I i={Inbox} s={14} /> No project</>}
          <I i={ChevronDown} s={13} />
        </button>
        {project && branch && <button className="nc-chip" onClick={onPickBranch} title="Branch zot will work on"><I i={GitBranch} s={13} /><span className="mono" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{branch}</span><I i={ChevronDown} s={13} /></button>}
      </div>
      {composer}
      {project && project.dev && quality && (quality.responsive || quality.seo || quality.a11y) && (
        <div className="nc-guard">
          {quality.responsive && <span><I i={MonitorSmartphone} s={13} /> Responsive check on {deviceCount} device size{deviceCount === 1 ? '' : 's'}</span>}
          {quality.seo && <span><I i={SearchCheck} s={13} /> SEO at senior level</span>}
          {quality.a11y && <span><I i={Check} s={13} /> Accessibility</span>}
          <span className="muted">after every task</span>
        </div>
      )}
      {!parent && <div className="starters">{starters.map(s => <button key={s.t} className="starter" onClick={() => onStarter(s)}><I i={s.i} s={17} className="accent-t" /><span><b>{s.t}</b><span>{s.d}</span></span></button>)}</div>}
    </div>
  );
}

export { ImageIcon };
