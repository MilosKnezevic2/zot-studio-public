# Read-only: who started the running Studio, and which consoles / gh / zot processes are open right now.
$all = Get-CimInstance Win32_Process
$byId = @{}
foreach ($p in $all) { $byId[[int]$p.ProcessId] = $p }
function Show($p) {
  $c = [string]$p.CommandLine
  if ($c.Length -gt 200) { $c = $c.Substring(0, 200) }
  "{0} parent={1} started={2} {3} :: {4}" -f $p.ProcessId, $p.ParentProcessId, $p.CreationDate.ToString('HH:mm:ss'), $p.Name, $c
}
"--- chain above the running Studio"
$cur = $all | Where-Object { $_.Name -eq 'electron.exe' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
$n = 0
while ($cur -and $n -lt 8) { Show $cur; $cur = $byId[[int]$cur.ParentProcessId]; $n++ }
"--- consoles, gh, zot, Zot Studio"
$all | Where-Object { $_.Name -match '^(cmd|conhost|OpenConsole|WindowsTerminal|wt|gh|zot|Zot Studio|powershell|pwsh)\.exe$' } | Sort-Object CreationDate | ForEach-Object { Show $_ }
"--- count by name"
$all | Where-Object { $_.Name -match '^(cmd|conhost|OpenConsole|WindowsTerminal|gh|zot|Zot Studio|electron)\.exe$' } | Group-Object Name | ForEach-Object { "{0} x{1}" -f $_.Name, $_.Count }
