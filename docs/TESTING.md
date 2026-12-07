# Zot Studio: how to test it (read this fully before running anything)

Zot Studio is an Electron 38 + React 18 + Vite desktop app for the `zot` coding-agent CLI, on Windows 11.
Layout: `electron/main.cjs` (main process, one IPC bridge `zs:invoke`), `electron/services/*.cjs`
(store, git, github, devserver, sitecheck, seo, zotcfg), `src/app/*.jsx` (UI), `docs/CONTRACT.md` (channel shapes).
Several people in a company will use it. Nothing may crash, hang, lose data or leak a secret.

## Absolute safety rules (a real person is working on this computer right now)
1. NEVER open a visible window, console or browser. Start the app only through `tools\tests\app-bg.bat`
   (it runs hidden). Never start `electron.exe` or `release\...\Zot Studio.exe` any other way. Never use
   `start`, `wt`, `explorer`, `code`, or anything that shows UI.
2. NEVER touch real data: `%LOCALAPPDATA%\zot` (real chats and sign-ins), `%APPDATA%\Zot Studio`,
   `%USERPROFILE%\.gitconfig`, anything outside `%TEMP%\zot-studio-test\` and the repo. Never read, print or
   copy `auth.json` or any token. A read-only Zot Studio from earlier may be running (pid tree started 20:09):
   do not kill or touch it.
3. NEVER reach GitHub or the internet: no `gh` command that creates, changes or deletes anything, no
   `git push` to a real remote, no clone from the network. Use local bare repositories as remotes.
   The only network allowed is localhost, and `npm install` inside a temp folder if your task says so.
4. NEVER spend AI tokens: never run the real `zot` with a prompt. Tests use `tools\tests\fake-zot.cjs`.
5. NEVER run `git commit`, `git push`, `git add` in the Studio repository itself.
   The lead commits. Never run `vite build` into `dist` (see "Your own build").
6. Kill only processes you started yourself. Never `taskkill /im electron.exe` or `/im node.exe`.
7. Shell: the bash tool is `cmd /C`. NEVER type a double quote in a bash command. No pipes or loops
   inline. Put anything complex in a `.bat` / `.mjs` / `.ps1` file (created with the write tool) and run it:
   `node file.mjs`, `file.bat`, `powershell -NoProfile -ExecutionPolicy Bypass -File file.ps1`.
   Every bash call must finish within 60 s: start long things in the background, then
   `ping -n 40 127.0.0.1 >nul` and read the log.

## Running the app under test
`tools\tests\app-bg.bat <name> [nozot|-] [labsteps.js|-] [site]`
- runs `tools\tests\<name>.js` inside the app window, hidden, in the background; returns at once.
- log: `tools\tests\out\<name>.log`; final screenshot: `tools\tests\out\<name>.png`.
- profile (Studio's own data): `%TEMP%\zot-studio-test\app-<name>` (wiped at start);
  zot's folder: `...\app-<name>\zot-home` (empty, with `sessions\`); work folder returned by the folder
  picker: `%TEMP%\zot-studio-test\work-<name>` (wiped at start; with `site` it holds a small static website).
- `nozot` = zot is "not installed". Third argument = a steps file run inside the Preview Lab window.
- `tools\tests\<name>.env.bat` (optional, you create it) is called right before launch and may `set` variables:
  `ZOT_STUDIO_TEST_TIMEOUT=<ms>` (watchdog, default 240000), `ZOT_STUDIO_ALLOW_LOCAL_GIT=1` (lets
  `git:push/pull/fetch/sync/setRemote` run: ONLY with local-folder remotes), `ZOT_STUDIO_DIST=<folder>`
  (use your own build), `ZOT_STUDIO_SHOT_STEP=<ms between steps>`, `ZOT_STUDIO_PROFILE=<name>` (to reuse a
  profile; then also skip the wipe yourself by copying app-bg.bat to your own `<prefix>-bg.bat`).
- In test mode these channels always answer `{ ok:false, testBlocked:true }`: every `gh:*` that changes
  something, `gh:login`, `cfg:login`, `procs:kill`, `app:installZot`, `git:clone`, `projects:create` with
  GitHub or clone. Dialogs are replaced: `app:pickFolder` returns the work folder, `app:pickFiles` returns [].
- Use distinct names for runs that happen at the same time; several can run in parallel (each ~300 MB RAM;
  keep it to 3 at once). Each agent uses its own test-name prefix (given in your task).

### Step files
A step file is JavaScript split by lines containing only `// ---`. Each chunk is evaluated in the page
(may be an async IIFE returning a string, which is printed to the log). `tools\tests\lib.js` is prepended and
gives `window.T`: `T.q/qa`, `T.sleep`, `T.until(fn, ms)`, `T.ok(name, cond, info)` -> 'PASS ...'/'FAIL ...',
`T.click`, `T.type(el, text)` (React-safe), `T.key(key, opts, target)`, `T.drag`, `T.health(label)` (no crash
screen, no uncaught error, no sideways scroll), `T.tab(name)`, `T.text(sel, txt)`, `T.sum()`, `T.rng(seed)`.
Special return values: `'shot:<png path>'`, `'wait:<ms>'`, `'size:<W>x<H>'`, `'reload'`.
The backend is reachable in a step as `await window.zot.invoke(channel, payload)` and events as
`window.zot.on(channel, cb)`. Read `tools\tests\a1-core.js`, `a3-monkey.js`, `a4-preview.js`, `a7-main.js`
+ `a7-lab.js` as working examples. To look at a screenshot use the read tool on the png.
End each file with `T.sum()` so the log has a `SUMMARY x/y passed` line.

