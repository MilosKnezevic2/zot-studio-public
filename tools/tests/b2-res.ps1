param([string]$Name, [switch]$All, [int]$Cut = 1500)
# Prints FAIL / NOTE / SUMMARY lines (or everything with -All) of tools\tests\out\<name>.log
# Opens the log shared, so a run that is still writing can be looked at.
$f = Join-Path $PSScriptRoot ("out\" + $Name + ".log")
if (-not (Test-Path -LiteralPath $f)) { "no log yet: $f"; exit }
$fs = New-Object System.IO.FileStream($f, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
$sr = New-Object System.IO.StreamReader($fs)
$n = 0
$done = $false
while ($null -ne ($l = $sr.ReadLine())) {
  $n++
  if ($l -match '^SUMMARY') { $done = $true }
  if ($All -or $l -match 'FAIL|^NOTE|SUMMARY|watchdog|ERR |Uncaught|uncaught') {
    if ($l.Length -gt $Cut) { $l = $l.Substring(0, $Cut) + ' ...[cut]' }
    $l
  }
}
$sr.Close(); $fs.Close()
if ($done) { "($n lines, finished)" } else { "($n lines, STILL RUNNING or no summary)" }
