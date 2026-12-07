# b1: runs every b1 test file 3 times in a row on the current code, at most 3 windows at the same time.
# Detached (b1-final.bat starts it). Progress: tools\tests\out\b1-final.log; each run's log is kept as
# tools\tests\out\final\<name>-<round>.log. Touches only b1 profiles and folders in %TEMP%\zot-studio-test.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$out = Join-Path $root 'tools\tests\out'
$keep = Join-Path $out 'final'
New-Item -ItemType Directory -Force -Path $keep | Out-Null
$log = Join-Path $out 'b1-final.log'
Set-Content -Path $log -Value ''
function Say($m) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
function Summary($name) { $f = Join-Path $out "$name.log"; if (Test-Path $f) { $l = Select-String -Path $f -Pattern 'SUMMARY \d+/\d+' | Select-Object -Last 1; if ($l) { return $l.Line.Trim() } }; return '' }
function Running($name) { $o = & powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-procs.ps1 -Needle $name; return ($o | Select-Object -First 1) -notmatch 'total=0 ' }
function WaitDone($names, $maxSec) {
  $t0 = Get-Date
  while (((Get-Date) - $t0).TotalSeconds -lt $maxSec) {
    Start-Sleep -Seconds 5
    $busy = @($names | Where-Object { Running $_ })
    if (-not $busy.Count) { return $true }
  }
  Say "TIMEOUT waiting for $($names -join ',')"; return $false
}
function Keep($name, $round) { $f = Join-Path $out "$name.log"; if (Test-Path $f) { Copy-Item $f (Join-Path $keep "$name-$round.log") -Force } }

for ($round = 1; $round -le 3; $round++) {
  Say "===== round $round"
  # unit tests (plain node)
  & node tools\tests\unit\store.test.mjs *> (Join-Path $out 'b1-unit.log')
  Keep 'b1-unit' $round; Say "b1-unit: $(Summary 'b1-unit')"
  # batch 1: three long window tests
  foreach ($n in 'b1-runs', 'b1-chats', 'b1-projects') { & cmd /c tools\tests\b1-bg.bat $n; Start-Sleep -Seconds 3 }
  $null = WaitDone @('b1-runs', 'b1-chats', 'b1-projects') 600
  foreach ($n in 'b1-runs', 'b1-chats', 'b1-projects') { Keep $n $round; Say "${n}: $(Summary $n)" }
  # batch 2
  foreach ($n in 'b1-media', 'b1-search', 'b1-render') { & cmd /c tools\tests\b1-bg.bat $n; Start-Sleep -Seconds 3 }
  $null = WaitDone @('b1-media', 'b1-search', 'b1-render') 600
  foreach ($n in 'b1-media', 'b1-search', 'b1-render') { Keep $n $round; Say "${n}: $(Summary $n)" }
  # batch 3: draft leak, restart (two starts on one profile)
  & cmd /c tools\tests\b1-bg.bat b1-draftleak
  & cmd /c tools\tests\b1-bg.bat b1-restart-a - b1-restart
  $null = WaitDone @('b1-draftleak', 'b1-restart') 600
  & cmd /c tools\tests\b1-bg.bat b1-restart-b keep b1-restart
  $null = WaitDone @('b1-restart') 600
  foreach ($n in 'b1-draftleak', 'b1-restart-a', 'b1-restart-b') { Keep $n $round; Say "${n}: $(Summary $n)" }
  # batch 4: kill (runs its own two starts)
  & powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-kill.ps1
  foreach ($n in 'b1-kill-a', 'b1-kill-b', 'b1-kill') { Keep $n $round }
  Say "b1-kill-b: $(Summary 'b1-kill-b')"
  Get-Content (Join-Path $out 'b1-kill.log') | Where-Object { $_ -match 'PASS|FAIL' } | ForEach-Object { Say "  kill: $_" }
  # batch 5: three people at once
  & cmd /c tools\tests\b1-people.bat
  Start-Sleep -Seconds 5
  $null = WaitDone @('b1-pa', 'b1-pb', 'b1-pc') 600
  foreach ($n in 'b1-pa', 'b1-pb', 'b1-pc') { Keep $n $round; Say "${n}: $(Summary $n)" }
}
Say '===== done'
