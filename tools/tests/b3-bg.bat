@echo off
rem b3 test run in the background, hidden (a copy of app-bg.bat with three additions: the b3 helpers are glued in,
rem the .tmp-b3 build is used, and a profile can be kept for "after a restart" checks).
rem Usage: b3-bg.bat <name> [labsteps.js|-] [profile to reuse without wiping]
rem   log: tools\tests\out\<name>.log   screenshot: tools\tests\out\<name>.png
rem   tools\tests\<name>.env.bat (optional) is called right before launch.
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
if not exist .tmp-b3\index.html echo .tmp-b3 is missing: run tools\tests\b3-fix\build.bat first& exit /b 1
set B3_QR=%TEMP%\zot-studio-test\b3-projects\qrtool\node_modules\jsqr\dist\jsQR.js
if not exist %B3_QR% set B3_QR=tools\tests\b3-fix\noqr.js
copy /b tools\tests\lib.js + tools\tests\b3-fix\b3lib.js + %B3_QR% + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%1.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\%1.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%1.steps.js
set ZOT_STUDIO_LAB_SHOT=
if not [%2]==[] if not [%2]==[-] copy /b tools\tests\b3-fix\lablib.js + tools\tests\sep.txt + %2 tools\tests\out\%1.labsteps.js >nul
if not [%2]==[] if not [%2]==[-] set ZOT_STUDIO_LAB_SHOT=%~dp0out\%1.labsteps.js
set ZOT_STUDIO_PROFILE=app-%1
if not [%3]==[] set ZOT_STUDIO_PROFILE=%3
if [%3]==[] if exist %TEMP%\zot-studio-test\app-%1 rmdir /s /q %TEMP%\zot-studio-test\app-%1
if exist %TEMP%\zot-studio-test\work-%1 rmdir /s /q %TEMP%\zot-studio-test\work-%1
mkdir %TEMP%\zot-studio-test\work-%1
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%1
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
set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b3
set ZOT_STUDIO_TEST_TIMEOUT=300000
set B3_API_TOKEN=b3-secret-value-0123456789
set B3_EXTRA=
if exist tools\tests\%1.env.bat call tools\tests\%1.env.bat
rem A window that is never shown paints about 3 frames per second, so a new webview width reaches the page only
rem about 1 s later (measured by tools\tests\b3-fix\fps-probe.cjs). A visible window paints at the screen rate;
rem this Chromium switch gives the hidden test window the same (57 fps, resize in 12 ms). B3_SLOWFRAMES=1 leaves it out.
set B3_SWITCHES=--disable-frame-rate-limit
if [%B3_SLOWFRAMES%]==[1] set B3_SWITCHES=
rem B3_EXTRA (set by a <name>.env.bat) adds switches, e.g. a memory cap for renderers in the memory-eater test.
if defined B3_EXTRA set B3_SWITCHES=%B3_SWITCHES% %B3_EXTRA%
start "" /b cmd /c node_modules\electron\dist\electron.exe . %B3_SWITCHES% ^> tools\tests\out\%1.log 2^>^&1
