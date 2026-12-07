@echo off
rem Starts up to three b4 runs in the background: b4-run3.bat name:person [name:person] [name:person]
rem A person of "-" means none. A restart run is written name+profile (e.g. b4-c2-restart+b4-c-models).
set HERE=%~dp0
for %%A in (%*) do call :one %%A
exit /b 0
:one
set ARG=%~1
for /f "tokens=1,2 delims=:" %%a in ("%ARG%") do set N=%%a& set P=%%b
set PROF=-
for /f "tokens=1,2 delims=+" %%a in ("%N%") do set N=%%a& if not [%%b]==[] set PROF=%%b
if [%P%]==[-] set P=
echo starting %N% profile=%PROF% person=%P%
call %HERE%b4-bg.bat %N% - %PROF% %P%
exit /b 0
