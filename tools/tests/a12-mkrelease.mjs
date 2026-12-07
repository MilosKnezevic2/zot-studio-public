// a12: writes a fake release (a small file named like an installer, never run) and a matching latest.yml.
// Only inside %TEMP%\zot-studio-test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
const dir = path.resolve(process.argv[2] || '');
const root = path.join(os.tmpdir(), 'zot-studio-test');
if (!dir.toLowerCase().startsWith(root.toLowerCase() + path.sep)) { console.error('refusing: not inside ' + root); process.exit(1); }
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const name = 'Zot-Studio-Setup-9.9.0.exe';
const buf = Buffer.from('a12 test release, not a program\n');
fs.writeFileSync(path.join(dir, name), buf);
const sha = crypto.createHash('sha512').update(buf).digest('base64');
fs.writeFileSync(path.join(dir, 'latest.yml'), `version: 9.9.0\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${buf.length}\npath: ${name}\nsha512: ${sha}\nreleaseDate: '2026-12-01T12:00:00.000Z'\n`);
console.log('a12 release ready in ' + dir);
