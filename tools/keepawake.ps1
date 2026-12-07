# Keeps Windows from going to sleep while the long test run is active. Changes no power settings:
# the request lives only as long as this process. Stops when tools\keepawake.on is deleted, or after 12 hours.
$flag = Join-Path $PSScriptRoot 'keepawake.on'
Add-Type -Namespace ZotStudio -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
$ES_CONTINUOUS = [uint32]2147483648
$ES_SYSTEM_REQUIRED = [uint32]1
$until = (Get-Date).AddHours(12)
while ((Test-Path $flag) -and ((Get-Date) -lt $until)) {
  [void][ZotStudio.Power]::SetThreadExecutionState($ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED)
  Start-Sleep -Seconds 30
}
[void][ZotStudio.Power]::SetThreadExecutionState($ES_CONTINUOUS)
Remove-Item $flag -ErrorAction SilentlyContinue
