# Lead: the final verification. One build of the final code, copied into every folder a test runner expects,
# then every unit suite and every tester's final runner, one after another (never two runners at once).
# Detached; progress in tools\tests\out\final-all.log. Touches only the repo build folders and %TEMP%\zot-studio-test.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$out = Join-Path $root 'tools\tests\out'
$log = Join-Path $out 'final-all.log'
Set-Content -Path $log -Value ''
function Say($m) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }

Say 'build'
& cmd /c npx vite build --outDir .tmp-final *> (Join-Path $out 'final-build.log')
if (-not (Test-Path '.tmp-final\index.html')) { Say 'BUILD FAILED'; exit 1 }
foreach ($d in '.tmp-lead', '.tmp-b1', '.tmp-b2', '.tmp-b3', '.tmp-b4', '.tmp-b5', 'dist') {
  if (Test-Path $d) { Remove-Item -Recurse -Force $d }
  Copy-Item -Recurse '.tmp-final' $d
}
Say 'build copied to .tmp-lead .tmp-b1 .tmp-b2 .tmp-b3 .tmp-b4 .tmp-b5 dist'

function Unit($name, $file) {
  $f = Join-Path $out "final-unit-$name.log"
  & node $file *> $f
  $s = Select-String -Path $f -Pattern 'SUMMARY' | Select-Object -Last 1
  Say ("unit {0}: {1}" -f $name, $(if ($s) { $s.Line.Trim() } else { 'NO SUMMARY' }))
}
for ($r = 1; $r -le 3; $r++) {
  Say "===== unit round $r"
  foreach ($u in 'git', 'git2', 'devserver', 'zotcfg', 'zotcfg2', 'store', 'b3-devserver', 'b3-seo', 'b5-state', 'b5-main', 'b5-lock', 'b5-drafts') {
    Unit "$u-r$r" "tools\tests\unit\$u.test.mjs"
  }
  $c = & powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\consoles.ps1
  Say ("consoles: {0}" -f ($c | Select-Object -First 1))
}

Say '===== app tests a1-a8'
for ($r = 1; $r -le 3; $r++) {
  foreach ($t in @(@('a1-core', '-', '-', '-'), @('a2-nozot', 'nozot', '-', '-'), @('a4-preview', '-', '-', 'site'), @('a7-main', '-', 'tools\tests\a7-lab.js', 'site'), @('a8-modal', '-', '-', '-'), @('a3-monkey', '-', '-', '-'))) {
    $n = $t[0]
    Set-Content -Path "tools\tests\$n.env.bat" -Value 'set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-final'
    & cmd /c tools\tests\app-bg.bat $t[0] $t[1] $t[2] $t[3]
    $f = Join-Path $out "$n.log"
    $t0 = Get-Date
    do { Start-Sleep -Seconds 3; $txt = if (Test-Path $f) { Get-Content $f -Raw } else { '' } } while (($txt -notmatch '\[shot\] saved|watchdog') -and ((Get-Date) - $t0).TotalSeconds -lt 300)
    $s = ([regex]::Matches($txt, 'SUMMARY [^\r\n]*') | ForEach-Object { $_.Value }) -join ' | '
    Say ("{0} r{1}: {2}" -f $n, $r, $(if ($s) { $s } else { 'NO SUMMARY' }))
    Copy-Item $f (Join-Path $out "final-$n-r$r.log") -Force
    # the env file only belongs to this run: left behind, it points later runs at a deleted build folder
    Remove-Item "tools\tests\$n.env.bat" -Force -ErrorAction SilentlyContinue
  }
}

Say '===== b1 final runner'
& powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-final.ps1
Get-Content (Join-Path $out 'b1-final.log') | ForEach-Object { Say "  $_" }

Say '===== b2 final runner'
if (Test-Path (Join-Path $out 'b2-final.log')) { Remove-Item (Join-Path $out 'b2-final.log') }
& node tools\tests\b2-final.mjs
Get-Content (Join-Path $out 'b2-final.log') | ForEach-Object { Say "  $_" }

Say '===== b4 final runner'
& powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b4-final.ps1
Get-Content (Join-Path $out 'b4-final.log') | ForEach-Object { Say "  $_" }

Say '===== b5 final runner'
& node tools\tests\b5-final.mjs *> (Join-Path $out 'final-b5.log')
Get-Content (Join-Path $out 'final-b5.log') | Where-Object { $_ -match '==|\|' } | ForEach-Object { Say "  $_" }

Say '===== b3 final runner'
# b3's runner is run in this process (not through final.bat, which detaches) so this script waits for it.
$b3 = Join-Path $out 'b3-final.txt'
if (Test-Path $b3) { Remove-Item $b3 }
& powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b3-fix\final.ps1 -Rounds 3 *> (Join-Path $out 'b3-final-runner.log')
Get-Content $b3 | ForEach-Object { Say "  $_" }

Say '===== done'
