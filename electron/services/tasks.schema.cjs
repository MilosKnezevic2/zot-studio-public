// @ts-check
// Input schemas of the tasks:* channels (tasks.cjs register). Shape only: tasks.cjs keeps its own checks (does the project
// and the task exist, is the list running, is the model name valid), plan Decision 3. tasks.cjs calls store.startRun
// directly, not through the registry, so nothing here applies to the runs it starts.
'use strict';
const { z, id, text, prompt, modelField } = require('../api/shapes.cjs');

// A project id ('p-' + 12 hex since 1.0.0); a list or task id (12 hex, or [\w-]{1,40} in an older state file).
const projectId = id;
// tasks.cjs cuts a title to 200 and a prompt to 20 000 characters without a word (TITLE, PROMPT; a17-tasks-stress S9 checks
// that a longer text is cut, not refused). The caps are therefore above those: a title up to 2000, a prompt up to the cap of
// a chat message (10 000 000). The 50 task limit is a count of the stored list, refused by tasks.cjs with a reason; no payload
// carries a list of tasks.
const title = text(2000);
const model = { provider: modelField, model: modelField, reasoning: modelField };
const MODES = ['separate', 'single'];
// The handler acts on status 'pending' only (Run again); the other task states are ignored, as today.
const STATUS = ['pending', 'running', 'done', 'failed', 'skipped'];
const one = z.strictObject({ projectId });

/** @type {Record<string, { input: import('zod').ZodType }>} */
module.exports = {
  'tasks:get': { input: one },
  'tasks:add': { input: z.strictObject({ projectId, title: title.optional(), prompt: prompt.optional(), after: id.optional() }) },
  'tasks:update': {
    input: z.strictObject({
      projectId, id,
      patch: z.strictObject({ title: title.optional(), prompt: prompt.optional(), status: z.enum(STATUS).optional() }),
    }),
  },
  'tasks:remove': { input: z.strictObject({ projectId, id }) },
  // The handler clamps the index to the list and refuses one that is not a whole number with its own reason.
  'tasks:move': { input: z.strictObject({ projectId, id, to: z.number() }) },
  // 'finished' (or none) removes the done and skipped tasks, 'all' empties the list.
  'tasks:clear': { input: z.strictObject({ projectId, which: z.enum(['finished', 'all']).optional() }) },
  'tasks:setMode': { input: z.strictObject({ projectId, mode: z.enum(MODES) }) },
  'tasks:start': { input: z.strictObject({ projectId, mode: z.enum(MODES).optional(), ...model }) },
  'tasks:retry': { input: one },
  // pause: false resumes; anything else pauses.
  'tasks:pause': { input: z.strictObject({ projectId, pause: z.boolean().optional() }) },
  // Without id: the running task (or the current one).
  'tasks:skip': { input: z.strictObject({ projectId, id: id.optional() }) },
  'tasks:stop': { input: one },
  'tasks:plan': { input: z.strictObject({ projectId, prompt: prompt.optional(), ...model }) },
};
