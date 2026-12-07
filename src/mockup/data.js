// Demo data for the Zot Studio mockup (v2). Shapes mirror what the real backend will return.

export const LAN_IP = '10.0.0.4';

export const projects = [
  {
    id: 'clinics', name: 'next-clinics', hue: 168,
    path: 'C:\\Work\\Clients\\next-clinics',
    repo: { owner: 'acme', name: 'next-clinics', private: true, prs: 3, issues: 7, checks: 'passing' },
    branch: 'DC-Maple-Dental', ahead: 1, behind: 0, dirty: 3,
    dev: { cmd: 'npm run dev', port: 3000, path: '/maple-dental/en', framework: 'Next.js 15' },
    quality: { responsive: true, seo: true, a11y: true },
  },
  {
    id: 'studio', name: 'zot-studio', hue: 228,
    path: 'C:\\Users\\you\\Desktop\\zot-studio',
    repo: null, gitLocal: true, branch: 'main', ahead: 0, behind: 0, dirty: 0,
    dev: { cmd: 'npm run dev', port: 5173, path: '/', framework: 'Vite 6' },
    quality: { responsive: true, seo: false, a11y: true },
  },
  {
    id: 'steel', name: 'steelworks-shop', hue: 22,
    path: 'C:\\Workspace\\01-Development\\Active\\steelworks-shop',
    repo: { owner: 'acme', name: 'steelworks-shop', private: true, prs: 1, issues: 2, checks: 'failing' },
    branch: 'feature/contact-form', ahead: 3, behind: 2, dirty: 0,
    dev: { cmd: 'npm run dev', port: 3001, path: '/', framework: 'Next.js 15' },
    quality: { responsive: true, seo: true, a11y: true },
  },
  {
    id: 'restaurant', name: 'restaurant-app', hue: 330, archived: true, archivedAt: 'Oct 2',
    path: 'C:\\Workspace\\01-Development\\Active\\restaurant-app',
    repo: { owner: 'sam-taylor', name: 'restaurant-app', private: false, prs: 0, issues: 0, checks: 'passing' },
    branch: 'main', ahead: 0, behind: 0, dirty: 0,
    dev: { cmd: 'npm run dev', port: 5174, path: '/', framework: 'Vite 6' },
    quality: { responsive: true, seo: true, a11y: true },
  },
  {
    id: 'foo', name: 'foo (test)', hue: 280, archived: true, archivedAt: 'Aug 3',
    path: 'C:\\Users\\you\\Desktop\\foo', repo: null, branch: null, dev: null,
    quality: { responsive: false, seo: false, a11y: false },
  },
];

