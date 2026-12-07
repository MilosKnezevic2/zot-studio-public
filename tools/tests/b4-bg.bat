@echo off
rem b4 (Settings) test run in the background, hidden. A copy of app-bg.bat with these additions:
rem   - tools\tests\b4-lib.js is glued in after lib.js (helpers: B.fs, B.open, B.row ...)
rem   - the .tmp-b4 build is used
rem   - tools\tests\b4-people.mjs prepares the "person" (files in zot-home and user-home) BEFORE the app starts
rem   - a profile can be reused without wiping it (third argument), for "after a restart" checks
rem Usage: b4-bg.bat <name> [nozot|-] [test name whose profile is reused, or -] [person]
rem   log: tools\tests\out\<name>.log   screenshot: tools\tests\out\<name>.png
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
if not exist .tmp-b4\index.html echo .tmp-b4 is missing: run tools\tests\b4-build.bat first& exit /b 1
copy /b tools\tests\lib.js + tools\tests\b4-lib.js + tools\tests\sep.txt + tools\tests\%1.js tools\tests\out\%1.steps.js >nul
set ZOT_STUDIO_SHOT=%~dp0out\%1.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%1.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-%1
if not [%3]==[] if not [%3]==[-] set ZOT_STUDIO_PROFILE=app-%3
set B4_KEEP=
if not [%3]==[] if not [%3]==[-] set B4_KEEP=1
if not defined B4_KEEP if exist %TEMP%\zot-studio-test\app-%1 rmdir /s /q %TEMP%\zot-studio-test\app-%1
if not defined B4_KEEP if exist %TEMP%\zot-studio-test\work-%1 rmdir /s /q %TEMP%\zot-studio-test\work-%1
if not exist %TEMP%\zot-studio-test\work-%1 mkdir %TEMP%\zot-studio-test\work-%1
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%1
if defined B4_KEEP set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%3
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=200
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
if [%2]==[nozot] set ZOT_STUDIO_NO_ZOT=1
set ZOT_STUDIO_REAL_HOME=
set ZOT_HOME=
set ZOT_STUDIO_TEST_HIDDEN=1
set ZOT_STUDIO_ALLOW_LOCAL_GIT=
set ZOT_STUDIO_ALLOW_LIVE=
set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b4
set ZOT_STUDIO_TEST_TIMEOUT=300000
set FAKE_ZOT_MODELS=
set FAKE_ZOT_MODELS_FAIL=
set FAKE_ZOT_MODELS_CONFIG=1
rem Provider keys of the person at the keyboard must not make a test profile look signed in.
for %%V in (ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GOOGLE_API_KEY OPENROUTER_API_KEY DEEPSEEK_API_KEY XAI_API_KEY MISTRAL_API_KEY GROQ_API_KEY KIMI_API_KEY MOONSHOT_API_KEY HF_TOKEN AWS_PROFILE AWS_ACCESS_KEY_ID AWS_BEARER_TOKEN_BEDROCK GOOGLE_CLOUD_API_KEY CLOUDFLARE_API_KEY AZURE_OPENAI_API_KEY LLAMA_BASE_URL COPILOT_GITHUB_TOKEN GITHUB_COPILOT_TOKEN) do set %%V=
if not [%4]==[] if not defined B4_KEEP node tools\tests\b4-people.mjs %4 %1
if exist tools\tests\%1.env.bat call tools\tests\%1.env.bat
start "" /b cmd /c node_modules\electron\dist\electron.exe . ^> tools\tests\out\%1.log 2^>^&1
