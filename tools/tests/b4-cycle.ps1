# Final cycle: every b4 test file 3 times in a row on the final code, at most 3 app runs at a time.
# Started detached (b4-cycle-start.bat); progress in tools\tests\out\b4-cycle.txt. Each round keeps its logs as
# out\<name>.r<round>.log. Kills nothing; a run that hangs ends by its own watchdog (ZOT_STUDIO_TEST_TIMEOUT).
$ErrorActionPreference = 'Continue'
$t = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $t 'out'
$prog = Join-Path $out 'b4-cycle.txt'
"cycle started $(Get-Date -Format s)" | Set-Content $prog
# name, person, zot (- or nozot), profile to reuse (- or name). Restart runs come right after the run they reuse.
# Two app runs at a time: other testers run their own apps on this machine at the same moment.
$batches = @(
  @(@('b4-a-controls','signed','-','-'), @('b4-c-models','fresh','-','-')),
  @(@('b4-a2-restart','','-','b4-a-controls'), @('b4-c2-restart','','-','b4-c-models')),
  @(@('b4-b-accounts','fresh','-','-'), @('b4-b2-signed','signed','-','-')),
  @(@('b4-d-skills','skills','-','-'), @('b4-e-mcp','mcp','-','-')),
  @(@('b4-f-run','fresh','-','-'), @('b4-g-rules','rules','-','-')),
  @(@('b4-i-look','signed','-','-'), @('b4-j-data','signed','-','-')),
  @(@('b4-i2-restart','','-','b4-i-look'), @('b4-h-guard','fresh','-','-')),
  @(@('b4-k-broken','broken','-','-'), @('b4-k-nozot','fresh','nozot','-')),
  @(@('b4-k-nozotb','broken','nozot','-'), @('b4-k-skills','skills','-','-')),
  @(@('b4-k-mcp','mcp','-','-'), @('b4-k-rules','rules','-','-')),
  @(@('b4-k-signed','signed','-','-'), @('b4-zz-probe','','-','-'))
)
# the b4-k-<person>.js step files are copies of b4-k-states.js: refresh them so all run the final version
foreach ($p in 'broken','nozot','nozotb','skills','mcp','rules','signed') { Copy-Item (Join-Path $t 'b4-k-states.js') (Join-Path $t "b4-k-$p.js") -Force }
function Done($name) {
  $f = Join-Path $out "$name.log"
  if (-not (Test-Path $f)) { return $false }
  $x = Get-Content $f -Raw -ErrorAction SilentlyContinue
  return ($x -match 'SUMMARY \d+/\d+' -and $x -match '\[shot\] (saved|failed)') -or ($x -match 'test watchdog')
}
foreach ($round in 1..3) {
  foreach ($b in $batches) {
    foreach ($r in $b) {
      $name, $person, $zot, $prof = $r
      $log = Join-Path $out "$name.log"
      if (Test-Path $log) { Remove-Item $log -Force }
      if ($person -eq '') { $person = '' }
      $args = "/c `"$t\b4-bg.bat`" $name $zot $prof $person"
      Start-Process -FilePath cmd.exe -ArgumentList $args -WindowStyle Hidden -WorkingDirectory $t
      Start-Sleep -Milliseconds 1500
    }
    $t0 = Get-Date
    while ($true) {
      Start-Sleep -Seconds 3
      $all = $true
      foreach ($r in $b) { if (-not (Done $r[0])) { $all = $false } }
      if ($all) { break }
      if (((Get-Date) - $t0).TotalSeconds -gt 330) { "round $round batch timed out: $($b | ForEach-Object { $_[0] })" | Add-Content $prog; break }
    }
    Start-Sleep -Seconds 4
    foreach ($r in $b) {
      $name = $r[0]
      $log = Join-Path $out "$name.log"
      $sum = '(no SUMMARY)'
      if (Test-Path $log) { $m = Select-String -Path $log -Pattern 'SUMMARY \d+/\d+ passed.*' | Select-Object -Last 1; if ($m) { $sum = $m.Matches[0].Value }; Copy-Item $log (Join-Path $out "$name.r$round.log") -Force }
      "round $round  $name  $sum" | Add-Content $prog
    }
  }
}
"cycle finished $(Get-Date -Format s)" | Add-Content $prog
