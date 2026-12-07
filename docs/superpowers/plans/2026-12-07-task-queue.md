# Task Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-project task lists in Zot Studio, written by hand or proposed by a read-only zot plan run, executed one at a time as real zot runs with visible status and Pause/Skip/Stop.

**Architecture:** A main-process service `electron/services/tasks.cjs` owns the lists (persisted under `state.taskLists`), starts each task through `store.startRun`, and reacts to run ends through a new listener hook in store.cjs. The plan step is a normal Studio run with internal plan options (`--tools read,glob`, env `ZOT_STUDIO_PLAN=1`); the extension then registers `propose_tasks`, which posts to the awareness bridge, which hands the list to tasks.cjs. The UI is `src/app/Tasks.jsx` (panel + strip) wired into App.jsx.

**Tech Stack:** Electron 38 main process (CommonJS), React 18, plain-node unit tests, hidden app tests via `tools\tests\app-bg.bat`.

**Spec:** `docs/superpowers/specs/2026-12-07-task-queue-design.md`

## Global Constraints
- UI text English, plain, short, no em dashes. Code, comments, commits in English.
- Every handler returns `{ ok:false, error }` instead of throwing; nothing logs or returns secrets.
- Limits: 50 tasks per list, title 200 chars, prompt 20000 chars.
- Nothing runs on Studio start. A task left `running` at start becomes `failed` ("Studio was closed while this task ran") and the list `failed`.
- Tests: no real data, no network, fake zot only, hidden windows only via app-bg.bat; kill only own processes.
- `--tools read,glob` for the plan run is set by main only; the renderer cannot pass tool flags.

## Review Focus
1. Project removed or folder missing while its list runs: the task fails with the store's message, the list stops, no crash. Test in Task 2 (`startRun` returns `{ ok:false, folderMissing }` -> task failed, list failed).
2. Person edits/deletes/moves the running task: refused with a clear error; edits to pending tasks during a run apply to the next pick. Test in Task 1.
3. Stop or Skip clicked twice, or Skip while the run is already ending: one run end only moves the list once (no double advance). Test in Task 2 (run end for a runId that is no longer current is ignored).
4. Damaged `taskLists` in studio-state.json (wrong types, unknown status): load drops bad entries/fields and never throws. Test in Task 1.
5. A plan arriving from a run that is not the list's current plan run (old run, other project): ignored. Test in Task 3.

---

### Task 1: List model, editing, persistence (tasks.cjs core)

**Files:**
- Create: `electron/services/tasks.cjs`
- Test: `tools/tests/unit/tasks.test.mjs` (add to `tools/tests/unit/run-all.mjs`)

**Interfaces:**
- Produces: `register(handle, ctx)`, `_setCtx(ctx)`, `_setRunner({ startRun, stopRun, pauseRun, runChecks })` (tests inject fakes; default = store/checks), `getList(projectId) -> list`, `recover()` (start-of-Studio fix-up), handlers `tasks:get|add|update|remove|move|clear|setMode` -> `{ ok, list }`. Event `tasks:changed { projectId, list }` after every change; `ctx.saveState()` after every change.
- List shape exactly as in the spec "Data" section; task ids `uid()` 12 hex chars.

- [ ] Step 1: tests `edit: add/update/move/remove/clear`, `limits`, `running task refused` (update/remove/move of a `running` task -> ok:false), `load sanitizes damaged state` (`state.taskLists = { p1: { tasks: [null, {title:5}, {id:'x',title:'ok',prompt:'p',status:'weird'}] } }` -> one task, status `pending`), `recover marks running as failed`.
- [ ] Step 2: run `node tools/tests/unit/tasks.test.mjs` -> FAIL (module missing).
- [ ] Step 3: implement. `tasks:clear { which: 'finished' }` removes done/skipped; `'all'` refused while running.
- [ ] Step 4: run -> PASS.

### Task 2: Running engine

**Files:** Modify `electron/services/tasks.cjs`, `electron/services/store.cjs` (add `onRunEnd(fn)` listener list called in the `close` handler with `{ runId, chatKey, code, stopped, sessionPath, error }`, plus internal `startRun` options `queue`, `planMode`, `title`), `electron/main.cjs` (load `tasks` service after `checks`). Test: `tasks.test.mjs`.

**Interfaces:**
- Consumes: `store.startRun(o) -> { ok, runId, alias } | { ok:false, error, busy?, limit?, folderMissing? }`, `store.stopRun({ runId })`, `store.pauseRun({ runId, pause })`, `checks.runChecks({ projectId, cwd, chatKey }) -> { passed, results }`.
- Produces: handlers `tasks:start { projectId, provider, model, reasoning, mode? }`, `tasks:pause { projectId, pause }`, `tasks:skip { projectId, id? }`, `tasks:stop { projectId }`, `tasks:retry { projectId }`; event `tasks:run { projectId, taskId, runId, chatKey, title, prompt, parent, cwd, provider, model, reasoning, mode }`; `runEnded(info)` internal.
- Prompt text built by `taskPrompt(list, task)` (exported for tests), as in the spec.
- Separate mode: `chatKey = 'new:' + uid()`; parent = `list.planChatKey` when it is a session path. Single mode: chatKey/sessionPath = `list.chatKey` after the first task (first task creates it like separate mode). After the run ends with a sessionPath, title set in `chatMeta` (`Task 2/5: <title>`; single mode: `Tasks: <goal or first title>`).
- `run:exit` payload gets `queue: true` for these runs (renderer skips its own auto checks).

