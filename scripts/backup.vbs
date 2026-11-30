' Runs one backup without a window (registered by scripts\autostart.ps1 as the 'EquipManage Backup' task).
' Output is appended to backups\auto-backup.log so a failed run can be checked later.
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root
If Not fso.FolderExists(root & "\backups") Then fso.CreateFolder(root & "\backups")
sh.Run "cmd /c ""npm.cmd run backup >> ""backups\auto-backup.log"" 2>&1""", 0, True
