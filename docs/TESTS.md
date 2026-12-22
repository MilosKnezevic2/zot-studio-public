# Tests

All tests run on Windows and never touch your real chats, settings or sign-ins: they use temporary folders under
`%TEMP%\zot-studio-test` and a scripted stand-in for zot, so they spend no tokens and need no network.

## Checks

```powershell
npm run check
```

runs three steps in order and stops at the first that fails:

- `npm run lint`: ESLint (`eslint.config.mjs`) for real mistakes only: undefined and unused names, duplicate keys,
  unreachable code, broken hook calls. No style rules.
- `npm run size`: `tools\size-check.mjs`. A source file may not grow past 400 lines, and a file that is already larger
  (listed in `tools\size-baseline.json`) may not grow at all. When a listed file shrank, `npm run size -- --update`
  lowers its entry; it never raises one.
- `npm test`: the unit tests below.

CI runs lint and size before the build, and `tools\release.mjs` runs `npm run check` before it builds a release.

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
`tools\tests\stop-test-electrons.ps1` stops test windows only. The current set is `a11` to `a19` (`a18-zot-old`: the warning for an older zot; `a19-zot-update`: zot updates itself).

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

## The packaged app

```powershell
npm run dist:dir
node tools\tests\fuses-check.mjs
node tools\tests\ext-nonode.mjs
tools\tests\packed-smoke.bat
```

`npm run dist:dir` builds `release\win-unpacked` without the installer. `tools\after-pack.cjs` (electron-builder's
`afterPack`) sets the Electron fuses of `Zot Studio.exe`: it checks `app.asar` against the hash electron-builder
writes into the exe, loads the app only from `app.asar`, and ignores `NODE_OPTIONS` and `--inspect`. Node mode
(`RunAsNode`) stays on because the zot extension runs through the exe on a PC without Node.

- `fuses-check.mjs [exe]` reads the fuses and exits 0 only when each has the wanted value; every other fuse must
  equal stock Electron.
- `ext-nonode.mjs [exe]` runs the zot extension through the exe in Node mode with no `node.exe` on `PATH`.
- `packed-smoke.bat [exe]` is `app-bg.bat` with the packaged exe: hidden window, throwaway profile, scripted zot. It
  checks that the window loads from `app.asar`, that `app:info` reports the version in `package.json` and that the
  app is healthy. Log: `tools\tests\out\packed-smoke.log`.
- `tamper-check.mjs [folder]` copies `release\win-unpacked` to `%TEMP%\zot-studio-test\tamper` and starts the copy
  hidden three times: unchanged (it must run and print its `SUMMARY` line), with one byte changed inside
  `electron/main.cjs` as stored in `app.asar` (offset read from the asar header), and with one byte changed in the
  asar header. Both changed copies must end within 20 seconds without a `SUMMARY` line. The copy is deleted afterwards.

Limits of the check (measured): Electron checks a file's hash only when that file is read. A changed file in
`app.asar` that is never read (for example a package that vite already bundled into `dist`) is not refused at start;
one that is read later ends the app at that moment. Files in `app.asar.unpacked` (`studio-ext.cjs`, `pause.ps1`)
are not covered by the check at all.

## Checks with the real zot

`tools\tests\awareness-live.mjs` and `tools\tests\tasks-live.mjs` run the real zot in `%TEMP%` with a model you
name (use a cheap one). They spend tokens and are never part of `npm test`.

### Recorded zot output

`tools\tests\unit\zot-contract.test.mjs` checks Studio's parsing against output that the real zot printed once:
`tools\tests\unit\fixtures\zot-0.5.0` (a text answer, a run that reads and writes a file, the session file and
`zot --version`). If a new zot changes its format, record it again:

```powershell
node tools\tests\zot-record.mjs claude-haiku-4-5
```

This runs the real zot twice in `%TEMP%` (the project and the session file are there; your zot home is only read by us for
the sign-in) with the model you name, so it spends tokens: about $0.015 with claude-haiku-4-5 (measured with zot 0.5.0).
Paths, user and machine names are replaced by placeholders, and the script stops if one is left, a denylist word
appears or a line looks like a secret. Review the changed fixture files before committing them, and keep the old
folder if you want to compare versions. It is never part of `npm test`.
