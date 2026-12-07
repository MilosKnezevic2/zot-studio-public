@echo off
rem b3 crash test (about 50 s): b3-a4-crash runs, its app is killed hard, then b3-a5-after-crash starts on the same
rem profile in the background. Results: tools\tests\out\b3-crash.txt and tools\tests\out\b3-a5-after-crash.log.
cd /d %~dp0..\..\..
call tools\tests\b3-bg.bat b3-a4-crash
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b3-fix\crash.ps1 > tools\tests\out\b3-crash.txt 2>&1
type tools\tests\out\b3-crash.txt
call tools\tests\b3-bg.bat b3-a5-after-crash - app-b3-a4-crash
