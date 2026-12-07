rem The "fix me" site starts broken every time (the scripted zot repairs it during the run).
copy /y %TEMP%\zot-studio-test\b3-projects\fixme\b3\orig.txt %TEMP%\zot-studio-test\b3-projects\fixme\index.html >nul
if exist %TEMP%\zot-studio-test\b3-projects\fixme\b3-fixed.html del %TEMP%\zot-studio-test\b3-projects\fixme\b3-fixed.html
