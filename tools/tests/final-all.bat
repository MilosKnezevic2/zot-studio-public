@echo off
rem Starts the lead's final verification fully detached and hidden. Progress: tools\tests\out\final-all.log
cd /d %~dp0..\..
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File tools\tests\final-all.ps1
