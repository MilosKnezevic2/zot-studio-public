@echo off
rem Like shot.bat but returns immediately; result lands in tools\shot.log. Usage: shot-bg.bat out.png steps.js wait mockup
cd /d %~dp0..
set ZOT_STUDIO_SHOT=%~f1
set ZOT_STUDIO_SHOT_JS=
if not [%2]==[] if not [%2]==[-] set ZOT_STUDIO_SHOT_JS=%~f2
set ZOT_STUDIO_SHOT_WAIT=3000
if not [%3]==[] set ZOT_STUDIO_SHOT_WAIT=%3
set ZOT_STUDIO_SHOT_STEP=700
set ZOT_STUDIO_MOCKUP=
if [%4]==[mockup] set ZOT_STUDIO_MOCKUP=1
start "" /b cmd /c node_modules\electron\dist\electron.exe . ^> tools\shot.log 2^>^&1
