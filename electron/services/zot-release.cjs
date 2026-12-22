// @ts-check
// Reads zot's own releases for zotupdate.cjs: which version is the newest, its archive, and zot.exe out of it.
// zot publishes on GitHub (github.com/patriceckhart/zot/releases) with a checksums.txt that lists the SHA-256 of every
// archive (measured 2026-12-22: no signature, no attestation, the exe is not code-signed). checksums.txt of the newest release
// names the version too, so one small request is enough and GitHub's API limit (60 an hour per address) is not used.
// The fetch is update-feed.cjs: https, GitHub hosts only, every redirect checked before it is followed.
'use strict';
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const feed = require('./update-feed.cjs');

const GH = 'https://github.com/patriceckhart/zot/releases/';
const MAX_SUMS = 64 * 1024;
const MAX_ZIP = 150 * 1024 * 1024;
const MAX_EXE = 400 * 1024 * 1024;
const SUMS_TIMEOUT_MS = 20 * 1000;
const STALL_MS = 60 * 1000;
const inflate = promisify(/** @type {(b: Buffer, o: import('node:zlib').ZlibOptions, cb: (e: Error | null, r: Buffer) => void) => void} */ (zlib.inflateRaw));

/**
 * @typedef {{ ok: false, error: string, offline?: boolean, mismatch?: boolean }} Fail
 * @typedef {{ ok: true, version: string, name: string, sha256: string }} Release
 */
/** @param {string} error @param {object} [extra] @returns {Fail} */
const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
/** @param {unknown} e */
const errText = (e) => String((e && /** @type {any} */ (e).message) || e || 'unknown error').slice(0, 300);

// The Windows line of checksums.txt: "<sha256>  zot_0.5.13_windows_amd64.zip". Two different ones are not trusted.
/** @param {string} text @returns {Release | Fail} */
function parseSums(text) {
  const found = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(zot_(\d{1,6}\.\d{1,6}\.\d{1,6})_windows_amd64\.zip)$/i.exec(line.trim());
    if (m) found.push({ sha256: m[1].toLowerCase(), name: m[2], version: m[3] });
  }
  if (found.length !== 1) return fail('The newest zot release has no usable checksum for Windows.');
  return { ok: true, ...found[0] };
}

/** @param {{ base?: string }} o base: tests only, a server on 127.0.0.1 @returns {Promise<Release | Fail>} */
async function readLatest({ base } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), SUMS_TIMEOUT_MS);
  try {
    const res = await feed.get(`${base || GH}latest/download/checksums.txt`, ac.signal, !!base);
    if (res.status !== 200) { feed.drain(res); return fail(`GitHub answered ${res.status} for the newest zot release.`, { offline: true }); }
    return parseSums(await feed.readText(res, MAX_SUMS));
  } catch (e) {
    return fail('The newest zot version could not be read: ' + (ac.signal.aborted ? 'no answer in 20 s' : errText(e)), { offline: true });
  } finally { clearTimeout(t); }
}

// The archive (about 15 MB) in memory: nothing is written to disk before its SHA-256 matched.
/** @param {Release} rel @param {{ base?: string, stallMs?: number }} [o] @returns {Promise<{ ok: true, zip: Buffer } | Fail>} */
async function download(rel, { base, stallMs = STALL_MS } = {}) {
  const ac = new AbortController();
  let stall = setTimeout(() => ac.abort(), stallMs);
  try {
    const res = await feed.get(`${base || GH}download/v${rel.version}/${rel.name}`, ac.signal, !!base);
    if (res.status !== 200) { feed.drain(res); return fail(`zot ${rel.version} could not be downloaded (GitHub answered ${res.status}).`, { offline: true }); }
    if (res.length > MAX_ZIP) { res.abort(); return fail(`The archive of zot ${rel.version} is too large.`); }
    /** @type {Buffer[]} */
    const parts = [];
    let size = 0;
    await new Promise((resolve, reject) => {
      const stop = (/** @type {Error} */ e) => { res.abort(); reject(e); };
      ac.signal.addEventListener('abort', () => stop(new Error('no data')), { once: true });
      res.stream.on('data', (/** @type {Buffer} */ d) => {
        clearTimeout(stall); stall = setTimeout(() => ac.abort(), stallMs);
        size += d.length;
        if (size > MAX_ZIP) stop(new Error('the archive is too large')); else parts.push(Buffer.from(d));
      });
      res.stream.on('aborted', () => reject(new Error('the connection was cut')));
      res.stream.on('error', reject);
      res.stream.on('end', () => resolve(undefined));
    });
    const zip = Buffer.concat(parts);
    if (crypto.createHash('sha256').update(zip).digest('hex') !== rel.sha256) return fail(`The download of zot ${rel.version} does not match its checksum. It was not used.`, { mismatch: true });
    return { ok: true, zip };
  } catch (e) {
    return fail(`The download of zot ${rel.version} stopped: ` + (ac.signal.aborted ? 'no data for 60 s' : errText(e)), { offline: true });
  } finally { clearTimeout(stall); }
}

// One file at the top of a zip archive, stored or deflated. Not a general unzip: no folders, no encryption, no zip64.
/** @param {Buffer} zip @param {string} want @returns {Promise<Buffer>} */
async function fileFromZip(zip, want) {
  let end = -1;
  for (let i = zip.length - 22; i >= 0 && i >= zip.length - 22 - 65535; i--) if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip archive');
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('the archive is damaged');
    const flags = zip.readUInt16LE(at + 8), method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16), packed = zip.readUInt32LE(at + 20), size = zip.readUInt32LE(at + 24);
    const nameLen = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (name.toLowerCase() !== want.toLowerCase()) continue;
    if (flags & 1) throw new Error('the archive is encrypted');
    if (size > MAX_EXE) throw new Error(`${want} in the archive is too large`);
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('the archive is damaged');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(start, start + packed);
    const out = method === 0 ? Buffer.from(body) : method === 8 ? await inflate(body, { maxOutputLength: size || 1 }) : null;
    if (!out) throw new Error('the archive uses an unknown compression');
    if (out.length !== size || zlib.crc32(out) !== crc) throw new Error(`${want} in the archive is damaged`);
    return out;
  }
  throw new Error(`the archive has no ${want}`);
}

module.exports = { GH, parseSums, readLatest, download, fileFromZip };