// A tree: parent=null means top-level chat in the project. project=null means a loose chat with no folder.
export const chats = [
  { id: 'maple', project: 'clinics', parent: null, title: 'Maple: headings break on phones', branch: 'DC-Maple-Dental', when: 'Today', time: '10:42', state: 'idle' },
  { id: 'maple-seo', project: 'clinics', parent: 'maple', title: 'SEO audit of the Maple site', branch: 'DC-Maple-Dental', when: 'Today', time: '11:05', state: 'idle' },
  { id: 'maple-hreflang', project: 'clinics', parent: 'maple-seo', title: 'hreflang for DE/EN', branch: 'DC-Maple-Dental', when: 'Today', time: '11:20', state: 'unread' },
  { id: 'maple-contact', project: 'clinics', parent: 'maple', title: 'Contact page: map', branch: 'DC-Maple-Dental', when: 'Today', time: '11:40', state: 'idle' },
  { id: 'harbor', project: 'clinics', parent: null, title: 'Harbor: ticket #231 contact form', branch: 'DC-Harbor-Dental', when: 'Today', time: '12:02', state: 'running' },
  { id: 'harbor-a1', project: 'clinics', parent: 'harbor', agent: true, title: 'Agent: check the form validation', when: 'Today', time: '12:03', state: 'running' },
  { id: 'harbor-a2', project: 'clinics', parent: 'harbor', agent: true, title: 'Agent: compare with the old site', when: 'Today', time: '12:03', state: 'done' },
  { id: 'birch', project: 'clinics', parent: null, title: 'Birch: new tenant, 1:1 copy', branch: 'DC-Birch-Dental', when: 'Yesterday', time: '17:30', state: 'unread', pr: 409 },
  { id: 'titles', project: 'clinics', parent: null, title: 'Title cleanup on all practices', branch: 'DC-Title-Cleanup', when: 'This week', time: 'Tue', state: 'idle', pr: 405, merged: true },
  { id: 'ticket-288', project: 'clinics', parent: null, title: 'Ticket 288: opening hours', branch: 'DC-Oak-Dental', when: 'This week', time: 'Mon', state: 'idle' },
  { id: 'lakeside', project: 'clinics', parent: null, title: 'Lakeside clinic migration', branch: 'DC-Lakeside-Clinic', when: 'Older', time: 'Sep 22', state: 'idle', pr: 377, merged: true },
  { id: 'studio-1', project: 'studio', parent: null, title: 'Redesign: simpler UI', branch: 'main', when: 'Today', time: '09:15', state: 'idle' },
  { id: 'studio-2', project: 'studio', parent: 'studio-1', title: 'Mockup v2', branch: 'main', when: 'Today', time: '10:02', state: 'idle' },
  { id: 'steel-1', project: 'steel', parent: null, title: 'Contact form with reCAPTCHA', branch: 'feature/contact-form', when: 'This week', time: 'Wed', state: 'idle', pr: 12 },
  { id: 'loose-1', project: null, parent: null, title: 'Wi-Fi drops after sleep', when: 'Yesterday', time: '22:10', state: 'idle' },
  { id: 'loose-2', project: null, parent: null, title: 'Clean the Docker cache, free disk space', when: 'This week', time: 'Thu', state: 'idle' },
  { id: 'rest-1', project: 'restaurant', parent: null, title: 'Menu: filter by allergens', branch: 'main', when: 'Older', time: 'Aug 4', state: 'idle' },
];

const AUTHORS = { m: 'Sam Taylor', s: 'Alex Morgan', z: 'zot' };
export const branches = [
  { name: 'DC-Maple-Dental', current: true, local: true, remote: true, ahead: 1, behind: 0, rel: '10 min ago', abs: 'Today 10:42', author: AUTHORS.m, msg: 'maple-dental: scale page and section headings on phones' },
  { name: 'DC-Harbor-Dental', local: true, remote: true, ahead: 4, behind: 0, rel: '2 min ago', abs: 'Today 12:01', author: AUTHORS.z, msg: 'harbor: make phone optional in contact schema', pr: 411 },
  { name: 'DC-Harbor-Dental-sam', local: true, remote: false, ahead: 2, behind: 6, rel: '3 days ago', abs: 'Nov 24, 16:20', author: AUTHORS.m, msg: 'wip: harbor header spacing' },
  { name: 'DC-Birch-Dental', local: true, remote: true, ahead: 0, behind: 0, rel: 'yesterday', abs: 'Nov 26, 17:30', author: AUTHORS.m, msg: 'birch: 28 DE/EN pages, original CSS and fonts', pr: 409 },
  { name: 'main', local: true, remote: true, ahead: 0, behind: 0, rel: '2 days ago', abs: 'Nov 25, 09:12', author: AUTHORS.m, msg: 'Merge DC-Title-Cleanup', protected: true },
  { name: 'DC-Title-Cleanup', local: true, remote: true, ahead: 0, behind: 2, rel: '2 days ago', abs: 'Nov 25, 08:55', author: AUTHORS.m, msg: 'titles per the regional dental board rules', pr: 405, merged: true },
  { name: 'DC-Oak-Dental', local: true, remote: true, ahead: 2, behind: 5, rel: '4 days ago', abs: 'Nov 23, 14:02', author: AUTHORS.m, msg: 'oak-dental: team page photos' },
  { name: 'DC-Pine-Dental', local: false, remote: true, ahead: 1, behind: 8, rel: '5 days ago', abs: 'Nov 22, 11:40', author: AUTHORS.s, msg: 'pine-dental: booking link' },
  { name: 'hotfix/consent-banner', local: false, remote: true, ahead: 1, behind: 3, rel: '6 days ago', abs: 'Nov 21, 18:03', author: AUTHORS.s, msg: 'consent: block maps until accepted', pr: 402 },
  { name: 'DC-Hill-Dental', local: true, remote: true, ahead: 0, behind: 12, rel: 'Nov 3', abs: 'Nov 3, 10:15', author: AUTHORS.m, msg: 'hill-dental: opening hours' },
  { name: 'DC-River-Dental', local: false, remote: true, ahead: 0, behind: 19, rel: 'Oct 28', abs: 'Oct 28, 15:47', author: AUTHORS.s, msg: 'river-dental: initial tenant' },
  { name: 'DC-Cedar-Hygiene', local: true, remote: true, ahead: 0, behind: 22, rel: 'Oct 20', abs: 'Oct 20, 09:30', author: AUTHORS.m, msg: 'cedar-hygiene: price list table' },
  { name: 'DC-Elm-Park', local: true, remote: true, ahead: 0, behind: 30, rel: 'Oct 12', abs: 'Oct 12, 13:05', author: AUTHORS.m, msg: 'elm-park: gallery slider', merged: true },
  { name: 'DC-Lakeside-Clinic', local: true, remote: true, ahead: 0, behind: 41, rel: 'Sep 22', abs: 'Sep 22, 19:20', author: AUTHORS.m, msg: 'lakeside: all pages migrated', pr: 377, merged: true },
  { name: 'release/2026-09', local: false, remote: true, ahead: 0, behind: 52, rel: 'Sep 1', abs: 'Sep 1, 08:00', author: AUTHORS.s, msg: 'release: September tenants' },
];

