@echo off
rem Runs one b3 unit test in the background: unit-bg.bat <b3-devserver|b3-seo> [extra args]  ->  tools\tests\out\b3-unit-<name>.log
cd /d %~dp0..\..\..
start "" /b cmd /c node tools\tests\unit\%1.test.mjs %2 %3 ^> tools\tests\out\b3-unit-%1.log 2^>^&1
