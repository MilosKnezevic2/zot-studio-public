param([string]$Script)
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $Script -WindowStyle Hidden