export const commits = [
  { sha: '84e0e02', msg: 'maple-dental: scale page and section headings on phones', author: 'Sam', time: '10 min ago', local: true },
  { sha: '52da142', msg: 'Merge DC-Title-Cleanup: titles on all practices', author: 'Sam', time: '2 days ago', merge: true },
  { sha: 'b0c58a4', msg: 'All practices: titles per the regional dental board rules', author: 'Sam', time: '2 days ago' },
  { sha: 'be9db1d', msg: 'DC-Birch-Dental: new tenant as a 1:1 copy of the old site', author: 'Sam', time: '3 days ago' },
  { sha: '89aa328', msg: 'pine-dental: replace the retired booking link', author: 'Alex', time: '5 days ago' },
  { sha: '1f02c9e', msg: 'consent: gate Google Maps behind the cookie banner', author: 'Alex', time: '6 days ago' },
];

export const changes = [
  {
    path: 'tenants/maple-dental/styles/sections.css', status: 'M', add: 14, del: 5,
    diff: [
      { t: 'h', l: '@@ -41,11 +41,20 @@ .section-title' },
      { t: ' ', a: 41, b: 41, l: '.section-title {' },
      { t: '-', a: 42, l: '  font-size: 42px;' },
      { t: '-', a: 43, l: '  word-break: break-all;' },
      { t: '+', b: 42, l: '  font-size: clamp(1.6rem, 4.2vw + 0.6rem, 2.625rem);' },
      { t: '+', b: 43, l: '  overflow-wrap: break-word;' },
      { t: '+', b: 44, l: '  hyphens: auto;' },
      { t: ' ', a: 44, b: 45, l: '  line-height: 1.15;' },
      { t: ' ', a: 45, b: 46, l: '  letter-spacing: -0.01em;' },
      { t: ' ', a: 46, b: 47, l: '}' },
      { t: ' ', a: 47, b: 48, l: '' },
      { t: '-', a: 48, l: '.services { grid-template-columns: repeat(3, 1fr); }' },
      { t: '+', b: 49, l: '.services {' },
      { t: '+', b: 50, l: '  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));' },
      { t: '+', b: 51, l: '}' },
      { t: '+', b: 52, l: '' },
      { t: '+', b: 53, l: '@media (max-width: 480px) {' },
      { t: '+', b: 54, l: '  .page-title { font-size: clamp(1.9rem, 8vw, 2.4rem); }' },
      { t: '+', b: 55, l: '  .services { gap: 12px; }' },
      { t: '+', b: 56, l: '}' },
    ],
  },
  {
    path: 'tenants/maple-dental/app/[lang]/layout.tsx', status: 'M', add: 3, del: 1,
    diff: [
      { t: 'h', l: '@@ -18,7 +18,9 @@ export default function Layout' },
      { t: ' ', a: 18, b: 18, l: '  return (' },
      { t: '-', a: 19, l: '    <html>' },
      { t: '+', b: 19, l: '    <html lang={params.lang}>' },
      { t: '+', b: 20, l: '      {/* lang enables CSS hyphenation of long words */}' },
      { t: '+', b: 21, l: '      <head />' },
      { t: ' ', a: 20, b: 22, l: '      <body className={inter.className}>' },
    ],
  },
  {
    path: 'tenants/maple-dental/content/services.en.json', status: 'M', add: 1, del: 1,
    diff: [
      { t: 'h', l: '@@ -3,3 +3,3 @@' },
      { t: ' ', a: 2, b: 2, l: '{' },
      { t: '-', a: 3, l: '  "title": "Our interdisciplinary dental treatments",' },
      { t: '+', b: 3, l: '  "title": "Our treatments",' },
    ],
  },
];

