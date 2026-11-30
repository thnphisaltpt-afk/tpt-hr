# Creates the desktop icons "EquipManage" (start) and "ปิดระบบ EquipManage" (stop) for this program folder.
$root = Split-Path -Parent $PSScriptRoot
$desk = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut((Join-Path $desk 'EquipManage.lnk'))
$s.TargetPath = Join-Path $root 'เปิดระบบ.bat'; $s.WorkingDirectory = $root; $s.WindowStyle = 7
$s.IconLocation = (Join-Path $root 'scripts\equipmanage.ico') + ',0'; $s.Description = 'เปิดระบบ EquipManage'; $s.Save()
$s = $sh.CreateShortcut((Join-Path $desk 'ปิดระบบ EquipManage.lnk'))
$s.TargetPath = Join-Path $root 'ปิดระบบ.bat'; $s.WorkingDirectory = $root; $s.WindowStyle = 7
$s.IconLocation = "$env:SystemRoot\System32\shell32.dll,27"; $s.Description = 'ปิดระบบ EquipManage'; $s.Save()
Write-Output "desktop icons created in $desk"