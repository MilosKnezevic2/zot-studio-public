@echo off
rem Starts the b3 rerun set (final.ps1 -Set rerun) detached. Progress: tools\tests\out\b3-rerun.txt (copied from b3-final.txt)
cd /d %~dp0..\..\..
if exist tools\tests\out\b3-final.txt copy /y tools\tests\out\b3-final.txt tools\tests\out\b3-final-3rounds.txt >nul
if exist tools\tests\out\b3-final.txt del tools\tests\out\b3-final.txt
start "" /b cmd /c powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b3-fix\final.ps1 -Rounds 3 -Set rerun ^> tools\tests\out\b3-rerun-runner.log 2^>^&1
