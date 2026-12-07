@echo off
cd /d %~dp0..
set ZOT_STUDIO_MOCKUP=1
set ZOT_STUDIO_SHOT=
set ZOT_STUDIO_SHOT_JS=
start "" "%~dp0..\node_modules\electron\dist\electron.exe" "%~dp0.."
