// Demo data for the Settings window of the Zot Studio mockup. No secrets live here and none are ever stored.

export const STORE_KEY = 'zs.settings.v1';
export const ZOT_HOME = 'C:\\Users\\you\\AppData\\Local\\zot';
export const AUTH_FILE = `${ZOT_HOME}\\auth.json`;
export const ME = 'Sam Taylor';

/* ------------------------------------------------------------ navigation */
// kw = extra words the search field should find inside the section (row labels, synonyms).
export const SECTIONS = [
  { id: 'accounts', group: 'Account', title: 'Accounts & sign-in', desc: 'Connect the AI subscriptions and API keys your chats run on.',
    kw: 'login logout sign in sign out provider claude anthropic chatgpt openai codex github copilot kimi xai grok gemini google openrouter deepseek mistral groq ollama lm studio llama.cpp bedrock vertex azure custom provider api key subscription gh more providers local servers cloud' },
  { id: 'models', group: 'Account', title: 'Models & defaults', desc: 'Which model new chats start with and what happens when it fails.',
    kw: 'default model default effort reasoning fallback model model shortcuts ctrl+1 hide providers speculative show reasoning auto-compact threshold context' },
  { id: 'skills', group: 'Agent', title: 'Skills', desc: 'Reusable instruction sets zot loads on demand.',
    kw: 'skill add skill installed built-in user project arsenal project-bootstrap write-zot-extension write-zot-themes seo-audit responsive-check wcag-review release-notes skill_exclude' },
  { id: 'mcp', group: 'Agent', title: 'MCP servers', desc: 'External tool servers zot can call, with per-tool control.',
    kw: 'mcp server add server stdio http github playwright context7 figma postgres restart log tools env' },
  { id: 'tools', group: 'Agent', title: 'Tools & permissions', desc: 'What zot may do on its own and what needs your approval.',
    kw: 'permission allow ask first block preset careful balanced autonomous read write edit bash powershell glob web search web fetch swarm_spawn jail project folder shell timeout protected paths blocked commands auto-swarm parallel agents codemode skill mcp tools' },
  { id: 'rules', group: 'Agent', title: 'Rules & instructions', desc: 'Standing instructions zot reads at the start of every chat.',
    kw: 'agents.md instruction files global project quality-guard rules goals checks review due review now add rule' },
  { id: 'quality', group: 'Agent', title: 'Quality guard', desc: 'Automatic checks that run after zot changes a web project.',
    kw: 'responsive check devices width sweep ios android macos windows profiles seo senior level accessibility wcag 2.2 aa performance budget lcp cls inp block commit push' },
  { id: 'git', group: 'Workspace', title: 'Git & GitHub safety', desc: 'Guard rails for branches, pushes and merges.',
    kw: 'ask before pushing to main confirm squash merge protected branches branch naming pattern auto-fetch interval commit signing never force-push' },
  { id: 'dev', group: 'Workspace', title: 'Dev server & preview', desc: 'How Studio starts and shows your local site.',
    kw: 'port range auto-start lan address qr browser engines chromium webkit gecko cross-browser device set' },
  { id: 'appearance', group: 'Workspace', title: 'Appearance', desc: 'Theme, density and language of the app.',
    kw: 'theme dark light density comfortable compact font size reduce motion language english bosanski deutsch' },
  { id: 'notifications', group: 'Workspace', title: 'Notifications', desc: 'When Studio should get your attention.',
    kw: 'task finished needs your approval check failed sound only when window is not focused test notification' },
  { id: 'team', group: 'Company', title: 'Team & security', desc: 'Company policy, secrets protection and the audit log.',
    kw: 'workspace policy managed by your company locked secrets redaction never send .env key files session lock inactivity audit log export telemetry' },
  { id: 'data', group: 'Company', title: 'Data & backup', desc: 'Where chats live and how they are protected.',
    kw: 'chats stored path size auto-save automatic backups back up now restore from backup export all chats crash recovery clear cache delete all local data danger zone' },
  { id: 'keys', group: 'Company', title: 'Keyboard shortcuts', desc: 'The keys that drive Studio.',
    kw: 'shortcut ctrl k palette ctrl n new chat ctrl b sidebar ctrl p lab panel esc stop ctrl 1 models reset to defaults' },
  { id: 'about', group: 'Company', title: 'About & updates', desc: 'Versions, updates and diagnostics.',
    kw: 'version zot cli check for updates update channel stable beta copy system info open logs folder report a problem diagnostics' },
];

