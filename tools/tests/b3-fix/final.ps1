# b3: every b3 test file, 3 rounds in a row, on the current code. Runs detached (see final.bat); about 25 min per round.
# Batches never share a port (craft.cjs listens on PORT..PORT+6):
# Batches also never share a fixture FOLDER: two `next dev` in one folder share its .next build and disturb each
# other (seen: b1's page reloaded by a1's compile). a1 and b1 both use next-app + vite-react, a2/a3 use vite-react.
#   A  a1 (4840-4853)  b2 (4890-4899)
#   B  a2 -> after-exit -> a3 (4855-4869)  d1 (4870-4886, 4899 unused)
#   B2 b1 (4877-4878) alone among the next-app / vite-react users
#   C  e1 (4840-4846, 4879, 4887-4889)  c1 (4872-4878)  crash a4 -> a5 (4870-4871)
#   D  f1 + lab steps (4873-4879)  unit b3-seo (4830-4839)
#   E  g1 (4874-4880)  unit b3-devserver (4800-4829)
#   F  b3-hostile ALONE (4890-4897) -> after-b2: its 50 MB page needs ~1.7 GB in one renderer
# Before F the runner waits until at least 2.5 GB are free (other testers share this computer), at most 10 min.
# Results: tools\tests\out\b3-final.txt (one line per run) and tools\tests\out\b3-final-r<round>-<name>.log.
# -Set rerun: only a2 (+after-exit, a3), d1 and unit b3-devserver, 3 rounds (the files that changed or failed last).
param([int]$Rounds = 3, [string]$Set = 'all')
$ErrorActionPreference = 'Continue'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$out = Join-Path $root 'tools\tests\out'
$res = Join-Path $out 'b3-final.txt'
Set-Location $root
function Say($s) { $l = (Get-Date -Format 'HH:mm:ss') + ' ' + $s; Add-Content -Path $res -Value $l; $l }

# The run's own cmd.exe (it writes the log) is how a run is recognised: wait until it exists.
function Running($logName) { @(Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -match [regex]::Escape("out\$logName") }) }
function Wait-Start($logName, $limitSec) {
  $t0 = Get-Date
  # @(...) around the call: Windows PowerShell 5.1 unrolls a one-item array, and .Count of a single CIM object is empty.
  while (((Get-Date) - $t0).TotalSeconds -lt $limitSec) { if (@(Running $logName).Count -gt 0) { return $true }; Start-Sleep -Milliseconds 500 }
  Say "DID NOT START $logName within $limitSec s"; return $false
}
# Start-Process -NoNewWindow: no new console (nothing visible), and nothing waits on an inherited pipe.
function Start-App($name, $lab, $profile) {
  $a = "tools\tests\b3-bg.bat $name"
  if ($lab) { $a += " $lab" } elseif ($profile) { $a += ' -' }
  if ($profile) { $a += " $profile" }
  Start-Process -FilePath cmd.exe -ArgumentList '/c', $a -WorkingDirectory $root -NoNewWindow
  [void](Wait-Start "$name.log" 60)
}
function Start-Unit($name) {
  Start-Process -FilePath cmd.exe -ArgumentList '/c', "tools\tests\b3-fix\unit-bg.bat $name" -WorkingDirectory $root -NoNewWindow
  [void](Wait-Start "b3-unit-$name.log" 30)
}
# A run is over when no cmd.exe that writes its log is left. Too long: its own processes are stopped (only those).
function Wait-Log($logName, $limitSec) {
  $t0 = Get-Date
  while ($true) {
    $c = @(Running $logName)
    if ($c.Count -eq 0) { return $true }
    if (((Get-Date) - $t0).TotalSeconds -gt $limitSec) {
      foreach ($p in $c) { & taskkill.exe /PID $p.ProcessId /T /F | Out-Null }
      Say "TIMEOUT $logName after $limitSec s: its processes were stopped"
      return $false
    }
    Start-Sleep -Seconds 3
  }
}
function Record($round, $name, $logName) {
  $src = Join-Path $out $logName
  $dst = Join-Path $out ("b3-final-r$round-" + $logName)
  Copy-Item $src $dst -Force -ErrorAction SilentlyContinue
  $sum = @(Select-String -Path $src -Pattern 'SUMMARY' -ErrorAction SilentlyContinue | ForEach-Object { ($_.Line -replace '^\[(shot|lab)-js\]\s*', '').Trim() })
  $fails = @(Select-String -Path $src -Pattern '^(\[(shot|lab)-js\] )?FAIL ' -ErrorAction SilentlyContinue).Count
  $fin = (Select-String -Path $src -Pattern '\[shot\] saved' -Quiet -ErrorAction SilentlyContinue)
  $note = if ($logName -like 'b3-unit-*') { '' } elseif ($fin) { '' } else { ' NOT-FINISHED' }
  Say ("R$round $name :: " + ($sum -join ' | ') + " :: FAIL lines $fails$note")
}
function Node-Check($round, $label, $script, $arg) {
  $log = Join-Path $out ("b3-final-r$round-$label.log")
  & node (Join-Path $root "tools\tests\b3-fix\$script") $arg *> $log
  $s = (Select-String -Path $log -Pattern 'SUMMARY' | Select-Object -Last 1).Line
  Say "R$round $label :: $s"
}
function Ports($round, $when) {
  $p = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'tools\tests\b3-fix\ports.ps1')
  $l = ($p | Where-Object { $_ -match 'LISTENERS|STRAY b3' }) -join '; '
  Say "R$round ports $when :: $l"
}