// Stress data for the Changes panel: n changed files spread over realistic folders (deterministic).
const MANY_DIRS = [
  'tenants/maple-dental/styles', 'tenants/maple-dental/app/[lang]', 'tenants/maple-dental/app/[lang]/services', 'tenants/maple-dental/content',
  'tenants/harbor-dental/app/[lang]/contact', 'tenants/harbor-dental/content', 'tenants/birch-dental/components/sections/hero-with-a-very-long-folder-name-that-must-not-break-the-layout',
  'packages/ui/src/components', 'packages/ui/src/components/forms', 'packages/seo/src', 'apps/web/lib', 'apps/web/public/images/team', '',
];
const MANY_NAMES = ['sections.css', 'layout.tsx', 'page.tsx', 'Hero.tsx', 'ServiceGrid.tsx', 'ContactForm.tsx', 'schema.ts', 'hreflang.ts', 'services.en.json', 'services.de.json', 'team.de.json', 'opening-hours.ts', 'README.md', 'tokens.css', 'Footer.tsx', 'Header.tsx', 'sitemap.ts', 'robots.ts', 'dr-andrea-amberg-portrait-2026-final-v3-web-optimized.webp', 'index.ts'];
export function manyChanges(n) {
  const out = [...changes];
  const seen = new Set(out.map(f => f.path));
  for (let i = 0; out.length < n; i++) {
    const dir = MANY_DIRS[(i * 5 + 3) % MANY_DIRS.length];
    const base = MANY_NAMES[(i * 7 + 1) % MANY_NAMES.length];
    const dot = base.lastIndexOf('.');
    const name = i < MANY_NAMES.length * MANY_DIRS.length / 4 ? base : `${base.slice(0, dot)}-${i}${base.slice(dot)}`;
    const path = (dir ? dir + '/' : '') + name;
    if (seen.has(path)) continue;
    seen.add(path);
    const status = i % 11 === 0 ? 'A' : i % 17 === 0 ? 'D' : i % 23 === 0 ? 'R' : 'M';
    const add = status === 'D' ? 0 : 1 + ((i * 13) % 48);
    const del = status === 'A' ? 0 : (i * 7) % 21;
    out.push({
      path, status, add, del,
      diff: [
        { t: 'h', l: `@@ -${10 + i},6 +${10 + i},7 @@` },
        { t: ' ', a: 10 + i, b: 10 + i, l: `// ${name}` },
        ...(del ? [{ t: '-', a: 11 + i, l: '  const columns = 3;' }] : []),
        ...(add ? [{ t: '+', b: 11 + i, l: '  const columns = useResponsiveColumns({ phone: 1, tablet: 2, desktop: 3 }); // a deliberately long line to prove that the diff scrolls sideways instead of pushing the panel wider' }] : []),
        { t: ' ', a: 12 + i, b: 12 + i, l: '  return columns;' },
      ],
    });
  }
  return out;
}