/* ------------------------------------------------------------ providers */
// flow: 'browser' = OAuth in the browser, 'device' = device code.
export const SUBSCRIPTIONS = [
  { id: 'anthropic', name: 'Claude', vendor: 'Anthropic', plan: 'Claude Pro / Max', flow: 'browser', hue: 22, demoUser: 'sam@acme.example',
    unlocks: 'Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2' },
  { id: 'openai-codex', name: 'ChatGPT', vendor: 'OpenAI Codex', plan: 'ChatGPT Plus / Pro', flow: 'browser', hue: 160, demoUser: 'sam@acme.example',
    unlocks: 'GPT-6.2 Sol, GPT-6.1 Terra, GPT-5.6 Sol' },
  { id: 'github-copilot', name: 'GitHub Copilot', vendor: 'GitHub', plan: 'Copilot Pro / Business', flow: 'device', hue: 215, demoUser: 'sam-taylor',
    verifyUrl: 'github.com/login/device', unlocks: 'Claude, GPT, Gemini and Grok models enabled for your plan' },
  { id: 'kimi', name: 'Kimi', vendor: 'Moonshot AI', plan: 'Kimi subscription', flow: 'device', hue: 265, demoUser: 'sam@acme.example',
    verifyUrl: 'kimi.com/device', unlocks: 'Kimi K3, Kimi K2.7 Code' },
  { id: 'xai', name: 'xAI', vendor: 'Grok', plan: 'SuperGrok / X Premium', flow: 'device', hue: 0, demoUser: '@samtaylor',
    verifyUrl: 'accounts.x.ai/device', unlocks: 'Grok 4.7, Grok 4.6, Grok 4.5' },
];

export const GH = { id: 'gh', name: 'GitHub', vendor: 'gh CLI', plan: 'Used for Git features', flow: 'device', hue: 215, demoUser: 'sam-taylor', verifyUrl: 'github.com/login/device' };

export const KEY_PROVIDERS = [
  { id: 'anthropic-api', name: 'Anthropic API', env: 'ANTHROPIC_API_KEY', hue: 22, unlocks: 'All Claude models, billed per token' },
  { id: 'openai', name: 'OpenAI API', env: 'OPENAI_API_KEY', hue: 160, unlocks: 'GPT-6.2, GPT-6.1 and GPT-6 models, billed per token' },
  { id: 'google', name: 'Google Gemini', env: 'GEMINI_API_KEY', hue: 215, unlocks: 'Gemini 3.1 Pro, Gemini 3.5 and 3.8 Flash' },
  { id: 'openrouter', name: 'OpenRouter', env: 'OPENROUTER_API_KEY', hue: 250, unlocks: 'Hundreds of models through one gateway' },
  { id: 'deepseek', name: 'DeepSeek', env: 'DEEPSEEK_API_KEY', hue: 225, unlocks: 'DeepSeek V4 models' },
  { id: 'mistral', name: 'Mistral', env: 'MISTRAL_API_KEY', hue: 30, unlocks: 'Mistral and Codestral models' },
  { id: 'groq', name: 'Groq', env: 'GROQ_API_KEY', hue: 12, unlocks: 'Very fast open models' },
];

