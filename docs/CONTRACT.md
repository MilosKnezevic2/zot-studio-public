# Zot Studio: internal contract (real app)

Zot Studio is an Electron + React + Vite desktop app for the `zot` coding-agent CLI (Windows first).
The approved design lives in `src/mockup/` (demo data). The real app lives in `src/app/` and reuses
the mockup's look: `src/ui/mockup.css`, `lab.css`, `v4.css`, `settings.css`, and the primitives in
`src/ui/ui.jsx` (`I`, `Pop`, `MenuItem`, `Tip`, `Modal`, `Toggle`, `Resizer`, `ErrorBoundary`,
`store`, `useStoredNumber`, `useSize`, `notify`, `openUrl`, `copyText`, `DiffStat`, `Kbd`, `InfoDot`).
Never import demo data (`src/mockup/data.js`, `fakeSite.js`, `settingsData.js`) into `src/app/`.

## Hard rules for everyone
- Shell on this machine: the bash tool is `cmd /C`. NEVER type a double quote in a bash command.
  Put anything complex in a `.mjs` / `.bat` / `.ps1` file (created with the write tool) and run the file.
  Timeouts <= 60 s. No pipes or loops inline.
- Only edit the files assigned to you. Read anything.
- Do not run `vite build` into `dist` and do not launch Electron (someone else does). To check that your
  renderer code compiles use: `npx vite build --outDir .tmp-<yourname>` then `rmdir /s /q .tmp-<yourname>`.
- Reliability first: several people in a company will use this. Nothing may crash, hang or lose data.
  Every backend function catches its own errors and returns `{ ok: false, error: 'human message' }`.
  Never throw across IPC. Always use `execFile`/`spawn` with an args array (never a shell string built
  from user input), with a timeout, `windowsHide: true`.
- Never log, return or store secrets (API keys, tokens). Never read a credential value into the renderer.
- UI text in English, plain words, no em dashes. lucide-react icons: verify each name exists.

## Renderer -> main bridge
`window.zot.invoke(channel, payload)` returns a Promise of the handler's result.
`window.zot.on(channel, cb)` subscribes to main -> renderer events and returns an unsubscribe function.
Only `src/app/api.js` touches `window.zot` (lint rule `no-restricted-syntax`; `src/mockup/` is exempt). Everything else imports from it:
`import { api, on } from './api.js'` (`api('git:info', { cwd })`). `api` never rejects: a failed call resolves to `{ ok: false, error }`.
- `localPathOf(file)`: real path of a dropped or pasted File, `''` outside the desktop window or when there is none. A file
  without a path is sent as `chats:attach { dataUrl, name }` instead (25 MB limit checked before reading).
