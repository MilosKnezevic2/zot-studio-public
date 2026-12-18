// ESLint for real mistakes only: undefined names, unused names, duplicate keys, unreachable code, broken hook calls.
// No style rules. react-hooks/exhaustive-deps stays off for now: fixing what it reports changes behaviour.
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

const RULES = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-redeclare': 'error',
  'no-self-assign': 'error',
};

export default [
  {
    ignores: [
      '**/node_modules/**', 'dist/**', 'release/**', '.tmp-*/**', 'tools/archive/**', 'tools/tests/out/**',
      // Git-ignored, local-only files: not in the repository, so they must not fail the check.
      '.superpowers/**', 'tools/recon*.mjs', 'tools/cut-panels.mjs', 'tools/steps-*.js',
    ],
  },
  {
    files: ['**/*.{js,jsx,cjs,mjs}'],
    // The code already marks exceptions to rules that are not on yet (exhaustive-deps, no-control-regex); those
    // comments stay for when the rules come, so they are not reported as unused.
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: RULES,
  },
  {
    files: ['electron/**/*.{cjs,js}', 'tools/**/*.cjs', 'tools/tests/unit/fixtures/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    files: ['tools/**/*.mjs', 'vite.config.mjs', 'eslint.config.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
  },
  {
    // Read as text by sitecheck.cjs and run inside the checked page as one function expression.
    files: ['electron/services/audit-inject.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
    rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_|^zotAuditPage$' }] },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: '18.3' } },
    rules: { 'react/jsx-uses-vars': 'error', 'react-hooks/rules-of-hooks': 'error' },
  },
  {
    // The UI reaches the main process only through src/app/api.js, so a second host (a phone) needs one adapter.
    files: ['src/**/*.{js,jsx}'],
    ignores: ['src/app/api.js', 'src/mockup/**'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "MemberExpression[object.name='window'][property.name='zot']",
        message: 'Do not use window.zot here. Import what you need from src/app/api.js.',
      }],
    },
  },
  {
    // App test step files: run inside the app window after tools/tests/lib.js, which defines T; A and B are helpers
    // that a step file sets on window in its first part.
    files: ['tools/tests/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.browser, T: 'readonly', A: 'readonly', B: 'readonly' } },
  },
];
