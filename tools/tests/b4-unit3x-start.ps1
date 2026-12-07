# Runs b4-unit3x.bat detached and hidden; it writes out\b4-unit3x.done when finished.
$t = Split-Path -Parent $MyInvocation.MyCommand.Path
Start-Process -FilePath (Join-Path $t 'b4-unit3x.bat') -WindowStyle Hidden -WorkingDirectory $t
'unit 3x launched'
