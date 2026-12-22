'use strict';
// Reads one release file (latest.yml) for updates.cjs: every address and every redirect is checked before it is asked,
// the answer is size- and time-limited, and only a file signed with the release key (update-sig.cjs) is accepted.
// The same fetch serves the installer download in updates.cjs. `local` = tests serve the files from 127.0.0.1.

const path = require('node:path');
const { Readable } = require('node:stream');
const sig = require('./update-sig.cjs');

const MAX_YML = 64 * 1024;
const YML_TIMEOUT_MS = 20 * 1000;
// Release files are served by github.com, which redirects to its download host.
const GITHUB_HOSTS = /^(github\.com|([a-z0-9-]+\.)*githubusercontent\.com)$/i;
const UA = 'Zot-Studio-Updater';
const MAX_HOPS = 6;
const BAD_HOST = 'the download was redirected to an unexpected address';

const fail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
const errText = (e) => String((e && e.message) || e || 'unknown error').slice(0, 300);

// Semver order: "1.2.10" > "1.2.9"; a pre-release counts as lower than its release ("1.5.0-beta.9" < "1.5.0"), and
// pre-release parts compare one by one, numbers as numbers ("beta.10" > "beta.2"), numbers below words, fewer parts lower.
function cmpVersion(a, b) {
  const parse = (v) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v || '').trim());
    return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null;
  };
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) return +p > +q ? 1 : -1;
    if (pn !== qn) return pn ? -1 : 1;
    return p > q ? 1 : -1;
  }
  return 0;
}

// The few top-level fields of electron-builder's latest.yml that are needed. Not a YAML parser.
function parseLatest(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^(version|path|sha512|releaseDate|zsSignature):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function hostOk(u, local) {
  try {
    const x = new URL(u);
    if (local) return x.protocol === 'http:' && x.hostname === '127.0.0.1';
    return x.protocol === 'https:' && GITHUB_HOSTS.test(x.hostname);
  } catch { return false; }
}
// A response is { status, length, stream } with a Node stream as the body.
function electronNet() {
  try { const { net } = require('electron'); return net && typeof net.request === 'function' ? net : null; } catch { return null; }
}
// In Studio: Electron's net.request, which uses the system proxy (company networks). Its net.fetch cannot hand back
// a redirect for checking (it cancels it), so the redirect event is used: followed only to an expected host.
function getElectron(net, url, signal, local) {
  return new Promise((resolve, reject) => {
    if (!hostOk(url, local)) return reject(new Error(BAD_HOST));
    let hops = 0, why = null;
    const req = net.request({ url, redirect: 'manual', useSessionCookies: false, cache: 'no-store' });
    req.setHeader('User-Agent', UA);
    const stop = (e) => { why = why || e; try { req.abort(); } catch { /* done */ } };
    if (signal) { if (signal.aborted) return reject(new Error('aborted')); signal.addEventListener('abort', () => stop(new Error('aborted')), { once: true }); }
    req.on('redirect', (_status, _method, to) => {
      if (++hops > MAX_HOPS) return stop(new Error('too many redirects'));
      if (!hostOk(to, local)) return stop(new Error(BAD_HOST));
      req.followRedirect();
    });
    req.on('response', (res) => {
      const h = res.headers || {};
      const len = Array.isArray(h['content-length']) ? h['content-length'][0] : h['content-length'];
      resolve({ status: res.statusCode, length: +(len || 0), stream: res, abort: () => stop(new Error('aborted')) });
    });
    req.on('abort', () => reject(why || new Error('aborted')));
    req.on('error', (e) => reject(why || e));
    req.end();
  });
}
// In unit tests (plain Node): fetch with manual redirects.
async function getFetch(url, signal, local) {
  let u = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (!hostOk(u, local)) throw new Error(BAD_HOST);
    const res = await fetch(u, { signal, redirect: 'manual', cache: 'no-store', headers: { 'User-Agent': UA } });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`GitHub answered ${res.status} without an address`);
      try { await res.arrayBuffer(); } catch { /* body of a redirect */ }
      u = new URL(loc, u).href;
      continue;
    }
    return { status: res.status, length: +(res.headers.get('content-length') || 0), stream: res.body ? Readable.fromWeb(res.body) : Readable.from([]), abort: () => {} };
  }
  throw new Error('too many redirects');
}
// Every address is checked BEFORE anything is requested from it, the first one and every redirect.
function get(url, signal, local) { const net = electronNet(); return net ? getElectron(net, url, signal, local) : getFetch(url, signal, local); }
function readText(res, max) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    res.stream.on('data', (d) => { n += d.length; if (n > max) { res.abort(); reject(new Error('too large')); return; } parts.push(Buffer.from(d)); });
    res.stream.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    res.stream.on('error', reject);
    // Electron ends an aborted answer with neither 'end' nor 'error': without this a stalled one would wait forever.
    res.stream.on('close', () => reject(new Error('the connection was cut')));
  });
}
const drain = (res) => { try { res.stream.resume(); } catch { /* gone */ } };

// One latest.yml: { ok, version, name, sha512, releaseDate } or { ok: false, error, empty | offline | unsigned }.
async function readLatest(url, { local, publicKey }) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), YML_TIMEOUT_MS);
  let text;
  try {
    const res = await get(url, ac.signal, local);
    if (res.status === 404) { drain(res); return fail('No release has been published yet.', { empty: true }); }
    if (res.status !== 200) { drain(res); return fail(`GitHub answered ${res.status} for the newest release.`, { offline: true }); }
    if (res.length > MAX_YML) { res.abort(); return fail('latest.yml of the newest release is too large.'); }
    try { text = await readText(res, MAX_YML); } catch (e) { if (/too large/.test(errText(e))) return fail('latest.yml of the newest release is too large.'); throw e; }
  } catch (e) {
    return fail('GitHub could not be reached: ' + (ac.signal.aborted ? 'no answer in 20 s' : errText(e)), { offline: true });
  } finally { clearTimeout(t); }
  const r = parseLatest(text);
  if (!r.version || !r.path || !r.sha512) return fail('latest.yml of the newest release is incomplete.');
  // The version names the release folder of the installer: only a plain version number.
  if (cmpVersion(r.version, '0.0.0') === null) return fail('latest.yml of the newest release has no valid version.');
  // Only a plain installer file name of the same release: never a path or another address.
  if (r.path !== path.basename(r.path) || !/^[\w.-]+\.exe$/i.test(r.path)) return fail('latest.yml names an installer that is not part of the release.');
  // Signed with the release key, or nothing is downloaded: GitHub alone (or whoever controls the account) is not enough.
  if (!sig.verify(r, r[sig.FIELD], publicKey)) return fail(r[sig.FIELD] ? 'The newest release is not signed with the Zot Studio release key. It is ignored.' : 'The newest release has no signature. It is ignored.', { unsigned: true });
  return { ok: true, version: r.version, name: r.path, sha512: r.sha512, releaseDate: r.releaseDate || null };
}

module.exports = { cmpVersion, parseLatest, hostOk, get, readText, drain, readLatest, BAD_HOST };
