// b5: a local https server with a SELF-SIGNED certificate (made here with node's crypto, never installed anywhere, no
// network, no Windows certificate store). Used to prove that previews accept it for local hosts only.
// node b5-https.cjs <port> [host]   prints READY <port> when listening; serves one small page; stops after 10 minutes.
const crypto = require('crypto');
const https = require('https');

// --- minimal DER writer
const len = (n) => (n < 128 ? Buffer.from([n]) : (() => { const b = []; while (n) { b.unshift(n & 255); n >>= 8; } return Buffer.from([0x80 | b.length, ...b]); })());
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...a) => tlv(0x30, Buffer.concat(a));
const set = (...a) => tlv(0x31, Buffer.concat(a));
const int = (buf) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const oid = (s) => { const p = s.split('.').map(Number); const out = [40 * p[0] + p[1]]; for (const v of p.slice(2)) { const b = [v & 127]; let x = v >> 7; while (x) { b.unshift((x & 127) | 128); x >>= 7; } out.push(...b); } return tlv(0x06, Buffer.from(out)); };
const utf8 = (s) => tlv(0x0c, Buffer.from(s));
const utc = (d) => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const ctx = (n, body) => tlv(0xa0 | n, body);
const octet = (b) => tlv(0x04, b);

function selfSigned(cn) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const sigAlg = seq(oid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]));
  const name = seq(set(seq(oid('2.5.4.3'), utf8(cn))));
  const now = new Date(Date.now() - 3600e3), end = new Date(Date.now() + 2 * 86400e3);
  // subjectAltName: DNS cn and the extra names, IP 127.0.0.1 (so the only problem of the certificate is: nobody signed it)
  const san = seq(...[cn, ...extraNames].map(n => tlv(0x82, Buffer.from(n))), tlv(0x87, Buffer.from([127, 0, 0, 1])));
  const exts = ctx(3, seq(seq(oid('2.5.29.17'), octet(san))));
  const tbs = seq(ctx(0, int(Buffer.from([2]))), int(crypto.randomBytes(8)), sigAlg, name, seq(utc(now), utc(end)), name, spki, exts);
  const sig = crypto.sign('sha256', tbs, privateKey);
  const der = seq(tbs, sigAlg, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  const pem = '-----BEGIN CERTIFICATE-----\n' + der.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE-----\n';
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: pem };
}

const port = +process.argv[2] || 4960;
const host = process.argv[3] || '127.0.0.1';
// More names the certificate is valid for (a made-up public name that a test maps to this computer).
var extraNames = String(process.argv[4] || '').split(',').filter(Boolean);
const tls = selfSigned('localhost');
const srv = https.createServer(tls, (q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<!doctype html><title>b5 https</title><h1 id="b5https">b5 self-signed https page</h1>'); });
srv.listen(port, host, () => console.log('READY ' + port));
setTimeout(() => process.exit(0), 600000).unref();