export const MORE_PROVIDERS = [
  { id: 'openai-responses', name: 'OpenAI Responses', env: 'OPENAI_API_KEY' },
  { id: 'kimi-api', name: 'Kimi API', env: 'KIMI_API_KEY' },
  { id: 'moonshotai', name: 'Moonshot AI', env: 'MOONSHOT_API_KEY' },
  { id: 'moonshotai-cn', name: 'Moonshot AI China', env: 'MOONSHOT_API_KEY' },
  { id: 'xai-api', name: 'xAI API', env: 'XAI_API_KEY' },
  { id: 'cerebras', name: 'Cerebras', env: 'CEREBRAS_API_KEY' },
  { id: 'together', name: 'Together AI', env: 'TOGETHER_API_KEY' },
  { id: 'huggingface', name: 'Hugging Face', env: 'HF_TOKEN' },
  { id: 'fireworks', name: 'Fireworks', env: 'FIREWORKS_API_KEY' },
  { id: 'vercel-ai-gateway', name: 'Vercel AI Gateway', env: 'AI_GATEWAY_API_KEY' },
  { id: 'opencode', name: 'OpenCode Zen', env: 'OPENCODE_API_KEY' },
  { id: 'opencode-go', name: 'OpenCode Go', env: 'OPENCODE_API_KEY' },
  { id: 'zai', name: 'ZAI', env: 'ZAI_API_KEY' },
  { id: 'minimax', name: 'MiniMax', env: 'MINIMAX_API_KEY' },
  { id: 'minimax-cn', name: 'MiniMax China', env: 'MINIMAX_CN_API_KEY' },
  { id: 'xiaomi', name: 'Xiaomi MiMo', env: 'XIAOMI_API_KEY' },
  { id: 'gondola', name: 'Gondola', env: 'GONDOLA_API_KEY' },
  { id: 'yolo-auto', name: 'Yolo-Auto', env: 'YOLO_AUTO_API_KEY' },
  { id: 'cheaperinference', name: 'Cheaper Inference', env: 'CHEAPER_INFERENCE_API_KEY' },
  { id: 'opper', name: 'Opper', env: 'OPPER_API_KEY' },
  { id: 'runcrate', name: 'Runcrate', env: 'RUNCRATE_API_KEY' },
  { id: 'cloudgpu', name: 'CloudGPU', env: 'CLOUDGPU_API_KEY' },
  { id: 'uberllm', name: 'UberLLM', env: 'UBERLLM_API_KEY' },
];

export const LOCAL_PROVIDERS = [
  { id: 'ollama', name: 'Ollama', hue: 200, defUrl: 'http://localhost:11434', unlocks: 'Models installed in Ollama on this computer', note: 'No sign-in needed. Studio only needs the server address.' },
  { id: 'lmstudio', name: 'LM Studio', hue: 280, defUrl: 'http://localhost:1234', unlocks: 'Models loaded in LM Studio', note: 'The server does not have to be online to save the address.' },
  { id: 'llamacpp', name: 'llama.cpp', hue: 45, defUrl: 'http://127.0.0.1:8080', unlocks: 'Models loaded in the llama.cpp router', note: 'Enter the address without /v1. Start llama-server without a --model flag.' },
];

export const CLOUD_PROVIDERS = [
  { id: 'amazon-bedrock', name: 'Amazon Bedrock', hue: 35, missing: 'AWS_REGION',
    intro: 'Bedrock uses your AWS credentials, not a pasted key. Set these in the environment Studio starts from, then check again.',
    steps: ['set AWS_PROFILE=your-profile', 'set AWS_REGION=us-east-1'] },
  { id: 'google-vertex', name: 'Google Vertex AI', hue: 215, missing: 'GOOGLE_CLOUD_API_KEY',
    intro: 'Vertex uses a Google Cloud API key or your application default credentials.',
    steps: ['set GOOGLE_CLOUD_API_KEY=your-key'] },
  { id: 'azure-openai-responses', name: 'Azure OpenAI', hue: 205, missing: 'AZURE_OPENAI_BASE_URL',
    intro: 'Azure needs the key and the address of your own resource.',
    steps: ['set AZURE_OPENAI_API_KEY=your-key', 'set AZURE_OPENAI_BASE_URL=https://your-resource.openai.azure.com'] },
];

