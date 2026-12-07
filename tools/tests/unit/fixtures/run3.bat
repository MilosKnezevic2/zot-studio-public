@echo off
rem Runs one pass of the dev server suite and appends the result to a log: run3.bat <n>
cd /d "%~dp0..\..\..\.."
node tools\tests\unit\devserver.test.mjs > "%TEMP%\zot-devserver-run%1.log" 2>&1
echo RUN %1 exit code %errorlevel%
findstr /b "FAIL SUMMARY TIME" "%TEMP%\zot-devserver-run%1.log"
