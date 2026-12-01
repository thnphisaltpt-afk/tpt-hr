# Desktop icons for this program folder: "ระบบ HR TPT" (เปิดระบบ.bat), "ปิดระบบ HR TPT" (ปิดระบบ.bat),
# "อัปเดตระบบ HR". The Desktop may live in OneDrive, so its real path is asked from Windows.
$root = Split-Path -Parent $PSScriptRoot
$desk = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
# Icons of earlier versions that the new ones replace.
foreach ($old in @('ปิดระบบ HR.lnk')) { $p = Join-Path $desk $old; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }

$s = $sh.CreateShortcut((Join-Path $desk 'ระบบ HR TPT.lnk'))
$s.TargetPath = Join-Path $root 'เปิดระบบ.bat'; $s.Arguments = ''
$s.WorkingDirectory = $root; $s.WindowStyle = 7
$s.IconLocation = (Join-Path $root 'scripts\hr.ico') + ',0'; $s.Description = 'เปิดระบบ HR และเวลาเข้างาน'; $s.Save()

$s = $sh.CreateShortcut((Join-Path $desk 'ปิดระบบ HR TPT.lnk'))
$s.TargetPath = Join-Path $root 'ปิดระบบ.bat'; $s.Arguments = ''
$s.WorkingDirectory = $root; $s.WindowStyle = 7
$s.IconLocation = "$env:SystemRoot\System32\shell32.dll,27"; $s.Description = 'ปิดระบบ HR (ปิดฐานข้อมูลอย่างถูกวิธี)'; $s.Save()

$s = $sh.CreateShortcut((Join-Path $desk 'อัปเดตระบบ HR.lnk'))
$s.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$root\scripts\update-hr.ps1`""
$s.WorkingDirectory = $root; $s.IconLocation = "$env:SystemRoot\System32\shell32.dll,238"; $s.Description = 'อัปเดตระบบ HR เป็นรุ่นล่าสุด (ข้อมูลไม่หาย)'; $s.Save()
Write-Output "desktop icons created in $desk"
