// Hand-written dev servers with awkward behaviour. Usage: node server.cjs <mode>   (PORT comes from the environment)
const http = require('http');
const { spawn } = require('child_process');
const mode = process.argv[2] || 'ok';
const port = Number(process.env.PORT || 3000);
const page = (t) => '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>' + t + '</title></head><body><h1 id="title">' + t + '</h1></body></html>';
const serve = (p, t, cb) => http.createServer((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end(page(t)); }).listen(p, cb);

if (mode === 'diffport') {
  // Like a CLI that finds the asked port unsuitable and moves one up.
  serve(port + 1, 'odd diffport', () => { console.log('  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m' + (port + 1) + '\x1b[22m/\x1b[39m'); });
} else if (mode === 'crash5') {
  serve(port, 'odd crash5', () => { console.log('ready on http://localhost:' + port); });
  setTimeout(() => { console.error('Error: B3 deliberate crash after five seconds'); process.exit(7); }, 5000);
} else if (mode === 'slow20') {
  console.log('warming up, this takes 20 seconds');
  setTimeout(() => serve(port, 'odd slow20', () => console.log('listening at last on http://localhost:' + port)), 20000);
} else if (mode === 'never') {
  console.log('starting, but this never opens a port');
  setInterval(() => {}, 1000);
} else if (mode === 'exit0') {
  console.log('nothing to do'); process.exit(0);
} else if (mode === 'flood') {
  serve(port, 'odd flood', () => {
    console.log('ready on http://localhost:' + port);
    for (let i = 1; i <= 800; i++) console.log('\x1b[31mFLOOD\x1b[0m \x1b[1;33mline\x1b[0m ' + String(i).padStart(4, '0') + ' \x1b]8;;http://x\x07link\x1b]8;;\x07 \x1b[2K');
    console.log('SECRET_CHECK ' + (process.env.B3_API_TOKEN || 'none'));
    console.log('FLOOD-END');
  });
} else if (mode === 'ticker') {
  serve(port, 'odd ticker', () => {
    console.log('ready on http://localhost:' + port);
    for (let i = 1; i <= 260; i++) console.log('\x1b[32mfill\x1b[0m ' + String(i).padStart(3, '0'));
    let n = 0;
    setInterval(() => console.log('\x1b[36mtick\x1b[0m ' + (++n)), 400);
  });
} else if (mode === 'https') {
  // A dev server that speaks https with a self-signed certificate, like Vite with the basic-ssl plugin.
  const selfsigned = require(require('path').join(__dirname, '..', 'compound', 'node_modules', 'selfsigned'));
  const pems = selfsigned.generate([{ name: 'commonName', value: 'localhost' }], { days: 30, keySize: 2048 });
  require('https').createServer({ key: pems.private, cert: pems.cert }, (q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end(page('odd https')); })
    .listen(port, () => console.log('  ➜  Local:   https://localhost:' + port + '/'));
} else if (mode === 'tree') {
  // The real listener is a grandchild: stop and app exit must take the whole tree down.
  if (process.argv[3] === 'leaf') serve(port, 'odd tree', () => console.log('ready on http://localhost:' + port + ' leaf pid ' + process.pid));
  else { const c = spawn(process.execPath, [__filename, 'tree', 'leaf'], { stdio: 'inherit', windowsHide: true }); console.log('wrapper pid ' + process.pid + ' child pid ' + c.pid); setInterval(() => {}, 1000); }
} else {
  serve(port, 'odd ok', () => console.log('ready on http://localhost:' + port));
}
