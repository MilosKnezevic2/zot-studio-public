# Read-only: lists processes that belong to b2 runs (unit suite, app runs with b2 profiles) and sign-in consoles.
$all = Get-CimInstance Win32_Process
$mine = $all | Where-Object { $_.CommandLine -match 'git2\.test\.mjs|b2-commit-child|app-b2-|work-b2-|b2-unit-|zot-studio-test\\b2' }
"b2 processes: {0}" -f @($mine).Count
foreach ($x in $mine) { "{0} {1} started={2} {3}" -f $x.ProcessId, $x.Name, $x.CreationDate.ToString('HH:mm:ss'), ($x.CommandLine -replace '\s+', ' ').Substring(0, [Math]::Min(160, ($x.CommandLine -replace '\s+', ' ').Length)) }
$cons = $all | Where-Object { $_.CommandLine -match 'auth login' -or $_.CommandLine -match 'zot(\.exe)?"? /login' }
"sign-in consoles open: {0}" -f @($cons).Count
$conhost = $all | Where-Object { $_.Name -match '^(conhost|cmd|WindowsTerminal|OpenConsole)\.exe$' -and $_.CreationDate -gt (Get-Date).AddMinutes(-15) }
"console hosts started in the last 15 minutes: {0}" -f @($conhost).Count
foreach ($x in $conhost) { "  {0} {1} started={2} parent={3}" -f $x.ProcessId, $x.Name, $x.CreationDate.ToString('HH:mm:ss'), $x.ParentProcessId }
