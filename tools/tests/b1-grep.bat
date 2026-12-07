@echo off
cd /d %~dp0..\..
echo ==== seed in Chat.jsx
git grep -n -E "seedUsed|seed && seed.text" -- src/app/Chat.jsx
echo ==== failafter in fake-zot
git grep -n -E "failafter" -- tools/tests/fake-zot.cjs
echo ==== tickN in Sidebar
git grep -n -E "tickN" -- src/app/Sidebar.jsx
echo ==== my processes
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-procs.ps1 -Needle b1-projects
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-procs.ps1 -Needle b1-chats
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-procs.ps1 -Needle b1-runs
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-procs.ps1 -Needle b1-unit
echo ==== build age
dir .tmp-b1\index.html
dir src\app\Chat.jsx src\app\Sidebar.jsx
