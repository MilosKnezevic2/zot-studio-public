@echo off
cd /d %~dp0..
node tools\tests\unit\run-all.mjs > tools\unit.log 2>&1
echo exit=%errorlevel% >> tools\unit.log
