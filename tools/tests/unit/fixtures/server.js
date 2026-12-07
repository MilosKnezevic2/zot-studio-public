// Fake dev server used by devserver.test.mjs. Behaviour is chosen with FAKE_MODE in the copied file name:
//   server.js      -> listens on --port / PORT, prints "Local: http://localhost:<port>/"
//   otherport.js   -> listens on requested port + 1 and prints that one (like a tool that moved to a free port)
//   chatty.js      -> prints 700 coloured lines and a secret from env first
const http = require('http');
const path = require('path');

const mode = path.basename(__filename, '.js');
const argv = process.argv.slice(2);
const i = argv.indexOf('--port');
let port = Number(i >= 0 ? argv[i + 1] : process.env.PORT);
const h = argv.indexOf('--host');
const host = h >= 0 ? argv[h + 1] : '127.0.0.1';
if (mode === 'otherport') port += 1;

console.log('PID:' + process.pid);
console.log('ARGS ' + JSON.stringify(argv));
console.log('ENVCHECK BROWSER=' + process.env.BROWSER + ' PORT=' + process.env.PORT + ' CI=' + (process.env.CI === undefined ? 'unset' : process.env.CI)
  + ' NO_COLOR=' + process.env.NO_COLOR + ' FORCE_COLOR=' + process.env.FORCE_COLOR);

if (mode === 'chatty') {
  console.log('token is ' + process.env.ZOT_TEST_SECRET_TOKEN);
  for (let n = 1; n <= 700; n++) console.log('\u001b[32mline\u001b[0m ' + n + ' \u001b[1;31mdone\u001b[0m');
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('hello from fake dev server ' + port);
});
server.on('error', (e) => { console.error('Error: listen failed ' + e.code); process.exit(1); });
server.listen(port, host, () => {
  console.log('');
  console.log('  \u001b[32m\u279c\u001b[0m  Local:   http://localhost:' + port + '/');
});
