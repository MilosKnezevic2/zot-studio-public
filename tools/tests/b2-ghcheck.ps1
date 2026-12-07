# Read-only: did any b2 app run before the scripted gh was put on PATH call gh? Looks at the audit logs of the b2
# profiles and at the app logs for gh calls, and lists any running gh.exe processes.
$root = Join-Path $env:TEMP 'zot-studio-test'
foreach ($a in Get-ChildItem $root -Directory -Filter 'app-b2-*') {
  $f = Join-Path $a.FullName 'audit.log'
  $n = 0
  if (Test-Path $f) { $n = (Select-String -Path $f -Pattern '"action":"gh:' -SimpleMatch:$false | Measure-Object).Count }
  "{0}: gh actions in audit.log = {1}" -f $a.Name, $n
}
$out = Join-Path $PSScriptRoot 'out'
foreach ($l in Get-ChildItem $out -Filter 'b2-*.log') {
  $hits = Select-String -Path $l.FullName -Pattern 'gh:(status|prs|repos|createPr|mergePr|createRepo|connectRepo|login)|GitHub CLI|gh auth' | Measure-Object
  if ($hits.Count) { "{0}: {1} gh-related lines" -f $l.Name, $hits.Count }
}
$p = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'gh.exe' }
"gh.exe processes running now: {0}" -f @($p).Count
foreach ($x in $p) { "  {0} {1}" -f $x.ProcessId, $x.ExecutablePath }
