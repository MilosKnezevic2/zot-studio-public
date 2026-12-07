@echo off
rem Puts the installer from release\ into the shared update folder, so every Studio that watches that folder offers it.
rem Usage: tools\publish.bat <update folder>    (for example \\server\share\ZotStudio or D:\Sync\ZotStudio)
rem Raise "version" in package.json and run tools\dist.bat first: Studio only offers a HIGHER version than it has.
rem The installer is copied first and latest.yml last, so nobody sees a latest.yml whose installer is still copying.
setlocal
cd /d %~dp0..
if [%1]==[] (echo Usage: tools\publish.bat ^<update folder^> & exit /b 1)
if not exist release\latest.yml (echo release\latest.yml is missing. Run tools\dist.bat first. & exit /b 1)
for /f "tokens=2" %%P in ('findstr /b /c:"path:" release\latest.yml') do set EXE=%%P
if not defined EXE (echo release\latest.yml names no installer. & exit /b 1)
if not exist release\%EXE% (echo release\%EXE% is missing. Run tools\dist.bat again. & exit /b 1)
if not exist %1 mkdir %1
copy /y release\%EXE% %1\%EXE%.part >nul || (echo Copy failed. & exit /b 1)
move /y %1\%EXE%.part %1\%EXE% >nul || (echo Could not rename the copy. & exit /b 1)
copy /y release\latest.yml %1\latest.yml >nul || (echo Could not copy latest.yml. & exit /b 1)
echo Published %EXE% to %1
findstr /b /c:"version:" release\latest.yml
endlocal
