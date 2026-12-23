rem a19: a scripted zot 0.5.0 is installed, 0.6.0 is the newest release of a local stand-in for GitHub (stops by itself).
rem The first timed check is put off: the test starts the check with the switch in Settings.
call %~dp0ui-build.env.bat
set ZOT_STUDIO_TEST_TIMEOUT=180000
if exist %TEMP%\zot-studio-test\zu-a19 rmdir /s /q %TEMP%\zot-studio-test\zu-a19
start "" /b node %~dp0zot-fakes.mjs %TEMP%\zot-studio-test\zu-a19 47619 0.5.0 0.6.0 150
set ZOT_STUDIO_ZOT_UPDATE_URL=http://127.0.0.1:47619/
set ZOT_STUDIO_TEST_ZOT_EXE=%TEMP%\zot-studio-test\zu-a19\zot.exe
set ZOT_STUDIO_ZOT_UPDATE_FIRST_MS=3600000
