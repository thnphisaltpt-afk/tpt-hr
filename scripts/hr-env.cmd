@echo off
rem Settings shared by the start/stop files and the installer. Paths come from this file's own folder,
rem so the program folder can be moved or copied to another PC. ASCII only.
for %%I in ("%~dp0..") do set "HR_ROOT=%%~fI"
set "HR_WEB_PORT=3020"
set "HR_DB_PORT=5453"
set "HR_HTTPS_PORT=3443"
set "HR_RUNTIME=%HR_ROOT%\hr-runtime"
set "HR_PGCTL=%HR_ROOT%\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe"
set "HR_PGDATA=%HR_ROOT%\.pgdata"
set "HR_DB_READY_FILE=%HR_ROOT%\hr-runtime\db-ready.txt"
set "LOCAL_PG_PORT=%HR_DB_PORT%"
set "LOCAL_PG_DB=tpthr"
set "DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:%HR_DB_PORT%/tpthr?schema=public"
set "UPLOAD_DIR=%HR_RUNTIME%\uploads"
set "BACKUP_DIR=%HR_RUNTIME%\backups"
set "COOKIE_SECURE=false"
set "NEXT_DIST_DIR=.next-hr"
set "NODE_ENV="
rem exFAT fix preloaded by node. Forward slashes: in NODE_OPTIONS a backslash is an escape character.
set "HR_FIX=%HR_ROOT:\=/%/scripts/exfat-readlink-fix.cjs"
set NODE_OPTIONS=--require "%HR_FIX%"
if not exist "%HR_RUNTIME%" mkdir "%HR_RUNTIME%"
