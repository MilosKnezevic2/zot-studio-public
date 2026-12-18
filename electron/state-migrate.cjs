// @ts-check
// Saved-state shape: version, defaults, the migrations table and the repair pass (moved out of main.cjs, behaviour unchanged).
'use strict';
const crypto = require('crypto');
const path = require('path');

const STATE_VERSION = 2;
const DEFAULT_STATE = { version: STATE_VERSION, projects: [], chatMeta: {}, settings: {}, zotPath: '', lastChat: null, seeded: false };
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Steps keyed by the version they produce (3 turns a v2 state into v3). Empty while STATE_VERSION is 2.
/** @type {Record<number, (j: any) => any>} */
const MIGRATIONS = {};

/**
 * Brings a loaded file to the newest shape. A step gets a copy and returns the new object, so the input is never changed.
 * A file saved by a newer Studio (future) is returned as it is. A step that does not return an object throws: the caller
 * (loadState) then keeps the files aside instead of loading a half-migrated state.
 * @param {any} json @param {Record<number, (j: any) => any>} [table]
 * @returns {{ state: any, from: number, future: boolean }}
 */
function migrate(json, table = MIGRATIONS) {
  const from = typeof json.version === 'number' && Number.isFinite(json.version) ? json.version : 2;
  if (from > STATE_VERSION) return { state: json, from, future: true };
  const keys = Object.keys(table).map(Number).filter(Number.isFinite);
  const top = keys.length ? Math.max(...keys) : from;
  let state = json;
  for (let n = from + 1; n <= top; n++) {
    const step = table[n];
    if (typeof step !== 'function') continue;
    const out = step(structuredClone(state));
    if (!isObj(out)) throw new Error('migration to version ' + n + ' did not return an object');
    state = { ...out, version: n };
  }
  return { state, from, future: false };
}

// Values of the wrong type are repaired so no part of Studio trips over them. Returns what had to be left out.
/** @param {any} j @returns {{ s: any, dropped: string[] }} */
function sanitizeState(j) {
  const s = { ...DEFAULT_STATE, ...j };
  const dropped = [];
  const projects = Array.isArray(j.projects) ? j.projects : [];
  if (j.projects !== undefined && !Array.isArray(j.projects)) dropped.push('the project list');
  const ids = new Set();
  s.projects = [];
  let badProjects = 0;
  for (const p of projects) {
    if (!isObj(p) || typeof p.path !== 'string' || !p.path.trim()) { badProjects++; continue; }
    const q = { ...p };
    if (typeof q.id !== 'string' || !q.id || ids.has(q.id)) q.id = 'p-' + crypto.randomBytes(6).toString('hex');
    ids.add(q.id);
    if (typeof q.name !== 'string' || !q.name.trim()) q.name = path.basename(q.path) || 'project';
    q.name = q.name.slice(0, 200);
    if (typeof q.hue !== 'number' || !Number.isFinite(q.hue)) q.hue = 200;
    q.archived = q.archived === true;
    if (q.dev !== null && q.dev !== undefined && !isObj(q.dev)) q.dev = null;
    if (q.dev) {
      const d = { ...q.dev };
      if (typeof d.cmd !== 'string') delete d.cmd;
      if (!Number.isInteger(d.port) || d.port < 1 || d.port > 65535) delete d.port;
      if (typeof d.path !== 'string' || !d.path.startsWith('/')) d.path = '/';
      if (typeof d.lan !== 'boolean') delete d.lan;
      q.dev = d;
    }
    // Settings of the project (model, effort, tools, checks, budgets...): checked again by store.cjs on every change;
    // here only something that is not an object is dropped.
    if (q.settings !== undefined && !isObj(q.settings)) delete q.settings;
    // Sites or apps in subfolders of the project: { 'sub/folder': { cmd, port, path, lan } }.
    if (q.apps !== undefined) {
      /** @type {Record<string, any>} */ const apps = {};
      if (isObj(q.apps)) {
        for (const [k, v] of Object.entries(q.apps)) {
          if (!isObj(v) || !k || k.length > 300 || /^[a-z]:/i.test(k) || k.split('/').some(x => !x || x === '.' || x === '..' || x.includes('\\'))) continue;
          const d = {};
          if (typeof v.cmd === 'string') d.cmd = v.cmd.slice(0, 300);
          if (Number.isInteger(v.port) && v.port >= 1 && v.port <= 65535) d.port = v.port;
          d.path = typeof v.path === 'string' && v.path.startsWith('/') ? v.path.slice(0, 300) : '/';
          if (typeof v.lan === 'boolean') d.lan = v.lan;
          if (typeof v.framework === 'string') d.framework = v.framework.slice(0, 40);
          apps[k] = d;
        }
      }
      q.apps = apps;
    }
    delete q.missing;
    s.projects.push(q);
  }
  if (badProjects) dropped.push(`${badProjects} damaged project entr${badProjects === 1 ? 'y' : 'ies'}`);
  for (const k of ['chatMeta', 'settings', 'ui', 'mediaGone']) {
    if (j[k] === undefined) { if (k === 'chatMeta' || k === 'settings') s[k] = {}; continue; }
    if (!isObj(j[k])) { s[k] = {}; dropped.push(k === 'chatMeta' ? 'the chat names and pins' : k === 'settings' ? 'the settings' : `the saved ${k} values`); }
  }
  let badMeta = 0;
  /** @type {Record<string, any>} */ const meta = {};
  for (const [k, v] of Object.entries(s.chatMeta)) {
    if (!isObj(v)) { badMeta++; continue; }
    const m = { ...v };
    if (m.title !== undefined && typeof m.title !== 'string') delete m.title;
    if (m.parent !== undefined && m.parent !== null && typeof m.parent !== 'string') delete m.parent;
    if (m.pinned !== undefined && typeof m.pinned !== 'boolean') m.pinned = !!m.pinned;
    if (m.unread !== undefined && typeof m.unread !== 'boolean') m.unread = !!m.unread;
    if (m.quality !== undefined && m.quality !== null && !isObj(m.quality)) delete m.quality;
    if (m.app !== undefined && typeof m.app !== 'string') delete m.app;
    if (m.appPicked !== undefined && typeof m.appPicked !== 'boolean') m.appPicked = !!m.appPicked;
    meta[k] = m;
  }
  s.chatMeta = meta;
  if (badMeta) dropped.push(`${badMeta} damaged chat detail${badMeta === 1 ? '' : 's'}`);
  if (j.media !== undefined) {
    const all = Array.isArray(j.media) ? j.media : [];
    s.media = all.filter((/** @type {any} */ m) => isObj(m) && typeof m.file === 'string');
    if (!Array.isArray(j.media) || s.media.length !== all.length) dropped.push('some media library entries');
  }
  if (typeof s.zotPath !== 'string') s.zotPath = '';
  if (typeof s.appVersion !== 'string' || s.appVersion.length > 40) delete s.appVersion;
  s.seeded = s.seeded === true;
  return { s, dropped };
}

module.exports = { STATE_VERSION, DEFAULT_STATE, MIGRATIONS, isObj, migrate, sanitizeState };
