@echo off
cd /d %~dp0..
call npm install --no-audit --no-fund > tools\install.log 2>&1
echo EXIT %ERRORLEVEL% >> tools\install.log
