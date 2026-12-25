# Changelog

What changed in each version of Zot Studio, newest first. Every release publishes its section as the release notes.

## Unreleased

## 1.6.3-beta.3 - 2026-12-25

- Minimize, maximize and close are now part of the header. Before, they sat on a block of their own that covered the line under the header, so it looked one step taller than the rest of the bar. The header's colour and line now run on under them to the edge of the window, in every theme, behind an open dialog, and when you zoom the window with Ctrl and plus or minus.
- A picture opened in the media library can be closed with its X again. The X was hidden under the Close button of the window.
- A picture opened from a chat starts below the title bar and no longer covers it.

## 1.6.3-beta.2 - 2026-12-24

- The motion while zot works is new and much easier to see. When you send a message, a wave of light leaves the Send button and washes over the message box. While zot works, the light runs around the box and glows behind the chat, the Z next to the status has a halo, and new status words roll in. The words zot writes arrive bright and cool down to the text colour. When zot finishes, the edge of the box lights up once; after a stop or an error the light only fades. A pause freezes all of it in amber, and it steps back while you type the next message. Every theme has it in its own colours. In split view only the pane you work in has it. With Windows animation effects off, or with a high contrast theme, none of it is shown.

## 1.6.3-beta.1 - 2026-12-24

- New motion while zot works: the Z of the logo draws itself in one calm 4-second pulse next to "Thinking", "Writing" and the step that runs, and a soft light runs under the status. Every mark in the window (header, sidebar, split panes) moves in the same pulse, and the chat you are looking at stays still in the sidebar. A finished step lights the Z once, and a clean finish draws a short line under the summary. A paused chat turns amber and stands still. With Windows animation effects off nothing moves, and with a high contrast theme the Z takes the system text colour.
- Fixed: in split view the pane of a new chat could close by itself when its first answer ended, and with one chat the window could jump to an empty new chat at that moment. It could happen when the chat list from disk came late or an older list arrived last. Studio now ignores an older list and keeps a new chat until the list from disk has it.

## 1.6.2 - 2026-12-23

- Fixed: the window buttons (minimize, maximize, close) now have the same colour as the bar behind them in every theme. In Zot Navy and Paper the blue glow showed behind the bar but not behind the buttons.

## 1.6.1 - 2026-12-23

- Studio looks for a new zot once a day instead of every 5 minutes. When Studio stays open overnight it looks again on the new day; a check without a connection is tried again after 30 minutes.
- A new zot is now asked for its version without your environment (keys, tokens), as in its test chat.
- Studio only replaces a file named zot.exe, and a zot that answers late once on a busy computer is asked again before the previous one is put back.

## 1.6.0 - 2026-12-23

The first stable version with everything from 1.5.1-beta.1 and 1.6.0-beta.1 to beta.3. What changed since 1.5.0:

- Split view: up to three chats side by side in the main window, for a wide screen. Open one with the split button in the header, with "Open in split view" in the menu of a chat or a project, or with Ctrl+click on a chat. The pane you click or type in has the focus; Changes, Preview, Git, Tasks and the status bar follow it. When the window is too narrow, the panes that do not fit become tabs. Closing a pane never stops zot. Studio always starts with one pane.
- Studio keeps zot up to date by itself. It looks for a new zot every 5 minutes, checks the download, tries it with a short test chat on this computer (no tokens), and installs it when no chat is working. If the new zot does not work, the previous one is put back. Settings, About shows the state and has a switch (on by default).
- New look: a new app icon from the blue Zot Studio logo, and the default themes Zot Navy (dark, was Graphite Lime) and Paper (light) take their colours from it: deep navy surfaces and the blue-to-cyan gradient of the Z on buttons, switches and progress bars. The logo shows in the sidebar, the Preview Lab, About and above the question in a new chat. The other themes are unchanged; a saved theme choice stays as it is.
- Requests between the window and the app are checked more strictly. A request that does not fit the expected shape is refused with "That request is not valid.", and a chat message over 10 million characters is refused with "That message is too long to send."
- Files dropped from a browser or a mail program now attach like pasted files, and only as many are read as still fit in the message.
- Fixed: the side panel and the sidebar could not be made as wide as the window allows, because Studio did not measure the window after it started.

## 1.6.0-beta.3 - 2026-12-23

- Split view: up to three chats side by side in the main window, for a wide screen. Open one with the split button in the header, with "Open in split view" in the menu of a chat or a project, or with Ctrl+click on a chat. The pane you click or type in has the focus; Changes, Preview, Git, Tasks and the status bar follow it. When the window is too narrow, the panes that do not fit become tabs. Closing a pane never stops zot. Studio always starts with one pane.
- Fixed: the side panel and the sidebar could not be made as wide as the window allows, because Studio did not measure the window after it started.

## 1.6.0-beta.2 - 2026-12-23

- New look for the default themes. Zot Navy (dark, was Graphite Blue) and Paper (light) take their colours from the logo: deep navy surfaces and the blue-to-cyan gradient of the Z on buttons, switches and progress bars. The real logo now shows in the sidebar, the Preview Lab, About and above the question in a new chat. The other themes are unchanged.
- Studio looks for a new zot every 5 minutes instead of every hour. After no connection it tries again at the next check.

## 1.6.0-beta.1 - 2026-12-22

- Studio now keeps zot up to date by itself. It looks for a new zot every hour, checks the download, tries it with a short test chat on this computer (no tokens), and installs it when no chat is working. If the new zot does not work, the previous one is put back. Settings, About shows the state and has a switch (on by default).
- New app icon from the new blue Zot Studio logo, and the default themes (Graphite and Paper) now use that blue instead of lime. The theme Graphite Lime is now called Graphite Blue; a saved theme choice stays as it is.

