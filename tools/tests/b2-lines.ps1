param([string]$File, [int]$From = 1, [int]$To = 99999, [string]$Match = '')
$i = 0
foreach ($l in [System.IO.File]::ReadLines((Resolve-Path -LiteralPath $File))) {
  $i++
  if ($i -lt $From) { continue }
  if ($i -gt $To) { break }
  if ($Match -and ($l -notmatch $Match)) { continue }
  if ($l.Length -gt 600) { $l = $l.Substring(0, 600) + ' ...[cut]' }
  "{0}: {1}" -f $i, $l
}
