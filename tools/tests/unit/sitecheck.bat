@echo off
rem Site check tests. Usage:
rem   tools\tests\unit\sitecheck.bat            runs all four parts, one after the other (about 2 minutes)
rem   tools\tests\unit\sitecheck.bat site       one part: site | repeat | fixtures | control (each under 50 s)
rem Results: tools\tests\unit\sitecheck.log (PASS / FAIL lines and one SUMMARY line per part).
setlocal
cd /d %~dp0..\..\..
set SITECHECK_LOG=%~dp0sitecheck.log
set ELECTRON_RUN_AS_NODE=
set ELECTRON_ENABLE_LOGGING=
if exist "%SITECHECK_LOG%" del "%SITECHECK_LOG%"
if "%1"=="" goto all
set SITECHECK_PART=%1
node_modules\electron\dist\electron.exe tools\tests\unit\sitecheck-main.cjs >nul 2>&1
goto done
:all
for %%P in (site repeat fixtures control) do call :one %%P
goto done
:one
set SITECHECK_PART=%1
node_modules\electron\dist\electron.exe tools\tests\unit\sitecheck-main.cjs >nul 2>&1
exit /b 0
:done
findstr /b /c:"SUMMARY" /c:"FAIL" "%SITECHECK_LOG%"
endlocal
