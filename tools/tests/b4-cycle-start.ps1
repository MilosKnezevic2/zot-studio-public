# Starts b4-cycle.ps1 detached and hidden, then returns at once.
$t = Split-Path -Parent $MyInvocation.MyCommand.Path
Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $t 'b4-cycle.ps1') -WindowStyle Hidden
'cycle launched'