export const CUSTOM = { id: 'custom', name: 'Custom provider', hue: 120 };
export const API_FORMATS = [
  { v: 'openai', l: 'OpenAI Chat Completions' },
  { v: 'openai-responses', l: 'OpenAI Responses' },
  { v: 'anthropic', l: 'Anthropic Messages' },
];

export const HIDEABLE_PROVIDERS = [
  { id: 'anthropic', name: 'Anthropic (Claude)' },
  { id: 'openai-codex', name: 'OpenAI Codex (ChatGPT)' },
  { id: 'google', name: 'Google Gemini' },
  { id: 'github-copilot', name: 'GitHub Copilot' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'amazon-bedrock', name: 'Amazon Bedrock' },
  { id: 'google-vertex', name: 'Google Vertex AI' },
];

export const BLANK_ACC = { status: 'out', user: '', last4: '', url: '', lastUsed: '' };

/* ------------------------------------------------------------ tools */
export const TOOLS = [
  { id: 'read', name: 'read', desc: 'Read text files and images.' },
  { id: 'glob', name: 'glob', desc: 'Find files by pattern. Honors .gitignore.' },
  { id: 'write', name: 'write', desc: 'Create or overwrite files.' },
  { id: 'edit', name: 'edit', desc: 'Exact replacements in an existing file.' },
  { id: 'bash', name: 'bash', desc: 'Run shell commands. On Windows this is cmd /C.' },
  { id: 'powershell', name: 'powershell', desc: 'Optional native PowerShell tool. Refuses to run while jailed.' },
  { id: 'skill', name: 'skill', desc: 'Load the full text of an installed skill.' },
  { id: 'swarm_spawn', name: 'swarm_spawn', desc: 'Start background sub-agents in the same folder.' },
  { id: 'web_search', name: 'web search', desc: 'Search the web (OpenRouter server tool).' },
  { id: 'web_fetch', name: 'web fetch', desc: 'Download a web page (OpenRouter server tool).' },
  { id: 'mcp', name: 'mcp tools', desc: 'Every tool that comes from an MCP server.' },
  { id: 'codemode', name: 'codemode', desc: 'Let zot call tools from JavaScript scripts.' },
];

export const PRESETS = [
  { id: 'careful', name: 'Careful', desc: 'zot may look, everything else asks first.',
    perms: { read: 'allow', glob: 'allow', write: 'ask', edit: 'ask', bash: 'ask', powershell: 'block', skill: 'allow', swarm_spawn: 'ask', web_search: 'ask', web_fetch: 'ask', mcp: 'ask', codemode: 'block' } },
  { id: 'balanced', name: 'Balanced', desc: 'Edits files freely, asks before running commands.',
    perms: { read: 'allow', glob: 'allow', write: 'allow', edit: 'allow', bash: 'ask', powershell: 'block', skill: 'allow', swarm_spawn: 'allow', web_search: 'allow', web_fetch: 'ask', mcp: 'ask', codemode: 'ask' } },
  { id: 'autonomous', name: 'Autonomous', desc: 'Works without interruptions. Blocked commands still apply.',
    perms: { read: 'allow', glob: 'allow', write: 'allow', edit: 'allow', bash: 'allow', powershell: 'ask', skill: 'allow', swarm_spawn: 'allow', web_search: 'allow', web_fetch: 'allow', mcp: 'allow', codemode: 'allow' } },
];

/* ------------------------------------------------------------ quality */
export const Q_DEVICES = ['iPhone 15', 'Pixel 8', 'iPad', 'MacBook 13', 'Desktop 1920'];
export const Q_OS = ['iOS', 'Android', 'macOS', 'Windows'];
export const ENGINES = [
  { id: 'chromium', name: 'Chromium', sub: 'Chrome, Edge' },
  { id: 'webkit', name: 'WebKit', sub: 'Safari' },
  { id: 'gecko', name: 'Gecko', sub: 'Firefox' },
];

