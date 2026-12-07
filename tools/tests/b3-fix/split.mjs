// Splits a big source file into 40 KB parts (line aligned) so it can be read: node split.mjs <file> <outPrefix>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const [file, name] = process.argv.slice(2);
const dir = path.join(os.tmpdir(), 'zot-studio-test', 'b3-read');
fs.mkdirSync(dir, { recursive: true });
const lines = fs.readFileSync(file, 'utf8').split('\n');
let part = 1, buf = [], size = 0, first = 1;
const flush = () => { if (!buf.length) return; fs.writeFileSync(path.join(dir, `${name}-${part}.txt`), buf.join('\n')); console.log(`${name}-${part}.txt lines ${first}-${first + buf.length - 1}`); first += buf.length; part++; buf = []; size = 0; };
lines.forEach((l, i) => { const s = `${i + 1}: ${l}`; buf.push(s); size += s.length + 1; if (size > 40000) flush(); });
flush();
console.log(dir);
