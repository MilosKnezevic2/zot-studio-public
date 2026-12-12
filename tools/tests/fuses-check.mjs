// Checks the Electron fuses of a packaged Zot Studio.exe (set by tools/after-pack.cjs during electron-builder).
// Wanted: the exe checks app.asar against the hash electron-builder wrote into it, loads the app only from app.asar,
// ignores NODE_OPTIONS and --inspect. RunAsNode stays on: the zot extension runs through the exe in Node mode on a PC
// without Node (see ext-nonode.mjs). Every other fuse (EnableCookieEncryption included) must equal stock Electron.
// Usage: node tools/tests/fuses-check.mjs [path to Zot Studio.exe]   (default release\win-unpacked\Zot Studio.exe)
// Exit 0 only when every fuse has the wanted value. Read-only, no window, no network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCurrentFuseWire, FuseV1Options, FuseState } from '@electron/fuses';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const EXE = path.resolve(process.argv[2] || path.join(root, 'release', 'win-unpacked', 'Zot Studio.exe'));
const STOCK = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');

const WANT = {
  EnableEmbeddedAsarIntegrityValidation: FuseState.ENABLE,
  OnlyLoadAppFromAsar: FuseState.ENABLE,
  EnableNodeOptionsEnvironmentVariable: FuseState.DISABLE,
  EnableNodeCliInspectArguments: FuseState.DISABLE,
  RunAsNode: FuseState.ENABLE,
};
const NAME = { [FuseState.ENABLE]: 'on', [FuseState.DISABLE]: 'off', [FuseState.INHERIT]: 'inherited', [FuseState.REMOVED]: 'removed' };
const show = (v) => NAME[v] || String(v);

if (!fs.existsSync(EXE)) { console.log('FAIL no exe at ' + EXE); process.exit(1); }
if (!fs.existsSync(STOCK)) { console.log('FAIL no stock electron.exe at ' + STOCK); process.exit(1); }

let have, stock;
try { have = await getCurrentFuseWire(EXE); stock = await getCurrentFuseWire(STOCK); }
catch (e) { console.log('FAIL cannot read the fuses: ' + e.message); process.exit(1); }

let pass = 0, total = 0;
const names = Object.keys(FuseV1Options).filter(k => Number.isNaN(Number(k)));
for (const name of names) {
  const i = FuseV1Options[name];
  if (have[i] === undefined && stock[i] === undefined) continue; // not in this Electron's fuse wire
  const want = name in WANT ? WANT[name] : stock[i];
  const why = name in WANT ? '' : ' (stock Electron)';
  total++;
  if (have[i] === want) { pass++; console.log(`PASS ${name} is ${show(have[i])}`); }
  else console.log(`FAIL ${name} is ${show(have[i])}, want ${show(want)}${why}`);
}
// A fuse this script does not know (a newer Electron) must be decided on before it ships.
const extra = Object.keys(have).filter(k => /^\d+$/.test(k) && FuseV1Options[k] === undefined);
for (const k of extra) { total++; console.log(`FAIL unknown fuse ${k} is ${show(have[k])}: update @electron/fuses and this check`); }
for (const name of Object.keys(WANT)) if (have[FuseV1Options[name]] === undefined) { total++; console.log(`FAIL ${name} is missing in this exe`); }
console.log(`SUMMARY ${pass}/${total} passed (${EXE})`);
process.exit(pass === total && total > 0 ? 0 : 1);
