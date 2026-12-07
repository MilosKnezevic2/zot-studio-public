@echo off
rem Runs a node script in the background with its output in tools\tests\out\<log>.log. Usage: bg.bat <log> <script> [args...]
cd /d %~dp0..\..\..
if not exist tools\tests\out mkdir tools\tests\out
start "" /b cmd /c node %2 %3 %4 %5 %6 ^> tools\tests\out\%1.log 2^>^&1
