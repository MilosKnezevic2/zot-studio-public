@echo off
rem b5: app-bg.bat for runs that REUSE a profile (no wipe). Usage: b5-bg.bat <stepsName> <profileName> [site|-] [logName]
rem   steps: tools\tests\<stepsName>.js   profile: %TEMP%\zot-studio-test\app-<profileName> (kept)
rem   work folder: %TEMP%\zot-studio-test\work-<profileName> (made once; with site it holds the fixture site)
rem   log: tools\tests\out\<logName>.log (default <profileName>). Child processes of a killed run can keep a log open
rem   on Windows (they inherit the handle), so a run after a kill needs a new log name.
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
set B5LOG=%2
if not [%4]==[] set B5LOG=%4
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%B5LOG%.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\%B5LOG%.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%B5LOG%.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-%2
if not exist %TEMP%\zot-studio-test\work-%2 mkdir %TEMP%\zot-studio-test\work-%2
if [%3]==[site] if not exist %TEMP%\zot-studio-test\work-%2\index.html xcopy /e /q /y tools\tests\fixture-site %TEMP%\zot-studio-test\work-%2\ >nul
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%2
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=200
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
set ZOT_STUDIO_REAL_HOME=
set ZOT_HOME=
set ZOT_STUDIO_TEST_HIDDEN=1
set ZOT_STUDIO_ALLOW_LOCAL_GIT=
set ZOT_STUDIO_ALLOW_LIVE=
set ZOT_STUDIO_TEST_TIMEOUT=
call tools\tests\b5-common.env.bat
if exist tools\tests\%1.env.bat call tools\tests\%1.env.bat
start "" /b cmd /c node_modules\electron\dist\electron.exe . ^> tools\tests\out\%B5LOG%.log 2^>^&1
