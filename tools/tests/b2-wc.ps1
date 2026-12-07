param([string[]]$Files)
foreach ($f in $Files) { $c = (Get-Content -LiteralPath $f | Measure-Object -Line).Lines; $b = (Get-Item -LiteralPath $f).Length; "$c lines $b bytes $f" }
