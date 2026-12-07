$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$paths = @('electron','src\app','src\store.js','tools\tests','docs')
foreach ($p in $paths) {
  Get-ChildItem -Path $p -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -notmatch '\\out\\' } |
    ForEach-Object {
      $lines = 0
      if ($_.Length -lt 2MB -and $_.Extension -match '\.(js|cjs|mjs|jsx|bat|ps1|md|json|css)$') { $lines = (Get-Content -LiteralPath $_.FullName | Measure-Object -Line).Lines }
      '{0,8} {1,6}  {2}' -f $_.Length, $lines, $_.FullName.Substring($root.Length + 1)
    }
}
'--- top level'
Get-ChildItem -Path $root -Force | ForEach-Object { $_.Name }
