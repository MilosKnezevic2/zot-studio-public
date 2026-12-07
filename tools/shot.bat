@echo off
rem usage: tools\shot.bat out.png [steps.js] [wait_ms] [mockup]
cd /d %~dp0..
set ZOT_STUDIO_SHOT=%~f1
set ZOT_STUDIO_SHOT_JS=
if not [%2]==[] if not [%2]==[-] set ZOT_STUDIO_SHOT_JS=%~f2
set ZOT_STUDIO_SHOT_WAIT=3500
if not [%3]==[] set ZOT_STUDIO_SHOT_WAIT=%3
set ZOT_STUDIO_MOCKUP=
if [%4]==[mockup] set ZOT_STUDIO_MOCKUP=1
node_modules\electron\dist\electron.exe . > tools\shot.log 2>&1
type tools\shot.log
