# Task queue ("Tasks") design, 2026-12-07

## Intent
The owner wants to hand zot a list of jobs for one project and let it work through them one by one while he
watches which job is running. The list is written by hand or proposed by zot ("Plan with AI", like Cursor's plan
mode): zot researches the project read-only, proposes tasks, the person edits them and confirms, then they run.

## Goals
- One task list per project. Add, edit, reorder, delete tasks before and during a run (not the running task).
- "Plan with AI": a prompt -> a read-only zot run -> a proposed list the person reviews and edits -> Start.
- Tasks run one at a time, each a real zot run through `store.startRun` (same context block, overwrite guard,
  budgets, Pause as any chat).
- The UI always shows the current task and every task's status: pending, running, done, failed, skipped.
  Controls: Pause/Resume, Skip, Stop.
- A failed task stops the list and asks: Retry, Skip and continue, or leave it stopped. Never continues silently.
- The list survives a restart. Nothing starts by itself on start.

## Non-goals
- No parallel tasks inside one list (one at a time is the point).
- No web research in the plan step (zot has no web tool; MCP servers the person set up still work).
- No list shared between computers or people.

## Anti-goals
- A run that continues after a failure, or after a restart, without the person saying so.
- A plan step that can change files.
- A list item that looks like it ran when it did not.

## Decisions (owner, 2026-12-07)
- **Chats: the person chooses per list.** "Separate chats" (default): each task gets its own new chat, nested in
  the sidebar under the list's plan chat when there is one; the prompt carries the list goal, what earlier tasks
  did and what comes later. "One chat": every task is a new message in one chat (zot remembers everything, but the
  chat grows; zot --json does not compact).
- **Placement:** a "Tasks" button next to Changes / Preview / Git opens a side panel with the list. While a list
  runs, a strip above the chat box shows "Task 2 of 5: <title>" with Pause, Skip, Stop, in every chat of that
  project.
- **Failure:** zot exits with an error or is stopped, or, when the project has automatic checks on (Settings, This
  project), those checks fail after the task.
- **Plan research:** read-only: `--tools read,glob`, the `studio` tool, MCP servers.

## Approaches considered
1. **Engine in the main process (chosen).** `electron/services/tasks.cjs` owns the list, starts runs through
   `store.startRun`, listens to run ends, persists in `studio-state.json`. Works while the window reloads; one place
   decides what runs next; testable with node.
2. Engine in the renderer (like the existing per-chat message queue in App.jsx). Less code, but a window reload
   or crash loses the running state and the decision "what next" would live in React effects. Rejected.
3. zot's own `continuous` mode. Untested on Windows (needs `--durability process`), separate store, Studio could
   not show it as chats. Rejected.

## Measured (2026-12-07, real zot 0.4.86, claude-haiku-4-5, %TEMP%)
`zot --json --no-session --tools read,glob --ext <dir>` with an extension that registers `propose_tasks`
(`{ summary, tasks: [{ title, prompt }] }`): the model researched, called the tool once with a valid list of 3
tasks, stopped; 11 s, $0.025. Extension tools survive `--tools`. write/edit/bash were not available.

## Design
### Data (studio-state.json, `taskLists[projectId]`)
`{ id, projectId, mode: 'separate'|'single', status, goal, planChatKey, chatKey (single mode), provider, model,
reasoning, current, tasks: [{ id, title, prompt, status, chatKey, sessionPath, runId, startedAt, endedAt, error,
checks: { ok, failed: [names] } | null }], plan: { status: 'running'|'ready'|'failed', runId, error } | null, updatedAt }`
List status: `idle` (not started or finished editing), `running`, `paused`, `failed` (asks the person),
`stopped`, `done`, `waiting` (all 6 run slots busy: starts when one frees).
Limits: 50 tasks, title 200 chars, prompt 20000 chars.

### Engine (tasks.cjs)
- `start` takes model/provider/reasoning from the window (the model picked at that moment) and the mode.
- Next task: first `pending` in order. Runs `startRun` with `queueTask` info. Separate mode: new chat (alias),
  `parent` = plan chat if any, title = task title (set when the session file exists). Single mode: the list's
  chat (created by the first task).
- Prompt (separate mode): list goal, "Tasks already done" (titles + status), "This task", the task prompt,
  "Later tasks (do not do them now)". Single mode: "Task 2 of 5: <title>" + prompt.
- Run end: code 0 and not stopped -> checks (when the project has automatic checks) -> done or failed.
  Error/stop -> failed with the reason. Then the next task, unless the list is paused/stopped/failed.
- Pause: pauses the running zot (existing `run:pause`) and the list. Resume continues both.
- Skip: stops the running zot (if any), marks the task skipped, continues. Skip on a pending task just marks it.
- Stop: stops the running zot, task -> failed ("Stopped by you"), list -> stopped. Start again continues with the
  failed task first (Retry) or the person skips it.
- Start of Studio: a task still `running` -> failed ("Studio was closed while this task ran"), list -> failed.
- All 6 run slots busy -> list `waiting`, retried when any run ends.

### Plan with AI
- `tasks:plan { projectId, prompt, provider, model, reasoning }` starts a visible chat ("Plan: <prompt>") through
  `startRun` with internal plan options: `--tools read,glob` and env `ZOT_STUDIO_PLAN=1`, so the extension also
  registers `propose_tasks`. The tool posts `{ op: 'plan', summary, tasks }` to the bridge; awareness hands it to
  tasks.cjs, which validates and stores the tasks as `pending` with `plan.status = 'ready'` (list stays `idle`).
- The person reviews and edits in the panel, then Start. A plan run that ends without calling the tool ->
  `plan.status = 'failed'` with "zot did not return a task list", and a Try again button.
- The plan cannot be requested from a payload with arbitrary flags: the renderer only sends the prompt.

### IPC (CONTRACT.md)
`tasks:get { projectId }`, `tasks:add { projectId, title, prompt, after? }`, `tasks:update { projectId, id, patch }`,
`tasks:remove`, `tasks:move { projectId, id, to }`, `tasks:clear { projectId, which: 'finished'|'all' }`,
`tasks:setMode`, `tasks:plan`, `tasks:start`, `tasks:pause { pause }`, `tasks:skip { id? }`, `tasks:stop`,
`tasks:retry`. Event `tasks:changed { projectId, list }` and `tasks:run { projectId, taskId, runId, chatKey, title,
prompt, parent }` (the window shows the new chat at once and follows its live output).

### UI
- `src/app/Tasks.jsx`: `TasksPanel` (list, inline edit, drag reorder, add, Plan with AI box, mode switch,
  Start/Pause/Skip/Stop, failure box with Retry / Skip / Leave stopped) and `TaskStrip` (above the chat input).
- App.jsx: "Tasks" button with the count of open tasks; on `tasks:run` upsert the chat (or set `run` on the open
  chat in single mode); after a queue run it does not start its own automatic checks (the engine does).

### Tests
- Unit `tools/tests/unit/tasks.test.mjs`: list editing, limits, order, run sequence with a fake `startRun`,
  failure stops, skip, stop, pause, restart recovery, checks failure, waiting for a slot, plan validation.
- fake-zot: `[plan]` behaviour that calls the extension tool path (posts the plan to the bridge like the
  extension) and `[fail]` already exists.
- App test `a16-tasks`: manual list runs to the end, failure stops and Retry/Skip work, Plan with AI fills the list,
  restart keeps the list and runs nothing.

## Left to the builder
Exact wording, icons, panel layout details, how the strip looks on narrow windows.
