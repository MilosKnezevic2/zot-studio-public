@echo off
rem b2 in-app runs. Usage: b2-bg.bat <name> [fixture kind: team|branches|none|ready]
rem   ready = the fixture was already built in the background by: node tools\tests\b2-run.mjs <log> node
rem   tools\tests\b2-fixture.mjs %TEMP%\zot-studio-test\work-<name> <kind> (slow fixtures such as 300 branches)
rem Like app-bg.bat (hidden, throwaway profile, scripted zot), plus: b2-lib.js after lib.js, the renderer from .tmp-b2,
rem ZOT_STUDIO_ALLOW_LOCAL_GIT=1, and a fixture of local repositories built BEFORE the app starts.
rem Every remote is a bare folder inside %TEMP%\zot-studio-test; b2-fixture.mjs refuses anything else.
cd /d %~dp0..\..
if [%1]==[] exit /b 1
if not exist tools\tests\out mkdir tools\tests\out
rem lib.js and b2-lib.js form ONE chunk: after a 'reload' step the app runs the first chunk again, and both are needed
copy /b tools\tests\lib.js + tools\tests\b2-lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%1.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\%1.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%1.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-%1
if exist %TEMP%\zot-studio-test\app-%1 rmdir /s /q %TEMP%\zot-studio-test\app-%1
if [%2]==[ready] goto keepwork
if exist %TEMP%\zot-studio-test\work-%1 rmdir /s /q %TEMP%\zot-studio-test\work-%1
if exist %TEMP%\zot-studio-test\work-%1-remote rmdir /s /q %TEMP%\zot-studio-test\work-%1-remote
mkdir %TEMP%\zot-studio-test\work-%1
:keepwork
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%1
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=150
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
set ZOT_STUDIO_REAL_HOME=
set ZOT_HOME=
set ZOT_STUDIO_TEST_HIDDEN=1
set ZOT_STUDIO_ALLOW_LOCAL_GIT=1
set ZOT_STUDIO_ALLOW_LIVE=
set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b2
set ZOT_STUDIO_TEST_TIMEOUT=300000
rem Git inside the app must not read the person's own git settings either
set GIT_CONFIG_NOSYSTEM=1
set GIT_CONFIG_GLOBAL=%TEMP%\zot-studio-test\work-%1-remote\global.gitconfig
set B2_KIND=%2
if [%2]==[] set B2_KIND=team
if [%2]==[ready] if not exist %TEMP%\zot-studio-test\work-%1-remote\fixture.json (echo fixture not ready & exit /b 2)
if [%2]==[ready] set B2_KIND=none
if [%2]==[ready] goto launch
if not [%B2_KIND%]==[none] node tools\tests\b2-fixture.mjs %TEMP%\zot-studio-test\work-%1 %B2_KIND% > tools\tests\out\%1.fixture.log 2>&1 || (echo fixture failed, app not started & type tools\tests\out\%1.fixture.log & exit /b 2)
if [%B2_KIND%]==[none] mkdir %TEMP%\zot-studio-test\work-%1-remote & type nul > %TEMP%\zot-studio-test\work-%1-remote\global.gitconfig
:launch
if exist tools\tests\%1.env.bat call tools\tests\%1.env.bat
rem Every b2 run gets the scripted gh.exe (tools\tests\b2-gh.cs) first on PATH, and it is PROVEN to be the one found:
rem the real GitHub CLI of this computer must never run in a test (it would use the real sign-in and the network).
call tools\tests\b2-mkgh.bat >nul
if not exist %TEMP%\zot-studio-test\b2-bin\gh.exe (echo ABORT: scripted gh missing & exit /b 3)
if not exist %TEMP%\zot-studio-test\work-%1-remote\bin mkdir %TEMP%\zot-studio-test\work-%1-remote\bin
copy /y %TEMP%\zot-studio-test\b2-bin\gh.exe %TEMP%\zot-studio-test\work-%1-remote\bin\gh.exe >nul
set PATH=%TEMP%\zot-studio-test\work-%1-remote\bin;%PATH%
set B2_GH_FIRST=
for /f %%g in ('where gh') do if not defined B2_GH_FIRST set B2_GH_FIRST=%%g
if /i not [%B2_GH_FIRST%]==[%TEMP%\zot-studio-test\work-%1-remote\bin\gh.exe] (echo ABORT: the first gh on PATH is not the scripted one: %B2_GH_FIRST% & exit /b 3)
echo scripted gh: %B2_GH_FIRST%
start "" /b cmd /c node_modules\electron\dist\electron.exe . --b2-profile=app-%1 ^> tools\tests\out\%1.log 2^>^&1
echo started %1
