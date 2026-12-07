@echo off
rem Starts the b3 final runs (final.ps1) detached and returns at once. Progress: tools\tests\out\b3-final.txt
rem Usage: final.bat [rounds]   (default 3)
cd /d %~dp0..\..\..
set R=%1
if [%R%]==[] set R=3
if exist tools\tests\out\b3-final.txt del tools\tests\out\b3-final.txt
start "" /b cmd /c powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b3-fix\final.ps1 -Rounds %R% ^> tools\tests\out\b3-final-runner.log 2^>^&1
