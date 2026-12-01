@echo off
chcp 65001 >nul
cd /d "%~dp0"
setlocal EnableExtensions
rem ============================================================================
rem  เปิดระบบ HR TPT (ไอคอน "ระบบ HR TPT" บนเดสก์ท็อป)
rem    เปิดฐานข้อมูลและเว็บในหน้าต่าง cmd แยก (ย่อไว้ ห้ามปิด) แล้วเปิดเบราว์เซอร์
rem    กดซ้ำได้ปลอดภัย: ส่วนที่เปิดอยู่แล้วจะไม่เปิดซ้อน
rem    /auto            ไม่เปิดเบราว์เซอร์ ไม่หยุดรอ จดผลลง hr-runtime\autostart.log
rem    /auto /keepalive ถ้ามี stopped.flag (กดปิดเอง) ให้ออกเลย ถ้าเปิดอยู่ครบให้ออกเงียบ ๆ ถ้าดับให้เปิดใหม่
rem    /dbonly          เปิดเฉพาะฐานข้อมูล (ใช้ตอนติดตั้ง/อัปเดต)
rem ============================================================================
call "%~dp0scripts\hr-env.cmd"
set "AUTO=0"
set "KEEP=0"
set "DBONLY=0"
for %%A in (%*) do (
  if /I "%%~A"=="/auto" set "AUTO=1"
  if /I "%%~A"=="/keepalive" set "KEEP=1"
  if /I "%%~A"=="/dbonly" set "DBONLY=1"
)
set "LOG=%HR_RUNTIME%\autostart.log"
set "FLAG=%HR_RUNTIME%\stopped.flag"
set "LOCK=%HR_RUNTIME%\starting.lock"
set "URL=http://localhost:%HR_WEB_PORT%"

if "%KEEP%"=="1" (
  if exist "%FLAG%" exit /b 0
  if exist "%HR_RUNTIME%\https.pfx" (
    call :isup %HR_DB_PORT% && call :isup %HR_WEB_PORT% && call :isup %HR_HTTPS_PORT% && exit /b 0
  ) else (
    call :isup %HR_DB_PORT% && call :isup %HR_WEB_PORT% && exit /b 0
  )
  call :log "keepalive: ระบบดับ กำลังเปิดใหม่"
) else (
  rem /dbonly is an install/update step: the flag stays so keep-alive leaves the half-updated system alone.
  if "%DBONLY%"=="0" if exist "%FLAG%" del /q "%FLAG%"
)

rem ---- one start at a time (logon task and keep-alive can fire together) ----
call :lock
if errorlevel 2 goto :wait_other
if errorlevel 1 exit /b 0

if not exist "node_modules\next\dist\bin\next" (
  call :fail "ยังไม่ได้ติดตั้งโปรแกรม — ดับเบิลคลิก ติดตั้งและเปิดระบบ HR.bat ก่อน"
  goto :end_fail
)

rem ---- files newer than what was prepared (a zip extracted over the folder, or a git update)? ----
rem The installer installs packages, updates the database and builds, then calls this file again.
if "%DBONLY%"=="1" goto :db
set "SRCVER="
set "PREPVER="
for /f "usebackq delims=" %%V in (`node "%~dp0scripts\hr-version.cjs"`) do set "SRCVER=%%V"
if exist "%HR_RUNTIME%\prepared-version.txt" set /p PREPVER=<"%HR_RUNTIME%\prepared-version.txt"
if not "%SRCVER%"=="%PREPVER%" (
  call :log "ไฟล์เป็นรุ่น %SRCVER% แต่เตรียมไว้รุ่น %PREPVER% — เรียกตัวติดตั้งเพื่ออัปเดต"
  call :unlock
  if "%AUTO%"=="1" (
    powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\start-hr.ps1" -Quiet
  ) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-hr.ps1"
  )
  exit /b
)

:db
rem ---- database ----
call :isup %HR_DB_PORT%
if errorlevel 1 (
  echo กำลังเปิดฐานข้อมูล...
  if exist "%HR_DB_READY_FILE%" del /q "%HR_DB_READY_FILE%"
  start "ระบบ HR TPT - ฐานข้อมูล (ห้ามปิด)" /min cmd /k "set TPTHR=db& node node_modules\tsx\dist\cli.mjs scripts\local-postgres.ts"
  call :waitdb 90
  if errorlevel 1 (
    call :fail "ฐานข้อมูลไม่เริ่มทำงานภายใน 90 วินาที — ดูข้อความในหน้าต่าง ระบบ HR TPT - ฐานข้อมูล"
    goto :end_fail
  )
  call :log "ฐานข้อมูลเปิดแล้ว (พอร์ต %HR_DB_PORT%)"
)
if "%DBONLY%"=="1" goto :end_ok_quiet

rem ---- build once if there is none (the installer/updater builds after each update) ----
if not exist ".next-hr\BUILD_ID" (
  echo ยังไม่มีไฟล์โปรแกรมที่ build แล้ว กำลัง build ครั้งแรก อาจใช้เวลาหลายนาที...
  call :log "build ครั้งแรก"
  call npm.cmd run build
  if not exist ".next-hr\BUILD_ID" (
    call :fail "build ไม่สำเร็จ — ดับเบิลคลิก ติดตั้งและเปิดระบบ HR.bat"
    goto :end_fail
  )
)

