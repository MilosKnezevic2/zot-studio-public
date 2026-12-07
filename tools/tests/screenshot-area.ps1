# Lead, read only: what is really on screen inside the Zot Studio window rectangle (CopyFromScreen),
# plus the title of the window in front. Usage: screenshot-area.ps1 outfile
param([string]$Out)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class ZsW3 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
}
'@
[void][ZsW3]::SetProcessDPIAware()
$p = Get-Process -Name 'Zot Studio' | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
$r = New-Object ZsW3+RECT
[void][ZsW3]::GetWindowRect($p.MainWindowHandle, [ref]$r)
$sb = New-Object System.Text.StringBuilder 256
[void][ZsW3]::GetWindowText([ZsW3]::GetForegroundWindow(), $sb, 256)
$w = $r.R - $r.L; $h = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.L, $r.T, 0, 0, (New-Object System.Drawing.Size $w, $h))
$g.Dispose(); $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
"window at $($r.L),$($r.T) ${w}x${h}; in front: '$($sb.ToString())'"
