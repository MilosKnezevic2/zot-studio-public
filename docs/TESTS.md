# Tests

All tests run on Windows and never touch your real chats, settings or sign-ins: they use temporary folders under
`%TEMP%\zot-studio-test` and a scripted stand-in for zot, so they spend no tokens and need no network.

## Unit tests

```powershell
npm test
```

runs `tools\tests\unit\run-all.mjs`: every `*.test.mjs` suite for the main-process services (git, dev server,
settings, backups, updates, awareness, task lists, ...). Each suite prints `PASS` / `FAIL` lines and a
`SUMMARY x/y passed` line; `run-all` ends with `All backend tests passed` or the number of failed files.
A single suite runs on its own, for example `node tools\tests\unit\updates.test.mjs`.

The git suites build local repositories with local bare repositories as remotes. Under heavy load a timing-based
test can time out: run that suite alone before treating it as a failure.

## App tests

```powershell
npx vite build --outDir .tmp-ui
tools\tests\app-bg.bat a13-settings
```

`app-bg.bat <name>` starts the real app in a hidden window with an empty throwaway profile and runs the steps in
`tools\tests\<name>.js` inside it. It returns at once; the result is in `tools\tests\out\<name>.log`
(`SUMMARY x/y passed`) with a screenshot next to it. `tools\tests\<name>.env.bat`, if present, sets extra
variables for that test (for example `ui-build.env.bat` points it at the `.tmp-ui` build).
`tools\tests\stop-test-electrons.ps1` stops test windows only. The current set is `a11` to `a17`.

In test mode the app never changes anything on GitHub, never signs in, never clones and never kills processes;
the folder picker returns the test's work folder.

### Step files

A step file is JavaScript split by lines that contain only `// ---`. Each part runs in the app window and may
be an async function that returns text for the log. `tools\tests\lib.js` is loaded first and provides
`window.T`: `T.q/qa` (query), `T.until(fn, ms)`, `T.sleep`, `T.ok(name, condition, info)` (a PASS or FAIL
line), `T.click`, `T.type(el, text)`, `T.key`, `T.health(label)` (no crash screen, no uncaught error),
`T.sum()`. A part may also return `'shot:<png path>'`, `'wait:<ms>'`, `'size:<W>x<H>'` or `'reload'`.
The backend is reachable as `await window.zot.invoke(channel, payload)` (channels: [CONTRACT.md](CONTRACT.md)).

### The scripted zot

`tools\tests\fake-zot.cjs` answers like zot's `--json` mode. Words in the message choose what it does, for
example `[slow]`, `[fail]`, `[crash]`, `[tools]`, `[big]` and `[plan]`; see the top of the file for all of them.

## Checks with the real zot

`tools\tests\awareness-live.mjs` and `tools\tests\tasks-live.mjs` run the real zot in `%TEMP%` with a model you
name (use a cheap one). They spend tokens and are never part of `npm test`.
