import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '../ui/mockup.css';
import '../ui/lab.css';
import '../ui/v4.css';
import { ErrorBoundary } from '../ui/ui.jsx';
import Mockup from './Mockup.jsx';
import Lab from './Lab.jsx';
import { applyTheme, savedThemeId } from '../ui/themes.js';

const isLab = location.hash.startsWith('#lab');
if (isLab) applyTheme(savedThemeId());

// Last line of defence: count anything that slips through so tests (and later, crash reports) can see it.
window.__zsErrors = 0;
window.addEventListener('error', () => { window.__zsErrors++; });
window.addEventListener('unhandledrejection', (e) => { window.__zsErrors++; try { console.error('[studio] unhandled promise: ' + ((e.reason && e.reason.message) || e.reason)); } catch { /* ignore */ } });

createRoot(document.getElementById('root')).render(
  isLab ? <Lab /> : <ErrorBoundary name="Zot Studio" full><Mockup /></ErrorBoundary>,
);
