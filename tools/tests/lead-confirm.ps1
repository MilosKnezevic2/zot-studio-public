# Lead: confirmation runs after the final run. b3-a1-dev alone 3x (it failed once in round 3 under load), then the b4
# runner 3x (its toast helper was fixed during the final run). Progress: tools\tests\out\lead-confirm.log
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$out = Join-Path $root 'tools\tests\out'
$log = Join-Path $out 'lead-confirm.log'
Set-Content -Path $log -Value ''
function Say($m) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
function Running($logName) { @(Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -match [regex]::Escape("out\$logName") }) }

for ($r = 1; $r -le 3; $r++) {
  $f = Join-Path $out 'b3-a1-dev.log'
  if (Test-Path $f) { Remove-Item $f -Force }
  Start-Process -FilePath cmd.exe -ArgumentList '/c', 'tools\tests\b3-bg.bat b3-a1-dev' -WorkingDirectory $root -NoNewWindow
  $t0 = Get-Date
  while (@(Running 'b3-a1-dev.log').Count -eq 0 -and ((Get-Date) - $t0).TotalSeconds -lt 60) { Start-Sleep -Milliseconds 500 }
  while (@(Running 'b3-a1-dev.log').Count -gt 0 -and ((Get-Date) - $t0).TotalSeconds -lt 600) { Start-Sleep -Seconds 3 }
  $s = (Select-String -Path $f -Pattern 'SUMMARY [^\r\n]*' | Select-Object -Last 1).Matches[0].Value
  $fl = @(Select-String -Path $f -Pattern '^(\[shot-js\] )?FAIL ' | ForEach-Object { $_.Line })
  Say ("b3-a1-dev alone r{0}: {1} {2}" -f $r, $s, ($fl -join ' || '))
  Copy-Item $f (Join-Path $out "lead-confirm-b3-a1-dev-r$r.log") -Force
}

Say 'b4 runner 3x'
& powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b4-final.ps1
Get-Content (Join-Path $out 'b4-final.log') | ForEach-Object { Say "  $_" }
$c = & powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\consoles.ps1
Say ("consoles: {0}" -f ($c | Select-Object -First 1))
Say '===== done'
