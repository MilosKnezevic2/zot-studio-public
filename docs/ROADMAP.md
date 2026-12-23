# Zot Studio roadmap

Written 2026-12-11, last updated 2026-12-23. The plan for where Zot Studio goes next and in which order.
How work is done: [ENGINEERING.md](ENGINEERING.md). The detailed plan of each phase is kept with the internal
working notes (`docs/superpowers/`).

## Goal

Zot Studio makes zot easier to use and helps organise the work around it. It is a product for zot users. It will keep
growing, so every change is judged on three things: it must scale, be secure and be well made. A later goal is remote
work from a phone: the computer stays on at home or in the office, and chats are written and followed on the phone.

Rules for every phase:

- No server and no database that has to be paid for. Data stays on the person's computer.
- Nothing reaches the computer from outside without a paired device and a token that can be revoked.
- Every feature gets a test, and every fixed bug gets a test that would have caught it.
- A phase that makes a later phase safe comes first, even when the later one is more exciting.

## Status

| Phase | What | State |
|---|---|---|
| 0 | Clean-up, signed updates, CI | released as 1.4.0 (2026-12-11) |
| 1 | Stabilisation release 1.5.0 | released: betas 1.5.0-beta.1 (2026-12-12) and beta.2, stable 1.5.0 (2026-12-18) |
| 2A | Foundation: API registry, first schemas, types, data versions | done; on the beta channel since 1.5.1-beta.1 (2026-12-18) |
| - | Automatic zot updates, new logo and look, split view | done 2026-12-22 and 2026-12-23 on the owner's request; in 1.6.0-beta.1 to beta.3, published as betas |
| Now | 1.6.0 stable (2A and the three features above) | after a trial on the beta channel, see "Now: 1.6.0" |
| 2B | Reports, faster start (1.7.0), then schemas and splits (1.7.1) | planned 2026-12-23, waits for the owner's yes |
| 3 | Remote access from a phone | designed; owner decisions D3, D8 to D10 taken 2026-12-18 |
| 4 | Product features (list below) | ideas, owner picks the order |

## Phase 0: clean-up and signed updates (released as 1.4.0)

- Dead code removed. One command runs every current test. Old one-off scripts archived and kept out of the public copy.
- CI on the public repository: build and unit tests on every push.
- Signed updates: releases are signed with a key only the owner holds; Studio refuses an update without that
  signature, so a taken-over GitHub account cannot ship an update.

## Phase 1: stabilisation release (no new features)

Plan: `docs/superpowers/plans/2026-12-11-phase1-stabilisation.md` (7 tasks).

1. **Lint, size ratchet, one check command.** ESLint for real mistakes only. Large files may not grow; new files stay
   under 400 lines. `npm run check` gates every release.
2. **One layer in front of zot.** One module starts zot. An older zot than the tested one shows a warning. Recorded
   real zot output pins the format Studio depends on, so a change in zot shows up as a failing test.
3. **Safety net around updates.** A backup when an update has been downloaded; a copy of the state file at the first
   start of every new version.
4. **Electron fuses.** The packaged app checks its own code and ignores `NODE_OPTIONS` and `--inspect`.
5. **CHANGELOG.md**, also the source of release notes.
6. **Beta channel.** New versions reach the owner first, everyone else when they have run well.
7. **Final round**, then 1.5.0-beta.1, a watched self-update to beta.2, then 1.5.0.

Measured in the final round (2026-12-12, version 1.5.0-beta.1):

- `npm run check`: lint and size ok, 24 of 24 unit suites green in 8 minutes.
- Packaged app: installer `Zot-Studio-Setup-1.5.0-beta.1.exe` (107,612,833 bytes) built in 83 seconds; fuses 8/8, extension without Node 18/18,
  packed smoke test 6/6, tamper check 9/9.
- `tools\release.bat --beta --dry-run`: checks, build and signing pass; it lists the three `gh` commands it would run and pushes nothing.
- Three rounds of unit suites plus app tests a11 to a18 (about 98 minutes): unit 24/24 suites in round 1, 23 of 24 in round 2
  (git2 H, "file is locked", 58/59) and 23 of 24 in round 3 (store E05, 44/45; passed 45/45 alone). App tests, all three rounds:
  a11 33, a12 31, a13 48 (49 PASS lines), a14 34, a15 20/20, a16 34/34, a18 13/13 every round; a17 78/78 in rounds 1 and 2, 76/78 in
  round 3 and twice alone (S6, one chat while the person writes: "This chat is already working"). Cause: a test race, not an app
  bug. When Pause lands while the task's zot is already running, Pause freezes that run as designed and the chat stays busy; S6
  only expected the other path. Fixed in the test: a17 79/79 three times alone, a16 34/34, unit tasks 31/31. git2 H
  failed once alone ("file is locked" under load) and passed 59/59 on the next run.
- a12 now expects the "You stay on this beta" text on a beta version and its absence on a stable one.

## Now: 1.6.0

