# Read-only: lists electron processes started from this repo (test runs), with their start time. Kills nothing.
$p = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -match 'zot-studio' -and $_.CommandLine -notmatch '--type=' }
"test app instances running: {0}" -f @($p).Count
foreach ($x in $p) { "{0} started={1}" -f $x.ProcessId, $x.CreationDate.ToString('MM-dd HH:mm:ss') }
