// Test stand-in for GitHub's "latest release" downloads: serves the files of one folder on 127.0.0.1 and, like
// GitHub, answers /<file> with a 302 to /dl/<file>. Stops by itself 30 s after the last request, at most after <seconds>.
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
const idle = () => { clearTimeout(quiet); quiet = setTimeout(() => process.exit(0), 30000); quiet.unref(); };
const server = http.createServer((req, res) => {
  idle();
  const name = decodeURIComponent(req.url.slice(1));
  if (!name.startsWith('dl/')) { res.writeHead(302, { Location: '/dl/' + encodeURIComponent(name) }); return res.end(); }
  const f = path.join(dir, path.basename(name.slice(3)));
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not Found'); }
    res.writeHead(200, { 'Content-Length': buf.length }); res.end(buf);
  });
});
// A server left from a run seconds ago serves the same folder (files are read per request): it is used as it is.
server.on('error', (e) => { console.log(e.code === 'EADDRINUSE' ? `upd-server: port ${portArg} is still served by an earlier run` : 'upd-server: ' + e.message); process.exit(0); });
server.listen(+portArg, '127.0.0.1', () => { console.log(`upd-server on ${portArg} for ${dir}`); });
setTimeout(() => process.exit(0), (+secArg || 200) * 1000).unref();