- [ ] Step 1: tests with a fake runner: `runs in order to done`, `failure stops and asks` (code 1 -> task failed, list `failed`, next not started), `checks fail -> failed` (project with `settings.checksAuto` and checks, fake runChecks passed:false), `skip running continues`, `stop marks failed + list stopped`, `pause/resume calls pauseRun`, `retry restarts failed task`, `waiting when limit` (startRun `{limit:true}` -> `waiting`, a later runEnded of another run starts it), `stale run end ignored`, `folder missing fails`, `taskPrompt lists done and later tasks`.
- [ ] Step 2: run -> FAIL. Step 3: implement. Step 4: run -> PASS, and `node tools/tests/unit/store.test.mjs` still passes.

### Task 3: Plan with AI

**Files:** Modify `tasks.cjs` (`tasks:plan { projectId, prompt, provider, model, reasoning }`, `planReceived(runId, payload)`), `store.cjs` (planMode: `--tools read,glob`, `ZOT_STUDIO_PLAN=1` in env, ignores blocked-tools setting), `electron/zot-ext/studio-ext.cjs` (register `propose_tasks` when `ZOT_STUDIO_PLAN=1`; handler posts `ask('plan', { summary, tasks })`), `electron/services/awareness.cjs` (`bridgeOp` op `plan` -> `require('./tasks.cjs').planReceived(h.runId, m)`), `tools/tests/fake-zot.cjs` (`[plan]`: when `ZOT_STUDIO_PLAN=1` and the bridge env is set, POST `{token, run, op:'plan', summary, tasks:[3 tasks]}` to `ZOT_STUDIO_URL`; `[plan-none]`: answers without calling it). Test: `tasks.test.mjs`, `awareness.test.mjs` (op plan routed).

**Interfaces:** `planReceived(runId, { summary, tasks:[{title,prompt}] }) -> { ok, count } | { ok:false, error }`; only accepted when `list.plan.runId === runId`; tasks appended as pending (max 50, trimmed lengths), `list.goal = summary`, `plan.status='ready'`. Plan run end without a received plan -> `plan.status='failed'`, error "zot did not return a task list. Try again or write the tasks yourself."; plan chat sessionPath stored as `list.planChatKey`.
Plan prompt: the person's prompt + instructions: research read-only, split into 2 to 12 tasks a coding agent can each finish in one go, each prompt self-contained, call `propose_tasks` exactly once, then stop.

- [ ] Step 1: tests `plan accepted from its run`, `plan from other run ignored`, `plan run without tool -> failed`, `plan validation trims/limits`. Step 2: FAIL. Step 3: implement. Step 4: PASS.
- [ ] Step 5: extension check: `node tools/tests/ext-nonode.mjs` still passes.

### Task 4: UI

**Files:** Create `src/app/Tasks.jsx` (+ styles in `src/app/app.css`); modify `src/app/App.jsx`.

**Interfaces:** `TasksPanel({ project, list, sel, toast, onOpenChat, onClose })`, `TaskStrip({ list, onPause, onSkip, onStop, onOpen })`, hook `useTasks(projectId) -> list` (loads `tasks:get`, follows `tasks:changed`).
- Panel: mode switch (Separate chats / One chat), Plan with AI textarea + button (shows "Planning..." with a link to the plan chat; failure text + Try again), task rows (status icon, title, expandable prompt editor, drag handle, delete), Add task, Clear finished, Start / Pause / Resume / Skip / Stop, failure box "Task N failed: <error>" with Retry, Skip and continue, Leave stopped. Running task row shows "Open chat".
- App.jsx: "Tasks" button in the panel bar with count of pending+running; `panel === 'tasks'`; strip above the composer when the project's list is running/paused/failed/waiting; on `tasks:run` upsert the chat via `makeChat` with `run: { runId, status:'thinking', startedAt }` and a pending user message (or patch `run` on an existing chat key); in `onExit` skip auto checks/review when `p.queue`.
- data-testid hooks for the app test: `tasks-panel`, `task-row`, `task-status`, `tasks-start`, `tasks-plan-input`, `tasks-plan`, `tasks-retry`, `tasks-skip`, `tasks-stop`, `task-strip`.

- [ ] Step 1: `npx vite build --outDir .tmp-ui` succeeds.

### Task 5: App test, docs, full runs, commit

**Files:** Create `tools/tests/a16-tasks.js`, `tools/tests/a16-tasks.env.bat`; modify `docs/CONTRACT.md` (tasks channels), `README.md` (Bosnian section "Zadaci"), `CLAUDE.md` (a16 in the main set), `tools/tests/round-3x.bat` (add a16).
- a16 steps: add project; add 3 tasks by hand (third prompt `[fail]`); Start; wait: tasks 1-2 done, 3 failed, list failed, strip visible; edit task 3 prompt to plain, Retry -> done; Plan with AI with `[plan]` -> 3 pending tasks appear, edit one title, delete one, Start -> both done; Plan with `[plan-none]` -> failure text; add a `[slow]` task, Start, Skip -> skipped; `reload` the window -> list and statuses still there, nothing running (`run:list` empty).
- [ ] Step 1: `tools\tests\app-bg.bat a16-tasks` -> `SUMMARY n/n passed`.
- [ ] Step 2: `node tools/tests/unit/run-all.mjs` all pass; a11-a15 via app-bg.bat pass (rerun alone under load before calling a failure).
- [ ] Step 3: commit via `tools\COMMIT_MSG`; no push.
