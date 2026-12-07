@echo off
rem Starts the keep-awake helper (hidden when launched through tools\bg.ps1). Stop it by deleting tools\keepawake.on
cd /d %~dp0
echo on> keepawake.on
powershell -NoProfile -ExecutionPolicy Bypass -File keepawake.ps1
