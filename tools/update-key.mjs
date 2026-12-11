// The key that signs releases (see electron/services/update-sig.cjs).
//   node tools/update-key.mjs          shows where the key is and whether Studio's public key matches it
//   node tools/update-key.mjs --create creates the key once and writes its public key into update-sig.cjs
// The private key lives outside the repository, in %USERPROFILE%\.zot-studio\update-signing-key.pem
// (ZOT_STUDIO_SIGNING_KEY names another file). Keep a copy somewhere safe: without it no installed Studio
// accepts a new release, and everyone has to install the next version by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sigFile = path.join(here, '..', 'electron', 'services', 'update-sig.cjs');
const keyFile = () => process.env.ZOT_STUDIO_SIGNING_KEY || path.join(os.homedir(), '.zot-studio', 'update-signing-key.pem');

function main() {
  const S = require(sigFile);
  const file = keyFile();
  if (!fs.existsSync(file)) {
    if (!process.argv.includes('--create')) { console.log(`No signing key at ${file}. Create it with: node tools/update-key.mjs --create`); process.exit(1); }
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx' });
    console.log(`Created ${file}. Keep a copy of it somewhere safe (a password manager or a USB stick).`);
  }
  const pub = S.publicOf(fs.readFileSync(file, 'utf8'));
  if (pub === S.PUBLIC_KEY) { console.log(`Key ${file} matches the public key in update-sig.cjs.`); return; }
  if (!process.argv.includes('--create')) { console.log(`Key ${file} does NOT match the public key in update-sig.cjs.`); process.exit(1); }
  const src = fs.readFileSync(sigFile, 'utf8');
  const next = src.replace(/const PUBLIC_KEY = '[^']*';/, `const PUBLIC_KEY = '${pub}';`);
  if (next === src) { console.log('update-sig.cjs has no PUBLIC_KEY line to replace.'); process.exit(1); }
  fs.writeFileSync(sigFile, next);
  console.log('Wrote the public key into electron/services/update-sig.cjs. Commit it; releases from now on must be signed.');
}
main();
