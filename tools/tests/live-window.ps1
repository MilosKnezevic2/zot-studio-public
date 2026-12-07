# Lead, read only: state of the Zot Studio window and its processes (minimized? responding? CPU moving?).
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class ZsW2 {
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr h);
}
'@
$main = Get-Process -Name 'Zot Studio' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $main) { 'no window'; exit 1 }
$h = $main.MainWindowHandle
"main pid $($main.Id) minimized=$([ZsW2]::IsIconic($h)) visible=$([ZsW2]::IsWindowVisible($h)) foreground=$([ZsW2]::GetForegroundWindow() -eq $h) hung=$([ZsW2]::IsHungAppWindow($h)) responding=$($main.Responding)"
$a = @{}; Get-Process -Name 'Zot Studio' | ForEach-Object { $a[$_.Id] = $_.CPU }
Start-Sleep -Seconds 5
Get-CimInstance Win32_Process -Filter "Name='Zot Studio.exe'" | ForEach-Object {
  $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  $kind = if ($_.CommandLine -match '--type=([\w-]+)') { $Matches[1] } else { 'main' }
  '{0,6} {1,-12} cpu +{2,5:N2}s in 5s  mem {3,5:N0} MB' -f $_.ProcessId, $kind, ($p.CPU - $a[$_.ProcessId]), ($p.WorkingSet64 / 1MB)
}
