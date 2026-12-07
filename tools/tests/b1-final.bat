@echo off
rem b1: every b1 test file 3 times in a row, detached. Progress: tools\tests\out\b1-final.log
cd /d %~dp0..\..
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File tools\tests\b1-final.ps1
