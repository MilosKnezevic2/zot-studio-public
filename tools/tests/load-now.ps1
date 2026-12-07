# Lead, read only: CPU load and the busiest processes right now, plus how many git.exe are running.
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
"cpu load $cpu %"
$a = Get-Process | Select-Object Id, ProcessName, CPU
Start-Sleep -Seconds 3
$b = Get-Process | Select-Object Id, ProcessName, CPU
$d = foreach ($x in $b) { $y = $a | Where-Object { $_.Id -eq $x.Id }; if ($y -and $x.CPU -ne $null -and $y.CPU -ne $null) { [pscustomobject]@{ Id = $x.Id; Name = $x.ProcessName; Sec = [math]::Round($x.CPU - $y.CPU, 2) } } }
$d | Sort-Object Sec -Descending | Select-Object -First 8 | Format-Table -AutoSize
"git.exe running: " + (Get-Process git -ErrorAction SilentlyContinue | Measure-Object).Count
"node.exe running: " + (Get-Process node -ErrorAction SilentlyContinue | Measure-Object).Count
