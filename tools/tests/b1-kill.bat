@echo off
rem b1 group G: starts the kill-and-restart sequence detached. Log: tools\tests\out\b1-kill.log (plus b1-kill-a/-b.log)
cd /d %~dp0..\..
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File tools\tests\b1-kill.ps1
