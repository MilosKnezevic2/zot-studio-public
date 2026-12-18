// @ts-check
// The API registry: one table of channels and the single path every request takes (checks, test-mode blocks, handler call).
'use strict';

// Channels that reach GitHub, the network or other programs: switched off while automated tests run.
const TEST_BLOCKED = new Set(['gh:createRepo', 'gh:connectRepo', 'gh:createPr', 'gh:mergePr', 'gh:login', 'git:push', 'git:sync', 'git:pull', 'git:fetch', 'git:clone', 'git:setRemote', 'procs:kill', 'cfg:login', 'app:installZot']);

/** @param {unknown} msg */
function clean(msg) { return String(msg || 'Something went wrong').replace(/\s+at .*$/s, '').slice(0, 600); }

// Payload keys that could reach an object's prototype are removed before any handler sees them.
/**
 * @param {any} v any JSON-like value, cleaned in place
 * @param {number} [depth]
 * @returns {any}
 */
function stripProto(v, depth = 0) {
  if (!v || typeof v !== 'object' || depth > 64) return v;
  if (Array.isArray(v)) { for (let i = 0; i < v.length && i < 100000; i++) v[i] = stripProto(v[i], depth + 1); return v; }
  if (Object.prototype.hasOwnProperty.call(v, '__proto__')) delete v.__proto__;
  for (const k of Object.keys(v)) v[k] = stripProto(v[k], depth + 1);
  return v;
}

/**
 * @typedef {'ipc' | 'remote'} Transport
 * @typedef {{ transport: Transport, window?: unknown, device?: unknown }} Caller
 * @typedef {'no' | 'read' | 'write'} RemoteLevel
 * @typedef {(payload: any, caller?: Caller) => unknown} Handler
 * @typedef {{ handler: Handler, input?: unknown, remote?: RemoteLevel }} Spec
 * @typedef {{ channel: string, hasSchema: boolean, remote: RemoteLevel }} ListEntry
 * @typedef {{ safeParse: (value: unknown) => { success: true, data: any } | { success: false, error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>, code: string }> } } }} Schema
 * @typedef {'report' | 'enforce'} SchemaMode
 * @typedef {{
 *   define: (channel: string, spec: Spec) => void,
 *   handle: (channel: string, fn: Handler) => void,
 *   invoke: (channel: unknown, payload?: unknown, caller?: Caller) => Promise<any>,
 *   useSchemas: (map: Record<string, { input?: Schema, remote?: RemoteLevel }>, opts?: { mode?: SchemaMode }) => void,
 *   list: () => ListEntry[],
 * }} Registry
 */

/**
 * @param {{
 *   testing: boolean, env: Record<string, string | undefined>,
 *   log: (...args: unknown[]) => void, sizeOf: (v: unknown) => number,
 * }} deps
 * @returns {Registry}
 */
