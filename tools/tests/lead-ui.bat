@echo off
cd /d %~dp0..\..
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\lead-ui.ps1 > tools\tests\out\lead-ui-runner.log 2>&1
