// @ts-check
// Fakes for the zot update tests: a scripted zot.exe (fake-zot-exe.cs, built once with the compiler Windows ships), zip
// archives like zot's releases, and a server on 127.0.0.1 that answers like GitHub (302 to /dl/...). No network.
// App tests: node tools/tests/zot-fakes.mjs <folder in %TEMP%\zot-studio-test> <port> <installed> <newest> [seconds]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(os.tmpdir(), 'zot-studio-test');

/** @type {Buffer | null} */
let plain = null;
/** @param {string} version @param {string} [mode] @returns {Buffer} the bytes of a zot.exe */
export function fakeExe(version, mode = 'ok') {
  if (!plain) {
    fs.mkdirSync(ROOT, { recursive: true });
    const dir = fs.mkdtempSync(path.join(ROOT, 'fake-zot-exe-'));
    const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    execFileSync(csc, ['/nologo', '/target:exe', '/out:' + path.join(dir, 'z.exe'), path.join(here, 'fake-zot-exe.cs')], { windowsHide: true, timeout: 60000 });
    plain = fs.readFileSync(path.join(dir, 'z.exe'));
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return Buffer.concat([plain, Buffer.from(`ZSV:${version}:${mode};`)]);
}

/** @param {Record<string, Buffer>} files @param {{ store?: boolean }} [o] */
export function makeZip(files, { store } = {}) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name), body = store ? data : zlib.deflateRawSync(data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(store ? 0 : 8, 8);
    h.writeUInt32LE(zlib.crc32(data), 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    parts.push(h, n, body); central.push(c, n);
    at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length / 2, 8); e.writeUInt16LE(central.length / 2, 10);
  e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, e]);
}

/**
 * @typedef {{ files: Map<string, Buffer>, hits: string[], status: number, stall: boolean, redirect: string }} Site
 * @param {number} [port] @returns {Promise<{ url: string, site: Site, server: http.Server, publish: (version: string, exe: Buffer, o?: { sums?: string, zip?: Buffer }) => void }>}
 */
export async function serve(port = 0) {
  /** @type {Site} */
  const site = { files: new Map(), hits: [], status: 200, stall: false, redirect: '' };
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(String(req.url).slice(1));
    if (!name.startsWith('dl/')) { site.hits.push(name); res.writeHead(302, { Location: site.redirect || '/dl/' + name }); return void res.end(); }
    const f = site.files.get(name.slice(3));
    if (site.status !== 200 || !f) { res.writeHead(site.status === 200 ? 404 : site.status); return void res.end(); }
    res.writeHead(200, { 'Content-Length': f.length });
    if (site.stall && name.endsWith('.zip')) return void res.write(f.subarray(0, 100));
    res.end(f);
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', () => r(undefined)));
  return {
    url: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`, site, server,
    publish(version, exe, o = {}) {
      const name = `zot_${version}_windows_amd64.zip`;
      const zip = o.zip || makeZip({ LICENSE: Buffer.from('MIT'), 'README.md': Buffer.from('zot'), 'zot.exe': exe });
      const sum = o.sums || crypto.createHash('sha256').update(zip).digest('hex');
      site.files.clear();
      site.files.set('latest/download/checksums.txt', Buffer.from(`${'0'.repeat(64)}  zot_${version}_linux_amd64.tar.gz\n${sum}  ${name}\n`));
      site.files.set(`download/v${version}/${name}`, zip);
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dirArg, port, installed, newest, seconds] = process.argv.slice(2);
  const dir = path.resolve(dirArg || '');
  if (!dir.toLowerCase().startsWith(ROOT.toLowerCase() + path.sep)) { console.error('refusing: not inside ' + ROOT); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'zot.exe'), fakeExe(installed));
  const s = await serve(+port);
  s.publish(newest, fakeExe(newest));
  console.log(`zot-fakes: ${installed} in ${dir}, ${newest} on ${s.url}`);
  setTimeout(() => process.exit(0), (+seconds || 180) * 1000);
}
