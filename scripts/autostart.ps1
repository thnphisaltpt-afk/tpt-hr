# Starts the HR system by itself, for this Windows user (no administrator rights needed):
#   "TPT HR AutoStart"  30 seconds after logging on
#   "TPT HR KeepAlive"  every 5 minutes and when the PC is unlocked: starts again whatever has stopped,
#                       unless someone closed the system with the "ปิดระบบ" icon (hr-runtime\stopped.flag)
#   "TPT HR Backup"     a backup at 12:00 and 17:30 (a run missed while the PC was off happens at the next start)
# All run scripts\autostart.vbs (minimised, never takes the focus). -Disable removes them.
# If Task Scheduler refuses, a shortcut in the user's Startup folder does the logon start instead.
param([switch]$Disable)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $PSScriptRoot 'autostart.vbs'
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'ระบบ HR TPT (เปิดอัตโนมัติ).lnk'
$names = @('TPT HR AutoStart', 'TPT HR KeepAlive', 'TPT HR Backup')

foreach ($n in $names) { if (Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $n -Confirm:$false } }
if (Test-Path -LiteralPath $startupLnk) { Remove-Item -LiteralPath $startupLnk -Force }
if ($Disable) { Write-Host 'ปิดการเปิดระบบอัตโนมัติแล้ว' -ForegroundColor Yellow; exit 0 }

try {
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)

    $logon = New-ScheduledTaskTrigger -AtLogOn -User $user
    $logon.Delay = 'PT30S'
    Register-ScheduledTask -TaskName 'TPT HR AutoStart' -Principal $principal -Settings $settings -Trigger $logon `
        -Action (New-ScheduledTaskAction -Execute $wscript -Argument "`"$vbs`"" -WorkingDirectory $root) -Force | Out-Null

    $every5 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
    $cls = Get-CimClass -ClassName MSFT_TaskSessionStateChangeTrigger -Namespace Root/Microsoft/Windows/TaskScheduler
    $unlock = New-CimInstance -CimClass $cls -ClientOnly
    $unlock.StateChange = 8   # session unlock
    $unlock.UserId = $user
    $unlock.Enabled = $true
    Register-ScheduledTask -TaskName 'TPT HR KeepAlive' -Principal $principal -Settings $settings -Trigger @($every5, $unlock) `
        -Action (New-ScheduledTaskAction -Execute $wscript -Argument "`"$vbs`" /keepalive" -WorkingDirectory $root) -Force | Out-Null

    $backup = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\scripts\backup-hr.ps1`"" -WorkingDirectory $root
    Register-ScheduledTask -TaskName 'TPT HR Backup' -Principal $principal -Settings $settings -Action $backup `
        -Trigger @((New-ScheduledTaskTrigger -Daily -At 12:00), (New-ScheduledTaskTrigger -Daily -At 17:30)) -Force | Out-Null
    Write-Host 'ตั้งให้ระบบ HR เปิดเองหลังเข้าเครื่อง เปิดกลับมาเองถ้าดับ (ตรวจทุก 5 นาที) และสำรองข้อมูลวันละ 2 ครั้งแล้ว' -ForegroundColor Green
} catch {
    # Fallback: at least start at logon, from the Startup folder.
    $sh = New-Object -ComObject WScript.Shell
    $s = $sh.CreateShortcut($startupLnk)
    $s.TargetPath = $wscript; $s.Arguments = "`"$vbs`""; $s.WorkingDirectory = $root; $s.WindowStyle = 7; $s.Save()
    Write-Host "ตั้ง Task Scheduler ไม่ได้ ($($_.Exception.Message)) — ใช้ไอคอนในโฟลเดอร์ Startup แทน (เปิดเองหลังเข้าเครื่อง แต่ไม่มีการเปิดกลับเองเมื่อดับ)" -ForegroundColor Yellow
}
