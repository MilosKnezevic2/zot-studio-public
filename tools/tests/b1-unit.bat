@echo off
rem Runs the store unit tests in the background (they take longer than one command may). Log: tools\tests\out\b1-unit.log
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
start "" /b cmd /c node tools\tests\unit\store.test.mjs %1 ^> tools\tests\out\b1-unit%2.log 2^>^&1
