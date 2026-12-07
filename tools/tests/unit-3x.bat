@echo off
rem Lead: all backend unit tests three times, hidden, output to %TEMP%\zs-unit-3x.log. Run through tools\bg.ps1.
set ZOT_STUDIO_TEST_HIDDEN=1
cd /d %~dp0..\..
echo start %DATE% %TIME% > %TEMP%\zs-unit-3x.log
for %%i in (1 2 3) do (
  echo ---- round %%i >> %TEMP%\zs-unit-3x.log
  node tools\tests\unit\run-all.mjs >> %TEMP%\zs-unit-3x.log 2>&1
  node tools\tests\unit\limits.test.mjs 2>&1 | findstr /c:SUMMARY >> %TEMP%\zs-unit-3x.log
)
echo end %DATE% %TIME% >> %TEMP%\zs-unit-3x.log
