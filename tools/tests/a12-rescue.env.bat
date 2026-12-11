rem a12: a fake newer release (version 9.9.0) served by a local stand-in for GitHub Releases (stops by itself).
call %~dp0ui-build.env.bat
set ZOT_STUDIO_TEST_TIMEOUT=150000
set ZOT_STUDIO_TEST_UPDATES=1
node %~dp0a12-mkrelease.mjs %TEMP%\zot-studio-test\upd-a12
set /p ZOT_STUDIO_UPDATE_PUBKEY=<%TEMP%\zot-studio-test\upd-a12\pubkey.txt
start "" /b node %~dp0upd-server.mjs %TEMP%\zot-studio-test\upd-a12 47613 200
set ZOT_STUDIO_UPDATE_URL=http://127.0.0.1:47613/
