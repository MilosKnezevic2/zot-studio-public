@echo off
rem b5 group D: 30 random kills during heavy activity, in the background. Log: tools\tests\out\b5-kill-driver.log
cd /d %~dp0..\..
start "" /b cmd /c node tools\tests\b5-kill.mjs %1 ^> tools\tests\out\b5-kill-driver.log 2^>^&1
