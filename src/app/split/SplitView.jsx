// Split view: the chat panes of the main window. With one pane nothing here is visible (the frames are
// display: contents), so the window looks exactly as before. A pointer press or keyboard focus inside a pane focuses it
// in the capture phase; every pane body is the same React tree, so the click that focuses also lands.

import { X } from 'lucide-react';
import { I, ZMark } from '../../ui/ui.jsx';
import './split.css';

function Mark({ project }) {
  if (!project) return null;
  return <span className="pmark sm" style={{ '--h': project.hue }}>{(project.name || '?')[0].toUpperCase()}</span>;
}

export default function SplitView({ layout, visible, info, onFocus, onClose, children }) {
  const multi = layout.panes.length > 1;
  const folded = multi && visible.length < layout.panes.length;
  return (
    <div className={`panes${multi ? ' multi' : ''}`} data-count={layout.panes.length}>
      {folded && (
        <div className="pane-tabs" role="tablist" aria-label="Chats in split view">
          {layout.panes.map(p => {
            const d = info(p);
            const on = p.id === layout.focus;
            return (
              <button key={p.id} role="tab" aria-selected={on} className={`pane-tab${on ? ' on' : ''}`} data-testid="pane-tab" data-pane={p.id}
                title={d.project ? `${d.project.name} / ${d.title}` : d.title} onClick={() => onFocus(p.id)}>
                <Mark project={d.project} /><span className="pane-tab-t">{d.title}</span>
                {d.running && <ZMark s={12} still={on} paused={!!(d.chat && d.chat.run && d.chat.run.paused)} />}
              </button>
            );
          })}
        </div>
      )}
      <div className="panes-row">
        {layout.panes.map(p => {
          const focused = p.id === layout.focus;
          const shown = visible.includes(p.id);
          const d = multi ? info(p) : null;
          return (
            <section key={p.id} className={`pane${focused ? ' focused' : ''}`} data-pane={p.id} data-focused={focused ? 'true' : 'false'} hidden={!shown}
              aria-label={d ? `${d.project ? d.project.name + ': ' : ''}${d.title}` : undefined}
              onPointerDownCapture={() => { if (!focused) onFocus(p.id); }} onFocusCapture={() => { if (!focused) onFocus(p.id); }}>
              {d && (
                <div className="pane-head">
                  <Mark project={d.project} />
                  {d.project && <span className="pane-proj">{d.project.name}</span>}
                  <span className="pane-title" title={d.title}>{d.title}</span>
                  {d.running && <ZMark s={13} still={focused} paused={!!(d.chat && d.chat.run && d.chat.run.paused)} />}
                  <button className="ibtn sm pane-close" data-testid="pane-close" title="Close this pane. zot keeps working." aria-label="Close this pane. zot keeps working."
                    onClick={(e) => { e.stopPropagation(); onClose(p.id); }}><I i={X} s={13} /></button>
                </div>
              )}
              <div className="center">{children(p, focused)}</div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
