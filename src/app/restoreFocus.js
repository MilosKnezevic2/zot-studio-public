// Keyboard focus back to the opener when a dialog or menu closes (App.jsx uses it for every overlay).
import { useEffect, useRef } from 'react';

// When a dialog or menu closes, the keyboard focus goes back to what had it before (the button that opened it), so a
// keyboard or screen reader user is not dropped at the top of the page.
// The dialog's own autofocus runs before this effect, so the opener is remembered when it is pressed: the last control
// outside an overlay that got the focus or a click. (focusin alone is not enough: a window without the operating
// system's focus gets no focus events.)
let lastOpener = null;
const inOverlay = (el) => !!(el && el.closest && el.closest('.scrim, .pop, [role=dialog], .modal'));
const remember = (e) => { const t = e.target && e.target.closest ? e.target.closest('button, a[href], input, textarea, [tabindex]') : null; if (t && !inOverlay(t)) lastOpener = t; };
if (typeof window !== 'undefined') { window.addEventListener('focusin', remember, true); window.addEventListener('pointerdown', remember, true); window.addEventListener('click', remember, true); window.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || ((e.ctrlKey || e.metaKey) && /^[kn,]$/i.test(e.key))) remember({ target: document.activeElement }); }, true); }
function opener() {
  const a = document.activeElement;
  if (a && a !== document.body && !inOverlay(a)) return a;
  return lastOpener && lastOpener.isConnected ? lastOpener : null;
}
export function useRestoreFocus(open) {
  const before = useRef(null);
  useEffect(() => {
    if (open) { before.current = opener(); return undefined; }
    const el = before.current;
    before.current = null;
    if (el && el.isConnected && typeof el.focus === 'function') {
      // After the closing render: only when nothing else took the focus meanwhile.
      const t = setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || !a.isConnected) { try { el.focus({ preventScroll: true }); } catch { /* gone */ } } }, 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open]);
}
