@echo off
rem b5: runs one plain-node test in the background. Usage: b5-unit.bat <test file name without .test.mjs> [filter]
rem log: tools\tests\out\<name>.log (the last line is SUMMARY ... when it finished)
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
start "" /b cmd /c node tools\tests\unit\%1.test.mjs %2 ^> tools\tests\out\%1.log 2^>^&1
