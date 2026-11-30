@echo off
setlocal
pushd "%~dp0"
if errorlevel 1 exit /b 1
if /I "%~1"=="--check" goto check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-preview.ps1"
set "result=%ERRORLEVEL%"
if not "%result%"=="0" pause
popd
exit /b %result%
:check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-preview.ps1" -Check
set "result=%ERRORLEVEL%"
popd
exit /b %result%
