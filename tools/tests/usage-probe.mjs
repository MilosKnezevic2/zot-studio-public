// Lead, read only: asks Anthropic and OpenAI for the subscription usage windows with the sign-in zot already holds.
// No model call (costs nothing). Never prints a token: only status codes, key names and the usage numbers.
import fs from 'fs';
import path from 'path';
const auth = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'zot', 'auth.json'), 'utf8'));
const show = (label, status, body) => {
  let j = null; try { j = JSON.parse(body); } catch { /* not json */ }
  console.log(`\n== ${label}: HTTP ${status}`);
  if (!j) { console.log(String(body).slice(0, 300).replace(/[A-Za-z0-9_-]{40,}/g, '***')); return; }
  console.log(JSON.stringify(j, (k, v) => (typeof v === 'string' && v.length > 60 ? v.slice(0, 20) + '…' : v), 1).slice(0, 2500));
};
const a = auth.anthropic && auth.anthropic.oauth;
if (a) {
  console.log('anthropic token expiry', a.expiry, 'expired:', Date.parse(a.expiry) < Date.now());
  try {
    const r = await fetch('https://api.anthropic.com/api/oauth/usage', { headers: { Authorization: `Bearer ${a.access_token}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'zot-studio' } });
    show('anthropic /api/oauth/usage', r.status, await r.text());
  } catch (e) { console.log('anthropic request failed', e.message); }
}
const o = auth.openai && auth.openai.oauth;
if (o) {
  console.log('\nopenai token expiry', o.expiry, 'expired:', Date.parse(o.expiry) < Date.now());
  try {
    const r = await fetch('https://chatgpt.com/backend-api/wham/usage', { headers: { Authorization: `Bearer ${o.access_token}`, 'ChatGPT-Account-Id': o.account_id || '', 'User-Agent': 'zot-studio' } });
    show('openai /backend-api/wham/usage', r.status, await r.text());
  } catch (e) { console.log('openai request failed', e.message); }
}
