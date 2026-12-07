@echo off
rem b5: runs a steps file against the lead's COMMITTED electron\main.cjs (git HEAD), to show a bug before the fix.
rem Copies electron\, package.json, node_modules link-free (uses the repo's electron.exe) into %TEMP%\zot-studio-test\b5-oldapp.
rem Usage: b5-oldmain.bat <stepsName> [site]     log: tools\tests\out\<stepsName>-oldmain.log
cd /d %~dp0..\..
set OLD=%TEMP%\zot-studio-test\b5-oldapp
if exist %OLD% rmdir /s /q %OLD%
mkdir %OLD%\electron\services
xcopy /e /q /y electron %OLD%\electron\ >nul
git show HEAD:electron/main.cjs > %OLD%\electron\main.cjs
copy /y package.json %OLD%\ >nul
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%1-oldmain.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\%1-oldmain.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%1-oldmain.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-%1-oldmain
if exist %TEMP%\zot-studio-test\app-%1-oldmain rmdir /s /q %TEMP%\zot-studio-test\app-%1-oldmain
if exist %TEMP%\zot-studio-test\work-%1-oldmain rmdir /s /q %TEMP%\zot-studio-test\work-%1-oldmain
mkdir %TEMP%\zot-studio-test\work-%1-oldmain
if [%2]==[site] xcopy /e /q /y tools\tests\fixture-site %TEMP%\zot-studio-test\work-%1-oldmain\ >nul
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%1-oldmain
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=200
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
set ZOT_STUDIO_REAL_HOME=
set ZOT_HOME=
set ZOT_STUDIO_TEST_HIDDEN=1
set ZOT_STUDIO_TEST_TIMEOUT=120000
rem The old main.cjs always loads dist next to it: give it the b5 build as its dist.
xcopy /e /q /y .tmp-b5 %OLD%\dist\ >nul
mklink /j %OLD%\node_modules node_modules >nul
start "" /b cmd /c node_modules\electron\dist\electron.exe %OLD% ^> tools\tests\out\%1-oldmain.log 2^>^&1
