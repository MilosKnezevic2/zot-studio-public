# Creates a "Zot Studio" shortcut on the Desktop that launches Electron directly.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\create-shortcut.ps1
$ErrorActionPreference = 'Stop'

$project  = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$electron = Join-Path $project 'node_modules\electron\dist\electron.exe'
$icon     = Join-Path $project 'build\icon.ico'
$desktop  = [Environment]::GetFolderPath('Desktop')
$lnkPath  = Join-Path $desktop 'Zot Studio.lnk'

if (-not (Test-Path $electron)) {
    Write-Warning "Electron not found: $electron. Run 'npm install' (or start.bat) first."
}
if (-not (Test-Path $icon)) {
    Write-Warning "Icon not found: $icon. Run 'node tools\make-icon.mjs'."
}
if (-not (Test-Path (Join-Path $project 'dist\index.html'))) {
    Write-Warning "dist\index.html does not exist. Run start.bat or 'npx vite build' once before using the shortcut."
}

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath       = $electron
$lnk.Arguments        = '"' + $project + '"'
$lnk.WorkingDirectory = $project
$lnk.IconLocation     = "$icon,0"
$lnk.Description      = 'Zot Studio - desktop app for the zot coding agent'
$lnk.WindowStyle      = 1
$lnk.Save()

Write-Host "Shortcut created: $lnkPath"
Write-Host "  Target : $electron"
Write-Host "  Args   : `"$project`""
Write-Host "  Icon   : $icon"
