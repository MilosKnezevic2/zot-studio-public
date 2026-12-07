@echo off
rem monkeys.bat <steps> <wait-seconds> <seed> [seed...]  : runs several random-user sessions at the same time
cd /d %~dp0..\..
set STEPS=%1
set WAITS=%2
shift
shift
:loop
if [%1]==[] goto wait
node tools\tests\mk.mjs %1 %STEPS% >nul
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\m%1.js tools\tests\out\m%1.steps.js >nul
call tools\test-bg.bat m%1 tools\tests\out\m%1.steps.js
shift
goto loop
:wait
ping -n %WAITS% 127.0.0.1 >nul