function createRegistry({ testing, env, log, sizeOf }) {
  /** @type {Map<string, { handler: Handler, input?: unknown, remote: RemoteLevel }>} */
  const specs = new Map();
  // Each channel keeps the mode of the call that attached it: maps are attached one by one, each switched to enforce on its own.
  /** @type {Map<string, { input?: Schema, remote?: RemoteLevel, mode: SchemaMode }>} */
  const schemas = new Map();

  /** @type {Registry['define']} */
  function define(channel, spec) {
    if (specs.has(channel)) { log('duplicate handler ignored:', channel); return; }
    // Fail closed: a channel nobody marked for remote callers does not exist for them.
    /** @type {unknown} */
    const remote = spec.remote === undefined ? 'no' : spec.remote;
    if (remote !== 'no' && remote !== 'read' && remote !== 'write') { log('invalid remote value ignored:', channel); return; }
    const fromMap = schemas.get(channel);
    specs.set(channel, { handler: spec.handler, input: spec.input, remote: fromMap && fromMap.remote ? fromMap.remote : remote });
  }
  /** @type {Registry['handle']} */
  function handle(channel, fn) { define(channel, { handler: fn }); }

  // Automated runs click at random: they must never reach GitHub, the network or other programs.
  /** @param {string} channel @param {unknown} payload */
  function testBlocked(channel, payload) {
    if (!testing || env.ZOT_STUDIO_ALLOW_LIVE) return false;
    /** @type {any} */
    const p = payload && typeof payload === 'object' ? payload : {};
    // ZOT_STUDIO_ALLOW_LOCAL_GIT: scripted tests that use local folders as remotes may push, pull and fetch.
    const localGit = !!env.ZOT_STUDIO_ALLOW_LOCAL_GIT && /^git:(push|sync|pull|fetch|setRemote)$/.test(channel);
    // Commit-and-push and deleting a branch online also reach the network.
    const netWrite = !env.ZOT_STUDIO_ALLOW_LOCAL_GIT && ((channel === 'git:commit' && p.push) || (channel === 'git:deleteBranch' && p.remote));
    return (TEST_BLOCKED.has(channel) && !localGit) || netWrite || (channel === 'projects:create' && (p.mode === 'clone' || (p.github && p.github !== 'none')));
  }

  // One line per mismatch: channel, then path:code pairs (5 at most). Never a value: payloads can hold secrets and prompts.
  /** @param {string} channel @param {ReadonlyArray<{ path: ReadonlyArray<PropertyKey>, code: string }>} issues */
  function logMismatch(channel, issues) {
    const parts = issues.slice(0, 5).map((i) => {
      // Record keys come from the person: only plain characters, and short.
      const p = i.path.map((k) => String(k).replace(/[^\w-]/g, '?').slice(0, 40)).join('.');
      return `${p || '(root)'}:${i.code}`;
    });
    log(`SCHEMA MISMATCH ${channel} ${parts.join(',')}`);
  }

  /** @type {Registry['invoke']} */
  async function invoke(channel, payload, caller) {
    if (typeof channel !== 'string' || channel.length > 80) return { ok: false, error: 'Not allowed.' };
    try { stripProto(payload); } catch { return { ok: false, error: 'That request could not be read.' }; }
    if (testBlocked(channel, payload)) return { ok: false, error: 'Switched off in automated tests.', testBlocked: true };
    // ui:set values are written into the state file on every save: a huge one (50 MB) would make every later save slow.
    // The UI only stores small things there (the last project, the last folder).
    if (channel === 'ui:set' && payload && typeof payload === 'object') {
      let size = 0;
      try { size = sizeOf(/** @type {{ value?: unknown }} */ (payload).value); } catch { size = Infinity; }
      if (size > 64 * 1024) return { ok: false, error: 'That value is too large to remember.' };
    }
    const spec = specs.get(channel);
    if (!spec || (spec.remote === 'no' && caller && caller.transport === 'remote')) {
      return { ok: false, error: `This part of Zot Studio is not available (${String(channel).slice(0, 40)}).`, missing: true };
    }
    // The schema check sits after the missing/remote check on purpose: an unknown channel or one a remote caller may not
    // use answers `missing`, never `invalid`. A missing or non-object payload is {} before it is parsed.
    let arg = payload && typeof payload === 'object' ? payload : {};
    const schema = (schemas.get(channel) || {}).input || spec.input;
    if (schema) {
      const mode = (schemas.get(channel) || { mode: 'report' }).mode;
      /** @type {ReturnType<Schema['safeParse']>} */
      let res;
      try { res = /** @type {Schema} */ (schema).safeParse(arg); } catch { res = { success: false, error: { issues: [{ path: [], code: 'schema_threw' }] } }; }
      if (!res.success) {
        logMismatch(channel, res.error.issues);
        if (mode === 'enforce') return { ok: false, error: 'That request is not valid.', invalid: true };
      } else if (mode === 'enforce') arg = res.data;
    }
    try {
      const r = await spec.handler(arg, caller);
      return r === undefined || r === null ? { ok: true } : r;
    } catch (err) {
      log(`handler ${channel} failed`, err);
      const e = /** @type {{ message?: unknown } | null | undefined} */ (err);
      return { ok: false, error: clean(e && e.message) };
    }
  }

  // Additive: a map may come before or after the channels are defined and never removes an earlier map. A channel attached
// twice keeps the first entry (schema, remote level and mode). A remote level in a map wins over the one in define().
  /** @type {Registry['useSchemas']} */
  function useSchemas(map, opts) {
    /** @type {SchemaMode} */
    const mode = opts && opts.mode === 'enforce' ? 'enforce' : 'report';
    if (opts && opts.mode && opts.mode !== 'enforce' && opts.mode !== 'report') log('unknown schema mode, using report:', String(opts.mode).slice(0, 20));
    for (const [channel, e] of Object.entries(map || {})) {
      if (e.remote !== undefined && e.remote !== 'no' && e.remote !== 'read' && e.remote !== 'write') { log('invalid remote value ignored:', channel); continue; }
      if (schemas.has(channel)) { log('duplicate schema ignored:', channel); continue; }
      schemas.set(channel, { input: e.input, remote: e.remote, mode });
      const spec = specs.get(channel);
      if (spec && e.remote) spec.remote = e.remote;
    }
  }

  /** @type {Registry['list']} */
  function list() {
    return [...specs.entries()].map(([channel, s]) => ({ channel, hasSchema: !!s.input || !!(schemas.get(channel) || {}).input, remote: s.remote }))
      .sort((a, b) => (a.channel < b.channel ? -1 : a.channel > b.channel ? 1 : 0));
  }

  return { define, handle, invoke, useSchemas, list };
}

module.exports = { createRegistry };
