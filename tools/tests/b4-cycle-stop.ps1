# Stops ONLY the b4 cycle / unit-3x driver processes this tester started (matched by script name). Never an app.
$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'b4-cycle\.ps1|b4-unit3x\.bat' -and $_.ProcessId -ne $PID }
foreach ($x in $p) { "stopping {0} {1}" -f $x.ProcessId, ($x.CommandLine -replace '.*\\', ''); Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue }
if (-not $p) { 'no driver running' }
