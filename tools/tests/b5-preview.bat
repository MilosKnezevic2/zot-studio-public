@echo off
rem b5: preview guest checks. Starts the self-signed https test server on 127.0.0.1:4961 (made-up public name included in
rem the certificate, so its only flaw is that nobody signed it), then the hidden app run. Log: tools\tests\out\b5-preview.log
rem The https server ends by itself after 10 minutes. b5 ports: 4900-4979.
cd /d %~dp0..\..
start "" /b node tools\tests\b5-https.cjs 4961 127.0.0.1 b5-public.example.com
ping -n 3 127.0.0.1 >nul
call tools\tests\app-bg.bat b5-preview - - site
