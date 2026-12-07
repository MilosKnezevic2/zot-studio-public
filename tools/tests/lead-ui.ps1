# Lead: after the live-text, dev-server and usage changes. a1/a8/a9/a10 3x, unit store/zotcfg/zotcfg2/limits 3x,
# then the b1 runner 3x (chats, runs) and the b4 runner 3x (Settings), all against dist.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$out = Join-Path $root 'tools\tests\out'
$log = Join-Path $out 'lead-ui.log'
Set-Content -Path $log -Value ''
function Say($m) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
for ($r = 1; $r -le 3; $r++) {
  foreach ($u in 'store', 'zotcfg', 'zotcfg2', 'limits', 'devserver') {
    $f = Join-Path $out "lead-unit-$u.log"
    & node "tools\tests\unit\$u.test.mjs" *> $f
    $s = Select-String -Path $f -Pattern 'SUMMARY' | Select-Object -Last 1
    Say ("unit {0} r{1}: {2}" -f $u, $r, $(if ($s) { $s.Line.Trim() } else { 'NO SUMMARY' }))
  }
  foreach ($n in 'a1-core', 'a8-modal', 'a9-live', 'a10-usage') {
    $f = Join-Path $out "$n.log"
    if (Test-Path $f) { Remove-Item $f -Force }
    & cmd /c tools\tests\app-bg.bat $n
    $t0 = Get-Date
    do { Start-Sleep -Seconds 2; $txt = if (Test-Path $f) { Get-Content $f -Raw } else { '' } } while (($txt -notmatch '\[shot\] saved|watchdog') -and ((Get-Date) - $t0).TotalSeconds -lt 240)
    $fails = ([regex]::Matches($txt, '(?m)^(\[shot-js\] )?FAIL [^\r\n]*') | ForEach-Object { $_.Value }) -join ' || '
    $s = ([regex]::Matches($txt, 'SUMMARY [^\r\n]*') | ForEach-Object { $_.Value }) -join ' | '
    if (-not $s) { $p = ([regex]::Matches($txt, '(?m)PASS ')).Count; $s = "PASS lines $p" }
    Say ("{0} r{1}: {2} {3}" -f $n, $r, $s, $fails)
  }
}
Say '===== b1 runner'
& powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-final.ps1
Get-Content (Join-Path $out 'b1-final.log') | ForEach-Object { Say "  $_" }
Say '===== b4 runner'
& powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b4-final.ps1
Get-Content (Join-Path $out 'b4-final.log') | ForEach-Object { Say "  $_" }
$c = & powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\consoles.ps1
Say ("consoles: {0}" -f ($c | Select-Object -First 1))
Say '===== done'
