# Read-only: counts console windows that run a sign-in (gh auth login / zot /login).
$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'auth login' -or $_.CommandLine -match 'zot(\.exe)?"? /login' }
"sign-in consoles open: {0}" -f @($p).Count
foreach ($x in $p) { "{0} started={1} {2}" -f $x.ProcessId, $x.CreationDate.ToString('HH:mm:ss'), $x.Name }
