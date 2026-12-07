export function relTime(iso) {
  if (!iso) return '';
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

export function clockTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function fullTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function dateGroup(iso) {
  const t = Date.parse(iso);
  if (!t) return 'Older';
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86400000;
  if (t >= start) return 'Today';
  if (t >= start - day) return 'Yesterday';
  if (t >= start - 6 * day) return 'Previous 7 days';
  if (t >= start - 29 * day) return 'Previous 30 days';
  return new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function money(v) {
  if (v == null || isNaN(v)) return '$0.00';
  if (v > 0 && v < 0.01) return '<$0.01';
  return '$' + v.toFixed(v >= 100 ? 0 : 2);
}

export function compact(n) {
  if (n == null) return '0';
  if (n < 1000) return String(n);
  if (n < 1e6) return (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k';
  if (n < 1e9) return (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'M';
  return (n / 1e9).toFixed(1) + 'B';
}

export function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`;
}

export function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function shortPath(p, keep = 2) {
  if (!p) return '';
  const parts = p.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= keep + 1) return p;
  return '…' + (p.includes('\\') ? '\\' : '/') + parts.slice(-keep).join(p.includes('\\') ? '\\' : '/');
}

export function baseName(p) {
  if (!p) return '';
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function sessionTitle(s, titles) {
  if (!s) return 'New chat';
  const custom = titles && s.path && titles[s.path];
  if (custom) return custom;
  if (s.title) return s.title;
  const fp = (s.firstPrompt || '').replace(/\s+/g, ' ').trim();
  if (fp) return fp.length > 80 ? fp.slice(0, 80) + '…' : fp;
  return s.alias || 'Untitled chat';
}

export function modelLabel(id) {
  if (!id) return '';
  return id.replace(/-\d{8}$/, '').replace(/-latest$/, '').replace(/^claude-/, 'Claude ').replace(/^gpt-/, 'GPT-').replace(/^gemini-/, 'Gemini ')
    .replace(/-(\d)-(\d)$/, ' $1.$2').replace(/-(\d+)$/, ' $1').replace(/-/g, ' ')
    .replace(/\b(opus|sonnet|haiku|fable|flash|pro|sol)\b/gi, w => w[0].toUpperCase() + w.slice(1));
}

export function hashHue(str) {
  let h = 0;
  for (let i = 0; i < (str || '').length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 360;
}
