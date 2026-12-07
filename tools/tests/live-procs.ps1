# Lead, read only: zot processes (with CPU and memory) and the newest files in a project folder.
param([string]$Dir = "$env:USERPROFILE\Desktop\TestStudio")
Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(zot|node|npm|cmd)\.exe$' -and $_.CommandLine -notmatch 'zot-studio\\tools' } | ForEach-Object {
  $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  $cl = [string]$_.CommandLine
  '{0,6} parent {1,6} {2,-8} start {3} cpu {4,6:N0}s mem {5,5:N0} MB  {6}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, $_.CreationDate.ToString('HH:mm:ss'), $(if ($p) { $p.CPU } else { 0 }), $(if ($p) { $p.WorkingSet64 / 1MB } else { 0 }), $cl.Substring(0, [Math]::Min(120, $cl.Length))
}
''
"newest files in $Dir"
$all = Get-ChildItem -Path $Dir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '\\(node_modules|\.git|\.next|dist)\\' }
"files (without node_modules/.git): $($all.Count)"
$all | Sort-Object LastWriteTime -Descending | Select-Object -First 12 | ForEach-Object { '{0} {1,9:N0} {2}' -f $_.LastWriteTime.ToString('HH:mm:ss'), $_.Length, $_.FullName.Substring($Dir.Length) }
