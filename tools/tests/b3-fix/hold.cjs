// "Another program" that holds ports for a test: node hold.cjs <seconds> <port> [port...]   (loopback only, ends by itself)
// If a copy from an earlier run still holds a port, this one keeps trying and takes over when that copy ends.
// HOLD_UNTIL_LOG=<log file>: also ends as soon as that test run has finished (its log says "[shot] saved" or the
// watchdog fired), so nothing of the test keeps listening after the run.
const net = require('net');
const fs = require('fs');
const secs = Number(process.argv[2]) || 120;
function hold(port) {
  const s = net.createServer((c) => c.destroy());
  s.on('error', () => setTimeout(() => hold(port), 500));
  s.listen(port, '127.0.0.1');
}
for (const p of process.argv.slice(3)) hold(Number(p));
setTimeout(() => process.exit(0), secs * 1000);
const log = process.env.HOLD_UNTIL_LOG;
if (log) {
  const t0 = Date.now();
  setInterval(() => {
    let t = '';
    // the log of the previous run is still there for a moment: only a log written after this start counts
    try { if (fs.statSync(log).mtimeMs < t0 + 1000) return; t = fs.readFileSync(log, 'utf8'); } catch { return; }
    if (/\[shot\] saved|test watchdog/.test(t)) process.exit(0);
  }, 1000);
}
