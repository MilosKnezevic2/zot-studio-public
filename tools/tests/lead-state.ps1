# Read-only overview for the lead: what the b2 / b3 testers left behind.
Set-Location (Join-Path $PSScriptRoot '..\..')
"--- time: {0}" -f (Get-Date).ToString('HH:mm:ss')
foreach ($prefix in @('b1', 'b2', 'b3', 'b4', 'b5')) {
  "--- $prefix test files"
  Get-ChildItem tools\tests -File | Where-Object { $_.Name -like "$prefix-*" } | Sort-Object LastWriteTime | ForEach-Object { "{0}  {1,8}  {2}" -f $_.LastWriteTime.ToString('HH:mm:ss'), $_.Length, $_.Name }
  "--- $prefix unit files"
  Get-ChildItem tools\tests\unit -File | Where-Object { $_.Name -like "$prefix-*" -or ($prefix -eq 'b2' -and $_.Name -like 'git2*') -or ($prefix -eq 'b1' -and $_.Name -like 'store*') -or ($prefix -eq 'b4' -and $_.Name -like 'zotcfg2*') } | Sort-Object LastWriteTime | ForEach-Object { "{0}  {1,8}  {2}" -f $_.LastWriteTime.ToString('HH:mm:ss'), $_.Length, $_.Name }
  "--- $prefix logs: last SUMMARY line and FAIL count"
  Get-ChildItem tools\tests\out -File -Filter "$prefix-*.log" | Sort-Object LastWriteTime | ForEach-Object {
    $lines = Get-Content $_.FullName -ErrorAction SilentlyContinue
    $sum = ($lines | Where-Object { $_ -match 'SUMMARY' } | Select-Object -Last 1)
    $fails = @($lines | Where-Object { $_ -match '^\s*(\[[a-z-]+\]\s*)?FAIL ' }).Count
    "{0}  {1}  fails={2}  {3}" -f $_.LastWriteTime.ToString('HH:mm:ss'), $_.Name, $fails, $sum
  }
}
"--- listeners on 4800-4899"
$l = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 4800 -and $_.LocalPort -le 4899 }
"count: {0}" -f @($l).Count
foreach ($c in $l) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"; $cmd = [string]$p.CommandLine; if ($cmd.Length -gt 150) { $cmd = $cmd.Substring(0, 150) }; "  port {0} pid {1} {2}" -f $c.LocalPort, $c.OwningProcess, $cmd }
"--- test app processes (by profile name)"
$procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'zot-studio-test' -and $_.CommandLine -notmatch '--type=' }
"count: {0}" -f @($procs).Count
foreach ($p in $procs) { $cmd = [string]$p.CommandLine; if ($cmd.Length -gt 150) { $cmd = $cmd.Substring(0, 150) }; "  {0} {1} {2}" -f $p.ProcessId, $p.CreationDate.ToString('HH:mm:ss'), $cmd }
"--- node processes started from temp test projects"
$n = Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|cmd)\.exe$' -and $_.CommandLine -match 'b3-projects|b2-|zot-studio-git-test' }
"count: {0}" -f @($n).Count
foreach ($p in $n) { $cmd = [string]$p.CommandLine; if ($cmd.Length -gt 150) { $cmd = $cmd.Substring(0, 150) }; "  {0} {1} {2}" -f $p.ProcessId, $p.CreationDate.ToString('HH:mm:ss'), $cmd }
