# Kept for older callers: stopping is done by ปิดระบบ.bat (web, then a clean database shutdown, then the windows).
$root = Split-Path -Parent $PSScriptRoot
& cmd.exe /c "`"$(Join-Path $root 'ปิดระบบ.bat')`" /quiet"
exit $LASTEXITCODE
