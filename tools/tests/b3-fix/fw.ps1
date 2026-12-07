# Read-only: are there firewall rules for node.exe / electron.exe (so that listening on the LAN shows no prompt)?
$ErrorActionPreference = 'SilentlyContinue'
$apps = Get-NetFirewallApplicationFilter -PolicyStore ActiveStore | Where-Object { $_.Program -match 'node\.exe|electron\.exe' }
foreach ($a in $apps) {
  $r = $a | Get-NetFirewallRule
  "{0} | {1} | {2} | enabled={3} | {4}" -f $a.Program, $r.Direction, $r.Action, $r.Enabled, $r.Profile
}
"rules found: " + @($apps).Count
"node: " + (Get-Command node).Source
"profiles: " + ((Get-NetConnectionProfile | ForEach-Object { $_.NetworkCategory }) -join ',')
