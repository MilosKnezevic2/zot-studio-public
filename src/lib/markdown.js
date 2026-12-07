import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';

const escapeHtml = (s) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const marked = new Marked({ gfm: true, breaks: false });

marked.use({
  renderer: {
    code({ text, lang }) {
      const language = (lang || '').trim().split(/\s+/)[0];
      let html;
      try {
        html = language && hljs.getLanguage(language)
          ? hljs.highlight(text, { language, ignoreIllegals: true }).value
          : text.length < 20000 ? hljs.highlightAuto(text).value : escapeHtml(text);
      } catch { html = escapeHtml(text); }
      return `<div class="codeblock"><div class="codeblock-head"><span>${escapeHtml(language || 'code')}</span><button class="copy-btn" data-copy>Copy</button></div><pre><code class="hljs">${html}</code></pre></div>`;
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      return `<a href="${escapeHtml(href || '')}" title="${escapeHtml(title || '')}" target="_blank" rel="noreferrer">${text}</a>`;
    },
  },
});

const cache = new Map();

export function renderMarkdown(src) {
  if (!src) return '';
  const hit = cache.get(src);
  if (hit) return hit;
  let html;
  try {
    html = DOMPurify.sanitize(marked.parse(src), { ADD_ATTR: ['target', 'data-copy'] });
  } catch {
    html = `<pre>${escapeHtml(src)}</pre>`;
  }
  if (src.length > 200) {
    cache.set(src, html);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return html;
}

export function highlight(code, language) {
  try {
    if (language && hljs.getLanguage(language)) return hljs.highlight(code, { language, ignoreIllegals: true }).value;
  } catch { /* fallthrough */ }
  return escapeHtml(code);
}

export function langFromPath(p) {
  const ext = (p || '').split('.').pop().toLowerCase();
  const map = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', go: 'go', rs: 'rust', json: 'json', css: 'css', scss: 'scss', html: 'xml', xml: 'xml', md: 'markdown', yml: 'yaml', yaml: 'yaml', sh: 'bash', ps1: 'powershell', bat: 'dos', cmd: 'dos', sql: 'sql', java: 'java', cs: 'csharp', php: 'php', rb: 'ruby', swift: 'swift', kt: 'kotlin', c: 'c', h: 'c', cpp: 'cpp' };
  return map[ext] || '';
}

export { escapeHtml };
