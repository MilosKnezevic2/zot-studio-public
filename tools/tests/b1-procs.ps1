# Lists (and with -Kill ends) the processes of ONE b1 test run, found by the profile name on their command line.
# Usage: b1-procs.ps1 -Needle b1-kill [-Kill]
# Only processes of the test app itself (electron.exe from this repo and the cmd that started it) are considered.
# Agents of the coding harness (zot.exe) also carry test names in their command line: they are never listed or touched.
param([string]$Needle = '', [switch]$Kill)
if ($Needle -notmatch '^b1-[a-z0-9-]{2,30}$') { 'REFUSED: the name must look like b1-something'; exit 2 }
$me = $PID
$all = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.ProcessId -ne $me -and $_.Name -match '^(electron|cmd)\.exe$' -and ($_.CommandLine.Contains('app-' + $Needle) -or $_.CommandLine.Contains('work-' + $Needle) -or $_.CommandLine.Contains('home-' + $Needle)) })
# the scripted zot: electron.exe run as node with fake-zot.cjs, inside this run's work folder
$zot = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'electron.exe' -and $_.CommandLine -and $_.CommandLine -match 'fake-zot\.cjs' })
$main = @($all | Where-Object { $_.Name -eq 'electron.exe' -and $_.CommandLine.Contains('--b1-profile=app-' + $Needle + ' ') -or ($_.Name -eq 'electron.exe' -and $_.CommandLine.EndsWith('--b1-profile=app-' + $Needle)) } | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'fake-zot' })
$mine = @($zot | Where-Object { $p = $_.ParentProcessId; $main | Where-Object { $_.ProcessId -eq $p } })
"PROCS needle=$Needle total=$($all.Count) main=$($main.Count) zot=$($mine.Count)"
foreach ($p in $all + $mine) { $c = ($p.CommandLine -replace '\s+', ' '); '  pid {0} parent {1} {2} :: {3}' -f $p.ProcessId, $p.ParentProcessId, $p.Name, $c.Substring(0, [Math]::Min(150, $c.Length)) }
if ($Kill) {
  if ($main.Count -ne 1) { "KILL refused: expected exactly one app process, found $($main.Count)"; exit 3 }
  $id = $main[0].ProcessId
  & taskkill.exe /PID $id /T /F | Out-String | ForEach-Object { $_.Trim() }
  "KILLED tree of pid $id"
}
