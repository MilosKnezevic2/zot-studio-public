import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './mockup/mockup.css';
import './mockup/lab.css';
import './mockup/v4.css';
import './app/app.css';
import { ErrorBoundary } from './mockup/ui.jsx';
import { applyTheme, savedThemeId } from './mockup/themes.js';
import App from './app/App.jsx';
import Lab from './app/Lab.jsx';

const isLab = location.hash.startsWith('#lab');
applyTheme(savedThemeId());

// Last line of defence: nothing that goes wrong may fail silently.
window.__zsErrors = 0;
window.addEventListener('error', () => { window.__zsErrors++; });
window.addEventListener('unhandledrejection', (e) => { window.__zsErrors++; try { console.error('[studio] unhandled promise: ' + ((e.reason && e.reason.message) || e.reason)); } catch { /* ignore */ } });
// A file or link dropped anywhere except a drop zone (the composer handles its own) must not open in the window.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => { if (!e.defaultPrevented) { e.preventDefault(); if (e.dataTransfer && type === 'dragover') e.dataTransfer.dropEffect = 'none'; } });

createRoot(document.getElementById('root')).render(
  <ErrorBoundary name={isLab ? 'Preview Lab' : 'Zot Studio'} full>{isLab ? <Lab /> : <App />}</ErrorBoundary>,
);
