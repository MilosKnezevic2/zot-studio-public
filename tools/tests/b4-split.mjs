// Helper for reading big source files in pieces: node b4-split.mjs <file> [bytesPerPart]
// Writes %TEMP%\zot-studio-test\b4-view\<basename>.partN.txt (split on line borders, line numbers kept).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const file = process.argv[2];
const per = +(process.argv[3] || 44000);
const dir = path.join(os.tmpdir(), 'zot-studio-test', 'b4-view');
fs.mkdirSync(dir, { recursive: true });
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
let part = 1, buf = [], size = 0;
const flush = () => { if (!buf.length) return; const f = path.join(dir, `${path.basename(file)}.part${part}.txt`); fs.writeFileSync(f, buf.join('\n')); console.log(f, buf.length, 'lines'); part++; buf = []; size = 0; };
lines.forEach((l, i) => { const s = `${i + 1}: ${l}`; if (size + s.length > per) flush(); buf.push(s); size += s.length + 1; });
flush();
