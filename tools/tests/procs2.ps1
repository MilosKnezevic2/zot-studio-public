Get-CimInstance Win32_Process -Filter "Name='electron.exe' OR Name='Zot Studio.exe'" | ForEach-Object {
  $c = [string]$_.CommandLine
  if ($c.Length -gt 170) { $c = $c.Substring(0, 170) }
  "{0} parent={1} started={2} {3}" -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToString('HH:mm:ss'), $c
}
