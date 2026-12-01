' Runs the start file (Thai name) /auto [first argument, e.g. /keepalive] minimised without taking focus (window style 7).
' Used by the Task Scheduler tasks made by autostart.ps1. ASCII only: the Thai file name is spelled with ChrW.
Option Explicit
Dim sh, fso, root, bat, arg, q
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
bat = root & "\" & ChrW(&H0E40) & ChrW(&H0E1B) & ChrW(&H0E34) & ChrW(&H0E14) & ChrW(&H0E23) & ChrW(&H0E30) & ChrW(&H0E1A) & ChrW(&H0E1A) & ".bat"
arg = ""
If WScript.Arguments.Count > 0 Then arg = " " & WScript.Arguments(0)
q = Chr(34)
sh.Run "cmd /c " & q & q & bat & q & " /auto" & arg & q, 7, False
