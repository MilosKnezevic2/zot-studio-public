@echo off
rem Read-only probe of the machine (no window, nothing changed).
if exist %WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe (echo csc: yes) else (echo csc: no)
echo --- system git config
git config --system --list
echo --- where gh
where gh
echo --- node
node --version
