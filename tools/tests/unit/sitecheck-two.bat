@echo off
rem Runs two parts and keeps both logs: sitecheck-two.bat <partA> <partB>   (helper for runs limited to 60 s)
setlocal
cd /d %~dp0..\..\..
set ELECTRON_RUN_AS_NODE=
for %%P in (%1 %2) do call :one %%P
findstr /b /c:"SUMMARY" /c:"FAIL" "%~dp0sitecheck-%1.log" "%~dp0sitecheck-%2.log"
endlocal
exit /b 0
:one
set SITECHECK_PART=%1
set SITECHECK_LOG=%~dp0sitecheck-%1.log
if exist "%SITECHECK_LOG%" del "%SITECHECK_LOG%"
node_modules\electron\dist\electron.exe tools\tests\unit\sitecheck-main.cjs >nul 2>&1
exit /b 0
