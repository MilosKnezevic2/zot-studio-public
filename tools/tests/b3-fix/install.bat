@echo off
rem Background npm install for one b3 fixture project. Usage: install.bat <folder>
cd /d %TEMP%\zot-studio-test\b3-projects\%1
start "" /b cmd /c npm install --no-audit --no-fund --loglevel=error ^> ..\install-%1.log 2^>^&1 ^& echo INSTALL-DONE %1 ^>^> ..\install-%1.log
