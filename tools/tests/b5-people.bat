@echo off
rem b5 group E: four copies with their own profiles on ONE shared project folder, all at once, hidden.
rem logs: tools\tests\out\b5-p1.log .. b5-p4.log ; CPU / memory samples: tools\tests\out\b5-people-cpu.log
cd /d %~dp0..\..
if exist %TEMP%\zot-studio-test\work-b5-shared rmdir /s /q %TEMP%\zot-studio-test\work-b5-shared
mkdir %TEMP%\zot-studio-test\work-b5-shared
xcopy /e /q /y tools\tests\fixture-site %TEMP%\zot-studio-test\work-b5-shared\ >nul
for %%P in (b5-p1 b5-p2 b5-p3 b5-p4) do (
  if exist %TEMP%\zot-studio-test\app-%%P rmdir /s /q %TEMP%\zot-studio-test\app-%%P
  if exist tools\tests\out\%%P.log del /q tools\tests\out\%%P.log
)
for %%P in (b5-p1 b5-p2 b5-p3 b5-p4) do call tools\tests\b5-bg.bat b5-people %%P - %%P
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b5-cpu.ps1 -Match app-b5-p -Seconds 200 -Out tools\tests\out\b5-people-cpu.log
