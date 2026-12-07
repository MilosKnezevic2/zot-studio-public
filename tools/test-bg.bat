@echo off
rem Background test run. Usage: test-bg.bat <name> <steps.js> [labsteps.js|-] [profile] [keep]
rem Log: tools\tests\out\<name>.log   Final screenshot: tools\tests\out\<name>.png
cd /d %~dp0..
if not exist tools\tests\out mkdir tools\tests\out
set ZOT_STUDIO_SHOT=%~dp0tests\out\%1.png
set ZOT_STUDIO_SHOT_JS=%~f2
set ZOT_STUDIO_LAB_SHOT=
if not [%3]==[] if not [%3]==[-] set ZOT_STUDIO_LAB_SHOT=%~f3
set ZOT_STUDIO_PROFILE=%1
if not [%4]==[] set ZOT_STUDIO_PROFILE=%4
if not [%5]==[keep] if exist %TEMP%\zot-studio-test\%ZOT_STUDIO_PROFILE% rmdir /s /q %TEMP%\zot-studio-test\%ZOT_STUDIO_PROFILE%
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=250
set ZOT_STUDIO_MOCKUP=1
start "" /b cmd /c node_modules\electron\dist\electron.exe . ^> tools\tests\out\%1.log 2^>^&1
