// The body of a split view pane that is not focused. It returns the same element tree as App.jsx renders for the
// focused chat (ErrorBoundary > Probe, Thread, the task strip slot, Composer with the same key), so when a press focuses
// the pane React keeps the DOM and the press still lands. Called as a function, never as a component, for that reason.
// The focused pane's extras (site quality card, task strip, pushed text) are left out; the checks card is per chat.

import { ErrorBoundary, Probe } from '../../ui/ui.jsx';
import { Thread, Composer, AfterTask } from '../Chat.jsx';

const noop = () => {};

export function otherPaneBody({ pane, d, models, after, disabled, send, stop, pause, unqueue, askZot }) {
  const chat = d.chat;
  if (!pane.chatKey || !chat) {
    return (
      <ErrorBoundary name="This chat" resetKey={pane.chatKey || 'draft'}>
        <Probe id="pane" />
        <div className="scroll"><div className="thread is-new">
          <div className="pane-draft">{pane.chatKey ? 'Opening…' : `New chat in ${d.project ? d.project.name : 'No project'}. Click to write.`}</div>
        </div></div>
      </ErrorBoundary>
    );
  }
  const running = !!chat.run;
  const done = after[chat.key] || {};
  return (
    <ErrorBoundary name="This chat" resetKey={pane.chatKey}>
      <Probe id="pane" />
      <>
        <Thread chat={chat} models={models} onFile={noop} onSub={null} onSettings={noop} onRecheck={noop} onDismissError={noop} onEditResend={noop} onRescue={noop} onLoadEarlier={noop}
          footer={chat.messages.some(m => m.role === 'assistant') && d.project ? (
            <>
              {false}
              <AfterTask checks={done.checks} review={done.review} hasChecks={!!(d.project.settings && Array.isArray(d.project.settings.checks) && d.project.settings.checks.length)}
                onRunChecks={noop} onRunReview={noop} onStop={noop} onAskFix={askZot} />
            </>
          ) : null} />
        <>
          {null}
          <Composer key={chat.cid || chat.key} draftKey={chat.sessionPath || chat.key} running={running} started={chat.run ? chat.run.startedAt : 0}
            cut={!!(chat.stopped || chat.error)} paused={!!(chat.run && chat.run.paused)} onPause={running ? () => pause(chat.key) : null}
            queued={chat.queue || []} onUnqueue={(i) => unqueue(chat.key, i)}
            onSend={(t, a) => (send(chat.key, t, a), true)} onStop={() => stop(chat.key)} openModel={noop}
            provider={chat.provider} model={chat.model} effort={chat.reasoning} models={models} usage={chat.lastUsage} seed={null}
            projectId={d.project ? d.project.id : null} chatKey={chat.key} disabled={disabled} />
        </>
      </>
    </ErrorBoundary>
  );
}
