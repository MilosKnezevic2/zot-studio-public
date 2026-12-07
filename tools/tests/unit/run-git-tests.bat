@echo off
rem Runs the git/github unit tests once and prints only failures, the summary and the exit code.
node "%~dp0git.test.mjs" %* > "%TEMP%\zs-git-test.txt" 2>&1
set RC=%ERRORLEVEL%
findstr /b /c:"FAIL" /c:"SUMMARY" "%TEMP%\zs-git-test.txt"
echo EXIT %RC%
dir /b /ad "%TEMP%\zot-studio-git-test-*" 2>nul
del "%TEMP%\zs-git-test.txt" 2>nul
exit /b %RC%
