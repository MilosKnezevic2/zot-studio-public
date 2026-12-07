// Writes the committed (HEAD) version of a file to %TEMP%\zot-studio-test\b3-orig\<basename>, to compare behaviour
// before and after a fix. Read-only for the repository. Usage: node orig.mjs electron/services/seo.cjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const rel = process.argv[2].replace(/\\/g, '/');
const dir = path.join(os.tmpdir(), 'zot-studio-test', 'b3-orig');
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, path.basename(rel));
fs.writeFileSync(out, execFileSync('git', ['show', 'HEAD:' + rel], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }));
console.log(out);
