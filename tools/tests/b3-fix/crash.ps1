# b3 crash test, step 2 of 3: waits for CRASH-NOW in tools\tests\out\b3-a4-crash.log, then kills ONLY the main process
# of that test run (found by its unique log redirect / profile), hard, without its tree: like a crash or "End task".
# Then lists what is still listening on 4870-4871. Never touches any other process.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b3-fix\crash.ps1
$ErrorActionPreference = 'SilentlyContinue'
$log = Join-Path $PSScriptRoot '..\out\b3-a4-crash.log'
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 45) {
  if ((Test-Path $log) -and (Select-String -Path $log -Pattern 'CRASH-NOW' -Quiet)) { break }
  Start-Sleep -Milliseconds 500
}
if (-not (Select-String -Path $log -Pattern 'CRASH-NOW' -Quiet)) { 'NO CRASH-NOW in the log after 45 s'; exit 1 }
# The main process: electron.exe without --type=, whose parent is the cmd that redirects into b3-a4-crash.log.
$cmds = Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -match 'b3-a4-crash\.log' }
$main = @()
foreach ($c in $cmds) { $main += Get-CimInstance Win32_Process -Filter "ParentProcessId=$($c.ProcessId) AND Name='electron.exe'" }
if ($main.Count -ne 1) { "FOUND $($main.Count) main processes, not killing anything"; exit 1 }
$pid0 = $main[0].ProcessId
"killing main electron pid $pid0 (hard, no tree)"
Stop-Process -Id $pid0 -Force
Start-Sleep -Seconds 3
$left = Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 4870 -or $_.LocalPort -eq 4871 }
foreach ($l in $left) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)"; "STILL-LISTENING $($l.LocalPort) pid=$($l.OwningProcess) $($p.Name)" }
"LEFT-AFTER-CRASH $(@($left | Where-Object { $_.OwningProcess -ne $pid0 }).Count) (not counting the dying main process)"
$stray = Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|cmd)\.exe$' -and $_.CommandLine -match 'server\.cjs tree' }
foreach ($s in $stray) { "STRAY pid=$($s.ProcessId) $($s.Name) :: $($s.CommandLine)" }
"STRAY-AFTER-CRASH $(@($stray).Count)"
