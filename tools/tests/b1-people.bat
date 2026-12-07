@echo off
rem b1 group H: three windows at once. b1-pa and b1-pb share one zot folder and one project folder, b1-pc has its own.
rem Logs: tools\tests\out\b1-pa.log, b1-pb.log, b1-pc.log
cd /d %~dp0..\..
if exist %TEMP%\zot-studio-test\work-b1-same rmdir /s /q %TEMP%\zot-studio-test\work-b1-same
if exist %TEMP%\zot-studio-test\work-b1-pc rmdir /s /q %TEMP%\zot-studio-test\work-b1-pc
del /q %TEMP%\zot-studio-test\b1-people-*.txt 2>nul
if exist %TEMP%\zot-studio-test\home-b1-shared rmdir /s /q %TEMP%\zot-studio-test\home-b1-shared
mkdir %TEMP%\zot-studio-test\home-b1-shared\sessions
rem keepwork: the profile is wiped, the shared work folder is not wiped again by the second window
call tools\tests\b1-bg.bat b1-pa keepwork - b1-same b1-people b1-shared
call tools\tests\b1-bg.bat b1-pb keepwork - b1-same b1-people b1-shared
call tools\tests\b1-bg.bat b1-pc - - - b1-people
