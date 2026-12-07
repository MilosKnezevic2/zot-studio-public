@echo off
rem Runs the store unit tests three times in a row in the background. Logs: tools\tests\out\b1-unit-r1.log .. r3
cd /d %~dp0..\..
start "" /b cmd /c node tools\tests\unit\store.test.mjs ^> tools\tests\out\b1-unit-r1.log 2^>^&1 ^& node tools\tests\unit\store.test.mjs ^> tools\tests\out\b1-unit-r2.log 2^>^&1 ^& node tools\tests\unit\store.test.mjs ^> tools\tests\out\b1-unit-r3.log 2^>^&1
