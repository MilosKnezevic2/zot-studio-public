@echo off
rem Like app-bg.bat, for the b1 tests that need more than one run on the same data.
rem Usage: b1-bg.bat <name> [keep|keepwork|-] [profile|-] [work|-] [steps|-] [home|-]
rem   name     log is tools\tests\out\<name>.log
rem   keep     do not wipe the profile and the work folder (second run on the same data)
rem   keepwork wipe only the profile (a second person on the same project folder)
rem   profile  profile folder is %TEMP%\zot-studio-test\app-<profile>   (default: name)
rem   work     work folder is %TEMP%\zot-studio-test\work-<work>        (default: profile)
rem   steps    steps file tools\tests\<steps>.js                        (default: name)
rem   home     share one zot folder %TEMP%\zot-studio-test\home-<home> between profiles (default: inside the profile)
rem Always hidden, always the scripted zot, never the real zot folder.
cd /d %~dp0..\..
if [%1]==[] exit /b 1
if not exist tools\tests\out mkdir tools\tests\out
set B1_PROFILE=%1
if not [%3]==[] if not [%3]==[-] set B1_PROFILE=%3
set B1_WORK=%B1_PROFILE%
if not [%4]==[] if not [%4]==[-] set B1_WORK=%4
set B1_STEPS=%1
if not [%5]==[] if not [%5]==[-] set B1_STEPS=%5
set B1_HOME=
if not [%6]==[] if not [%6]==[-] set B1_HOME=%6
set ZOT_STUDIO_SHOT=%~dp0out\%1.png
set ZOT_STUDIO_SHOT_JS=%~dp0out\%1.steps.js
set ZOT_STUDIO_LAB_SHOT=
set ZOT_STUDIO_PROFILE=app-%B1_PROFILE%
if not [%2]==[keep] if exist %TEMP%\zot-studio-test\app-%B1_PROFILE% rmdir /s /q %TEMP%\zot-studio-test\app-%B1_PROFILE%
if not [%2]==[keep] if not [%2]==[keepwork] if exist %TEMP%\zot-studio-test\work-%B1_WORK% rmdir /s /q %TEMP%\zot-studio-test\work-%B1_WORK%
if not exist %TEMP%\zot-studio-test\work-%B1_WORK% mkdir %TEMP%\zot-studio-test\work-%B1_WORK%
set ZOT_STUDIO_TEST_FOLDER=%TEMP%\zot-studio-test\work-%B1_WORK%
set ZOT_STUDIO_SHOT_WAIT=2200
set ZOT_STUDIO_SHOT_STEP=200
set ZOT_STUDIO_MOCKUP=
set ZOT_STUDIO_FAKE_ZOT=%~dp0fake-zot.cjs
set ZOT_STUDIO_NO_ZOT=
set ZOT_STUDIO_REAL_HOME=
set ZOT_HOME=
set ZOT_STUDIO_TEST_HIDDEN=1
set ZOT_STUDIO_ALLOW_LOCAL_GIT=
set ZOT_STUDIO_ALLOW_LIVE=
set ZOT_STUDIO_DIST=
call tools\tests\b1-common.bat %B1_STEPS% %1
rem Optional per-run settings (for example: use the lead's dist to show a bug in the unfixed window).
if exist tools\tests\%1.env.bat call tools\tests\%1.env.bat
rem A shared zot folder is always a folder inside the test area, never the real one.
if defined B1_HOME if [%2]==[-] if exist %TEMP%\zot-studio-test\home-%B1_HOME% rmdir /s /q %TEMP%\zot-studio-test\home-%B1_HOME%
if defined B1_HOME if [%2]==[] if exist %TEMP%\zot-studio-test\home-%B1_HOME% rmdir /s /q %TEMP%\zot-studio-test\home-%B1_HOME%
if defined B1_HOME if not exist %TEMP%\zot-studio-test\home-%B1_HOME%\sessions mkdir %TEMP%\zot-studio-test\home-%B1_HOME%\sessions
if defined B1_HOME set ZOT_HOME=%TEMP%\zot-studio-test\home-%B1_HOME%
if defined B1_HOME set ZOT_STUDIO_REAL_HOME=1
rem The profile name is on the command line so that b1-procs.ps1 can find exactly this run and nothing else.
start "" /b cmd /c node_modules\electron\dist\electron.exe . --b1-profile=app-%B1_PROFILE% ^> tools\tests\out\%1.log 2^>^&1
