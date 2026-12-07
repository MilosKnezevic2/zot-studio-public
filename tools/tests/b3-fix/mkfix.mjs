// Creates the b3 fixture projects under %TEMP%\zot-studio-test\b3-projects (idempotent: files are rewritten, node_modules kept).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(os.tmpdir(), 'zot-studio-test', 'b3-projects');
// Files are only written when their content differs, so a dev server that is watching them is not disturbed.
const w = (rel, body) => {
  const f = path.join(root, rel);
  const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  try { if (fs.readFileSync(f, 'utf8') === text) return; } catch { /* new file */ }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
const html = (title, body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${head}</head><body>${body}</body></html>`;

/* 1. Vite + React */
w('vite-react/package.json', { name: 'b3-vite-react', private: true, version: '0.0.0', type: 'module', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' }, devDependencies: { '@vitejs/plugin-react': '^4.3.4', vite: '^6.0.0' } });
w('vite-react/vite.config.js', "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()] });\n");
w('vite-react/index.html', '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <meta name="description" content="A real Vite and React project used by the b3 tests of Zot Studio." />\n    <title>B3 Vite React</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.jsx"></script>\n  </body>\n</html>\n');
w('vite-react/src/main.jsx', "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './index.css';\ncreateRoot(document.getElementById('root')).render(<App />);\n");
w('vite-react/src/index.css', ':root{font-family:system-ui,sans-serif;line-height:1.5}body{margin:0;padding:24px}a{color:#2456d6;display:inline-block;padding:12px 8px}button{font-size:16px;padding:12px 20px}nav{display:flex;gap:8px;flex-wrap:wrap}h1{font-size:32px}\n');
// App.jsx is rewritten by the HMR test: keep the marker line intact.
export const VITE_APP = (text) => `import React, { useEffect, useState } from 'react';
import Message from './Message.jsx';

export default function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [count, setCount] = useState(0);
  useEffect(() => { const f = () => setPath(window.location.pathname); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []);
  const go = (e, to) => { e.preventDefault(); window.history.pushState({}, '', to); setPath(to); };
  return (
    <main>
      <h1 id="title">${text}</h1>
      <nav>
        <a id="l-home" href="/" onClick={(e) => go(e, '/')}>Home</a>
        <a id="l-about" href="/about" onClick={(e) => go(e, '/about')}>About</a>
        <a id="l-team" href="/team/7" onClick={(e) => go(e, '/team/7')}>Team 7</a>
      </nav>
      <p id="route">route:{path}</p>
      <Message />
      <button id="inc" onClick={() => setCount(count + 1)}>count is {count}</button>
    </main>
  );
}
`;
w('vite-react/src/App.jsx', VITE_APP('Hello b3 vite'));
const viteMsg = (t) => `import React from 'react';\nexport default function Message() { return <p id="msg">message:${t}</p>; }\n`;
w('vite-react/src/Message.jsx', viteMsg('original'));
w('vite-react/b3/Message.new.txt', viteMsg('edited'));
w('vite-react/b3/Message.orig.txt', viteMsg('original'));

/* 2. Next.js, app router */
w('next-app/package.json', { name: 'b3-next-app', private: true, version: '0.0.0', scripts: { dev: 'next dev', build: 'next build', start: 'next start' }, dependencies: { next: '^15.0.0', react: '^19.0.0', 'react-dom': '^19.0.0' } });
w('next-app/next.config.mjs', 'export default { devIndicators: false };\n');
w('next-app/app/layout.js', "import Link from 'next/link';\nexport const metadata = { title: 'B3 Next', description: 'A real Next.js project used by the b3 tests of Zot Studio.' };\nexport default function RootLayout({ children }) {\n  return (<html lang=\"en\"><body style={{ fontFamily: 'system-ui, sans-serif', margin: 0, padding: 24, lineHeight: 1.5 }}>\n    <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>\n      <Link id=\"l-home\" href=\"/\" style={{ padding: '12px 8px', display: 'inline-block' }}>Home</Link>\n      <Link id=\"l-about\" href=\"/about\" style={{ padding: '12px 8px', display: 'inline-block' }}>About</Link>\n      <Link id=\"l-post\" href=\"/blog/first-post\" style={{ padding: '12px 8px', display: 'inline-block' }}>First post</Link>\n    </nav>{children}</body></html>);\n}\n");
w('next-app/app/page.js', "import Message from './Message';\nexport default function Home() { return (<main><h1 id=\"title\">Hello b3 next</h1><Message /></main>); }\n");
const nextMsg = (t) => `'use client';\nimport { useState } from 'react';\nexport default function Message() { const [n, setN] = useState(0); return (<p><span id="msg">message:${t}</span> <button id="inc" style={{ fontSize: 16, padding: '12px 20px' }} onClick={() => setN(n + 1)}>count is {n}</button></p>); }\n`;
w('next-app/app/Message.js', nextMsg('original'));
w('next-app/b3/Message.new.txt', nextMsg('edited'));
w('next-app/b3/Message.orig.txt', nextMsg('original'));
w('next-app/app/about/page.js', "export const metadata = { title: 'About B3 Next' };\nexport default function About() { return (<main><h1 id=\"title\">About b3 next</h1><p>About page.</p></main>); }\n");
w('next-app/app/blog/[slug]/page.js', "export default async function Post({ params }) { const { slug } = await params; return (<main><h1 id=\"title\">Post {slug}</h1><p id=\"slug\">slug:{slug}</p></main>); }\n");
w('next-app/app/not-found.js', "export default function NotFound() { return (<main><h1 id=\"title\">B3 custom 404</h1><p>Nothing here.</p></main>); }\n");

/* 3. Astro */
w('astro-site/package.json', { name: 'b3-astro-site', private: true, version: '0.0.0', type: 'module', scripts: { dev: 'astro dev', build: 'astro build' }, dependencies: { astro: '^5.0.0' } });
w('astro-site/astro.config.mjs', "import { defineConfig } from 'astro/config';\nexport default defineConfig({ devToolbar: { enabled: false } });\n");
w('astro-site/src/pages/index.astro', '---\nconst title = "B3 Astro";\n---\n<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /><meta name="description" content="A real Astro project used by the b3 tests of Zot Studio." /><title>{title}</title></head>\n<body style="font-family:system-ui,sans-serif;margin:0;padding:24px;line-height:1.5"><h1 id="title">Hello b3 astro</h1><p><a href="/about" style="display:inline-block;padding:12px 8px">About</a></p></body></html>\n');
w('astro-site/src/pages/about.astro', '<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /><title>About B3 Astro</title></head>\n<body style="font-family:system-ui,sans-serif;margin:0;padding:24px;line-height:1.5"><h1 id="title">About b3 astro</h1><p><a href="/" style="display:inline-block;padding:12px 8px">Home</a></p></body></html>\n');

/* 4. Plain static site, 30 pages */
const nav = (n) => `<nav style="display:flex;flex-wrap:wrap;gap:4px">${Array.from({ length: n }, (_, i) => `<a style="display:inline-block;padding:14px 10px" href="/p${i + 1}.html">Page ${i + 1}</a>`).join('')}</nav>`;
w('static30/index.html', html('Static home', `<h1>Static home</h1>${nav(29)}`, '<meta name="description" content="Thirty page static site for the b3 tests.">'));
for (let i = 1; i <= 29; i++) w(`static30/p${i}.html`, html(`Static page ${i}`, `<h1>Page ${i}</h1><p><a style="display:inline-block;padding:14px 10px" href="/">Home</a> ${i < 29 ? `<a style="display:inline-block;padding:14px 10px" href="p${i + 1}.html">Next</a>` : ''}</p>`));

/* 5. Compound dev script (concurrently) */
w('compound/package.json', { name: 'b3-compound', private: true, version: '0.0.0', scripts: { dev: 'concurrently -n web,watch "node server.js" "node watch.js"' }, devDependencies: { concurrently: '^9.0.0', selfsigned: '^2.4.1' } });
w('compound/server.js', "const http = require('http');\nconst port = Number(process.env.PORT || 3000);\nhttp.createServer((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<!doctype html><html lang=\"en\"><head><meta name=\"viewport\" content=\"width=device-width\"><title>B3 compound</title></head><body><h1 id=\"title\">Hello b3 compound</h1></body></html>'); }).listen(port, () => console.log('web listening on http://localhost:' + port));\n");
w('compound/watch.js', "console.log('watcher started');\nsetInterval(() => {}, 1000);\n");

/* 6. Monorepo: app in apps\\web. mono-a has no root package.json, mono-b has a workspace root without scripts (the usual shape). */
const webPkg = { name: 'web', private: true, version: '0.0.0', scripts: { dev: 'node server.js' } };
const webSrv = (name) => `const http = require('http');\nconst port = Number(process.env.PORT || 3000);\nhttp.createServer((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>${name}</title></head><body><h1 id="title">Hello ${name} from ' + process.cwd().split(/[\\\\/]/).slice(-2).join('/') + '</h1></body></html>'); }).listen(port, () => console.log('ready on http://localhost:' + port));\n`;
w('mono-a/apps/web/package.json', webPkg); w('mono-a/apps/web/server.js', webSrv('mono-a'));
w('mono-a/README.md', '# mono-a\n');
w('mono-b/package.json', { name: 'b3-mono-b', private: true, version: '0.0.0', workspaces: ['apps/*', 'packages/*'] });
w('mono-b/apps/web/package.json', webPkg); w('mono-b/apps/web/server.js', webSrv('mono-b'));
w('mono-b/packages/ui/package.json', { name: 'ui', version: '0.0.0' });

/* 7. No node_modules */
w('nomodules/package.json', { name: 'b3-nomodules', private: true, version: '0.0.0', scripts: { dev: 'vite' }, devDependencies: { vite: '^6.0.0' } });
w('nomodules/index.html', html('No modules', '<h1>no modules</h1>'));

/* 8. Odd servers: one folder each, the script is odd.cjs with a mode */
const odd = fs.readFileSync(path.join(here, 'odd.cjs'), 'utf8');
for (const mode of ['diffport', 'crash5', 'slow20', 'never', 'flood', 'exit0', 'tree', 'https', 'ticker']) {
  w(`odd-${mode}/package.json`, { name: 'b3-odd-' + mode, private: true, version: '0.0.0', scripts: { dev: 'node server.cjs ' + mode } });
  w(`odd-${mode}/server.cjs`, odd);
}

/* 9. Crafted pages server (preview, checker and SEO cases) */
w('craft/package.json', { name: 'b3-craft', private: true, version: '0.0.0', scripts: { dev: 'node server.cjs' } });
w('craft/server.cjs', fs.readFileSync(path.join(here, 'craft.cjs'), 'utf8'));
// A second copy, so two projects can be scanned at the same time.
w('craft2/package.json', { name: 'b3-craft2', private: true, version: '0.0.0', scripts: { dev: 'node server.cjs' } });
w('craft2/server.cjs', fs.readFileSync(path.join(here, 'craft.cjs'), 'utf8'));

/* 10. A static site that has a layout problem, and its fix (applied by the scripted zot, see fake-zot.cjs [b3fix]) */
w('fixme/index.html', html('Fix me', '<h1 style="margin:0;padding:12px">Fix me</h1><div class="wide" style="width:900px;height:40px;background:#c33"></div>', '<style>body{margin:0}</style>'));
w('fixme/b3/orig.txt', html('Fix me', '<h1 style="margin:0;padding:12px">Fix me</h1><div class="wide" style="width:900px;height:40px;background:#c33"></div>', '<style>body{margin:0}</style>'));
w('fixme/b3/fixed.txt', html('Fix me', '<h1 style="margin:0;padding:12px">Fixed</h1><div class="wide" style="max-width:100%;height:40px;background:#3a3"></div>', '<style>body{margin:0}</style>'));
console.log('fixtures written to ' + root);
