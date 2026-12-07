@echo off
rem unit b3-devserver three times in a row, in the background. Results: tools\tests\out\b3-unit3-<n>.log
cd /d %~dp0..\..\..
start "" /b cmd /c "node tools\tests\unit\b3-devserver.test.mjs > tools\tests\out\b3-unit3-1.log 2>&1 & node tools\tests\unit\b3-devserver.test.mjs > tools\tests\out\b3-unit3-2.log 2>&1 & node tools\tests\unit\b3-devserver.test.mjs > tools\tests\out\b3-unit3-3.log 2>&1"
