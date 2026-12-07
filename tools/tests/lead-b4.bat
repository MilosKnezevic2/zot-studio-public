@echo off
cd /d %~dp0..\..
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b4-final.ps1 > tools\tests\out\lead-b4-runner.log 2>&1
