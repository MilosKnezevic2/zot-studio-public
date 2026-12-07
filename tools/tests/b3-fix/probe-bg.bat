@echo off
rem Starts one of the hidden b3 Electron probes in the background and returns at once. Usage: probe-bg.bat <file.cjs>
cd /d %~dp0..\..\..
start "" /b cmd /c node_modules\electron\dist\electron.exe tools\tests\b3-fix\%1 --disable-frame-rate-limit ^>nul 2^>^&1
