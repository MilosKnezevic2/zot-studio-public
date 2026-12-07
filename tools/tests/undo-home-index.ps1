# Lead: moves the index.html that the a10 test wrongly created in the home folder to the Recycle Bin,
# but only if it is exactly the test's own content (never anything else).
$f = Join-Path $env:USERPROFILE 'index.html'
if (-not (Test-Path $f)) { 'not there'; exit 0 }
$t = Get-Content -LiteralPath $f -Raw
if ($t -ne "<!doctype html><title>Made by zot</title><h1>Made by zot</h1>`n") { 'content differs, left alone'; exit 1 }
Add-Type -AssemblyName Microsoft.VisualBasic
[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin')
"moved to the Recycle Bin: $f, still there: $(Test-Path $f)"