1.6.0 carries everything since 1.5.0: Phase 2A, automatic zot updates, the new look and split view. There is no separate
1.5.1. No new feature goes in before it is stable; only fixes.

1. The last 1.6.0 beta runs on the owner's computer and on two or three others for about a week of normal work. Automatic
   zot updates need this most: they replace `zot.exe` on every computer without asking, and have run on one so far.
2. Watch: a zot update while chats work, split view with real chats, a Studio update while a chat works.
3. The format check uses recordings of zot 0.5.0, while Studio already installs newer ones: record the newest once
   (`tools/tests/zot-record.mjs`, real zot, about $0.015).
4. All app tests (a11 to a20) three times, then 1.6.0 with the owner's yes.

## Phase 2: foundation for growth

2A is done. Plan for 2B: `docs/superpowers/plans/2026-12-23-phase2b-speed-and-structure.md`.

Design: `docs/superpowers/specs/2026-12-11-phase2-foundation-design.md`.

- Every channel between the window and the main process is defined in one registry with a schema for its input.
  A list of channels without a schema only shrinks.
- Types through JSDoc and `checkJs`, file by file; new files are checked from the start.
- The UI runs in Electron and in a normal browser through one bridge module.
- Production code leaves `src/mockup`; large files are split in a planned order; code moves into feature folders
  when it is touched.
- State migrations as tested functions.
- Speed budgets, measured per release: at most 550 KB of JS before the first screen (947 KB on 2026-12-23), a
  2,000-message chat opens in under a second.
- "Make a report" for support; short decision notes.

## Phase 3: remote access from a phone

Design: `docs/superpowers/specs/2026-12-11-phase3-remote-design.md`.

- Off by default. Studio listens on the computer only; the phone reaches it through Tailscale, a private network
  between the person's own devices. No server of ours.
- A phone is paired with a QR code and a confirmation at the computer, listed in Settings and removable at any time.
- A phone can read chats, write messages, follow and stop tasks, run task lists and see changes. It cannot reach
  Settings, sign-ins, keys, GitHub or anything that deletes.
- The phone UI is a web app added to the home screen. Notifications when a task ends come as a second step.
- A security review by a second reviewer and two weeks on the beta channel before it reaches everyone.

## Phase 4: product ideas

Not planned yet. Ordered by how much they help a person per unit of work; the owner chooses.

1. **Undo a task.** Before every run Studio records the state of the project's files; one click puts them back as
   they were before that message. The biggest gain in trust, and it makes remote work safer.
2. **Long chats that stay fast.** zot does not shorten a long chat by itself in the mode Studio uses. Studio warns
   when a chat is close to the model's limit and offers "Continue in a new chat with a summary".
3. **Notifications on the phone** when a task finishes, fails or a task list stops (Phase 3, second step).
4. **A workspace per chat.** Each chat works in its own copy of the project (git worktree), so two chats never
   overwrite each other; the result is merged when the person accepts it. Replaces today's "two chats on one file"
   warning with a real fix.
5. **First-run guide.** Install zot, sign in, add the first project, choose a backup folder. Needed once people who
   were not set up by the owner install Studio.
6. **Scheduled task lists.** Run a list at a set time or when the computer is idle, with a spending limit.
7. **A shared library for a team** without a server: prompts, checks and task-list templates exported to and
   imported from a file or a Git repository.
8. **A hard budget per project** in addition to today's warnings.
9. **macOS and Linux builds.** After Phase 2; the Windows-only parts (Pause, process clean-up, installer) need
   their own versions.
10. **UI in more languages.**

## Alongside every phase

- A feature asked for in between gets its own line in the status table, and is released before the next phase starts.
- A newer Electron (38 is installed, 45 is the newest) as its own small release between 2B and Phase 3.
- Three to five real users, watched while they work, before features are added.
- No crash data or usage data leaves the computer on its own.

## Decisions for the owner

| No. | Question | Recommendation | Needed for |
|---|---|---|---|
| D1 | How often should Studio look for updates? | Stable every 30 minutes, beta every 5 | Phase 1, task 6 |
| D2 | Beta channel as described, owner on beta? | Yes | Phase 1, task 6 |
| D3 | Tailscale as the only way in for remote access (first version)? | Decided 2026-12-18: yes | Phase 3 |
| D4 | Buy a code-signing certificate so Windows stops warning at install? | Decide after 1.5.0; compare offers then | any time |
| D5 | The public repository's `main` may be ahead of the stable release (it also carries beta code)? | Yes | Phase 1, task 6 |
| D6 | Which Phase 4 ideas first? | 1, 2 and 5 | after Phase 1 |
| D7 | Run CI on the private repository too (uses GitHub Actions minutes), or rely on the local check? | Local check plus public CI | Phase 1, task 1 |
| D8 | May a phone start runs that change files? | Decided 2026-12-18: yes, logged, with a banner on the computer | Phase 3 |
| D9 | Git commit and push from the phone? | Decided 2026-12-18: later, each with a confirmation | Phase 3 |
| D10 | Web app on the home screen, or a store app? | Decided 2026-12-18: web app | Phase 3 |
