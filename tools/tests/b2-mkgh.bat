@echo off
rem Builds the scripted gh.exe stand-in into %TEMP%\zot-studio-test\b2-bin (console compiler, no window).
if not exist "%TEMP%\zot-studio-test\b2-bin" mkdir "%TEMP%\zot-studio-test\b2-bin"
if exist "%TEMP%\zot-studio-test\b2-bin\gh.exe" goto done
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /out:"%TEMP%\zot-studio-test\b2-bin\gh.exe" "%~dp0b2-gh.cs"
:done
if exist "%TEMP%\zot-studio-test\b2-bin\gh.exe" (echo fake gh ready) else (echo fake gh MISSING)
