# Lead: N screenshots of the Zot Studio window, a few seconds apart (read only).
param([int]$Count = 6, [int]$Every = 7)
for ($i = 1; $i -le $Count; $i++) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'winshot.ps1') (Join-Path $PSScriptRoot "out\live-s$i.png") | Out-Null
  if ($i -lt $Count) { Start-Sleep -Seconds $Every }
}
'done'