### The scripted zot (`tools\tests\fake-zot.cjs`)
Chosen by words in the prompt: `[slow]` (30 s of output), `[fail]` (401 error, exit 1), `[tools]` (writes
`fake-output.txt` in the project and reports one failing command), `[crash]` (dies mid-answer), `[garbage]`
(non-JSON lines), `[big]` (400-line answer with table and code). Otherwise a short markdown answer that
contains a `<script>` and an `<img onerror>` (must never execute). You may add new behaviours to this file
(keep the existing ones working).

### Unit tests (plain node, no Electron)
`node tools\tests\unit\git.test.mjs`, `devserver.test.mjs`, `zotcfg.test.mjs` (each prints PASS/FAIL lines
and `SUMMARY`). Services export plain functions for this. `tools\tests\unit\sitecheck.bat <part>` runs the
site-check suite in a hidden Electron. Add your own `*.test.mjs` next to them when a pure-node test fits.

## Your own build (only if you change files under `src/`)
`npx vite build --outDir .tmp-<prefix>` (takes ~5 s) and point your runs at it with
`set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-<prefix>` in your `<name>.env.bat`. Backend files (`electron/`) need no
build. Delete `.tmp-<prefix>` when you finish.

## Fixing what you find
- You may fix bugs ONLY in the source files listed as yours in your task. Keep fixes small and safe, re-run
  the affected tests, and never weaken a test to make it pass.
- A bug in someone else's file: do NOT edit it. Describe it precisely in your report (file, function, how to
  reproduce, suggested fix).
- Anything that cannot really work must be reported, not hidden.

## Progress file (mandatory)
The computer went to sleep once and every tester lost its unwritten findings. So: keep
`docs\test-reports\<prefix>.md` (for example `docs\test-reports\b2.md`) up to date WHILE you work.
Update it after every finished scenario group and after every bug, before starting the next thing. It holds:
scenario groups done / in progress / not started, every bug found (severity, how to reproduce, fixed or not,
which file), every source file you changed and why, the latest SUMMARY line of each test file, and what is
not verified. If you are resumed after an interruption, read that file and your logs in `tools\tests\out`
first, check that nothing of yours is still running (processes by your profile names, ports), then continue
with what is not done. Never start over, and never report a group as done unless its tests ran after the
last change to the code they cover.

A command that takes far longer than its limit usually means the computer slept: check the state of your
runs before trusting any half-written log.

## Your report (final reply)
1. What you tested (list of scenarios) and the final SUMMARY lines of your test files, run 3 times in a row.
2. Every bug found: severity (data loss / crash / wrong result / cosmetic), how to reproduce, fixed or not.
3. Files you changed.
4. What you could NOT test and why. Say plainly when something was not verified.
