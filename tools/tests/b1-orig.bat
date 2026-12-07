@echo off
rem Keeps a copy of the backend as it was before the b1 fixes, so the unit test can show before/after.
cd /d %~dp0..\..
if not exist %TEMP%\zot-studio-test\b1-orig\electron\services mkdir %TEMP%\zot-studio-test\b1-orig\electron\services
git show HEAD:electron/services/store.cjs > %TEMP%\zot-studio-test\b1-orig\electron\services\store.cjs
git show HEAD:electron/zot.cjs > %TEMP%\zot-studio-test\b1-orig\electron\zot.cjs
copy /y electron\services\devserver.cjs %TEMP%\zot-studio-test\b1-orig\electron\services\ >nul
copy /y electron\services\git.cjs %TEMP%\zot-studio-test\b1-orig\electron\services\ >nul
copy /y electron\services\github.cjs %TEMP%\zot-studio-test\b1-orig\electron\services\ >nul
dir %TEMP%\zot-studio-test\b1-orig\electron\services
git diff --stat HEAD -- electron/services/store.cjs electron/zot.cjs src/app src/store.js
