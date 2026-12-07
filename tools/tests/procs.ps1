param([switch]$Kill)
# Lists (or stops) only the Electron processes that belong to automated test runs.
# Test renderers carry the test profile path; their parent is the test's main process. A person's own window is never touched.
$all = Get-CimInstance Win32_Process -Filter "Name='electron.exe'"
$kids = $all | Where-Object { $_.CommandLine -match 'zot-studio-test' }
$mainIds = $kids | ForEach-Object { $_.ParentProcessId } | Sort-Object -Unique
$mains = $all | Where-Object { $mainIds -contains $_.ProcessId }
foreach ($p in $mains) {
  $k = $kids | Where-Object { $_.ParentProcessId -eq $p.ProcessId } | Select-Object -First 1
  $prof = if ($k.CommandLine -match 'zot-studio-test[\\/]+([\w-]+)') { $Matches[1] } else { '?' }
  Write-Output ("test run pid={0} profile={1} started={2}" -f $p.ProcessId, $prof, $p.CreationDate.ToString('HH:mm:ss'))
}
if (-not $mains) { Write-Output 'no test runs alive' }
if ($Kill) {
  foreach ($p in $mains) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  foreach ($p in $kids) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  Write-Output ("stopped {0} test runs" -f @($mains).Count)
}
