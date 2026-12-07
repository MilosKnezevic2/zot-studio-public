# Read-only: is Zot Studio installed on this computer, and what does the real profile look like right now?
$keys = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
$hit = Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'Zot Studio' }
"installed entries: {0}" -f @($hit).Count
foreach ($h in $hit) { "  {0} {1} at {2}" -f $h.DisplayName, $h.DisplayVersion, $h.InstallLocation }
foreach ($p in @("$env:LOCALAPPDATA\Programs\zot-studio", "$env:LOCALAPPDATA\Programs\Zot Studio", "$env:USERPROFILE\Desktop\Zot Studio.lnk", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Zot Studio.lnk")) { "{0} exists={1}" -f $p, (Test-Path $p) }
$state = "$env:APPDATA\Zot Studio\studio-state.json"
if (Test-Path $state) { $f = Get-Item $state; "real state: {0} bytes, changed {1}, sha256 {2}" -f $f.Length, $f.LastWriteTime.ToString('HH:mm:ss'), (Get-FileHash $state -Algorithm SHA256).Hash.Substring(0, 16) } else { "real state: none" }
$sess = "$env:LOCALAPPDATA\zot\sessions"
if (Test-Path $sess) { "real zot sessions: {0} files" -f @(Get-ChildItem $sess -Recurse -Filter *.jsonl).Count }
foreach ($f in @("$env:LOCALAPPDATA\zot\auth.json", "$env:LOCALAPPDATA\zot\config.json", "$env:LOCALAPPDATA\zot\mcp.json", "$env:USERPROFILE\.gitconfig")) { if (Test-Path $f) { "{0}: {1} bytes, sha256 {2}" -f (Split-Path $f -Leaf), (Get-Item $f).Length, (Get-FileHash $f -Algorithm SHA256).Hash.Substring(0, 16) } else { "{0}: none" -f (Split-Path $f -Leaf) } }
"electron/studio processes: {0}" -f @(Get-Process -Name electron, 'Zot Studio' -ErrorAction SilentlyContinue).Count
