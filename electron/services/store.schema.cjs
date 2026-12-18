// @ts-check
// Input schemas of the run:*, chats:* and projects:* channels (store.cjs register), as two maps, `runChats` and `projects`,
// so each can have its own mode. Shape only: the handlers keep their own checks of facts on disk (is the file inside the
// sessions folder, does the folder exist), plan Decision 3. Fields the handler cuts or skips silently get a generous cap here,
// so a person never sees a refusal where today's handler would go on.
'use strict';
const { z, sessionFile, id, text, shortText, prompt, modelField, list, anyAbsPath, attachment } = require('../api/shapes.cjs');

// A chat is keyed by its session file, or 'new:<id>' until the first answer of a new chat ends (App.jsx sendDraft,
// tasks.cjs). The sidebar lists such new chats too, so rename, pin, delete and branch can name one.
const newChatKey = z.string().max(84).regex(/^new:[A-Za-z0-9._-]{1,80}$/);
const chatKey = z.union([sessionFile, newChatKey]);
// setMeta stores a quality record as it is; no window sends one today. Flat and small, so the state file cannot balloon.
// The key count is checked first (a for-in with an early exit), so a record with a million keys is refused without parsing them.
/** @param {any} o */
const fewKeys = (o) => { if (!o || typeof o !== 'object') return true; let n = 0; for (const _k in o) if (++n > 50) return false; return true; };
const quality = z.custom(fewKeys, { message: 'too many keys' }).pipe(z.record(z.string().max(80), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])));
// The base64 body cap of store.cjs attach (25 MB x 1.4) plus the 300 characters of header it reads first.
const DATA_URL_MAX = Math.ceil(25 * 1024 * 1024 * 1.4) + 300;

/** @type {Record<string, { input: import('zod').ZodType }>} */
const runChats = {
  'run:list': { input: z.strictObject({}) },
  'run:start': {
    input: z.strictObject({
      runId: id.optional(),
      chatKey: chatKey.optional(),
      prompt: prompt.optional(),
      // At most 12 reach zot; up to 50 the handler answers with how many to remove.
      attachments: list(attachment, 50).optional(),
      // '' means the home folder (a new chat outside a project).
      cwd: z.union([z.literal(''), anyAbsPath]).optional(),
      sessionPath: sessionFile.nullable().optional(),
      provider: modelField, model: modelField, reasoning: modelField,
      parent: chatKey.nullable().optional(),
      // The person's device widths (at most 24 in the UI); the handler keeps the first 24 numbers.
      widths: list(z.number(), 100).optional(),
    }),
  },
  'run:stop': { input: z.strictObject({ runId: id.optional(), chatKey: chatKey.optional() }) },
  'run:pause': { input: z.strictObject({ runId: id.optional(), chatKey: chatKey.optional(), pause: z.boolean().optional() }) },
  'chats:list': { input: z.strictObject({}) },
  'chats:load': { input: z.strictObject({ key: sessionFile, limit: z.number().optional() }) },
  'chats:app': { input: z.strictObject({ key: sessionFile }) },
  'chats:setMeta': {
    input: z.strictObject({
      key: chatKey,
      patch: z.strictObject({
        title: shortText.optional(), pinned: z.boolean().optional(), unread: z.boolean().optional(),
        parent: chatKey.nullable().optional(), quality: quality.nullable().optional(),
        // A site subfolder ('' = the project folder); the handler drops one it cannot use.
        app: text(1000).optional(), appPicked: z.boolean().optional(),
      }),
    }),
  },
  // A chat and all its sub-chats (Sidebar.jsx); a sub-chat that is still new is skipped by the handler.
  'chats:remove': { input: z.strictObject({ keys: list(chatKey, 10000) }) },
  'chats:fork': { input: z.strictObject({ key: chatKey }) },
  // The search box has no length limit; the handler reads the first 500 characters.
  'chats:search': { input: z.strictObject({ query: text(10000).optional() }) },
  'chats:attach': {
    input: z.strictObject({
      // The handler reads the first 20 and says so; a drop of more files must still get that answer.
      files: list(anyAbsPath, 10000).optional(),
      dataUrl: text(DATA_URL_MAX).optional(),
      // A file name (up to 255 characters on Windows); the handler shortens it.
      name: text(1000).optional(),
      // Sent by the composer, not read by the handler.
      chatKey: chatKey.nullable().optional(), projectId: shortText.nullable().optional(),
    }),
  },
};

