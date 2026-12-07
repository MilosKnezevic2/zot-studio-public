@echo off
rem One-time: a QR decoder for the tests (jsqr + pngjs) in the temp fixtures folder. Runs in the background.
if not exist %TEMP%\zot-studio-test\b3-projects\qrtool mkdir %TEMP%\zot-studio-test\b3-projects\qrtool
cd /d %TEMP%\zot-studio-test\b3-projects\qrtool
if not exist package.json echo {"name":"b3-qrtool","private":true,"version":"0.0.0"}> package.json
start "" /b cmd /c npm install jsqr@1.4.0 pngjs@7.0.0 --no-audit --no-fund --loglevel=error ^> ..\install-qrtool.log 2^>^&1 ^& echo INSTALL-DONE qrtool ^>^> ..\install-qrtool.log
