rem a12: a fake newer release (version 9.9.0) in a throwaway update folder.
call %~dp0ui-build.env.bat
set ZOT_STUDIO_TEST_TIMEOUT=150000
set ZOT_STUDIO_TEST_UPDATES=1
node %~dp0a12-mkrelease.mjs %TEMP%\zot-studio-test\upd-a12
