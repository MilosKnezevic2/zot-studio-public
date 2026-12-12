# Engineering rules

For anyone who changes this code, person or AI. The roadmap is in [ROADMAP.md](ROADMAP.md); this file says how
work is done so the app can keep growing without losing quality, security or speed.

## 1. How a change is made

1. **Start from a written plan.** Work that is more than a small fix has a plan with tasks, exact files and tests.
   Read the whole plan and the code it names before the first edit. If the plan and the code disagree, stop and
   say so; do not guess.
2. **One task, one commit.** A task ends with its tests green and one commit. Never mix two tasks in a commit.
3. **Test first.** Write the failing test, see it fail for the right reason, then write the code. A bug fix starts
   with a test that shows the bug.
4. **Measure, do not assume.** Anything about zot, Electron, electron-builder, GitHub or Windows that the plan does
   not state as measured is checked before it is relied on. Reports name counts and times ("25/25, 41 s").
5. **Nothing half-done.** A switch that does nothing, a setting no code reads, a button that cannot work: removed,
   not left for later.
6. **Stop and ask** before: a push, a release, a new dependency that the plan does not list, a change of a setting's
   default, anything that deletes a person's data, anything that makes Studio reachable from another device.

## 2. Code

- **Size.** A new file stays under 400 lines and a new function under about 60. Existing large files may not grow
  (`npm run size` fails the build). To add to a large file, first move a coherent part of it into its own file in
  the same change. Never split a file only to pass the check: each new file has one job that its name says.
- **Where code lives.** Main-process logic is in `electron/services/<name>.cjs` and gets everything it needs through
  `ctx` or an options object; a service never calls `require('electron')` (the two existing lazy uses in
  `sitecheck.cjs` and `update-feed.cjs` (the update download, split out of `updates.cjs`) are the only exceptions and no new ones are added). UI is in `src/app/` and
  reaches the main process only through `src/app/api.js`.
- **Results, not exceptions.** A handler returns `{ ok: true, ... }` or `{ ok: false, error: 'plain English' }` and
  never throws to the UI. Error text says what happened and what the person can do; no stack traces, no codes alone.
- **Names and comments.** Names say what a thing is for. A comment explains why, a limit, or a measured fact; it
  never repeats the code. No commented-out code.
- **Lines.** New code keeps lines under about 140 characters. Old long lines are left alone unless that code is
  being changed anyway (no reformat-only commits: they hide real changes in review).
- **Dependencies.** Each new package needs a reason, a look at its size and its own dependencies, and the owner's
  yes. Dev-only tools (lint, types, fuses) are fine when a plan lists them. Prefer Node and Electron built-ins.
- **Text in the UI.** English, plain, short, no em dashes. Say what the button does.

## 3. Security

Every change is checked against this list before it is called done.

- **The UI is not trusted.** Every handler checks its input: type, length, allowed values, and for paths that they
  are absolute and inside what the action may touch. From Phase 2 on this is a schema per channel.
- **Processes.** Programs are started with an argument array, never a command string. Values from a person or a
  file never become part of a shell command. Every spawn has a timeout or a way to be stopped.
- **Secrets.** `auth.json`, tokens, API keys and the update signing key are never printed, logged, copied into a
  backup, put in an error message, a test log or a commit. Diffs and logs shown to zot mask secret-looking lines.
- **Network.** Studio talks only to hosts a feature names (GitHub for updates, the person's own dev servers).
  Redirects are checked before they are followed. Sizes and times are capped. Nothing is sent anywhere that the
  person did not start.
- **Files.** Writes are atomic (temp file, then rename) for anything the app must be able to read again. Deleting
  goes to the trash where possible, and only inside folders the action owns.
- **Windows and pages.** `contextIsolation` on, `nodeIntegration` off, previews sandboxed, navigation of the app
  window blocked. Only Studio's own page may call `zs:invoke`.
- **Remote access (Phase 3).** A channel is closed to remote callers until it is explicitly opened, has a schema and
  has a test that a remote caller cannot use it for more than intended.

## 4. Speed

- The main process never blocks: no `*Sync` file or process calls on a path that runs while the person works
  (startup and shutdown may use them where the order matters).
- Everything that can grow has a cap: file sizes read into memory, list lengths sent to the UI, log tails, buffers.
- Events to the UI are batched or debounced when they can come faster than a frame.
- The first screen loads only what it shows. Large parts (Settings, Git, Preview, Lab) load when opened (Phase 2).
- A change that could make something slower is measured before and after, and the numbers go in the commit message.

## 5. Tests

The full rules are in [TESTS.md](TESTS.md). In short:

- Every feature and every fixed bug has a test. Unit tests for logic, an app test when the window is involved.
- Tests use temporary folders and the scripted zot. They never touch the real zot home, the real Studio profile or
  `~/.gitconfig`, never reach the network or GitHub, never open a visible window, never stop a process they did not
  start.
- While working on a task run only its suites. Before a task is called done run `npm run check` (lint, size, unit
  tests). Before a release run the app tests too. Long runs start detached and are read from their log.
- A test that fails under heavy load is run again alone before the code is blamed, and the result of both runs is
  reported.

## 6. Done means

- The task's tests and `npm run check` pass, with numbers in the report.
- The UI build passes (`npx vite build --outDir .tmp-ui`) when `src/` changed, and the app tests that cover the
  changed screens pass.
- `docs/CONTRACT.md` matches every channel and event that changed. README and CHANGELOG say what a person needs
  to know.
- The security list in section 3 was gone through for the change.
- One commit per task, message in the style of earlier commits. Nothing pushed or released without the owner's yes.

## 7. Working fast without breaking things

- Independent tasks may be done in parallel only when they touch different files; the plan says which.
- Read with search tools first, whole files only when needed. Large files are read in the part the task names.
- After each task a fresh reviewer (who has not seen the implementation being written) checks the diff against the
  plan and the lists above. Findings are fixed before the next task starts.
- When stuck for more than two attempts on the same failure, stop, write down what was tried and measured, and ask.

## 8. Version numbers

`version` in package.json is MAJOR.MINOR.PATCH. Which number goes up depends on what a person using Studio notices:

- **PATCH** (1.3.2 -> 1.3.3): fixes and small things. Nothing new to learn, everything works as before, only better.
  Examples: the site list fix, a new warning, a text correction.
- **MINOR** (1.3.3 -> 1.4.0, PATCH back to 0): a new feature people will see and use, while everything old works the
  same. Examples: task lists and Plan with AI (1.3.0), backups, awareness. A larger batch of fixes released together
  may also get one (phase 1, stabilisation, is 1.5.0).
- **MAJOR** (1.x.x -> 2.0.0, the others back to 0): something works differently or must be set up again: old data or
  settings are moved, a feature is removed, another zot version or another way of installing is needed. A big new
  chapter (phone access in phase 3) may get one if the owner wants to mark it.
- When unsure: will the person notice something new? No: PATCH. Yes, and everything old still works: MINOR. They
  must do something differently: MAJOR.
- Installed Studios update to any higher version, whichever number changed. A version is never lowered and never
  released twice.
