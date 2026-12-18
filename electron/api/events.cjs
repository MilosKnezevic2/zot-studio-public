// @ts-check
// The event hub: services emit here, transports subscribe; one failing subscriber never stops the others.
'use strict';

/**
 * @typedef {(channel: string, payload?: unknown) => void} EventListener
 * @typedef {{ emit: (channel: string, payload?: unknown) => void, subscribe: (fn: EventListener) => () => void }} Events
 */

/**
 * @param {{ log: (...args: unknown[]) => void }} deps
 * @returns {Events}
 */
function createEvents({ log }) {
  /** @type {Set<EventListener>} */
  const subs = new Set();
  /** @type {Map<string, number>} */
  const lastLogged = new Map();

  /** @type {Events['emit']} */
  function emit(channel, payload) {
    for (const fn of [...subs]) {
      try { fn(channel, payload); } catch (e) {
        const now = Date.now();
        if (now - (lastLogged.get(channel) || 0) >= 60000) { lastLogged.set(channel, now); log(`event subscriber failed (${channel})`, e); }
      }
    }
  }
  /** @type {Events['subscribe']} */
  function subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; }

  return { emit, subscribe };
}

module.exports = { createEvents };
