# Desktop icons: "ระบบ HR TPT" (start + open) and "ปิดระบบ HR" (stop), for this program folder.
$root = Split-Path -Parent $PSScriptRoot
$desk = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$s = $sh.CreateShortcut((Join-Path $desk 'ระบบ HR TPT.lnk'))
$s.TargetPath = $ps; $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\start-hr.ps1`""
$s.WorkingDirectory = $root; $s.IconLocation = (Join-Path $root 'scripts\hr.ico') + ',0'; $s.Description = 'เปิดระบบ HR และเวลาเข้างาน'; $s.Save()
$s = $sh.CreateShortcut((Join-Path $desk 'ปิดระบบ HR.lnk'))
$s.TargetPath = $ps; $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\stop-hr.ps1`""
$s.WorkingDirectory = $root; $s.IconLocation = "$env:SystemRoot\System32\shell32.dll,27"; $s.Description = 'ปิดระบบ HR'; $s.Save()
$s = $sh.CreateShortcut((Join-Path $desk 'อัปเดตระบบ HR.lnk'))
$s.TargetPath = $ps; $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\update-hr.ps1`""
$s.WorkingDirectory = $root; $s.IconLocation = "$env:SystemRoot\System32\shell32.dll,238"; $s.Description = 'อัปเดตระบบ HR เป็นรุ่นล่าสุด (ข้อมูลไม่หาย)'; $s.Save()
Write-Output "desktop icons created in $desk"
