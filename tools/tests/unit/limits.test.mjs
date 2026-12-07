// cfg:limits: subscription usage windows. Fake auth.json in a temp home and a stand-in fetch, never the network.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const z = require('../../../electron/services/zotcfg.cjs');

let n = 0, fails = 0;
const ok = (name, cond, info) => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== undefined ? ' [' + info + ']' : ''}`); };
const SECRET_A = 'sk-ant-oat01-ZZSECRETZZ' + 'a'.repeat(60);
const SECRET_O = 'eyJZZSECRETZZ' + 'b'.repeat(80);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zot-studio-test-limits-'));
const home = path.join(tmp, 'zot-home');
fs.mkdirSync(home, { recursive: true });
const writeAuth = (j) => fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify(j));
const claude = { five_hour: { utilization: 12.4, resets_at: '2026-11-29T03:00:00+00:00' }, seven_day: { utilization: 43, resets_at: '2026-12-04T23:00:00.029684+00:00' }, seven_day_opus: null,
  limits: [{ kind: 'weekly_all', group: 'weekly', percent: 43 }, { kind: 'weekly_scoped', group: 'weekly', percent: 52, resets_at: '2026-12-04T23:00:00+00:00', scope: { model: { display_name: 'Fable' } }, is_active: true }] };
const chatgpt = { plan_type: 'plus', email: 'someone@example.com', rate_limit: { primary_window: { used_percent: 7, limit_window_seconds: 18000, reset_at: 1795924672 }, secondary_window: { used_percent: 31, limit_window_seconds: 604800, reset_at: 1796511472 } } };
const calls = [];
const fakeFetch = (mode) => async (url, init) => {
  calls.push({ url, auth: init.headers.Authorization });
  if (mode === 'down') throw new Error('ECONNREFUSED');
  if (mode === 'expired') return { status: 401, text: async () => '{"error":"invalid token ' + SECRET_A + '"}' };
  const body = url.includes('anthropic') ? claude : chatgpt;
  return { status: 200, text: async () => JSON.stringify(body) };
};
const run = (mode, extra) => z.limits({ refresh: true }, { home, fetch: fakeFetch(mode), ...(extra || {}) });

try {
  writeAuth({ anthropic: { oauth: { access_token: SECRET_A } }, openai: { oauth: { access_token: SECRET_O, account_id: 'acc-1' } }, google: { api_key: 'AIzaZZSECRETZZ' } });
  let r = await run('ok');
  const c = r.accounts.find(a => a.provider === 'anthropic'), g = r.accounts.find(a => a.provider === 'openai-codex');
  ok('both subscriptions are listed, API keys are not', r.ok && r.accounts.length === 2 && !!c && !!g, JSON.stringify(r.accounts.map(a => a.provider)));
  ok('Claude: 5-hour, weekly and the per-model weekly limit', c && c.windows.map(w => `${w.label}=${w.percent}`).join('|') === '5-hour limit=12|Weekly limit, all models=43|Weekly limit, Fable=52', c && JSON.stringify(c.windows));
  ok('Claude: reset times are ISO dates', c && c.windows.every(w => w.resetsAt && !Number.isNaN(Date.parse(w.resetsAt))));
  ok('ChatGPT: 5-hour and weekly from the window lengths', g && g.windows.map(w => `${w.label}=${w.percent}`).join('|') === '5-hour limit=7|Weekly limit=31', g && JSON.stringify(g.windows));
  ok('ChatGPT: plan shown, e-mail not passed on', g && g.plan === 'plus' && !JSON.stringify(r).includes('someone@example.com'));
  ok('each provider got only its own token', calls.some(x => x.url.includes('anthropic') && x.auth === `Bearer ${SECRET_A}`) && calls.some(x => x.url.includes('chatgpt') && x.auth === `Bearer ${SECRET_O}`) && calls.length === 2);
  ok('no token in the result', !/ZZSECRETZZ/.test(JSON.stringify(r)));

  r = await run('expired');
  ok('expired sign-in: a plain message, no token echoed back', r.ok && r.accounts.every(a => a.windows.length === 0 && /expired/.test(a.error)) && !/ZZSECRETZZ/.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 200));
  r = await run('down');
  ok('no network: a plain message per account', r.ok && r.accounts.every(a => /internet/.test(a.error)), JSON.stringify(r).slice(0, 200));

  writeAuth({ google: { api_key: 'x' } });
  calls.length = 0;
  r = await run('ok');
  ok('no subscription: empty list, no request made', r.ok && r.accounts.length === 0 && calls.length === 0);
  fs.writeFileSync(path.join(home, 'auth.json'), '{ broken');
  r = await run('ok');
  ok('unreadable auth.json: clear error, file untouched', !r.ok && fs.readFileSync(path.join(home, 'auth.json'), 'utf8') === '{ broken');

  r = await z.limits({ refresh: true }, { home, testing: true });
  ok('test mode without a stand-in never calls a provider', r.ok && r.testing === true && r.accounts.length === 0);

  ok('odd shapes from the provider never throw', (() => { try { z.claudeWindows(null); z.claudeWindows({ limits: 'x', five_hour: { utilization: 'abc' } }); z.chatgptWindows({ rate_limit: { primary_window: {} } }); return true; } catch { return false; } })());
  ok('values are clamped to 0..100', z.claudeWindows({ seven_day: { utilization: 140 } })[0].percent === 100 && z.chatgptWindows({ rate_limit: { primary_window: { used_percent: -5, limit_window_seconds: 18000 } } })[0].percent === 0);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`SUMMARY ${n - fails}/${n} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
