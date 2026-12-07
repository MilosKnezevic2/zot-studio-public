@echo off
rem Real-app test run in the background. Usage: app-bg.bat <name> [nozot] [labsteps.js]
rem Uses an empty throwaway profile, an empty zot home and a scripted stand-in for zot. Log: tools\tests\out\<name>.log
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%1.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\%1.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%1.steps.js
set ZOT_STUDIO_LAB_SHOT=
if not [%3]==[] if not [%3]==[-] set ZOT_STUDIO_LAB_SHOT=%~f3
set ZOT_STUDIO_PROFILE=app-%1
if exist %TEMP%\zot-studio-test\app-%1 rmdir /s /q %TEMP%\zot-studio-test\app-%1
if exist %TEMP%\zot-studio-test\work-%1 rmdir /s /q %TEMP%\zot-studio-test\work-%1
mkdir %TEMP%\zot-studio-test\work-%1
if [%4]==[site] xcopy /e /q /y tools\tests\fixture-site %TEMP%\zot-studio-test\work-%1\ >nul
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%1
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=200
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
if [%2]==[nozot] set ZOT_STUDIO_NO_ZOT=1
set ZOT_STUDIO_REAL_HOME=
rem real = the real zot and the real sign-ins (one short paid prompt). GitHub and network actions stay switched off.
if [%2]==[real] set ZOT_STUDIO_FAKE_ZOT=
if [%2]==[real] set ZOT_STUDIO_REAL_HOME=1
set ZOT_HOME=
set ZOT_STUDIO_TEST_HIDDEN=1
set ZOT_STUDIO_ALLOW_LOCAL_GIT=
set ZOT_STUDIO_ALLOW_LIVE=
set ZOT_STUDIO_DIST=
set ZOT_STUDIO_TEST_TIMEOUT=
rem Optional per-test settings: tools\tests\<name>.env.bat may set or clear any variable above.
if exist tools\tests\%1.env.bat call tools\tests\%1.env.bat
start "" /b cmd /c node_modules\electron\dist\electron.exe . ^> tools\tests\out\%1.log 2^>^&1