// projects:* (store.cjs createProject, updateProject, removeProject). A project folder may be on a network share: the handlers
// accept any absolute path (path.isAbsolute, then isDir), so folders use anyAbsPath, not absPath. Where the handler cuts a value
// or ignores one it cannot use, the cap here is above that (the old answer stays); where it refuses, the cap is its limit.
// '' is what NewProject.jsx sends for the field the chosen source does not use.
const folder = z.union([z.literal(''), anyAbsPath]);
const EFFORT = ['off', 'minimum', 'low', 'medium', 'high', 'xhigh', 'max'];
// Settings of one project (store.cjs PROJECT_KEYS): every value may be null (use the global setting again). Counts, lengths
// and ranges are the handler's refusal limits; the formats (provider, model, tool and focus names, line breaks) stay in the
// handler. checks and reviewModel records are loose: the handler keeps only cmd/name, and stores reviewModel as it comes.
const settings = z.strictObject({
  provider: text(61).nullable().optional(), model: text(120).nullable().optional(),
  reasoning: z.enum(EFFORT).nullable().optional(),
  toolsBlocked: list(text(64), 50).nullable().optional(),
  codemode: z.boolean().nullable().optional(),
  maxSteps: z.number().int().min(1).max(100000).nullable().optional(),
  budgetTask: z.number().gt(0).max(100000).nullable().optional(),
  budgetMonth: z.number().gt(0).max(1000000).nullable().optional(),
  checks: list(z.looseObject({ cmd: text(300), name: text(60).optional() }), 12).nullable().optional(),
  checksAuto: z.boolean().nullable().optional(), review: z.boolean().nullable().optional(),
  reviewFocus: list(text(30), 12).nullable().optional(),
  reviewModel: z.looseObject({ provider: text(61), model: text(120) }).nullable().optional(),
});
// A dev server setup (store.cjs devPatch): cmd and path are cut to 300, framework to 40; a port outside 1024-65535 and a path
// that does not start with / are ignored.
const dev = z.strictObject({
  cmd: text(4000).optional(), port: z.number().optional(), path: text(4000).optional(), lan: z.boolean().optional(),
  framework: text(1000).optional(),
});

/** @type {Record<string, { input: import('zod').ZodType }>} */
const projects = {
  'projects:list': { input: z.strictObject({}) },
  'projects:create': {
    // The test-mode block of the registry reads mode and github before this schema runs (a clone or a GitHub step is
    // switched off in automated runs whatever else the payload holds).
    input: z.strictObject({
      mode: z.enum(['existing', 'new', 'clone']).optional(),
      path: folder.optional(), parentDir: folder.optional(),
      // The shown name (safeName cuts it to 80) or the new folder's name (refused above 80 with a reason); a folder picked as it
      // is can have a name of up to 255 characters.
      name: text(1000).optional(),
      cloneUrl: text(4000).optional(),
      // null: the folder already has a remote and the person did not choose (NewProject.jsx attach); the handler reads it as none.
      github: z.enum(['none', 'existing', 'new']).nullable().optional(),
      repo: text(1000).optional(),
      // description is cut to 300 by the handler.
      newRepo: z.strictObject({
        name: text(1000).optional(), private: z.boolean().optional(), description: text(10000).optional(),
      }).optional(),
      git: z.boolean().optional(),
    }),
  },
  'projects:update': {
    input: z.strictObject({
      id,
      // No patch changes nothing and answers ok (the handler reads it as {}).
      patch: z.strictObject({
        // safeName cuts to 80 (the rename box allows 120).
        name: text(1000).optional(), archived: z.boolean().optional(), path: anyAbsPath.optional(),
        // A site subfolder ('' = the project folder). cleanSub refuses one over 300 characters with its own reason; the cap is
        // the one of chats:setMeta app.
        app: text(1000).optional(), dev: dev.nullable().optional(), redetect: z.boolean().optional(),
        // addApp is a folder the person picked; removeApp a subfolder from the list (one the handler cannot read is a no-op).
        addApp: anyAbsPath.optional(), removeApp: text(1000).optional(),
        settings: settings.optional(),
      }).optional(),
    }),
  },
  'projects:remove': { input: z.strictObject({ id, trashChats: z.boolean().optional() }) },
};

module.exports = { runChats, projects };
