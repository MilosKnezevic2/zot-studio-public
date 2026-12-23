// @ts-check
// Input schema of awareness:view: what a window reports the person sees (src/app/PreviewUI.jsx reportView, sent by
// App.jsx, GitUI.jsx, PreviewUI.jsx and Lab.jsx). Shape only: awareness-view.cjs cuts every string again. The caps are at
// or above what the UI can send; `panes` (split view) holds at most 3, the most the window can show.
'use strict';
const { z, text, list } = require('../api/shapes.cjs');

const str = text(8000);
const num = z.number().nullable();
const problem = z.strictObject({ path: str, label: str, msg: str, widths: list(z.number(), 12).optional(), sel: str.optional() });
const consoleLine = z.strictObject({ level: z.enum(['error', 'warning']), text: str, url: str, line: num, at: str });
const preview = z.strictObject({ open: z.boolean(), url: str, path: str, width: num, height: num, device: str.nullable().optional() });
const pane = z.strictObject({ projectCwd: str, chatKey: str.nullable(), title: str, focused: z.boolean(), visible: z.boolean() });

/** @type {Record<string, { input: import('zod').ZodType }>} */
module.exports = {
  'awareness:view': {
    input: z.strictObject({
      source: z.enum(['main', 'lab']).optional(),
      projectCwd: str.optional(),
      chatKey: str.nullable().optional(),
      preview: preview.nullable().optional(),
      problems: list(problem, 30).optional(),
      console: list(consoleLine, 20).optional(),
      changes: z.strictObject({ file: str.nullable() }).nullable().optional(),
      panes: list(pane, 3).optional(),
    }),
  },
};
