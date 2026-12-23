# Zot Studio

A Windows desktop app for the [zot](https://zot.sh) coding agent. Zot Studio is the window; the work behind it is done by `zot`. Every chat message starts a real `zot` process, and every chat is a normal zot session.

## Features

- **Projects and chats**: sidebar by project or by date, sub-chats (branching a conversation), archive, full-text search across chats (Ctrl K). Split view shows up to three chats side by side on a wide screen.
- **New project**: an existing folder, a new folder or a clone from GitHub. Choose right away: no GitHub, connect to an existing repo, or create a new one (private or public).
- **Git and GitHub**: status bar with the branch and one-click actions, all branches with their last change, a changes panel with diffs, commit, push, pull, pull requests and Squash & merge.
- **Dev server**: start and stop, pick a port, see which ports are taken and by whom, the address and a QR code for your phone.
- **Preview**: the real page from the dev server at the widths of your devices, a list of problems per page and width, and the Preview Lab in its own window.
- **Awareness**: every message carries a short `<studio-context>` block, so zot knows what changed outside the chat, what you see in the Preview, and what other chats did. A zot extension stops zot from overwriting a file someone changed after zot last read it.
- **Task lists**: a list of jobs per project that zot works through one at a time. Write the tasks yourself or let zot plan them (see below).
- **Costs and control**: pause and resume a running task, budget warnings, cost per chat and project, a warning when zot runs another model than the one chosen.
- **Settings**: sign-in to AI providers, models, skills, MCP servers, tools, rules (AGENTS.md), quality checks, Git safety, backup and restore.

Chats are plain zot sessions in `%LOCALAPPDATA%\zot\sessions`, so you can also continue them from a terminal.

## Requirements

- Windows 10 or 11, x64.
- [zot](https://zot.sh) (`zot.exe`) 0.4.86 or newer (an older zot gets a warning bar). If it is missing, Studio says so on first start and lets you install it or pick where `zot.exe` is.
- An account with an AI provider that zot supports (you sign in from Settings).
- Optional, for Git and GitHub features: [Git](https://git-scm.com) and the [GitHub CLI](https://cli.github.com) (`gh auth login`).
- To build from source: [Node.js](https://nodejs.org) 22.12 or newer.

## Install

### With the installer

1. Download `Zot-Studio-Setup-<version>.exe` from the [latest release](https://github.com/MilosKnezevic2/zot-studio-public/releases/latest), or build it yourself (see [Build the installer](#build-the-installer)).
2. Run it. You can choose the install folder; no admin rights are needed.
3. Start Zot Studio, open Settings and sign in to your AI provider.

From then on Studio updates itself (see [Automatic updates](#automatic-updates)).

The installer is not code-signed, so Windows SmartScreen asks for confirmation on the first start (More info, Run anyway).

### From source

```powershell
git clone https://github.com/MilosKnezevic2/zot-studio-public.git
cd zot-studio-public
npm install
npm start
```

`start.bat` does the same: it installs packages and builds the UI when they are missing, then starts the app. `tools\create-shortcut.ps1` puts a shortcut to it on your desktop.

## Build the installer

```powershell
npm run dist
```

or `tools\dist.bat` (log in `tools\dist.log`). The result is `release\Zot-Studio-Setup-<version>.exe`.

## Automatic updates

Every installed Studio checks the [latest GitHub release](https://github.com/MilosKnezevic2/zot-studio-public/releases/latest) 20 seconds after it starts and then every 30 minutes. A newer version is downloaded in the background and checked against the SHA-512 in its `latest.yml`; a file that does not match is deleted and never runs. `latest.yml` itself must be signed with the release key (Ed25519; the public half is built into Studio, the private half never leaves the computer that publishes releases), so even someone who took over the GitHub account could not make an installed Studio run another installer. An unsigned release is ignored.

There are two update channels (Settings, About, **Update channel**):

- **Stable** (default): only normal releases.
- **Beta (early versions)**: also beta versions (`1.5.0-beta.1`), which come out before the next normal release and may have bugs. Studio then also reads the `latest.yml` of the newest beta (kept in the fixed pre-release `channel-beta`), takes whichever version is higher, and checks every 5 minutes. A missing or unsigned beta file never stops normal updates.

Changing the channel checks once right away. Studio never installs an older version: if you run a beta and switch back to Stable, you stay on that beta until a newer stable version is out.

A checked update installs silently:

- by itself, when no task and no dev server is running and nobody has used the computer for 3 minutes. Studio starts again afterwards;
- right away, with **Restart now** in the bar at the top or in Settings, About. Studio starts again afterwards;
- when you close Studio. It stays closed; the next start is the new version.

Drafts, chats and settings are saved before Studio closes. Running from source (`npm start`) never updates itself.

zot itself is kept up to date too. Once a day (also when Studio stays open overnight) Studio looks for a new zot release, checks the download against its published SHA-256, tries it with a short test chat on your computer (no tokens) and installs it when no chat is working. If the new zot does not start, the previous one is put back. To turn this off: Settings, About, **Keep zot up to date**.

As soon as an update is downloaded, Studio makes a backup of your chats, attachments and settings (even when the daily backup is off; skipped if there is one from the last hour; the update installs only after that backup is done, or after 30 minutes if it hangs), and the first start of a new version keeps a copy of the saved project list and settings as `studio-state.before-<version>.json` in the Studio data folder (the last 3 are kept).

### Publish a new version

1. Raise `version` in `package.json` (for example 1.0.0 to 1.1.0), add a `## 1.1.0 - YYYY-MM-DD` section to `CHANGELOG.md` (move what is under `## Unreleased` into it) and commit.
2. Run:

   ```powershell
   tools\release.bat
   ```

   The release notes are the version's section of `CHANGELOG.md`. `--notes "What changed"` replaces them. With neither, the release stops before anything is built and names the missing heading.

   It checks the release key, that the version is higher than the newest release (stable or beta), builds the installer (`npm run dist`), brings the public source in line with the committed code (internal notes left out), and uploads the installer with `latest.yml` as release `v<version>` tagged on that commit, with the [GitHub CLI](https://cli.github.com) (`gh auth login` first). Before anything is pushed, the public copy is scanned for secrets and for the names and paths in `tools\public-denylist.txt`; a match stops the release. `--dry-run` builds and checks without pushing or uploading.

Installed copies pick the release up within about 30 minutes.

A beta: set `version` to for example `1.5.0-beta.1`, add a `## 1.5.0-beta.1 - YYYY-MM-DD` section to `CHANGELOG.md` (move what is under `## Unreleased` into it), commit and run `tools\release.bat --beta`. It is published as a pre-release `v1.5.0-beta.1` (never marked latest, so Stable copies ignore it), and its signed `latest.yml` is uploaded to the pointer release `channel-beta` (created the first time). Copies on the Beta channel pick it up within about 5 minutes. Without `--beta` the version must be a plain `1.5.0`; with it, it must end in `-beta.N`. `--beta --dry-run` prints the gh commands instead of running them.

The release key is created once with `node tools/update-key.mjs --create`. It is stored in `%USERPROFILE%\.zot-studio\update-signing-key.pem`; keep a copy somewhere safe. Without it no installed Studio accepts a new release, and everyone has to install the next version by hand. `node tools/update-key.mjs` checks that the key on this computer matches the one built into Studio.

## Task lists

The **Tasks** button next to Changes and Git opens the task list of the open project.

- **Write tasks yourself**: Add task, a short title and what zot should do. Drag to change the order, click a task to edit it, remove it with the bin. Tasks that have not run yet can be changed while the list runs.
- **Plan with AI**: describe the goal. zot reads the project (it cannot change anything in this step: only the read and file search tools are on) and proposes a list. Nothing runs yet: check the tasks, change or remove what you want, then press **Start**. You can watch the plan being made in its own chat.
- **Separate chats or one chat**: with separate chats (the default) every task starts a fresh chat, nested under the plan's chat in the sidebar; it gets the goal, the titles of the tasks before it and of the ones after it. With one chat every task is a new message in the same chat, so zot remembers everything, but the chat grows and gets slower and more expensive. If you send your own message in that chat while the list runs, the next task waits until your message is answered.
- **While it runs**: a line above the message box shows "Task 2 of 5" with Pause, Skip and Stop, in every chat of the project. Pause freezes zot and holds the list; Skip ends the current task and goes on; Stop ends it and holds the list.
- **When a task fails** (zot stops with an error, or the project's automatic checks fail after it), the list stops and asks: Retry, or Skip and continue. It never goes on by itself.
- The list is saved. When Studio is closed while a task runs, that task is marked as failed on the next start, and nothing starts by itself.

## Backups and a new computer

Everything stays on your computer: there is no account and no server. Code belongs in Git and GitHub (Studio offers that for every project). Chats, attachments and Studio's own data are covered by backups in Settings, Data & backup:

- **Backup folder**: by default Studio's own folder. Choose a OneDrive, Google Drive, Dropbox or USB folder so a broken or lost computer does not take the backups with it. Each computer writes to its own subfolder (`Zot Studio backups<computer name>`), so several computers can share one synced folder.
- **Back up every day**: while Studio is open it makes a backup when the newest one is a day old. If that fails (for example the USB disk is not connected), a bar at the top says so.
- **Backups to keep**: 10 by default. Only this computer's older backups are removed.
- **Restore**: adds the chats, projects, attachments and drafts of a backup that are missing here. Nothing is replaced or removed, and a backup of the current state is made first.

Sign-ins and API keys are never copied. On a new computer: install Studio and zot, sign in, choose the same backup folder, then press **Restore** on the newest backup of the old computer. Restored projects whose folder is not on the new computer are marked as missing until you clone their repositories to the same place.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl N | New chat |
| Ctrl K | Search and commands |
| Ctrl B | Show or hide the sidebar |
| Ctrl click a chat | Open it in split view, next to the current chat |
| Enter | Send |
| Shift Enter | New line |
| Esc twice | Stop zot |

## Development

```powershell
npm install
npm start        # build the UI, then start Electron
npm run dev      # Vite dev server for the UI only
npm test         # unit tests for the services (git, dev server, settings, awareness, ...)
npm run dist     # build the installer into release\
```

App tests run the real app in a hidden window with a temporary profile and a scripted stand-in for zot, so they never touch your real chats and never spend tokens:

```powershell
tools\tests\app-bg.bat a11-sites
```

The result is in `tools\tests\out\a11-sites.log` (`SUMMARY x/y passed`). See [docs/TESTS.md](docs/TESTS.md) for all tests and the step-file format.

## Project layout

- `electron/main.cjs`, `electron/preload.cjs`: main process, a single IPC bridge (`zs:invoke`), security limits, windows.
- `electron/zot.cjs`: finds `zot.exe`, the zot home folder and sessions.
- `electron/services/`: `store` (projects, chats, running zot), `awareness`, `git`, `github`, `devserver`, `sitecheck`, `seo`, `checks`, `costs`, `updates`, `zotupdate` (keeps zot up to date), `zotcfg`, `backup` (backups and restore, used by `zotcfg`).
- `electron/zot-ext/studio-ext.cjs`: the zot extension Studio passes with `--ext` (overwrite guard and the `studio` tool). It is never installed globally.
- `src/app/`: the UI (React). `src/mockup/`: the design reference whose CSS and base parts the UI reuses.
- `docs/CONTRACT.md`: the IPC contract between the UI and the services.

## License

[MIT](LICENSE)
