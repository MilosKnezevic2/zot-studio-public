# Lead, read only: which processes listen on the usual dev ports, with their command lines.
$ports = 3000, 3001, 4321, 5173, 8080
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort } | ForEach-Object {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"
  $parent = if ($p) { Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" } else { $null }
  [pscustomobject]@{
    Port = $_.LocalPort; Addr = $_.LocalAddress; Pid = $_.OwningProcess
    Started = if ($p) { $p.CreationDate } else { '' }
    Cmd = if ($p) { ($p.CommandLine -replace '\s+', ' ').Substring(0, [Math]::Min(160, $p.CommandLine.Length)) } else { '' }
    Parent = if ($parent) { "$($parent.ProcessId) $($parent.Name)" } else { '' }
  }
} | Format-List