// Models grouped by family; effort levels follow what each provider actually supports in zot.
export const modelGroups = [
  {
    id: 'claude', label: 'Claude', note: 'Anthropic',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'high',
    models: [
      { id: 'claude-opus-5-5', name: 'Opus 5.5', desc: 'Most capable, best for hard multi-step work', ctx: '1M', tag: 'Default' },
      { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', desc: 'Fast and strong, great everyday coder', ctx: '1M' },
      { id: 'claude-haiku-5-5', name: 'Haiku 5.5', desc: 'Fastest and cheapest, quick edits', ctx: '1M' },
      { id: 'claude-fable-5-2', name: 'Fable 5.2', desc: 'Long-form writing and docs', ctx: '1M' },
      { id: 'claude-opus-5', name: 'Opus 5', desc: 'Previous flagship', ctx: '1M', older: true },
      { id: 'claude-sonnet-5', name: 'Sonnet 5', desc: 'Previous generation', ctx: '1M', older: true },
      { id: 'claude-opus-4-8', name: 'Opus 4.8', desc: 'Legacy', ctx: '1M', older: true },
    ],
  },
  {
    id: 'openai', label: 'OpenAI', note: 'Codex subscription',
    efforts: ['none', 'low', 'medium', 'high', 'xhigh'], defaultEffort: 'medium',
    models: [
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', desc: 'Strong reasoning, large codebases', ctx: '500k' },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', desc: 'Balanced speed and depth', ctx: '500k' },
      { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', desc: 'Previous generation', ctx: '272k', older: true },
    ],
  },
  {
    id: 'google', label: 'Gemini', note: 'Google',
    efforts: ['low', 'medium', 'high'], defaultEffort: 'medium',
    models: [
      { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro', desc: 'Huge context, multimodal', ctx: '1M' },
      { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', desc: 'Fast and inexpensive', ctx: '1M' },
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', desc: 'No adjustable thinking', ctx: '1M', noThinking: true },
    ],
  },
];

export const EFFORT_INFO = {
  none: { label: 'None', hint: 'No reasoning. Instant answers for trivial tasks.' },
  low: { label: 'Low', hint: 'Light thinking. Quick fixes and simple questions.' },
  medium: { label: 'Medium', hint: 'Balanced. Good default for routine coding.' },
  high: { label: 'High', hint: 'Thinks carefully. Bugs, refactors, multi-file changes.' },
  xhigh: { label: 'Extra high', hint: 'Deep reasoning for tricky problems. Slower, more tokens.' },
  max: { label: 'Max', hint: 'Deepest reasoning the model offers. Slowest and most expensive.' },
};

// Ports currently listening (shape of the real netstat + process lookup).
export const ports = [
  { port: 3000, proc: 'node.exe', pid: 46356, what: 'next dev · next-clinics', mine: true },
  { port: 3001, proc: 'node.exe', pid: 51210, what: 'next dev · steelworks-shop', mine: true },
  { port: 5173, proc: 'node.exe', pid: 38580, what: 'vite · zot-studio', mine: true },
  { port: 5432, proc: 'postgres.exe', pid: 4120, what: 'PostgreSQL 17' },
  { port: 5939, proc: 'TeamViewer_Service.exe', pid: 2300, what: 'TeamViewer' },
  { port: 6379, proc: 'redis-server.exe', pid: 8812, what: 'Redis' },
  { port: 8384, proc: 'syncthing.exe', pid: 38800, what: 'Syncthing web UI' },
  { port: 135, proc: 'svchost.exe', pid: 2264, what: 'Windows RPC', system: true },
  { port: 445, proc: 'System', pid: 4, what: 'Windows file sharing', system: true },
];

export const qualityChecks = {
  seo: [
    { ok: true, l: 'Unique <title> (52 chars) and meta description (148 chars)' },
    { ok: true, l: 'One <h1>, logical heading order h1 → h2 → h3' },
    { ok: true, l: 'Canonical URL and hreflang de-CH / en for both languages' },
    { ok: true, l: 'JSON-LD: Dentist + LocalBusiness with opening hours and geo' },
    { ok: true, l: 'Open Graph and Twitter card with 1200×630 image' },
    { ok: true, l: 'All images have alt text, width/height and lazy loading' },
    { ok: true, l: 'sitemap.xml and robots.txt include the new pages' },
    { ok: true, l: 'Core Web Vitals: LCP 1.4s · CLS 0.01 · INP 90ms' },
  ],
};