## 1.5.1-beta.1 - 2026-12-18

- Requests between the window and the app are now checked more strictly. A request that does not fit the expected shape is refused with "That request is not valid.", and a chat message over 10 million characters is refused with "That message is too long to send."
- Files dropped from a browser or a mail program now attach like pasted files, and only as many are read as still fit in the message.

## 1.5.0 - 2026-12-18

The first stable version with everything from 1.5.0-beta.1 and 1.5.0-beta.2. What changed since 1.4.1:

- A beta update channel (Settings, About, Update channel). Beta gets new versions first; Stable stays the default and is checked every 30 minutes, Beta every 5 minutes.
- A backup is made when an update has been downloaded. The update installs only after that backup is done (or after 30 minutes if it hangs).
- If an update download fails in an unexpected way (for example a virus scanner holds the file), Studio shows the error and tries again at the next check.
- At the first start of a new version, the state file is copied aside as `studio-state.before-<version>.json`. The newest 3 copies are kept.
- If your zot is older than 0.4.86, Studio warns you.
- The installed app checks its own code: it only loads from its own packed files and ignores `NODE_OPTIONS` and `--inspect`.
- When two Studio windows commit in the same project at the same moment, the message now says another Git program is using the folder, as for other Git locks.
- Every release now runs automatic checks first (code mistakes, file sizes and the full test suite). A failing check stops the release.
- This changelog.

## 1.5.0-beta.2 - 2026-12-17

- If an update download fails in an unexpected way (for example a virus scanner holds the file), Studio shows the error and tries again at the next check. Before, it could stay on "Downloading" until Studio was restarted.
- When two Studio windows commit in the same project at the same moment, the message now says another Git program is using the folder, as for other Git locks.

## 1.5.0-beta.1 - 2026-12-12

- Every release now runs automatic checks first (code mistakes, file sizes and the full test suite). A failing check stops the release.
- One part of Studio now starts zot. If your zot is older than 0.4.86, Studio warns you. It was tested with 0.4.86, and the checks also use recorded output of zot 0.5.0.
- A backup is made when an update has been downloaded. The update installs only after that backup is done (or after 30 minutes if it hangs).
- At the first start of a new version, the state file is copied aside as `studio-state.before-<version>.json`. The newest 3 copies are kept.
- The installed app checks its own code: it only loads from its own packed files and ignores `NODE_OPTIONS` and `--inspect`.
- This changelog.
- A beta update channel (Settings, About, Update channel). Beta gets new versions first; Stable stays the default and is checked every 30 minutes, Beta every 5 minutes.

## 1.4.1 - 2026-12-11

- A static site opened by its short Windows path was answered with 404 for every file in the dev server. Fixed.
- The public copy of the code is always published under the generic GitHub address, even if git author settings are set in the environment.

## 1.4.0 - 2026-12-11

- Updates are signed. Studio only installs an update that carries the publisher's signature, and ignores unsigned releases.
- The old unused screens and code are gone, and the public documentation is tidied up.
- The public copy of the code is built and tested automatically on Windows.

## 1.3.3 - 2026-12-08

- The list of sites in the dev server stays current: it refreshes when the panel opens, when a run ends and when a new site file appears. Before, a site made by you, another program or a task in a list could be missing.
- Choose folder... lets you add a site folder that Studio does not find by itself. You can remove it from the list again.
- A failed look at the project keeps the list that was there instead of emptying it.

## 1.3.2 - 2026-12-07

- Studio warns you when zot runs a different model than the one you chose. Before, this was invisible.
- The warning also shows as a note on the task or the plan that was running.

## 1.3.1 - 2026-12-07

- Continue right after Stop runs the stopped task again. Before, it could fail the list.
- Plan with AI on a full list (50 tasks) is refused up front instead of failing with a wrong reason, and a list that fills up while zot plans says so.

## 1.3.0 - 2026-12-07

- Task lists: a queue of tasks for each project that runs one task at a time. Pause, Skip and Stop are available.
- Write the tasks yourself or let zot plan them (Plan with AI). The plan is read-only.
- Run each task in its own chat, or all of them in one chat.
- A zot error or a failing project check stops the list and asks you to Retry or Skip and continue.
- A task that was running when Studio closed is marked failed, and nothing starts by itself.

## 1.2.0 - 2026-12-07

- Choose a backup folder in Settings (for example OneDrive, Google Drive or a USB drive). Each computer gets its own subfolder there.
- A backup is made every day while Studio is open, and you choose how many backups to keep.
- Backups now include attachments. Your zot login is never copied.
- Restore makes a safety backup first and only adds what is missing; nothing is replaced.

## 1.1.1 - 2026-12-07

- Releases also bring the public copy of the source in line and tag that exact commit.
- The public copy is scanned for secrets and for private names before anything is published.

## 1.1.0 - 2026-12-07

- First release with automatic updates. Studio checks for a new version about every 5 minutes, downloads it, verifies it and installs it when it is idle, when you press Restart now, or when you close Studio.
- Awareness: Studio tells zot what you changed in your files, what you are looking at, and what other chats are doing. It warns before zot overwrites a file you changed.
- Pause and resume a running chat, budget warnings, costs, project settings and automatic checks.
- Try another model, named dev servers, and the dev server follows the site of the open chat.
- Usage and limits panel, a dev server for new sites, and readable live progress.
- Fixes for data safety, security and reliability found in a full test round.

## 1.0.0 - 2026-11-27

- First version: a Windows desktop window for zot, where every chat message starts a real zot run.
- Projects and chats, Git and GitHub, a dev server, a live preview with responsive checks, and settings.
- A Windows installer.
