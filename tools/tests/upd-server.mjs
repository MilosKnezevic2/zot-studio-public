// Test stand-in for GitHub's release downloads: serves the files of one folder on 127.0.0.1 and, like GitHub, answers
// /<file> with a 302 to /dl/<file>. /latest.yml is the stable release, /beta/latest.yml the beta pointer (<folder>\beta),
// /v<version>/<installer> an installer of the folder. /__log returns the request log as JSON (update:testLog reads it).
// Stops by itself 120 s after the last request (the update part of a12 can start a minute after the first check under
// load), at most after <seconds>.
// Usage: node tools/tests/upd-server.mjs <folder inside %TEMP%\zot-studio-test> <port> [seconds]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
const [dirArg, portArg, secArg] = process.argv.slice(2);
const dir = path.resolve(dirArg || '');
const root = path.join(os.tmpdir(), 'zot-studio-test');
if (!dir.toLowerCase().startsWith(root.toLowerCase() + path.sep)) { console.error('refusing: not inside ' + root); process.exit(1); }
let quiet = null;
const hits = [];
const idle = () => { clearTimeout(quiet); quiet = setTimeout(() => process.exit(0), 120000); quiet.unref(); };
const server = http.createServer((req, res) => {
  idle();
  const name = decodeURIComponent(req.url.slice(1));
  if (name === '__log') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(hits)); }
  hits.push(name);
  if (!name.startsWith('dl/')) { res.writeHead(302, { Location: '/dl/' + encodeURIComponent(name) }); return res.end(); }
  const rest = name.slice(3);
  const f = rest === 'beta/latest.yml' ? path.join(dir, 'beta', 'latest.yml') : path.join(dir, path.basename(rest));
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not Found'); }
    res.writeHead(200, { 'Content-Length': buf.length }); res.end(buf);
  });
});
// A server left from a run seconds ago serves the same folder (files are read per request): it is used as it is.
server.on('error', (e) => { console.log(e.code === 'EADDRINUSE' ? `upd-server: port ${portArg} is still served by an earlier run` : 'upd-server: ' + e.message); process.exit(0); });
server.listen(+portArg, '127.0.0.1', () => { console.log(`upd-server on ${portArg} for ${dir}`); });
setTimeout(() => process.exit(0), (+secArg || 200) * 1000).unref();
