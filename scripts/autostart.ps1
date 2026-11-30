# Start the HR system quietly 30 seconds after this Windows user logs on, and run a backup every day at 12:00 and
# 17:30 (a run missed while the PC was off happens at the next start). -Disable removes both.
param([switch]$Disable)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
foreach ($n in @('TPT HR AutoStart', 'TPT HR Backup')) { if (Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $n -Confirm:$false } }
if ($Disable) { Write-Output 'auto-start: off'; exit 0 }
$user = "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
$start = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\scripts\start-hr.ps1`" -Quiet" -WorkingDirectory $root
$t = New-ScheduledTaskTrigger -AtLogOn -User $user; $t.Delay = 'PT30S'
Register-ScheduledTask -TaskName 'TPT HR AutoStart' -Action $start -Trigger $t -Settings $settings -Principal $principal -Force | Out-Null
$backup = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\scripts\backup-hr.ps1`"" -WorkingDirectory $root
Register-ScheduledTask -TaskName 'TPT HR Backup' -Action $backup -Trigger @((New-ScheduledTaskTrigger -Daily -At 12:00), (New-ScheduledTaskTrigger -Daily -At 17:30)) -Settings $settings -Principal $principal -Force | Out-Null
Write-Host 'ตั้งให้เปิดระบบ HR อัตโนมัติและสำรองข้อมูลวันละ 2 ครั้งแล้ว' -ForegroundColor Green
