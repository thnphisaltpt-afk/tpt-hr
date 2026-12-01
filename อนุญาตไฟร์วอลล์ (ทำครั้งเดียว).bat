@echo off
title Allow TPT HR through Windows Firewall
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall delete rule name="TPT HR 3020" >nul 2>&1
netsh advfirewall firewall add rule name="TPT HR 3020" dir=in action=allow protocol=TCP localport=3020 remoteip=localsubnet profile=any
netsh advfirewall firewall delete rule name="TPT HR 3443" >nul 2>&1
netsh advfirewall firewall add rule name="TPT HR 3443" dir=in action=allow protocol=TCP localport=3443 remoteip=localsubnet profile=any
echo.
echo OK: other PCs and phones on this network can open port 3020 (http) and 3443 (https)
pause