/* ------------------------------------------------------------ rules */
export const AGENT_FILES = [
  { id: 'global', scope: 'Global', note: 'Applies to every chat on this computer.', path: `${ZOT_HOME}\\AGENTS.md`, edited: 'Nov 21', size: '3.1 KB' },
  { id: 'project', scope: 'Project', note: 'Travels with the repository. Wins over global on conflicts.', path: 'C:\\Work\\Clients\\next-clinics\\AGENTS.md', edited: 'Yesterday', size: '5.4 KB' },
];

/* ------------------------------------------------------------ misc tables */
export const AUDIT = [
  { id: 'a1', who: ME, what: 'Signed in to Claude', when: 'Today 09:02' },
  { id: 'a2', who: ME, what: 'Allowed bash once: npm run build', when: 'Today 10:40' },
  { id: 'a3', who: 'zot', what: 'Blocked command: git push --force', when: 'Today 10:44' },
  { id: 'a4', who: ME, what: 'Pushed to protected branch main (confirmed)', when: 'Nov 25, 09:12' },
  { id: 'a5', who: 'Alex Morgan', what: 'Changed workspace policy: telemetry locked off', when: 'Nov 20, 14:30' },
  { id: 'a6', who: 'zot', what: 'Refused to read protected path .env', when: 'Nov 19, 16:05' },
  { id: 'a7', who: ME, what: 'Added MCP server figma', when: 'Nov 18, 11:21' },
];

export const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], what: 'Open the command palette', where: 'Everywhere' },
  { keys: ['Ctrl', 'N'], what: 'New chat', where: 'Everywhere' },
  { keys: ['Ctrl', 'B'], what: 'Show or hide the sidebar', where: 'Everywhere' },
  { keys: ['Ctrl', 'P'], what: 'Show or hide the lab panel', where: 'Everywhere' },
  { keys: ['Ctrl', ','], what: 'Open settings', where: 'Everywhere' },
  { keys: ['Esc'], what: 'Stop the running task or close the open dialog', where: 'Chat' },
  { keys: ['Enter'], what: 'Send the message', where: 'Composer' },
  { keys: ['Shift', 'Enter'], what: 'New line in the message', where: 'Composer' },
  { keys: ['Ctrl', '1..9'], what: 'Switch to the model in that shortcut slot', where: 'Composer' },
  { keys: ['Ctrl', 'O'], what: 'Expand or collapse tool output', where: 'Chat' },
  { keys: ['Ctrl', 'Shift', 'G'], what: 'Open the Git panel', where: 'Everywhere' },
];

export const LANGS = [
  { v: 'en', l: 'English' },
  { v: 'bs', l: 'Bosanski' },
  { v: 'de', l: 'Deutsch' },
];

export const POLICY_TIP = {
  title: 'Managed by your company',
  what: 'This setting is locked by the workspace policy so it is the same for everyone on the team.',
  when: 'Ask your workspace admin (Alex Morgan) if it needs to change.',
  risk: 'safe',
};

/* ------------------------------------------------------------ defaults */
const accounts = {};
for (const p of [...SUBSCRIPTIONS, GH, ...KEY_PROVIDERS, ...MORE_PROVIDERS, ...LOCAL_PROVIDERS]) accounts[p.id] = { ...BLANK_ACC };
accounts.anthropic = { ...BLANK_ACC, status: 'in', user: 'sam@acme.example', lastUsed: '2 min ago' };
accounts['openai-codex'] = { ...BLANK_ACC, status: 'expired', user: 'sam@acme.example', lastUsed: '9 days ago' };
accounts.gh = { ...BLANK_ACC, status: 'in', user: 'sam-taylor', lastUsed: '10 min ago' };
accounts.google = { ...BLANK_ACC, status: 'in', last4: '7Qd2', lastUsed: 'Yesterday' };
accounts.ollama = { ...BLANK_ACC, status: 'in', url: 'http://localhost:11434', lastUsed: 'Nov 20' };

