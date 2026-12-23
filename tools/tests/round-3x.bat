@echo off
rem Lead: unit tests and the app tests a11-a21, three rounds, hidden. Summary in %TEMP%\zs-round-3x.log. Run through tools\bg.ps1.
set ZOT_STUDIO_TEST_HIDDEN=1
cd /d %~dp0..\..
echo start %DATE% %TIME% > %TEMP%\zs-round-3x.log
call npx vite build --outDir .tmp-ui --logLevel error >> %TEMP%\zs-round-3x.log 2>&1
for %%i in (1 2 3) do (
  echo ==== round %%i >> %TEMP%\zs-round-3x.log
  node tools\tests\unit\run-all.mjs >> %TEMP%\zs-round-3x.log 2>&1
  for %%t in (a11-sites a12-rescue a13-settings a14-work a19-zot-update) do (
    powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
    call tools\tests\app-bg.bat %%t
    ping -n 150 127.0.0.1 >nul
    echo ---- %%t >> %TEMP%\zs-round-3x.log
    findstr /c:FAIL tools\tests\out\%%t.log >> %TEMP%\zs-round-3x.log
    findstr /c:PASS tools\tests\out\%%t.log | %SystemRoot%\System32\find.exe /c /v "" >> %TEMP%\zs-round-3x.log
  )
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a15-aware - - site
  ping -n 150 127.0.0.1 >nul
  echo ---- a15-aware >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a15-aware.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a15-aware.log >> %TEMP%\zs-round-3x.log
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a16-tasks
  ping -n 240 127.0.0.1 >nul
  echo ---- a16-tasks >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a16-tasks.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a16-tasks.log >> %TEMP%\zs-round-3x.log
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a17-tasks-stress
  ping -n 330 127.0.0.1 >nul
  echo ---- a17-tasks-stress >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a17-tasks-stress.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a17-tasks-stress.log >> %TEMP%\zs-round-3x.log
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a18-zot-old
  ping -n 150 127.0.0.1 >nul
  echo ---- a18-zot-old >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a18-zot-old.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a18-zot-old.log >> %TEMP%\zs-round-3x.log
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a20-split - - site
  ping -n 240 127.0.0.1 >nul
  echo ---- a20-split >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a20-split.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a20-split.log >> %TEMP%\zs-round-3x.log
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a21-titlebar
  ping -n 90 127.0.0.1 >nul
  echo ---- a21-titlebar >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a21-titlebar.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a21-titlebar.log >> %TEMP%\zs-round-3x.log
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
  call tools\tests\app-bg.bat a22-motion
  ping -n 150 127.0.0.1 >nul
  echo ---- a22-motion >> %TEMP%\zs-round-3x.log
  findstr /c:FAIL tools\tests\out\a22-motion.log >> %TEMP%\zs-round-3x.log
  findstr /c:SUMMARY tools\tests\out\a22-motion.log >> %TEMP%\zs-round-3x.log
)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\stop-test-electrons.ps1 >nul
echo end %DATE% %TIME% >> %TEMP%\zs-round-3x.log