if ($Set -eq 'rerun') {
  Say "=== rerun start ($Rounds rounds: a2, after-exit, a3, d1, unit b3-devserver)"
  for ($r = 1; $r -le $Rounds; $r++) {
    Say "--- rerun round $r"
    Say ("RR$r memory: {0:N1} GB free" -f ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB))
    Start-App 'b3-a2-dev'; Start-App 'b3-d1-checker'
    [void](Wait-Log 'b3-a2-dev.log' 600); Record "R$r" 'b3-a2-dev' 'b3-a2-dev.log'
    Node-Check "R$r" 'after-exit' 'after-exit.mjs' 'b3-a2-dev'
    Start-App 'b3-a3-restart' $null 'app-b3-a2-dev'
    [void](Wait-Log 'b3-a3-restart.log' 600); Record "R$r" 'b3-a3-restart' 'b3-a3-restart.log'
    [void](Wait-Log 'b3-d1-checker.log' 900); Record "R$r" 'b3-d1-checker' 'b3-d1-checker.log'
    Start-Unit 'b3-devserver'
    [void](Wait-Log 'b3-unit-b3-devserver.log' 300); Record "R$r" 'unit b3-devserver' 'b3-unit-b3-devserver.log'
    Ports "R$r" 'after rerun round'
  }
  Say '=== rerun done'
  return
}
Say "=== final runs start ($Rounds rounds)"
for ($r = 1; $r -le $Rounds; $r++) {
  Say "--- round $r"
  # A
  Start-App 'b3-a1-dev'; Start-App 'b3-b2-preview'
  foreach ($n in 'b3-a1-dev', 'b3-b2-preview') { [void](Wait-Log "$n.log" 600); Record $r $n "$n.log" }
  Ports $r 'after A'
  # B
  Start-App 'b3-a2-dev'; Start-App 'b3-d1-checker'
  [void](Wait-Log 'b3-a2-dev.log' 600); Record $r 'b3-a2-dev' 'b3-a2-dev.log'
  Node-Check $r 'after-exit' 'after-exit.mjs' 'b3-a2-dev'
  Start-App 'b3-a3-restart' $null 'app-b3-a2-dev'
  [void](Wait-Log 'b3-a3-restart.log' 600); Record $r 'b3-a3-restart' 'b3-a3-restart.log'
  # B2: b1 needs next-app / vite-react to itself; d1 (craft) may still be running
  Start-App 'b3-b1-preview'
  foreach ($n in 'b3-d1-checker', 'b3-b1-preview') { [void](Wait-Log "$n.log" 900); Record $r $n "$n.log" }
  Ports $r 'after B'
  # C
  Start-App 'b3-e1-quality'; Start-App 'b3-c1-board'
  Start-Process -FilePath cmd.exe -ArgumentList '/c', 'tools\tests\b3-fix\crash.bat' -WorkingDirectory $root -NoNewWindow
  [void](Wait-Start 'b3-a4-crash.log' 60)
  [void](Wait-Log 'b3-a4-crash.log' 120)
  [void](Wait-Start 'b3-a5-after-crash.log' 60)
  Copy-Item (Join-Path $out 'b3-crash.txt') (Join-Path $out "b3-final-r$r-crash.txt") -Force -ErrorAction SilentlyContinue
  Say ("R$r crash kill :: " + ((Get-Content (Join-Path $out 'b3-crash.txt') -ErrorAction SilentlyContinue | Where-Object { $_ -match 'AFTER-CRASH|FOUND|NO CRASH' }) -join '; '))
  foreach ($n in 'b3-a5-after-crash', 'b3-e1-quality', 'b3-c1-board') { [void](Wait-Log "$n.log" 600); Record $r $n "$n.log" }
  Record $r 'b3-a4-crash' 'b3-a4-crash.log'
  Ports $r 'after C'
  # D
  Start-App 'b3-f1-lab' 'tools\tests\b3-f1-lab-steps.js'; Start-Unit 'b3-seo'
  [void](Wait-Log 'b3-unit-b3-seo.log' 300); Record $r 'unit b3-seo' 'b3-unit-b3-seo.log'
  [void](Wait-Log 'b3-f1-lab.log' 600); Record $r 'b3-f1-lab' 'b3-f1-lab.log'
  Ports $r 'after D'
  # E
  Start-App 'b3-g1-layout'; Start-Unit 'b3-devserver'
  [void](Wait-Log 'b3-unit-b3-devserver.log' 300); Record $r 'unit b3-devserver' 'b3-unit-b3-devserver.log'
  [void](Wait-Log 'b3-g1-layout.log' 600); Record $r 'b3-g1-layout' 'b3-g1-layout.log'
  Ports $r 'after E'
  # F
  $t0 = Get-Date
  while (((Get-Date) - $t0).TotalMinutes -lt 10) { $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB; if ($free -ge 2.5) { break }; Start-Sleep -Seconds 10 }
  Say ("R$r memory before hostile: {0:N1} GB free" -f ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB))
  Start-App 'b3-b3-hostile'
  Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $root 'tools\tests\b3-fix\mem-watch.ps1') -NoNewWindow
  [void](Wait-Log 'b3-b3-hostile.log' 900); Record $r 'b3-b3-hostile' 'b3-b3-hostile.log'
  Start-Sleep -Seconds 3
  Say ("R$r hostile memory :: " + ((Get-Content (Join-Path $out 'b3-mem-app-b3-b3-hostile.txt') -ErrorAction SilentlyContinue | Where-Object { $_ -match 'end|STOPPED' }) -join '; '))
  Node-Check $r 'after-b2' 'after-b2.mjs' ''
  Ports $r 'after F'
}
Say '=== final runs done'
