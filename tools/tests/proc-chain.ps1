# Lead, read only: parent chain of a process id, with start time and command line.
param([int]$Id)
while ($Id -gt 0) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$Id"
  if (-not $p) { "pid $Id gone"; break }
  $c = if ($p.CommandLine) { ($p.CommandLine -replace '\s+', ' ') } else { '' }
  "{0} {1} started {2}`n    {3}" -f $p.ProcessId, $p.Name, $p.CreationDate, $c.Substring(0, [Math]::Min(220, $c.Length))
  $Id = $p.ParentProcessId
}
