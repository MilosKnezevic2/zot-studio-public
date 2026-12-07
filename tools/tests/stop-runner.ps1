# Lead: stops a background test runner started through tools\bg.ps1 (cmd.exe running the given .bat), then the test
# Electrons. Usage: stop-runner.ps1 -Name round-3x.bat
# Only a cmd.exe whose command line RUNS that .bat (cmd /c ...\<name>) counts; this script and the shell that started it
# (their command lines only mention the name after -Name) are never touched.
param([string]$Name = 'round-3x.bat')
$me = $PID
$chain = @{}
$p = Get-CimInstance Win32_Process -Filter "ProcessId=$me"
while ($p) { $chain[[int]$p.ProcessId] = $true; $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" }
Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object {
  $_.CommandLine -and -not $chain.ContainsKey([int]$_.ProcessId) -and $_.CommandLine -notmatch '-Name' -and $_.CommandLine -match ('\\' + [regex]::Escape($Name))
} | ForEach-Object {
  "stopping runner $($_.ProcessId)"
  & taskkill /PID $_.ProcessId /T /F | Out-Null
}
& (Join-Path $PSScriptRoot 'stop-test-electrons.ps1')
