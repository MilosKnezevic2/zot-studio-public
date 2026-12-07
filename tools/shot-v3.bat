@echo off
set ZOT_STUDIO_LAB_SHOT=%~dp0steps-lab.js
call %~dp0shot-bg.bat %~dp0v3-final.png %~dp0steps-v3.js 2500 mockup
