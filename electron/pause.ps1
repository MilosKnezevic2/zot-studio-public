# Zot Studio: pauses or resumes a process and everything it started (Windows).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File pause.ps1 -Id <pid> -Mode suspend|resume
# Uses NtSuspendProcess / NtResumeProcess from ntdll: every thread of each process stops where it is and later goes on
# from exactly there. Nothing is killed and nothing is lost. Prints "ok <count>" or "error <text>".
param([Parameter(Mandatory = $true)][int]$Id, [Parameter(Mandatory = $true)][ValidateSet('suspend', 'resume')][string]$Mode)
$ErrorActionPreference = 'Stop'
try {
  Add-Type -Namespace ZotStudio -Name Nt -MemberDefinition @'
[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(System.IntPtr h);
[DllImport("ntdll.dll")] public static extern int NtResumeProcess(System.IntPtr h);
[DllImport("kernel32.dll", SetLastError = true)] public static extern System.IntPtr OpenProcess(int access, bool inherit, int pid);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(System.IntPtr h);
'@
  # The whole tree: parents first when pausing (no new children are started meanwhile), children first when resuming.
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, CreationDate
  $root = $all | Where-Object { $_.ProcessId -eq $Id }
  if (-not $root) { 'error the process is gone'; exit 0 }
  $tree = New-Object System.Collections.Generic.List[int]
  $tree.Add($Id)
  for ($i = 0; $i -lt $tree.Count; $i++) {
    $p = $all | Where-Object { $_.ProcessId -eq $tree[$i] }
    foreach ($c in ($all | Where-Object { $_.ParentProcessId -eq $tree[$i] -and $_.ProcessId -ne $tree[$i] })) {
      # A reused pid that is older than its "parent" is not a child.
      if ($p -and $c.CreationDate -ge $p.CreationDate -and -not $tree.Contains([int]$c.ProcessId)) { $tree.Add([int]$c.ProcessId) }
    }
  }
  $order = if ($Mode -eq 'suspend') { $tree } else { $r = $tree.ToArray(); [array]::Reverse($r); $r }
  $n = 0
  foreach ($pid2 in $order) {
    $h = [ZotStudio.Nt]::OpenProcess(0x0800, $false, $pid2) # PROCESS_SUSPEND_RESUME
    if ($h -eq [System.IntPtr]::Zero) { continue }
    try {
      $rc = if ($Mode -eq 'suspend') { [ZotStudio.Nt]::NtSuspendProcess($h) } else { [ZotStudio.Nt]::NtResumeProcess($h) }
      if ($rc -eq 0) { $n++ }
    } finally { [void][ZotStudio.Nt]::CloseHandle($h) }
  }
  "ok $n"
} catch { 'error ' + $_.Exception.Message }
