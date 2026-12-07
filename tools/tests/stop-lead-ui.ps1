# Lead: stops the lead-ui runner and only the test processes it started (command lines with lead-ui, b1-final,
# tools\tests\out\b1- logs, or electron from this repo with a test profile). Never touches the person's own Studio.
$mine = Get-CimInstance Win32_Process | Where-Object {
  $cl = [string]$_.CommandLine
  ($cl -match 'lead-ui\.(ps1|bat)' -or $cl -match 'b1-final\.ps1' -or $cl -match 'tools\\tests\\out\\b1-' -or ($_.Name -eq 'electron.exe' -and $cl -match 'zot-studio\\node_modules\\electron' -and $_.CreationDate -gt (Get-Date).AddHours(-2)))
}
foreach ($p in $mine) { "stopping $($p.ProcessId) $($p.Name)"; & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null }
Start-Sleep -Seconds 2
'left: ' + @(Get-CimInstance Win32_Process | Where-Object { [string]$_.CommandLine -match 'lead-ui|b1-final' }).Count
