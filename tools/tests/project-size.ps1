# Lead, read only: size of a project folder by top-level part, the largest files, and the Playwright browser cache.
param([string]$Dir = "$env:USERPROFILE\Desktop\TestStudio")
function Size($p) { $s = (Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum; if ($s) { $s } else { 0 } }
"total: {0:N0} MB" -f ((Size $Dir) / 1MB)
Get-ChildItem -LiteralPath $Dir -Force | ForEach-Object {
  $s = if ($_.PSIsContainer) { Size $_.FullName } else { $_.Length }
  [pscustomobject]@{ MB = [math]::Round($s / 1MB, 1); Name = $_.Name }
} | Sort-Object MB -Descending | Select-Object -First 15 | ForEach-Object { '{0,9:N1} MB  {1}' -f $_.MB, $_.Name }
''
'largest files outside node_modules:'
Get-ChildItem -LiteralPath $Dir -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '\\node_modules\\|\\\.git\\' } | Sort-Object Length -Descending | Select-Object -First 15 | ForEach-Object { '{0,9:N1} MB  {1}' -f ($_.Length / 1MB), $_.FullName.Substring($Dir.Length) }
''
$pw = Join-Path $env:LOCALAPPDATA 'ms-playwright'
if (Test-Path $pw) {
  "Playwright browsers ($pw): {0:N0} MB" -f ((Size $pw) / 1MB)
  Get-ChildItem $pw -Directory | ForEach-Object { '  {0} {1}' -f $_.LastWriteTime.ToString('dd.MM HH:mm'), $_.Name }
} else { 'no Playwright browser cache' }
$npm = Join-Path $env:LOCALAPPDATA 'npm-cache'
if (Test-Path $npm) { $new = Get-ChildItem $npm -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt (Get-Date).Date.AddHours(20) }; "npm cache written since 20:00: {0} files, {1:N0} MB" -f $new.Count, (($new | Measure-Object Length -Sum).Sum / 1MB) }
