@echo off
cd /d %~dp0..
call npm install --no-audit --no-fund > tools\npm-add.log 2>&1
echo exit=%errorlevel% >> tools\npm-add.log
