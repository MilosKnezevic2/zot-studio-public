# Read-only: is the keep-awake helper running, and is the computer on mains power?
$p = Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'powershell' -and $_.CommandLine -match 'keepawake\.ps1' }
"keep-awake processes: {0}" -f @($p).Count
foreach ($x in $p) { "  pid {0} started {1}" -f $x.ProcessId, $x.CreationDate.ToString('HH:mm:ss') }
"flag file present: {0}" -f (Test-Path (Join-Path $PSScriptRoot '..\keepawake.on'))
$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue
if ($b) { foreach ($x in $b) { "battery: {0}% status code {1} (2 = on mains power)" -f $x.EstimatedChargeRemaining, $x.BatteryStatus } } else { "battery: none (desktop computer)" }
