# Zot Studio roadmap

Written 2026-12-11. The plan for where Zot Studio goes next and in which order.

## Goal

Zot Studio makes zot easier to use and helps organise the work around it. It is a product for zot users. It will keep
growing, so every change is judged on three things: it must scale, be secure and be well made. A later goal is remote
work from a phone: the computer stays on at home or in the office, and chats are written and followed on the phone,
the way Claude Code's remote control works.

Rules for every phase:

- No server and no database that has to be paid for. Data stays on the person's computer.
- Nothing that reaches the computer from outside without a paired device and a token that can be revoked.
- Every feature gets a test, and every fixed bug gets a test that would have caught it.
- A phase that makes a later phase safe comes first, even when the later one is more exciting.

## Phase 0: clean-up and signed updates (in progress)

- Remove dead code: `src/App.jsx`, `src/styles.css`, `src/components/`.
- One command runs every current test. Old one-off scripts move to `tools/archive/` and stay out of the public copy.
- A test that needs a private file skips cleanly in the public copy.
- Internal notes for coding agents stay out of the public copy; a short public guide to the tests replaces them.
- CI on the public repository: Windows, build and unit tests on every push.
- Signed updates: releases are signed with a key that only the owner holds. Studio carries the public key and refuses
  an update that is not signed with it, so a taken-over GitHub account cannot ship an update.

## Phase 1: stabilisation release (no new features)

- **CI gate.** Every push builds and runs all tests. A red run means no release.
- **Linter that stops growth.** ESLint, no unused code. Files and functions may not grow past their current size, and
  new files stay under about 400 lines. Existing large files shrink only when they are changed anyway.
- **One layer for zot.** A single module is the only place that starts zot and reads its output and session files.
  Studio checks zot's version at start and says clearly when it is older than the lowest supported version. Tests run
  against recorded real zot output, so a change in zot's format shows up as a failing test instead of a broken app.
- **Backup before an update installs.** The backup feature from 1.2.0 runs right before the installer starts.
- **Electron fuses.** Turn on the integrity check of the app package. `RunAsNode` stays on: the zot extension runs
  through `ELECTRON_RUN_AS_NODE` on computers without Node (see CLAUDE.md, awareness).
- **CHANGELOG.md** that a person can read, also used for the release notes.
- **Beta channel.** The owner gets a new version first; everyone else gets it once it has run well. A way back to the
  previous version.
- **Update check interval** reviewed (now every 5 minutes; 30 to 60 minutes is enough if speed is not needed).

## Phase 2: foundation for growth

- **Every channel checked against a schema.** Each `zs:invoke` channel gets a schema (for example zod) for its input,
  generated from or kept next to `docs/CONTRACT.md`. A request that does not match is refused before it reaches a
  service. This is required before Phase 3: with remote access every channel is a door to the computer.
- **Backend independent of Electron.** The services are reachable through one API layer that works over IPC
  (desktop) and over a WebSocket (remote). Electron-only parts (windows, dialogs, tray) stay in `main.cjs`.
- **UI that runs in a normal browser.** Everything goes through `window.zot`; no Electron-only calls in `src/`.
- **TypeScript step by step.** JSDoc types and `checkJs` first, then file by file. Never all at once.
- **Feature folders over time.** `features/git`, `features/preview`, `features/settings`, each with its UI, logic and
  tests. Only the part that is being changed moves; no big move of everything.
- **Decision notes (ADR)** in `docs/decisions/`: why Electron, why one IPC channel, how updates work, how remote
  access is secured.

## Phase 3: remote access from a phone

- **Remote access switch** in Settings, off by default. When on, Studio starts a small HTTPS and WebSocket server.
- **Reached over Tailscale** (a private network between the person's own devices), never opened to the internet.
  No server of ours, no account of ours.
- **Pairing with a QR code.** Each phone gets its own token, listed in Settings and revocable at any time.
- **Limits on the phone.** Push, deleting, sign-ins and API keys are off or need an extra confirmation. Everything is
  written to the activity log.
- **Mobile UI as a web app (PWA)** added to the home screen: chat list, write messages, follow a running task, Stop
  and Pause, see changes. A store app only if the web app is not enough.
- **Keep the computer awake** while remote access is on.

## Alongside every phase

- Three to five real users, watched while they work, before features are added.
- A "Make a report" button: a zip of logs with secrets removed, which the person sends themselves. No crash data
  leaves the computer on its own.
- The Diagnostics group in Settings, About gains git and gh versions.
- Later: load Settings, Git and Preview only when opened (the main bundle is about 700 KB), and show only the
  visible messages in long chats.
- Code signing certificate (removes the Windows warning): an owner decision, still open.
