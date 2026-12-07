@echo off
rem Runs a test script against the PACKAGED app (release\win-unpacked). Usage: pkg-bg.bat <name>
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\pkg-%1.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\pkg-%1.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\pkg-%1.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-pkg-%1
if exist %TEMP%\zot-studio-test\app-pkg-%1 rmdir /s /q %TEMP%\zot-studio-test\app-pkg-%1
if exist %TEMP%\zot-studio-test\work-a1-core rmdir /s /q %TEMP%\zot-studio-test\work-a1-core
mkdir %TEMP%\zot-studio-test\work-a1-core
if [%2]==[site] xcopy /e /q /y tools\tests\fixture-site %TEMP%\zot-studio-test\work-a1-core\ >nul
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-a1-core
set ZOT_STUDIO_SHOT_WAIT=2500
set ZOT_STUDIO_SHOT_STEP=200
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
set ZOT_STUDIO_REAL_HOME=
set ZOT_HOME=
rem no visible window on the person's screen, as in app-bg.bat
set ZOT_STUDIO_TEST_HIDDEN=1
start "" /b cmd /c ""release\win-unpacked\Zot Studio.exe" > tools\tests\out\pkg-%1.log 2>&1"
