@echo off
cd /d %~dp0..\..
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\lead-confirm.ps1 > tools\tests\out\lead-confirm-runner.log 2>&1
