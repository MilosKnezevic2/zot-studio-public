# Watches the renderers of one b3 test profile and writes the peak working set every second to
# tools\tests\out\b3-mem-<profile>.txt. Ends by itself when the profile has no process left, or after -Seconds.
# If one renderer passes -LimitMB, that renderer alone is stopped (it is the test page, never Studio's window:
# only renderers started with --enable-sandbox, which Studio's own windows are not) and this is written down.
param([string]$Profile = 'app-b3-b3-hostile', [int]$Seconds = 900, [int]$LimitMB = 2500)
$out = Join-Path $PSScriptRoot "..\out\b3-mem-$Profile.txt"
"start $(Get-Date -Format HH:mm:ss) limit $LimitMB MB" | Set-Content $out
$peak = 0; $t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt $Seconds) {
  $ps = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -match [regex]::Escape($Profile) }
  if (-not $ps) { if (((Get-Date) - $t0).TotalSeconds -gt 60) { break } else { Start-Sleep 1; continue } }
  foreach ($p in $ps) {
    $g = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
    if (-not $g) { continue }
    $mb = [int]($g.WorkingSet64 / 1MB)
    if ($mb -gt $peak) { $peak = $mb; "$(Get-Date -Format HH:mm:ss) peak $mb MB pid $($p.ProcessId) guest=$($p.CommandLine -match 'enable-sandbox')" | Add-Content $out }
    if ($mb -gt $LimitMB -and $p.CommandLine -match '--type=renderer' -and $p.CommandLine -match 'enable-sandbox') {
      & taskkill.exe /PID $p.ProcessId /F | Out-Null
      "$(Get-Date -Format HH:mm:ss) STOPPED guest renderer $($p.ProcessId) at $mb MB" | Add-Content $out
    }
  }
  Start-Sleep -Milliseconds 700
}
"end $(Get-Date -Format HH:mm:ss) peak $peak MB" | Add-Content $out
