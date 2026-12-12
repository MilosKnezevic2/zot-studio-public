// a12: writes a fake release 9.9.0 (a small file named like an installer, never run) with a matching latest.yml, and a
// beta 9.10.0-beta.1 behind the beta pointer (beta\latest.yml).
// Only inside %TEMP%\zot-studio-test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const SIG = createRequire(import.meta.url)(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'electron', 'services', 'update-sig.cjs'));
const dir = path.resolve(process.argv[2] || '');
const root = path.join(os.tmpdir(), 'zot-studio-test');
if (!dir.toLowerCase().startsWith(root.toLowerCase() + path.sep)) { console.error('refusing: not inside ' + root); process.exit(1); }
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
// Signed with a throwaway key; a12-rescue.env.bat hands its public half to Studio (trusted in test mode only).
const key = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
function release(version, yml) {
  const name = `Zot-Studio-Setup-${version}.exe`;
  const buf = Buffer.from(`a12 test release ${version}, not a program\n`);
  fs.writeFileSync(path.join(dir, name), buf);
  const sha = crypto.createHash('sha512').update(buf).digest('base64');
  const signature = SIG.sign({ version, path: name, sha512: sha }, key);
  fs.mkdirSync(path.dirname(yml), { recursive: true });
  fs.writeFileSync(yml, `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha}\n    size: ${buf.length}\npath: ${name}\nsha512: ${sha}\nreleaseDate: '2026-12-01T12:00:00.000Z'\nzsSignature: ${signature}\n`);
}
release('9.9.0', path.join(dir, 'latest.yml'));
release('9.10.0-beta.1', path.join(dir, 'beta', 'latest.yml'));
fs.writeFileSync(path.join(dir, 'pubkey.txt'), SIG.publicOf(key));
console.log('a12 release ready in ' + dir);
