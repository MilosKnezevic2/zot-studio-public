@echo off
rem Lead: the a11 sites test three times in a row (hidden), summary in %TEMP%\zs-a11-3x.log. Run through tools\bg.ps1.
cd /d %~dp0..\..
echo start %DATE% %TIME% > %TEMP%\zs-a11-3x.log
for %%i in (1 2 3) do (
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  echo ---- round %%i >> %TEMP%\zs-a11-3x.log
  call tools\tests\app-bg.bat a11-sites
  ping -n 75 127.0.0.1 >nul
  findstr /c:PASS /c:FAIL tools\tests\out\a11-sites.log >> %TEMP%\zs-a11-3x.log
)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
echo end %DATE% %TIME% >> %TEMP%\zs-a11-3x.log
