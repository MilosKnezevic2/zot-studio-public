@echo off
rem Shared setup of every b1 test. %1 = steps file name (without .js), %2 = name of this run (log name).
rem Puts tools\tests\b1-lib.js next to lib.js in the first step, so the helpers are still there after a 'reload'.
node tools\tests\b1-wrap.mjs %1 %2
rem Uses the b1 build of the window when it exists (it is deleted again when the b1 work is finished).
if exist .tmp-b1\index.html set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b1
rem 7 minutes: on a machine at 100 %% CPU (other testers) the long b1 files need more than the default 4 minutes.
set ZOT_STUDIO_TEST_TIMEOUT=420000
if exist %TEMP%\zot-studio-test\work-%2-extra rmdir /s /q %TEMP%\zot-studio-test\work-%2-extra
