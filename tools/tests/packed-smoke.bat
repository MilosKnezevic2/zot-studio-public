@echo off
rem The packaged app (electron-builder --dir output) in a hidden window: app-bg.bat with the built exe instead of
rem node_modules\electron. Usage: packed-smoke.bat [path to Zot Studio.exe]   (default release\win-unpacked\Zot Studio.exe)
rem Build first: npm run dist:dir. Throwaway profile %TEMP%\zot-studio-test\app-packed-smoke, empty zot home, scripted
rem zot. Log: tools\tests\out\packed-smoke.log (SUMMARY x/y passed). The test watchdog ends the app after 120 s.
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
set ZS_EXE=release\win-unpacked\Zot Studio.exe
if not [%1]==[] set ZS_EXE=%~f1
if not exist "%ZS_EXE%" echo no exe at %ZS_EXE% > tools\tests\out\packed-smoke.log
if not exist "%ZS_EXE%" exit /b 1
rem The step file checks that the app reports the version in package.json.
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set ZS_VERSION=%%v
> tools\tests\out\packed-smoke.want.js echo window.WANT_VERSION = '%ZS_VERSION%'; 'want version %ZS_VERSION%'
copy /b tools\tests\lib.js + tools\tests\sep.txt + tools\tests\out\packed-smoke.want.js + tools\tests\sep.txt + tools\tests\packed-smoke.js tools\tests\out\packed-smoke.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\packed-smoke.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\packed-smoke.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-packed-smoke
if exist %TEMP%\zot-studio-test\app-packed-smoke rmdir /s /q %TEMP%\zot-studio-test\app-packed-smoke
if exist %TEMP%\zot-studio-test\work-packed-smoke rmdir /s /q %TEMP%\zot-studio-test\work-packed-smoke
mkdir %TEMP%\zot-studio-test\work-packed-smoke
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-packed-smoke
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
rem The packaged window loads the dist inside app.asar, never a folder build.
set ZOT_STUDIO_DIST=
set ZOT_STUDIO_TEST_TIMEOUT=120000
for %%V in (ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GOOGLE_API_KEY OPENROUTER_API_KEY GITHUB_TOKEN GH_TOKEN NODE_OPTIONS ELECTRON_RUN_AS_NODE) do set %%V=
start "" /b cmd /c "%ZS_EXE%" ^> tools\tests\out\packed-smoke.log 2^>^&1
