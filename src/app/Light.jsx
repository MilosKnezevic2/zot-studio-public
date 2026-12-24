// Zot's light: what the window shows while zot works (light.css). It starts at the Send button, washes over the message
// box, then runs around its edge and rises behind the chat. The Z in the chat glows, and the light passes through it and
// on through the status words. A pause freezes all of it in amber where it is. A clean end flashes the edge once; a stop
// or a failure only fades. Everything here is decoration: aria-hidden, never clickable, gone when nothing runs.
import { useEffect, useMemo, useState } from 'react';
import { ZMark, pulseSync, resync } from '../ui/ui.jsx';

const LEAVE_MS = 1600; // the end (fade and flash) is over by then

// '' (nothing on screen) | 'on' | 'cut' (fades) | 'done' (fades and flashes). Another chat (id) never plays this one's end.
// cut is kept from while it ran: the chat forgets that Stop was pressed in the same moment in which the run ends.
function usePhase(id, on, cut) {
  const [st, setSt] = useState({ id, on, cut, end: '' });
  if (st.id !== id || st.on !== on || (on && st.cut !== cut)) setSt({ id, on, cut, end: st.id === id && st.on && !on ? (cut || st.cut ? 'cut' : 'done') : '' });
  useEffect(() => {
    if (!st.end) return undefined;
    const t = setTimeout(() => setSt(s => (s === st ? { ...s, end: '' } : s)), LEAVE_MS);
    return () => clearTimeout(t);
  }, [st]);
  return st.on ? (cut ? 'cut' : 'on') : st.end;
}

/** Around the message box. fresh: the run started a moment ago (the wave from the Send button). */
export function EdgeLight({ on, cut = false, paused = false, fresh = false }) {
  const phase = usePhase('', on, cut);
  if (!phase) return null;
  return (
    <span className={`za ${phase}${paused ? ' paused' : ''}`} aria-hidden="true">
      <span className="za-spill"><span className="za-lap"><i /><i /></span></span>
      <span className="za-edge"><span className="za-lap"><i /><i /><i /></span></span>
      {fresh && <span className="za-wave"><i /></span>}
      {phase === 'done' && <span className="za-done" />}
    </span>
  );
}

/** Behind the chat, rising from the message box. */
export function AirLight({ id, on, cut = false, paused = false }) {
  const phase = usePhase(id, on, cut);
  return phase ? <span className={`za-air ${phase}${paused ? ' paused' : ''}`} aria-hidden="true"><i /><i /><i /></span> : null;
}

/** The Z of the running turn: larger, with a halo. A finished step sends out a ring (red when it failed). */
export function ZCore({ paused = false, beat = 0, bad = false }) {
  const [first] = useState(beat);
  return (
    <span className={`zk${paused ? ' paused' : ''}`} aria-hidden="true">
      <ZMark s={22} paused={paused} beat={beat} bad={bad} />
      {beat !== first && <b key={beat} className={bad ? 'bad' : undefined} />}
    </span>
  );
}

/** What zot does right now. New words roll in; the light passes through them in step with the Z. The lit copy is drawn
    by CSS from data-t, so the text is in the page once. */
export function Status({ text, held = false }) {
  const [st, setSt] = useState({ text, n: 0 });
  if (st.text !== text) setSt({ text, n: st.n + 1 });
  const sync = useMemo(pulseSync, [st.n]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span key={st.n} className={`zs${st.n ? ' roll' : ''}`} style={{ '--zc-sync': sync }} onAnimationStart={resync}>
      {text}{!held && <span className="zs-lit" aria-hidden="true"><span data-t={text} /></span>}
    </span>
  );
}
