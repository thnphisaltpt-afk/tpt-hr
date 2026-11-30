' Starts EquipManage in the background when Windows logs on (registered by scripts\autostart.ps1).
' Runs the start script in its quiet mode, minimized and without taking focus (style 7), so the database and web
' windows open minimized in the taskbar exactly as from the desktop icon.
' The start script's Thai name is spelled with ChrW so this file stays plain ASCII and reads the same on any Windows language.
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
startBat = root & "\" & ChrW(&H0E40) & ChrW(&H0E1B) & ChrW(&H0E34) & ChrW(&H0E14) & ChrW(&H0E23) & ChrW(&H0E30) & ChrW(&H0E1A) & ChrW(&H0E1A) & ".bat"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root
' cmd /c ""<path>" /auto" - the outer quotes are removed by cmd, keeping the path quoted.
' An optional argument (/keepalive, from the keep-alive task) is passed on after /auto.
extra = ""
If WScript.Arguments.Count > 0 Then extra = " " & WScript.Arguments(0)
sh.Run "cmd /c """"" & startBat & """ /auto" & extra & """", 7, False
