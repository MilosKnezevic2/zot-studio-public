# Lead: screenshot of the running Zot Studio window (read only, nothing is clicked or changed).
# Usage: winshot.ps1 [outfile]   Default: tools\tests\out\live-<time>.png
param([string]$Out = '')
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class ZsWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][ZsWin]::SetProcessDPIAware()
$p = Get-Process -Name 'Zot Studio' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { 'no Zot Studio window found'; exit 1 }
$r = New-Object ZsWin+RECT
[void][ZsWin]::GetWindowRect($p.MainWindowHandle, [ref]$r)
$w = $r.R - $r.L; $h = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$dc = $g.GetHdc()
# 2 = PW_RENDERFULLCONTENT: also works for a window behind others (Chromium content)
[void][ZsWin]::PrintWindow($p.MainWindowHandle, $dc, 2)
$g.ReleaseHdc($dc); $g.Dispose()
if (-not $Out) { $Out = Join-Path $PSScriptRoot ('out\live-' + (Get-Date -Format 'HHmmss') + '.png') }
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
"pid $($p.Id) window ${w}x${h} title '$($p.MainWindowTitle)' -> $Out"
