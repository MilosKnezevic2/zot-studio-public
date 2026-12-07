@echo off
rem run.bat <name> <wait-seconds> [labsteps|-] [profile] [keep]   -> runs tools\tests\<name>.js with lib.js prepended
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%1.steps.js >nul
call tools\test-bg.bat %1 tools\tests\out\%1.steps.js %3 %4 %5
ping -n %2 127.0.0.1 >nul
type tools\tests\out\%1.log | findstr /v /c:cache_util /c:disk_cache /c:gpu_disk_cache
