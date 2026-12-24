// The answer of zot as formatted text: markdown to safe HTML.
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { copyText, openUrl } from '../ui/ui.jsx';
import { renderMarkdown } from '../lib/markdown.js';
import { startInk } from './ink.js';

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
  const ref = useRef(null), ink = useRef(null);
  // the words zot is writing arrive hot and cool down (ink.js)
  useLayoutEffect(() => { if (ink.current) ink.current.update(); else ink.current = startInk(ref.current, !!live); }, [html, live]);
  useLayoutEffect(() => () => { if (ink.current) ink.current.stop(); ink.current = null; }, []);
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
  return <div ref={ref} className={`prose ${live ? 'live' : ''}`} onClick={onClick} onAuxClick={onLink} onDragStart={onLink} onSubmit={(e) => e.preventDefault()} dangerouslySetInnerHTML={{ __html: html }} />;
});
