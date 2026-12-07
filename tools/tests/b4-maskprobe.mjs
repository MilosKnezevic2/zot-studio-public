// Probe: realistic places a token sits in an MCP definition, run through zotcfg.mcp(). Prints which ones still
// show the marker (masked as <M> in the output). Temp folder only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const cfg = require(path.join(here, '..', '..', 'electron', 'services', 'zotcfg.cjs'));
const M = ['ZZSECRETZZ', '1234567890'].join('');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test', 'b4-mask-'));
const home = path.join(root, 'home'); fs.mkdirSync(home, { recursive: true });
const cases = {
  'mcp-remote --header': { command: 'npx', args: ['mcp-remote', 'https://x.example/sse', '--header', `Authorization: Bearer ${M}`] },
  '--header=': { command: 'npx', args: ['mcp-remote', 'https://x.example/sse', `--header=Authorization: Bearer ${M}`] },
  '-H': { command: 'npx', args: ['srv', '-H', `X-Api-Key: ${M}`] },
  'Bearer word': { command: 'npx', args: ['srv', 'Bearer', M] },
  '--url=userinfo': { command: 'npx', args: ['srv', `--url=https://u:${M}@h.example/x`] },
  'url fragment': { url: `https://h.example/mcp#access_token=${M}` },
  'arg fragment': { command: 'npx', args: [`https://h.example/mcp#token=${M}`] },
  '--client-secret': { command: 'npx', args: ['srv', '--client-secret', M] },
  '--apikey': { command: 'npx', args: ['srv', '--apikey', M] },
  'single dash -t': { command: 'npx', args: ['srv', '-t', M] },
  'json arg': { command: 'npx', args: ['srv', '--config', `{"apiKey":"${M}"}`] },
  'positional sk-': { command: 'npx', args: ['srv', `sk-ant-${M}`] },
  'command with key': { command: `C:\\tools\\srv.exe --key=${M}` },
  'env style in arg': { command: 'docker', args: ['run', '-e', `GITHUB_TOKEN=${M}`, 'img'] },
  'docker -e NAME then value': { command: 'docker', args: ['run', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN', 'img'] },
  'sse with query key': { url: `https://h.example/sse?api_key=${M}` },
  'pat in path': { url: `https://h.example/mcp/${M}/sse` },
};
fs.writeFileSync(path.join(home, 'mcp.json'), JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(cases).map(([k, v], i) => [`s${i}`, v])) }, null, 2));
const r = await cfg.mcp({}, { home, userHome: root, userData: root, testing: true, env: {} });
const names = Object.keys(cases);
for (const s of r.servers) {
  const label = names[+s.name.slice(1)];
  const shown = JSON.stringify({ command: s.command, args: s.args, url: s.url });
  console.log(`${shown.includes('ZZSECRETZZ') ? 'LEAK ' : 'ok   '} ${label.padEnd(28)} ${shown.split(M).join('<M>').slice(0, 160)}`);
}
fs.rmSync(root, { recursive: true, force: true });
