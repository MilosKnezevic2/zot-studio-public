# Lead: lists running electron.exe / Zot Studio.exe processes with start time and the start of their command line.
Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(electron|Zot Studio)\.exe$' } | ForEach-Object {
  $cl = [string]$_.CommandLine
  $kind = if ($cl -match '--type=([\w-]+)') { $Matches[1] } else { 'main' }
  '{0,6} {1} {2,-10} {3}' -f $_.ProcessId, $_.CreationDate.ToString('dd.MM HH:mm'), $kind, $cl.Substring(0, [Math]::Min(110, $cl.Length))
}
