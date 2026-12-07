param([string]$Match = 'app-b5-p', [int]$Seconds = 200, [string]$Out = 'tools\tests\out\b5-cpu.log')
# b5: samples CPU and memory of the test processes whose command line matches $Match (and their zot / server children)
# every 5 s. Read-only: it never stops anything.
$cores = [Environment]::ProcessorCount
"time,processes,cpu_percent_of_machine,working_set_mb,private_mb" | Set-Content $Out
$prev = @{}
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt $Seconds) {
  $all = Get-CimInstance Win32_Process
  $roots = $all | Where-Object { $_.CommandLine -and $_.CommandLine -match $Match }
  $ids = New-Object System.Collections.Generic.HashSet[int]
  foreach ($r in $roots) { [void]$ids.Add([int]$r.ProcessId); [void]$ids.Add([int]$r.ParentProcessId) }
  # children of those (zot runs, dev servers): two levels
  for ($k = 0; $k -lt 2; $k++) { foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId)) { [void]$ids.Add([int]$p.ProcessId) } } }
  $procs = Get-Process -Id ([int[]]$ids) -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match 'electron|node|cmd' }
  $cpu = 0.0; $ws = 0; $pm = 0
  $now = Get-Date
  foreach ($p in $procs) {
    $key = $p.Id
    if ($prev.ContainsKey($key)) { $d = $p.TotalProcessorTime.TotalSeconds - $prev[$key].cpu; $dt = ($now - $prev[$key].t).TotalSeconds; if ($dt -gt 0) { $cpu += 100 * $d / $dt / $cores } }
    $prev[$key] = @{ cpu = $p.TotalProcessorTime.TotalSeconds; t = $now }
    $ws += $p.WorkingSet64; $pm += $p.PrivateMemorySize64
  }
  "{0},{1},{2:N1},{3:N0},{4:N0}" -f $now.ToString('HH:mm:ss'), @($procs).Count, $cpu, ($ws / 1MB), ($pm / 1MB) | Add-Content $Out
  Start-Sleep -Seconds 5
}