const tool = (id, desc, on = true) => ({ id, desc, on });

export const DEFAULTS = {
  accounts,
  custom: { status: 'out', name: '', baseUrl: '', api: 'openai', last4: '' },
  models: { def: 'claude-opus-5-5', effort: 'high', fallback: 'claude-sonnet-5-5', showReasoning: false, autoCompact: '85', hideSpeculative: false },
  shortcuts: ['claude-opus-5-5', 'claude-sonnet-5-5', 'gpt-6.2-sol', '', '', '', '', '', ''],
  disabledProviders: [],
  skills: [
    { id: 'arsenal', name: 'arsenal', source: 'user', on: true, path: 'C:\\Users\\you\\.claude\\skills\\arsenal\\SKILL.md', tools: ['read', 'bash'],
      desc: 'Look up, add, remove or re-verify development tools in the personal catalogue.' },
    { id: 'project-bootstrap', name: 'project-bootstrap', source: 'user', on: true, path: 'C:\\Users\\you\\.claude\\skills\\project-bootstrap\\SKILL.md', tools: ['read', 'write', 'bash'],
      desc: 'Set up a new project: interview, pick tools, write hooks, scripts and the accessibility and cookie baseline.' },
    { id: 'write-zot-extension', name: 'write-zot-extension', source: 'built-in', on: true, path: 'Bundled with zot', tools: ['read', 'write'],
      desc: 'Help create a new zot extension (slash command, tool or guard) in any language.' },
    { id: 'write-zot-themes', name: 'write-zot-themes', source: 'built-in', on: true, path: 'Bundled with zot', tools: ['read', 'write'],
      desc: 'Help create, install or package zot themes.' },
    { id: 'seo-audit', name: 'seo-audit', source: 'user', on: true, path: `${ZOT_HOME}\\skills\\seo-audit\\SKILL.md`, tools: ['read', 'glob', 'bash'],
      desc: 'Senior-level SEO pass: titles, meta, headings, structured data, hreflang, sitemap and Core Web Vitals.' },
    { id: 'responsive-check', name: 'responsive-check', source: 'project', on: true, path: '.zot\\skills\\responsive-check\\SKILL.md', tools: ['read', 'bash'],
      desc: 'Sweep every width from 320 to 2560 px and report overflow, clipped text and broken grids.' },
    { id: 'wcag-review', name: 'wcag-review', source: 'project', on: true, path: '.zot\\skills\\wcag-review\\SKILL.md', tools: ['read', 'glob'],
      desc: 'Review a page against WCAG 2.2 AA: contrast, focus order, target size and alt texts.' },
    { id: 'release-notes', name: 'release-notes', source: 'user', on: false, path: `${ZOT_HOME}\\skills\\release-notes\\SKILL.md`, tools: ['read', 'bash'],
      desc: 'Write customer-friendly release notes from the commits since the last tag.' },
  ],
  mcp: [
    { id: 'github', name: 'github', transport: 'http', target: 'https://api.githubcopilot.com/mcp/', status: 'running', error: '', on: true, needsAuth: false, env: ['GITHUB_TOKEN'],
      tools: [tool('search_code', 'Search code across repositories'), tool('get_pull_request', 'Read a pull request'), tool('create_pull_request', 'Open a pull request'), tool('list_issues', 'List issues'), tool('merge_pull_request', 'Merge a pull request', false)] },
    { id: 'playwright', name: 'playwright', transport: 'stdio', target: 'npx -y @playwright/mcp@latest', status: 'running', error: '', on: true, needsAuth: false, env: [],
      tools: [tool('browser_navigate', 'Open a URL in a real browser'), tool('browser_snapshot', 'Read the accessibility tree'), tool('browser_click', 'Click an element'), tool('browser_take_screenshot', 'Take a screenshot')] },
    { id: 'context7', name: 'context7', transport: 'http', target: 'https://mcp.context7.com/mcp', status: 'running', error: '', on: true, needsAuth: false, env: [],
      tools: [tool('resolve-library-id', 'Find a library'), tool('get-library-docs', 'Fetch current docs for a library')] },
    { id: 'figma', name: 'figma', transport: 'http', target: 'https://mcp.figma.com/mcp', status: 'error', error: 'Token expired. Sign in again to reconnect.', on: true, needsAuth: true, env: ['FIGMA_TOKEN'],
      tools: [tool('get_design_context', 'Read a frame as code hints'), tool('get_screenshot', 'Render a frame')] },
    { id: 'postgres', name: 'postgres', transport: 'stdio', target: 'npx -y @modelcontextprotocol/server-postgres', status: 'stopped', error: '', on: false, needsAuth: false, env: ['DATABASE_URL'],
      tools: [tool('query', 'Run a read-only SQL query')] },
  ],
  perms: { ...PRESETS[1].perms },
  agent: { jail: true, shellTimeout: 120, autoSwarm: true, maxAgents: 3 },
  protectedPaths: ['.env', '.env.*', 'auth.json', '**/secrets/**', '**/*.pem'],
  blockedCmds: ['git push --force', 'rm -rf', 'format', 'git reset --hard origin'],
  rules: [
    { id: 'r1', goal: 'No horizontal scrolling at any width from 320 to 2560 px.', check: 'Width sweep after every change', since: 'v9' },
    { id: 'r2', goal: 'Every page has one h1, a unique title and a meta description.', check: 'SEO check', since: 'v9' },
    { id: 'r3', goal: 'Text and controls meet WCAG 2.2 AA contrast and target size.', check: 'Accessibility check', since: 'v11' },
    { id: 'r4', goal: 'Secrets never appear in code, commits or chat output.', check: 'Secret scan before commit', since: 'v12' },
    { id: 'r5', goal: 'The project builds and type-checks before a commit is offered.', check: 'Build check', since: 'v12' },
    { id: 'r6', goal: 'Images have alt text, width and height.', check: 'SEO and accessibility checks', since: 'v14' },
  ],
  review: { due: true, last: 'Oct 14', version: 14 },
  quality: { responsive: true, seo: true, a11y: true, sweep: true, sweepFrom: 320, sweepTo: 2560, seoMin: 90, wcag: 'AA', perf: true, lcp: 2.5, cls: 0.1, inp: 200, block: true },
  qDevices: ['iPhone 15', 'Pixel 8', 'iPad', 'Desktop 1920'],
  qOs: ['iOS', 'Android', 'macOS', 'Windows'],
  git: { askMain: true, confirmMerge: true, pattern: '{type}/{ticket}-{slug}', fetch: '5', signing: false, noForce: true },
  branches: ['main', 'release/*'],
  dev: { portFrom: 3000, portTo: 3999, autoStart: true, lan: true },
  engines: ['chromium', 'webkit'],
  ui: { density: 'comfortable', font: 'default', motion: false, lang: 'en' },
  notif: { done: true, approval: true, failed: true, sound: false, unfocused: true },
  team: { redact: true, noEnv: true, lock: '15', telemetry: false },
  data: { backups: true, freq: 'daily', keep: 14, crash: true, cacheMb: 286, sizeMb: 412 },
  backups: [
    { id: 'b1', when: 'Today 03:00', size: '41 MB', kind: 'Automatic' },
    { id: 'b2', when: 'Yesterday 03:00', size: '40 MB', kind: 'Automatic' },
    { id: 'b3', when: 'Nov 25, 17:42', size: '40 MB', kind: 'Manual' },
    { id: 'b4', when: 'Nov 25, 03:00', size: '39 MB', kind: 'Automatic' },
  ],
  about: { channel: 'stable', checked: 'Today 08:30' },
};
