# b1 group G: kill the app tree in the middle of an answer and start it again on the same profile.
# Runs detached (b1-kill.bat starts it); everything it does is written to tools\tests\out\b1-kill.log.
# Only the processes of the profile app-b1-kill are touched (found by --b1-profile=app-b1-kill on the command line).
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$log = Join-Path $root 'tools\tests\out\b1-kill.log'
function Say($m) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
Set-Content -Path $log -Value ''
$first = Join-Path $root 'tools\tests\out\b1-kill-a.log'
& cmd /c tools\tests\b1-bg.bat b1-kill-a - b1-kill
Say 'part A started'
$ready = $false
for ($i = 0; $i -lt 90; $i++) {
  Start-Sleep -Seconds 1
  if ((Test-Path $first) -and ((Get-Content $first -Raw -ErrorAction SilentlyContinue) -match 'B1-READY-TO-KILL zot pid ([\d ]+)')) { $ready = $true; $zotPids = @($Matches[1].Trim() -split ' ' | ForEach-Object { [int]$_ }); break }
}
if (-not $ready) { Say 'FAIL part A never got ready'; exit 1 }
Say "ready, zot pids $($zotPids -join ',')"
$out = & powershell -NoProfile -ExecutionPolicy Bypass -File tools\tests\b1-procs.ps1 -Needle b1-kill -Kill
$out | ForEach-Object { Say $_ }
Start-Sleep -Seconds 3
$left = @(Get-CimInstance Win32_Process | Where-Object { $zotPids -contains $_.ProcessId -and $_.CommandLine -match 'fake-zot' })
if ($left.Count) { Say "NOTE $($left.Count) stand-in zot outlived the kill of the app tree; the next start must stop it" } else { Say 'the stand-in zot runs died with the app tree' }
$sess = Join-Path $env:TEMP 'zot-studio-test\app-b1-kill\zot-home\sessions'
$bad = 0; Get-ChildItem $sess -Recurse -Filter *.jsonl | ForEach-Object { Get-Content $_.FullName -Encoding UTF8 | Where-Object { $_ } | ForEach-Object { try { $null = $_ | ConvertFrom-Json } catch { $bad++ } } }
Say "session lines that are not complete JSON right after the kill: $bad (a half-written last line is possible and must be tolerated)"
$st = Join-Path $env:TEMP 'zot-studio-test\app-b1-kill\studio-state.json'
try { $null = Get-Content $st -Raw | ConvertFrom-Json; Say 'PASS studio-state.json is valid JSON right after the kill' } catch { Say "FAIL studio-state.json is not valid after the kill: $($_.Exception.Message)" }
& cmd /c tools\tests\b1-bg.bat b1-kill-b keep b1-kill
Say 'part B started'
for ($i = 0; $i -lt 50; $i++) {
  Start-Sleep -Seconds 1
  $b = Join-Path $root 'tools\tests\out\b1-kill-b.log'
  if ((Test-Path $b) -and ((Get-Content $b -Raw -ErrorAction SilentlyContinue) -match 'SUMMARY')) { break }
}
Start-Sleep -Seconds 4
$still = @(Get-CimInstance Win32_Process | Where-Object { $zotPids -contains $_.ProcessId -and $_.CommandLine -match 'fake-zot' })
if ($still.Count) { Say "FAIL the stand-in zot $($still.ProcessId -join ',') from before the kill is still running after the next start" } else { Say 'PASS no stand-in zot from before the kill is left running' }
Say 'done'
