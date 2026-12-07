# Read-only: lists a test profile below %TEMP%\zot-studio-test (2 levels, sizes). Usage: b4-ls.ps1 <profile folder name>
param([string]$name)
$root = Join-Path $env:TEMP "zot-studio-test\$name"
if (-not $root.StartsWith((Join-Path $env:TEMP 'zot-studio-test'))) { 'refused'; exit 1 }
Get-ChildItem -LiteralPath $root -Force | ForEach-Object {
  if ($_.PSIsContainer) {
    $n = (Get-ChildItem -LiteralPath $_.FullName -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum)
    "{0,-40} DIR  files={1} bytes={2}" -f $_.Name, $n.Count, $n.Sum
  } else { "{0,-40} {1}" -f $_.Name, $_.Length }
}