- `hostCaps()`: Promise of `app:info`'s `caps`, asked once and cached; `{}` outside the desktop window.
- `openExternal(url)` (true if handled) and `setWindowTheme(t)`: window chrome, no-ops without the bridge.
- Refusals that carry a flag besides `ok: false, error`: `missing: true` (no such channel, or not open to this caller),
  `testBlocked: true` (switched off in automated tests), `invalid: true` (`{ ok: false, error: 'That request is not valid.', invalid: true }`:
  the payload failed the channel's schema; only in enforce mode, see below).
- Schemas (zod, `electron/api/shapes.cjs` holds the shared shapes; loading them costs about 49 ms at start, median of 3 runs under Electron's own Node, measured 2026-12-18): a channel's schema is checked after the missing/remote
  check, so an unknown channel never answers `invalid`. In report mode a mismatch is only logged as
  `SCHEMA MISMATCH <channel> <path>:<code>,...` (5 issues at most, `(root)` for the top, never a value) and the handler gets the
  original payload; in enforce mode the request is refused and the handler gets the parsed value. A missing or non-object
  payload is `{}` before parsing. `electron/api/unvalidated.json` lists the channels that have no schema yet.
- Registry (`electron/api/registry.cjs`): `define(channel, { handler, input?, remote? })` (or `handle(channel, fn)`) adds a channel once
  (a second definition is ignored and logged). `remote` is `'no' | 'read' | 'write'` and defaults to `'no'`: a channel nobody marked
  does not exist for a remote caller (`missing: true`). `invoke(channel, payload, caller)` is the one path every request takes, in this
  order: channel name check, prototype keys removed, test-mode block (`testBlocked`), the `ui:set` size limit, missing or not open to
  this caller, schema check, handler (a thrown error becomes `{ ok: false, error }`, a `null` result becomes `{ ok: true }`).
  `electron/api/transport-ipc.cjs` carries it over `zs:invoke` and `electron/api/events.cjs` sends events to every window.
- Schema files: `electron/api/schemas.cjs` lists the groups and the mode of each (all four are `enforce`): `runChats` and `projects` in
  `electron/services/store.schema.cjs`, `electron/drafts.schema.cjs`, `electron/services/tasks.schema.cjs`. A new group starts in
  `report` mode and moves to `enforce` only when the unit suite and the eight app tests log no `SCHEMA MISMATCH` line
  (`node tools/tests/schema-report.mjs` counts them; `tools/tests/schema-expected.json` lists the deliberate bad payloads of tests).

## Main-process services
Each file `electron/services/<name>.cjs` exports `register(handle, ctx)`:
- `handle(channel, async (payload) => result)` registers one IPC handler (errors are caught by the wrapper).
- `ctx.emit(channel, payload)` sends an event to every window.
- `ctx.settings.get(key, fallback)` / `ctx.settings.set(key, value)`: Studio's own persisted settings.
- `ctx.audit(action, detail)`: appends to the local audit log (sensitive actions: push, merge, discard, delete, sign-in/out).
- `ctx.paths`: `{ userData, home, zotHome }`. `ctx.zotPath()` returns the zot executable to run.
- `ctx.testing`: true in automated runs. When true, never open browsers, terminals or dialogs.
Plain functions should also be exported so they can be unit-tested with node without Electron.

## Channels

### git (electron/services/git.cjs), every payload has `cwd`
- `git:info` -> `{ ok, isRepo, root, branch, detached, upstream, ahead, behind, remoteUrl,
  github: { owner, name } | null, defaultBranch, files: [{ path, oldPath?, status: 'M'|'A'|'D'|'R'|'U'|'?', add, del }],
  stashCount, lastCommit: { sha, msg, author, time } | null }`  (`isRepo: false` for a plain folder, still ok: true)
- `git:diff` `{ cwd, path }` -> `{ ok, rows: [{ t: 'h'|' '|'+'|'-', a?, b?, l }], binary, truncated }` (working tree vs HEAD, untracked files shown as all added; cap 3000 rows)
- `git:branches` -> `{ ok, current, defaultBranch, branches: [{ name, current, local, remote, ahead, behind, time (ISO), author, msg, protected, merged }] }`
  sorted by last change, newest first. ahead/behind are relative to the default branch. protected = main/master/default/release/*.
- `git:log` `{ cwd, limit }` -> `{ ok, commits: [{ sha, msg, author, time (ISO), unpushed, merge }] }`
- `git:init`, `git:fetch`, `git:pull`, `git:push`, `git:sync` (pull then push), `git:stash`, `git:unstash`, `git:undoCommit` (soft reset of the last commit, refused when it is already pushed)
- `git:commit` `{ cwd, message, push? }` stages everything, commits; with `push` also pushes (setting upstream when missing)
- `git:discard` `{ cwd }` saves everything (including untracked) to a stash named `studio-backup <ISO time>` and leaves a clean tree. Never deletes work irrecoverably.
- `git:newBranch` `{ cwd, name, from? }`, `git:checkout` `{ cwd, name }` (remote-only branch gets a local tracking branch; refuses with a clear message when uncommitted changes would be overwritten)
- `git:deleteBranch` `{ cwd, name, remote? }` refuses the current and protected branches
- `git:setRemote` `{ cwd, url }`, `git:clone` `{ url, dir }`
- `git:abortMerge` `{ cwd }` cancels an unfinished merge, rebase, cherry-pick or revert (`git <op> --abort`); when only
  stash-restore conflicts are left, those files go into a `studio-backup` stash instead -> `{ ok, message, operation?, backup? }`
- `git:remoteCheck` `{ cwd }` (read) -> `{ ok, hasRemote, local, urls }` (`local` = every remote is a folder on this computer;
  urls have credentials masked)
Every mutating call resolves `{ ok: true, message }` or `{ ok: false, error, detail? }` and emits `git:changed` `{ cwd }`.
Extra result fields the UI reads: `needsIdentity`, `conflict` + `conflicts: [paths]`, `operation` (unfinished merge/rebase),
`protected`, `notMerged`, `backup`, `kept` (files discard/stash left in place because they changed during the backup).
`git:info` also returns `unborn`, `filesTotal`, `filesTruncated`, `operation`.

Protected branches: `git:deleteBranch` refuses main, master, the default branch, `release/*` and every entry of the
Studio setting `git.protectedBranches` (exact names or a trailing `*`, case-insensitive on Windows), locally and online,
with or without `force`. The list is read by the main process on every call and is never taken from the payload.
`git:pull` never merges unless `allowMerge: true`; `git:sync` = pull (fast-forward only) then push; nothing ever
force-pushes. `git:discard` and `git:stash` remove only files whose content is safely inside the backup stash.

### github (electron/services/github.cjs), uses the `gh` CLI
- `gh:status` -> `{ ok, installed, loggedIn, user }`
- `gh:repos` `{ query?, limit? }` -> `{ ok, repos: [{ nameWithOwner, private, description, updatedAt, url }] }` (the user's and their orgs' repos)
- `gh:createRepo` `{ cwd, name, private, description? }` creates the repo from the folder, sets `origin`, pushes when there are commits -> `{ ok, url, nameWithOwner }`
- `gh:connectRepo` `{ cwd, nameWithOwner }` sets `origin` to an existing repo (no force push; fetches) -> `{ ok, url }`
- `gh:prs` `{ cwd }` -> `{ ok, prs: [{ number, title, branch, draft, checks: 'passing'|'failing'|'pending'|'none', review, url, mine }] }`
- `gh:createPr` `{ cwd, title, body?, draft? }` -> `{ ok, url, number }`
- `gh:mergePr` `{ cwd, number, deleteBranch? }` squash merge -> `{ ok, message }`
- `gh:login` opens a terminal running `gh auth login --web` (no-op when `ctx.testing`)

### dev server (electron/services/devserver.cjs)
- `dev:detect` `{ cwd }` -> `{ ok, found, cmd, script, framework, defaultPort }` (reads package.json; knows next, vite, astro, nuxt, remix, sveltekit, cra, gatsby, eleventy)
- `dev:apps` `{ cwd }` -> `{ ok, apps: [{ sub, cmd, framework, defaultPort, builtin, subdir }] }` every site or app in the project folder (`sub: ''`) and its subfolders (one level, plus apps/ packages/ sites/ projects/; node_modules, dist, build, public and similar are skipped). The window runs the one of the open chat: `chats:list` gives each chat `app` (worked out after every run from the files zot wrote, or picked by hand through `chats:setMeta { app }`), `chats:app { key }` works it out once for an older chat. A subfolder site uses the dev id `<projectId>::<sub>` and keeps its settings in `project.apps[sub]` (`projects:update { id, patch: { app: sub, dev } }`). `extra`: folders the person chose by hand (`project.appDirs`, relative), listed after the scan with `chosen: true` even when deeper; gone or empty ones are left out. `projects:update { id, patch: { addApp: <absolute folder> } }` -> `{ ok, project, sub }` adds one (inside the project, must hold a site, max 24); `{ removeApp: sub }` takes it out. The window asks `dev:apps` again when the project changes, after every `run:exit`, each time the dev server panel opens, and on the event `projects:sitesChanged { path }` (awareness: a package.json or index.html was written or removed in that project, by anyone; one event per burst, 600 ms).
- `dev:start` `{ id, cwd, cmd?, port, lan?, label? }` -> `{ ok, port, pid }` starts it with the chosen port (PORT env plus the framework's own port flag; `lan` adds the host flag). Refuses a busy port with `{ ok: false, error, busyBy }`. `label` is how the person calls it ("TestStudio / auto-limar"): shown in `dev:list`, `dev:status` and in the "port is used by" error, whose `busyBy` then has `studio: true, id, label`; `dev:ports` gives `serverId` and `label` for ports held by Studio's own servers.
- `dev:stop` `{ id }`, `dev:status` `{ id }` -> `{ ok, running, port, pid, startedAt, ready, url, lanUrl, log: last 200 lines }`
- `dev:list` -> `{ ok, servers: [...] }`
- `dev:ports` -> `{ ok, ports: [{ port, pid, name, mine }] }` listening TCP ports with the owning process name (common dev ports 3000-9999 first)
- `dev:lanIp` -> `{ ok, ip }`
Events: `dev:changed` `{ id }`, `dev:log` `{ id, line }`. All servers are stopped (process tree killed) when the app quits.

### updates (electron/services/updates.cjs)
Source: GitHub Releases of `MilosKnezevic2/zot-studio-public`, published by tools\release.bat: the newest stable
`releases/latest/download/latest.yml`; on the beta channel also the beta pointer `releases/download/channel-beta/latest.yml`
(a fixed pre-release holding the signed latest.yml of the newest beta `vX.Y.Z-beta.N`, written by `release.mjs --beta`);
the installer always from `releases/download/v<version>/<name>`. Channel = Studio setting `update.channel`
(`'stable'` default, `'beta'`): on beta the higher version of the two files wins (semver order, a pre-release is lower
than its release); a pointer that is missing, unsigned or broken is only logged and the stable release is used as on
stable. Nothing older than the running version is ever offered. Feeds are read by `update-feed.cjs`. Only a packaged Studio updates itself. Every address, and every redirect, is
checked before it is requested (github.com and *.githubusercontent.com only, https). In Studio the transport is
Electron's `net.request` (system proxy); `net.fetch` is not used because it cancels a manual redirect.
Signed: latest.yml must carry `zsSignature:`, an Ed25519 signature of `version`, `path` and `sha512` made by tools/release.mjs
with the release key (`%USERPROFILE%\.zot-studio\update-signing-key.pem`, created by `node tools/update-key.mjs --create`).
The public key is in `electron/services/update-sig.cjs`. Unsigned or wrongly signed -> `{ ok: false, unsigned: true }`, nothing
is downloaded.
- `update:check` -> `{ ok, current, latest, available, channel, from: 'stable' | 'beta', releaseDate, source, ready, readyVersion,
  downloading, backingUp, downloadError }` or `{ ok: false, error, channel, off | empty | offline }` (`stale: true` when the
  channel changed to Stable during the check). Also runs 20 s after start, then every
  30 min (stable) or 5 min (beta). Changing `update.channel` through `cfg:studioSet` runs one check at once and emits
  `update:checked { channel }` when it is done. A newer version emits
  `update:available { version }` and starts a background download into %TEMP%\zot-studio-update; when its SHA-512
  matches latest.yml the backup before the update runs (`backingUp`; at most 30 min), and only after it settled (also when
  it failed) it emits `update:ready { version }`. A downloaded beta is deleted as soon as the channel is Stable. A
  mismatch, a stall (60 s without data) or a cut connection deletes the file and is reported as `downloadError`.
- `update:last` -> `{ ok, last, enabled, source }`.
- `update:install` checks the downloaded installer once more, then quits Studio normally; as the last step of the
  quit it starts the installer with `/S --force-run` (silent, Studio starts again). In tests it stops after the check
  (`{ started: false, testing: true, args }`).
- Backup when an update is ready: once the download is checked, `ctx.backupForUpdate(version)` (main.cjs ->
  `zotcfg.backupForUpdate`) runs and the update is not ready until it has settled: success, `{ ok: false }`, a throw or the
  30-minute limit (a hanging network folder). Only then does `update:ready` fire. A failed backup is logged and does not
  stop the update. So Restart now, the idle install and the install on close cannot start before the backup is done.
  Until then `update:last` answers `backingUp: true` and no `readyVersion`. It runs once per downloaded version.
- Idle install: every 30 s, when an update is ready, no run and no dev server is active and the system has been idle
  for 3 min (`powerMonitor.getSystemIdleTime`), it installs the same way. It does not wait for the backup separately,
  because nothing is ready before the backup settled. On a normal close with an update ready,
  the installer runs with `/S` only (Studio stays closed).
- Tests: `ZOT_STUDIO_UPDATE_URL=http://127.0.0.1:<port>/` (tests only) replaces GitHub, `ZOT_STUDIO_UPDATE_PUBKEY` (tests only)
  replaces the public key with a throwaway test key,
  `ZOT_STUDIO_UPDATE_STALL_MS` shortens the stall limit, and downloads go to %TEMP%\zot-studio-test\update. The test server serves
  `latest.yml`, `beta/latest.yml` and `v<version>/<name>`; `update:testLog` (registered only with a test URL) -> `{ ok, hits }`
  returns its request log (`tools/tests/upd-server.mjs`, `/__log`).

### zot updates (electron/services/zotupdate.cjs, zot-release.cjs, zot-swap.cjs)
Keeps the `zot` CLI at its newest release without asking. Only in the packaged app on Windows, setting `zot.autoUpdate` (default true).
- `zotUpdate:status` `{}` -> `{ ok, enabled, on, state: 'idle' | 'current' | 'waiting' | 'downloading' | 'error' | 'unsupported', version?, latest?,
  error?, checkedAt?, last: { version, from, at } | null }`. Event `zotUpdate:done { version, from }` after a successful swap.
- 45 s after start, then once per local day (a timer every 30 min looks whether a new day began; the day of the last check that
  reached the release is `checked` in `zot-update.json`, so a restart that day does not ask again; offline does not count): `checksums.txt` of the newest release of `patriceckhart/zot` (names the version and the SHA-256; no API
  call). A newer version is downloaded and checked against that SHA-256. zot releases carry no signature, so this is the same trust as
  `zot update` and zot's installer: GitHub over https plus the checksum.
- The new exe is written next to zot.exe as `zot.studio-new.exe` and tried there with an empty zot home: `--version` must match and
  `--help` must list every option Studio passes (`NEEDED`). Then one test chat (`zot-probe.cjs`): a server on 127.0.0.1 plays the model
  (zot's llama.cpp provider, no tokens, none of the person's keys), and the live output and the saved chat are read with Studio's own readers.
  30 s at most. Not covered: the zot extension (`--ext`) and the real AI providers.
- The swap happens only when no zot started by Studio runs (`zot-cli.cjs`: `holdStarts`, `whenFree`, `onIdle`); starts wait meanwhile, 45 s at
  most. A zot in a terminal keeps running from the renamed old file. The old exe stays as `zot.studio-prev.exe` and goes back when
  `--version` fails after the swap. A version that failed is tried again after an hour, and skipped after 3 tries (`<userData>/zot-update.json`, also used to repair a swap that a crash stopped).
- Left alone, with a reason in `error`: a link or package manager shim, a version 0.0.0 (own build), a folder Studio may not write to.
- Tests: `ZOT_STUDIO_ZOT_UPDATE_URL=http://127.0.0.1:<port>/` and `ZOT_STUDIO_TEST_ZOT_EXE` (inside %TEMP%\zot-studio-test), both needed;
  `ZOT_STUDIO_ZOT_UPDATE_FIRST_MS`. Fakes: `tools/tests/zot-fakes.mjs`.

### site check (electron/services/sitecheck.cjs)
- `site:scan` `{ id, baseUrl, widths: [360, 393, ...], maxPages?, startPath? }` -> `{ ok, issues, pages: [{ path, title, status }], failed: [{ path, msg }], widths, cancelled, ms, pagesTruncated }`
  issue = `{ id, route, path, title, type: 'overflow'|'break'|'toobig'|'tap'|'small'|'zoom'|'alt', sev: 'error'|'warn', label, sel, sitePath (css path), msg, amount, count, widths: [...], worstW }`
- `site:cancel` `{ id }`; event `site:progress` `{ id, done, total, path }`
- `seo:scan` `{ baseUrl, paths: ['/', '/team'] }` -> `{ ok, score (0-100), pages: [{ path, checks: [{ id, label, ok, detail }] }], site: [{ id, label, ok, detail }] }` (lead)

### settings (electron/services/zotcfg.cjs): see the settings task
- `cfg:studioGet` -> `{ ok, settings }` with keys such as `git.confirmPushDefault`, `git.confirmMerge`, `git.protectedBranches`, `quality.responsive`, `quality.seo`, `quality.a11y`, `quality.blockCommitOnFail`, `dev.autoStart`, `dev.lan`, `update.channel` (`'stable'` | `'beta'`). Event `settings:changed` `{ key }`.
- `cfg:limits` `{ refresh? }` -> `{ ok, accounts: [{ provider: 'anthropic'|'openai-codex', name, plan?, windows: [{ id, label, percent (0-100), resetsAt (ISO), active? }], error? }], at }`. Subscription usage windows (5 hours, weekly, per model) read with the sign-in in auth.json from the provider's status endpoint: no tokens are spent, nothing changes, no token is ever returned. Cached 60 s. In test mode no provider is called (`testing: true`, or the prepared file named by `ZOT_STUDIO_TEST_LIMITS`).

- Backups (channels of the same service; the code is in `electron/services/backup.cjs`):
  - `cfg:dataInfo` -> `{ ok, sessionsDir, sessionCount, sessionBytes, studioDir, backupsDir, folder, machine, auto, keep, backups: [{ file, name, time, bytes, files, machine, mine }], lastAuto }`.
    `folder` is the chosen backup folder ('' = Studio's own `<userData>ackups`); in a chosen folder each computer
    writes to `<folder>Zot Studio backups<computer name>`, and the backups of other computers there are listed too.
  - `cfg:backupNow` -> `{ ok, folder, files, bytes, skipped, failed, tooBig, notCopied, removed }`. Copies sessions,
    Studio's media and its top-level .json files, never auth.json. Keeps the newest `data.keepBackups` (default 10)
    of this computer only. A chosen folder that is gone -> `{ ok:false, unreachable:true }`, never created anew.
  - `cfg:setBackupFolder` `{ path }` -> `{ ok, folder, backupsDir }`. '' resets. Refused: missing, not writable,
    inside the sessions or media folder.
  - `cfg:restoreBackup` `{ file }` (one of `backups[].file`) -> `{ ok, from, safety, chatsAdded, chatsKept, mediaAdded, failed, projectsAdded, entriesAdded, draftsAdded, stateMissing, stateUnreadable }`.
    Makes a safety backup first, then only adds what is missing (chats, attachments, projects, titles, settings,
    drafts); nothing is replaced or removed. Emits `projects:changed` and `chats:changed`.
  - Daily backup (`data.autoBackup`, default on): 2 min after start and every hour, a backup when this computer's
    newest is a day old. Event `data:backup` `{ at, ok, error?, folder?, files? }`; a failure shows the window
    notice `backup` until a backup works again.
  - `zotcfg.backupForUpdate(version)` (not a channel; `ctx.backupForUpdate` for updates.cjs) -> `{ ok, skipped?: 'recent', folder?, files? }`
    or `backupNow`'s failure (`{ ok: false, error, unreachable? }`). Runs even when `data.autoBackup` is off; skipped when this
    computer's newest backup is under 60 minutes old. Its `backup.json` has `reason: 'update <version>'` (other backups have no
    `reason`; a `reason` in the `cfg:backupNow` payload is dropped). A failure raises the notice `backup`, a success clears it; both emit `data:backup`.
  - State snapshot per version (main.cjs, `electron/state-snapshot.cjs`): `studio-state.json` has `appVersion` (string, at
    most 40 characters: the Studio version that last saved it; a restore never takes it from a backup). When the loaded state
    has another `appVersion`, the file Studio loaded (main, `.bak` or a side file) is first copied to
    `studio-state.before-<version>.json` in the Studio data folder (temp file, then rename), before anything is saved. An
    existing snapshot of that version is never replaced; the newest 3 are kept. A failure is logged and never stops the start.

### projects: dev server detection (electron/services/store.cjs)
- A project without a dev setup is looked at again after every run in it ends and when the project list loads, so a site that zot just created gets the dev server button by itself. `projects:update` `{ patch: { dev: null } }` switches it off for good (`devOff`); `{ patch: { redetect: true } }` looks again and switches it back on.

### task lists (electron/services/tasks.cjs)
One list per project, stored in studio-state.json under `taskLists[projectId]`:
`{ id, projectId, mode: 'separate'|'single', status: 'idle'|'running'|'paused'|'failed'|'stopped'|'done'|'waiting', goal, planChatKey,
chatKey (single mode), provider, model, reasoning, current, plan: { status: 'running'|'ready'|'failed', runId, chatKey, prompt, error, count } | null,
tasks: [{ id, title, prompt, status: 'pending'|'running'|'done'|'failed'|'skipped', chatKey, sessionPath, runId, startedAt, endedAt, error, checks }] }`.
Limits: 50 tasks, title 200 and prompt 20000 characters (longer text is cut). Every call answers `{ ok, list }` or `{ ok: false, error }`;
inputs are checked by `electron/services/tasks.schema.cjs` (see "Channel inputs checked by a schema" below, `invalid: true`).
- `tasks:get { projectId }`, `tasks:add { projectId, title, prompt, after? }`, `tasks:update { projectId, id, patch: { title?, prompt?, status?: 'pending' } }`,
  `tasks:remove { projectId, id }`, `tasks:move { projectId, id, to }`, `tasks:clear { projectId, which: 'finished'|'all' }`,
  `tasks:setMode { projectId, mode }`. The running task cannot be changed, moved or removed.
- `tasks:start { projectId, provider, model, reasoning, mode? }` runs the pending tasks one at a time (failed tasks go back in line
  first). `tasks:retry { projectId }` = start with the list's model. `tasks:pause { projectId, pause }` pauses the running zot
  (`run:pause`) and holds the list (`warning` when zot could not be frozen). `tasks:skip { projectId, id? }` stops the running task
  (or marks a pending or failed one) as skipped and goes on. `tasks:stop { projectId }` stops the running task (failed, "Stopped by you")
  and the list. Start (Continue) pressed before that zot has ended puts the stopped task back in line: it runs again.
- `tasks:plan { projectId, prompt, provider, model, reasoning }` starts the read-only plan run: `store.startRun(o, { plan: true })` adds
  `--tools read,glob`, always loads Studio's extension and sets `ZOT_STUDIO_PLAN=1`, so the extension registers `propose_tasks
  { summary, tasks: [{ title, prompt }] }`. Its call reaches the bridge as op `plan`; only the list whose `plan.runId` is that run accepts
  it (once). The tasks are added as pending and nothing runs until `tasks:start`. A full list (50) is refused before zot starts;
  a list that fills up while zot plans fails the plan with that reason.
- A task is failed when zot exits with an error or is stopped, or when the project has automatic checks (`settings.checksAuto`) and they
  fail. The list then stops (`failed`) and waits for the person. With all run places taken the list is `waiting` and starts with the next
  run end (waiting lists get a freed place before a task's checks run). In one chat mode the list also waits while the person's own
  run works in that chat (`store.chatBusy(key)`); it announces no task there. A failure while the list is `paused` also stops it. Stop or
  Skip pressed while zot is still starting stops zot as soon as it runs. On start of Studio a task still `running` becomes failed and the
  list `failed`; nothing starts.
- Events: `tasks:changed { projectId, list }`; `tasks:run { projectId, taskId?, plan?, runId, chatKey, sessionPath, title, prompt, parent,
  cwd, provider, model, reasoning, mode }` (the window shows that chat and follows its output). `run:exit` has `queue: true` for these runs
  (the window then does not start its own automatic checks). `store.onRunEnd(fn)` gives services every run end
  `{ runId, chatKey, code, stopped, sessionPath, stderr, error, modelSwap }`; `startRun(o, internal)` takes `internal` only from the main process
  (`run:start` from the window never passes it).
- Model swap: zot runs a model it does not know with its default and says so only on stderr (`model "X" is not in the active
  catalogue; using "Y" instead`). Store sees that line once per run: `run:model { runId, chatKey, asked, used, text }` (a toast),
  `modelSwap { asked, used }` on `run:exit` and on run end. Task lists keep it as `task.warning` / `plan.warning` (shown in the panel,
  not a failure; cleared when the task runs again).

### awareness (electron/services/awareness.cjs, awareness-view.cjs)
- `awareness:view` `{ source?: "main"|"lab", projectCwd?, chatKey?, preview?, problems?, console?, changes?, panes? }` -> `{ ok: true }` what a window shows (sent debounced by `reportView` in PreviewUI.jsx). Schema: `awareness.schema.cjs` (report mode). `panes` (main window, split view): at most 3 `{ projectCwd, chatKey: string|null, title, focused, visible }`, `[]` with one pane; with 2 or 3 panes zot gets one line per pane for every run (`- Main window, pane 2 of 3 (focused): chat "..." in <folder> (<path>)`, `(not on screen)` when folded or covered), and the preview, diff, layout and console lines say `Main window, focused pane`.
### app (electron/main.cjs)
- `app:info` -> `{ ok, version, zotVersion, zotFound, zotPath, zotMin, zotSupported, platform, home, user, userData, zotHome, packaged, testing, caps }`. `caps` = `{ preview, lab, localFiles, settings, gitWrite, terminal }` (all `true` in the desktop window; a host
  that cannot do one of them says `false` or leaves it out, and the UI hides that part. No screen reads it in 2A).
  `zotMin` is the oldest zot Studio was tested with (`'0.4.86'`, `MIN_VERSION` in `electron/zot-cli.cjs`); `zotSupported` is `true`, `false`
  (older than `zotMin`) or `null` (the version could not be read). `app:recheck` -> `{ ok, found, version, raw, path, supported }` asks zot
  again. When zot is older than `zotMin`, the notice `zot-old` (level `warn`, see `app:notices`) is set after the window is ready and
  set again or cleared by every `app:recheck`. `electron/zot-cli.cjs` locates zot, starts it for store and checks, and asks its version.
  Not yet through it (moves in Phase 2): `app:pickZot` runs its own `--version` on the picked file, and `zotcfg.cjs` (`runZot`, the
  `/login` terminals) spawns zot itself, with the path from `ctx.zotPath()` and its own handling of the scripted zot.
- `app:pickFolder` `{ start?, title? }` -> `{ ok, path | null }`, `shell:openPath` `{ path }`, `shell:showItem` `{ path }`, `shell:openExternal` `{ url }`, `shell:openTerminal` `{ cwd }`, `shell:openEditor` `{ cwd?, file? }` (VS Code), `preview:lab` `{ ...params }` opens the Preview Lab window at `#lab?<params>`
- `ai:commitMessage` `{ cwd }` -> `{ ok, message }` asks zot to write a commit message for the current changes (takes 5 to 30 s, costs tokens: call it only when the person clicks)
- `projects:update` `{ id, patch }` (e.g. `{ dev: { cmd, port, path, lan } }`) -> `{ ok, project }`; event `projects:changed`
## UI modules (src/app/)
Shared shapes: `project = { id, name, path, hue, archived, dev: { cmd, port, path, lan } | null }` (`null` project = a chat without a folder).
`toast(message)` shows a short confirmation. Dangerous actions confirm with `Modal` from `src/ui/ui.jsx`.
Devices come from `src/ui/devices.js` (`loadMyDevices`, `saveMyDevices`, `deviceLibrary`, `allDevices`, `defaultDevices`, `cleanDevices`): that file has no demo data and may be imported.
Do NOT import `src/mockup/Panels.jsx`, `Changes.jsx`, `Preview.jsx`, `Lab.jsx`, `StatusBar.jsx`, `Chat.jsx`: they pull demo data. Copy what you need. `src/ui/gitActions.js` (hover explanations for every Git action) and `src/ui/themes.js` are safe to import.

- `src/app/GitUI.jsx` (git agent): `useGit(cwd)`, `StatusBar`, `ChangesPanel`, `GitPanel`, `BranchPicker`
- `src/app/PreviewUI.jsx` + `src/app/Lab.jsx` (preview agent): `useDev(project)`, `DevPill`, `useSiteScan`, `ProblemList`, `PreviewPanel`, `ResponsiveBoard`, `DeviceManager`, Lab window
- `src/app/Settings.jsx` (settings agent)
- everything else (lead): `App.jsx`, `Sidebar.jsx`, `Chat.jsx`, `NewProject.jsx`, `Media.jsx`, `main.jsx`

### projects, chats, runs, preview, media: owned by the lead (electron/main.cjs, electron/services/store.cjs, seo.cjs)
- `projects:list` -> `{ ok, projects: [{ id, name, path, hue, archived, archivedAt, createdAt, dev: { cmd, port, path } | null }] }`
- Chat object in the renderer (`src/store.js`, already written, keep using it): `{ key, sessionPath, cwd, provider, model, reasoning,
  messages: [{ role: 'user'|'assistant'|'tool'|'compaction', time, blocks, pending?, failed?, interrupted? }], live: { text, reasoning, tools } | null,
  progress: { [toolCallId]: text }, run: { runId, status: 'thinking'|'writing'|'tool'|'finishing', tool, startedAt } | null, queue, error, usage, lastUsage }`
  Blocks: `{ type: 'text', text }`, `{ type: 'reasoning', text }`, `{ type: 'tool_call', id, name, args }`,
  `{ type: 'tool_result', callId, isError, text, images }`, `{ type: 'image', src, mime }`.
- Channel inputs checked by a schema (enforce mode; a payload that fails answers `{ ok: false, error: 'That request is not valid.',
  invalid: true }` and never reaches the handler, which still makes its own checks). A chat key is a session file (absolute, `.jsonl`, a network share included)
  or `new:<id>`; a session file is checked to be inside the sessions folder by the handler, not the schema.
  `electron/services/store.schema.cjs`:
  - `run:list {}` -> `{ ok, runs }`; `run:start { runId?, chatKey?, prompt? (10 000 000 characters at most), attachments? (50 records),
    cwd? ('' or an absolute path, a network share included), sessionPath?, provider?, model?, reasoning?, parent?, widths? }` ->
    `{ ok, runId, alias }` or `{ ok: false, error, busy? | limit? | folderMissing? | gone? | zotMissing? | invalid? }` (the window shows
    `error` in the chat); `run:stop { runId?, chatKey? }`, `run:pause { runId?, chatKey?, pause? }`.
  - `chats:list {}`, `chats:load { key (session file), limit? }`, `chats:app { key (session file) }`, `chats:setMeta { key, patch:
    { title?, pinned?, unread?, parent?, quality?, app?, appPicked? } }`, `chats:remove { keys }`, `chats:fork { key }`,
    `chats:search { query? }`, `chats:attach { files? (absolute paths), dataUrl?, name?, chatKey?, projectId? }`.
  `electron/drafts.schema.cjs`: `drafts:get { keys? }`, `drafts:set { key, value }` (`key` starts with `zs.draft.` or `zs.atts.`;
  `value` is text or a list of attachment records), `drafts:del { key?, keys? }`.
  `electron/services/store.schema.cjs` (map `projects`): `projects:list {}`, `projects:create { mode?: 'existing'|'new'|'clone', path?,
  parentDir? ('' or an absolute folder, a network share included), name?, cloneUrl?, github?: 'none'|'existing'|'new'|null, repo?,
  newRepo?: { name?, private?, description? }, git? }` (in automated runs a clone or a GitHub step answers `testBlocked` before the
  schema is checked), `projects:update { id, patch?: { name?, archived?, path?, app?, dev?: { cmd?, port?, path?, lan?, framework? } | null,
  redetect?, addApp? (absolute folder), removeApp?, settings? } }` (`settings` holds only the project setting keys, each value or
  `null`; counts, lengths and ranges as the handler allows them), `projects:remove { id, trashChats? }`.
  `electron/services/tasks.schema.cjs`: every `tasks:*` call above, `projectId` and task `id` are ids (letters, digits, `.`, `_`, `-`);
  `title` up to 2000 and `prompt` up to 10 000 000 characters are accepted and tasks.cjs cuts them to 200 and 20 000 as before;
  `which` is `'finished'|'all'`, `mode` `'separate'|'single'`, `patch.status` a task state (only `'pending'` changes anything).
  Every one of these may also answer `invalid: true`.
