param([string]$Bat)
# Starts a .bat fully detached so a long job never blocks the caller.
Start-Process -FilePath $env:ComSpec -ArgumentList '/c', $Bat -WindowStyle Hidden
Write-Output "started $Bat"
