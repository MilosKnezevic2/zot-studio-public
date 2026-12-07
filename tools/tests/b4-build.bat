@echo off
rem Builds the renderer into .tmp-b4 (never into dist). Log: tools\tests\out\b4-build.log
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
call npx vite build --outDir .tmp-b4 > tools\tests\out\b4-build.log 2>&1
echo build exit code %ERRORLEVEL%
