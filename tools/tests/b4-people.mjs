// Prepares a "person" for a b4 Settings test BEFORE the app starts:  node b4-people.mjs <person> <test name>
// Writes only below %TEMP%\zot-studio-test\app-<name> (zot-home, user-home) and work-<name>. Never prints a secret.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [person, name] = process.argv.slice(2);
if (!person || !/^[\w-]+$/.test(name || '')) { console.log('usage: b4-people.mjs <person> <test name>'); process.exit(1); }
const ROOT = path.join(os.tmpdir(), 'zot-studio-test');
const profile = path.join(ROOT, `app-${name}`);
const home = path.join(profile, 'zot-home');
const userHome = path.join(profile, 'user-home');
const work = path.join(ROOT, `work-${name}`);
const M = 'ZZSECRETZZ1234567890';   // every fake credential contains this marker
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const j = (f, o, indent = 2) => w(f, JSON.stringify(o, null, indent) + '\n');
const skill = (dir, front, body = '# Steps\n\n1. Do the thing.\n') => w(path.join(dir, 'SKILL.md'), `---\n${front}\n---\n\n${body}`);
for (const d of [path.join(home, 'sessions'), userHome, work]) fs.mkdirSync(d, { recursive: true });

const people = {
  fresh() {},

  // two subscriptions (Claude, ChatGPT) and three API keys (OpenAI, Google, OpenRouter), plus things Studio does not know
  signed() {
    // 4 spaces and CRLF on purpose: a hand-formatted file must keep its look
    w(path.join(home, 'auth.json'), JSON.stringify({
      anthropic: { oauth: { access_token: `${M}-claude-access`, refresh_token: `${M}-claude-refresh`, expires_at: 1900000000 } },
      openai: { api_key: `sk-${M}-openai`, oauth: { access_token: `${M}-chatgpt`, refresh_token: `${M}-chatgpt-r`, account_id: 'acct_1' } },
      google: { api_key: `${M}-google` },
      some_future_field: { keep: ['me', 1, true] },
      additional_api_key_creds: { openrouter: { api_key: `sk-or-${M}` }, mistral: { api_key_command: { program: 'op', args: ['read', `op://x/${M}`], timeout_ms: 5000 } }, 'my-company': { api_key: `${M}-company` } },
    }, null, 4).replace(/\n/g, '\r\n') + '\r\n');
    j(path.join(home, 'mcp-auth.json'), { docs: { access_token: `${M}-mcp-oauth` } });
    w(path.join(home, 'config.json'), JSON.stringify({ provider: 'google', model: 'gemini-test-flash', theme: 'dark', quick_model_shortcuts: [{ slot: 1, provider: 'anthropic', model: 'claude-test-1' }], tui: { input_style: 'box', nested: [1, 2, { a: null }] }, future_flag: true, chat_timestamps: true, tool_render: 'flat', codemode: { enabled: true, mode: 'only', inlineBudget: 3000 } }, null, '\t') + '\n');
    j(path.join(home, 'models.json'), { providers: { 'my-company': { baseUrl: `https://user:${M}@llm.example.com/v1?token=${M}`, api: 'openai', models: [{ id: 'company-llm-v2', name: 'Company LLM v2' }] }, keyless: { baseUrl: 'http://127.0.0.1:9/v1', auth: 'none' } } });
  },

  // every JSON file is broken; each broken file contains the marker, so an error message that quotes the file is caught
  broken() {
    w(path.join(home, 'config.json'), `{ "provider": "anthropic", "model": "claude-test-1", "note": "${M}-cfg",\n  "show_reasoning": tru`);
    w(path.join(home, 'auth.json'), `{ "anthropic": { "api_key": "${M}-auth" }, `);
    w(path.join(home, 'mcp.json'), `{ "mcpServers": { "docs": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer ${M}-mcp" } } }`);
    w(path.join(work, '.zot', 'mcp.json'), '[1, 2, 3]\n');
    w(path.join(home, 'models.json'), '{ nope');
    w(path.join(home, 'skill-pins.json'), '{{{');
    w(path.join(profile, 'audit.log'), 'not json at all\n{ broken\n\n[1,2]\n"x"\n{"noAction":1}\n\u0000\u0001\u0002\n');
  },

  // 60 skills in all six discovery folders, with duplicates and the awkward cases
  skills() {
    const roots = { pz: path.join(work, '.zot', 'skills'), gz: path.join(home, 'skills'), pc: path.join(work, '.claude', 'skills'), gc: path.join(userHome, '.claude', 'skills'), pa: path.join(work, '.agents', 'skills'), ga: path.join(userHome, '.agents', 'skills') };
    let n = 0;
    const add = (root, dir, front, body) => { skill(path.join(roots[root], dir), front, body); n++; };
    // "dupe-all" exists in all six folders: the project .zot copy must win, the other five are shadowed
    for (const r of Object.keys(roots)) add(r, 'dupe-all', `name: dupe-all\ndescription: Copy from ${r}.`);
    add('gz', 'dupe-two', 'name: dupe-two\ndescription: Global zot copy wins over the claude one.');
    add('gc', 'dupe-two', 'name: dupe-two\ndescription: Global claude copy loses.');
    add('gz', 'html-skill', 'name: html-skill\ndescription: "<img src=x onerror=window.__pwned=1> <b>bold</b> description"', '# <script>window.__pwned = 1</script>\n\n<img src=x onerror="window.__pwned=2">\n\n<iframe src="javascript:window.__pwned=3"></iframe>\n\nPlain text after the markup B4-HTML-BODY.\n');
    add('gz', 'block-desc', 'name: block-desc\ndescription: >\n  First line of a folded\n  description that goes on.\nallowed-tools: [read, bash]');
    add('gz', 'manual-only', 'name: manual-only\ndescription: Only when called.\ndisable-model-invocation: true');
    add('gz', 'Nested Path/Deep Skill', 'description: Name comes from the folder path.');
    add('gz', 'no-desc', 'name: no-desc');
    w(path.join(roots.gz, 'no-front', 'SKILL.md'), '# Just a heading, no frontmatter\n'); n++;
    w(path.join(roots.gz, 'unclosed-front', 'SKILL.md'), '---\nname: unclosed-front\ndescription: never closed\n\n# body\n'); n++;
    w(path.join(roots.gz, 'empty-file', 'SKILL.md'), ''); n++;
    // not UTF-8: Latin-1 bytes and a UTF-16 file
    fs.mkdirSync(path.join(roots.gz, 'latin1'), { recursive: true });
    fs.writeFileSync(path.join(roots.gz, 'latin1', 'SKILL.md'), Buffer.concat([Buffer.from('---\nname: latin1\ndescription: caf'), Buffer.from([0xe9, 0x20, 0xfc, 0xff, 0xfe]), Buffer.from(' ok\n---\n\nbody '), Buffer.from([0xc3, 0x28, 0xa0, 0xa1]), Buffer.from('\n')])); n++;
    fs.mkdirSync(path.join(roots.gz, 'utf16'), { recursive: true });
    fs.writeFileSync(path.join(roots.gz, 'utf16', 'SKILL.md'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('---\nname: utf16\ndescription: sixteen\n---\n', 'utf16le')])); n++;
    add('gz', 'long-one', `name: ${'very-long-skill-name-'.repeat(8)}end\ndescription: ${'A very long description without much meaning. '.repeat(30)}`);
    add('gz', '.hidden/secret-skill', 'name: hidden-skill\ndescription: Must not be listed, the folder is hidden.'); n--;
    w(path.join(roots.gz, 'not-a-skill', 'skill.txt'), 'ignored');
    add('pc', 'claude-proj', 'name: claude-proj\ndescription: Project skill in the Claude folder.');
    add('ga', 'agents-global', 'name: agents-global\ndescription: Global skill in the Agents folder.');
    // a skills folder that is a FILE
    fs.rmSync(roots.pa, { recursive: true, force: true }); n--;
    w(roots.pa, 'this is a file where a skills folder should be');
    // link loops: a junction back to the skills root, and one to its own parent
    try { fs.symlinkSync(roots.gz, path.join(roots.gz, 'loop-to-root'), 'junction'); } catch { /* no links here */ }
    fs.mkdirSync(path.join(roots.gz, 'loop-a'), { recursive: true });
    try { fs.symlinkSync(path.join(roots.gz, 'loop-a'), path.join(roots.gz, 'loop-a', 'again'), 'junction'); } catch { /* no links here */ }
    try { fs.symlinkSync(path.join(ROOT, 'no-such-target-b4'), path.join(roots.gz, 'dangling'), 'junction'); } catch { /* no links here */ }
    // a real skill reached through a link (kept outside the skills folders)
    skill(path.join(work, 'elsewhere', 'linked-skill'), 'name: linked-skill\ndescription: Lives elsewhere, linked in.');
    try { fs.symlinkSync(path.join(work, 'elsewhere', 'linked-skill'), path.join(roots.gz, 'linked-skill'), 'junction'); n++; } catch { /* no links here */ }
    // fill up to exactly 60 files that zot would list
    for (let i = 0; n < 60; i++) add(i % 3 === 0 ? 'pz' : i % 3 === 1 ? 'gz' : 'gc', `bulk-${String(i).padStart(2, '0')}`, `name: bulk-${String(i).padStart(2, '0')}\ndescription: Bulk skill number ${i} for searching, needle${i}x.`);
    j(path.join(home, 'config.json'), { provider: 'anthropic', model: 'claude-test-1', skill_exclude: ['~/.claude/skills/bulk-02', 'relative/thing', ''], keep_me: { a: 1 } });
    w(path.join(work, 'b4-skill-count.txt'), String(n));
  },

  // 25 servers: every transport, project overrides, broken entries, secrets in env and headers
  mcp() {
    const user = {}; const proj = {};
    for (let i = 0; i < 8; i++) user[`stdio-${i}`] = { command: 'npx', args: ['-y', `@example/server-${i}`, '--root', 'C:\\Program Files\\Some Dir'], env: { [`TOKEN_${i}`]: `${M}-env-${i}`, PLAIN: 'x' } };
    for (let i = 0; i < 5; i++) user[`http-${i}`] = { url: `https://mcp${i}.example.com/mcp`, headers: { Authorization: `Bearer ${M}-hdr-${i}`, 'X-Api-Key': `${M}-x-${i}` }, requestTimeout: 90 };
    user['sse-old'] = { url: 'https://sse.example.com/events', transport: 'sse', headers: { Authorization: 'Bearer ${SSE_TOKEN}' } };
    user['typed-http'] = { type: 'http', url: `https://user:${M}-urlpw@typed.example.com/mcp?key=${M}-query&plain=${M}-q2` };
    user['streamable'] = { transport: 'streamable-http', url: 'http://127.0.0.1:9999/mcp', oauth: { clientId: 'my-client', clientSecret: `${M}-oauth-secret`, callbackPort: 8765, scopes: ['read'] } };
    user['off-server'] = { command: 'node', args: ['server.js'], enabled: false, exposure: 'direct', toolExposure: { 'issue_*': 'deferred' }, unknownField: { keep: true } };
    user['hidden-one'] = { command: 'uvx', args: ['tool'], exposure: 'hidden' };
    user['arg-secret'] = { command: 'npx', args: ['server', `--api-key=${M}-arg1`, '--token', `${M}-arg2`, `API_KEY=${M}-arg3`, '--port', '8080', '--auth-header', '${REF_OK}', `https://u:${M}-arg4@h.example.com/x?sig=${M}-arg5`], cwd: 'sub' };
    user['my-server'] = { command: 'a' };
    user['my_server'] = { command: 'b' };                       // collides with my-server after normalising
    user['no-def'] = { enabled: true };                          // neither command nor url
    user['bad name!'] = { command: 'x' };
    user['not-an-object'] = 'oops';
    user['shared'] = { command: 'user-version', args: ['u'], env: { SHARED: `${M}-shared` }, exposure: 'direct' };
    user['partial'] = { url: 'https://partial.example.com/mcp', headers: { Authorization: `Bearer ${M}-partial` }, exposure: 'direct' };
    proj['shared'] = { command: 'project-version', args: ['p'] };  // has its own definition: replaces the user entry
    proj['partial'] = { enabled: false };                          // no definition: only adjusts the user entry
    proj['proj-only'] = { url: 'http://localhost:3333/mcp', headers: { 'X-Token': `${M}-proj` } };
    proj['proj-stdio'] = { command: 'python', args: ['-m', 'srv'], env: { PROJ_SECRET: `${M}-projenv` } };
    j(path.join(home, 'mcp.json'), { mcpServers: user, someOtherTopLevel: [1, 2] });
    j(path.join(work, '.zot', 'mcp.json'), { mcpServers: proj, projectNote: 'keep' });
    j(path.join(home, 'mcp-auth.json'), { 'http-0': { access_token: `${M}-mcp-oauth` } });
    w(path.join(work, 'b4-mcp-count.txt'), String(new Set([...Object.keys(user), ...Object.keys(proj)]).size));
  },

  // huge AGENTS.md files, one read-only file. The project is work-<name>\outer\proj so the ancestor file stays inside the test folder.
  rules() {
    const proj = path.join(work, 'outer', 'proj');
    fs.mkdirSync(proj, { recursive: true });
    const line = '- A rule line with ünïcode, emoji 🚀 and <b>markup</b> that must stay text.\n';
    w(path.join(home, 'AGENTS.md'), '# Global rules B4-GLOBAL\n\n' + line.repeat(Math.floor(380 * 1024 / Buffer.byteLength(line))));   // just under the 400 KB limit
    w(path.join(work, 'outer', 'AGENTS.md'), '# Ancestor rules B4-ANCESTOR (read-only file)\n');
    fs.chmodSync(path.join(work, 'outer', 'AGENTS.md'), 0o444);
    w(path.join(proj, 'AGENTS.md'), '# Project rules B4-PROJECT\n' + 'x'.repeat(600 * 1024));                                  // over the limit
    w(path.join(work, 'AGENTS.md'), '');                                                                                           // empty ancestor file: zot skips it
    j(path.join(home, 'auth.json'), { anthropic: { api_key: `${M}-rules` } });
    w(path.join(proj, 'notes.md'), 'not an instruction file\n');
    w(path.join(proj, 'sub', 'AGENTS.md'), '# below the project, not loaded\n');
    try { fs.symlinkSync(path.join(home, 'auth.json'), path.join(work, 'outer', 'linkdir-AGENTS.md'), 'file'); } catch { /* no privilege: reported by the test */ }
  },
};

if (!people[person]) { console.log(`unknown person ${person}`); process.exit(1); }
people[person]();
console.log(`b4-people: prepared "${person}" for ${name}`);
