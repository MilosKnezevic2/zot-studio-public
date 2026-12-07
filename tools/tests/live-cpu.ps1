# Lead, read only: CPU seconds used by each Zot Studio process over a few seconds.
param([int]$Sec = 5)
$before = @{}
foreach ($p in Get-Process -Name 'Zot Studio') { $before[[string]$p.Id] = $p.TotalProcessorTime.TotalSeconds }
Start-Sleep -Seconds $Sec
$kinds = @{}
foreach ($c in Get-CimInstance Win32_Process -Filter "Name='Zot Studio.exe'") { $kinds[[string]$c.ProcessId] = if ($c.CommandLine -match '--type=([\w-]+)') { $Matches[1] } else { 'main' } }
foreach ($p in Get-Process -Name 'Zot Studio') {
  $k = [string]$p.Id
  $d = if ($before.ContainsKey($k)) { $p.TotalProcessorTime.TotalSeconds - $before[$k] } else { -1 }
  '{0,6} {1,-12} cpu {2,5:N2}s of {3}s ({4,3:N0}% of one core)  mem {5,5:N0} MB' -f $p.Id, $kinds[$k], $d, $Sec, (100 * $d / $Sec), ($p.WorkingSet64 / 1MB)
}