rem ---- web ----
call :isup %HR_WEB_PORT%
if errorlevel 1 (
  echo กำลังเปิดเว็บ...
  start "ระบบ HR TPT - เว็บ (ห้ามปิด)" /min cmd /k "set TPTHR=web& npm.cmd run start -- -H 0.0.0.0 -p %HR_WEB_PORT%"
  call :waitweb 90
  if errorlevel 1 (
    call :fail "เว็บไม่ตอบภายใน 90 วินาที — ดูข้อความในหน้าต่าง ระบบ HR TPT - เว็บ"
    goto :end_fail
  )
  call :log "เว็บเปิดแล้ว %URL%"
)
rem ---- https for phones on the LAN (only after เปิดใช้ https ในวงแลน has made the certificate) ----
if exist "%HR_RUNTIME%\https.pfx" (
  call :isup %HR_HTTPS_PORT%
  if errorlevel 1 (
    start "ระบบ HR TPT - https (ห้ามปิด)" /min cmd /k "set TPTHR=https& node scripts\https-proxy.cjs"
    call :waitport %HR_HTTPS_PORT% 30
    if errorlevel 1 (call :log "https ไม่เริ่มทำงาน — ใช้ http ได้ตามปกติ") else (call :log "https เปิดแล้ว พอร์ต %HR_HTTPS_PORT%")
  )
)
call :log "พร้อมใช้งาน %URL%"
goto :end_ok

:wait_other
rem Another start is running: wait for it (up to 3 minutes), then just open the page.
echo มีการเปิดระบบอยู่แล้ว กำลังรอให้เสร็จ...
powershell -NoProfile -Command "$d=(Get-Date).AddSeconds(180); while((Test-Path -LiteralPath $env:LOCK) -and (Get-Date) -lt $d){Start-Sleep 1}"
goto :end_ok_open

:end_ok
call :unlock
:end_ok_open
if "%AUTO%"=="1" exit /b 0
echo.
echo   ระบบ HR TPT พร้อมใช้งาน: %URL%
echo   เครื่องอื่นในวง Wi-Fi: http://^<IP เครื่องนี้^>:%HR_WEB_PORT%
if exist "%HR_RUNTIME%\https.pfx" echo   มือถือ ^(กล้อง/GPS^):   https://^<IP เครื่องนี้^>:%HR_HTTPS_PORT%
start "" "%URL%"
timeout /t 3 >nul
exit /b 0

:end_ok_quiet
call :unlock
exit /b 0

:end_fail
call :unlock
exit /b 1

rem ======================= subroutines =======================
:isup
rem errorlevel 0 = something listens on port %1
powershell -NoProfile -Command "if (Get-NetTCPConnection -State Listen -LocalPort %~1 -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
exit /b %errorlevel%

:waitport
powershell -NoProfile -Command "$d=(Get-Date).AddSeconds(%~2); while((Get-Date) -lt $d){ if(Get-NetTCPConnection -State Listen -LocalPort %~1 -ErrorAction SilentlyContinue){ exit 0 }; Start-Sleep 1 }; exit 1"
exit /b %errorlevel%

:waitdb
rem port open AND the database created (local-postgres.ts writes the ready file), up to %1 seconds
powershell -NoProfile -Command "$d=(Get-Date).AddSeconds(%~1); while((Get-Date) -lt $d){ if((Get-NetTCPConnection -State Listen -LocalPort %HR_DB_PORT% -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $env:HR_DB_READY_FILE)){ exit 0 }; Start-Sleep 1 }; exit 1"
exit /b %errorlevel%

:waitweb
powershell -NoProfile -Command "$d=(Get-Date).AddSeconds(%~1); while((Get-Date) -lt $d){ try { if((Invoke-WebRequest -Uri ($env:URL + '/login') -UseBasicParsing -TimeoutSec 5).StatusCode -lt 500){ exit 0 } } catch {}; Start-Sleep 2 }; exit 1"
exit /b %errorlevel%

:lock
rem errorlevel 0 = we hold the lock; 1 = auto run and another start is busy (just leave); 2 = wait for it.
mkdir "%LOCK%" 2>nul && exit /b 0
rem A lock older than 5 minutes was left by a start that died: take it over.
powershell -NoProfile -Command "if(((Get-Date)-(Get-Item -LiteralPath $env:LOCK).LastWriteTime).TotalMinutes -gt 5){ exit 0 } else { exit 1 }"
if not errorlevel 1 (
  rmdir "%LOCK%" 2>nul
  mkdir "%LOCK%" 2>nul && exit /b 0
)
if "%AUTO%"=="1" exit /b 1
exit /b 2

:unlock
if exist "%LOCK%" rmdir "%LOCK%" 2>nul
exit /b 0

:log
>>"%LOG%" echo %date% %time:~0,8%  %~1
exit /b 0

:fail
call :log "ผิดพลาด: %~1"
echo.
echo   ผิดพลาด: %~1
if "%AUTO%"=="1" exit /b 0
rem The shortcut starts this window minimised: show the problem where it cannot be missed.
>"%HR_RUNTIME%\last-error.txt" echo เปิดระบบ HR ไม่สำเร็จ (%date% %time:~0,8%)
>>"%HR_RUNTIME%\last-error.txt" echo.
>>"%HR_RUNTIME%\last-error.txt" echo %~1
start "" notepad "%HR_RUNTIME%\last-error.txt"
pause
exit /b 0
