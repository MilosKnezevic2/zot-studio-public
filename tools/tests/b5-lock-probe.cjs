// b5 group E: the single-instance lock, outside test mode, with a throwaway profile. Loaded with `electron b5-lock-probe.cjs
// <userDataDir> <tag>`: it sets the throwaway user data folder FIRST (so the real %APPDATA%\Zot Studio is never touched),
// then asks for the lock exactly as main.cjs does, writes the answer to <userDataDir>\lock-<tag>.txt, holds it for 12 s
// (or quits at once if it lost) and exits. No window is ever created.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const [dir, tag] = process.argv.slice(-2);
app.setPath('userData', dir);
app.disableHardwareAcceleration();
const got = app.requestSingleInstanceLock();
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, `lock-${tag}.txt`), `${got ? 'GOT' : 'LOST'} pid=${process.pid} ${new Date().toISOString()}\n`);
let second = 0;
app.on('second-instance', () => { second++; fs.appendFileSync(path.join(dir, `lock-${tag}.txt`), `second-instance seen ${second}\n`); });
if (!got) { app.quit(); process.exit(0); }
app.whenReady().then(() => setTimeout(() => app.exit(0), 12000));
