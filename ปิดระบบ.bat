@echo off
chcp 65001 >nul
cd /d "%~dp0"
setlocal EnableExtensions
rem ============================================================================
rem  ปิดระบบ HR TPT (ไอคอน "ปิดระบบ HR TPT")
rem    1) ปิดเว็บ  2) ปิดฐานข้อมูลอย่างถูกวิธี (pg_ctl stop -m fast ห้ามฆ่าโปรเซส)
rem    3) ปิดหน้าต่าง cmd ทั้งสอง (หาจาก CommandLine)  4) รอจนพอร์ตว่าง แล้วเขียน stopped.flag
rem    /quiet  ไม่หยุดรอ (ใช้ตอนอัปเดต)
rem ============================================================================
call "%~dp0scripts\hr-env.cmd"
set "QUIET=0"
if /I "%~1"=="/quiet" set "QUIET=1"
echo กำลังปิดระบบ HR TPT...

rem 1) web and https: whatever listens on those ports, with its child processes
powershell -NoProfile -Command "Get-NetTCPConnection -State Listen -LocalPort %HR_WEB_PORT%,%HR_HTTPS_PORT% -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 4 } | ForEach-Object { taskkill /PID $_ /T /F | Out-Null }"

rem 2) database: a clean shutdown, so nothing is lost
if exist "%HR_PGCTL%" if exist "%HR_PGDATA%\postmaster.pid" (
  "%HR_PGCTL%" -D "%HR_PGDATA%" stop -m fast -w -t 60
)
if exist "%HR_DB_READY_FILE%" del /q "%HR_DB_READY_FILE%"

rem 3) the two cmd windows (found by the marker in their command line; npm renames the window title)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'TPTHR=(web|db|https)' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"

rem 4) both ports really free (up to 60 s)
powershell -NoProfile -Command "$d=(Get-Date).AddSeconds(60); while((Get-Date) -lt $d){ if(-not (Get-NetTCPConnection -State Listen -LocalPort %HR_WEB_PORT%,%HR_DB_PORT%,%HR_HTTPS_PORT% -ErrorAction SilentlyContinue)){ exit 0 }; Start-Sleep 1 }; exit 1"
if errorlevel 1 (
  echo.
  echo   ปิดไม่หมด: ยังมีโปรแกรมใช้พอร์ต %HR_WEB_PORT% หรือ %HR_DB_PORT% อยู่ — ลองกดปิดอีกครั้ง หรือรีสตาร์ทเครื่อง
  >>"%HR_RUNTIME%\autostart.log" echo %date% %time:~0,8%  ปิดระบบไม่หมด พอร์ตยังไม่ว่าง
  if "%QUIET%"=="0" pause
  exit /b 1
)
rem Keep-alive must not start it again until someone opens it.
>"%HR_RUNTIME%\stopped.flag" echo %date% %time:~0,8%
>>"%HR_RUNTIME%\autostart.log" echo %date% %time:~0,8%  ปิดระบบแล้ว
echo   ปิดระบบ HR TPT แล้ว
if "%QUIET%"=="0" timeout /t 3 >nul
exit /b 0
