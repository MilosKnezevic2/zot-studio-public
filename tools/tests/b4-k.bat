@echo off
rem Runs b4-k-states.js for one or more people: b4-k.bat broken nozot nozotb skills mcp rules signed
rem Each run is called b4-k-<person>; "nozot" and "nozotb" start the app without zot (nozotb = with the broken files).
set HERE=%~dp0
for %%P in (%*) do call :one %%P
exit /b 0
:one
copy /y %HERE%b4-k-states.js %HERE%b4-k-%1.js >nul
set PERSON=%1
if [%1]==[nozot] set PERSON=fresh
if [%1]==[nozotb] set PERSON=broken
set Z=-
if [%1]==[nozot] set Z=nozot
if [%1]==[nozotb] set Z=nozot
echo starting b4-k-%1 (person %PERSON%, zot %Z%)
call %HERE%b4-bg.bat b4-k-%1 %Z% - %PERSON%
exit /b 0
