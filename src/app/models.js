// Model list helpers. The list itself comes from `zot --list-models-json`; nothing here is hard-coded per model.
export const EFFORT_INFO = {
  off: { label: 'None', hint: 'No extra thinking. Fastest and cheapest, for simple edits.' },
  minimum: { label: 'Minimal', hint: 'Barely any thinking.' },
  low: { label: 'Low', hint: 'Quick answers and small, obvious changes.' },
  medium: { label: 'Medium', hint: 'A good default for everyday work.' },
  high: { label: 'High', hint: 'Thinks carefully. Bugs, refactors, changes across several files.' },
  xhigh: { label: 'Extra high', hint: 'For hard problems. Slower and costs more.' },
  max: { label: 'Max', hint: 'Deepest reasoning the model offers. Slowest and most expensive.' },
};

// What each provider accepts (zot clamps anything a single model does not support).
const EFFORTS = {
  anthropic: ['low', 'medium', 'high', 'xhigh', 'max'],
  'openai-codex': ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
  openai: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
  'openai-responses': ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
  'github-copilot': ['low', 'medium', 'high', 'xhigh'],
  google: ['low', 'medium', 'high'],
  xai: ['low', 'medium', 'high', 'xhigh'],
};
export const effortsFor = (provider, model) => (model && model.reasoning === false ? [] : EFFORTS[provider] || ['off', 'low', 'medium', 'high']);
export const defaultEffort = (provider) => { const e = EFFORTS[provider] || []; return e.includes('high') ? 'high' : e[e.length - 1] || 'medium'; };

const LABELS = {
  anthropic: ['Claude', 'Anthropic'], 'openai-codex': ['ChatGPT', 'Codex subscription'], openai: ['OpenAI', 'API key'], 'openai-responses': ['OpenAI Responses', 'API key'],
  google: ['Gemini', 'Google'], 'github-copilot': ['GitHub Copilot', 'Subscription'], kimi: ['Kimi', 'Moonshot'], xai: ['Grok', 'xAI'], deepseek: ['DeepSeek', 'API key'],
  openrouter: ['OpenRouter', 'Gateway'], ollama: ['Ollama', 'On this computer'], lmstudio: ['LM Studio', 'On this computer'], 'llama.cpp': ['llama.cpp', 'On this computer'], mistral: ['Mistral', 'API key'], groq: ['Groq', 'API key'],
};
const ORDER = ['anthropic', 'openai-codex', 'openai', 'google', 'github-copilot'];
const TIER = ['opus', 'fable', 'sol', 'astra', 'pro', 'sonnet', 'terra', 'codex', 'flash', 'haiku', 'luna', 'mini', 'nano'];

const version = (m) => { const x = /(\d+(?:\.\d+)?)/.exec(String(m.name || m.id).replace(/\d{6,}/g, '')); return x ? parseFloat(x[1]) : 0; };
const tier = (m) => { const n = String(m.name || m.id).toLowerCase(); const i = TIER.findIndex(t => n.includes(t)); return i < 0 ? 99 : i; };
export const ctxLabel = (n) => (!n ? '' : n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : `${Math.round(n / 1000)}k`);

export function groupModels(models) {
  const by = new Map();
  for (const m of Array.isArray(models) ? models : []) {
    if (!m || !m.provider || !m.id) continue;
    if (!by.has(m.provider)) by.set(m.provider, []);
    by.get(m.provider).push({ ...m, name: m.name || m.id });
  }
  const groups = [...by.entries()].map(([id, list]) => {
    list.sort((a, b) => (version(b) - version(a)) || (tier(a) - tier(b)) || a.name.localeCompare(b.name));
    list.forEach((m, i) => { m.older = i >= 5; });
    return { id, label: (LABELS[id] || [id])[0], note: (LABELS[id] || ['', ''])[1], models: list };
  });
  groups.sort((a, b) => { const x = ORDER.indexOf(a.id), y = ORDER.indexOf(b.id); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.label.localeCompare(b.label); });
  return groups;
}
export const findModel = (models, provider, id) => (Array.isArray(models) ? models : []).find(m => m.provider === provider && m.id === id) || null;
export const modelName = (models, provider, id) => { const m = findModel(models, provider, id); return m ? m.name || m.id : id || 'Choose a model'; };
export const groupClass = (provider) => (provider === 'anthropic' ? 'claude' : /openai|codex|copilot/.test(provider || '') ? 'openai' : provider === 'google' ? 'gemini' : 'other');
