# Turns EquipManage auto-start on (default) or off (-Disable) for the Windows user running this script.
# On: a Task Scheduler task runs scripts\autostart.vbs 30 s after this user logs on (network and drives ready first),
# which starts the database and web quietly if they are not already running. Falls back to a Startup-folder
# shortcut where creating tasks is not allowed. Off: removes both.
param([switch]$Disable)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$taskName = 'EquipManage AutoStart'
# Keep-alive: every 5 minutes and when this user unlocks Windows (also after waking from sleep), start the system
# again if it is down. A deliberate stop with the stop shortcut is left alone (start script, /keepalive mode).
$keepName = 'EquipManage KeepAlive'
# Automatic backup: every day at 12:00 and 17:30; a run missed while the computer was off happens at the next start.
$backupName = 'EquipManage Backup'
$backupVbs = Join-Path $PSScriptRoot 'backup.vbs'
$vbs = Join-Path $PSScriptRoot 'autostart.vbs'
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'EquipManage AutoStart.lnk'

function Remove-AutoStart {
  if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
  if (Get-ScheduledTask -TaskName $keepName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $keepName -Confirm:$false }
  if (Get-ScheduledTask -TaskName $backupName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $backupName -Confirm:$false }
  if (Test-Path $startup) { Remove-Item $startup -Force }
}

if ($Disable) {
  Remove-AutoStart
  Write-Output 'auto-start: off'
  exit 0
}

Remove-AutoStart
$user = "$env:USERDOMAIN\$env:USERNAME"
try {
  $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument "`"$vbs`"" -WorkingDirectory $root
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $trigger.Delay = 'PT30S'
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description 'Starts the EquipManage database and web (port 3002) when this user logs on to Windows.' | Out-Null
  Write-Output "auto-start: on (Task Scheduler: '$taskName', 30 s after $user logs on)"

  $keepAction = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument "`"$vbs`" /keepalive" -WorkingDirectory $root
  $every5 = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
  $cls = Get-CimClass -Namespace Root/Microsoft/Windows/TaskScheduler -ClassName MSFT_TaskSessionStateChangeTrigger
  $onUnlock = New-CimInstance -CimClass $cls -ClientOnly -Property @{ StateChange = 8; UserId = $user; Delay = 'PT15S' } # 8 = session unlock
  $keepSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  Register-ScheduledTask -TaskName $keepName -Action $keepAction -Trigger @($every5, $onUnlock) -Settings $keepSettings -Principal $principal `
    -Description 'Starts EquipManage again if it is down (checked every 5 minutes and on unlock/wake). Leaves a deliberate stop alone.' | Out-Null
  Write-Output "keep-alive: on (Task Scheduler: '$keepName', every 5 minutes and on unlock)"

  $backupAction = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument "`"$backupVbs`"" -WorkingDirectory $root
  $noon = New-ScheduledTaskTrigger -Daily -At '12:00'
  $evening = New-ScheduledTaskTrigger -Daily -At '17:30'
  $backupSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
  Register-ScheduledTask -TaskName $backupName -Action $backupAction -Trigger @($noon, $evening) -Settings $backupSettings -Principal $principal `
    -Description 'Backs up EquipManage (database + attachments) to the backups folder and the copy folder set on the backup page.' | Out-Null
  Write-Output "auto-backup: on (Task Scheduler: '$backupName', daily 12:00 and 17:30)"
} catch {
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($startup)
  $s.TargetPath = "$env:SystemRoot\System32\wscript.exe"
  $s.Arguments = "`"$vbs`""
  $s.WorkingDirectory = $root
  $s.Description = 'Starts EquipManage when Windows logs on'
  $s.Save()
  Write-Output "auto-start: on (Startup folder shortcut; Task Scheduler not available: $($_.Exception.Message))"
}
