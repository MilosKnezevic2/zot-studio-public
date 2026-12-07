@echo off
rem Starts the b2 unit suite hidden in the background. Usage: b2-unit.bat <logname> [args for git2.test.mjs]
rem Log: tools\tests\out\<logname>.log
cd /d %~dp0..\..
node tools\tests\b2-run.mjs tools\tests\out\%1.log node tools\tests\unit\git2.test.mjs %2 %3 %4 %5 %6 %7
