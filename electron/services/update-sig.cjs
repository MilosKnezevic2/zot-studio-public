'use strict';
// Signed updates. tools/release.mjs signs the version, installer name and SHA-512 of every release with a private
// Ed25519 key that never leaves the release computer, and writes the signature into latest.yml as `zsSignature:`.
// Studio carries the public key below and installs nothing whose latest.yml is not signed by it. So a person who
// takes over the GitHub account can replace the installer and latest.yml, but cannot make Studio install them.
// Create or show the key: node tools/update-key.mjs
const crypto = require('node:crypto');

// Ed25519 public key (SPKI, DER, base64). Written by tools/update-key.mjs.
const PUBLIC_KEY = 'MCowBQYDK2VwAyEAJ+DEUHk5AnWD5smQFWmnVqhjLj3j7hUtNcr2aIKxtYQ=';

const FIELD = 'zsSignature';

// The exact text that is signed: everything Studio relies on, in a fixed order.
function message(rel) {
  return `Zot Studio update\nversion: ${rel.version}\npath: ${rel.path}\nsha512: ${rel.sha512}\n`;
}

function keyFromB64(b64) {
  return crypto.createPublicKey({ key: Buffer.from(String(b64 || ''), 'base64'), format: 'der', type: 'spki' });
}

// true only for a valid Ed25519 signature of message(rel) by the given public key (base64 SPKI).
function verify(rel, sigB64, publicKeyB64 = PUBLIC_KEY) {
  try {
    if (!rel || !rel.version || !rel.path || !rel.sha512 || typeof sigB64 !== 'string' || !/^[A-Za-z0-9+/]{80,100}={0,2}$/.test(sigB64)) return false;
    const key = keyFromB64(publicKeyB64);
    if (key.asymmetricKeyType !== 'ed25519') return false;
    return crypto.verify(null, Buffer.from(message(rel)), key, Buffer.from(sigB64, 'base64'));
  } catch { return false; }
}

// The signature (base64) of message(rel) with a private key in PEM form.
function sign(rel, privatePem) {
  const key = crypto.createPrivateKey(privatePem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('the signing key is not an Ed25519 key');
  return crypto.sign(null, Buffer.from(message(rel)), key).toString('base64');
}

// Public key (base64 SPKI) of a private key in PEM form.
function publicOf(privatePem) {
  return crypto.createPublicKey(crypto.createPrivateKey(privatePem)).export({ format: 'der', type: 'spki' }).toString('base64');
}

// Used by tools/release.mjs: signs electron-builder's latest.yml for the installer built next to it. The installer's
// own SHA-512 must match latest.yml, and the result must verify with the given public key. Returns the new text.
function signLatestYml(text, installer, privatePem, publicKeyB64 = PUBLIC_KEY) {
  const field = (k) => ((new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(text) || [])[1] || '').trim().replace(/^['"]|['"]$/g, '');
  const rel = { version: field('version'), path: field('path'), sha512: field('sha512') };
  if (!rel.version || !rel.path || !rel.sha512) throw new Error('latest.yml has no version, path or sha512');
  const disk = crypto.createHash('sha512').update(installer).digest('base64');
  if (disk !== rel.sha512) throw new Error('the installer does not match the SHA-512 in latest.yml');
  const signature = sign(rel, privatePem);
  if (!verify(rel, signature, publicKeyB64)) throw new Error('the signature does not verify with the public key in update-sig.cjs');
  const rest = text.replace(new RegExp(`^${FIELD}:.*(\\r?\\n)?`, 'm'), '').replace(/\s*$/, '\n');
  return { text: `${rest}${FIELD}: ${signature}\n`, rel, signature };
}

module.exports = { PUBLIC_KEY, FIELD, message, verify, sign, publicOf, signLatestYml };
