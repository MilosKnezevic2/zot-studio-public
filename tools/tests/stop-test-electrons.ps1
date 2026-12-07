# Lead: stops only test copies of Electron started from this repo (node_modules\electron). The installed Zot Studio
# (AppData\Local\Programs) and anything else are never touched. Prints what it stopped.
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$exe = Join-Path $repo 'node_modules\electron\dist\electron.exe'
$n = 0
Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $exe) } | ForEach-Object {
  "stopping test electron $($_.ProcessId)"
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  $n++
}
"stopped $n"
