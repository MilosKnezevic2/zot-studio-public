# Lists every listener on ports 4800-4899 with its command line. With -Kill, stops those that belong to the b3 tests
# (command line mentions b3-projects or the zot-studio-test folder). Never touches anything else.
param([switch]$Kill)
$found = 0
$conns = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 4800 -and $_.LocalPort -le 4899 }
$seen = @{}
foreach ($c in $conns) {
  $key = "$($c.LocalPort)|$($c.OwningProcess)"
  if ($seen[$key]) { continue }
  $seen[$key] = 1
  $found++
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue
  $cmd = [string]$p.CommandLine
  $mine = $cmd -match 'b3-projects|zot-studio-test|b3-fix'
  "{0} {1} pid={2} {3} mine={4} :: {5}" -f $c.LocalAddress, $c.LocalPort, $c.OwningProcess, $p.Name, $mine, $cmd.Substring(0, [Math]::Min(160, $cmd.Length))
  if ($Kill -and $mine) { & taskkill.exe /PID $c.OwningProcess /T /F | Out-Null; "  killed $($c.OwningProcess)" }
}
"LISTENERS 4800-4899: $found"
# Stray processes of the fixtures that do not listen (watchers, servers that never open a port).
$stray = Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|cmd|esbuild)\.exe$' -and $_.CommandLine -match 'b3-projects' -and $_.CommandLine -notmatch 'npm-cli\.js.*(install|create)|ports\.ps1' }
foreach ($s in $stray) {
  $c = [string]$s.CommandLine
  "STRAY pid={0} {1} :: {2}" -f $s.ProcessId, $s.Name, $c.Substring(0, [Math]::Min(160, $c.Length))
  if ($Kill) { & taskkill.exe /PID $s.ProcessId /T /F | Out-Null; "  killed $($s.ProcessId)" }
}
"STRAY b3 processes: $(@($stray).Count)"
