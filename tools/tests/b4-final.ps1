# Lead: every b4 app test 3 times in a row, two apps at a time (b4's own rule on a shared machine).
# Each run waits for its own log to finish. Results: tools\tests\out\b4-final.log
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$out = Join-Path $root 'tools\tests\out'
$log = Join-Path $out 'b4-final.log'
Set-Content -Path $log -Value ''
function Say($m) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
function Done($n) { $f = Join-Path $out "$n.log"; if (-not (Test-Path $f)) { return $false }; return [bool](Select-String -Path $f -Pattern '\[shot\] saved|watchdog' -Quiet) }
function Sum($n) { $f = Join-Path $out "$n.log"; $s = Select-String -Path $f -Pattern 'SUMMARY \d+/\d+[^\r\n]*' -ErrorAction SilentlyContinue | Select-Object -Last 1; if ($s) { $s.Matches[0].Value } else { 'NO SUMMARY' } }
function Clear-Log($n) { $f = Join-Path $out "$n.log"; if (Test-Path $f) { Remove-Item $f -Force } }
function WaitAll($names, $sec) { $t0 = Get-Date; while (((Get-Date) - $t0).TotalSeconds -lt $sec) { if (@($names | Where-Object { -not (Done $_) }).Count -eq 0) { return }; Start-Sleep -Seconds 3 } ; Say "TIMEOUT $($names -join ',')" }

# Each job: name, how to start it (args for b4-bg.bat or b4-k.bat), and an optional follow-up run on the same profile.
$jobs = @(
  @{ n = 'b4-a-controls'; a = 'b4-a-controls - - signed'; then = @{ n = 'b4-a2-restart'; a = 'b4-a2-restart - b4-a-controls' } },
  @{ n = 'b4-b-accounts'; a = 'b4-b-accounts - - fresh' },
  @{ n = 'b4-b2-signed'; a = 'b4-b2-signed - - signed' },
  @{ n = 'b4-c-models'; a = 'b4-c-models - - fresh'; then = @{ n = 'b4-c2-restart'; a = 'b4-c2-restart - b4-c-models' } },
  @{ n = 'b4-d-skills'; a = 'b4-d-skills - - skills' },
  @{ n = 'b4-e-mcp'; a = 'b4-e-mcp - - mcp' },
  @{ n = 'b4-f-run'; a = 'b4-f-run - - fresh' },
  @{ n = 'b4-g-rules'; a = 'b4-g-rules - - rules' },
  @{ n = 'b4-h-guard'; a = 'b4-h-guard - - fresh' },
  @{ n = 'b4-i-look'; a = 'b4-i-look - - signed'; then = @{ n = 'b4-i2-restart'; a = 'b4-i2-restart - b4-i-look' } },
  @{ n = 'b4-j-data'; a = 'b4-j-data - - signed' },
  @{ n = 'b4-zz-probe'; a = 'b4-zz-probe - - signed' }
)
$kPeople = 'broken', 'nozot', 'nozotb', 'skills', 'mcp', 'rules', 'signed'

for ($r = 1; $r -le 3; $r++) {
  Say "===== round $r"
  for ($i = 0; $i -lt $jobs.Count; $i += 2) {
    $batch = @($jobs[$i]); if ($i + 1 -lt $jobs.Count) { $batch += $jobs[$i + 1] }
    foreach ($j in $batch) { Clear-Log $j.n; & cmd /c ("tools\tests\b4-bg.bat " + $j.a) | Out-Null; Start-Sleep -Seconds 3 }
    WaitAll ($batch | ForEach-Object { $_.n }) 420
    foreach ($j in $batch) {
      Say ("{0} r{1}: {2}" -f $j.n, $r, (Sum $j.n))
      if ($j.then) { Clear-Log $j.then.n; & cmd /c ("tools\tests\b4-bg.bat " + $j.then.a) | Out-Null; WaitAll @($j.then.n) 300; Say ("{0} r{1}: {2}" -f $j.then.n, $r, (Sum $j.then.n)) }
    }
  }
  for ($i = 0; $i -lt $kPeople.Count; $i += 2) {
    $batch = @($kPeople[$i]); if ($i + 1 -lt $kPeople.Count) { $batch += $kPeople[$i + 1] }
    foreach ($p in $batch) { Clear-Log "b4-k-$p" }
    & cmd /c ("tools\tests\b4-k.bat " + ($batch -join ' ')) | Out-Null
    WaitAll ($batch | ForEach-Object { "b4-k-$_" }) 300
    foreach ($p in $batch) { Say ("b4-k-{0} r{1}: {2}" -f $p, $r, (Sum "b4-k-$p")) }
  }
}
Say '===== done'
