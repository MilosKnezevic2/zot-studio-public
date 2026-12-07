@echo off
rem suite.bat <wait-seconds> : starts the four scripted suites at once (each in its own profile), then waits
cd /d %~dp0..\..
for %%T in (t1-core t2-settings t3-chaos) do (
  copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\%%T.js tools\tests\out\%%T.steps.js >nul
  call tools\test-bg.bat %%T tools\tests\out\%%T.steps.js
)
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\t4-main.js tools\tests\out\t4-main.steps.js >nul
call tools\test-bg.bat t4-main tools\tests\out\t4-main.steps.js tools\tests\t4-lab.js
ping -n %1 127.0.0.1 >nul
